// Fonte única das colunas dos quadros da Expedição e do Comercial.
// Os cartões de números, as colunas do quadro e o servidor usam estas mesmas funções:
// um frete conta em exatamente UMA coluna, então número e quadro nunca se desencontram.
import type { UnifiedFreightRecord } from '../types/index.ts';

type StageInput = Pick<
  UnifiedFreightRecord,
  'situacaoComercial' | 'situacaoOperacional' | 'situacaoMonitoramento' | 'ocorrenciasAbertasCount' | 'devolvidoParaCorrecao' | 'requerReconfirmacaoOperacional'
>;

export function isCanceledFreight(f: Pick<StageInput, 'situacaoComercial' | 'situacaoOperacional' | 'situacaoMonitoramento'>): boolean {
  return f.situacaoComercial === 'CANCELADO' || f.situacaoOperacional === 'CANCELADO' || f.situacaoMonitoramento === 'CANCELADO';
}

// ---------------------------------------------------------------- Expedição
export type ExpedicaoColumn = 'RECEBIDO' | 'EM_PREPARACAO' | 'LIBERADO_MONITORAMENTO';
export const EXPEDICAO_COLUMNS: ExpedicaoColumn[] = ['RECEBIDO', 'EM_PREPARACAO', 'LIBERADO_MONITORAMENTO'];

const EXP_STAGE: Record<string, ExpedicaoColumn> = {
  DISPONIVEL_FILA: 'RECEBIDO',
  RECEBIDO: 'RECEBIDO',
  EM_PREPARACAO: 'EM_PREPARACAO',
  AGUARDANDO_FECHAMENTO: 'EM_PREPARACAO',
  DEVOLVIDO_CORRECAO: 'EM_PREPARACAO',
  FECHADO: 'LIBERADO_MONITORAMENTO',
  LIBERADO_MONITORAMENTO: 'LIBERADO_MONITORAMENTO',
  AGUARDANDO_COLETA: 'LIBERADO_MONITORAMENTO',
  EM_TRANSPORTE: 'LIBERADO_MONITORAMENTO',
  CONCLUIDO: 'LIBERADO_MONITORAMENTO',
};

/** Coluna do quadro da Expedição (null = não aparece: cancelado ou ainda em negociação). */
export function expedicaoColumnOf(f: StageInput): ExpedicaoColumn | null {
  if (isCanceledFreight(f)) return null;
  return EXP_STAGE[String(f.situacaoOperacional || '')] || null;
}

/** Pendência real: ocorrência aberta, devolvido para correção ou pedido de reconfirmação. */
export function hasExpedicaoPendencia(f: StageInput): boolean {
  if (isCanceledFreight(f)) return false;
  return (Number(f.ocorrenciasAbertasCount) || 0) > 0 || Boolean(f.devolvidoParaCorrecao) || f.situacaoOperacional === 'DEVOLVIDO_CORRECAO' || Boolean(f.requerReconfirmacaoOperacional);
}

export interface ExpedicaoStats {
  RECEBIDO: number;
  EM_PREPARACAO: number;
  LIBERADO_MONITORAMENTO: number;
  PENDENCIAS: number;
  CANCELADO: number;
  TOTAL: number;
}

export function computeExpedicaoStats(list: StageInput[]): ExpedicaoStats {
  const s: ExpedicaoStats = { RECEBIDO: 0, EM_PREPARACAO: 0, LIBERADO_MONITORAMENTO: 0, PENDENCIAS: 0, CANCELADO: 0, TOTAL: 0 };
  for (const f of list) {
    if (isCanceledFreight(f)) {
      s.CANCELADO++;
      continue;
    }
    const col = expedicaoColumnOf(f);
    if (!col) continue;
    s[col]++;
    s.TOTAL++;
    if (hasExpedicaoPendencia(f)) s.PENDENCIAS++;
  }
  return s;
}

// ---------------------------------------------------------------- Comercial
export type ComercialColumn = 'EM_NEGOCIACAO' | 'AGUARDANDO_EXPEDICAO' | 'EM_MONITORAMENTO' | 'CONCLUIDO';
export const COMERCIAL_COLUMNS: ComercialColumn[] = ['EM_NEGOCIACAO', 'AGUARDANDO_EXPEDICAO', 'EM_MONITORAMENTO', 'CONCLUIDO'];

const COM_STAGE: Record<string, ComercialColumn> = {
  EM_NEGOCIACAO: 'EM_NEGOCIACAO',
  CONTRATADO: 'AGUARDANDO_EXPEDICAO',
  AGUARDANDO_EXPEDICAO: 'AGUARDANDO_EXPEDICAO',
  NA_EXPEDICAO: 'AGUARDANDO_EXPEDICAO',
  EM_MONITORAMENTO: 'EM_MONITORAMENTO',
  EM_TRANSPORTE: 'EM_MONITORAMENTO',
  FINALIZADO: 'CONCLUIDO',
  CONCLUIDO: 'CONCLUIDO',
};

/** Aceita também os nomes antigos das etapas (NA_EXPEDICAO, EM_TRANSPORTE, FINALIZADO…). */
export function normalizeComercialColumn(stage: string): ComercialColumn | null {
  return COM_STAGE[String(stage || '').toUpperCase()] || null;
}

/** Coluna do quadro do Comercial (null = cancelado). */
export function comercialColumnOf(f: StageInput): ComercialColumn | null {
  if (isCanceledFreight(f)) return null;
  return COM_STAGE[String(f.situacaoComercial || '')] || null;
}

export type ComercialStats = Record<ComercialColumn, number> & { CANCELADO: number; TOTAL: number };

export function computeComercialStats(list: StageInput[]): ComercialStats {
  const s: ComercialStats = { EM_NEGOCIACAO: 0, AGUARDANDO_EXPEDICAO: 0, EM_MONITORAMENTO: 0, CONCLUIDO: 0, CANCELADO: 0, TOTAL: 0 };
  for (const f of list) {
    if (isCanceledFreight(f)) {
      s.CANCELADO++;
      continue;
    }
    const col = comercialColumnOf(f);
    if (!col) continue;
    s[col]++;
    s.TOTAL++;
  }
  return s;
}
