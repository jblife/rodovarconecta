import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryDayIso, isDelivered } from '../src/lib/deliveryDate';

test('Data da entrega: lê "dd/mm/aaaa hh:mm", ISO e cai na última atualização', () => {
  assert.equal(deliveryDayIso({ entregaComprovadaEm: '01/12/2026 22:26' }), '2026-12-01');
  assert.equal(deliveryDayIso({ entregaComprovadaEm: '2026-11-30T10:00:00.000Z' }), '2026-11-30');
  assert.equal(deliveryDayIso({ entregaComprovadaEm: '14h30 no cliente', updatedAtIso: '2026-11-29T08:00:00.000Z' }), '2026-11-29');
  // Antes o Painel TV comparava "01/12/2026" com "2026-11-29" e escondia fretes entregues
  assert.ok(deliveryDayIso({ entregaComprovadaEm: '01/12/2026 09:00' }) >= '2026-11-29');
});

test('Entregue: Monitoramento entregue/finalizado ou operação concluída', () => {
  assert.equal(isDelivered({ situacaoMonitoramento: 'ENTREGUE' }), true);
  assert.equal(isDelivered({ situacaoMonitoramento: 'FINALIZADO' }), true);
  assert.equal(isDelivered({ situacaoOperacional: 'CONCLUIDO' }), true);
  assert.equal(isDelivered({ situacaoMonitoramento: 'NO_LOCAL_ENTREGA', situacaoOperacional: 'LIBERADO_MONITORAMENTO' }), false);
});
