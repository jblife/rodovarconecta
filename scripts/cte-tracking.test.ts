import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCteTrackingRows } from '../src/server/routes/cteTrackingRoutes.ts';

const base = { situacaoComercial: 'EM_MONITORAMENTO', situacaoOperacional: 'LIBERADO_MONITORAMENTO', cliente: 'C', origemCidadeUf: 'A', destinoCidadeUf: 'B' } as any;

test('acompanhamento de CT-e: mostra CT-e e pagamento sem valores e ignora fretes em negociação', () => {
  const rows = buildCteTrackingRows(
    [
      { ...base, id: 'f1', protocol: 'RDV-001', situacaoMonitoramento: 'CARREGADO_EM_TRANSPORTE', situacaoFinanceira: 'ADIANTAMENTO_PAGO', cteControle: { statusFiscal: 'VINCULADO', numero: '7101' }, updatedAtIso: '2026-12-13T10:00:00Z' },
      { ...base, id: 'f2', protocol: 'RDV-002', situacaoMonitoramento: 'NAO_LIBERADO', situacaoFinanceira: 'NAO_INICIADO', cteControle: { statusFiscal: 'PENDENTE' }, updatedAtIso: '2026-12-12T10:00:00Z' },
      { ...base, id: 'f3', protocol: 'RDV-003', situacaoComercial: 'EM_NEGOCIACAO', situacaoOperacional: 'NAO_ENVIADO' },
    ],
    [{ code: 'RDV-001', adiantamentoPago: true, adiantamentoPagoEm: '12/12/2026 09:00', saldoPago: false }, { code: 'RDV-001::col-1', saldoPago: true }],
  );
  assert.deepEqual(rows.map((r) => r.protocol), ['RDV-001', 'RDV-002']);
  assert.deepEqual(rows[0].cte, { situacao: 'COM_CTE', numero: '7101', emitidoEm: undefined });
  assert.equal(rows[0].adiantamento.situacao, 'PAGO');
  assert.equal(rows[0].saldo.situacao, 'PENDENTE');
  assert.equal(rows[1].cte.situacao, 'SEM_CTE');
  assert.equal(rows[1].adiantamento.situacao, 'NAO_SE_APLICA');
  assert.equal(JSON.stringify(rows).includes('Centavos'), false);
});
