import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSchedule } from '../src/server/adminBackups';
import { describeSpecialCapabilities } from '../src/components/PermissionSummary';

const u = (over: any) => ({ id: 'x', name: 'x', email: '', avatar: '', active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', ...over });

test('Backup: agenda aceita só valores seguros', () => {
  assert.deepEqual(sanitizeSchedule({ enabled: true, hour: 3, keep: 30 }), { enabled: true, hour: 3, keep: 30 });
  assert.deepEqual(sanitizeSchedule({ enabled: false, hour: 99, keep: 1 }), { enabled: false, hour: 23, keep: 3 });
  assert.equal(sanitizeSchedule({ hour: -5 }).hour, 0);
  assert.equal(sanitizeSchedule({ keep: 500 }).keep, 90);
  assert.equal(sanitizeSchedule({}).enabled, true);
});

test('Permissões: resumo em linguagem simples segue as regras reais', () => {
  const capsOf = (emp: any) => Object.fromEntries(describeSpecialCapabilities(emp).map((c) => [c.label, c.allowed]));
  const fin = capsOf(u({ accessProfile: 'FINANCEIRO', department: 'Financeiro', permissoesPaginas: ['financeiro'] }));
  assert.equal(fin['Confirmar pagamentos de fretes e requisições'], true);
  assert.equal(fin['Administração (usuários, backup, liberações)'], false);
  const adm = capsOf(u({ accessLevel: 'ADMINISTRADOR', department: 'Administrativo' }));
  assert.equal(adm['Administração (usuários, backup, liberações)'], true);
  assert.equal(adm['Atender chamados do RH'], false, 'nem o Administrador atende o RH');
  assert.equal(adm['Confirmar pagamentos de fretes e requisições'], true, 'regra 12/12: Administrador e Financeiro pagam');
  const rh = capsOf(u({ accessProfile: 'RH', department: 'Recursos Humanos' }));
  assert.equal(rh['Atender chamados do RH'], true);
});
