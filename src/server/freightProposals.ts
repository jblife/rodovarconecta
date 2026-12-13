// Propostas de Frete: o Comercial monta a proposta (empresa RODOVAR/VL/RCK, filial, cliente, rotas e valores)
// e baixa o PDF com a logo. Fica salva em data/propostas-frete.json (entra no backup junto com a pasta data/).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, RequestHandler } from 'express';
import { resolveDataRoot } from './dataRoot.ts';
import { scheduleJsonFileWrite } from './localJsonWriter.ts';
import { canManageFreightProposals, canSeeAllFreightProposals } from '../lib/permissions.ts';

export const STATUS_PROPOSTA = ['RASCUNHO', 'ENVIADA', 'APROVADA', 'RECUSADA'] as const;
export type StatusProposta = (typeof STATUS_PROPOSTA)[number];

export interface ItemProposta {
  id: string;
  origem: string;
  destino: string;
  tipoCarga: string;
  veiculo: string;
  peso: string;
  quantidade: number;
  valor: number;
  /** Valor da mercadoria (soma das notas fiscais) informado na proposta: base do seguro e conferência das NF no carregamento. */
  valorMercadoria: number;
  prazo: string;
  observacao: string;
}

export interface Proposta {
  id: string;
  numero: string;
  status: StatusProposta;
  empresa: string;
  unidade: string;
  cliente: { nome: string; cnpj: string; contato: string; telefone: string; email: string; cidade: string };
  apresentacao: string;
  itens: ItemProposta[];
  condicoes: {
    validadeDias: number;
    formaPagamento: string;
    prazoPagamento: string;
    seguro: string;
    pedagio: 'INCLUSO' | 'NAO_INCLUSO';
    icms: 'INCLUSO' | 'NAO_INCLUSO' | 'ISENTO';
    carregamento: string;
    observacoes: string;
  };
  vendedorId: string;
  vendedorNome: string;
  vendedorEmail: string;
  vendedorTelefone: string;
  criadaEm: string;
  atualizadaEm: string;
  enviadaEm?: string;
  respostaEm?: string;
  motivoRecusa?: string;
  historico: { em: string; por: string; acao: string }[];
  /** Fretes gerados a partir das rotas da proposta aprovada. */
  fretes?: { itemId: string; freightId: string; protocolo: string; em: string; por: string }[];
}

const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, n);
const money = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? Math.round(Math.min(n, 99_999_999) * 100) / 100 : 0;
};

/** Normaliza o que veio do formulário (testável sem servidor). */
export function sanitizeProposta(body: any): Omit<Proposta, 'id' | 'numero' | 'status' | 'vendedorId' | 'vendedorNome' | 'vendedorEmail' | 'vendedorTelefone' | 'criadaEm' | 'atualizadaEm' | 'historico'> | { erro: string } {
  const c = body?.cliente || {};
  const cliente = { nome: clip(c.nome, 140), cnpj: clip(c.cnpj, 30), contato: clip(c.contato, 90), telefone: clip(c.telefone, 40), email: clip(c.email, 120), cidade: clip(c.cidade, 90) };
  if (cliente.nome.length < 2) return { erro: 'Informe o cliente da proposta.' };
  const itens: ItemProposta[] = (Array.isArray(body?.itens) ? body.itens : []).slice(0, 40).map((i: any) => ({
    id: clip(i?.id, 40) || crypto.randomUUID(),
    origem: clip(i?.origem, 90),
    destino: clip(i?.destino, 90),
    tipoCarga: clip(i?.tipoCarga, 90),
    veiculo: clip(i?.veiculo, 60),
    peso: clip(i?.peso, 30),
    quantidade: Math.max(1, Math.min(999, Math.round(Number(i?.quantidade) || 1))),
    valor: money(i?.valor),
    valorMercadoria: money(i?.valorMercadoria),
    prazo: clip(i?.prazo, 40),
    observacao: clip(i?.observacao, 200),
  })).filter((i: ItemProposta) => i.origem || i.destino || i.valor > 0);
  if (itens.length === 0) return { erro: 'Adicione pelo menos uma rota com origem, destino e valor.' };
  if (itens.some((i) => !i.origem || !i.destino)) return { erro: 'Toda rota precisa de origem e destino.' };
  const k = body?.condicoes || {};
  return {
    empresa: clip(body?.empresa, 60) || 'RODOVAR',
    unidade: clip(body?.unidade, 80),
    cliente,
    apresentacao: clip(body?.apresentacao, 1200),
    itens,
    condicoes: {
      validadeDias: Math.max(1, Math.min(180, Math.round(Number(k.validadeDias) || 15))),
      formaPagamento: clip(k.formaPagamento, 120),
      prazoPagamento: clip(k.prazoPagamento, 120),
      seguro: clip(k.seguro, 160),
      pedagio: k.pedagio === 'NAO_INCLUSO' ? 'NAO_INCLUSO' : 'INCLUSO',
      icms: k.icms === 'NAO_INCLUSO' || k.icms === 'ISENTO' ? k.icms : 'INCLUSO',
      carregamento: clip(k.carregamento, 200),
      observacoes: clip(k.observacoes, 2000),
    },
  };
}

export const totalProposta = (p: Pick<Proposta, 'itens'>) => Math.round(p.itens.reduce((s, i) => s + i.valor * i.quantidade, 0) * 100) / 100;

export function registerFreightProposals(app: Express, guard: RequestHandler) {
  const file = path.join(resolveDataRoot(), 'data', 'propostas-frete.json');
  let state: { seq: Record<string, number>; propostas: Proposta[] } = { seq: {}, propostas: [] };
  try {
    if (fs.existsSync(file)) {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (raw && Array.isArray(raw.propostas)) state = { seq: raw.seq || {}, propostas: raw.propostas };
    }
  } catch (e) {
    console.warn('[propostas-frete] arquivo ilegível; começando vazio sem sobrescrever até a primeira alteração.', e);
  }
  const save = () => scheduleJsonFileWrite(file, () => state);
  const page: RequestHandler = (req: any, res, next) => (canManageFreightProposals(req.sessionUser) ? next() : void res.status(403).json({ error: 'Sem acesso às Propostas de Frete.' }));
  const canEdit = (p: Proposta, u: any) => p.vendedorId === u.id || canSeeAllFreightProposals(u);
  const visible = (p: Proposta, u: any) => canEdit(p, u);
  const view = (p: Proposta, u: any) => ({ ...p, total: totalProposta(p), podeEditar: canEdit(p, u) });
  const nextNumero = () => {
    const ano = String(new Date().getFullYear());
    state.seq[ano] = (state.seq[ano] || 0) + 1;
    return `PF-${ano}-${String(state.seq[ano]).padStart(4, '0')}`;
  };
  const log = (p: Proposta, u: any, acao: string) => {
    p.historico.push({ em: new Date().toISOString(), por: String(u.name || 'Usuário'), acao });
    if (p.historico.length > 60) p.historico = p.historico.slice(-60);
  };

  app.get('/api/propostas-frete', guard, page, (req: any, res) => {
    const u = req.sessionUser;
    res.setHeader('Cache-Control', 'private, no-store');
    const todas = canSeeAllFreightProposals(u);
    res.json({
      propostas: state.propostas.filter((p) => visible(p, u)).slice(-500).reverse().map((p) => view(p, u)),
      verTodas: todas,
      vendedor: { nome: u.name || '', email: u.email || '', telefone: u.phone || '' },
    });
  });

  app.post('/api/propostas-frete', guard, page, (req: any, res) => {
    const u = req.sessionUser;
    const dados = sanitizeProposta(req.body);
    if ('erro' in dados) return void res.status(400).json({ error: dados.erro });
    const id = clip(req.body?.id, 60);
    const agora = new Date().toISOString();
    if (id) {
      const p = state.propostas.find((x) => x.id === id);
      if (!p || !visible(p, u)) return void res.status(404).json({ error: 'Proposta não encontrada.' });
      if (!canEdit(p, u)) return void res.status(403).json({ error: 'Só quem criou a proposta (ou a gestão) pode alterar.' });
      if (p.status === 'APROVADA' || p.status === 'RECUSADA') return void res.status(409).json({ error: 'Proposta já respondida pelo cliente. Duplique para fazer uma nova versão.' });
      Object.assign(p, dados, { atualizadaEm: agora });
      log(p, u, 'Proposta alterada');
      save();
      return void res.json(view(p, u));
    }
    const p: Proposta = {
      id: crypto.randomUUID(),
      numero: nextNumero(),
      status: 'RASCUNHO',
      ...dados,
      vendedorId: u.id,
      vendedorNome: clip(u.name, 120),
      vendedorEmail: clip(u.email, 120),
      vendedorTelefone: clip(u.phone, 40),
      criadaEm: agora,
      atualizadaEm: agora,
      historico: [],
    };
    log(p, u, 'Proposta criada');
    state.propostas.push(p);
    save();
    res.json(view(p, u));
  });

  app.post('/api/propostas-frete/:id/status', guard, page, (req: any, res) => {
    const u = req.sessionUser;
    const p = state.propostas.find((x) => x.id === req.params.id);
    if (!p || !visible(p, u)) return void res.status(404).json({ error: 'Proposta não encontrada.' });
    if (!canEdit(p, u)) return void res.status(403).json({ error: 'Sem permissão para alterar esta proposta.' });
    const status = String(req.body?.status || '') as StatusProposta;
    if (!STATUS_PROPOSTA.includes(status)) return void res.status(400).json({ error: 'Situação inválida.' });
    if (status === p.status) return void res.json(view(p, u));
    const agora = new Date().toISOString();
    p.status = status;
    p.atualizadaEm = agora;
    if (status === 'ENVIADA') p.enviadaEm = agora;
    if (status === 'APROVADA' || status === 'RECUSADA') p.respostaEm = agora;
    p.motivoRecusa = status === 'RECUSADA' ? clip(req.body?.motivo, 300) || undefined : undefined;
    const rotulo: Record<StatusProposta, string> = { RASCUNHO: 'Voltou para rascunho', ENVIADA: 'Enviada ao cliente', APROVADA: 'Aprovada pelo cliente', RECUSADA: 'Recusada pelo cliente' };
    log(p, u, rotulo[status] + (p.motivoRecusa ? `: ${p.motivoRecusa}` : ''));
    save();
    res.json(view(p, u));
  });

  // Registra o frete gerado de uma rota da proposta aprovada (o frete é criado pela rota normal do Comercial)
  app.post('/api/propostas-frete/:id/fretes', guard, page, (req: any, res) => {
    const u = req.sessionUser;
    const p = state.propostas.find((x) => x.id === req.params.id);
    if (!p || !visible(p, u)) return void res.status(404).json({ error: 'Proposta não encontrada.' });
    if (!canEdit(p, u)) return void res.status(403).json({ error: 'Sem permissão para esta proposta.' });
    if (p.status !== 'APROVADA') return void res.status(409).json({ error: 'Só proposta aprovada gera frete.' });
    const itemId = clip(req.body?.itemId, 40);
    const freightId = clip(req.body?.freightId, 80);
    const protocolo = clip(req.body?.protocolo, 30);
    const item = p.itens.find((i) => i.id === itemId);
    if (!item || !freightId) return void res.status(400).json({ error: 'Rota ou frete inválido.' });
    p.fretes = (p.fretes || []).filter((f) => f.freightId !== freightId).slice(-200);
    p.fretes.push({ itemId, freightId, protocolo, em: new Date().toISOString(), por: clip(u.name, 120) });
    p.atualizadaEm = new Date().toISOString();
    log(p, u, `Frete ${protocolo} gerado da rota ${item.origem} → ${item.destino}`);
    save();
    res.json(view(p, u));
  });

  app.delete('/api/propostas-frete/:id', guard, page, (req: any, res) => {
    const u = req.sessionUser;
    const idx = state.propostas.findIndex((x) => x.id === req.params.id);
    const p = state.propostas[idx];
    if (!p || !visible(p, u)) return void res.status(404).json({ error: 'Proposta não encontrada.' });
    if (!canEdit(p, u)) return void res.status(403).json({ error: 'Sem permissão para excluir.' });
    if (p.status !== 'RASCUNHO' && u.accessLevel !== 'ADMINISTRADOR') return void res.status(409).json({ error: 'Só rascunhos podem ser excluídos. Propostas enviadas ficam no histórico.' });
    state.propostas.splice(idx, 1);
    save();
    res.json({ ok: true });
  });
}
