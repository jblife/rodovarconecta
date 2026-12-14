// Emissão de Documentos: depois que o caminhão carrega, o setor Emissão emite CT-e, MDF-e e CIOT.
// O Monitoramento só libera a viagem ("Em transporte") quando todos estão emitidos ou dispensados.
import type { EmissionDocRecord, EmissionDocType, FreightDocumentEmission, FreightExecutionModality } from '../types/index.ts';

export const EMISSION_DOC_TYPES: readonly EmissionDocType[] = ['CTE', 'MDFE', 'CIOT', 'RPA'];

export const EMISSION_DOC_LABEL: Record<EmissionDocType, string> = {
  CTE: 'CT-e',
  MDFE: 'MDF-e (Manifesto)',
  CIOT: 'CIOT',
  RPA: 'RPA (recibo do motorista)',
};

/** Registro de um documento. Emissões concluídas antes do RPA entrar na Emissão não pedem RPA. */
export function emissionDoc(e: FreightDocumentEmission, d: EmissionDocType): EmissionDocRecord {
  const r = e.docs?.[d];
  if (r) return r;
  if (d === 'RPA' && e.concluidaEmIso) return { status: 'DISPENSADO', motivo: 'Emissão concluída antes do RPA entrar na Emissão' };
  return { status: 'PENDENTE' };
}

/** CIOT só é exigido de terceiro, autônomo ou veículo contratado; frota própria é dispensada. */
export const ciotRequired = (modalidade?: FreightExecutionModality | string) => modalidade !== 'FROTA_PROPRIA';

/** Documentos que ainda faltam emitir. */
export function emissionPendingDocs(e?: FreightDocumentEmission | null): EmissionDocType[] {
  if (!e) return [...EMISSION_DOC_TYPES];
  return EMISSION_DOC_TYPES.filter((d) => emissionDoc(e, d).status === 'PENDENTE');
}

export const isEmissionComplete = (e?: FreightDocumentEmission | null) => !!e && emissionPendingDocs(e).length === 0;

/** Registro inicial quando o Monitoramento marca "Carregado — aguardando emissão". */
export function newEmissionRecord(params: {
  iso: string;
  formatted: string;
  byId: string;
  byName: string;
  modalidade?: FreightExecutionModality | string;
  notasFiscais?: string;
}): FreightDocumentEmission {
  const pending = (): EmissionDocRecord => ({ status: 'PENDENTE' });
  return {
    solicitadaEmIso: params.iso,
    solicitadaEmFormatado: params.formatted,
    solicitadaPorId: params.byId,
    solicitadaPorNome: params.byName,
    notasFiscais: params.notasFiscais || undefined,
    docs: {
      CTE: pending(),
      MDFE: pending(),
      CIOT: ciotRequired(params.modalidade)
        ? pending()
        : { status: 'DISPENSADO', motivo: 'Frota própria — CIOT não exigido', emitidoEmIso: params.iso, emitidoEmFormatado: params.formatted, emitidoPorNome: 'Sistema' },
      // Frota própria: motorista é funcionário, não tem RPA
      RPA: ciotRequired(params.modalidade)
        ? pending()
        : { status: 'DISPENSADO', motivo: 'Frota própria — RPA não exigido', emitidoEmIso: params.iso, emitidoEmFormatado: params.formatted, emitidoPorNome: 'Sistema' },
    },
  };
}

/** Valida os dados de um documento emitido. Retorna a mensagem de erro ou null. */
export function validateEmissionInput(doc: EmissionDocType, input: { numero?: string; serie?: string; chave?: string }): string | null {
  const numero = String(input.numero || '').trim();
  const chave = String(input.chave || '').replace(/\D/g, '');
  if (doc === 'CIOT') {
    if (!/^[0-9A-Za-z/.-]{6,30}$/.test(numero)) return 'Informe o código do CIOT (6 a 30 caracteres).';
    return null;
  }
  if (doc === 'RPA') {
    if (!/^[0-9A-Za-z/.-]{1,30}$/.test(numero)) return 'Informe o número do contrato / RPA.';
    return null;
  }
  if (!/^\d{1,9}$/.test(numero)) return `Informe o número do ${EMISSION_DOC_LABEL[doc]} (somente números, até 9 dígitos).`;
  if (input.serie && !/^\d{1,3}$/.test(String(input.serie).trim())) return 'Série inválida (até 3 dígitos).';
  if (chave && chave.length !== 44) return 'A chave de acesso deve ter 44 dígitos.';
  return null;
}

/** Minutos desde que o frete entrou na fila da Emissão (até concluir). */
export function emissionWaitMinutes(e: FreightDocumentEmission, nowMs = Date.now()): number {
  const start = Date.parse(e.solicitadaEmIso);
  const end = e.concluidaEmIso ? Date.parse(e.concluidaEmIso) : nowMs;
  return Number.isFinite(start) ? Math.max(0, Math.round((end - start) / 60_000)) : 0;
}

export function formatWait(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h < 24 ? `${h}h${m ? String(m).padStart(2, '0') : ''}` : `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** Etapas do Monitoramento em que a carga já foi entregue e a baixa pode ser feita. */
export const BAIXA_STAGES: readonly string[] = ['ENTREGUE', 'FINALIZADO'];

/**
 * Baixa pendente: carga entregue, documentos completos e CT-e ou MDF-e realmente emitido
 * (se os dois foram dispensados não há o que encerrar). Quem dá a baixa é a Emissão.
 */
export function needsBaixa(e: FreightDocumentEmission | null | undefined, situacaoMonitoramento?: string): boolean {
  if (!e || e.baixa || !isEmissionComplete(e)) return false;
  if (!BAIXA_STAGES.includes(String(situacaoMonitoramento || ''))) return false;
  return e.docs.CTE?.status === 'EMITIDO' || e.docs.MDFE?.status === 'EMITIDO';
}
