import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { extractFreightProtocols, splitByProtocols } from '../src/lib/chatFreights';

test('Chat: detecção de protocolos de frete no texto', () => {
  assert.deepEqual(extractFreightProtocols('Olá, sobre o RDV-011 e o rdv-902.'), ['RDV-011', 'RDV-902']);
  assert.deepEqual(extractFreightProtocols('Rota ROTA-RDV-002 e autorização AUT-RDV-001'), []);
  assert.deepEqual(extractFreightProtocols('RDV-011RDV-012'), []);
  const parts = splitByProtocols('Ver RDV-011 agora');
  assert.deepEqual(parts, [
    { type: 'text', value: 'Ver ' },
    { type: 'protocol', value: 'RDV-011' },
    { type: 'text', value: ' agora' },
  ]);
});

test('Chat: busca e resolução de fretes respeitam o acesso e não expõem valores', async () => {
  process.env.RODOVAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-freights-'));
  const { registerUnifiedFreightRoutes } = await import('../src/server/unifiedFreightEngine');
  const user = (id: string, accessProfile: string) => ({
    id,
    name: id,
    accessProfile,
    department: accessProfile,
    roleTitle: accessProfile,
    accessLevel: 'FUNCIONARIO',
    active: true,
    approvalStatus: 'APROVADO',
    email: '',
    avatar: '',
  });
  const users: any[] = [user('com1', 'COMERCIAL'), user('com2', 'COMERCIAL'), user('fin', 'FINANCEIRO')];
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
  const base = 'http://127.0.0.1:' + (server.address() as any).port;
  const get = async (u: string, p: string) => {
    const r = await fetch(base + p, { headers: { 'x-user': u } });
    return { status: r.status, data: (await r.json()) as any };
  };
  try {
    const created = await fetch(base + '/api/meus-fretes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user': 'com1', 'x-idempotency-key': 'chat-1' },
      body: JSON.stringify({
        cliente: 'Cliente Chat Teste',
        origemCidadeUf: 'Salvador/BA',
        destinoCidadeUf: 'Recife/PE',
        enderecoColeta: 'Rua da coleta 123',
        tipoCarga: 'Carga seca',
        valorCobradoClienteCentavos: 150000,
      }),
    });
    const freight = ((await created.json()) as any).freight;
    assert.ok(freight?.protocol, 'frete criado');

    // Dono do frete encontra pela busca (por cliente) e pelo protocolo
    const own = await get('com1', '/api/mensagens/fretes?busca=chat%20teste');
    assert.equal(own.status, 200);
    assert.ok(own.data.fretes.some((f: any) => f.protocol === freight.protocol));
    const resolved = await get('com1', '/api/mensagens/fretes/protocolos?lista=' + freight.protocol);
    assert.equal(resolved.data.fretes.length, 1);
    assert.equal(resolved.data.fretes[0].cliente, 'Cliente Chat Teste');
    // Sem valores financeiros no resumo do chat
    const json = JSON.stringify(resolved.data.fretes[0]);
    assert.ok(!/valor|centavos/i.test(json), 'resumo do chat não pode ter valores: ' + json);

    // Outro comercial (sem acesso ao frete) não encontra nem resolve
    const other = await get('com2', '/api/mensagens/fretes?busca=chat%20teste');
    assert.equal(other.data.fretes.length, 0);
    const otherResolved = await get('com2', '/api/mensagens/fretes/protocolos?lista=' + freight.protocol);
    assert.equal(otherResolved.data.fretes.length, 0);

    // Financeiro vê todos os fretes (regra atual de acesso)
    const fin = await get('fin', '/api/mensagens/fretes/protocolos?lista=' + freight.protocol);
    assert.equal(fin.data.fretes.length, 1);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
