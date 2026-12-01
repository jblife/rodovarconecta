import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {
  MONITORING_GRANT_ID,
  canOperateMonitoring,
  hasMonitoringGrant,
  hasPagePermission,
} from '../src/lib/permissions';

const base = (over: any) => ({
  active: true,
  approvalStatus: 'APROVADO',
  accessLevel: 'FUNCIONARIO',
  name: 'x',
  email: '',
  avatar: '',
  ...over,
});

test('Habilitação individual de MONITORAMENTO pelo administrador', () => {
  // Gerente comercial (não é de Logística): sem a chave não monitora
  const gerente = base({ id: 'luciano', department: 'Comercial', roleTitle: 'Gerente Comercial', accessProfile: 'COMERCIAL' });
  assert.equal(canOperateMonitoring(gerente), false);
  assert.equal(hasPagePermission(gerente, 'fretes_ativos'), true, 'Fretes Ativos é padrão do Comercial');

  // Com a chave ligada (lista só com a habilitação): monitora e mantém as páginas do perfil
  const habilitado = { ...gerente, permissoesPaginas: [MONITORING_GRANT_ID] };
  assert.equal(hasMonitoringGrant(habilitado), true);
  assert.equal(canOperateMonitoring(habilitado), true);
  assert.equal(hasPagePermission(habilitado, 'fretes_ativos'), true);
  assert.equal(hasPagePermission(habilitado, 'fretes_comercial'), true, 'mantém o acesso do próprio perfil');
  assert.equal(hasPagePermission(habilitado, 'administracao'), false);

  // Com lista explícita de páginas + chave: respeita a lista e acrescenta o Monitoramento
  const explicito = { ...gerente, permissoesPaginas: ['inicio', 'fretes_comercial', MONITORING_GRANT_ID] };
  assert.equal(hasPagePermission(explicito, 'fretes_comercial'), true);
  assert.equal(hasPagePermission(explicito, 'financeiro'), false);
  assert.equal(canOperateMonitoring(explicito), true);

  // Conta inativa ou pendente nunca opera, mesmo com a chave
  assert.equal(canOperateMonitoring({ ...habilitado, active: false }), false);
  assert.equal(canOperateMonitoring({ ...habilitado, approvalStatus: 'PENDENTE' }), false);
});

test('Funcionário habilitado aparece na lista de operadores da Expedição', async () => {
  process.env.RODOVAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'mon-grant-'));
  const { registerUnifiedFreightRoutes } = await import('../src/server/unifiedFreightEngine');
  const users: any[] = [
    base({ id: 'com', name: 'com', accessProfile: 'COMERCIAL', department: 'Comercial', roleTitle: 'Comercial' }),
    base({ id: 'genivaldo', name: 'Genivaldo', accessProfile: 'COMERCIAL', department: 'Comercial', roleTitle: 'Gerente', permissoesPaginas: [MONITORING_GRANT_ID] }),
    base({ id: 'semchave', name: 'Sem chave', accessProfile: 'COMERCIAL', department: 'Comercial', roleTitle: 'Gerente' }),
  ];
  const app = express();
  app.use(express.json());
  registerUnifiedFreightRoutes(
    app,
    (req: any, _res: any, next: any) => {
      req.sessionUser = users.find((u) => u.id === req.headers['x-user']);
      next();
    },
    () => users,
    () => {}
  );
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  try {
    const url = 'http://127.0.0.1:' + (server.address() as any).port + '/api/meus-fretes/operators';
    const res = await fetch(url, { headers: { 'x-user': 'com' } });
    const data: any = await res.json();
    const ids = (data.monitoramentoOperators || []).map((u: any) => u.id);
    assert.ok(ids.includes('genivaldo'), 'funcionário com a chave deve estar na lista: ' + JSON.stringify(ids));
    assert.ok(!ids.includes('semchave'), 'funcionário sem a chave não deve estar na lista');
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
