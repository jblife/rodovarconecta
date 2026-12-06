import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCsv, complianceCsv, csvCell, dossierHtml, dueSituation, globalReadRate, readStats, safeInvites } from '../src/lib/corporateReports';

const emp = (id: string, department: string, active = true) => ({ id, name: `Pessoa ${id}`, department, active, roleTitle: 'Analista', location: 'BA - Salvador' }) as any;
const ann = (id: string, targetAudience: string, readers: string[], extra: any = {}) => ({ id, title: `Comunicado ${id}`, category: 'Geral', priority: 'Normal', targetAudience, requireReadConfirmation: true, archived: false, createdAtIso: '2026-12-01T12:00:00Z', readReceipts: readers.map((userId) => ({ userId })), ...extra }) as any;

test('exportação: célula CSV não quebra o Excel nem vira fórmula', () => {
  assert.equal(csvCell('a;b'), '"a;b"');
  assert.equal(csvCell('diz "oi"'), '"diz ""oi"""');
  assert.equal(csvCell('linha1\nlinha2'), '"linha1 linha2"');
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  const csv = buildCsv(['A', 'B'], [[1, 'x']]);
  assert.ok(csv.startsWith('﻿"A";"B"\r\n"1";"x"'));
});

test('exportação: adesão conta só o público ativo do comunicado, uma vez por pessoa', () => {
  const employees = [emp('1', 'Comercial'), emp('2', 'Comercial'), emp('3', 'Financeiro'), emp('4', 'Comercial', false)];
  const a = ann('c1', 'Comercial', ['1', '1', '3', '4']); // repetido, de outro setor e inativo não contam
  const s = readStats(a, employees);
  assert.equal(s.publico, 2);
  assert.equal(s.confirmados, 1);
  assert.equal(s.taxa, 50);
  assert.equal(globalReadRate([a, ann('c2', 'Todos', ['1', '2', '3'], { archived: true })], employees), 50);
  assert.equal(globalReadRate([], employees), null);
  const m = complianceCsv(employees, [a], []);
  assert.equal(m.trim().split('\r\n').length, 4); // cabeçalho + 3 ativos
});

test('exportação: situação do prazo 48h e convites sem token', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  const r = (due: string, status = 'Aberta') => ({ status, currentDueAtIso: due }) as any;
  assert.equal(dueSituation(r('2026-12-05T10:00:00Z'), now).situacao, 'Vencida');
  assert.equal(dueSituation(r('2026-12-05T18:00:00Z'), now).situacao, 'Vence em até 8h');
  assert.equal(dueSituation(r('2026-12-07T12:00:00Z'), now).situacao, 'No prazo');
  assert.equal(dueSituation(r('2026-12-01T12:00:00Z', 'Concluída'), now).situacao, 'Concluída');
  const inv = safeInvites([{ id: 'i', token: 'segredo', email: 'x@y' } as any]);
  assert.equal('token' in inv[0], false);
  const html = dossierHtml({ emissor: '<b>Adm</b>', announcements: [], employees: [], requests: [], auditLogs: [] });
  assert.ok(html.includes('&lt;b&gt;Adm&lt;/b&gt;') && html.includes('window.print'));
});
