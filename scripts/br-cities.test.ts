import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIbgeMunicipios } from '../src/server/brCities.ts';

test('cidades IBGE: lê o formato nivelado e o normal, marca capitais e remove repetidas', () => {
  const list = parseIbgeMunicipios([
    { 'municipio-nome': 'Salvador', 'UF-sigla': 'BA' },
    { 'municipio-nome': 'Feira de Santana', 'UF-sigla': 'BA' },
    { 'municipio-nome': 'Salvador', 'UF-sigla': 'BA' },
    { nome: 'Brasília', microrregiao: { mesorregiao: { UF: { sigla: 'DF' } } } },
    { 'municipio-nome': '', 'UF-sigla': 'SP' },
    { 'municipio-nome': 'Sem UF' },
  ]);
  assert.deepEqual(list, [
    ['Brasília', 'DF', 1],
    ['Feira de Santana', 'BA', 0],
    ['Salvador', 'BA', 1],
  ]);
  assert.deepEqual(parseIbgeMunicipios(null), []);
});

import { sanitizeStops } from '../src/lib/freightExtras.ts';

test('paradas da viagem: guardam cliente, comercial e valores de cada parada', () => {
  const out = sanitizeStops(
    [
      { id: 'col-1', cidadeUf: 'Feira de Santana - BA', endereco: 'Galpão 2', cliente: ' Distribuidora Norte ', comercialNome: 'Marival', valorClienteCentavos: 150000, valorMotoristaCentavos: 90000 },
      { cidadeUf: '', endereco: '' },
    ],
    'col',
  );
  assert.equal(out?.length, 1);
  assert.equal(out?.[0].cliente, 'Distribuidora Norte');
  assert.equal(out?.[0].comercialNome, 'Marival');
  assert.equal(out?.[0].valorClienteCentavos, 150000);
  assert.equal(out?.[0].valorMotoristaCentavos, 90000);
});
