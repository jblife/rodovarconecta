import type {
  CollectionAuthorizationStatus,
  FleetVehicleStatus,
  FreightCommercialOrigin,
  FreightCteFiscalStatus,
  FreightExecutionModality,
  RouteStatus,
} from '../types';

export const COMMERCIAL_ORIGIN_LABELS: Record<
  FreightCommercialOrigin,
  { label: string; short: string; badgeClass: string }
> = {
  FRETEBRAS: {
    label: 'FreteBras',
    short: 'FreteBras',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  CLIENTE_DIRETO: {
    label: 'Cliente Direto',
    short: 'Cliente Direto',
    badgeClass: 'bg-zinc-100 text-zinc-800 border-zinc-200',
  },
  CONTRATO: {
    label: 'Contrato',
    short: 'Contrato',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  OUTRAS_ORIGENS: {
    label: 'Outras Origens',
    short: 'Outras',
    badgeClass: 'bg-stone-100 text-stone-700 border-stone-200',
  },
};

export const EXECUTION_MODALITY_LABELS: Record<
  FreightExecutionModality,
  { label: string; short: string; badgeClass: string }
> = {
  FROTA_PROPRIA: {
    label: 'Frota Própria Rodovar',
    short: 'Frota Própria',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-300',
  },
  TRANSPORTADOR_TERCEIRIZADO: {
    label: 'Transportador Terceirizado',
    short: 'Terceirizado',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-200',
  },
  MOTORISTA_AUTONOMO: {
    label: 'Motorista Autônomo',
    short: 'Autônomo',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  VEICULO_CONTRATADO: {
    label: 'Veículo Contratado',
    short: 'Contratado',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
  },
};

export const CTE_FISCAL_STATUS_LABELS: Record<
  FreightCteFiscalStatus,
  { label: string; badgeClass: string }
> = {
  PENDENTE: {
    label: 'CT-e Pendente',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  VINCULADO: {
    label: 'CT-e Vinculado',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  XML_IMPORTADO: {
    label: 'XML Importado',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  VALIDADO_INTERNAMENTE: {
    label: 'Validado Internamente',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  },
};

export const FLEET_STATUS_META: Record<
  FleetVehicleStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  DISPONIVEL: {
    label: 'Disponível',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  RESERVADO: {
    label: 'Reservado',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-300',
    dotClass: 'bg-amber-500',
  },
  EM_COLETA: {
    label: 'Em Coleta',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    dotClass: 'bg-sky-500',
  },
  EM_TRANSITO: {
    label: 'Em Trânsito',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    dotClass: 'bg-indigo-600',
  },
  MANUTENCAO: {
    label: 'Manutenção',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-500',
  },
  QUEBRADO: {
    label: 'Veículo quebrado',
    badgeClass: 'bg-red-50 text-red-800 border-red-200',
    dotClass: 'bg-red-600',
  },
  INDISPONIVEL: {
    label: 'Indisponível',
    badgeClass: 'bg-zinc-200 text-zinc-700 border-zinc-300',
    dotClass: 'bg-zinc-500',
  },
};

export const COLLECTION_AUTH_STATUS_META: Record<
  CollectionAuthorizationStatus,
  { label: string; badgeClass: string }
> = {
  SOLICITADA: {
    label: 'Solicitada',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  EM_ANALISE: {
    label: 'Em Análise',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  AUTORIZADA: {
    label: 'Autorizada',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  },
  EM_COLETA: {
    label: 'Em Coleta',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  CONCLUIDA: {
    label: 'Concluída',
    badgeClass: 'bg-zinc-100 text-zinc-800 border-zinc-300',
  },
  REJEITADA: {
    label: 'Rejeitada',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  CANCELADA: {
    label: 'Cancelada',
    badgeClass: 'bg-stone-100 text-stone-600 border-stone-300',
  },
};

export const ROUTE_STATUS_META: Record<RouteStatus, { label: string; badgeClass: string }> = {
  RASCUNHO: {
    label: 'Rascunho',
    badgeClass: 'bg-zinc-100 text-zinc-700 border-zinc-300',
  },
  OTIMIZADA: {
    label: 'Otimizada',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  PUBLICADA: {
    label: 'Publicada',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-300',
  },
  EM_EXECUCAO: {
    label: 'Em Execução',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  CONCLUIDA: {
    label: 'Concluída',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  CANCELADA: {
    label: 'Cancelada',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
};

export function formatIsoDateBr(iso?: string): string {
  if (!iso) return 'Sem registro';
  const str = String(iso).trim();
  if (!str) return 'Sem registro';
  const brFull = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brFull) return `${brFull[1]}/${brFull[2]}/${brFull[3]}`;
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return str;
}

export function formatTextEmbeddedIsoDatesBr(text?: string): string {
  if (!text) return '';
  return String(text).replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3/$2/$1');
}

/** Data de hoje (AAAA-MM-DD) no fuso da operação (Bahia/São Paulo, UTC-3). */
export function todayIsoOperacao(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/**
 * Rota em atraso: passou do dia agendado e ainda não foi concluída nem cancelada.
 * Devolve quantos dias de atraso (0 = em dia).
 */
export function routeDaysLate(r: { status?: string; dataOperacaoIso?: string }, now: Date = new Date()): number {
  if (!r?.dataOperacaoIso || r.status === 'CONCLUIDA' || r.status === 'CANCELADA') return 0;
  const dia = String(r.dataOperacaoIso).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return 0;
  const hoje = todayIsoOperacao(now);
  if (dia >= hoje) return 0;
  const ms = Date.parse(`${hoje}T00:00:00Z`) - Date.parse(`${dia}T00:00:00Z`);
  return Math.max(1, Math.round(ms / 86400000));
}
