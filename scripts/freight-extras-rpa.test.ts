import test from 'node:test';
import assert from 'node:assert/strict';
import { reaisPorExtenso, sanitizeEquipeApoio, totalEquipeApoio, deliveryLegs } from '../src/lib/freightExtras';
import { applyFreightExtras } from '../src/lib/freightExtrasServer';
import { findCustomerCover } from '../src/lib/customerCoverMatch';
import { adiantamentoPercent, buildRpaPages, buildRpaHtml, type RpaOptions } from '../src/lib/rpaDocument';

const opts = (over: Partial<RpaOptions> = {}): RpaOptions => ({
  company: { brand: 'RODOVAR', legalName: 'RODOVAR', cnpj: '49908710000103', logoUrl: '' } as any,
  modo: 'JUNTO', parcela: 'TOTAL', incluirFrete: true, incluirChapas: true, incluirAjudantes: true,
  descontosCentavos: 0, descontosDescricao: '', emitidoPor: 'Teste', emitidoEm: new Date('2026-12-06T12:00:00Z'), ...over,
});
const freight = (over: any = {}) => ({
  id: 'f1', protocol: 'RDV-9', cliente: 'Cliente', origemCidadeUf: 'Salvador/BA', destinoCidadeUf: 'Feira de Santana/BA',
  valorContratadoCentavos: 300000,
  multiStopEntregas: [{ id: 'e2', cidadeUf: 'Alagoinhas/BA', endereco: 'Rua B' }],
  equipeApoio: { chapas: 2, valorChapaCentavos: 15000, ajudantes: 1, valorAjudanteCentavos: 10000, pagoPor: 'TRANSPORTADORA' },
  ...over,
}) as any;

test('valor por extenso em reais', () => {
  assert.equal(reaisPorExtenso(100), 'um real');
  assert.equal(reaisPorExtenso(150050), 'mil e quinhentos reais e cinquenta centavos');
});

test('equipe de apoio: limpa e soma chapas e ajudantes', () => {
  const e = sanitizeEquipeApoio({ chapas: '2', valorChapaCentavos: 15000, ajudantes: 1, valorAjudanteCentavos: 10000 });
  assert.ok(e);
  assert.equal(totalEquipeApoio(e), 40000);
  assert.equal(sanitizeEquipeApoio({ chapas: 0, ajudantes: 0 }), undefined);
});

test('extras do frete: só aplica campos enviados e guarda entregas com valores', () => {
  assert.deepEqual(applyFreightExtras({}, { cliente: 'x' }), {});
  const out = applyFreightExtras({}, { multiStopEntregas: [{ cidadeUf: 'Alagoinhas/BA', valorMotoristaCentavos: 5000 }, { cidadeUf: '' }], cargaLivreDescarga: true, rpaModo: 'SEPARADO' });
  assert.equal(out.multiStopEntregas?.length, 1);
  assert.equal(out.multiStopEntregas?.[0].valorMotoristaCentavos, 5000);
  assert.equal(out.cargaLivreDescarga, true);
  assert.equal(out.rpaModo, 'SEPARADO');
  assert.equal(applyFreightExtras({}, { cargaLivreDescarga: null }).cargaLivreDescarga, undefined);
});

test('capa do cliente: nome exato ou o mais recente com nome parecido', () => {
  const covers = [
    { key: 'brf', customer: 'BRF', dataUrl: 'a', updatedAt: '2026-01-01' },
    { key: 'brf s.a.', customer: 'BRF S.A.', dataUrl: 'b', updatedAt: '2026-12-01' },
  ];
  assert.equal(findCustomerCover(covers, 'BRF Ltda')?.dataUrl, 'b');
  assert.equal(findCustomerCover(covers, 'Outra Empresa'), undefined);
});

test('RPA: tudo junto soma frete e equipe; separado gera um por entrega', () => {
  const f = freight();
  assert.equal(deliveryLegs(f).length, 2);
  const junto = buildRpaPages(f, opts());
  assert.equal(junto.length, 1);
  assert.equal(junto[0].brutoCentavos, 300000 + 40000);
  const sep = buildRpaPages(f, opts({ modo: 'SEPARADO', descontosCentavos: 1000 }));
  assert.equal(sep.length, 2);
  assert.equal(sep.reduce((a, p) => a + p.brutoCentavos, 0), 340000);
  assert.equal(sep[0].descontosCentavos, 1000);
  assert.equal(sep[1].descontosCentavos, 0);
});

test('RPA: adiantamento usa o percentual das condições e o HTML escapa texto', () => {
  assert.equal(adiantamentoPercent('80% adiantamento / 20% saldo'), 80);
  assert.equal(adiantamentoPercent(''), 70);
  const f = freight({ equipeApoio: undefined, multiStopEntregas: [], condicoesPagamento: '80% adiantamento', cliente: '<b>X</b>' });
  assert.equal(buildRpaPages(f, opts({ parcela: 'ADIANTAMENTO' }))[0].brutoCentavos, 240000);
  const html = buildRpaHtml(f, opts());
  assert.ok(html.includes('&lt;b&gt;X&lt;/b&gt;'));
  assert.ok(!html.includes('<b>X</b>'));
});
