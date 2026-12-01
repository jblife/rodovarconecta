import test from 'node:test';
import assert from 'node:assert/strict';
import { newsTopic, parseRss, scoreNews } from '../src/server/newsRobot';
import { assessRisk, departureIso, pickHour, travelHoursWithRests } from '../src/server/routeWeather';

const rss = `<?xml version="1.0"?><rss><channel>
<item><title><![CDATA[Diesel sobe 3% nas bombas e caminhoneiros reclamam]]></title><link>https://exemplo.com/diesel</link>
<pubDate>${new Date().toUTCString()}</pubDate><description><![CDATA[<p>O preço do diesel subiu nas refinarias&#8230;</p>]]></description>
<media:content url="https://exemplo.com/foto.jpg" medium="image"/></item>
<item><title>Final do campeonato de futebol</title><link>https://exemplo.com/futebol</link><pubDate>${new Date().toUTCString()}</pubDate><description>Jogo</description></item>
</channel></rss>`;

test('Radar: lê RSS com CDATA, entidades e imagem', () => {
  const items = parseRss(rss, { name: 'Teste', url: 'x', kind: 'geral' });
  assert.equal(items.length, 2);
  assert.equal(items[0].title, 'Diesel sobe 3% nas bombas e caminhoneiros reclamam');
  assert.equal(items[0].image, 'https://exemplo.com/foto.jpg');
  assert.match(items[0].description, /pre[çc]o do diesel subiu nas refinarias…/);
});

test('Radar: só publica o que é do tema da transportadora e recente', () => {
  const [diesel, futebol] = parseRss(rss, { name: 'Teste', url: 'x', kind: 'geral' });
  assert.ok(scoreNews(diesel) > 10);
  assert.equal(scoreNews(futebol), 0);
  const velha = { ...diesel, pubDate: new Date(Date.now() - 10 * 86400000).toUTCString() };
  assert.equal(scoreNews(velha), 0, 'mais de 7 dias não entra');
  assert.equal(newsTopic(diesel), 'combustivel');
  assert.equal(newsTopic({ title: 'Chuva forte deixa BR-116 com pontos de alagamento', description: '' }), 'clima');
});

test('Clima: tempo de viagem respeita a Lei do Motorista', () => {
  assert.equal(travelHoursWithRests(4), 4);
  assert.equal(travelHoursWithRests(6), 6.5, 'uma pausa de 30 min');
  assert.equal(travelHoursWithRests(12), 12 + 1 + 11, 'duas pausas e um descanso de 11 h');
});

test('Clima: avaliação de risco para caminhão', () => {
  const base = { timeIso: '', tempC: 25, chuvaMm: 0, chanceChuva: 10, codigo: 1, ventoKmh: 10, rajadaKmh: 15, visibilidadeM: 20000 };
  assert.equal(assessRisk(base).risco, 'BAIXO');
  assert.equal(assessRisk({ ...base, codigo: 95 }).risco, 'ALTO');
  assert.equal(assessRisk({ ...base, codigo: 63, chuvaMm: 2 }).risco, 'MEDIO');
  assert.equal(assessRisk({ ...base, rajadaKmh: 70 }).risco, 'ALTO');
  assert.equal(assessRisk({ ...base, codigo: 45, visibilidadeM: 500 }).risco, 'MEDIO');
});

test('Clima: escolhe a hora da previsão mais próxima e ignora fora do alcance', () => {
  const data = { hourly: { time: ['2026-12-01T09:00', '2026-12-01T10:00'], temperature_2m: [24, 26], precipitation: [0, 1], precipitation_probability: [5, 60], weathercode: [1, 61], windspeed_10m: [5, 8], windgusts_10m: [10, 20], visibility: [20000, 9000] } };
  assert.equal(pickHour(data, '2026-12-01T10:10:00Z')?.tempC, 26);
  assert.equal(pickHour(data, '2026-12-05T10:00:00Z'), null);
  assert.equal(departureIso('2026-12-01', '06:00'), '2026-12-01T09:00:00.000Z');
});
