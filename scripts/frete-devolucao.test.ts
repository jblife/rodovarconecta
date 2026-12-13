import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { canDeleteFreight } from '../src/lib/permissions';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const u = (id: string, accessProfile: any, department: string, extra: any = {}): any => ({ id, name: id, login: id, email: `${id}@teste`, active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', department, accessProfile, ...extra });

test('Quem pode excluir frete: só o Comercial responsável, gerentes e o Administrador', () => {
  const f = { comercialResponsavelId: 'com', autorId: 'com' };
  assert.equal(canDeleteFreight(u('com', 'COMERCIAL', 'Comercial'), f), true);
  assert.equal(canDeleteFreight(u('com2', 'COMERCIAL', 'Comercial'), f), false, 'outro vendedor não exclui');
  assert.equal(canDeleteFreight(u('exp', 'EXPEDICAO', 'Expedição'), f), false);
  assert.equal(canDeleteFreight(u('mon', 'MONITORAMENTO', 'Monitoramento'), f), false);
  assert.equal(canDeleteFreight(u('fin', 'FINANCEIRO', 'Financeiro'), f), false);
  assert.equal(canDeleteFreight(u('adm', 'DIRETORIA', 'TI', { accessLevel: 'ADMINISTRADOR' }), f), true);
  assert.equal(canDeleteFreight(u('g', 'MONITORAMENTO', 'Logística', { name: 'Luciano Souza' }), f), true, 'gerente oficial');
});

test('Expedição e Monitoramento não excluem: devolvem o frete ao Comercial', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rodovar-devolucao-'));
  process.env.RODOVAR_DATA_ROOT = root;
  const users = [u('com', 'COMERCIAL', 'Comercial'), u('exp', 'EXPEDICAO', 'Expedição'), u('mon', 'MONITORAMENTO', 'Monitoramento')];
  const engine = await import('../src/server/unifiedFreightEngine');
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  const auth = (req: any, res: any, next: any) => {
    req.sessionUser = users.find((x) => x.id === req.headers['x-test-user']);
    return req.sessionUser ? next() : res.status(401).json({ error: 'sem sessão' });
  };
  engine.registerUnifiedFreightRoutes(app, auth, () => users, () => {});
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + (server.address() as any).port;
  let seq = 0;
  const call = async (uid: string, p: string, body?: any, method = 'POST') => {
    const r = await fetch(base + p, { method: body ? method : 'GET', headers: { 'Content-Type': 'application/json', 'x-test-user': uid, 'x-idempotency-key': 'd' + ++seq }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  const ok = (r: any, passo: string) => {
    assert.ok(r.status < 300, `${passo}: ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const novo = (cliente: string) => ({
    empresaMarca: 'RODOVAR', cliente, clienteCnpj: '11.222.333/0001-81', origemCidadeUf: 'Salvador/BA', destinoCidadeUf: 'Recife/PE',
    enderecoColeta: 'Rua A, 1', tipoCarga: 'Alimentos', veiculoNecessario: 'Carreta', pesoKg: 20000, valorCobradoClienteCentavos: 700000,
    modalidadeExecucao: 'TRANSPORTADOR_TERCEIRIZADO', confirmAndSendToExpedicao: true,
  });
  const avisosCom = async (fid: string, re: RegExp) =>
    ok(await call('com', '/api/meus-fretes/notifications'), 'avisos').notifications.filter((n: any) => n.targetId === fid && re.test(n.title));

  try {
    // 1. Frete na fila da Expedição (sem dono): a Expedição não exclui, devolve
    const a = ok(await call('com', '/api/meus-fretes', novo('Cliente Fila')), 'criar A').freight;
    const delExp = await call('exp', `/api/meus-fretes/${a.id}`, { confirmPassword: 'x' }, 'DELETE');
    assert.equal(delExp.status, 403);
    assert.equal(delExp.body.code, 'EXPEDICAO_CANNOT_DELETE');
    const devA = ok(await call('exp', `/api/meus-fretes/${a.id}/expedicao-action`, { action: 'DEVOLVER_COMERCIAL', motivo: 'Cliente sem endereço de entrega', baseRevision: a.revision }), 'devolver A').freight;
    assert.equal(devA.situacaoComercial, 'EM_NEGOCIACAO');
    assert.equal(devA.situacaoOperacional, 'DEVOLVIDO_CORRECAO');
    assert.equal((await avisosCom(a.id, /devolvido pela Expedição/)).length, 1, 'Comercial avisado');

    // 2. Frete no Monitoramento: o Monitoramento não exclui, devolve ao Comercial
    const b = ok(await call('com', '/api/meus-fretes', novo('Cliente Monitoramento')), 'criar B').freight;
    const fid = b.id;
    ok(await call('exp', `/api/meus-fretes/${fid}/claim`, {}), 'assumir');
    ok(await call('exp', `/api/meus-fretes/${fid}/operational`, {
      motoristaNome: 'João Pereira', motoristaCpf: '52998224725', motoristaTelefone: '71987654321', transportadorNome: 'JP Transportes', placaVeiculo: 'ABC1D23',
      valorContratadoCentavos: 500000, condicoesPagamento: '70% Adiantamento / 30% Saldo', condicoesOperacionais: 'Conferidas',
      favorecidoPagamento: 'João Pereira', bancoPagamento: 'Nubank', tipoChavePix: 'CPF/CNPJ', chavePix: '52998224725',
      checklistFechamento: { motoristaConfirmado: true, veiculoConfirmado: true, condicoesConferidas: true, documentosConferidos: true },
    }, 'PUT'), 'operacional');
    ok(await call('exp', `/api/meus-fretes/${fid}/attachments`, { category: 'DOC_MOTORISTA_CNH_RG', label: 'CNH', fileName: 'cnh.png', dataUrl: PNG }), 'cnh');
    ok(await call('exp', `/api/meus-fretes/${fid}/attachments`, { category: 'COMPROVANTE_VIDEOCHAMADA', label: 'Video', fileName: 'v.png', dataUrl: PNG }), 'video');
    for (const action of ['REGISTRAR_VIDEOCHAMADA', 'EMITIR_ORDEM', 'CONFIRMAR_ENVIO_ORDEM_MOTORISTA', 'LIBERAR_PARA_MONITORAMENTO']) {
      const cur = ok(await call('exp', `/api/meus-fretes/${fid}`), 'ler').freight;
      ok(await call('exp', `/api/meus-fretes/${fid}/expedicao-action`, { action, monitoramentoResponsavelId: 'mon', baseRevision: cur.revision }), action);
    }
    // Já liberado: a Expedição não devolve mais (quem devolve agora é o Monitoramento)
    const lib = ok(await call('exp', `/api/meus-fretes/${fid}`), 'ler').freight;
    assert.equal((await call('exp', `/api/meus-fretes/${fid}/expedicao-action`, { action: 'DEVOLVER_COMERCIAL', motivo: 'tentativa tardia', baseRevision: lib.revision })).status, 400);

    const delMon = await call('mon', `/api/meus-fretes/${fid}`, { confirmPassword: 'x' }, 'DELETE');
    assert.equal(delMon.status, 403);
    const cur = ok(await call('mon', `/api/meus-fretes/${fid}`), 'ler mon').freight;
    assert.equal((await call('mon', `/api/meus-fretes/${fid}/monitoramento-action`, { action: 'DEVOLVER_COMERCIAL', observacoes: 'ok', baseRevision: cur.revision })).status, 400, 'motivo obrigatório');
    const devB = ok(await call('mon', `/api/meus-fretes/${fid}/monitoramento-action`, { action: 'DEVOLVER_COMERCIAL', observacoes: 'Cliente pediu para mudar a data da coleta', baseRevision: cur.revision }), 'devolver B').freight;
    assert.equal(devB.situacaoComercial, 'EM_NEGOCIACAO');
    assert.equal(devB.situacaoMonitoramento, 'NAO_LIBERADO');
    assert.equal(devB.devolvidoParaCorrecao, true);
    assert.equal((await avisosCom(fid, /devolvido pelo Monitoramento/)).length, 1, 'Comercial avisado');
    const hist = ok(await call('com', `/api/meus-fretes/${fid}`), 'ler com').historico || [];
    assert.ok(hist.some((h: any) => h.eventType === 'DEVOLUCAO_COMERCIAL' && /Monitoramento/.test(h.summary)), 'fica no histórico');

    // 3. O Comercial responsável passa da permissão (só falta a senha de confirmação)
    const delCom = await call('com', `/api/meus-fretes/${fid}`, {}, 'DELETE');
    assert.equal(delCom.status, 400);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
