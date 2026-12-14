// PIX ou conta errado: Financeiro avisa → Monitoramento corrige → Financeiro confere (ou devolve).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { describePixChange, detectPixKeyType, diagnosePix, namesMatch, suggestMotivo, validatePixCorrection } from '../src/lib/pixIssue';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('PIX inteligente: reconhece o tipo da chave sozinho', () => {
  assert.equal(detectPixKeyType('529.982.247-25'), 'CPF/CNPJ');
  assert.equal(detectPixKeyType('11.222.333/0001-81'), 'CPF/CNPJ');
  assert.equal(detectPixKeyType('(71) 98765-4321'), 'Celular');
  assert.equal(detectPixKeyType('71987654321'), 'Celular');
  assert.equal(detectPixKeyType('motorista@gmail.com'), 'E-mail');
  assert.equal(detectPixKeyType('123e4567-e89b-12d3-a456-426614174000'), 'Chave Aleatória');
  assert.equal(detectPixKeyType('529.982.247-24'), null, 'CPF com dígito errado não é chave');
});

test('PIX inteligente: diagnóstico aponta tipo errado e titular diferente', () => {
  const tipoErrado = diagnosePix({ chavePix: '52998224725', tipoChavePix: 'Celular', favorecido: 'João Pereira', banco: 'Nubank', motoristaNome: 'João Pereira', motoristaCpf: '52998224725' });
  assert.equal(suggestMotivo(tipoErrado), 'TIPO_ERRADO');
  assert.ok(tipoErrado.some((a) => /parece ser CPF\/CNPJ/.test(a.texto)));

  const titular = diagnosePix({ chavePix: '11.222.333/0001-81', tipoChavePix: 'CPF/CNPJ', favorecido: 'Maria Souza', banco: 'Itaú', motoristaNome: 'João Pereira', motoristaCpf: '52998224725', transportadorNome: 'JP Transportes', transportadorDocumento: '' });
  assert.equal(suggestMotivo(titular), 'TITULAR_DIFERENTE');

  const certo = diagnosePix({ chavePix: '52998224725', tipoChavePix: 'CPF/CNPJ', favorecido: 'JOAO PEREIRA DA SILVA', banco: 'Caixa', motoristaNome: 'João Pereira', motoristaCpf: '529.982.247-25' });
  assert.ok(certo.every((a) => a.nivel === 'ok'), JSON.stringify(certo));
  assert.ok(namesMatch('Transportes Silva & Filhos LTDA', 'Silva e Filhos'));
});

test('PIX inteligente: correção não aceita a mesma chave nem chave inválida', () => {
  const anterior = { chavePix: '52998224725', tipoChavePix: 'Celular', favorecido: 'João', banco: 'Nubank' };
  assert.match(validatePixCorrection(anterior, { ...anterior })!, /Ajuste o tipo|iguais/);
  assert.match(validatePixCorrection(anterior, { ...anterior, tipoChavePix: 'CPF/CNPJ', chavePix: '529.982.247-24' })!, /não é um CPF\/CNPJ válido/);
  assert.match(validatePixCorrection(anterior, { ...anterior, tipoChavePix: 'CPF/CNPJ', chavePix: '' })!, /chave PIX correta/);
  const sameAsBefore = { chavePix: '529.982.247-25', tipoChavePix: 'CPF/CNPJ', favorecido: 'João', banco: 'Nubank' };
  assert.match(validatePixCorrection({ ...sameAsBefore, chavePix: '52998224725' }, sameAsBefore)!, /iguais/);
  assert.equal(validatePixCorrection(anterior, { ...anterior, tipoChavePix: 'CPF/CNPJ' }), null);
  assert.deepEqual(describePixChange(anterior, { ...anterior, tipoChavePix: 'CPF/CNPJ' }), ['Chave: 52998224725 (Celular) → 52998224725 (CPF/CNPJ)']);
});

test('PIX errado: Financeiro avisa, Monitoramento corrige, Financeiro devolve e depois libera', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rodovar-pix-'));
  process.env.RODOVAR_DATA_ROOT = root;
  const user = (id: string, accessProfile: any, department: string): any => ({ id, name: id, login: id, email: `${id}@teste`, active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', department, accessProfile });
  const users = [user('com', 'COMERCIAL', 'Comercial'), user('exp', 'EXPEDICAO', 'Expedição'), user('mon', 'MONITORAMENTO', 'Monitoramento'), user('fin', 'FINANCEIRO', 'Financeiro'), user('emi', 'EMISSAO', 'Emissão de Documentos')];
  const engine = await import('../src/server/unifiedFreightEngine');
  const { registerPaymentReceiptRoutes } = await import('../src/server/paymentReceiptsEngine');
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  const auth = (req: any, res: any, next: any) => {
    req.sessionUser = users.find((u) => u.id === req.headers['x-test-user']);
    return req.sessionUser ? next() : res.status(401).json({ error: 'sem sessão' });
  };
  engine.registerUnifiedFreightRoutes(app, auth, () => users, () => {});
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
  const avisos = async (uid: string, fid: string, re: RegExp) =>
    ok(await call(uid, '/api/meus-fretes/notifications'), 'avisos').notifications.filter((n: any) => n.targetId === fid && re.test(n.title));

  try {
    // Frete até o Monitoramento, com a chave CPF marcada como "Celular" (erro comum)
    const f = ok(await call('com', '/api/meus-fretes', {
      empresaMarca: 'RODOVAR', cliente: 'Cliente PIX', clienteCnpj: '11.222.333/0001-81', origemCidadeUf: 'Salvador/BA', destinoCidadeUf: 'Recife/PE',
      enderecoColeta: 'Rua A, 1', tipoCarga: 'Alimentos', veiculoNecessario: 'Carreta', pesoKg: 20000, valorCobradoClienteCentavos: 700000,
      modalidadeExecucao: 'TRANSPORTADOR_TERCEIRIZADO', confirmAndSendToExpedicao: true,
    }), 'criar').freight;
    const fid = f.id;
    ok(await call('exp', `/api/meus-fretes/${fid}/claim`, {}), 'assumir');
    ok(await call('exp', `/api/meus-fretes/${fid}/operational`, {
      motoristaNome: 'João Pereira', motoristaCpf: '52998224725', motoristaTelefone: '71987654321', transportadorNome: 'JP Transportes', placaVeiculo: 'ABC1D23',
      valorContratadoCentavos: 500000, condicoesPagamento: '70% Adiantamento / 30% Saldo', condicoesOperacionais: 'Conferidas',
      favorecidoPagamento: 'João Pereira', bancoPagamento: 'Nubank', tipoChavePix: 'Celular', chavePix: '52998224725',
      checklistFechamento: { motoristaConfirmado: true, veiculoConfirmado: true, condicoesConferidas: true, documentosConferidos: true },
    }, 'PUT'), 'operacional');
    ok(await call('exp', `/api/meus-fretes/${fid}/attachments`, { category: 'DOC_MOTORISTA_CNH_RG', label: 'CNH', fileName: 'cnh.png', dataUrl: PNG }), 'cnh');
    ok(await call('exp', `/api/meus-fretes/${fid}/attachments`, { category: 'COMPROVANTE_VIDEOCHAMADA', label: 'Video', fileName: 'v.png', dataUrl: PNG }), 'video');
    for (const action of ['REGISTRAR_VIDEOCHAMADA', 'EMITIR_ORDEM', 'CONFIRMAR_ENVIO_ORDEM_MOTORISTA', 'LIBERAR_PARA_MONITORAMENTO']) {
      const cur = ok(await call('exp', `/api/meus-fretes/${fid}`), 'ler').freight;
      ok(await call('exp', `/api/meus-fretes/${fid}/expedicao-action`, { action, monitoramentoResponsavelId: 'mon', baseRevision: cur.revision }), action);
    }

    // Monitoramento leva até a viagem: o adiantamento nasce no Financeiro quando o caminhão sai (regra atual)
    ok(await call('mon', `/api/meus-fretes/${fid}/monitoramento-action`, { action: 'REGISTRAR_LOCALIZACAO_ORIENTACAO', enderecoEntrega: 'Av. Entrega, 100, Centro, Recife - PE' }), 'endereço');
    for (const targetStage of ['EM_DESLOCAMENTO_COLETA', 'NO_LOCAL_COLETA', 'AGUARDANDO_EMISSAO']) {
      if (targetStage === 'AGUARDANDO_EMISSAO') ok(await call('mon', `/api/meus-fretes/${fid}/attachments`, { category: 'NOTA_FISCAL', label: 'NF 1', fileName: 'nf-1.pdf', dataUrl: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\nNota fiscal de teste\n%%EOF').toString('base64') }), 'nota fiscal');
      ok(await call('mon', `/api/meus-fretes/${fid}/monitoramento-action`, { action: 'AVANCAR_ETAPA', targetStage }), targetStage);
    }
    for (const [doc, numero] of [['CTE', '5600'], ['MDFE', '320'], ['CIOT', '123456789012'], ['RPA', 'SISTEMA']]) {
      ok(await call('emi', `/api/emissao/${fid}/documento`, { doc, acao: 'EMITIR', numero, serie: '1', origem: doc === 'RPA' ? 'SISTEMA' : undefined }), doc);
    }
    ok(await call('mon', `/api/meus-fretes/${fid}/monitoramento-action`, { action: 'AVANCAR_ETAPA', targetStage: 'CARREGADO_EM_TRANSPORTE' }), 'em viagem');
    const finRec = () => call('fin', '/api/pagamentos/fretes').then((r) => ok(r, 'financeiro').freights.find((x: any) => x.id === fid));
    assert.ok(await finRec(), 'frete chegou ao Financeiro');

    // 0. Diagnóstico: aponta o tipo errado e mostra quem será avisado
    const diag = ok(await call('fin', `/api/fretes/${fid}/pix-diagnostico`), 'diagnóstico');
    assert.equal(suggestMotivo(diag.achados), 'TIPO_ERRADO');
    assert.deepEqual(diag.avisar.map((a: any) => a.setor), ['Monitoramento', 'Expedição', 'Comercial']);
    assert.equal((await call('com', `/api/fretes/${fid}/pix-diagnostico`)).status, 403);

    // 1. Só o Financeiro informa; motivo é obrigatório
    assert.equal((await call('mon', `/api/fretes/${fid}/pix-errado`, { motivo: 'TIPO_ERRADO' })).status, 403);
    assert.equal((await call('fin', `/api/fretes/${fid}/pix-errado`, { motivo: 'QUALQUER' })).status, 400);
    const aviso = ok(await call('fin', `/api/fretes/${fid}/pix-errado`, { motivo: 'TIPO_ERRADO', detalhe: 'Banco não achou a chave celular', parcela: 'ADIANTAMENTO' }), 'informar');
    assert.equal(aviso.avisados, 3);
    assert.equal(aviso.pixPendencia.status, 'ABERTA');
    assert.equal((await call('fin', `/api/fretes/${fid}/pix-errado`, { motivo: 'OUTRO', detalhe: 'de novo' })).status, 409, 'um aviso por vez');
    assert.equal((await avisos('mon', fid, /PIX errado — corrigir/)).length, 1, 'Monitoramento avisado');
    assert.equal((await avisos('exp', fid, /PIX errado/)).length, 1, 'Expedição avisada');
    assert.equal((await avisos('com', fid, /PIX errado/)).length, 1, 'Comercial avisado');
    assert.equal((await finRec()).pixPendencia.status, 'ABERTA', 'Financeiro vê o aviso no pagamento');
    // Financeiro ainda não pode conferir (nada foi corrigido)
    assert.equal((await call('fin', `/api/fretes/${fid}/pix-conferencia`, { aprovado: true })).status, 409);

    // 2. Monitoramento corrige: mesma chave ou chave inválida é recusada
    assert.equal((await call('mon', `/api/fretes/${fid}/pix-correcao`, { favorecido: 'João Pereira', banco: 'Nubank', tipoChavePix: 'Celular', chavePix: '52998224725' })).status, 400);
    assert.equal((await call('mon', `/api/fretes/${fid}/pix-correcao`, { favorecido: 'João Pereira', banco: 'Nubank', tipoChavePix: 'CPF/CNPJ', chavePix: '52998224724' })).status, 400);
    assert.equal((await call('fin', `/api/fretes/${fid}/pix-correcao`, { favorecido: 'João Pereira', banco: 'Nubank', tipoChavePix: 'CPF/CNPJ', chavePix: '52998224725' })).status, 403, 'Financeiro não corrige o próprio aviso');
    // Primeira correção: troca só o tipo, mas o Financeiro devolve
    ok(await call('mon', `/api/fretes/${fid}/pix-correcao`, { favorecido: 'João Pereira', banco: 'Nubank', tipoChavePix: 'CPF/CNPJ', chavePix: '52998224725', observacao: 'Era CPF' }), 'corrigir 1');
    assert.equal((await avisos('fin', fid, /PIX corrigido — conferir/)).length, 1, 'Financeiro avisado da correção');
    let rec = await finRec();
    assert.equal(rec.pixPendencia.status, 'CORRIGIDA');
    assert.equal(rec.tipoChavePix, 'CPF/CNPJ', 'pagamento já mostra a chave nova');
    assert.equal((await call('fin', `/api/fretes/${fid}/pix-conferencia`, { aprovado: false })).status, 400, 'devolver exige explicação');
    const devolvido = ok(await call('fin', `/api/fretes/${fid}/pix-conferencia`, { aprovado: false, detalhe: 'O banco mostra outro titular' }), 'devolver');
    assert.equal(devolvido.pixPendencia.status, 'ABERTA');
    assert.equal(devolvido.pixPendencia.recusas, 1);
    assert.equal((await avisos('mon', fid, /PIX ainda errado/)).length, 1, 'Monitoramento avisado da devolução');

    // Segunda correção (outra conta) e conferência final
    ok(await call('mon', `/api/fretes/${fid}/pix-correcao`, { favorecido: 'JP Transportes', banco: 'Itaú', tipoChavePix: 'E-mail', chavePix: 'jp.transportes@gmail.com' }), 'corrigir 2');
    const fim = ok(await call('fin', `/api/fretes/${fid}/pix-conferencia`, { aprovado: true }), 'conferir');
    assert.equal(fim.pixPendencia.status, 'RESOLVIDA');
    assert.deepEqual(fim.pixPendencia.eventos.map((e: any) => e.acao), ['INFORMOU', 'CORRIGIU', 'RECUSOU', 'CORRIGIU', 'CONFIRMOU']);
    rec = await finRec();
    assert.equal(rec.chavePix, 'jp.transportes@gmail.com');
    assert.equal(rec.favorecido, 'JP Transportes');
    assert.equal(rec.pixPendencia.status, 'RESOLVIDA');
    assert.equal((await avisos('mon', fid, /PIX conferido/)).length, 1, 'quem corrigiu sabe que foi aceito');

    const hist = ok(await call('fin', `/api/meus-fretes/${fid}`), 'ler').historico.map((h: any) => h.eventType);
    for (const ev of ['PIX_ERRADO', 'PIX_CORRIGIDO', 'PIX_CONFERIDO']) assert.ok(hist.includes(ev), `histórico com ${ev}`);

    // Depois de resolvido, o Financeiro pode avisar de novo se outro problema aparecer
    ok(await call('fin', `/api/fretes/${fid}/pix-errado`, { motivo: 'CONTA_ENCERRADA' }), 'novo aviso');
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
