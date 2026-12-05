/**
 * Dia da entrega (AAAA-MM-DD) de um frete.
 * `entregaComprovadaEm` é gravado como texto ("01/12/2026 22:26", horário informado pelo
 * Monitoramento) ou ISO em registros antigos; sem data reconhecível, usa a última atualização.
 */
export function deliveryDayIso(f: { entregaComprovadaEm?: string; updatedAtIso?: string }): string {
  const raw = String(f.entregaComprovadaEm || '').trim();
  const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(raw);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  return String(f.updatedAtIso || '').slice(0, 10);
}

export const isDelivered = (f: { situacaoMonitoramento?: string; situacaoOperacional?: string }) =>
  f.situacaoMonitoramento === 'ENTREGUE' || f.situacaoMonitoramento === 'FINALIZADO' || f.situacaoOperacional === 'CONCLUIDO';
