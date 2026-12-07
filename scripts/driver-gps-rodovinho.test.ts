import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { clientIp, deviceLabel, isValidGpsToken, latestLivePing, registerDriverGps, sanitizePing } from '../src/server/driverGps';
import { OUT_OF_BOUNDS, answer, celebrationFor, isOffensive, morningPost, reactionTo } from '../src/server/rodovinho';

// ---------------------------------------------------------------- GPS do motorista
test('GPS: valida e normaliza a posição (m/s vira km/h)', () => {
  assert.deepEqual(sanitizePing({ lat: -12.97111111, lng: -38.5108, precisao: 12.4, velocidade: 25, direcao: 90.6 }), {
    lat: -12.971111,
    lng: -38.5108,
    precisaoM: 12,
    velocidadeKmh: 90,
    direcao: 91,
  });
  assert.equal(sanitizePing({ lat: 0, lng: 0 }), null);
  assert.equal(sanitizePing({ lat: 95, lng: 10 }), null);
  assert.equal(sanitizePing({ lat: 'x', lng: 10 }), null);
  assert.equal(sanitizePing({ lat: -12, lng: -38, velocidade: null }).velocidadeKmh, null);
});

test('GPS: IP pelo cabeçalho do túnel e aparelho resumido', () => {
  assert.equal(clientIp({ headers: { 'cf-connecting-ip': '177.10.20.30' }, ip: '127.0.0.1' }), '177.10.20.30');
  assert.equal(clientIp({ headers: {}, ip: '::ffff:192.168.0.9' }), '192.168.0.9');
  assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'), 'Android 14 · Chrome');
  assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit Version/17 Mobile Safari/604.1'), 'iOS 17.2 · Safari');
});

test('GPS: só é "ao vivo" por 30 minutos e nunca quando pausado', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  const link: any = { token: 'x', pings: [{ lat: 1, lng: 1, em: '2026-12-06T11:45:00Z' }] };
  assert.ok(latestLivePing(link, now));
  assert.equal(latestLivePing({ ...link, pausadoEm: '2026-12-06T11:50:00Z' }, now), null);
  assert.equal(latestLivePing({ ...link, pings: [{ lat: 1, lng: 1, em: '2026-12-06T11:00:00Z' }] }, now), null);
  assert.equal(isValidGpsToken('abc'), false);
});

test('GPS: rotas públicas pedem consentimento, gravam IP/aparelho e respeitam o intervalo', async () => {
  const app = express();
  app.use(express.json());
  const db: any = { driverGpsLinks: {} };
  const token = 'T'.repeat(32);
  db.driverGpsLinks[token] = { token, freightId: 'f-x', protocol: 'RDV-9999', createdById: 'u1', createdByName: 'Teste', createdAtIso: new Date().toISOString(), pings: [] };
  registerDriverGps(app, { db, save: () => {}, requireApprovedSession: (_req: any, _res: any, next: any) => next() });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/publico/motorista/${token}`;
  try {
    const post = (body: any) => fetch(`${base}/localizacao`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (Linux; Android 13) Chrome/119', 'cf-connecting-ip': '200.1.2.3' }, body: JSON.stringify(body) });
    const sem = await post({ lat: -12.9, lng: -38.5 });
    assert.equal(sem.status, 400, 'sem consentimento não grava');
    const ok = await post({ consentimento: true, lat: -12.9, lng: -38.5, precisao: 10 });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).gravado, true);
    const link = db.driverGpsLinks[token];
    assert.equal(link.pings.length, 1);
    assert.equal(link.aceite.aparelho, 'Android 13 · Chrome');
    const cedo = await post({ consentimento: true, lat: -12.91, lng: -38.51 });
    assert.equal((await cedo.json()).gravado, false, 'menos de 15s: não grava de novo');
    const parar = await fetch(`${base}/parar`, { method: 'POST' });
    assert.equal(parar.status, 200);
    assert.ok(db.driverGpsLinks[token].pausadoEm);
  } finally {
    server.close();
  }
});

// ---------------------------------------------------------------- Rodovinho
test('Rodovinho: datas comemorativas fixas e móveis do Brasil', () => {
  assert.equal(celebrationFor(new Date('2026-12-25T12:00:00-03:00'))?.name, 'Natal');
  assert.equal(celebrationFor(new Date('2026-09-16T12:00:00-03:00'))?.name, 'Dia Nacional do Caminhoneiro');
  assert.equal(celebrationFor(new Date('2026-07-02T12:00:00-03:00'))?.name, 'Independência da Bahia');
  assert.equal(celebrationFor(new Date('2026-04-05T12:00:00-03:00'))?.name, 'Páscoa'); // Páscoa 2026
  assert.equal(celebrationFor(new Date('2026-02-17T12:00:00-03:00'))?.name, 'Carnaval');
  assert.equal(celebrationFor(new Date('2026-05-10T12:00:00-03:00'))?.name, 'Dia das Mães');
  assert.equal(celebrationFor(new Date('2026-08-09T12:00:00-03:00'))?.name, 'Dia dos Pais');
  assert.equal(celebrationFor(new Date('2026-12-08T12:00:00-03:00')), null);
});

const asker: any = { id: 'u1', name: 'Ana Souza', active: true, approvalStatus: 'APROVADO', accessLevel: 'COLABORADOR', department: 'Comercial' };
const users: any[] = [asker, { id: 'u2', name: 'Bruno Lima', roleTitle: 'Analista', department: 'Monitoramento', active: true, approvalStatus: 'APROVADO' }];

test('Rodovinho: fora do limite responde sempre "(....) ......"', () => {
  assert.ok(isOffensive('você é um idiota'));
  assert.equal(answer({ text: '@Rodovinho seu idiota', asker, users }).text, OUT_OF_BOUNDS);
  assert.equal(isOffensive('bom dia, equipe!'), false);
});

test('Rodovinho: responde sobre pessoas e marca quem foi citado', () => {
  const r = answer({ text: '@Rodovinho quem é o Bruno?', asker, users });
  assert.match(r.text, /Bruno Lima é Analista no setor Monitoramento/);
  assert.deepEqual(r.mentionIds.sort(), ['u1', 'u2']);
});

test('Rodovinho: sem frete marcado explica como perguntar', () => {
  const r = answer({ text: '@Rodovinho me ajuda com uma coisa?', asker, users });
  assert.ok(r.text.length > 20);
  assert.ok(r.mentionIds.includes('u1'));
});

test('Rodovinho: parabeniza conquistas e conforta sem se meter no resto', () => {
  assert.equal(reactionTo('Fechamos o contrato com a Ambev!', 'Carla Dias')?.kind, 'congrats');
  assert.equal(reactionTo('Estou no hospital, orem por mim', 'Carla Dias')?.kind, 'comfort');
  assert.equal(reactionTo('Reunião às 15h na sala 2', 'Carla Dias'), null);
});

test('Rodovinho: bom dia do Natal parabeniza e puxa conversa marcando alguém', () => {
  const state: any = {};
  const m = morningPost(users, state, new Date('2026-12-25T08:00:00-03:00'));
  assert.match(m.content, /Feliz Natal/);
  assert.equal(m.mentionIds.length, 1);
  assert.match(m.content, /@Rodovinho/);
});

// ---------------------------------------------------------------- Endereço seguro (https)
test('Endereço seguro: aprende o https do túnel e ignora IP da rede/localhost', async () => {
  const { httpsOriginOf, isPrivateHost } = await import('../src/server/publicBaseUrl');
  assert.equal(httpsOriginOf({ headers: { host: 'abc-def.trycloudflare.com', 'cf-ray': 'x' } } as any), 'https://abc-def.trycloudflare.com');
  assert.equal(httpsOriginOf({ headers: { host: 'portal.rodovar.com.br', 'x-forwarded-proto': 'https' } } as any), 'https://portal.rodovar.com.br');
  assert.equal(httpsOriginOf({ headers: { host: '192.168.100.62:3001' } } as any), '');
  assert.equal(httpsOriginOf({ headers: { host: 'localhost:3001', 'x-forwarded-proto': 'https' } } as any), '');
  assert.equal(httpsOriginOf({ headers: { host: 'portal.rodovar.com.br' } } as any), '', 'http puro não conta');
  assert.ok(isPrivateHost('192.168.0.5:3001'));
  assert.ok(!isPrivateHost('x.trycloudflare.com'));
});

// ---------------------------------------------------------------- App em segundo plano (Traccar Client / OsmAnd)
test('Rastreador em segundo plano: lê formato OsmAnd (URL/formulário) e JSON das versões novas', async () => {
  const { parseTrackerPayload } = await import('../src/server/driverGps');
  const token = 'A'.repeat(32);
  const a = parseTrackerPayload({ id: token, lat: '-12.97', lon: '-38.51', timestamp: '1765080000', speed: '50', bearing: '90', accuracy: '8', batt: '76.0' }, {})!;
  assert.equal(a.token, token);
  assert.equal(a.ping.velocidadeKmh, 93); // 50 nós
  assert.equal(a.emMs, 1765080000000);
  assert.equal(a.bateria, 76);
  const b = parseTrackerPayload({}, { device_id: token, location: { timestamp: '2026-12-07T10:00:00.000Z', coords: { latitude: -12.5, longitude: -38.9, speed: 25, heading: 180, accuracy: 5 }, battery: { level: 0.42 } } })!;
  assert.equal(b.ping.velocidadeKmh, 90); // 25 m/s
  assert.equal(b.emMs, Date.parse('2026-12-07T10:00:00.000Z'));
  assert.equal(b.bateria, 42);
  assert.equal(parseTrackerPayload({ id: 'curto', lat: 1, lon: 1 }, {}), null);
  assert.equal(parseTrackerPayload({ id: token, lat: 0, lon: 0 }, {}), null);
});

test('Rastreador em segundo plano: grava com a tela desligada, encaixa posições guardadas e respeita link desativado', async () => {
  const { registerDriverGps } = await import('../src/server/driverGps');
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  const db: any = { driverGpsLinks: {} };
  const token = 'B'.repeat(32);
  db.driverGpsLinks[token] = { token, freightId: 'f-y', protocol: 'RDV-7777', createdById: 'u1', createdByName: 'Teste', createdAtIso: new Date().toISOString(), pings: [] };
  registerDriverGps(app, { db, save: () => {}, requireApprovedSession: (_q: any, _s: any, n: any) => n() });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/publico/rastreador`;
  try {
    const now = Date.now();
    const form = (o: any) => fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
    const r1 = await form({ id: token, lat: '-12.9', lon: '-38.5', timestamp: String(now), speed: '10' });
    assert.equal(r1.status, 200);
    assert.equal(await r1.text(), 'OK');
    const link = db.driverGpsLinks[token];
    assert.equal(link.pings.length, 1);
    assert.equal(link.pings[0].fonte, 'app');
    assert.ok(link.aceite, 'instalar o app e colocar o código registra o aceite');
    // Posição guardada sem sinal (5 min antes) chega depois e entra antes
    const r2 = await fetch(`${base}?id=${token}&lat=-12.8&lon=-38.4&timestamp=${Math.floor((now - 300_000) / 1000)}`);
    assert.equal(r2.status, 200);
    assert.equal(link.pings.length, 2);
    assert.ok(Date.parse(link.pings[0].em) < Date.parse(link.pings[1].em), 'fica em ordem de horário');
    // JSON (versão nova do app)
    const r3 = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ device_id: token, location: { timestamp: new Date(now - 120_000).toISOString(), coords: { latitude: -12.7, longitude: -38.3, speed: 20 } } }) });
    assert.equal(r3.status, 200);
    assert.equal(link.pings.length, 3);
    link.revokedAtIso = new Date().toISOString();
    assert.equal((await form({ id: token, lat: '-12.6', lon: '-38.2' })).status, 404);
  } finally {
    server.close();
  }
});
