/**
 * Alerta de margem do frete: índice = frete empresa (valor cobrado do cliente) ÷ frete motorista.
 * Abaixo do mínimo, alerta AMARELO; abaixo do crítico, alerta VERMELHO. Apenas alerta (não bloqueia).
 */
export const MARGEM_INDICE_MINIMO = 1.5; // abaixo disso: amarelo
export const MARGEM_INDICE_CRITICO = 1.2; // abaixo disso: vermelho

export type MargemNivel = 'VERDE' | 'AMARELO' | 'VERMELHO';

export function computeFreightMargin(
  valorCobradoClienteCentavos?: number | null,
  valorContratadoCentavos?: number | null
): { indice: number; nivel: MargemNivel } | null {
  const cobrado = Number(valorCobradoClienteCentavos) || 0;
  const contratado = Number(valorContratadoCentavos) || 0;
  if (cobrado <= 0 || contratado <= 0) return null;
  const indice = Math.round((cobrado / contratado) * 100) / 100;
  const nivel: MargemNivel =
    indice < MARGEM_INDICE_CRITICO ? 'VERMELHO' : indice < MARGEM_INDICE_MINIMO ? 'AMARELO' : 'VERDE';
  return { indice, nivel };
}

export function formatMargemIndice(indice: number): string {
  return `${indice.toFixed(2).replace('.', ',')}×`;
}
