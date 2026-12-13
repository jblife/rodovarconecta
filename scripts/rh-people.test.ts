import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { registerRhPeople, completeness } from '../src/server/rhPeople';
import { hasPagePermission } from '../src/lib/permissions';

const user = (id: string, accessProfile: any, extra: any = {}): any => ({ id, name: id, email: `${id}@rodovar.test`, login: id, active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', department: 'Logística', roleTitle: 'Analista', accessProfile, ...extra });

test('RH · Pessoas: só RH, Diretoria e Administrador acessam', () => {
  assert.equal(hasPagePermission(user('rh', 'RH'), 'rh_pessoas'), true);
  assert.equal(hasPagePermission(user('dir', 'DIRETORIA', { accessLevel: 'DIRETORIA' }), 'rh_pessoas'), true);
  assert.equal(hasPagePermission(user('adm', undefined, { accessLevel: 'ADMINISTRADOR' }), 'rh_pessoas'), true);
  assert.equal(hasPagePermission(user('com', 'COMERCIAL'), 'rh_pessoas'), false);
  assert.equal(hasPagePermission(user('mon', 'MONITORAMENTO'), 'rh_pessoas'), false);
});

test('RH · Pessoas: ficha, contracheque em PDF e autoatendimento', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rodovar-rh-'));
  const users = [user('rh', 'RH'), user('ana', 'COMERCIAL'), user('beto', 'EXPEDICAO')];
  const app = express();
  app.use(express.json({ limit: '15mb' }));
  const auth = (req: any, _res: any, next: any) => { req.sessionUser = users.find((u) => u.id === req.headers['x-test-user']); next(); };
  registerRhPeople(app, { requireApprovedSession: auth, dataDir: dir, getUsers: () => users });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + (server.address() as any).port;
  const call = async (uid: string, p: string, body?: any, method?: string) => {
    const r = await fetch(base + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', 'x-test-user': uid }, body: body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
  };
  try {
    assert.equal((await call('ana', '/api/rh/painel')).status, 403);
    const imp = await call('rh', '/api/rh/importar-usuarios', {});
    assert.equal(imp.body.criadas, 3);
    const painel = (await call('rh', '/api/rh/painel')).body;
    const ana = painel.funcionarios.find((f: any) => f.userId === 'ana');
    assert.ok(ana && ana.completo < 100);

    // Colaborador novo criado no sistema entra sozinho nas listas do RH (sem clicar em "Trazer")
    users.push(user('caio', 'MONITORAMENTO'));
    const painel2 = (await call('rh', '/api/rh/painel')).body;
    assert.ok(painel2.funcionarios.some((f: any) => f.userId === 'caio' && f.status === 'ATIVO'), 'novo colaborador entra no RH');
    assert.equal(painel2.usuariosSemFicha.length, 0);
    assert.equal(painel2.funcionarios.filter((f: any) => f.userId === 'caio').length, 1, 'sem ficha duplicada');

    // CPF inventado é recusado; válido é aceito
    assert.equal((await call('rh', '/api/rh/funcionarios', { id: ana.id, nome: 'Ana Souza', cpf: '111.111.111-11' })).status, 400);
    const ok = await call('rh', '/api/rh/funcionarios', { id: ana.id, nome: 'Ana Souza', cpf: '529.982.247-25', telefone: '(71) 98765-4321', salarioCentavos: 350000, status: 'ATIVO' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.funcionario.cpf, '52998224725');
    // CPF repetido em outra ficha
    const beto = painel.funcionarios.find((f: any) => f.userId === 'beto');
    assert.equal((await call('rh', '/api/rh/funcionarios', { id: beto.id, nome: 'Beto', cpf: '52998224725' })).status, 409);

    // Contracheque: só PDF
    const notPdf = 'data:application/pdf;base64,' + Buffer.from('hello').toString('base64');
    assert.equal((await call('rh', `/api/rh/funcionarios/${ana.id}/contracheques`, { competencia: '2026-11', dataUrl: notPdf })).status, 400);
    const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n%%EOF').toString('base64');
    const cc = await call('rh', `/api/rh/funcionarios/${ana.id}/contracheques`, { competencia: '2026-11', fileName: 'nov.pdf', dataUrl: pdf });
    assert.equal(cc.status, 200);

    // Autoatendimento: Ana vê o dela; Beto não vê nada nem baixa o arquivo da Ana
    const meus = (await call('ana', '/api/rh/meus-contracheques')).body.contracheques;
    assert.equal(meus.length, 1);
    assert.equal((await call('beto', '/api/rh/meus-contracheques')).body.contracheques.length, 0);
    assert.equal((await call('beto', `/api/rh/arquivos/${cc.body.contracheque.fileId}`)).status, 403);
    const file = await call('ana', `/api/rh/arquivos/${cc.body.contracheque.fileId}`);
    assert.equal(file.status, 200);
    assert.ok(String(file.body).startsWith('%PDF'));
    const after = (await call('rh', '/api/rh/painel')).body.funcionarios.find((f: any) => f.id === ana.id);
    assert.ok(after.contracheques[0].visualizadoEm, 'RH vê que a Ana abriu o contracheque');
    assert.equal(completeness({ ...after, fotoId: undefined }) < 100, true);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
