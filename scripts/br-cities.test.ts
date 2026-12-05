import test from 'node:test';
import assert from 'node:assert/strict';
import { haversineKm, locateCity } from '../src/lib/brCities';
import { truckHours } from '../src/server/roadDistance';

test('mapa de rotas: lê cidade/UF em vários formatos', () => {
  assert.equal(locateCity('Recife/PE')?.aproximada, false);
  assert.equal(locateCity('Maceió - AL')?.cidade, 'Maceió');
  assert.equal(locateCity('Guarulhos-SP')?.uf, 'SP');
  assert.equal(locateCity('Feira de Santana - BA')?.aproximada, false);
  assert.equal(locateCity('Cidade Desconhecida/PI')?.aproximada, true);
  assert.equal(locateCity('asdasda'), null);
  assert.equal(locateCity(''), null);
});

test('mapa de rotas: linha reta só para geometria; horas de caminhão a partir da rota real', () => {
  const ssa = locateCity('Salvador/BA')!;
  const rec = locateCity('Recife/PE')!;
  const km = haversineKm(ssa, rec);
  assert.ok(km > 600 && km < 720, `Salvador–Recife em linha reta ≈ 675 km, veio ${km}`);
  // OSRM: Salvador→Maceió 576 km em 473 min de carro → caminhão ≥ 9,6 h (60 km/h) e 9,1 h (×1,15)
  assert.equal(truckHours(576, 473), 9.6);
  assert.equal(truckHours(100, 120), 2.3);
});
