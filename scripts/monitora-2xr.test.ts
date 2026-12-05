import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { monitoraAlerts, progBadge, sanitizeProg } from '../src/lib/monitora2xr';
import { brDateTimeToIso } from '../src/server/routes/monitora2xrRoutes';
import { hasPagePermission } from '../src/lib/permissions';

test('MONITORA 2XR: alertas, selos e validação', () => {
  const now = new Date('2026-12-03T15:00:00Z');
  const a = monitoraAlerts({ situacaoMonitoramento: 'CARREGADO_EM_TRANSPORTE', dataEntregaPrevistaIso: '2026-12-01', ultimaLocalizacaoAtualizadaEmIso: '2026-12-03T05:00:00Z', monitora: { chapa: { status: 'SOLICITAR', local: 'ENTREGA', atualizadoEm: '', atualizadoPor: '' }, lembretes: [{ id: '1', texto: 'Ligar', quandoIso: '2026-12-03T14:00:00Z', criadoPor: 'x', criadoEm: '' }] } }, now, '2026-12-03');
  const kinds = a.map((x) => x.kind);
  assert.ok(kinds.includes('ATRASO') && kinds.includes('SEM_POSICAO') && kinds.includes('CHAPA') && kinds.includes('LEMBRETE'));
  assert.equal(a[0].severity, 'alta');
  assert.deepEqual(monitoraAlerts({ situacaoMonitoramento: 'ENTREGUE', dataEntregaPrevistaIso: '2026-12-01' }, now, '2026-12-03'), []);
  assert.equal(progBadge('munk', { status: 'CONCLUIDO', local: 'COLETA', atualizadoEm: '', atualizadoPor: '' })?.tone, 'green');
  assert.ok('error' in sanitizeProg({ status: 'AGENDADO' }, 'x', ''), 'agendado exige data e hora');
  assert.equal(brDateTimeToIso('03/12/2026 10:30'), '2026-12-03T13:30:00.000Z');
  const u = (p: any, extra: any = {}): any => ({ id: 'u', active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', accessProfile: p, ...extra });
  assert.equal(hasPagePermission(u('MONITORAMENTO'), 'monitora_2xr'), true);
  assert.equal(hasPagePermission(u('COMERCIAL'), 'monitora_2xr'), false);
  assert.equal(hasPagePermission(u('DIRETORIA', { accessLevel: 'DIRETORIA' }), 'monitora_2xr'), true);
});

test('MONITORA 2XR: chapa, munk e lembrete gravam no frete e aparecem no Painel TV', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rodovar-2xr-'));
  process.env.RODOVAR_DATA_ROOT = root;
  const user = (id: string, accessProfile: any, extra: any = {}): any => ({ id, name: id, login: id, active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', department: 'Logística', accessProfile, ...extra });
  const users = [user('com1', 'COMERCIAL'), user('exp', 'EXPEDICAO'), user('mon', 'MONITORAMENTO'), user('tv', 'PAINEL_TV')];
  const engine = await import('../src/server/unifiedFreightEngine');
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  const auth = (req: any, _res: any, next: any) => { req.sessionUser = users.find((u) => u.id === req.headers['x-test-user']); next(); };
  engine.registerUnifiedFreightRoutes(app, auth, () => users, () => {});
  const { registerCustomersRoutes } = await import('../src/server/routes/customersRoutes').catch(() => ({} as any));
  if (registerCustomersRoutes) registerCustomersRoutes(app, { requireApprovedSession: auth } as any);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + (server.address() as any).port;
  let seq = 0;
  const call = async (uid: string, p: string, body?: any, method = 'POST') => {
    const r = await fetch(base + p, { method: body ? method : 'GET', headers: { 'Content-Type': 'application/json', 'x-test-user': uid, 'x-idempotency-key': 'k' + ++seq }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  const ok = (r: any) => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body; };
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  try {
    const f = ok(await call('com1', '/api/meus-fretes', { cliente: 'Cliente 2XR', origemCidadeUf: 'Salvador/BA', destinoCidadeUf: 'Recife/PE', enderecoColeta: 'Rua A, 1', tipoCarga: 'Carga', valorCobradoClienteCentavos: 1000000, pesoKg: 100, volumes: 1, veiculoNecessario: 'Truck', confirmAndSendToExpedicao: true })).freight;
    ok(await call('exp', `/api/meus-fretes/${f.id}/claim`, {}));
    ok(await call('exp', `/api/meus-fretes/${f.id}/operational`, { motoristaNome: 'Motorista', motoristaCpf: '52998224725', motoristaTelefone: '71987654321', transportadorNome: 'Transportes Teste', placaVeiculo: 'ABC1D23', valorContratadoCentavos: 600000, condicoesPagamento: '70% Adiantamento / 30% Saldo', condicoesOperacionais: 'Condições conferidas', checklistFechamento: { motoristaConfirmado: true, veiculoConfirmado: true, condicoesConferidas: true, documentosConferidos: true } }, 'PUT'));
    ok(await call('exp', `/api/meus-fretes/${f.id}/attachments`, { category: 'DOC_MOTORISTA_CNH_RG', label: 'CNH', fileName: 'cnh.png', dataUrl: png }));
    ok(await call('exp', `/api/meus-fretes/${f.id}/attachments`, { category: 'COMPROVANTE_VIDEOCHAMADA', label: 'Video', fileName: 'v.png', dataUrl: png }));
    for (const action of ['REGISTRAR_VIDEOCHAMADA', 'EMITIR_ORDEM', 'CONFIRMAR_ENVIO_ORDEM_MOTORISTA', 'LIBERAR_PARA_MONITORAMENTO']) {
      const cur = ok(await call('exp', `/api/meus-fretes/${f.id}`)).freight;
      ok(await call('exp', `/api/meus-fretes/${f.id}/expedicao-action`, { action, monitoramentoResponsavelId: 'mon', baseRevision: cur.revision }));
    }
    assert.equal((await call('com1', '/api/monitora2xr')).status, 403);
    const fila = ok(await call('mon', '/api/monitora2xr'));
    const row = fila.fretes.find((x: any) => x.id === f.id);
    assert.ok(row, 'frete liberado aparece na fila');
    assert.equal(row.situacaoMonitoramento, 'NOVO_PARA_CARREGAR');
    assert.equal(ok(await call('mon', `/api/monitora2xr?versao=${encodeURIComponent(fila.version)}`)).unchanged, true);

    const quando = new Date(Date.now() + 3 * 3600_000).toISOString();
    assert.equal((await call('mon', `/api/monitora2xr/${f.id}/programacao/chapa`, { status: 'AGENDADO', local: 'ENTREGA' })).status, 400);
    ok(await call('mon', `/api/monitora2xr/${f.id}/programacao/chapa`, { status: 'AGENDADO', local: 'ENTREGA', quandoIso: quando, quantidade: 2, contato: '71987654321' }));
    ok(await call('mon', `/api/monitora2xr/${f.id}/programacao/munk`, { status: 'SOLICITAR', local: 'COLETA' }));
    ok(await call('mon', `/api/monitora2xr/${f.id}/lembretes`, { texto: 'Confirmar chegada', quandoIso: quando }));
    ok(await call('mon', `/api/monitora2xr/${f.id}/prioridade`, { prioridade: 'URGENTE' }));

    const depois = ok(await call('mon', '/api/monitora2xr')).fretes.find((x: any) => x.id === f.id);
    assert.equal(depois.monitora.chapa.quantidade, 2);
    assert.equal(depois.monitora.munk.status, 'SOLICITAR');
    assert.equal(depois.monitora.lembretes.length, 1);
    assert.ok(depois.alertas.some((a: any) => a.kind === 'MUNK'));
    assert.ok(depois.historico.some((h: any) => /MONITORA 2XR/.test(h.texto)));

    // Fretes Ativos recebe o mesmo campo no frete
    const detalhe = ok(await call('mon', `/api/meus-fretes/${f.id}`)).freight;
    assert.equal(detalhe.monitora.prioridade, 'URGENTE');
    // Painel TV (quando a rota está disponível neste teste)
    const tv = await call('tv', '/api/painel-fretes');
    assert.equal(tv.status, 200, JSON.stringify(tv.body));
    assert.equal(tv.body.rows.find((x: any) => x.id === f.id)?.monitora?.chapa?.status, 'AGENDADO');

    const lid = depois.monitora.lembretes[0].id;
    ok(await call('mon', `/api/monitora2xr/${f.id}/lembretes/${lid}`, { feito: true }));
    const fim = ok(await call('mon', '/api/monitora2xr')).fretes.find((x: any) => x.id === f.id);
    assert.equal(fim.monitora.lembretes[0].feito, true);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
