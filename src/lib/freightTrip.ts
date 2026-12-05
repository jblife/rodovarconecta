// Viagem consolidada: um motorista leva fretes de vários vendedores, cada um com seu cliente e valor.
// Regras puras (sem servidor), usadas pelo servidor, pelas telas e pelos testes.
import type { TripAllocationMode } from '../types/index.ts';

export interface TripAllocationItem {
  id: string;
  /** Valor fechado com o cliente (centavos). */
  valorCentavos: number;
  pesoKg: number;
}

export const TRIP_ALLOCATION_LABEL: Record<TripAllocationMode, string> = {
  VALOR: 'Proporcional ao valor de cada frete',
  PESO: 'Proporcional ao peso de cada frete',
  MANUAL: 'Valores informados manualmente',
};

/**
 * Divide o valor do motorista entre os fretes da viagem.
 * Arredondamento pelo maior resto: a soma das partes é sempre exatamente o total.
 */
export function allocateTripPayment(
  totalCentavos: number,
  items: TripAllocationItem[],
  mode: TripAllocationMode,
  manual?: Record<string, number>
): { ok: true; shares: Record<string, number> } | { ok: false; error: string } {
  const total = Math.round(Number(totalCentavos) || 0);
  if (!(total > 0)) return { ok: false, error: 'Informe o valor combinado com o motorista para a viagem.' };
  if (items.length < 2) return { ok: false, error: 'Uma viagem consolidada precisa de pelo menos 2 fretes.' };

  if (mode === 'MANUAL') {
    const shares: Record<string, number> = {};
    let sum = 0;
    for (const it of items) {
      const v = Math.round(Number(manual?.[it.id]) || 0);
      if (v < 0) return { ok: false, error: 'Os valores do rateio não podem ser negativos.' };
      shares[it.id] = v;
      sum += v;
    }
    if (sum !== total) return { ok: false, error: `A soma do rateio (${formatCentavos(sum)}) precisa ser igual ao valor do motorista (${formatCentavos(total)}).` };
    return { ok: true, shares };
  }

  const weightOf = (it: TripAllocationItem) => Math.max(0, mode === 'PESO' ? Number(it.pesoKg) || 0 : Number(it.valorCentavos) || 0);
  let weights = items.map(weightOf);
  const wSum = weights.reduce((a, b) => a + b, 0);
  if (!(wSum > 0)) weights = items.map(() => 1); // sem base: divide igual
  const base = weights.reduce((a, b) => a + b, 0);
  const raw = items.map((it, i) => ({ id: it.id, exact: (total * weights[i]) / base }));
  const shares: Record<string, number> = {};
  let assigned = 0;
  for (const r of raw) {
    shares[r.id] = Math.floor(r.exact);
    assigned += shares[r.id];
  }
  const byRemainder = [...raw].sort((a, b) => b.exact - Math.floor(b.exact) - (a.exact - Math.floor(a.exact)));
  for (let i = 0; assigned < total; i = (i + 1) % byRemainder.length) {
    shares[byRemainder[i].id] += 1;
    assigned += 1;
  }
  return { ok: true, shares };
}

export function formatCentavos(c: number): string {
  return (Math.round(c) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Etapas do Monitoramento em ordem (para a linha do tempo de paradas). */
export const TRIP_STAGE_ORDER = [
  'NAO_LIBERADO',
  'NOVO_PARA_CARREGAR',
  'EM_DESLOCAMENTO_COLETA',
  'NO_LOCAL_COLETA',
  'AGUARDANDO_EMISSAO',
  'CARREGADO_EM_TRANSPORTE',
  'NO_LOCAL_ENTREGA',
  'ENTREGUE',
  'FINALIZADO',
] as const;

export const stageIndex = (s?: string) => Math.max(0, TRIP_STAGE_ORDER.indexOf((s || 'NAO_LIBERADO') as any));

export type TripStatus = 'MONTAGEM' | 'COLETA' | 'EM_VIAGEM' | 'CONCLUIDA' | 'CANCELADA';

export const TRIP_STATUS_LABEL: Record<TripStatus, string> = {
  MONTAGEM: 'Em montagem (Expedição)',
  COLETA: 'Coletas em andamento',
  EM_VIAGEM: 'Em viagem',
  CONCLUIDA: 'Concluída',
  CANCELADA: 'Cancelada',
};

/** Situação da viagem a partir dos fretes que ela leva. */
export function tripStatus(freights: { situacaoMonitoramento?: string; situacaoOperacional?: string }[], cancelled = false): TripStatus {
  if (cancelled) return 'CANCELADA';
  const live = freights.filter((f) => f.situacaoOperacional !== 'CANCELADO');
  if (!live.length) return 'CANCELADA';
  if (live.every((f) => f.situacaoMonitoramento === 'FINALIZADO')) return 'CONCLUIDA';
  if (live.some((f) => stageIndex(f.situacaoMonitoramento) >= stageIndex('CARREGADO_EM_TRANSPORTE'))) return 'EM_VIAGEM';
  if (live.some((f) => stageIndex(f.situacaoMonitoramento) >= stageIndex('NOVO_PARA_CARREGAR'))) return 'COLETA';
  return 'MONTAGEM';
}

/** Entregas concluídas / total (entregue ou finalizado conta como entregue). */
export function tripDeliveryProgress(freights: { situacaoMonitoramento?: string; situacaoOperacional?: string }[]) {
  const live = freights.filter((f) => f.situacaoOperacional !== 'CANCELADO');
  const done = live.filter((f) => stageIndex(f.situacaoMonitoramento) >= stageIndex('ENTREGUE')).length;
  return { done, total: live.length };
}

/** Situações em que o frete ainda está com a Expedição (pode entrar ou sair de uma viagem). */
export const EXPEDITION_EDITABLE = ['DISPONIVEL_FILA', 'RECEBIDO', 'EM_PREPARACAO', 'AGUARDANDO_FECHAMENTO', 'DEVOLVIDO_CORRECAO', 'FECHADO'];
