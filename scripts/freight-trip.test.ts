import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { allocateTripPayment, tripStatus, tripDeliveryProgress } from '../src/lib/freightTrip';

test('Rateio do motorista: proporcional ao valor, ao peso e manual, sempre somando o total', () => {
  const items = [
    { id: 'a', valorCentavos: 480000, pesoKg: 1000 },
    { id: 'b', valorCentavos: 320000, pesoKg: 3000 },
  ];
  const v = allocateTripPayment(600000, items, 'VALOR');
  assert.ok(v.ok);
  assert.deepEqual((v as any).shares, { a: 360000, b: 240000 });
  const p = allocateTripPayment(600000, items, 'PESO');
  assert.deepEqual((p as any).shares, { a: 150000, b: 450000 });
  // Arredondamento: 3 fretes iguais com total que não divide exato
  const r = allocateTripPayment(100, [{ id: 'x', valorCentavos: 1, pesoKg: 0 }, { id: 'y', valorCentavos: 1, pesoKg: 0 }, { id: 'z', valorCentavos: 1, pesoKg: 0 }], 'VALOR') as any;
  assert.equal(r.shares.x + r.shares.y + r.shares.z, 100);
  assert.match((allocateTripPayment(600000, items, 'MANUAL', { a: 100, b: 100 }) as any).error, /soma do rateio/);
  assert.ok(allocateTripPayment(600000, items, 'MANUAL', { a: 400000, b: 200000 }).ok);
  assert.match((allocateTripPayment(600000, [items[0]], 'VALOR') as any).error, /pelo menos 2/);
});

test('Situação da viagem e progresso das entregas', () => {
  assert.equal(tripStatus([{ situacaoOperacional: 'EM_PREPARACAO' }, { situacaoOperacional: 'FECHADO' }]), 'MONTAGEM');
  assert.equal(tripStatus([{ situacaoMonitoramento: 'NO_LOCAL_COLETA' }, { situacaoMonitoramento: 'NOVO_PARA_CARREGAR' }]), 'COLETA');
  assert.equal(tripStatus([{ situacaoMonitoramento: 'ENTREGUE' }, { situacaoMonitoramento: 'CARREGADO_EM_TRANSPORTE' }]), 'EM_VIAGEM');
  assert.equal(tripStatus([{ situacaoMonitoramento: 'FINALIZADO' }, { situacaoMonitoramento: 'FINALIZADO' }]), 'CONCLUIDA');
  assert.deepEqual(tripDeliveryProgress([{ situacaoMonitoramento: 'ENTREGUE' }, { situacaoMonitoramento: 'NO_LOCAL_ENTREGA' }]), { done: 1, total: 2 });
});

test('Viagem consolidada: 2 vendedores, 1 motorista, rateio, MDF-e único e bloqueios', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rodovar-trip-test-'));
  process.env.RODOVAR_DATA_ROOT = root;
  const user = (id: string, accessProfile: any): any => ({ id, name: id, login: id, active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', department: 'Logística', accessProfile });
  const users = [user('com1', 'COMERCIAL'), user('com2', 'COMERCIAL'), user('exp', 'EXPEDICAO'), user('mon', 'MONITORAMENTO'), user('emi', 'EMISSAO'), user('fin', 'FINANCEIRO')];
  const { registerUnifiedFreightRoutes } = await import('../src/server/unifiedFreightEngine');
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  registerUnifiedFreightRoutes(app, (req: any, _res: any, next: any) => { req.sessionUser = users.find((u) => u.id === req.headers['x-test-user']); next(); }, () => users, () => {});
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
    const mk = (uid: string, cliente: string, valor: number, peso: number) =>
      call(uid, '/api/meus-fretes', { cliente, origemCidadeUf: 'Salvador/BA', destinoCidadeUf: 'Recife/PE', enderecoColeta: 'Rua A, 1', tipoCarga: 'Carga seca', valorCobradoClienteCentavos: valor, pesoKg: peso, volumes: 5, veiculoNecessario: 'Carreta', confirmAndSendToExpedicao: true });
    const a = ok(await mk('com1', 'Cliente da Carla', 480000, 1000)).freight;
    const b = ok(await mk('com2', 'Cliente do Bruno', 320000, 3000)).freight;
    const c = ok(await mk('com1', 'Terceiro cliente', 100000, 500)).freight;

    // Só a Expedição consolida, e só fretes assumidos por ela
    assert.equal((await call('com1', '/api/viagens', { freightIds: [a.id, b.id], motoristaNome: 'M', placaVeiculo: 'ABC1D23', valorMotoristaCentavos: 600000 })).status, 403);
    assert.equal((await call('exp', '/api/viagens', { freightIds: [a.id, b.id], motoristaNome: 'M', placaVeiculo: 'ABC1D23', valorMotoristaCentavos: 600000 })).status, 403);
    for (const f of [a, b, c]) ok(await call('exp', `/api/meus-fretes/${f.id}/claim`, {}));
    assert.equal((await call('exp', '/api/viagens', { freightIds: [a.id], motoristaNome: 'M', placaVeiculo: 'ABC1D23', valorMotoristaCentavos: 600000 })).status, 400);

    const created = ok(await call('exp', '/api/viagens', { freightIds: [a.id, b.id], motoristaNome: 'José Roberto', placaVeiculo: 'abc1d23', valorMotoristaCentavos: 600000, rateioModo: 'VALOR', condicoesPagamento: '70% Adiantamento / 30% Saldo' }));
    const trip = created.row;
    assert.equal(trip.protocol, 'VG-001');
    assert.equal(trip.placaVeiculo, 'ABC1D23');
    assert.deepEqual(created.rateio, { [a.id]: 360000, [b.id]: 240000 });
    // Expedição vê o valor do motorista, mas não o valor do cliente nem a margem (regra do sistema)
    assert.equal(trip.valorMotoristaCentavos, 600000);
    assert.equal(trip.margemCentavos, undefined);
    assert.equal(trip.fretes[0].valorClienteCentavos, undefined);
    assert.equal(trip.margemNegativa, false);
    const finView = ok(await call('fin', '/api/viagens')).rows.find((r: any) => r.id === trip.id);
    assert.equal(finView.margemCentavos, 800000 - 600000);
    const previa = ok(await call('exp', '/api/viagens/previa', { freightIds: [a.id, c.id], valorMotoristaCentavos: 700000, rateioModo: 'VALOR' }));
    assert.equal(previa.margemNegativa[c.id], true);
    assert.equal(previa.valorCliente, undefined);
    assert.deepEqual(trip.vendedores.length, 2);

    // Cada vendedor vê o selo da viagem só no próprio frete; o do colega continua bloqueado
    assert.equal(ok(await call('com2', `/api/meus-fretes/${b.id}`)).freight.viagemProtocolo, 'VG-001');
    assert.equal((await call('com2', `/api/meus-fretes/${a.id}`)).status, 403);
    const sellerNotes = ok(await call('com2', '/api/meus-fretes/notifications')).notifications.filter((n: any) => n.targetId === b.id && /VG-001/.test(n.title));
    assert.equal(sellerNotes.length, 1);

    // Vendedor vê a viagem do próprio frete, mas o frete do colega aparece sem cliente nem endereço
    const sellerView = ok(await call('com2', '/api/viagens')).rows.find((r: any) => r.id === trip.id);
    const own = sellerView.fretes.find((x: any) => x.id === b.id);
    const other = sellerView.fretes.find((x: any) => x.id === a.id);
    assert.equal(own.cliente, 'Cliente do Bruno');
    assert.equal(other.cliente, 'Frete de outro vendedor');
    assert.equal(other.outroVendedor, true);
    assert.equal(sellerView.valorMotoristaCentavos, undefined);

    // Frete não entra em duas viagens
    assert.equal((await call('exp', '/api/viagens', { freightIds: [a.id, c.id], motoristaNome: 'Outro', placaVeiculo: 'XYZ9A88', valorMotoristaCentavos: 100000 })).status, 409);

    // Monitoramento vê a viagem sem valores
    const monView = ok(await call('mon', '/api/viagens')).rows.find((r: any) => r.id === trip.id);
    assert.equal(monView.valorMotoristaCentavos, undefined);
    assert.equal(monView.fretes[0].parteMotoristaCentavos, undefined);

    // Expedição aplica o motorista em cada frete pela rota normal (com a parte do rateio) e libera
    for (const f of [a, b]) {
      ok(await call('exp', `/api/meus-fretes/${f.id}/operational`, { motoristaNome: 'José Roberto', motoristaCpf: '52998224725', motoristaTelefone: '71999990000', transportadorNome: 'Parceiro', placaVeiculo: 'ABC1D23', valorContratadoCentavos: created.rateio[f.id], condicoesPagamento: '70% Adiantamento / 30% Saldo', condicoesOperacionais: 'Conferido', checklistFechamento: { motoristaConfirmado: true, veiculoConfirmado: true, condicoesConferidas: true, documentosConferidos: true } }, 'PUT'));
      ok(await call('exp', `/api/meus-fretes/${f.id}/attachments`, { category: 'DOC_MOTORISTA_CNH_RG', label: 'CNH', fileName: 'cnh.png', dataUrl: png }));
      ok(await call('exp', `/api/meus-fretes/${f.id}/attachments`, { category: 'COMPROVANTE_VIDEOCHAMADA', label: 'Videochamada', fileName: 'v.png', dataUrl: png }));
      for (const action of ['REGISTRAR_VIDEOCHAMADA', 'EMITIR_ORDEM', 'CONFIRMAR_ENVIO_ORDEM_MOTORISTA', 'LIBERAR_PARA_MONITORAMENTO']) {
        const cur = ok(await call('exp', `/api/meus-fretes/${f.id}`)).freight;
        ok(await call('exp', `/api/meus-fretes/${f.id}/expedicao-action`, { action, monitoramentoResponsavelId: 'mon', baseRevision: cur.revision }));
      }
    }
    assert.equal(ok(await call('exp', `/api/meus-fretes/${a.id}`)).freight.valorContratadoCentavos, 360000);

    // Depois de liberado, não sai mais da viagem nem dá para desfazer
    assert.equal((await call('exp', `/api/viagens/${trip.id}/remover-frete`, { freightId: a.id, motivo: 'Teste de bloqueio' })).status, 409);
    assert.equal((await call('exp', `/api/viagens/${trip.id}/desfazer`, {})).status, 409);

    // Coleta e carregamento dos dois
    for (const f of [a, b]) {
      ok(await call('mon', `/api/meus-fretes/${f.id}/monitoramento-action`, { action: 'REGISTRAR_LOCALIZACAO_ORIENTACAO', enderecoEntrega: 'Av. Entrega, 100, Recife' }));
      for (const targetStage of ['EM_DESLOCAMENTO_COLETA', 'NO_LOCAL_COLETA', 'AGUARDANDO_EMISSAO']) {
        if (targetStage === 'AGUARDANDO_EMISSAO') ok(await call('mon', `/api/meus-fretes/${f.id}/attachments`, { category: 'NOTA_FISCAL', label: 'NF 1', fileName: 'nf-1.pdf', dataUrl: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\nNota fiscal de teste\n%%EOF').toString('base64') }));
        ok(await call('mon', `/api/meus-fretes/${f.id}/monitoramento-action`, { action: 'AVANCAR_ETAPA', targetStage, notasFiscais: 'NF 1' }));
      }
    }
    assert.equal(ok(await call('mon', '/api/viagens')).rows.find((r: any) => r.id === trip.id).status, 'COLETA');

    // Emissão: um CT-e por frete e um MDF-e só para a viagem
    const emit = (fid: string, body: any) => call('emi', `/api/emissao/${fid}/documento`, body);
    ok(await emit(a.id, { doc: 'CTE', acao: 'EMITIR', numero: '101' }));
    ok(await emit(b.id, { doc: 'CTE', acao: 'EMITIR', numero: '102' }));
    const mdfe = ok(await emit(a.id, { doc: 'MDFE', acao: 'EMITIR', numero: '900', serie: '1' }));
    assert.deepEqual(mdfe.mdfeAplicadoEm, [b.protocol]);
    const fila = ok(await call('emi', '/api/emissao/fila')).rows;
    const rowB = fila.find((r: any) => r.id === b.id);
    assert.equal(rowB.emissao.docs.MDFE.numero, '900');
    assert.equal(rowB.viagemProtocolo, 'VG-001');
    ok(await emit(a.id, { doc: 'CIOT', acao: 'DISPENSAR', motivo: 'Contrato sem CIOT' }));
    ok(await emit(b.id, { doc: 'CIOT', acao: 'DISPENSAR', motivo: 'Contrato sem CIOT' }));
    ok(await emit(a.id, { doc: 'RPA', acao: 'EMITIR', numero: 'SISTEMA', origem: 'SISTEMA' }));
    ok(await emit(b.id, { doc: 'RPA', acao: 'EMITIR', numero: 'SISTEMA', origem: 'SISTEMA' }));

    // Viagem sai; cada frete entrega e finaliza sozinho
    for (const f of [a, b]) ok(await call('mon', `/api/meus-fretes/${f.id}/monitoramento-action`, { action: 'AVANCAR_ETAPA', targetStage: 'CARREGADO_EM_TRANSPORTE' }));
    for (const targetStage of ['NO_LOCAL_ENTREGA', 'ENTREGUE']) ok(await call('mon', `/api/meus-fretes/${a.id}/monitoramento-action`, { action: 'AVANCAR_ETAPA', targetStage }));
    const v = ok(await call('mon', '/api/viagens')).rows.find((r: any) => r.id === trip.id);
    assert.equal(v.status, 'EM_VIAGEM');
    assert.deepEqual(v.progresso, { done: 1, total: 2 });
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
