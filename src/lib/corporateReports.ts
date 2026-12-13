// Relatórios corporativos (Administração → Relatórios): CSV que abre certo no Excel brasileiro
// e números calculados sobre o público real de cada comunicado (só colaboradores ativos).
import type { Announcement, AuditLog, Employee, EmployeeInvite, InternalRequest } from '../types';

/** Célula CSV segura: sempre entre aspas, aspas dobradas, sem quebra de linha e sem fórmula (=, +, -, @). */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  s = s.replace(/\r?\n|\r/g, ' ').trim();
  if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** CSV com BOM (acentos no Excel), separador ";" e quebra de linha do Windows. */
export function buildCsv(header: string[], rows: unknown[][]): string {
  return '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

export const dateTimeBr = (iso?: string) => {
  if (!iso) return '';
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString('pt-BR', { timeZone: 'America/Bahia' }) : String(iso);
};

/** Colaboradores ativos que precisam ler o comunicado (Todos ou o setor do comunicado). */
export function audienceOf(a: Announcement, employees: Employee[]): Employee[] {
  return employees.filter((e) => e.active !== false && (a.targetAudience === 'Todos' || e.department === a.targetAudience));
}

/** Confirmações válidas: uma por pessoa, só de quem é do público. */
export function readStats(a: Announcement, employees: Employee[]) {
  const publico = audienceOf(a, employees);
  const ids = new Set(publico.map((e) => e.id));
  const confirmados = new Set((a.readReceipts || []).map((r) => r.userId).filter((id) => ids.has(id)));
  const pendentes = publico.filter((e) => !confirmados.has(e.id));
  const taxa = publico.length ? Math.round((confirmados.size / publico.length) * 100) : 0;
  return { publico: publico.length, confirmados: confirmados.size, pendentes, taxa };
}

/** Adesão global aos comunicados obrigatórios vigentes (soma confirmados ÷ soma do público). */
export function globalReadRate(announcements: Announcement[], employees: Employee[]): number | null {
  let pub = 0;
  let ok = 0;
  for (const a of announcements) {
    if (a.archived || !a.requireReadConfirmation) continue;
    const s = readStats(a, employees);
    pub += s.publico;
    ok += s.confirmados;
  }
  return pub ? Math.round((ok / pub) * 100) : null;
}

export type DueSituation = 'Concluída' | 'Cancelada' | 'Vencida' | 'Vence em até 8h' | 'No prazo';
export function dueSituation(r: InternalRequest, now = Date.now()): { situacao: DueSituation; horas: number | null } {
  if (r.status === 'Concluída') return { situacao: 'Concluída', horas: null };
  if (r.status === 'Cancelada') return { situacao: 'Cancelada', horas: null };
  const due = Date.parse(r.currentDueAtIso);
  if (!Number.isFinite(due)) return { situacao: 'No prazo', horas: null };
  const h = Math.round((due - now) / 3_600_000);
  return { situacao: h < 0 ? 'Vencida' : h <= 8 ? 'Vence em até 8h' : 'No prazo', horas: h };
}

export function readsCsv(announcements: Announcement[], employees: Employee[]): string {
  const rows = announcements.map((a) => {
    const s = readStats(a, employees);
    return [a.id, a.title, a.category, a.priority, a.targetAudience, a.requireReadConfirmation ? 'Sim' : 'Não', a.archived ? 'Arquivado' : 'Vigente', dateTimeBr(a.createdAtIso), s.publico, s.confirmados, s.pendentes.length, a.requireReadConfirmation ? `${s.taxa}%` : 'Não exige'];
  });
  return buildCsv(['ID Comunicado', 'Título', 'Categoria', 'Prioridade', 'Público', 'Exige confirmação', 'Situação', 'Publicado em', 'Pessoas no público (ativas)', 'Confirmaram', 'Faltam', 'Adesão'], rows);
}

export function requestsCsv(requests: InternalRequest[], now = Date.now()): string {
  const rows = requests.map((r) => {
    const d = dueSituation(r, now);
    return [r.protocol, r.subject, r.requesterName, r.requesterDepartment, r.targetDepartment, r.priority, r.status, r.escalatedToDiretoria ? 'Sim' : 'Não', dateTimeBr(r.createdAtIso), dateTimeBr(r.originalDueAtIso), dateTimeBr(r.currentDueAtIso), d.situacao, d.horas === null ? '' : d.horas];
  });
  return buildCsv(['Protocolo', 'Assunto', 'Solicitante', 'Setor solicitante', 'Setor destino', 'Prioridade', 'Andamento', 'Escalonado à Diretoria', 'Aberto em', 'Prazo original', 'Prazo atual', 'Situação do prazo', 'Horas restantes'], rows);
}

export function auditCsv(logs: AuditLog[]): string {
  return buildCsv(['ID', 'Data e hora', 'Ação', 'Responsável', 'Perfil', 'Detalhes'], logs.map((l) => [l.id, l.timestamp, l.action, l.actor, l.role, l.details]));
}

export function complianceCsv(employees: Employee[], announcements: Announcement[], requests: InternalRequest[]): string {
  const vigentes = announcements.filter((a) => !a.archived && a.requireReadConfirmation);
  const rows = employees
    .filter((e) => e.active !== false)
    .map((e) => {
      const deles = vigentes.filter((a) => a.targetAudience === 'Todos' || a.targetAudience === e.department);
      const ok = deles.filter((a) => (a.readReceipts || []).some((r) => r.userId === e.id)).length;
      const pend = deles.length - ok;
      const score = deles.length ? Math.round((ok / deles.length) * 100) : 100;
      const chamados = requests.filter((r) => (r.requesterId ? r.requesterId === e.id : r.requesterName === e.name)).length;
      const sit = score === 100 ? 'Em dia' : score >= 70 ? 'Com pendência' : 'Precisa de ação';
      return [e.name, e.roleTitle, e.department, e.location, deles.length, ok, pend, `${score}%`, chamados, sit];
    });
  return buildCsv(['Colaborador', 'Cargo', 'Setor', 'Unidade', 'Comunicados obrigatórios', 'Confirmados', 'Pendentes', 'Conformidade', 'Chamados abertos', 'Situação'], rows);
}

/** Convites sem o token de ativação (o token dá acesso: não pode sair num arquivo). */
export const safeInvites = (invites: EmployeeInvite[]) => invites.map(({ token: _t, ...rest }) => rest);

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Dossiê da Diretoria em A4, pronto para "Salvar como PDF" na janela de impressão. */
export function dossierHtml(p: { emissor: string; announcements: Announcement[]; employees: Employee[]; requests: InternalRequest[]; auditLogs: AuditLog[]; now?: number }): string {
  const now = p.now ?? Date.now();
  const ativos = p.employees.filter((e) => e.active !== false).length;
  const taxa = globalReadRate(p.announcements, p.employees);
  const vig = p.announcements.filter((a) => !a.archived && a.requireReadConfirmation);
  const sit = p.requests.map((r) => dueSituation(r, now).situacao);
  const n = (k: DueSituation) => sit.filter((x) => x === k).length;
  const linhasCom = vig
    .map((a) => {
      const s = readStats(a, p.employees);
      return `<tr><td>${esc(a.title)}</td><td>${esc(a.targetAudience)}</td><td class="n">${s.confirmados}/${s.publico}</td><td class="n">${s.taxa}%</td><td>${esc(s.pendentes.map((e) => e.name).join(', ') || 'Ninguém')}</td></tr>`;
    })
    .join('');
  const linhasLog = p.auditLogs.slice(0, 15).map((l) => `<tr><td>${esc(l.timestamp)}</td><td>${esc(l.action)}</td><td>${esc(l.actor)}</td><td>${esc(l.details)}</td></tr>`).join('');
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Dossiê Executivo da Diretoria — RODOVAR</title>
<style>@page{size:A4;margin:14mm}body{font:12px/1.45 Inter,Arial,sans-serif;color:#111827;margin:0}h1{font-size:20px;margin:0}h2{font-size:14px;margin:18px 0 6px;border-bottom:2px solid #FFD400;padding-bottom:3px}
.top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #111827;padding-bottom:8px}.muted{color:#6b7280}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:12px}.kpi{border:1px solid #e5e7eb;border-radius:8px;padding:8px}.kpi b{display:block;font-size:20px}
table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #e5e7eb;padding:5px 6px;text-align:left;vertical-align:top}th{background:#f3f4f6;font-size:11px;text-transform:uppercase}.n{text-align:right;white-space:nowrap}</style></head><body>
<div class="top"><div><h1>RODOVAR CONECTA · Dossiê Executivo da Diretoria</h1><div class="muted">Comunicados obrigatórios, prazo de 48h e trilha de auditoria</div></div><div class="muted">Emitido em ${esc(dateTimeBr(new Date(now).toISOString()))}<br>por ${esc(p.emissor)}</div></div>
<div class="kpis"><div class="kpi"><span class="muted">Colaboradores ativos</span><b>${ativos}</b></div><div class="kpi"><span class="muted">Adesão às leituras obrigatórias</span><b>${taxa === null ? '—' : taxa + '%'}</b></div><div class="kpi"><span class="muted">Chamados vencidos</span><b>${n('Vencida')}</b></div><div class="kpi"><span class="muted">Chamados concluídos</span><b>${n('Concluída')}/${p.requests.length}</b></div></div>
<h2>Comunicados obrigatórios vigentes</h2>${vig.length ? `<table><thead><tr><th>Comunicado</th><th>Público</th><th class="n">Confirmaram</th><th class="n">Adesão</th><th>Faltam</th></tr></thead><tbody>${linhasCom}</tbody></table>` : '<p class="muted">Nenhum comunicado obrigatório vigente.</p>'}
<h2>Chamados internos (prazo 48h)</h2><p>No prazo: <b>${n('No prazo')}</b> · Vencem em até 8h: <b>${n('Vence em até 8h')}</b> · Vencidos: <b>${n('Vencida')}</b> · Concluídos: <b>${n('Concluída')}</b> · Cancelados: <b>${n('Cancelada')}</b> · Escalonados à Diretoria: <b>${p.requests.filter((r) => r.escalatedToDiretoria).length}</b></p>
<h2>Últimos registros da auditoria</h2>${linhasLog ? `<table><thead><tr><th>Quando</th><th>Ação</th><th>Quem</th><th>Detalhes</th></tr></thead><tbody>${linhasLog}</tbody></table>` : '<p class="muted">Sem registros.</p>'}
<script>window.addEventListener('load',function(){setTimeout(function(){window.print()},300)})</script></body></html>`;
}
