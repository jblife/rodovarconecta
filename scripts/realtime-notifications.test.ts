// Tempo real: cada aviso criado no fluxo do frete chega na hora (SSE) só para quem deve receber,
// e toda mudança de etapa avisa a página "Fluxo de Notificações entre Setores".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rodovar-rt-'));
process.env.RODOVAR_DATA_ROOT = root;

const user = (id: string, accessProfile: any, department: string): any => ({ id, name: id, login: id, active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', department, accessProfile });
const users = [user('com', 'COMERCIAL', 'Comercial'), user('exp', 'EXPEDICAO', 'Expedição'), user('mon', 'MONITORAMENTO', 'Monitoramento'), user('emi', 'EMISSAO', 'Emissão de Documentos'), user('fin', 'FINANCEIRO', 'Financeiro')];

async function waitFor(pred: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return pred();
}

async function startApp() {
  const engine = await import('../src/server/unifiedFreightEngine');
  const { registerRealtimeRoutes } = await import('../src/server/realtimeBus');
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  const auth = (req: any, res: any, next: any) => {
    req.sessionUser = users.find((u) => u.id === req.headers['x-test-user']);
    if (!req.sessionUser) return res.status(401).json({ error: 'Sessão inválida.' });
    next();
  };
  engine.registerUnifiedFreightRoutes(app, auth, () => users, () => {});
  registerRealtimeRoutes(app, auth, 200);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + (server.address() as any).port;
  return { server, base, engine };
}

/** Abre a conexão ao vivo de uma pessoa e guarda os eventos recebidos. */
async function openStream(base: string, uid: string) {
  const ctrl = new AbortController();
  const r = await fetch(base + '/api/tempo-real/eventos', { headers: { 'x-test-user': uid }, signal: ctrl.signal });
  const events: string[] = [];
  if (r.ok && r.body) {
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const m = chunk.match(/^event: (\w+)/m);
            if (m) events.push(m[1]);
          }
        }
      } catch {
        /* conexão fechada */
      }
    })();
  }
  return { status: r.status, type: r.headers.get('content-type') || '', events, close: () => ctrl.abort() };
}

test('tempo real: aviso chega na hora só para quem deve receber e o fluxo é atualizado', async () => {
  const { server, base } = await startApp();
  let seq = 0;
  const call = async (uid: string, p: string, body?: any, method = 'POST') => {
    const r = await fetch(base + p, { method: body ? method : 'GET', headers: { 'Content-Type': 'application/json', 'x-test-user': uid, 'x-idempotency-key': 'rt' + ++seq }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  const streams: Record<string, Awaited<ReturnType<typeof openStream>>> = {};
  try {
    for (const u of ['com', 'exp', 'mon', 'fin']) streams[u] = await openStream(base, u);
    for (const u of Object.keys(streams)) {
      assert.equal(streams[u].status, 200);
      assert.match(streams[u].type, /text\/event-stream/);
      assert.ok(await waitFor(() => streams[u].events.includes('pronto')), `${u}: conexão ao vivo pronta`);
    }

    // 1. Comercial cria e envia para a Expedição → Expedição recebe o aviso na hora
    const t0 = Date.now();
    const created = await call('com', '/api/meus-fretes', { cliente: 'Cliente Tempo Real', clienteCnpj: '11.222.333/0001-81', origemCidadeUf: 'Salvador/BA', destinoCidadeUf: 'Recife/PE', enderecoColeta: 'Rua A, 1', tipoCarga: 'Carga', valorCobradoClienteCentavos: 1000000, pesoKg: 100, volumes: 1, veiculoNecessario: 'Truck', modalidadeExecucao: 'TRANSPORTADOR_TERCEIRIZADO', confirmAndSendToExpedicao: true });
    assert.ok(created.status < 300, JSON.stringify(created.body));
    const fid = created.body.freight.id;
    assert.ok(await waitFor(() => streams.exp.events.includes('notificacao')), 'Expedição recebe o aviso ao vivo');
    assert.ok(Date.now() - t0 < 2000, 'aviso chega em menos de 2 segundos');
    const expNotifs = (await call('exp', '/api/meus-fretes/notifications')).body.notifications.filter((n: any) => n.targetId === fid);
    assert.ok(expNotifs.length > 0, 'o aviso existe no sino da Expedição');

    // Fluxo: todas as abas abertas sabem que um frete mudou
    for (const u of Object.keys(streams)) assert.ok(await waitFor(() => streams[u].events.includes('fluxo')), `${u}: recebe mudança de fluxo`);

    // Quem não deve receber, não recebe
    assert.ok(!streams.fin.events.includes('notificacao'), 'Financeiro não recebe aviso de frete novo');
    assert.ok(!streams.mon.events.includes('notificacao'), 'Monitoramento não recebe aviso antes da liberação');

    // 2. Expedição assume → Comercial recebe o aviso ao vivo
    const before = streams.com.events.filter((e) => e === 'notificacao').length;
    const claim = await call('exp', `/api/meus-fretes/${fid}/claim`, {});
    assert.ok(claim.status < 300, JSON.stringify(claim.body));
    assert.ok(await waitFor(() => streams.com.events.filter((e) => e === 'notificacao').length > before), 'Comercial recebe o aviso ao vivo');

    // Heartbeat mantém a conexão aberta (configurado em 200 ms no teste)
    await new Promise((r) => setTimeout(r, 450));
    assert.ok(streams.exp.events.length >= 2);
  } finally {
    Object.values(streams).forEach((s) => s.close());
    await new Promise<void>((r) => server.close(() => r()));
  }
});

test('tempo real: sem sessão não abre conexão', async () => {
  const { server, base } = await startApp();
  try {
    const s = await openStream(base, 'ninguem');
    assert.equal(s.status, 401);
    s.close();
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});

test('tempo real: avisos vão só para a pessoa certa e mudanças em rajada viram um aviso só', async () => {
  const { subscribeRealtime, publishNotification, publishFlowChange } = await import('../src/server/realtimeBus');
  const got: any[] = [];
  const off = subscribeRealtime((e) => got.push(e));
  publishNotification('mon');
  publishNotification('');
  for (let i = 0; i < 10; i++) publishFlowChange();
  await new Promise((r) => setTimeout(r, 1000));
  off();
  assert.deepEqual(got.filter((e) => e.type === 'notificacao'), [{ type: 'notificacao', recipientId: 'mon' }]);
  assert.equal(got.filter((e) => e.type === 'fluxo').length, 1);
});

test('fluxo entre setores conta a Emissão de Documentos', async () => {
  const { computeSectorFlow } = await import('../src/server/routes/sectorFlowRoutes');
  const emitted = { status: 'EMITIDO' };
  const fullEmission: any = { docs: { CTE: emitted, MDFE: emitted, CIOT: emitted, RPA: emitted } };
  const fr = (situacaoOperacional: string, situacaoMonitoramento: string, emissaoDocumentos?: any): any => ({ situacaoOperacional, situacaoMonitoramento, emissaoDocumentos });
  const s = computeSectorFlow(
    [
      fr('EM_TRANSPORTE', 'AGUARDANDO_EMISSAO'),
      fr('EM_TRANSPORTE', 'AGUARDANDO_EMISSAO'),
      fr('EM_TRANSPORTE', 'ENTREGUE', fullEmission),
      fr('EM_TRANSPORTE', 'ENTREGUE', { ...fullEmission, baixa: { feitaEmIso: 'x' } }),
      fr('CANCELADO', 'AGUARDANDO_EMISSAO'),
      fr('NAO_ENVIADO', ''),
      fr('LIBERADO_MONITORAMENTO', 'NOVO_PARA_CARREGAR'),
      fr('LIBERADO_MONITORAMENTO', 'CARREGADO_EM_TRANSPORTE'),
    ],
    [],
    { requisicoesAbertas: 0, autorizacoesPendentes: 0, chamadosRhAbertos: 0 },
    '2026-12-06'
  );
  assert.equal(s.emissao.aguardandoDocumentos, 2);
  assert.equal(s.emissao.baixasPendentes, 1);
  assert.equal(s.comercial.emNegociacao, 1);
  assert.equal(s.monitoramento.emTransporte, 3, 'entregues e carregados contam como em viagem');
  assert.equal(s.monitoramento.aguardandoColeta, 1, 'aguardando documentos não conta em dobro na coleta');
});
