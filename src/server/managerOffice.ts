// Escritório do Gerente: ocorrências dos fretes para tratar, indicadores do dia, anotações,
// lembretes (com aviso no sino na hora marcada) e checklist diário do galpão.
import crypto from 'node:crypto';
import type { Express } from 'express';
import type { Employee } from '../types/index.ts';
import { hasPagePermission } from '../lib/permissions.ts';
import { getFreightSubDocSnapshot, getUnifiedFreightsSnapshot, pushPortalNotification } from './unifiedFreightEngine.ts';

export const GALPAO_CHECKLIST = [
  { key: 'abertura', label: 'Abertura do galpão e ronda de segurança' },
  { key: 'docas', label: 'Docas, empilhadeiras e paleteiras verificadas' },
  { key: 'epi', label: 'EPIs da equipe conferidos' },
  { key: 'coletas', label: 'Coletas do dia confirmadas com os motoristas' },
  { key: 'cargas', label: 'Cargas aguardando expedição conferidas (volumes e avarias)' },
  { key: 'canhotos', label: 'Canhotos das entregas de ontem recebidos' },
  { key: 'frota', label: 'Pátio e veículos da frota inspecionados' },
  { key: 'limpeza', label: 'Limpeza e organização do galpão' },
  { key: 'fechamento', label: 'Fechamento: portões, alarme e luzes' },
];

interface OfficeData {
  notes: { id: string; text: string; color: string; pinned: boolean; updatedAtIso: string }[];
  reminders: { id: string; text: string; dueIso: string; done: boolean; notified?: boolean; createdAtIso: string }[];
  checklist: { date: string; done: Record<string, string> };
}

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bahia' });

export function registerManagerOffice(app: Express, deps: { db: any; save: () => void; requireApprovedSession: any; countPendingAuthorizations?: () => number }) {
  const { db, save, requireApprovedSession } = deps;
  db.managerOffice ||= {};
  const mine = (id: string): OfficeData => {
    db.managerOffice[id] ||= { notes: [], reminders: [], checklist: { date: today(), done: {} } };
    const d = db.managerOffice[id] as OfficeData;
    if (d.checklist.date !== today()) d.checklist = { date: today(), done: {} };
    return d;
  };
  const allowed = (u: Employee) => hasPagePermission(u, 'escritorio_gerente');
  const guard = (req: any, res: any, next: any) => (allowed(req.sessionUser) ? next() : res.status(403).json({ error: 'Página exclusiva da Gerência e Diretoria.' }));

  app.get('/api/escritorio', requireApprovedSession, guard, (req: any, res: any) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const u = req.sessionUser as Employee;
    const freights = getUnifiedFreightsSnapshot().filter((f) => f.situacaoOperacional !== 'CANCELADO');
    const day = today();
    const ocorrencias: any[] = [];
    const resolvidas: any[] = [];
    for (const f of freights) {
      if (!f.ocorrenciasAbertasCount && f.situacaoOperacional === 'CONCLUIDO') continue;
      const sub = getFreightSubDocSnapshot(f.id);
      for (const o of sub?.ocorrencias || []) {
        const item = {
          id: o.id,
          freightId: f.id,
          protocol: f.protocol,
          cliente: f.clienteNomeFantasia || f.cliente,
          rota: `${f.origemCidadeUf} → ${f.destinoCidadeUf}`,
          motorista: f.motoristaNome || '',
          placa: f.placaVeiculo || '',
          titulo: o.title,
          descricao: o.description,
          gravidade: o.severity,
          criadaEm: o.createdAtFormatted,
          criadaEmIso: o.createdAtIso,
          criadaPor: o.createdByName,
          resolvidaEm: o.resolvedAtFormatted || '',
          resolvidaPor: o.resolvedByName || '',
          tratativa: (o as any).tratativa || '',
        };
        if (o.resolved) resolvidas.push(item);
        else ocorrencias.push(item);
      }
    }
    const sev: Record<string, number> = { IMPEDITIVA: 0, MEDIA: 1, BAIXA: 2 };
    ocorrencias.sort((a, b) => sev[a.gravidade] - sev[b.gravidade] || String(a.criadaEmIso).localeCompare(String(b.criadaEmIso)));
    resolvidas.sort((a, b) => String(b.criadaEmIso).localeCompare(String(a.criadaEmIso)));
    const st = (s: string) => freights.filter((f) => f.situacaoOperacional === s).length;
    const office = mine(u.id);
    const reqs = Array.isArray(db.paymentRequisitions) ? db.paymentRequisitions : [];
    res.json({
      ok: true,
      gerente: { nome: u.name, cargo: u.roleTitle || '', setor: u.department || '', unidade: (u as any).unidade || '' },
      kpis: {
        emTransporte: st('EM_TRANSPORTE'),
        aguardandoColeta: st('AGUARDANDO_COLETA') + st('LIBERADO_MONITORAMENTO'),
        emPreparacao: ['DISPONIVEL_FILA', 'RECEBIDO', 'EM_PREPARACAO', 'AGUARDANDO_FECHAMENTO', 'DEVOLVIDO_CORRECAO', 'FECHADO'].reduce((n, s) => n + st(s), 0),
        coletasHoje: freights.filter((f) => f.dataColetaIso === day).length,
        entregasPrevistasHoje: freights.filter((f) => f.dataEntregaPrevistaIso === day && f.situacaoOperacional !== 'CONCLUIDO').length,
        atrasados: freights.filter((f) => f.dataEntregaPrevistaIso && f.dataEntregaPrevistaIso < day && ['EM_TRANSPORTE', 'AGUARDANDO_COLETA', 'LIBERADO_MONITORAMENTO'].includes(f.situacaoOperacional)).length,
        ocorrenciasAbertas: ocorrencias.length,
        impeditivas: ocorrencias.filter((o) => o.gravidade === 'IMPEDITIVA').length,
        autorizacoesPendentes: deps.countPendingAuthorizations ? deps.countPendingAuthorizations() : 0,
        requisicoesAbertas: reqs.filter((r: any) => r.status === 'ENVIADA' || r.status === 'EM_ANALISE').length,
      },
      ocorrencias,
      resolvidasRecentes: resolvidas.slice(0, 8),
      notas: office.notes,
      lembretes: [...office.reminders].sort((a, b) => Number(a.done) - Number(b.done) || a.dueIso.localeCompare(b.dueIso)),
      checklist: { date: office.checklist.date, itens: GALPAO_CHECKLIST.map((i) => ({ ...i, feitoEm: office.checklist.done[i.key] || '' })) },
    });
  });

  app.post('/api/escritorio/notas', requireApprovedSession, guard, (req: any, res: any) => {
    const office = mine(req.sessionUser.id);
    const text = String(req.body?.text || '').trim().slice(0, 4000);
    if (!text) return res.status(400).json({ error: 'Escreva a anotação.' });
    const id = String(req.body?.id || '');
    const color = ['amarelo', 'azul', 'verde', 'rosa'].includes(req.body?.color) ? req.body.color : 'amarelo';
    const existing = id ? office.notes.find((n) => n.id === id) : null;
    if (existing) Object.assign(existing, { text, color, pinned: !!req.body?.pinned, updatedAtIso: new Date().toISOString() });
    else office.notes.unshift({ id: crypto.randomUUID(), text, color, pinned: !!req.body?.pinned, updatedAtIso: new Date().toISOString() });
    if (office.notes.length > 200) office.notes.length = 200;
    save();
    res.json({ ok: true, notas: office.notes });
  });
  app.delete('/api/escritorio/notas/:id', requireApprovedSession, guard, (req: any, res: any) => {
    const office = mine(req.sessionUser.id);
    office.notes = office.notes.filter((n) => n.id !== req.params.id);
    save();
    res.json({ ok: true, notas: office.notes });
  });

  app.post('/api/escritorio/lembretes', requireApprovedSession, guard, (req: any, res: any) => {
    const office = mine(req.sessionUser.id);
    const text = String(req.body?.text || '').trim().slice(0, 300);
    const due = Date.parse(String(req.body?.dueIso || ''));
    if (!text || !Number.isFinite(due)) return res.status(400).json({ error: 'Informe o lembrete e a data/hora.' });
    office.reminders.push({ id: crypto.randomUUID(), text, dueIso: new Date(due).toISOString(), done: false, createdAtIso: new Date().toISOString() });
    if (office.reminders.length > 300) office.reminders.splice(0, office.reminders.length - 300);
    save();
    res.json({ ok: true, lembretes: office.reminders });
  });
  app.patch('/api/escritorio/lembretes/:id', requireApprovedSession, guard, (req: any, res: any) => {
    const office = mine(req.sessionUser.id);
    const r = office.reminders.find((x) => x.id === req.params.id);
    if (!r) return res.status(404).json({ error: 'Lembrete não encontrado.' });
    r.done = !!req.body?.done;
    save();
    res.json({ ok: true, lembretes: office.reminders });
  });
  app.delete('/api/escritorio/lembretes/:id', requireApprovedSession, guard, (req: any, res: any) => {
    const office = mine(req.sessionUser.id);
    office.reminders = office.reminders.filter((x) => x.id !== req.params.id);
    save();
    res.json({ ok: true, lembretes: office.reminders });
  });

  app.put('/api/escritorio/checklist', requireApprovedSession, guard, (req: any, res: any) => {
    const office = mine(req.sessionUser.id);
    const key = String(req.body?.key || '');
    if (!GALPAO_CHECKLIST.some((i) => i.key === key)) return res.status(400).json({ error: 'Item inválido.' });
    if (req.body?.done) office.checklist.done[key] = new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Bahia', hour: '2-digit', minute: '2-digit' });
    else delete office.checklist.done[key];
    save();
    res.json({ ok: true });
  });

  // Lembretes: avisa no sino quando chega a hora
  setInterval(() => {
    const now = Date.now();
    let changed = false;
    for (const [userId, data] of Object.entries(db.managerOffice || {}) as [string, OfficeData][]) {
      for (const r of data.reminders || []) {
        if (!r.done && !r.notified && Date.parse(r.dueIso) <= now) {
          r.notified = true;
          changed = true;
          pushPortalNotification({ recipientId: userId, title: 'Lembrete', subtitle: r.text, targetSection: 'escritorio_gerente', targetId: r.id, dedupeKey: `lembrete:${r.id}`, dotColor: 'yellow' });
        }
      }
    }
    if (changed) save();
  }, 60_000).unref?.();
}
