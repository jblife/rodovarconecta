// Teste do fluxo completo começando na Proposta de Frete:
// Proposta → aprovada → "Gerar frete" → Expedição → Monitoramento → Emissão (CT-e com valor da carga) → Entrega → Financeiro.
// Usa as mesmas chamadas que as telas fazem, num servidor de teste com pasta de dados temporária.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const PDF = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');

test('Fluxo completo: da Proposta de Frete aprovada até o Financeiro, com alerta de divergência da mercadoria', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rodovar-fluxo-'));
  process.env.RODOVAR_DATA_ROOT = root;
  const user = (id: string, accessProfile: any, department: string): any => ({ id, name: id, login: id, email: `${id}@teste`, active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', department, accessProfile });
  const users = [user('com', 'COMERCIAL', 'Comercial'), user('exp', 'EXPEDICAO', 'Expedição'), user('mon', 'MONITORAMENTO', 'Monitoramento'), user('emi', 'EMISSAO', 'Emissão de Documentos'), user('fin', 'FINANCEIRO', 'Financeiro')];
  const engine = await import('../src/server/unifiedFreightEngine');
  const { registerFreightProposals } = await import('../src/server/freightProposals');
  const { registerPaymentReceiptRoutes } = await import('../src/server/paymentReceiptsEngine');
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  const auth = (req: any, res: any, next: any) => {
    req.sessionUser = users.find((u) => u.id === req.headers['x-test-user']);
    return req.sessionUser ? next() : res.status(401).json({ error: 'sem sessão' });
  };
  engine.registerUnifiedFreightRoutes(app, auth, () => users, () => {});
  registerFreightProposals(app, auth);
  registerPaymentReceiptRoutes(app, auth, () => {});
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + (server.address() as any).port;
  let seq = 0;
  const call = async (uid: string, p: string, body?: any, method = 'POST') => {
    const r = await fetch(base + p, { method: body ? method : 'GET', headers: { 'Content-Type': 'application/json', 'x-test-user': uid, 'x-idempotency-key': 'k' + ++seq }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  const ok = (r: any, passo: string) => {
    assert.ok(r.status < 300, `${passo}: ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const avisos = async (uid: string, fid: string) => ok(await call(uid, '/api/meus-fretes/notifications'), 'avisos').notifications.filter((n: any) => n.targetId === fid);

  try {
    // 1. Comercial monta a proposta, envia e o cliente aprova
    const prop = ok(await call('com', '/api/propostas-frete', {
      empresa: 'RODOVAR',
      unidade: 'BA - Salvador',
      cliente: { nome: 'Cliente Fluxo Teste', cnpj: '11.222.333/0001-81', contato: 'Rafael', telefone: '75999990000' },
      itens: [{ origem: 'Feira de Santana/BA', destino: 'Petrolina/PE', tipoCarga: 'Alimentos', veiculo: 'Carreta', peso: '24 t', quantidade: 1, valor: 7800, valorMercadoria: 185000 }],
      condicoes: { validadeDias: 15 },
    }), 'criar proposta');
    assert.match(prop.numero, /^PF-\d{4}-\d{4}$/);
    assert.equal(prop.total, 7800);
    // Proposta ainda não aprovada não gera frete
    assert.equal((await call('com', `/api/propostas-frete/${prop.id}/fretes`, { itemId: prop.itens[0].id, freightId: 'x', protocolo: 'x' })).status, 409);
    ok(await call('com', `/api/propostas-frete/${prop.id}/status`, { status: 'ENVIADA' }), 'enviar');
    ok(await call('com', `/api/propostas-frete/${prop.id}/status`, { status: 'APROVADA' }), 'aprovar');
    // Outro setor não mexe em proposta
    assert.equal((await call('emi', '/api/propostas-frete')).status, 403);

    // 2. "Gerar frete": o frete nasce com cliente, rota, valores e o vínculo com a proposta, direto na fila da Expedição
    const item = prop.itens[0];
    const f = ok(await call('com', '/api/meus-fretes', {
      empresaMarca: 'RODOVAR', cliente: prop.cliente.nome, clienteCnpj: prop.cliente.cnpj, origemCidadeUf: item.origem, destinoCidadeUf: item.destino,
      enderecoColeta: 'Av. Eduardo Fróes da Mota, 4500', tipoCarga: item.tipoCarga, veiculoNecessario: item.veiculo, pesoKg: 24000, valorCobradoClienteCentavos: 780000,
      propostaId: prop.id, propostaNumero: prop.numero, propostaValorMercadoriaCentavos: 18500000, modalidadeExecucao: 'TRANSPORTADOR_TERCEIRIZADO',
      confirmAndSendToExpedicao: true,
    }), 'gerar frete').freight;
    const fid = f.id;
    assert.equal(f.propostaNumero, prop.numero);
    assert.equal(f.numeroOrcamento, prop.numero);
    assert.equal(f.valorMercadoriaCentavos, 18500000);
    const vinc = ok(await call('com', `/api/propostas-frete/${prop.id}/fretes`, { itemId: item.id, freightId: fid, protocolo: f.protocol }), 'vincular');
    assert.equal(vinc.fretes[0].protocolo, f.protocol);
    assert.ok((await avisos('exp', fid)).length, 'Expedição avisada do frete novo');

    // 3. Expedição: valor da mercadoria igual ao da proposta não abre alerta
    ok(await call('exp', `/api/meus-fretes/${fid}/claim`, {}), 'assumir');
    ok(await call('exp', `/api/meus-fretes/${fid}/operational`, { motoristaNome: 'Motorista', motoristaCpf: '52998224725', motoristaTelefone: '71987654321', transportadorNome: 'Transportes Teste', placaVeiculo: 'ABC1D23', valorContratadoCentavos: 600000, valorMercadoriaCentavos: 18500000, condicoesPagamento: '70% Adiantamento / 30% Saldo', condicoesOperacionais: 'Conferidas', checklistFechamento: { motoristaConfirmado: true, veiculoConfirmado: true, condicoesConferidas: true, documentosConferidos: true } }, 'PUT'), 'operacional');
    assert.equal(ok(await call('exp', `/api/meus-fretes/${fid}`), 'ler').freight.divergenciaMercadoria, undefined);
    ok(await call('exp', `/api/meus-fretes/${fid}/attachments`, { category: 'DOC_MOTORISTA_CNH_RG', label: 'CNH', fileName: 'cnh.png', dataUrl: PNG }), 'cnh');
    ok(await call('exp', `/api/meus-fretes/${fid}/attachments`, { category: 'COMPROVANTE_VIDEOCHAMADA', label: 'Video', fileName: 'v.png', dataUrl: PNG }), 'video');
    for (const action of ['REGISTRAR_VIDEOCHAMADA', 'EMITIR_ORDEM', 'CONFIRMAR_ENVIO_ORDEM_MOTORISTA', 'LIBERAR_PARA_MONITORAMENTO']) {
      const cur = ok(await call('exp', `/api/meus-fretes/${fid}`), 'ler').freight;
      ok(await call('exp', `/api/meus-fretes/${fid}/expedicao-action`, { action, monitoramentoResponsavelId: 'mon', baseRevision: cur.revision }), action);
    }

    // 4. Monitoramento leva até o carregamento
    const adv = async (targetStage: string, extra: any = {}) => ok(await call('mon', `/api/meus-fretes/${fid}/monitoramento-action`, { action: 'AVANCAR_ETAPA', targetStage, ...extra }), targetStage);
    await adv('EM_DESLOCAMENTO_COLETA');
    ok(await call('mon', `/api/meus-fretes/${fid}/monitoramento-action`, { action: 'REGISTRAR_LOCALIZACAO_ORIENTACAO', enderecoEntrega: 'Rua do Comércio, 210, Petrolina - PE' }), 'endereço');
    await adv('NO_LOCAL_COLETA');
    ok(await call('mon', `/api/meus-fretes/${fid}/attachments`, { category: 'NOTA_FISCAL', label: 'NF-e 55120', fileName: 'nf-55120.pdf', dataUrl: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\nNota fiscal de teste\n%%EOF').toString('base64') }), 'nota fiscal');
    await adv('AGUARDANDO_EMISSAO', { notasFiscais: 'NF-e 55120' });

    // 5. Emissão: CT-e com valor da carga bem abaixo da proposta → alerta para o vendedor e a Expedição
    ok(await call('emi', `/api/emissao/${fid}/assumir`, {}), 'assumir emissão');
    const digits = (n: number, s: number) => Array.from({ length: n }, (_, i) => String((i * 7 + s) % 10)).join('');
    const cte = ok(await call('emi', `/api/emissao/${fid}/documento`, { doc: 'CTE', acao: 'EMITIR', numero: '5600', serie: '1', chave: digits(44, 1), valorCargaCentavos: 15000000 }), 'cte');
    assert.equal(cte.row.divergenciaMercadoria.origem, 'EMISSAO');
    assert.equal(cte.row.valorNotaFiscalCentavos, 15000000);
    for (const quem of ['com', 'exp']) assert.ok((await avisos(quem, fid)).some((n: any) => /Divergência/.test(n.title)), `${quem} avisado da divergência`);
    const hist = ok(await call('com', `/api/meus-fretes/${fid}`), 'ler').historico || [];
    assert.ok(JSON.stringify(hist).includes('divergência'), 'divergência registrada no histórico');
    ok(await call('emi', `/api/emissao/${fid}/documento`, { doc: 'MDFE', acao: 'EMITIR', numero: '320', serie: '1', chave: digits(44, 2) }), 'mdfe');
    ok(await call('emi', `/api/emissao/${fid}/documento`, { doc: 'CIOT', acao: 'EMITIR', numero: `${digits(12, 3)}/${digits(4, 4)}` }), 'ciot');
    ok(await call('emi', `/api/emissao/${fid}/documento`, { doc: 'RPA', acao: 'EMITIR', numero: 'SISTEMA', origem: 'SISTEMA' }), 'rpa');

    // 6. Viagem, entrega com canhoto, baixa e Financeiro
    await adv('CARREGADO_EM_TRANSPORTE', { ultimaLocalizacaoInformada: 'BR-116' });
    await adv('NO_LOCAL_ENTREGA');
    await adv('ENTREGUE');
    const att = ok(await call('mon', `/api/meus-fretes/${fid}/attachments`, { category: 'COMPROVANTE_ENTREGA', label: 'Canhoto', fileName: 'canhoto.pdf', dataUrl: PDF }), 'canhoto');
    ok(await call('mon', `/api/meus-fretes/${fid}/attachments/${att.attachment.id}/verify`, {}), 'verificar canhoto');
    await adv('FINALIZADO');
    ok(await call('emi', `/api/emissao/${fid}/baixa`, { observacao: 'MDF-e encerrado' }), 'baixa');
    const fin = ok(await call('fin', '/api/pagamentos/fretes'), 'financeiro').freights.find((x: any) => x.id === fid);
    assert.ok(fin, 'frete chega ao Financeiro');
    // Valores certos: R$ 6.000,00 contratado em 70% / 30%
    assert.equal(fin.valorTotal, 6000);
    assert.equal(fin.valorAdiantamento, 4200, 'adiantamento 70%');
    assert.equal(fin.valorSaldo, 1800, 'saldo 30%');
    assert.equal(fin.adiantamentoPago, false);
    assert.equal(fin.saldoBloqueio ?? null, null, 'canhoto conferido: saldo não fica travado');
    // Financeiro avisado do pagamento a fazer
    const avisosFin = ok(await call('fin', '/api/meus-fretes/notifications'), 'avisos fin').notifications.filter((n: any) => n.targetId === fid);
    console.log('avisos do Financeiro:', avisosFin.map((n: any) => n.title));
    assert.ok(avisosFin.length > 0, 'Financeiro recebe aviso do frete');
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
