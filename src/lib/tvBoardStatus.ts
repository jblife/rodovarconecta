import { WORKSHOP_LABEL, type WorkshopStatus } from './tvWorkshop';

export interface BoardStatusInput {
  situacao: string;
  monitoramento: string;
  ocorrenciasAbertas: number;
  /** Veículo do frete está na oficina (quebrado, em manutenção ou parado). */
  veiculoStatus?: WorkshopStatus | '' | null;
}

// Status do Painel TV de fretes (cor, texto e progresso da viagem).
export type Tone = 'route' | 'pickup' | 'prep' | 'done' | 'alert' | 'deal';
const STEP_ORDER = ['NOVO_PARA_CARREGAR', 'EM_DESLOCAMENTO_COLETA', 'NO_LOCAL_COLETA', 'AGUARDANDO_EMISSAO', 'CARREGADO_EM_TRANSPORTE', 'NO_LOCAL_ENTREGA', 'ENTREGUE'];
const PREP = new Set(['DISPONIVEL_FILA', 'RECEBIDO', 'EM_PREPARACAO', 'AGUARDANDO_FECHAMENTO', 'DEVOLVIDO_CORRECAO', 'FECHADO']);

export function boardStatus(r: BoardStatusInput): { tone: Tone; label: string; progress: number } {
  if (r.situacao === 'CONCLUIDO' || r.monitoramento === 'FINALIZADO' || r.monitoramento === 'ENTREGUE') return { tone: 'done', label: 'Entregue', progress: 100 };
  const step = STEP_ORDER.indexOf(r.monitoramento);
  const progress = step < 0 ? 4 : Math.round(((step + 1) / STEP_ORDER.length) * 100);
  if (r.veiculoStatus && !PREP.has(r.situacao) && r.situacao !== 'NAO_ENVIADO') return { tone: 'alert', label: WORKSHOP_LABEL[r.veiculoStatus], progress };
  if (r.ocorrenciasAbertas > 0 && !PREP.has(r.situacao) && r.situacao !== 'NAO_ENVIADO') return { tone: 'alert', label: 'Ocorrência', progress };
  if (r.situacao === 'NAO_ENVIADO') return { tone: 'deal', label: 'Em negociação', progress: 0 };
  if (PREP.has(r.situacao)) return { tone: 'prep', label: r.situacao === 'DEVOLVIDO_CORRECAO' ? 'Em correção' : 'Em preparação', progress: 0 };
  if (r.monitoramento === 'CARREGADO_EM_TRANSPORTE' || r.situacao === 'EM_TRANSPORTE') return { tone: 'route', label: 'Em viagem', progress: Math.max(progress, 55) };
  if (r.monitoramento === 'NO_LOCAL_ENTREGA') return { tone: 'route', label: 'No destino', progress };
  if (r.monitoramento === 'AGUARDANDO_EMISSAO') return { tone: 'pickup', label: 'Aguardando documentos', progress };
  if (r.monitoramento === 'NO_LOCAL_COLETA') return { tone: 'pickup', label: 'Na coleta', progress };
  if (r.monitoramento === 'EM_DESLOCAMENTO_COLETA') return { tone: 'pickup', label: 'Indo coletar', progress };
  return { tone: 'pickup', label: 'Aguardando coleta', progress: Math.max(progress, 8) };
}

