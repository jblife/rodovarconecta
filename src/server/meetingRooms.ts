// Sala de Reunião: chamada de vídeo de até 10 pessoas, sem limite de tempo.
// O vídeo e o áudio vão DIRETO entre os navegadores (WebRTC). O servidor só faz a "apresentação"
// (sinalização: quem entrou, quem saiu e as mensagens de conexão) por uma conexão leve (SSE) + POST.
// Por isso a reunião quase não consome o servidor: nenhum vídeo passa por ele.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, RequestHandler, Response } from 'express';
import { resolveDataRoot } from './dataRoot.ts';
import { scheduleJsonFileWrite } from './localJsonWriter.ts';
import { hasPagePermission, isManagerRole } from '../lib/permissions.ts';
import { getUnifiedFreightsSnapshot, pushPortalNotification } from './unifiedFreightEngine.ts';

export const MAX_PARTICIPANTES = 10;
export const TIPOS_SALA = ['DIRETORIA_COMERCIAL', 'DIRETORIA_EXPEDICAO', 'GERAL'] as const;
export type TipoSala = (typeof TIPOS_SALA)[number];
export const TIPO_SALA_LABEL: Record<TipoSala, string> = {
  DIRETORIA_COMERCIAL: 'Diretoria + Comercial',
  DIRETORIA_EXPEDICAO: 'Diretoria + Expedição',
  GERAL: 'Geral',
};

export type FreteDebate = { id: string; protocolo: string; cliente: string; rota: string; motorista?: string };
export type Sala = {
  id: string;
  titulo: string;
  tipo: TipoSala;
  pauta?: string;
  criadorId: string;
  criadorNome: string;
  participantes: string[];
  fretes: FreteDebate[];
  clientes: string[];
  criadaEm: string;
  encerradaEm?: string;
};

type Peer = { peerId: string; userId: string; nome: string; avatar?: string; entrouEm: string; res: Response; mic: boolean; cam: boolean; tela: boolean };

const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const PEER_RE = /^[A-Za-z0-9_-]{8,64}$/;

export const podeCriarReuniao = (u: any) =>
  !!u && (u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA' || u.accessProfile === 'DIRETORIA' || isManagerRole(u) || (Array.isArray(u.permissoesPaginas) && u.permissoesPaginas.includes('sala_reuniao_criar')));

/** Quem pode ver e entrar na sala: quem criou, quem foi convidado e o Administrador. */
export const podeVerSala = (s: Sala, u: any) => !!u && (u.accessLevel === 'ADMINISTRADOR' || s.criadorId === u.id || s.participantes.includes(u.id));

/** Normaliza o pedido de criação (testável sem servidor). */
export function sanitizeSala(body: any, criador: { id: string; name: string }, idsValidos: Set<string>, fretesDisponiveis: FreteDebate[]): Sala | { erro: string } {
  const titulo = clip(body?.titulo, 90);
  if (titulo.length < 3) return { erro: 'Dê um nome para a reunião.' };
  const tipo: TipoSala = TIPOS_SALA.includes(body?.tipo) ? body.tipo : 'GERAL';
  const participantes = [...new Set<string>((Array.isArray(body?.participantes) ? body.participantes : []).map(String))].filter((id) => id !== criador.id && idsValidos.has(id));
  if (participantes.length === 0) return { erro: 'Escolha pelo menos um participante.' };
  if (participantes.length + 1 > MAX_PARTICIPANTES) return { erro: `No máximo ${MAX_PARTICIPANTES} pessoas por reunião (com você).` };
  const byId = new Map(fretesDisponiveis.map((f) => [f.id, f]));
  const fretes = [...new Set<string>((Array.isArray(body?.fretes) ? body.fretes : []).map(String))].map((id) => byId.get(id)).filter(Boolean).slice(0, 10) as FreteDebate[];
  const clientes = [...new Set<string>((Array.isArray(body?.clientes) ? body.clientes : []).map((c: unknown) => clip(c, 80)).filter(Boolean))].slice(0, 10);
  return { id: crypto.randomUUID(), titulo, tipo, pauta: clip(body?.pauta, 600) || undefined, criadorId: criador.id, criadorNome: criador.name, participantes, fretes, clientes, criadaEm: new Date().toISOString() };
}

export function registerMeetingRooms(app: Express, guard: RequestHandler, users: () => any[], heartbeatMs = 20_000) {
  const file = path.join(resolveDataRoot(), 'data', 'sala-reuniao.json');
  const state: { salas: Sala[] } = (() => {
    try {
      const s = JSON.parse(fs.readFileSync(file, 'utf8'));
      return { salas: Array.isArray(s?.salas) ? s.salas : [] };
    } catch {
      return { salas: [] };
    }
  })();
  const save = () => {
    // Guarda as 300 mais recentes
    if (state.salas.length > 300) state.salas = state.salas.slice(-300);
    scheduleJsonFileWrite(file, () => state);
  };
  const live = new Map<string, Map<string, Peer>>();
  const ativos = () => users().filter((u) => u?.active === true && u.approvalStatus === 'APROVADO' && u.accessProfile !== 'PAINEL_TV');

  const page: RequestHandler = (req, res, next) => (hasPagePermission((req as any).sessionUser, 'sala_reuniao') ? next() : res.status(403).json({ error: 'Sem acesso à Sala de Reunião.' }));
  const findSala = (req: Request, res: Response): Sala | null => {
    const s = state.salas.find((x) => x.id === String(req.params.id));
    if (!s || !podeVerSala(s, (req as any).sessionUser)) {
      res.status(404).json({ error: 'Reunião não encontrada.' });
      return null;
    }
    return s;
  };
  const fretesDisponiveis = (): FreteDebate[] =>
    getUnifiedFreightsSnapshot()
      .slice(-400)
      .reverse()
      .map((f: any) => ({ id: f.id, protocolo: String(f.protocol || f.id), cliente: String(f.clienteNomeFantasia || f.cliente || ''), rota: `${f.origemCidadeUf || '?'} → ${f.destinoCidadeUf || '?'}`, motorista: f.motoristaNome || undefined }));
  const send = (p: Peer, event: string, data: unknown) => {
    try {
      p.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      /* conexão caiu: o close limpa */
    }
  };
  const publicPeer = (p: Peer) => ({ peerId: p.peerId, userId: p.userId, nome: p.nome, avatar: p.avatar, entrouEm: p.entrouEm, mic: p.mic, cam: p.cam, tela: p.tela });
  const broadcast = (salaId: string, event: string, data: unknown, except?: string) => {
    for (const p of live.get(salaId)?.values() || []) if (p.peerId !== except) send(p, event, data);
  };
  const view = (s: Sala, u: any) => ({ ...s, tipoLabel: TIPO_SALA_LABEL[s.tipo], aoVivo: [...(live.get(s.id)?.values() || [])].map(publicPeer), podeEncerrar: s.criadorId === u.id || u.accessLevel === 'ADMINISTRADOR' });
  const convidar = (s: Sala, autor: any, chave: string) => {
    for (const id of [s.criadorId, ...s.participantes]) {
      if (id === autor.id) continue;
      pushPortalNotification({ recipientId: id, title: `${String(autor.name || 'Alguém').split(' ')[0]} chamou você para a reunião`, subtitle: `${s.titulo} · ${TIPO_SALA_LABEL[s.tipo]}`, targetSection: 'sala_reuniao' as any, targetId: s.id, dedupeKey: `reuniao:${s.id}:${chave}:${id}`, dotColor: 'blue', type: 'evento' as any });
    }
  };
  const ownPeer = (req: Request, res: Response, salaId: string): Peer | null => {
    const p = live.get(salaId)?.get(String(req.body?.de || ''));
    if (!p || p.userId !== String((req as any).sessionUser?.id)) {
      res.status(409).json({ error: 'Você não está nesta chamada.' });
      return null;
    }
    return p;
  };

  app.get('/api/reunioes', guard, page, (req, res) => {
    const u = (req as any).sessionUser;
    res.setHeader('Cache-Control', 'no-store');
    const salas = state.salas.filter((s) => podeVerSala(s, u)).slice(-60).reverse().map((s) => view(s, u));
    res.json({ salas, podeCriar: podeCriarReuniao(u), max: MAX_PARTICIPANTES, tipos: TIPO_SALA_LABEL });
  });

  app.get('/api/reunioes/opcoes', guard, page, (req, res) => {
    if (!podeCriarReuniao((req as any).sessionUser)) return void res.status(403).json({ error: 'Só a Diretoria e os gerentes criam reuniões.' });
    const fretes = fretesDisponiveis();
    const clientes = [...new Set(fretes.map((f) => f.cliente).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')).slice(0, 400);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      pessoas: ativos().map((u) => ({ id: u.id, nome: u.name, setor: u.department || '', cargo: u.roleTitle || '', perfil: u.accessProfile || (u.accessLevel === 'DIRETORIA' ? 'DIRETORIA' : ''), avatar: u.avatar || '' })),
      fretes,
      clientes,
    });
  });

  app.post('/api/reunioes', guard, page, (req, res) => {
    const u = (req as any).sessionUser;
    if (!podeCriarReuniao(u)) return void res.status(403).json({ error: 'Só a Diretoria e os gerentes criam reuniões.' });
    const r = sanitizeSala(req.body, u, new Set(ativos().map((x) => x.id)), fretesDisponiveis());
    if ('erro' in r) return void res.status(400).json({ error: r.erro });
    state.salas.push(r);
    save();
    convidar(r, u, 'convite');
    res.json({ ok: true, sala: view(r, u) });
  });

  app.post('/api/reunioes/:id/chamar', guard, page, (req, res) => {
    const s = findSala(req, res);
    if (!s) return;
    if (s.encerradaEm) return void res.status(409).json({ error: 'Reunião encerrada.' });
    convidar(s, (req as any).sessionUser, `chamada-${Date.now()}`);
    res.json({ ok: true });
  });

  app.post('/api/reunioes/:id/encerrar', guard, page, (req, res) => {
    const u = (req as any).sessionUser;
    const s = findSala(req, res);
    if (!s) return;
    if (s.criadorId !== u.id && u.accessLevel !== 'ADMINISTRADOR') return void res.status(403).json({ error: 'Só quem criou encerra a reunião.' });
    s.encerradaEm = new Date().toISOString();
    save();
    broadcast(s.id, 'encerrada', { por: u.name });
    for (const p of live.get(s.id)?.values() || []) p.res.end();
    live.delete(s.id);
    res.json({ ok: true });
  });

  // Entrar na chamada: abre o canal de sinalização (SSE) desta pessoa nesta sala.
  app.get('/api/reunioes/:id/sinal', guard, page, (req, res) => {
    const u = (req as any).sessionUser;
    const s = findSala(req, res);
    if (!s) return;
    if (s.encerradaEm) return void res.status(409).json({ error: 'Reunião encerrada.' });
    const peerId = String(req.query.peer || '');
    if (!PEER_RE.test(peerId)) return void res.status(400).json({ error: 'Identificador inválido.' });
    const room = live.get(s.id) || new Map<string, Peer>();
    // Mesma pessoa reabrindo (recarregou a página): derruba a conexão antiga dela com o mesmo id
    room.get(peerId)?.res.end();
    room.delete(peerId);
    if (room.size >= MAX_PARTICIPANTES) return void res.status(429).json({ error: `A sala está cheia (${MAX_PARTICIPANTES} pessoas).` });
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write('retry: 4000\n\n');
    const me: Peer = { peerId, userId: u.id, nome: String(u.name || 'Participante'), avatar: u.avatar || '', entrouEm: new Date().toISOString(), res, mic: req.query.mic !== '0', cam: req.query.cam !== '0', tela: false };
    send(me, 'bem-vindo', { eu: publicPeer(me), presentes: [...room.values()].map(publicPeer), max: MAX_PARTICIPANTES });
    broadcast(s.id, 'peer-entrou', publicPeer(me));
    room.set(peerId, me);
    live.set(s.id, room);
    const hb = setInterval(() => res.write(': ping\n\n'), heartbeatMs);
    hb.unref?.();
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(hb);
      const r = live.get(s.id);
      if (r?.get(peerId) === me) {
        r.delete(peerId);
        if (r.size === 0) live.delete(s.id);
        broadcast(s.id, 'peer-saiu', { peerId });
      }
    };
    req.on('close', close);
    res.on('close', close);
  });

  // Mensagem de conexão (oferta, resposta, candidato) para UM participante.
  app.post('/api/reunioes/:id/sinal', guard, page, (req, res) => {
    const s = findSala(req, res);
    if (!s) return;
    const de = ownPeer(req, res, s.id);
    if (!de) return;
    const para = live.get(s.id)?.get(String(req.body?.para || ''));
    if (!para) return void res.status(404).json({ error: 'Participante saiu.' });
    const dados = req.body?.dados;
    if (!dados || typeof dados !== 'object' || JSON.stringify(dados).length > 64_000) return void res.status(400).json({ error: 'Sinal inválido.' });
    send(para, 'sinal', { de: de.peerId, dados });
    res.json({ ok: true });
  });

  app.post('/api/reunioes/:id/chat', guard, page, (req, res) => {
    const s = findSala(req, res);
    if (!s) return;
    const de = ownPeer(req, res, s.id);
    if (!de) return;
    const texto = clip(req.body?.texto, 1000);
    if (!texto) return void res.status(400).json({ error: 'Mensagem vazia.' });
    broadcast(s.id, 'chat', { id: crypto.randomUUID(), de: de.peerId, nome: de.nome, texto, em: new Date().toISOString() });
    res.json({ ok: true });
  });

  app.post('/api/reunioes/:id/estado', guard, page, (req, res) => {
    const s = findSala(req, res);
    if (!s) return;
    const de = ownPeer(req, res, s.id);
    if (!de) return;
    de.mic = req.body?.mic !== false;
    de.cam = req.body?.cam !== false;
    de.tela = req.body?.tela === true;
    broadcast(s.id, 'estado', publicPeer(de), de.peerId);
    res.json({ ok: true });
  });

  return { stats: () => ({ salasAoVivo: live.size, pessoas: [...live.values()].reduce((a, r) => a + r.size, 0) }) };
}
