import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

// A pasta de dados temporária precisa existir ANTES de carregar o motor de fretes
// (senão ele grava na pasta data/ real do projeto).
process.env.RODOVAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'rodovar-gpsfrete-'));
process.env.RODOVAR_DISABLE_GEOCODE = '1';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const u = (id: string, accessProfile: any, department: string): any => ({ id, name: id, login: id, email: `${id}@teste`, active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', department, accessProfile });

test('Localização do GPS: texto com endereço e cidade, ou coordenadas', async () => {
  const { gpsLocationText } = await import('../src/server/driverGps');
  assert.equal(gpsLocationText({ lat: -12.9, lng: -38.5, endereco: 'BR-324, 10', cidade: 'Feira de Santana', uf: 'BA' }), 'BR-324, 10 — Feira de Santana/BA (GPS do motorista)');
  assert.equal(gpsLocationText({ lat: -12.912345, lng: -38.5 }), '-12.91235, -38.50000 (GPS do motorista)');
});

test('Motorista aceita o link: a localização vai para o frete; o Monitoramento também registra à mão', async () => {
  const users = [u('com', 'COMERCIAL', 'Comercial'), u('exp', 'EXPEDICAO', 'Expedição'), u('mon', 'MONITORAMENTO', 'Monitoramento')];
  const engine = await import('../src/server/unifiedFreightEngine');
  const { registerDriverGps } = await import('../src/server/driverGps');
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  const auth = (req: any, res: any, next: any) => {
    req.sessionUser = users.find((x) => x.id === req.headers['x-test-user']);
    return req.sessionUser ? next() : res.status(401).json({ error: 'sem sessão' });
  };
  engine.registerUnifiedFreightRoutes(app, auth, () => users, () => {});
  registerDriverGps(app, { db: { driverGpsLinks: {} }, save: () => {}, requireApprovedSession: auth });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + (server.address() as any).port;
  let seq = 0;
  const call = async (uid: string | null, p: string, body?: any, method = 'POST') => {
    const headers: any = { 'Content-Type': 'application/json', 'x-idempotency-key': 'gpsfrete-' + ++seq, 'User-Agent': 'Mozilla/5.0 (Linux; Android 13) Chrome/119' };
    if (uid) headers['x-test-user'] = uid;
    const r = await fetch(base + p, { method: body ? method : 'GET', headers, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  const ok = (r: any, passo: string) => {
    assert.ok(r.status < 300, `${passo}: ${JSON.stringify(r.body)}`);
    return r.body;
  };

  try {
    const f = ok(await call('com', '/api/meus-fretes', {
      empresaMarca: 'RODOVAR', cliente: 'Cliente GPS', clienteCnpj: '11.222.333/0001-81', origemCidadeUf: 'Salvador/BA', destinoCidadeUf: 'Recife/PE',
      enderecoColeta: 'Rua A, 1', tipoCarga: 'Alimentos', veiculoNecessario: 'Carreta', pesoKg: 20000, valorCobradoClienteCentavos: 700000,
      modalidadeExecucao: 'TRANSPORTADOR_TERCEIRIZADO', confirmAndSendToExpedicao: true,
    }), 'criar').freight;
    const fid = f.id;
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

    // 1. Monitoramento gera o link e o motorista aceita
    const link = ok(await call('mon', `/api/motorista-gps/${fid}`, {}), 'link');
    const token = String(link.path).split('/').pop();
    const antes = ok(await call('mon', `/api/meus-fretes/${fid}`), 'ler').freight;
    const aceite = ok(await call(null, `/api/publico/motorista/${token}/localizacao`, { consentimento: true, lat: -12.2664, lng: -38.9663, precisao: 12 }), 'aceite');
    assert.equal(aceite.localizacao, '-12.26640, -38.96630 (GPS do motorista)', 'devolve o que foi gravado (tela de agradecimento)');

    const depois = ok(await call('mon', `/api/meus-fretes/${fid}`), 'ler');
    assert.equal(depois.freight.ultimaLocalizacaoInformada, '-12.26640, -38.96630 (GPS do motorista)');
    assert.equal(depois.freight.ultimaLocalizacaoAtualizadaPor, 'GPS do motorista');
    assert.equal(depois.freight.revision, antes.revision, 'não trava quem está editando o frete');
    assert.ok((depois.historico || []).some((h: any) => h.eventType === 'REGISTRO_LOCALIZACAO' && /autorizou o rastreamento/.test(h.summary)), 'aceite no histórico');

    // 2. Monitoramento registra a localização à mão
    const man = ok(await call('mon', `/api/meus-fretes/${fid}/monitoramento-action`, { action: 'REGISTRAR_LOCALIZACAO_ORIENTACAO', ultimaLocalizacaoInformada: 'Posto São Gonçalo — BR-116 km 420', baseRevision: depois.freight.revision }), 'manual');
    assert.equal(man.freight.ultimaLocalizacaoInformada, 'Posto São Gonçalo — BR-116 km 420');
    assert.equal(man.freight.ultimaLocalizacaoAtualizadaPor, 'mon');
    assert.ok(man.historico.some((h: any) => /registrada manualmente/.test(h.summary)));
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
