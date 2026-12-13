import test from 'node:test';
import assert from 'node:assert/strict';
import { compararValorMercadoria, textoDivergencia } from '../src/lib/merchandiseDivergence';
import { applyMerchandiseCheck } from '../src/server/merchandiseCheck';

test('Divergência: tolerância de R$ 100 ou 1% do valor da proposta', () => {
  // R$ 185.000,00 na proposta: tolerância de 1% = R$ 1.850,00
  assert.equal(compararValorMercadoria(18_500_000, 18_600_000).divergente, false);
  assert.equal(compararValorMercadoria(18_500_000, 18_700_000).divergente, true);
  assert.equal(compararValorMercadoria(18_500_000, 15_000_000).diferencaPct, -18.9);
  // Valor pequeno: vale o piso de R$ 100,00
  assert.equal(compararValorMercadoria(500_000, 509_000).divergente, false);
  assert.equal(compararValorMercadoria(500_000, 511_000).divergente, true);
  // Sem valor de um dos lados não há o que comparar
  assert.equal(compararValorMercadoria(0, 100).divergente, false);
  assert.equal(compararValorMercadoria(100_000, 0).divergente, false);
});

test('Divergência: abre o alerta, avisa vendedor e Expedição e fecha quando o valor é corrigido', () => {
  const avisos: any[] = [];
  const deps = {
    pushFreightNotification: (n: any) => avisos.push(n),
    getAllServerUsers: () => [{ id: 'vend', active: true }, { id: 'exp', active: true }, { id: 'emi', active: true }] as any,
  };
  const f: any = { id: 'f1', protocol: 'RDV-900', comercialResponsavelId: 'vend', expedicaoResponsavelId: 'exp', propostaNumero: 'PF-2026-0003', propostaValorMercadoriaCentavos: 18_500_000 };
  const r = applyMerchandiseCheck(f, 15_000_000, 'EMISSAO', { id: 'emi', name: 'Emília' }, deps);
  assert.match(r || '', /divergência aberto/);
  assert.equal(f.divergenciaMercadoria.origem, 'EMISSAO');
  assert.deepEqual(avisos.map((a) => a.recipientId).sort(), ['exp', 'vend']);
  assert.match(textoDivergencia(f.divergenciaMercadoria), /no CT-e: R\$\s?150\.000,00.*PF-2026-0003/);
  // Mesmo valor de novo não repete o aviso
  assert.equal(applyMerchandiseCheck(f, 15_000_000, 'EMISSAO', { id: 'emi', name: 'Emília' }, deps), null);
  // Corrigido: alerta encerrado
  assert.match(applyMerchandiseCheck(f, 18_500_000, 'EMISSAO', { id: 'emi', name: 'Emília' }, deps) || '', /encerrado/);
  assert.equal(f.divergenciaMercadoria, undefined);
  // Frete sem proposta: nada a conferir
  assert.equal(applyMerchandiseCheck({ id: 'f2' } as any, 100, 'EXPEDICAO', { id: 'x', name: 'x' }, deps), null);
});
