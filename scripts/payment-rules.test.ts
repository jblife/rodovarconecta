import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { SALDO_PRAZO_HORAS, evaluateFreightSaldoAlert } from '../src/lib/expeditionValidation';

test('Saldo: prazo de 48 h depois da entrega', () => {
  assert.equal(SALDO_PRAZO_HORAS, 48);
  const entregue = (horas: number) => ({ situacaoMonitoramento: 'ENTREGUE', situacaoFinanceira: 'PENDENTE_SALDO', valorSaldo: 100, entregaComprovadaEm: new Date(Date.now() - horas * 3600_000).toISOString() } as any);
  assert.equal(evaluateFreightSaldoAlert(entregue(30)).isSaldoOverdue24h, false, '30 h depois ainda está no prazo de 48 h');
  assert.equal(evaluateFreightSaldoAlert(entregue(50)).isSaldoOverdue24h, true, '50 h depois passou do prazo');
});

test('Pagamento confirmado avisa Comercial, Expedição e Monitoramento; canhoto no WhatsApp libera o saldo', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rodovar-pay-test-'));
  process.env.RODOVAR_DATA_ROOT = root;
  const user = (id: string, accessProfile: any): any => ({ id, name: id, login: id, active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', department: 'Logística', accessProfile });
  const users = [user('com1', 'COMERCIAL'), user('exp', 'EXPEDICAO'), user('mon', 'MONITORAMENTO'), user('fin', 'FINANCEIRO'), user('emi', 'EMISSAO')];
  const engine = await import('../src/server/unifiedFreightEngine');
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  const auth = (req: any, _res: any, next: any) => { req.sessionUser = users.find((u) => u.id === req.headers['x-test-user']); next(); };
  engine.registerUnifiedFreightRoutes(app, auth, () => users, () => {});
  const { registerPaymentReceiptRoutes } = await import('../src/server/paymentReceiptsEngine');
  registerPaymentReceiptRoutes(app, auth, () => {});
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
    const f = ok(await call('com1', '/api/meus-fretes', { cliente: 'Cliente Pagamento', origemCidadeUf: 'Salvador/BA', destinoCidadeUf: 'Recife/PE', enderecoColeta: 'Rua A, 1', tipoCarga: 'Carga', valorCobradoClienteCentavos: 1000000, pesoKg: 100, volumes: 1, veiculoNecessario: 'Truck', confirmAndSendToExpedicao: true })).freight;
    ok(await call('exp', `/api/meus-fretes/${f.id}/claim`, {}));
    ok(await call('exp', `/api/meus-fretes/${f.id}/operational`, { motoristaNome: 'Motorista', motoristaCpf: '52998224725', motoristaTelefone: '71999990000', transportadorNome: 'Transportes Teste', placaVeiculo: 'ABC1D23', valorContratadoCentavos: 600000, condicoesPagamento: '70% Adiantamento / 30% Saldo', condicoesOperacionais: 'Condições conferidas', checklistFechamento: { motoristaConfirmado: true, veiculoConfirmado: true, condicoesConferidas: true, documentosConferidos: true } }, 'PUT'));
    ok(await call('exp', `/api/meus-fretes/${f.id}/attachments`, { category: 'DOC_MOTORISTA_CNH_RG', label: 'CNH', fileName: 'cnh.png', dataUrl: png }));
    ok(await call('exp', `/api/meus-fretes/${f.id}/attachments`, { category: 'COMPROVANTE_VIDEOCHAMADA', label: 'Video', fileName: 'v.png', dataUrl: png }));
    for (const action of ['REGISTRAR_VIDEOCHAMADA', 'EMITIR_ORDEM', 'CONFIRMAR_ENVIO_ORDEM_MOTORISTA', 'LIBERAR_PARA_MONITORAMENTO']) {
      const cur = ok(await call('exp', `/api/meus-fretes/${f.id}`)).freight;
      ok(await call('exp', `/api/meus-fretes/${f.id}/expedicao-action`, { action, monitoramentoResponsavelId: 'mon', baseRevision: cur.revision }));
    }


    // Monitoramento leva até a viagem: o adiantamento nasce no Financeiro quando o caminhão sai (regra atual)
    ok(await call('mon', `/api/meus-fretes/${f.id}/monitoramento-action`, { action: 'REGISTRAR_LOCALIZACAO_ORIENTACAO', enderecoEntrega: 'Av. Entrega, 100, Centro, Recife - PE' }));
    for (const targetStage of ['EM_DESLOCAMENTO_COLETA', 'NO_LOCAL_COLETA', 'AGUARDANDO_EMISSAO']) {
      if (targetStage === 'AGUARDANDO_EMISSAO') ok(await call('mon', `/api/meus-fretes/${f.id}/attachments`, { category: 'NOTA_FISCAL', label: 'NF 1', fileName: 'nf-1.pdf', dataUrl: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\nNota fiscal de teste\n%%EOF').toString('base64') }));
      ok(await call('mon', `/api/meus-fretes/${f.id}/monitoramento-action`, { action: 'AVANCAR_ETAPA', targetStage }));
    }
    for (const [doc, numero] of [['CTE', '5600'], ['MDFE', '320'], ['CIOT', '123456789012'], ['RPA', 'SISTEMA']]) {
      ok(await call('emi', `/api/emissao/${f.id}/documento`, { doc, acao: 'EMITIR', numero, serie: '1', origem: doc === 'RPA' ? 'SISTEMA' : undefined }));
    }
    ok(await call('mon', `/api/meus-fretes/${f.id}/monitoramento-action`, { action: 'AVANCAR_ETAPA', targetStage: 'CARREGADO_EM_TRANSPORTE' }));

    // Pagamento confirmado pelo Financeiro → aviso para os 3 responsáveis
    engine.syncPaymentReceiptToUnifiedFreight({ freightId: f.id, freightCode: f.protocol, cliente: 'Cliente Pagamento', installmentType: 'ADIANTAMENTO', eventKind: 'PAYMENT_CONFIRMED', actor: users[3], receipt: { id: 'rcpt-1', title: 'Adiantamento', originalFileName: 'a.pdf', storageFileName: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 1, sizeLabel: '1 B' } as any });
    for (const uid of ['com1', 'exp', 'mon']) {
      const notes = ok(await call(uid, '/api/meus-fretes/notifications')).notifications.filter((n: any) => n.targetId === f.id && /Pagamento confirmado/.test(n.title));
      assert.equal(notes.length, 1, `${uid} recebe o aviso de pagamento`);
    }

    // Canhoto no WhatsApp: só o Financeiro confirma; libera o saldo sem anexo
    const pf = ok(await call('fin', '/api/pagamentos/fretes')).freights.find((x: any) => x.id === f.id);
    assert.ok(pf, 'frete aparece no Financeiro');
    assert.equal((await call('mon', `/api/pagamentos/fretes/${f.id}/canhoto-whatsapp`, {})).status, 403);
    const wa = ok(await call('fin', `/api/pagamentos/fretes/${f.id}/canhoto-whatsapp`, { observacao: 'Recebido às 14h' }));
    assert.ok(wa.freight.canhotoWhatsappEm);
    assert.equal(wa.freight.saldoBloqueio, null);
    const liberado = ok(await call('com1', '/api/meus-fretes/notifications')).notifications.filter((n: any) => n.targetId === f.id && /Saldo liberado/.test(n.title));
    assert.equal(liberado.length, 1, 'Comercial avisado da liberação do saldo');
    // Ignorar canhoto e pagar só o saldo: também libera, e fica registrado
    const sem = ok(await call('fin', `/api/pagamentos/fretes/${f.id}/canhoto-whatsapp`, { semCanhoto: true, observacao: 'Saldo pago sem canhoto (canhoto ignorado pelo Financeiro)' }));
    assert.equal(sem.freight.saldoBloqueio, null);
    assert.match(sem.freight.canhotoWhatsappObs, /sem canhoto/);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
