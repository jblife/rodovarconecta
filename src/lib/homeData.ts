import { Announcement, Employee, MenuSection } from '../types';
import {
  canViewFreightTeam,
  canViewPendingPaymentsCount,
  hasPagePermission,
} from './permissions';

export type WorkspacePeriodKey = 'today' | '7d' | '30d' | 'all';

export type WorkspaceActionCategory =
  | 'FECHAMENTO_LIBERACAO'
  | 'COLETAS_PENDENTES'
  | 'DOC_CTE_PENDENTES'
  | 'OCORRENCIAS'
  | 'ATUALIZACAO_MONITORAMENTO'
  | 'PAGAMENTOS'
  | 'AUTORIZACOES_COLETA'
  | 'SOLICITACOES'
  | 'CONCLUSAO_HOJE';

export type WorkspaceActionSeverity = 'urgente' | 'pendente' | 'normal' | 'concluido';

export interface WorkspaceIndicatorCard {
  id: string;
  label: string;
  value: number;
  sublabel: string;
  tone: 'yellow' | 'blue' | 'green' | 'red' | 'neutral';
  targetSection: MenuSection;
  filterHint?: string;
}

export interface WorkspaceActionItem {
  id: string;
  category: WorkspaceActionCategory;
  categoryLabel: string;
  title: string;
  subtitle: string;
  severity: WorkspaceActionSeverity;
  targetSection: MenuSection;
  targetRecordId: string;
  filterHint?: string;
  timestampIso: string;
  dateFormatted: string;
}

export interface WorkspaceQuickAction {
  id: string;
  label: string;
  description: string;
  iconKey:
    | 'new_freight'
    | 'routing'
    | 'collection_auth'
    | 'cte'
    | 'finance'
    | 'fleet'
    | 'requests'
    | 'agenda'
    | 'documents'
    | 'monitoring'
    | 'rh'
    | 'monitora'
    | 'expedition'
    | 'mural'
    | 'active'
    | 'logistics'
    | 'emission'
    | 'tv'
    | 'directory';
  targetSection: MenuSection;
  actionHint?: string;
}

export interface WorkspaceSummaryItem {
  id: string;
  label: string;
  value: string | number;
  tone: 'neutral' | 'yellow' | 'blue' | 'green' | 'red';
  targetSection?: MenuSection;
}

export interface WorkspaceHomePayload {
  ok: true;
  generatedAtIso: string;
  period: WorkspacePeriodKey;
  dataVersion: number;
  profile: {
    sectorKey: string;
    sectorLabel: string;
    canViewFinancialValues: boolean;
    canViewPendingPayments: boolean;
  };
  indicators: WorkspaceIndicatorCard[];
  actionCenter: {
    urgentCount: number;
    pendingCount: number;
    normalCount: number;
    completedTodayCount: number;
    items: WorkspaceActionItem[];
  };
  quickActions: WorkspaceQuickAction[];
  operationSummary: {
    headline: string;
    items: WorkspaceSummaryItem[];
  };
  events: Array<{
    id: string;
    title: string;
    dateIso: string;
    start?: string;
    end?: string;
    allDay?: boolean;
    department?: string;
    organizer?: string;
    category?: string;
    badgeLabel?: string;
  }>;
  announcements: Announcement[];
  /** Dados para os gráficos do painel inicial (somente registros que o usuário pode ver). */
  charts?: WorkspaceHomeCharts;
}

export interface WorkspaceChartSlice {
  key: string;
  label: string;
  value: number;
}

export interface WorkspaceHomeCharts {
  /** Fretes ativos por etapa (carteira atual, sem cancelados). */
  stages: WorkspaceChartSlice[];
  /** Últimos 14 dias: fretes criados e entregas comprovadas por dia (AAAA-MM-DD). */
  daily: Array<{ dateIso: string; created: number; delivered: number }>;
  /** Pendências abertas da central de ações por tipo. */
  actionsByType: WorkspaceChartSlice[];
  /** Pagamentos pendentes por situação (só para quem pode ver pendências financeiras). */
  payments: WorkspaceChartSlice[] | null;
  totalActiveFreights: number;
}

export const WORKSPACE_PERIOD_OPTIONS: ReadonlyArray<{
  key: WorkspacePeriodKey;
  label: string;
}> = [
  { key: 'today', label: 'Hoje' },
  { key: '7d', label: '7 dias' },
  { key: '30d', label: '30 dias' },
  { key: 'all', label: 'Todos' },
];

export function homeSources(user: Employee): [string, string][] {
  const can = (s: string) => hasPagePermission(user, s);
  const sources: [string, string][] = [];
  if (can('comunicados')) sources.push(['mural', '/api/mural']);
  if (can('agenda')) sources.push(['agenda', '/api/agenda']);
  if (can('solicitacoes')) sources.push(['requests', '/api/requests']);
  if (can('fretes_ativos'))
    sources.push([
      'freights',
      '/api/meus-fretes?area=MONITORAMENTO&scope=' +
        (canViewFreightTeam(user) ? 'EQUIPE' : 'MEUS') +
        '&viewMode=ATIVOS&page=1&limit=12&omitKanban=true',
    ]);
  if (canViewPendingPaymentsCount(user))
    sources.push(['finance', '/api/pagamentos/fretes']);
  if (can('administracao')) sources.push(['drivers', '/api/drivers']);
  return sources;
}

export const bahiaToday = (date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bahia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

export function upcomingHomeEvents(events: any[], today = bahiaToday()) {
  return events
    .filter((e) => !e.cancelled && e.dateIso >= today)
    .sort((a, b) =>
      (a.dateIso + (a.start || '')).localeCompare(b.dateIso + (b.start || ''))
    )
    .slice(0, 4);
}
