import test from 'node:test';
import assert from 'node:assert/strict';
import { haversineKm, locateCity, roadEstimate } from '../src/lib/brCities';

test('mapa de rotas: lê cidade/UF em vários formatos', () => {
  assert.equal(locateCity('Recife/PE')?.aproximada, false);
  assert.equal(locateCity('Maceió - AL')?.cidade, 'Maceió');
  assert.equal(locateCity('Guarulhos-SP')?.uf, 'SP');
  assert.equal(locateCity('Feira de Santana - BA')?.aproximada, false);
  assert.equal(locateCity('Cidade Desconhecida/PI')?.aproximada, true);
  assert.equal(locateCity('asdasda'), null);
  assert.equal(locateCity(''), null);
});

test('mapa de rotas: distância e tempo estimados', () => {
  const ssa = locateCity('Salvador/BA')!;
  const rec = locateCity('Recife/PE')!;
  const km = haversineKm(ssa, rec);
  assert.ok(km > 600 && km < 720, `Salvador–Recife em linha reta ≈ 675 km, veio ${km}`);
  const est = roadEstimate(km);
  assert.ok(est.km > km && est.horas >= 10);
});
