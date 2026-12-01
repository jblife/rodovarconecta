import test from 'node:test';
import assert from 'node:assert/strict';
import { sceneWeatherFrom, skyAt } from '../src/lib/tvScene';
import { roadKmBetween } from '../src/server/routeWeather';

test('Painel TV: céu acompanha a hora do dia', () => {
  const noon = skyAt(12 * 60);
  assert.equal(noon.darkness, 0);
  assert.equal(noon.lampsOn, false);
  assert.ok(noon.sunX > 40 && noon.sunX < 60, 'sol no alto ao meio-dia');
  const afternoon = skyAt(16 * 60 + 40);
  assert.equal(afternoon.phase, 'tarde');
  assert.equal(afternoon.lampsOn, false);
  const dusk = skyAt(18 * 60 + 20);
  assert.equal(dusk.lampsOn, true, 'postes acendem ao anoitecer');
  assert.ok(dusk.darkness > 0.4 && dusk.darkness < 1);
  const night = skyAt(23 * 60);
  assert.ok(night.darkness >= 0.9);
  assert.ok(night.moonX > 0, 'lua no céu à noite');
  assert.ok(night.sunX < 0, 'sol escondido à noite');
});

test('Painel TV: clima da rota vira animação', () => {
  const h = (o: any) => ({ codigo: 1, chuvaMm: 0, visibilidadeM: 20000, rajadaKmh: 10, ventoKmh: 8, ...o });
  assert.equal(sceneWeatherFrom(null).kind, 'clear');
  assert.equal(sceneWeatherFrom(h({ codigo: 96 })).kind, 'storm');
  assert.equal(sceneWeatherFrom(h({ codigo: 63, chuvaMm: 2 })).kind, 'rain');
  assert.equal(sceneWeatherFrom(h({ codigo: 45 })).kind, 'fog');
  assert.equal(sceneWeatherFrom(h({ codigo: 53 })).kind, 'drizzle');
  assert.equal(sceneWeatherFrom(h({ codigo: 3 })).kind, 'clouds');
});

test('Distância estimada entre cidades (linha reta × 1,3)', () => {
  const km = roadKmBetween({ lat: -12.97, lon: -38.5 }, { lat: -14.86, lon: -40.84 }); // Salvador → V. da Conquista
  assert.ok(km > 380 && km < 560, String(km));
});
