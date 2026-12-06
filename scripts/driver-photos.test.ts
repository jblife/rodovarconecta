import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { driverPhotoKey, parsePhotoDataUrl, registerDriverPhotos } from '../src/server/driverPhotos';

const PNG = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString('base64');

test('chave da foto: CPF primeiro, depois nome sem acento', () => {
  assert.equal(driverPhotoKey('581.470.369-57', 'Fernando'), 'cpf:58147036957');
  assert.equal(driverPhotoKey('', 'José  Cláudio'), 'nome:jose claudio');
  assert.equal(driverPhotoKey('123', 'Jo'), '');
});

test('foto precisa ser imagem de verdade', () => {
  assert.ok(!('error' in parsePhotoDataUrl(PNG)));
  assert.ok('error' in parsePhotoDataUrl('data:image/png;base64,' + Buffer.from('<svg>').toString('base64')));
  assert.ok('error' in parsePhotoDataUrl('nada'));
});

test('rotas: monitoramento salva, todos veem, sem permissão não troca', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fotos-'));
  const users: Record<string, any> = {
    mon: { id: 'mon', name: 'Mon', login: 'mon', active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', department: 'Logística', accessProfile: 'MONITORAMENTO' },
    fin: { id: 'fin', name: 'Fin', login: 'fin', active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', department: 'Financeiro', accessProfile: 'FINANCEIRO' },
  };
  const app = express();
  app.use(express.json({ limit: '6mb' }));
  const requireApprovedSession = (req: any, _res: any, next: any) => {
    req.sessionUser = users[String(req.headers['x-user'])];
    next();
  };
  registerDriverPhotos(app, { requireApprovedSession, dataDir: dir });
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  const call = (user: string, method: string, p: string, body?: unknown) =>
    fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'x-user': user }, body: body ? JSON.stringify(body) : undefined });
  try {
    assert.equal((await call('fin', 'POST', '/api/motoristas/foto', { nome: 'Paulo Dias', foto: PNG })).status, 403);
    assert.equal((await call('mon', 'POST', '/api/motoristas/foto', { cpf: '58147036957', nome: 'Paulo Dias', foto: PNG })).status, 200);
    const got = await call('fin', 'GET', '/api/motoristas/foto?cpf=581.470.369-57&nome=');
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/png');
    assert.equal((await call('fin', 'GET', '/api/motoristas/foto?cpf=&nome=Outro')).status, 404);
    assert.equal((await call('mon', 'DELETE', '/api/motoristas/foto?cpf=58147036957')).status, 200);
    assert.equal((await call('fin', 'GET', '/api/motoristas/foto?cpf=58147036957')).status, 404);
  } finally {
    srv.close();
  }
});
