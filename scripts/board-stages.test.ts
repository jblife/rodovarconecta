import test from 'node:test';
import assert from 'node:assert/strict';
import { comercialColumnOf, computeComercialStats, computeExpedicaoStats, expedicaoColumnOf } from '../src/lib/freightBoardStages';
import { stageTransitions, vehicleStage } from '../src/lib/tvVehicleStage';
import { boardStatus } from '../src/lib/tvBoardStatus';

const fr = (over: any = {}): any => ({ situacaoComercial: 'AGUARDANDO_EXPEDICAO', situacaoOperacional: 'RECEBIDO', situacaoMonitoramento: undefined, ocorrenciasAbertasCount: 0, devolvidoParaCorrecao: false, requerReconfirmacaoOperacional: false, ...over });

test('Expedição: cada frete conta em uma única coluna e os números batem com o quadro', () => {
  const list = [
    fr({ situacaoOperacional: 'DISPONIVEL_FILA' }),
    fr({ situacaoOperacional: 'RECEBIDO' }),
    fr({ situacaoOperacional: 'EM_PREPARACAO', ocorrenciasAbertasCount: 2 }),
    fr({ situacaoOperacional: 'DEVOLVIDO_CORRECAO' }),
    fr({ situacaoOperacional: 'LIBERADO_MONITORAMENTO', situacaoMonitoramento: 'NOVO_PARA_CARREGAR' }),
    fr({ situacaoOperacional: 'EM_TRANSPORTE', situacaoMonitoramento: 'CARREGADO_EM_TRANSPORTE' }),
    fr({ situacaoOperacional: 'CONCLUIDO' }),
    fr({ situacaoOperacional: 'CANCELADO', situacaoComercial: 'CANCELADO' }),
    fr({ situacaoOperacional: 'NAO_ENVIADO', situacaoComercial: 'EM_NEGOCIACAO' }),
  ];
  const st = computeExpedicaoStats(list);
  assert.deepEqual(st, { RECEBIDO: 2, EM_PREPARACAO: 2, LIBERADO_MONITORAMENTO: 3, PENDENCIAS: 2, CANCELADO: 1, TOTAL: 7 });
  // Soma das colunas = total exibido no quadro (sem contar duas vezes)
  const board = list.filter((f) => expedicaoColumnOf(f) !== null).length;
  assert.equal(st.RECEBIDO + st.EM_PREPARACAO + st.LIBERADO_MONITORAMENTO, board);
  // Excluir o frete: some da contagem
  assert.equal(computeExpedicaoStats(list.slice(1)).RECEBIDO, 1);
  assert.equal(computeExpedicaoStats([]).TOTAL, 0);
});

test('Comercial: Concluídos aparece (FINALIZADO e CONCLUIDO caem na mesma coluna)', () => {
  const list = [
    fr({ situacaoComercial: 'EM_NEGOCIACAO' }),
    fr({ situacaoComercial: 'CONTRATADO' }),
    fr({ situacaoComercial: 'NA_EXPEDICAO' }),
    fr({ situacaoComercial: 'EM_TRANSPORTE' }),
    fr({ situacaoComercial: 'FINALIZADO' }),
    fr({ situacaoComercial: 'CONCLUIDO' }),
    fr({ situacaoComercial: 'CANCELADO' }),
  ];
  const st = computeComercialStats(list);
  assert.equal(st.EM_NEGOCIACAO, 1);
  assert.equal(st.AGUARDANDO_EXPEDICAO, 2);
  assert.equal(st.EM_MONITORAMENTO, 1);
  assert.equal(st.CONCLUIDO, 2);
  assert.equal(st.CANCELADO, 1);
  assert.equal(comercialColumnOf(fr({ situacaoComercial: 'CANCELADO' })), null);
});

test('Painel TV: o veículo segue o status do Monitoramento', () => {
  const stage = (monitoramento: string, situacao = 'LIBERADO_MONITORAMENTO', extra: any = {}) => {
    const r = { situacao, monitoramento, ocorrenciasAbertas: 0, ...extra };
    return vehicleStage(r, boardStatus(r).tone);
  };
  assert.equal(stage('', 'EM_PREPARACAO'), 'indo');
  assert.equal(stage('EM_DESLOCAMENTO_COLETA'), 'indo');
  assert.equal(stage('NO_LOCAL_COLETA'), 'coletando');
  assert.equal(stage('AGUARDANDO_EMISSAO'), 'carregado');
  assert.equal(stage('CARREGADO_EM_TRANSPORTE', 'EM_TRANSPORTE'), 'viagem');
  assert.equal(stage('NO_LOCAL_ENTREGA'), 'viagem');
  assert.equal(stage('ENTREGUE'), 'entregue');
  assert.equal(stage('', 'NAO_ENVIADO'), 'oculto');
  // Ocorrência não coloca na pista quem ainda não coletou
  assert.equal(stage('NOVO_PARA_CARREGAR', 'LIBERADO_MONITORAMENTO', { ocorrenciasAbertas: 1 }), 'indo');
  assert.equal(stage('CARREGADO_EM_TRANSPORTE', 'EM_TRANSPORTE', { ocorrenciasAbertas: 1 }), 'viagem');
  assert.equal(stage('CARREGADO_EM_TRANSPORTE', 'EM_TRANSPORTE', { veiculoStatus: 'QUEBRADO' }), 'oficina');

  // Sai da coleta → anima a saída; entregue → anima a parada final; primeira carga não anima nada
  const a = new Map([['1', 'coletando'], ['2', 'viagem'], ['3', 'indo']] as const);
  const b = new Map([['1', 'viagem'], ['2', 'entregue'], ['3', 'coletando']] as const);
  assert.deepEqual(stageTransitions(new Map(a), new Map(b)), { leftDock: ['1'], arrived: ['2'] });
  assert.deepEqual(stageTransitions(new Map(), new Map(b)), { leftDock: [], arrived: [] });
});

test('Servidor: números da Expedição e do Comercial batem com o quadro e o "Concluídos" existe', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const express = (await import('express')).default;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rodovar-stages-test-'));
  process.env.RODOVAR_DATA_ROOT = root;
  const user = (id: string, accessProfile: any): any => ({ id, name: id, login: id, active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', department: 'Operação', accessProfile, location: 'BA - Salvador' });
  const users = [user('com1', 'COMERCIAL'), user('exp1', 'EXPEDICAO')];
  const { registerUnifiedFreightRoutes } = await import('../src/server/unifiedFreightEngine');
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  registerUnifiedFreightRoutes(app, (req: any, _res: any, next: any) => { req.sessionUser = users.find((u) => u.id === req.headers['x-test-user']); next(); }, () => users, () => {});
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + (server.address() as any).port;
  let seq = 0;
  const call = async (uid: string, p: string, body?: any) => {
    const r = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'x-test-user': uid, 'x-idempotency-key': 's' + ++seq }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  try {
    const novo = (cliente: string) => ({ cliente, origemCidadeUf: 'Salvador/BA', destinoCidadeUf: 'Recife/PE', enderecoColeta: 'Rua A, 1', tipoCarga: 'Peças', valorCobradoClienteCentavos: 100000, pesoKg: 800, volumes: 4, veiculoNecessario: 'Truck', confirmAndSendToExpedicao: true });
    const a = await call('com1', '/api/meus-fretes', novo('Cliente A'));
    assert.ok(a.status < 300, JSON.stringify(a.body));
    await call('com1', '/api/meus-fretes', novo('Cliente B'));

    const com = (await call('com1', '/api/meus-fretes?area=COMERCIAL&scope=MEUS')).body;
    assert.ok('CONCLUIDO' in com.comercialCounters, 'contador Concluídos existe');
    assert.ok(com.kanbanColumns.CONCLUIDO, 'coluna Concluídos existe');
    const total = ['EM_NEGOCIACAO', 'AGUARDANDO_EXPEDICAO', 'EM_MONITORAMENTO', 'CONCLUIDO'].reduce((n, k) => n + com.comercialCounters[k], 0);
    const noQuadro = ['EM_NEGOCIACAO', 'AGUARDANDO_EXPEDICAO', 'EM_MONITORAMENTO', 'CONCLUIDO'].reduce((n, k) => n + com.kanbanColumns[k].total, 0);
    assert.equal(total, 2);
    assert.equal(noQuadro, total, 'número = quadro');

    // Expedição: frete sem dono fica na fila geral e NÃO soma em "Minha fila"
    const exp = (await call('exp1', '/api/meus-fretes?area=EXPEDICAO&scope=MEUS')).body;
    assert.equal(exp.items.length, 0);
    assert.equal(exp.expedicaoCounters.RECEBIDO + exp.expedicaoCounters.EM_PREPARACAO + exp.expedicaoCounters.LIBERADO_MONITORAMENTO, 0);
    assert.equal(exp.expedicaoCounters.DISPONIVEIS_FILA, 2);
    assert.equal(exp.expedicaoCounters.PENDENCIAS, 0, 'pendência só com ocorrência/correção');
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
