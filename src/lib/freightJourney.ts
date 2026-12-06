// Jornada do frete em linguagem simples: em que etapa está, o que significa,
// quem cuida agora e qual é o próximo passo. Usado em todas as telas para os
// nomes das etapas ficarem iguais e fáceis de entender.

import { emissionPendingDocs } from './documentEmission.ts';
import type { FreightDocumentEmission } from '../types/index.ts';

export interface StageInfo {
  /** Nome da etapa (curto e claro). */
  label: string;
  /** Versão bem curta para cartões e quadros. */
  curto: string;
  /** O que está acontecendo, em uma frase. */
  explica: string;
  /** O que precisa acontecer para avançar. */
  proximo: string;
}

/** Etapas do Monitoramento (situacaoMonitoramento) em linguagem simples. */
export const MON_STAGE_INFO: Record<string, StageInfo> = {
  NAO_LIBERADO: {
    label: 'Ainda na Expedição',
    curto: 'Na Expedição',
    explica: 'A Expedição está preparando motorista, veículo e documentos.',
    proximo: 'A Expedição libera o frete para o Monitoramento.',
  },
  NOVO_PARA_CARREGAR: {
    label: 'Aguardando ida à coleta',
    curto: 'Aguard. coleta',
    explica: 'O frete foi liberado pela Expedição. O motorista ainda não saiu para buscar a carga.',
    proximo: 'O Monitoramento confirma com o motorista e marca "Indo para a coleta".',
  },
  EM_DESLOCAMENTO_COLETA: {
    label: 'Indo para a coleta',
    curto: 'Indo p/ coleta',
    explica: 'O motorista está a caminho do local de coleta.',
    proximo: 'Quando ele chegar, o Monitoramento marca "Chegou na coleta".',
  },
  NO_LOCAL_COLETA: {
    label: 'Na coleta (carregando)',
    curto: 'Carregando',
    explica: 'O motorista está no local de coleta e o caminhão está sendo carregado.',
    proximo: 'Ao terminar, o Monitoramento marca "Carregado" e informa as NF-e.',
  },
  AGUARDANDO_EMISSAO: {
    label: 'Carregado, aguardando documentos',
    curto: 'Aguard. documentos',
    explica: 'O caminhão está carregado e espera o CT-e, o MDF-e e o CIOT.',
    proximo: 'A Emissão de Documentos emite os 3 documentos; aí o Monitoramento libera a viagem.',
  },
  CARREGADO_EM_TRANSPORTE: {
    label: 'Em viagem',
    curto: 'Em viagem',
    explica: 'Documentos prontos: o caminhão está na estrada a caminho da entrega.',
    proximo: 'Quando chegar, o Monitoramento marca "Chegou na entrega".',
  },
  NO_LOCAL_ENTREGA: {
    label: 'Na entrega (descarregando)',
    curto: 'Descarregando',
    explica: 'O caminhão chegou ao destino e está descarregando.',
    proximo: 'Ao terminar, o Monitoramento marca "Entregue".',
  },
  ENTREGUE: {
    label: 'Entregue, falta o canhoto',
    curto: 'Entregue',
    explica: 'A carga foi entregue. Falta anexar e conferir o comprovante de entrega (canhoto).',
    proximo: 'O Monitoramento confere o canhoto e finaliza o frete.',
  },
  FINALIZADO: {
    label: 'Finalizado',
    curto: 'Finalizado',
    explica: 'Entrega comprovada. O Financeiro conclui os pagamentos do motorista.',
    proximo: 'Nada a fazer na operação.',
  },
  DEVOLVIDO_EXPEDICAO: {
    label: 'Devolvido à Expedição',
    curto: 'Devolvido',
    explica: 'O Monitoramento devolveu o frete para a Expedição corrigir algo.',
    proximo: 'A Expedição corrige e libera de novo.',
  },
  CANCELADO: {
    label: 'Cancelado',
    curto: 'Cancelado',
    explica: 'Este frete foi cancelado.',
    proximo: 'Nada a fazer.',
  },
};

export const monStageLabel = (s?: string) => MON_STAGE_INFO[s || '']?.label || s || '—';
export const monStageShort = (s?: string) => MON_STAGE_INFO[s || '']?.curto || s || '—';

export type JourneyState = 'feito' | 'agora' | 'pendente' | 'cancelado';

export interface JourneyStep {
  key: 'comercial' | 'expedicao' | 'coleta' | 'documentos' | 'viagem' | 'financeiro';
  titulo: string;
  setor: string;
  estado: JourneyState;
  detalhe: string;
}

export interface FreightJourneyInput {
  situacaoComercial?: string;
  situacaoOperacional?: string;
  situacaoMonitoramento?: string;
  situacaoFinanceira?: string;
  comercialResponsavelNome?: string;
  expedicaoResponsavelNome?: string;
  monitoramentoResponsavelNome?: string;
  emissaoDocumentos?: (Partial<FreightDocumentEmission> & { responsavelNome?: string }) | null;
}

const COLETA = ['NOVO_PARA_CARREGAR', 'EM_DESLOCAMENTO_COLETA', 'NO_LOCAL_COLETA'];
const VIAGEM = ['CARREGADO_EM_TRANSPORTE', 'NO_LOCAL_ENTREGA', 'ENTREGUE'];

const FIN_LABEL: Record<string, string> = {
  NAO_INICIADO: 'Pagamento do motorista ainda não começou',
  PENDENTE: 'Adiantamento do motorista a pagar',
  PENDENTE_ADIANTAMENTO: 'Adiantamento do motorista a pagar',
  ADIANTAMENTO_PREPARADO: 'Adiantamento preparado para pagar',
  ADIANTAMENTO_PAGO: 'Adiantamento pago · saldo depois da entrega',
  PENDENTE_SALDO: 'Saldo do motorista a pagar',
  SALDO_PREPARADO: 'Saldo preparado para pagar',
  PAGO: 'Motorista pago',
  QUITADO: 'Motorista pago',
  CANCELADO: 'Cancelado',
};
export const financeLabel = (s?: string) => FIN_LABEL[s || ''] || s || '—';

/**
 * Linha do tempo do frete: Comercial → Expedição → Coleta → Documentos → Viagem e entrega → Financeiro.
 * Devolve cada passo (feito / agora / pendente), o resumo "agora", o próximo passo e quem cuida.
 */
export function freightJourney(f: FreightJourneyInput) {
  const com = f.situacaoComercial || '';
  const op = f.situacaoOperacional || '';
  const mon = f.situacaoMonitoramento || 'NAO_LIBERADO';
  const fin = f.situacaoFinanceira || '';
  const cancelado = com === 'CANCELADO' || op === 'CANCELADO' || mon === 'CANCELADO';

  // Em que passo da jornada o frete está agora (0..5; 6 = tudo concluído)
  let atual = 0;
  if (com === 'EM_NEGOCIACAO' || op === 'NAO_ENVIADO') atual = 0;
  else if (mon === 'NAO_LIBERADO' || mon === 'DEVOLVIDO_EXPEDICAO' || !mon) atual = 1;
  else if (COLETA.includes(mon)) atual = 2;
  else if (mon === 'AGUARDANDO_EMISSAO') atual = 3;
  else if (VIAGEM.includes(mon)) atual = 4;
  else if (mon === 'FINALIZADO') atual = fin === 'PAGO' || fin === 'QUITADO' ? 6 : 5;

  // Carregado com os 3 documentos já prontos: falta só o Monitoramento liberar a viagem
  const docsProntos = mon === 'AGUARDANDO_EMISSAO' && Boolean(f.emissaoDocumentos?.docs) && emissionPendingDocs(f.emissaoDocumentos as FreightDocumentEmission).length === 0;
  const base: Omit<JourneyStep, 'estado'>[] = [
    { key: 'comercial', titulo: 'Comercial', setor: f.comercialResponsavelNome || 'Comercial', detalhe: com === 'EM_NEGOCIACAO' ? 'Em negociação com o cliente' : 'Contratação confirmada' },
    { key: 'expedicao', titulo: 'Expedição', setor: f.expedicaoResponsavelNome || 'Fila da Expedição', detalhe: atual > 1 ? 'Motorista e veículo prontos' : mon === 'DEVOLVIDO_EXPEDICAO' ? 'Devolvido para correção' : 'Preparando motorista e veículo' },
    { key: 'coleta', titulo: 'Coleta', setor: f.monitoramentoResponsavelNome || 'Monitoramento', detalhe: atual > 2 ? 'Carga coletada' : atual === 2 ? monStageLabel(mon) : 'Buscar a carga no cliente' },
    { key: 'documentos', titulo: 'Documentos', setor: f.emissaoDocumentos?.responsavelNome || 'Emissão de Documentos', detalhe: atual > 3 || docsProntos ? 'CT-e, MDF-e e CIOT prontos' : atual === 3 ? 'Emitindo CT-e, MDF-e e CIOT' : 'CT-e, MDF-e e CIOT' },
    { key: 'viagem', titulo: 'Viagem e entrega', setor: f.monitoramentoResponsavelNome || 'Monitoramento', detalhe: atual > 4 ? 'Entrega comprovada' : atual === 4 ? monStageLabel(mon) : 'Levar e entregar a carga' },
    { key: 'financeiro', titulo: 'Financeiro', setor: 'Financeiro', detalhe: financeLabel(fin) },
  ];
  const passos: JourneyStep[] = base.map((p, i) => ({
    ...p,
    estado: cancelado ? (i < atual ? 'feito' : 'cancelado') : i < atual ? 'feito' : i === atual ? 'agora' : 'pendente',
  }));

  const info = MON_STAGE_INFO[mon];
  let agora: string;
  let proximo: string;
  let quem: string;
  if (cancelado) {
    agora = 'Este frete foi cancelado.';
    proximo = 'Nada a fazer.';
    quem = '—';
  } else if (atual === 0) {
    agora = 'O Comercial está negociando com o cliente.';
    proximo = 'O Comercial confirma a contratação e envia à Expedição.';
    quem = f.comercialResponsavelNome || 'Comercial';
  } else if (atual === 1) {
    agora = mon === 'DEVOLVIDO_EXPEDICAO' ? MON_STAGE_INFO.DEVOLVIDO_EXPEDICAO.explica : 'A Expedição está preparando motorista, veículo, pagamento e documentos.';
    proximo = mon === 'DEVOLVIDO_EXPEDICAO' ? MON_STAGE_INFO.DEVOLVIDO_EXPEDICAO.proximo : f.expedicaoResponsavelNome ? 'A Expedição libera o frete para o Monitoramento.' : 'Alguém da Expedição precisa assumir o frete.';
    quem = f.expedicaoResponsavelNome || 'Fila da Expedição';
  } else if (atual === 5) {
    agora = 'Entrega comprovada. Falta o Financeiro concluir os pagamentos do motorista.';
    proximo = 'O Financeiro paga o que falta (adiantamento e/ou saldo).';
    quem = 'Financeiro';
  } else if (atual === 6) {
    agora = 'Frete concluído: entregue e motorista pago.';
    proximo = 'Nada a fazer.';
    quem = '—';
  } else if (docsProntos) {
    agora = 'Carregado e com CT-e, MDF-e e CIOT prontos. Falta liberar a viagem.';
    proximo = 'O Monitoramento marca "Em viagem" (libera a saída do caminhão).';
    quem = f.monitoramentoResponsavelNome || 'Monitoramento';
  } else {
    agora = info?.explica || monStageLabel(mon);
    proximo = info?.proximo || '';
    quem = atual === 3 ? f.emissaoDocumentos?.responsavelNome || 'Emissão de Documentos' : f.monitoramentoResponsavelNome || 'Monitoramento';
  }
  return { passos, atual, agora, proximo, quem, etapa: docsProntos ? 'Documentos prontos, liberar viagem' : atual >= 2 && atual <= 4 ? monStageLabel(mon) : passos[Math.min(atual, 5)].titulo };
}
