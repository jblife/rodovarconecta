// Auditoria inteligente: registra cada ação feita no sistema (acertos e erros), erros das telas,
// detecta falhas repetidas e avisa o administrador com uma sugestão clara do que fazer.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, NextFunction, Request, Response } from 'express';
import { resolveDataRoot } from './dataRoot.ts';

export interface AuditEvent {
  id: string;
  em: string;
  origem: 'SERVIDOR' | 'TELA';
  metodo: string;
  rota: string;
  modulo: string;
  acao: string;
  status: number;
  ok: boolean;
  ms: number;
  usuarioId?: string;
  usuarioNome?: string;
  perfil?: string;
  ip?: string;
  erro?: string;
  dica?: string;
}

export interface AuditAlert {
  id: string;
  em: string;
  chave: string;
  titulo: string;
  detalhe: string;
  dica: string;
  contagem: number;
  ultimaEm: string;
  resolvido: boolean;
  resolvidoPor?: string;
}

const MODULES: [RegExp, string][] = [
  [/^\/auth|^\/login|^\/logout|^\/session/, 'Acesso e login'],
  [/^\/unified-freights|^\/meus-fretes|^\/fretes|^\/freight/, 'Fretes'],
  [/^\/centro-logistico/, 'Centro Logístico'],
  [/^\/logistics-hub|^\/roteiriza/, 'Roteirização'],
  [/^\/mural/, 'Mural'],
  [/^\/requests|^\/requisicoes|^\/payment-requisitions/, 'Solicitações'],
  [/^\/pagamentos|^\/payments|^\/financeiro/, 'Financeiro'],
  [/^\/rh|^\/rh-external|^\/contracheque/, 'RH'],
  [/^\/agenda/, 'Agenda'],
  [/^\/mensagens|^\/direct-messages|^\/chat/, 'Mensagens'],
  [/^\/clientes|^\/customers/, 'Clientes'],
  [/^\/admin/, 'Administração'],
  [/^\/drivers|^\/motoristas/, 'Motoristas'],
  [/^\/notifications|^\/notificacoes/, 'Notificações'],
  [/^\/documentos|^\/documents/, 'Documentos'],
];
export function moduleOf(apiPath: string): string {
  const hit = MODULES.find(([re]) => re.test(apiPath));
  if (hit) return hit[1];
  const seg = apiPath.split('/').filter(Boolean)[0] || 'sistema';
  return seg.replace(/[-_]/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}
export function actionOf(method: string, apiPath: string): string {
  if (/login/.test(apiPath)) return 'Entrou no sistema';
  if (/logout/.test(apiPath)) return 'Saiu do sistema';
  if (/senha|password/.test(apiPath)) return 'Alterou senha';
  if (/upload|foto|anexo|attachment|video/.test(apiPath) && method === 'POST') return 'Enviou arquivo';
  return method === 'DELETE' ? 'Excluiu' : method === 'PUT' || method === 'PATCH' ? 'Alterou' : method === 'POST' ? 'Registrou' : 'Consultou';
}
/** O que fazer quando dá erro — em linguagem simples. */
export function hintFor(status: number, erro = ''): string {
  if (status === 0) return 'A tela perdeu a conexão com o servidor. Verifique a internet/rede e se o servidor está ligado.';
  if (status === 400) return 'Dados incompletos ou inválidos. Peça para conferir os campos obrigatórios do formulário.';
  if (status === 401) return 'Sessão expirada. A pessoa precisa sair e entrar de novo.';
  if (status === 403) return 'Perfil sem permissão para esta ação. Revise as permissões do usuário em Administração.';
  if (status === 404) return 'O registro não existe mais (pode ter sido excluído ou o link está antigo).';
  if (status === 409) return 'Conflito: o mesmo registro foi alterado ao mesmo tempo ou o envio foi repetido. Atualize a tela e tente de novo.';
  if (status === 413) return 'Arquivo grande demais. Reduza o tamanho antes de enviar.';
  if (status === 429) return 'Muitas tentativas seguidas. Aguarde alguns minutos.';
  if (status >= 500) return `Erro interno do servidor${erro ? '' : ''}. Veja a mensagem técnica e o horário; se repetir, reinicie o servidor e avise o suporte.`;
  return '';
}

const MAX_MEMORY = 20_000;
const KEEP_DAYS = 90;
const dir = () => path.join(resolveDataRoot(), 'data', 'auditoria');
const dayOf = (iso: string) => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 10);

export class AuditTrail {
  events: AuditEvent[] = [];
  alerts: AuditAlert[] = [];
  private pending: AuditEvent[] = [];
  private timer: NodeJS.Timeout | null = null;
  constructor(private persist = true, private onAlert?: (a: AuditAlert) => void) {
    if (persist) this.loadRecent();
  }
  private loadRecent() {
    try {
      this.alerts = JSON.parse(fs.readFileSync(path.join(dir(), 'alertas.json'), 'utf8'));
    } catch {
      this.alerts = [];
    }
    try {
      const today = dayOf(new Date().toISOString());
      this.events = this.readDay(today).slice(-MAX_MEMORY);
    } catch {
      this.events = [];
    }
  }
  readDay(dia: string): AuditEvent[] {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return [];
    try {
      return fs
        .readFileSync(path.join(dir(), `${dia}.jsonl`), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => {
          try {
            return JSON.parse(l);
          } catch {
            return null;
          }
        })
        .filter(Boolean);
    } catch {
      return [];
    }
  }
  days(): string[] {
    try {
      return fs.readdirSync(dir()).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).map((f) => f.slice(0, 10)).sort().reverse();
    } catch {
      return [];
    }
  }
  record(e: Omit<AuditEvent, 'id' | 'em' | 'dica'> & { em?: string }): AuditEvent {
    const ev: AuditEvent = { id: crypto.randomUUID(), em: e.em || new Date().toISOString(), ...e, erro: e.erro ? String(e.erro).slice(0, 400) : undefined, dica: e.ok ? undefined : hintFor(e.status, e.erro) };
    this.events.push(ev);
    if (this.events.length > MAX_MEMORY) this.events.splice(0, this.events.length - MAX_MEMORY);
    if (this.persist) {
      this.pending.push(ev);
      if (!this.timer) this.timer = setTimeout(() => this.flush(), 2000);
      this.timer.unref?.();
    }
    if (!ev.ok) this.detect(ev);
    return ev;
  }
  flush() {
    this.timer = null;
    if (!this.pending.length) return;
    const batch = this.pending.splice(0);
    try {
      fs.mkdirSync(dir(), { recursive: true });
      const byDay = new Map<string, string[]>();
      for (const e of batch) byDay.set(dayOf(e.em), [...(byDay.get(dayOf(e.em)) || []), JSON.stringify(e)]);
      for (const [d, lines] of byDay) fs.appendFileSync(path.join(dir(), `${d}.jsonl`), lines.join('\n') + '\n');
      this.prune();
    } catch {
      /* auditoria nunca derruba o sistema */
    }
  }
  private prune() {
    const keep = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
    for (const d of this.days()) if (d < keep) fs.rmSync(path.join(dir(), `${d}.jsonl`), { force: true });
  }
  private saveAlerts() {
    if (!this.persist) return;
    try {
      fs.mkdirSync(dir(), { recursive: true });
      fs.writeFileSync(path.join(dir(), 'alertas.json'), JSON.stringify(this.alerts.slice(0, 300)));
    } catch {
      /* ignora */
    }
  }
  /** Falhas repetidas na mesma rota/mensagem em 10 minutos viram um alerta (um por problema, sem spam). */
  private detect(ev: AuditEvent) {
    const since = Date.now() - 10 * 60_000;
    const serious = ev.status >= 500 || ev.status === 0 || ev.origem === 'TELA';
    const key = `${ev.origem}:${ev.metodo}:${ev.rota.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}|\d{3,}/gi, ':id')}:${ev.status >= 500 ? '5xx' : ev.status}:${(ev.erro || '').slice(0, 80)}`;
    const same = this.events.filter((e) => !e.ok && Date.parse(e.em) >= since && `${e.origem}:${e.metodo}:${e.rota.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}|\d{3,}/gi, ':id')}:${e.status >= 500 ? '5xx' : e.status}:${(e.erro || '').slice(0, 80)}` === key).length;
    // Tela que quebrou na mão de alguém ou falha do servidor: avisa já na primeira vez
    const urgent = ev.status >= 500 || /^Tela quebrou/.test(ev.erro || '');
    const threshold = urgent ? 1 : serious ? 3 : 8;
    if (same < threshold) return;
    const open = this.alerts.find((a) => a.chave === key && !a.resolvido);
    if (open) {
      open.contagem = same;
      open.ultimaEm = ev.em;
      this.saveAlerts();
      return;
    }
    const a: AuditAlert = {
      id: crypto.randomUUID(),
      em: ev.em,
      chave: key,
      titulo: `${ev.origem === 'TELA' ? (same > 1 ? 'Erro repetido na tela' : 'Tela quebrou') : ev.status >= 500 ? (same > 1 ? 'Falha repetida no servidor' : 'Falha no servidor') : 'Erro repetido'} · ${ev.modulo}`,
      detalhe: `${same > 1 ? `${same}× em 10 min — ` : `${ev.usuarioNome ? `${ev.usuarioNome}: ` : ''}`}${ev.acao} (${ev.metodo} ${ev.rota})${ev.erro ? `: ${ev.erro}` : ''}`,
      dica: ev.dica || hintFor(ev.status, ev.erro),
      contagem: same,
      ultimaEm: ev.em,
      resolvido: false,
    };
    this.alerts.unshift(a);
    this.saveAlerts();
    try {
      this.onAlert?.(a);
    } catch {
      /* aviso é opcional */
    }
  }
  resolve(id: string, by: string): boolean {
    const a = this.alerts.find((x) => x.id === id);
    if (!a) return false;
    a.resolvido = true;
    a.resolvidoPor = by;
    this.saveAlerts();
    return true;
  }
}

/** Resumo para o painel: taxa de acerto, módulos, pessoas e problemas mais frequentes. */
export function summarize(events: AuditEvent[]) {
  const total = events.length;
  const erros = events.filter((e) => !e.ok);
  const by = (key: (e: AuditEvent) => string, list: AuditEvent[]) => {
    const m = new Map<string, { nome: string; total: number; erros: number }>();
    for (const e of list) {
      const k = key(e) || '—';
      const c = m.get(k) || { nome: k, total: 0, erros: 0 };
      c.total++;
      if (!e.ok) c.erros++;
      m.set(k, c);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  };
  const problemas = new Map<string, { titulo: string; dica: string; contagem: number; ultimaEm: string; status: number; modulo: string }>();
  for (const e of erros) {
    const k = `${e.status}:${e.modulo}:${(e.erro || '').slice(0, 80)}`;
    const p = problemas.get(k) || { titulo: e.erro || `Erro ${e.status} em ${e.acao.toLowerCase()}`, dica: e.dica || '', contagem: 0, ultimaEm: e.em, status: e.status, modulo: e.modulo };
    p.contagem++;
    if (e.em > p.ultimaEm) p.ultimaEm = e.em;
    problemas.set(k, p);
  }
  const porHora = Array.from({ length: 24 }, (_, h) => ({ hora: h, total: 0, erros: 0 }));
  for (const e of events) {
    const h = new Date(Date.parse(e.em) - 3 * 3_600_000).getUTCHours();
    porHora[h].total++;
    if (!e.ok) porHora[h].erros++;
  }
  return {
    total,
    acertos: total - erros.length,
    erros: erros.length,
    taxaAcerto: total ? Math.round(((total - erros.length) / total) * 1000) / 10 : 100,
    errosServidor: erros.filter((e) => e.status >= 500).length,
    errosTela: erros.filter((e) => e.origem === 'TELA').length,
    pessoas: new Set(events.map((e) => e.usuarioId).filter(Boolean)).size,
    tempoMedioMs: total ? Math.round(events.reduce((n, e) => n + e.ms, 0) / total) : 0,
    porModulo: by((e) => e.modulo, events).slice(0, 12),
    porUsuario: by((e) => e.usuarioNome || 'Sem sessão', events).slice(0, 12),
    problemas: [...problemas.values()].sort((a, b) => b.contagem - a.contagem).slice(0, 10),
    porHora,
  };
}

const SKIP = /^\/(tempo-real|health|neon\/health|presence|ping|admin\/auditoria)/;

export function auditMiddleware(trail: AuditTrail) {
  return (req: Request, res: Response, next: NextFunction) => {
    const p = req.path;
    if (SKIP.test(p)) return next();
    const start = Date.now();
    let errMsg = '';
    const origJson = res.json.bind(res);
    (res as any).json = (body: any) => {
      if (res.statusCode >= 400 && body && typeof body === 'object') errMsg = String(body.error || body.message || '');
      return origJson(body);
    };
    res.on('finish', () => {
      const write = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS';
      if (!write && res.statusCode < 500) return;
      const u: any = (req as any).sessionUser;
      trail.record({
        origem: 'SERVIDOR',
        metodo: req.method,
        rota: p.slice(0, 160),
        modulo: moduleOf(p),
        acao: actionOf(req.method, p),
        status: res.statusCode,
        ok: res.statusCode < 400,
        ms: Date.now() - start,
        usuarioId: u?.id,
        usuarioNome: u?.name,
        perfil: u?.accessProfile || u?.accessLevel,
        ip: req.ip,
        erro: errMsg || undefined,
      });
    });
    next();
  };
}

export function registerAuditTrail(app: Express, trail: AuditTrail, guard: any, requireAdmin: any) {
  const perUser = new Map<string, number[]>();
  app.post('/api/auditoria/erro-tela', guard, (req: any, res) => {
    const u = req.sessionUser;
    const now = Date.now();
    const recent = (perUser.get(u.id) || []).filter((t) => now - t < 60_000);
    if (recent.length >= 20) return res.status(202).json({ ok: true, ignorado: true });
    perUser.set(u.id, [...recent, now]);
    const b = req.body || {};
    const tela = String(b.tela || '').slice(0, 80);
    trail.record({
      origem: 'TELA',
      metodo: 'TELA',
      rota: tela ? `/${tela}` : '/tela',
      modulo: tela ? moduleOf(`/${tela}`) : 'Tela',
      acao: b.tipo === 'rede' ? 'Falha de conexão' : 'Erro na tela',
      status: b.tipo === 'rede' ? 0 : 520,
      ok: false,
      ms: 0,
      usuarioId: u.id,
      usuarioNome: u.name,
      perfil: u.accessProfile || u.accessLevel,
      ip: req.ip,
      erro: String(b.mensagem || 'Erro sem mensagem').slice(0, 400),
    });
    res.json({ ok: true });
  });
  app.get('/api/admin/auditoria', requireAdmin, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    trail.flush();
    const today = dayOf(new Date().toISOString());
    const dia = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.dia || '')) ? String(req.query.dia) : today;
    const base = dia === today ? trail.events.filter((e) => dayOf(e.em) === today) : trail.readDay(dia);
    const filtro = String(req.query.filtro || 'todos');
    const q = String(req.query.q || '').toLocaleLowerCase('pt-BR').trim();
    const modulo = String(req.query.modulo || '');
    const rows = base
      .filter((e) => (filtro === 'erros' ? !e.ok : filtro === 'acertos' ? e.ok : true))
      .filter((e) => !modulo || e.modulo === modulo)
      .filter((e) => !q || [e.usuarioNome, e.acao, e.modulo, e.rota, e.erro, String(e.status)].join(' ').toLocaleLowerCase('pt-BR').includes(q))
      .slice(-500)
      .reverse();
    res.json({ dia, dias: [...new Set([today, ...trail.days()])].slice(0, 90), resumo: summarize(base), eventos: rows, alertas: trail.alerts.slice(0, 50) });
  });
  app.post('/api/admin/auditoria/alertas/:id/resolver', requireAdmin, (req: any, res) => {
    if (!trail.resolve(String(req.params.id), req.sessionUser?.name || 'Administrador')) return res.status(404).json({ error: 'Alerta não encontrado.' });
    res.json({ ok: true, alertas: trail.alerts.slice(0, 50) });
  });
}

/** Quedas registradas pelo supervisor (scripts/supervisor.mjs): viram alerta no sino do administrador ao religar. */
export function reportSupervisorCrashes(trail: AuditTrail) {
  const files = [...new Set([path.join(resolveDataRoot(), 'data', 'logs', 'quedas-pendentes.json'), path.join(process.cwd(), 'data', 'logs', 'quedas-pendentes.json')])];
  for (const f of files) {
    try {
      if (!fs.existsSync(f)) continue;
      const lista: { em: string; codigo: number | null; sinal: string | null; ligadoPorSegundos: number }[] = JSON.parse(fs.readFileSync(f, 'utf8'));
      fs.unlinkSync(f);
      for (const q of lista.slice(-5)) {
        const quando = new Date(q.em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
        trail.record({
          origem: 'SERVIDOR',
          metodo: 'SISTEMA',
          rota: '/servidor',
          modulo: 'Servidor',
          acao: 'Servidor caiu e foi religado sozinho',
          status: 503,
          ok: false,
          ms: 0,
          erro: `Queda em ${quando} (código ${q.codigo ?? '—'}${q.sinal ? `, sinal ${q.sinal}` : ''}, estava ligado havia ${q.ligadoPorSegundos} s). Veja data/logs/supervisor.log.`,
        });
      }
    } catch {
      /* aviso é opcional */
    }
  }
}
