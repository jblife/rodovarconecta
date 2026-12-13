import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { dwellTone, routeStreet, suggestAddress, ufOf, volumeCode } from '../src/lib/logisticsCenter';

test('Mapa Vivo: endereçamento por rota e radar de permanência', () => {
  assert.equal(ufOf('Recife/PE'), 'PE');
  assert.equal(ufOf('Guarulhos - SP'), 'SP');
  // Salvador: local na rua A, Nordeste na B, Sudeste na C, resto na D, SP vai para transferência
  assert.equal(routeStreet('SSA-BA', 'Feira de Santana/BA'), 'A');
  assert.equal(routeStreet('SSA-BA', 'Recife/PE'), 'B');
  assert.equal(routeStreet('SSA-BA', 'Belo Horizonte/MG'), 'C');
  assert.equal(routeStreet('SSA-BA', 'Curitiba/PR'), 'D');
  assert.equal(routeStreet('SSA-BA', 'Campinas/SP'), 'TRF');
  assert.equal(routeStreet('GRU-SP', 'Salvador/BA'), 'TRF');
  assert.equal(routeStreet('GRU-SP', 'Rio de Janeiro/RJ'), 'B');
  // Primeira posição livre da rua da rota; posição cheia (4) pula para a próxima
  assert.equal(suggestAddress('SSA-BA', 'Recife/PE', {}), 'B-01');
  assert.equal(suggestAddress('SSA-BA', 'Recife/PE', { 'B-01': 4 }), 'B-02');
  assert.equal(dwellTone(10), 'ok');
  assert.equal(dwellTone(48), 'atencao');
  assert.equal(dwellTone(100), 'critico');
  assert.match(volumeCode('SSA-BA', 7, new Date('2026-12-02T12:00:00Z')), /^SSA-261202-0007$/);
});

test('Centro Logístico: entrada ligada ao frete, aviso, busca, avaria, saída e transferência com conferência', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rodovar-lc-test-'));
  process.env.RODOVAR_DATA_ROOT = root;
  const user = (id: string, accessProfile: any, location = 'BA - Salvador'): any => ({ id, name: id, login: id, active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', department: 'Logística', accessProfile, location });
  const users = [user('com1', 'COMERCIAL'), user('exp', 'EXPEDICAO'), user('expsp', 'EXPEDICAO', 'SP - Guarulhos'), user('mon', 'MONITORAMENTO'), user('monsp', 'MONITORAMENTO', 'SP - Guarulhos')];
  const { registerUnifiedFreightRoutes } = await import('../src/server/unifiedFreightEngine');
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  registerUnifiedFreightRoutes(app, (req: any, _res: any, next: any) => { req.sessionUser = users.find((u) => u.id === req.headers['x-test-user']); next(); }, () => users, () => {});
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + (server.address() as any).port;
  let seq = 0;
  const call = async (uid: string, p: string, body?: any) => {
    const r = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'x-test-user': uid, 'x-idempotency-key': 'k' + ++seq }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  const ok = (r: any) => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body; };
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  try {
    const f = ok(await call('com1', '/api/meus-fretes', { cliente: 'Cliente Galpão', origemCidadeUf: 'Camaçari/BA', destinoCidadeUf: 'Recife/PE', enderecoColeta: 'Rua A, 1', tipoCarga: 'Peças', valorCobradoClienteCentavos: 100000, pesoKg: 800, volumes: 4, veiculoNecessario: 'Truck', confirmAndSendToExpedicao: true })).freight;

    // Comercial e Expedição só consultam: veem o painel, mas não registram nada
    assert.equal((await call('com1', '/api/centro-logistico?unidade=SSA-BA')).status, 200);
    for (const uid of ['com1', 'exp']) {
      const r = await call(uid, '/api/centro-logistico/entrada', { unidade: 'SSA-BA', tipo: 'COLETA', motorista: 'X', placa: 'ABC1D23', volumes: [{ cliente: 'a', destino: 'Recife/PE' }] });
      assert.equal(r.status, 403, uid + ' não pode registrar entrada');
    }

    // Entrada ligada ao frete: puxa cliente e destino, endereça pela rota (Recife → rua B) e guarda a foto
    const ent = ok(await call('mon', '/api/centro-logistico/entrada', { unidade: 'SSA-BA', tipo: 'COLETA', motorista: 'João Coleta', placa: 'abc1d23', fotos: [png], volumes: [{ freightId: f.id, quantidade: 4, pesoKg: 800, cte: '9001' }, { cliente: 'Avulso SP', destino: 'Campinas/SP', pesoKg: 50 }] }));
    const [v1, v2] = ent.volumes;
    assert.equal(v1.cliente, 'Cliente Galpão');
    assert.equal(v1.destino, 'Recife/PE');
    assert.equal(v1.endereco, 'B-01');
    assert.equal(v1.protocolo, f.protocol);
    assert.equal(v2.endereco, 'TRF-01', 'destino SP vai para a área de transferência');
    assert.equal(ent.movimento.placa, 'ABC1D23');
    assert.equal(ent.movimento.fotos.length, 1);
    const foto = await fetch(base + '/api/centro-logistico/fotos/' + ent.movimento.fotos[0], { headers: { 'x-test-user': 'exp' } });
    assert.equal(foto.status, 200);
    assert.equal((await call('mon', '/api/centro-logistico/entrada', { unidade: 'SSA-BA', motorista: 'X', placa: 'Y', fotos: ['data:image/png;base64,AAAA'], volumes: [{ cliente: 'a', destino: 'Recife/PE' }] })).status, 400);

    // Vendedor do frete recebe aviso de que a mercadoria entrou
    const notes = ok(await call('com1', '/api/meus-fretes/notifications')).notifications.filter((n: any) => /entrou no galpão/.test(n.title));
    assert.equal(notes.length, 1);

    // Ficha do frete pelo CT-e (Comercial consulta): acha com zeros à esquerda e mostra onde está a mercadoria
    const ficha = ok(await call('com1', '/api/centro-logistico/frete-cte?q=009001')).rows;
    assert.equal(ficha.length, 1);
    assert.equal(ficha[0].protocol, f.protocol);
    assert.equal(ficha[0].volumes.length, 1);
    assert.equal(ficha[0].volumes[0].endereco, 'B-01');
    assert.match(ficha[0].volumes[0].onde, /Salvador.*B-01/);
    assert.match(ficha[0].resumo, /no galpão/);
    assert.equal(ok(await call('com1', '/api/centro-logistico/frete-cte?q=777777')).rows.length, 0);

    // Busca única por CT-e e por placa
    assert.equal(ok(await call('mon', '/api/centro-logistico/busca?q=9001')).rows[0].id, v1.id);
    assert.equal(ok(await call('mon', '/api/centro-logistico/busca?q=ABC1D23')).rows.length, 2);

    // Painel da unidade
    const dash = ok(await call('exp', '/api/centro-logistico?unidade=SSA-BA'));
    assert.equal(dash.kpis.volumes, 2);
    assert.equal(dash.kpis.entradasHoje, 2);
    assert.equal(dash.layout.find((z: any) => z.id === 'B').posicoes[0].volumes, 1);

    // Avaria vai para a área de avarias; mover para rua libera a avaria
    const av = ok(await call('mon', `/api/centro-logistico/volumes/${v1.id}/avaria`, { descricao: 'Caixa amassada', fotos: [png] }));
    assert.equal(av.row.status, 'AVARIADO');
    assert.match(av.row.endereco, /^AVR-/);
    const mv = ok(await call('mon', `/api/centro-logistico/volumes/${v1.id}/endereco`, { endereco: 'B-03' }));
    assert.equal(mv.row.status, 'ARMAZENADO');
    assert.equal(mv.row.avaria, undefined);

    // Transferência SSA → GRU: chega com conferência; um volume falta
    const extra = ok(await call('mon', '/api/centro-logistico/entrada', { unidade: 'SSA-BA', motorista: 'M', placa: 'XYZ9A88', volumes: [{ cliente: 'Outro SP', destino: 'Guarulhos/SP', pesoKg: 20 }] })).volumes[0];
    const trf = ok(await call('mon', '/api/centro-logistico/transferencias', { volumeIds: [v2.id, extra.id], motorista: 'Carlos Transf', placa: 'TRF1A11' })).transferencia;
    assert.equal(trf.codigo, 'TRF-001');
    assert.equal(trf.destino, 'GRU-SP');
    const spNotes = ok(await call('expsp', '/api/meus-fretes/notifications')).notifications.filter((n: any) => /TRF-001/.test(n.title));
    assert.equal(spNotes.length, 1, 'equipe de Guarulhos avisada da transferência');
    const rec = ok(await call('monsp', `/api/centro-logistico/transferencias/${trf.id}/receber`, { recebidos: [v2.id] })).transferencia;
    assert.equal(rec.status, 'RECEBIDA_COM_DIVERGENCIA');
    assert.deepEqual(rec.faltas, [extra.id]);
    const sp = ok(await call('expsp', '/api/centro-logistico?unidade=GRU-SP'));
    assert.equal(sp.volumes.length, 1);
    assert.equal(sp.volumes[0].endereco, 'A-01', 'em Guarulhos, destino SP é entrega local (rua A)');
    assert.equal((await call('monsp', `/api/centro-logistico/transferencias/${trf.id}/receber`, { recebidos: [v2.id] })).status, 409);

    // Saída: volume deixa o galpão e o histórico fica completo
    ok(await call('mon', '/api/centro-logistico/saida', { volumeIds: [v1.id], motorista: 'Pedro Entrega', placa: 'ENT2B22', doca: 'DOCA-2' }));
    const det = ok(await call('mon', `/api/centro-logistico/volumes/${v1.id}`));
    assert.equal(det.row.status, 'EXPEDIDO');
    assert.equal(det.saida.placa, 'ENT2B22');
    assert.deepEqual(det.row.eventos.map((e: any) => e.tipo), ['ENTRADA', 'AVARIA', 'ENDERECO', 'SAIDA']);
    assert.equal((await call('mon', '/api/centro-logistico/saida', { volumeIds: [v1.id], motorista: 'P', placa: 'Q' })).status, 409);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
