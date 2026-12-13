// Onde o veículo de cada frete aparece na cena do Painel TV. Muda sozinho quando o Monitoramento muda o status.
//
//  Monitoramento                         → Cena
//  ────────────────────────────────────────────────────────────────────────────
//  preparação / aguardando / indo coletar → estrada, faixa do fundo (indo)
//  NO_LOCAL_COLETA                       → PONTO DE COLETA: parado, equipe carregando caixas
//  AGUARDANDO_EMISSAO                    → PONTO DE COLETA: carregado, esperando o CT-e
//  CARREGADO_EM_TRANSPORTE / no destino  → sai da coleta e roda na faixa da frente
//  ENTREGUE / FINALIZADO / CONCLUÍDO     → para na estrada ("Entregue") e some
//  veículo quebrado / manutenção / parado → oficina
//  cancelado / excluído / em negociação  → não aparece
import type { BoardStatusInput, Tone } from './tvBoardStatus';

export type VehicleStage = 'oculto' | 'indo' | 'coletando' | 'carregado' | 'viagem' | 'entregue' | 'oficina';

export function vehicleStage(r: BoardStatusInput, tone: Tone): VehicleStage {
  if (tone === 'done') return 'entregue';
  if (r.situacao === 'CANCELADO' || tone === 'deal') return 'oculto';
  if (r.veiculoStatus) return 'oficina';
  if (r.monitoramento === 'NO_LOCAL_COLETA') return 'coletando';
  if (r.monitoramento === 'AGUARDANDO_EMISSAO') return 'carregado';
  // Só vai para a pista principal depois da coleta (ocorrência não muda a etapa do veículo)
  if (r.monitoramento === 'CARREGADO_EM_TRANSPORTE' || r.monitoramento === 'NO_LOCAL_ENTREGA' || r.situacao === 'EM_TRANSPORTE') return 'viagem';
  return 'indo';
}

export const DOCK_STAGES: VehicleStage[] = ['coletando', 'carregado'];
/** Quanto dura a saída do ponto de coleta e a chegada final (ms). */
export const DOCK_LEAVE_MS = 5200;
export const ARRIVAL_MS = 9500;

/**
 * Compara a fotografia anterior com a atual e diz quem acabou de sair da coleta
 * e quem acabou de ser entregue (para tocar as animações de saída e chegada).
 */
export function stageTransitions(prev: Map<string, VehicleStage>, next: Map<string, VehicleStage>): { leftDock: string[]; arrived: string[] } {
  const leftDock: string[] = [];
  const arrived: string[] = [];
  if (!prev.size) return { leftDock, arrived };
  for (const [id, now] of next) {
    const before = prev.get(id);
    if (!before || before === now) continue;
    if (DOCK_STAGES.includes(before) && !DOCK_STAGES.includes(now) && now !== 'oculto' && now !== 'oficina') leftDock.push(id);
    if (now === 'entregue' && before !== 'oculto') arrived.push(id);
  }
  return { leftDock, arrived };
}
