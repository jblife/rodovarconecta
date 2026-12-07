import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentLegsFor } from '../src/server/financialProjection';
import { buildXlsx } from '../src/lib/xlsxWriter';

const base: any = { id: 'f1', destinoCidadeUf: 'Salvador/BA', valorContratadoCentavos: 300000, multiStopColetas: [], multiStopEntregas: [] };

test('pagamento junto: sem partes separadas', () => {
  assert.equal(paymentLegsFor({ ...base, rpaModo: 'JUNTO', multiStopEntregas: [{ id: 'ent-1', cidadeUf: 'Feira/BA', endereco: '', valorMotoristaCentavos: 50000 }] }), null);
});

test('pagamento separado: +1 pagamento por parada com valor do motorista', () => {
  const legs = paymentLegsFor({
    ...base,
    rpaModo: 'SEPARADO',
    multiStopColetas: [{ id: 'col-1', cidadeUf: 'Camaçari/BA', endereco: '', valorMotoristaCentavos: 40000 }],
    multiStopEntregas: [
      { id: 'ent-1', cidadeUf: 'Feira/BA', endereco: '', valorMotoristaCentavos: 60000 },
      { id: 'ent-2', cidadeUf: 'Alagoinhas/BA', endereco: '' },
    ],
  })!;
  assert.equal(legs.length, 3);
  assert.equal(legs[0].key, 'principal');
  assert.equal(legs[0].cents, 200000); // 3.000 - 400 - 600
  assert.deepEqual(legs.slice(1).map((l) => l.key), ['col-1', 'ent-1']);
});

test('pagamento separado sem valores nas paradas continua junto', () => {
  assert.equal(paymentLegsFor({ ...base, rpaModo: 'SEPARADO', multiStopEntregas: [{ id: 'ent-1', cidadeUf: 'X', endereco: '' }] }), null);
});

test('planilha XLSX é um ZIP válido com as planilhas', async () => {
  const blob = buildXlsx([{ name: 'Pagamentos', rows: [['Protocolo', 'Valor'], ['#1', 10.5]], moneyCols: [1] }]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.includes('xl/worksheets/sheet1.xml'));
  assert.ok(text.includes('Pagamentos'));
});
