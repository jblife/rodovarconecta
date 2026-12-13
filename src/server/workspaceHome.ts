import type { Express, Response } from 'express';
import type {
  Announcement,
  Employee,
  FreightRecord,
  InternalRequest,
  MenuSection,
  UnifiedFreightRecord,
} from '../types/index.ts';
import {
  canAccessAutorizacoesColeta,
  canAccessComercialFreights,
  canAccessExpedicaoFreights,
  canAccessFinanceiroFreights,
  canAccessFrotaRodovar,
  canAccessMonitoramentoFreights,
  canAccessRoteirizacao,
  canApproveAutorizacaoColeta,
  canViewFinancialValuesAndStats,
  canViewFreightTeam,
  canViewPendingPaymentsCount,
  hasPagePermission,
  isLogisticsManager,
  resolveAccessProfileFromSector,
} from '../lib/permissions.ts';
import {
  evaluateFreightAdiantamentoAlert,
  evaluateFreightSaldoAlert,
  formatBRLFromCentavos,
} from '../lib/expeditionValidation.ts';
import { formatIsoDateBr } from '../lib/freightClassificationLabels.ts';
import {
  bahiaToday,
  upcomingHomeEvents,
  type WorkspaceActionCategory,
  type WorkspaceActionItem,
  type WorkspaceActionSeverity,
  type WorkspaceHomePayload,
  type WorkspaceIndicatorCard,
  type WorkspacePeriodKey,
  type WorkspaceQuickAction,
  type WorkspaceSummaryItem,
} from '../lib/homeData.ts';
import { compareInternalFirst } from '../lib/activityOrder.ts';
import {
  canUserAccessFreightRecord,
  getFreightsDataVersion,
  getUnifiedFreightsSnapshot,
} from './unifiedFreightEngine.ts';
import { getPaymentFreightsSnapshot } from './paymentReceiptsEngine.ts';
import { getRequestsSnapshot } from './requestQueue.ts';
import { getAgendaEventsSnapshot } from './agenda.ts';
import { getOrLoadLogisticsHubState } from './logisticsHubEngine.ts';

export type WorkspacePeriod = WorkspacePeriodKey;
export type {
  WorkspaceActionCategory,
  WorkspaceActionItem,
  WorkspaceActionSeverity,
  WorkspaceHomePayload,
  WorkspaceIndicatorCard,
  WorkspaceQuickAction,
  WorkspaceSummaryItem,
};

function normalizePeriod(raw: unknown): WorkspacePeriod {
  const val = String(raw || '').toLowerCase().trim();
  if (val === 'today' || val === 'hoje') return 'today';
  if (val === '7d') return '7d';
  if (val === '30d') return '30d';
  return 'all';
}

function bahiaDateFromIso(raw: string | undefined | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    return bahiaToday(new Date(parsed));
  }
  return '';
}

function isWithinPeriod(
  dates: Array<string | undefined | null>,
  period: WorkspacePeriod,
  todayIso: string
): boolean {
  if (period === 'all') return true;
  const resolvedDates = dates.map((d) => bahiaDateFromIso(d)).filter(Boolean);
  if (resolvedDates.length === 0) return true;

  if (period === 'today') {
    return resolvedDates.some((d) => d === todayIso);
  }

  const todayMs = Date.parse(`${todayIso}T12:00:00-03:00`);
  const daysBack = period === '7d' ? 7 : 30;
  const minIso = bahiaToday(new Date(todayMs - daysBack * 86400000));
  const maxIso = bahiaToday(new Date(todayMs + 2 * 86400000));
  return resolvedDates.some((d) => d >= minIso && d <= maxIso);
}

/** Atalhos fixos do Guia rápido de cada setor (mesma ordem para todos do setor). */
export const SECTOR_GUIDES: Record<string, string[]> = {
  COMERCIAL: ['novo_frete', 'propostas', 'clientes', 'ativos', 'centro', 'motoristas', 'mural', 'roteirizacao', 'frota'],
  EXPEDICAO: ['expedicao', 'ativos', 'centro', 'motoristas', 'autorizacoes', 'frota', 'mural', 'roteirizacao', 'agenda'],
  MONITORAMENTO: ['ativos', 'monitora', 'mural', 'centro', 'frota', 'roteirizacao'],
  EMISSAO: ['emissao', 'ativos', 'mural', 'centro', 'solicitacoes', 'agenda'],
  FINANCEIRO: ['financeiro', 'cte', 'ativos', 'mural', 'solicitacoes', 'agenda'],
  RH: ['rh', 'mural', 'solicitacoes', 'agenda', 'documentos', 'diretorio'],
  DIRETORIA: ['ativos', 'financeiro', 'autorizacoes', 'mural', 'painel', 'frota'],
};

function resolveSectorContext(user: Employee): { key: string; label: string } {
  if (user.accessLevel === 'ADMINISTRADOR') {
    return { key: 'ADMINISTRACAO', label: 'Administração Geral' };
  }
  if (isLogisticsManager(user)) {
    return { key: 'GESTAO_LOGISTICA', label: 'Gestão Logística' };
  }
  const prof =
    user.accessProfile ||
    resolveAccessProfileFromSector(user.department, user.accessLevel, user.accessProfile, user.roleTitle);
  switch (prof) {
    case 'DIRETORIA':
      return { key: 'DIRETORIA', label: 'Diretoria Executiva' };
    case 'FINANCEIRO':
      return { key: 'FINANCEIRO', label: 'Financeiro' };
    case 'MONITORAMENTO':
      return { key: 'MONITORAMENTO', label: 'Monitoramento Operacional' };
    case 'EXPEDICAO':
      return { key: 'EXPEDICAO', label: 'Expedição' };
    case 'COMERCIAL':
      return { key: 'COMERCIAL', label: 'Comercial' };
    case 'RH':
      return { key: 'RH', label: 'Recursos Humanos' };
    default:
      return { key: 'OPERACIONAL', label: user.department || 'Operacional' };
  }
}

function severityRank(s: WorkspaceActionSeverity): number {
  switch (s) {
    case 'urgente':
      return 0;
    case 'pendente':
      return 1;
    case 'normal':
      return 2;
    case 'concluido':
      return 3;
  }
}

function formatCentsPtBr(centavos: number): string {
  return formatBRLFromCentavos(Math.max(0, Math.round(centavos || 0)));
}

export function buildWorkspaceHomePayload(
  user: Employee,
  rawPeriod: unknown,
  db: { mural?: { announcements?: Announcement[] }; users?: Employee[] }
): WorkspaceHomePayload {
  const period = normalizePeriod(rawPeriod);
  const now = new Date();
  const nowMs = now.getTime();
  const todayIso = bahiaToday(now);
  const sector = resolveSectorContext(user);

  const canComercial = canAccessComercialFreights(user);
  const canExpedicao = canAccessExpedicaoFreights(user);
  const canMonitoramento = canAccessMonitoramentoFreights(user);
  const canFinanceiro = canAccessFinanceiroFreights(user);
  const canPendingPayments = canViewPendingPaymentsCount(user);
  // Valores (R$) nas estatísticas: somente Financeiro e Diretoria
  const canSeeFinancialValues = canViewFinancialValuesAndStats(user) && user.accessLevel !== 'ADMINISTRADOR';
  const canRoteirizacao = canAccessRoteirizacao(user);
  const canFrota = canAccessFrotaRodovar(user);
  const canAutorizacoes = canAccessAutorizacoesColeta(user);
  const canApproveAuth = canApproveAutorizacaoColeta(user);
  const canSolicitacoes = hasPagePermission(user, 'solicitacoes');
  const canAgenda = hasPagePermission(user, 'agenda');
  const canComunicados = hasPagePermission(user, 'comunicados');
  const canDocumentos = hasPagePermission(user, 'documentos');
  const canTeamFreights = canViewFreightTeam(user);

  const hasAnyFreightModule =
    canComercial || canExpedicao || canMonitoramento || canFinanceiro;

  // --------------------------------------------------------------------------
  // 1. REAL AUTHORIZED FREIGHT RECORDS
  // --------------------------------------------------------------------------
  const allUnified = hasAnyFreightModule ? getUnifiedFreightsSnapshot() : [];
  const accessibleFreights = allUnified.filter((f) => {
    if (!canUserAccessFreightRecord(f, user)) return false;
    if (f.situacaoOperacional === 'CANCELADO' || f.situacaoMonitoramento === 'CANCELADO') {
      return false;
    }
    // Enforce individual scope when user lacks team-wide permission
    if (!canTeamFreights && user.accessLevel === 'FUNCIONARIO') {
      const ownsCom = canComercial && f.comercialResponsavelId === user.id;
      const ownsExp =
        canExpedicao &&
        (f.expedicaoResponsavelId === user.id ||
          (f.expedicaoResponsavelId === null && f.situacaoOperacional === 'DISPONIVEL_FILA'));
      const ownsMon = canMonitoramento && f.monitoramentoResponsavelId === user.id;
      const isFin = canFinanceiro && !['NAO_LIBERADO', 'DEVOLVIDO_EXPEDICAO'].includes(f.situacaoMonitoramento || 'NAO_LIBERADO');
      return ownsCom || ownsExp || ownsMon || isFin;
    }
    return true;
  });

  const periodFreights = accessibleFreights.filter((f) =>
    isWithinPeriod(
      [f.dataColetaIso, f.dataEntregaPrevistaIso, f.entregaComprovadaEm, f.updatedAtIso, f.createdAtIso],
      period,
      todayIso
    )
  );

  // Classify freight buckets
  const isCollectionFreight = (f: UnifiedFreightRecord) =>
    ['NOVO_PARA_CARREGAR', 'EM_DESLOCAMENTO_COLETA', 'NO_LOCAL_COLETA', 'AGUARDANDO_EMISSAO'].includes(
      f.situacaoMonitoramento || ''
    ) ||
    (!canMonitoramento &&
      ['RECEBIDO', 'EM_PREPARACAO', 'AGUARDANDO_FECHAMENTO', 'DISPONIVEL_FILA', 'AGUARDANDO_COLETA', 'FECHADO'].includes(
        f.situacaoOperacional || ''
      ));

  const isTransitFreight = (f: UnifiedFreightRecord) =>
    ['CARREGADO_EM_TRANSPORTE', 'NO_LOCAL_ENTREGA'].includes(f.situacaoMonitoramento || '') ||
    (!canMonitoramento &&
      (f.situacaoOperacional === 'EM_TRANSPORTE' || f.situacaoComercial === 'EM_MONITORAMENTO'));

  const isCompletedFreight = (f: UnifiedFreightRecord) =>
    ['ENTREGUE', 'FINALIZADO'].includes(f.situacaoMonitoramento || '') ||
    f.situacaoOperacional === 'CONCLUIDO' ||
    f.situacaoComercial === 'FINALIZADO';

  const isClosureOrReleaseFreight = (f: UnifiedFreightRecord) => {
    if (canExpedicao) {
      return [
        'DISPONIVEL_FILA',
        'RECEBIDO',
        'EM_PREPARACAO',
        'AGUARDANDO_FECHAMENTO',
        'DEVOLVIDO_CORRECAO',
        'FECHADO',
      ].includes(f.situacaoOperacional);
    }
    if (canComercial) {
      return ['EM_NEGOCIACAO', 'CONTRATADO'].includes(f.situacaoComercial);
    }
    if (user.accessLevel === 'DIRETORIA' || user.accessLevel === 'ADMINISTRADOR') {
      return [
        'DISPONIVEL_FILA',
        'RECEBIDO',
        'EM_PREPARACAO',
        'AGUARDANDO_FECHAMENTO',
        'DEVOLVIDO_CORRECAO',
        'FECHADO',
      ].includes(f.situacaoOperacional);
    }
    return false;
  };

  const primaryFreightSection: MenuSection = canMonitoramento
    ? 'fretes_ativos'
    : canExpedicao
    ? 'fretes_expedicao'
    : canComercial
    ? 'fretes_comercial'
    : 'financeiro';

  const emColetaCount = periodFreights.filter(isCollectionFreight).length;
  const emTransitoCount = periodFreights.filter(isTransitFreight).length;
  const entregasConcluidasCount = periodFreights.filter(isCompletedFreight).length;
  const ocorrenciasFreights = periodFreights.filter((f) => (f.ocorrenciasAbertasCount || 0) > 0);
  const ocorrenciasImpeditivasCount = ocorrenciasFreights.filter(
    (f) => (f.ocorrenciasImpeditivasCount || 0) > 0
  ).length;
  const ctePendenteCount = periodFreights.filter(
    (f) =>
      !isCompletedFreight(f) &&
      !f.cteControle?.numero &&
      f.documentosObrigatoriosStatus?.CTE !== 'VALIDADO'
  ).length;

  // --------------------------------------------------------------------------
  // 2. REAL PAYMENT RECORDS (STRICTLY ONLY IF canPendingPayments)
  // --------------------------------------------------------------------------
  const allPaymentFreights: FreightRecord[] = canPendingPayments ? getPaymentFreightsSnapshot() : [];
  const periodPaymentFreights = allPaymentFreights.filter((f) =>
    isWithinPeriod([f.dataColeta, f.dataEntrega, f.createdAtIso, f.adiantamentoPagoEm, f.saldoPagoEm], period, todayIso)
  );

  let paymentPendingCount = 0;
  let paymentCriticalCount = 0;
  let paymentPendingTotalCentavos = 0;
  const paymentActionItems: WorkspaceActionItem[] = [];
  const completedTodayItems: WorkspaceActionItem[] = [];

  if (canPendingPayments) {
    const paymentTargetSection: MenuSection = canFinanceiro ? 'financeiro' : 'fretes_ativos';

    // Map protocol -> unified freight ID when Financeiro isn't permitted directly (e.g. Monitoramento)
    const unifiedByProtocol = new Map<string, string>();
    for (const uf of accessibleFreights) {
      if (uf.protocol) unifiedByProtocol.set(uf.protocol.trim().toUpperCase(), uf.id);
    }

    for (const pf of periodPaymentFreights) {
      const targetRecordId = canFinanceiro
        ? pf.id
        : unifiedByProtocol.get(String(pf.code || '').trim().toUpperCase()) || pf.id;

      const advAlert = evaluateFreightAdiantamentoAlert(pf, nowMs);
      const saldoAlert = evaluateFreightSaldoAlert(pf, nowMs);

      if (advAlert.level === 'ADIANTAMENTO_ATRASADO_6H') {
        paymentPendingCount += 1;
        paymentCriticalCount += 1;
        paymentPendingTotalCentavos += Math.round((pf.valorAdiantamento || 0) * 100);
        const valText = canSeeFinancialValues ? `${formatCentsPtBr((pf.valorAdiantamento || 0) * 100)} · ` : '';
        paymentActionItems.push({
          id: `act-pay-adv-${pf.id}`,
          category: 'PAGAMENTOS',
          categoryLabel: 'Pagamento > 6h',
          title: `Adiantamento atrasado (> 6h) — ${pf.code}`,
          subtitle: `${valText}${pf.cliente} · ${advAlert.delayLabel || `Venc. ${advAlert.vencimentoFormatted}`}`,
          severity: 'urgente',
          targetSection: paymentTargetSection,
          targetRecordId,
          timestampIso: pf.createdAtIso || `${todayIso}T00:00:00Z`,
          dateFormatted: formatIsoDateBr(pf.dataColeta || pf.createdAtIso) || advAlert.vencimentoFormatted,
        });
      } else if (advAlert.level === 'ADIANTAMENTO_PENDENTE') {
        paymentPendingCount += 1;
        paymentPendingTotalCentavos += Math.round((pf.valorAdiantamento || 0) * 100);
        const valText = canSeeFinancialValues ? `${formatCentsPtBr((pf.valorAdiantamento || 0) * 100)} · ` : '';
        paymentActionItems.push({
          id: `act-pay-adv-${pf.id}`,
          category: 'PAGAMENTOS',
          categoryLabel: 'Adiantamento',
          title: `Adiantamento pendente — ${pf.code}`,
          subtitle: `${valText}${pf.cliente} · Venc. ${advAlert.vencimentoFormatted}`,
          severity: 'pendente',
          targetSection: paymentTargetSection,
          targetRecordId,
          timestampIso: pf.createdAtIso || `${todayIso}T00:00:00Z`,
          dateFormatted: formatIsoDateBr(pf.dataColeta || pf.createdAtIso) || advAlert.vencimentoFormatted,
        });
      }

      if (saldoAlert.level === 'SALDO_ATRASADO_24H') {
        paymentPendingCount += 1;
        paymentCriticalCount += 1;
        paymentPendingTotalCentavos += Math.round((pf.valorSaldo || 0) * 100);
        const valText = canSeeFinancialValues ? `${formatCentsPtBr((pf.valorSaldo || 0) * 100)} · ` : '';
        paymentActionItems.push({
          id: `act-pay-sal-${pf.id}`,
          category: 'PAGAMENTOS',
          categoryLabel: 'Saldo > 48h',
          title: `Saldo atrasado (> 24h) — ${pf.code}`,
          subtitle: `${valText}${pf.cliente} · ${saldoAlert.delayLabel || `Venc. ${saldoAlert.vencimentoFormatted}`}`,
          severity: 'urgente',
          targetSection: paymentTargetSection,
          targetRecordId,
          timestampIso: pf.entregaConfirmadaEm || pf.createdAtIso || `${todayIso}T00:00:00Z`,
          dateFormatted: formatIsoDateBr(pf.dataEntrega || pf.createdAtIso) || saldoAlert.vencimentoFormatted,
        });
      } else if (saldoAlert.level === 'PENDENTE_SALDO') {
        paymentPendingCount += 1;
        paymentPendingTotalCentavos += Math.round((pf.valorSaldo || 0) * 100);
        const valText = canSeeFinancialValues ? `${formatCentsPtBr((pf.valorSaldo || 0) * 100)} · ` : '';
        paymentActionItems.push({
          id: `act-pay-sal-${pf.id}`,
          category: 'PAGAMENTOS',
          categoryLabel: 'Pendência de Saldo',
          title: `Saldo pendente — ${pf.code}`,
          subtitle: `${valText}${pf.cliente} · Venc. ${saldoAlert.vencimentoFormatted}`,
          severity: 'pendente',
          targetSection: paymentTargetSection,
          targetRecordId,
          timestampIso: pf.entregaConfirmadaEm || pf.createdAtIso || `${todayIso}T00:00:00Z`,
          dateFormatted: formatIsoDateBr(pf.dataEntrega || pf.createdAtIso) || saldoAlert.vencimentoFormatted,
        });
      }
    }

    // Completed payments today across all payment records
    for (const pf of allPaymentFreights) {
      const targetRecordId = canFinanceiro
        ? pf.id
        : unifiedByProtocol.get(String(pf.code || '').trim().toUpperCase()) || pf.id;
      const paidTodayAdv = bahiaDateFromIso(pf.adiantamentoPagoEm) === todayIso;
      const paidTodaySaldo = bahiaDateFromIso(pf.saldoPagoEm) === todayIso;
      if (paidTodayAdv || paidTodaySaldo) {
        completedTodayItems.push({
          id: `act-done-pay-${pf.id}`,
          category: 'CONCLUSAO_HOJE',
          categoryLabel: 'Pagamento liquidado',
          title: `${paidTodaySaldo ? 'Saldo quitado' : 'Adiantamento quitado'} — ${pf.code}`,
          subtitle: `${pf.cliente} · ${pf.motoristaNome || pf.favorecido}`,
          severity: 'concluido',
          targetSection: paymentTargetSection,
          targetRecordId,
          timestampIso: (paidTodaySaldo ? pf.saldoPagoEm : pf.adiantamentoPagoEm) || now.toISOString(),
          dateFormatted: formatIsoDateBr(todayIso),
        });
      }
    }
  }

  // --------------------------------------------------------------------------
  // 3. REQUESTS (CSI), LOGISTICS HUB (AUTHS, FLEET, ROUTES)
  // --------------------------------------------------------------------------
  const allRequests: InternalRequest[] = canSolicitacoes ? getRequestsSnapshot(user) : [];
  const periodRequests = allRequests.filter((r) =>
    isWithinPeriod([r.createdAtIso, r.currentDueAtIso, r.completedAtIso], period, todayIso)
  );
  const openRequests = periodRequests.filter(
    (r) => !['Concluída', 'Cancelada'].includes(r.status)
  );

  const hubState =
    canAutorizacoes || canFrota || canRoteirizacao ? getOrLoadLogisticsHubState() : null;

  const allAuths = canAutorizacoes && hubState ? hubState.collectionAuthorizations : [];
  const periodAuths = allAuths.filter((a) =>
    isWithinPeriod([a.dataColetaIso, a.updatedAtIso, a.createdAtIso], period, todayIso)
  );
  const openAuths = periodAuths.filter((a) =>
    ['SOLICITADA', 'EM_ANALISE', 'AUTORIZADA', 'EM_COLETA'].includes(a.status)
  );

  const fleetVehicles = canFrota && hubState ? hubState.fleetVehicles : [];
  const routes = canRoteirizacao && hubState ? hubState.routes : [];

  // --------------------------------------------------------------------------
  // 4. BUILD ACTION CENTER ITEMS ACROSS ALL 8 CATEGORIES
  // --------------------------------------------------------------------------
  const actionItems: WorkspaceActionItem[] = [...paymentActionItems];
  const staleCutoffMs = nowMs - 12 * 3600000;

  for (const f of accessibleFreights) {
    const routeLabel = `${f.origemCidadeUf || 'Origem'} → ${f.destinoCidadeUf || 'Destino'}`;

    // Category 1: Fretes aguardando fechamento ou liberação
    if (isClosureOrReleaseFreight(f)) {
      const targetSec: MenuSection = canExpedicao
        ? 'fretes_expedicao'
        : canComercial
        ? 'fretes_comercial'
        : 'fretes_ativos';
      const isUrgent =
        Boolean(f.devolvidoParaCorrecao) ||
        Boolean(f.requerReconfirmacaoOperacional) ||
        (Boolean(f.dataColetaIso) && f.dataColetaIso <= todayIso);
      const stageDesc =
        f.situacaoOperacional === 'DISPONIVEL_FILA'
          ? 'Disponível na fila da Expedição'
          : f.situacaoOperacional === 'FECHADO'
          ? 'Fechado · aguarda liberação p/ Monitoramento'
          : f.devolvidoParaCorrecao
          ? 'Devolvido para correção'
          : f.situacaoComercial === 'EM_NEGOCIACAO'
          ? 'Em negociação comercial'
          : f.situacaoComercial === 'CONTRATADO'
          ? 'Contratado · liberar para Expedição'
          : 'Aguardando fechamento operacional';
      actionItems.push({
        id: `act-close-${f.id}`,
        category: 'FECHAMENTO_LIBERACAO',
        categoryLabel: 'Fechamento / Liberação',
        title: `${stageDesc} — ${f.protocol}`,
        subtitle: `${f.cliente} · ${routeLabel}`,
        severity: isUrgent ? 'urgente' : 'pendente',
        targetSection: targetSec,
        targetRecordId: f.id,
        timestampIso: f.updatedAtIso || f.createdAtIso,
        dateFormatted: formatIsoDateBr(f.dataColetaIso || f.updatedAtIso),
      });
    }

    // Category 2: Coletas pendentes
    if (
      ['NOVO_PARA_CARREGAR', 'EM_DESLOCAMENTO_COLETA', 'NO_LOCAL_COLETA', 'AGUARDANDO_EMISSAO'].includes(
        f.situacaoMonitoramento || ''
      )
    ) {
      const overdueColeta = Boolean(f.dataColetaIso && f.dataColetaIso < todayIso);
      const todayColeta = Boolean(f.dataColetaIso && f.dataColetaIso === todayIso);
      actionItems.push({
        id: `act-col-${f.id}`,
        category: 'COLETAS_PENDENTES',
        categoryLabel: 'Coleta pendente',
        title: overdueColeta
          ? `Coleta em atraso — ${f.protocol}`
          : todayColeta
          ? `Coleta programada para hoje — ${f.protocol}`
          : `Coleta aguardando carregamento — ${f.protocol}`,
        subtitle: `${f.cliente} · ${routeLabel}${f.motoristaNome ? ` · ${f.motoristaNome}` : ''}`,
        severity: overdueColeta ? 'urgente' : todayColeta ? 'pendente' : 'normal',
        targetSection: primaryFreightSection,
        targetRecordId: f.id,
        timestampIso: f.dataColetaIso ? `${f.dataColetaIso}T08:00:00-03:00` : f.updatedAtIso,
        dateFormatted: formatIsoDateBr(f.dataColetaIso || f.updatedAtIso),
      });
    }

    // Category 3: Documentação e CT-e pendentes
    if (!isCompletedFreight(f)) {
      const docStatus = f.documentosObrigatoriosStatus || ({} as Record<string, string>);
      const missingCte = !f.cteControle?.numero && docStatus.CTE !== 'VALIDADO';
      const pendingMandatoryCount = Object.values(docStatus).filter(
        (v) => v === 'PENDENTE'
      ).length;
      if (missingCte || pendingMandatoryCount > 0) {
        const inTransitNoDoc = ['CARREGADO_EM_TRANSPORTE', 'NO_LOCAL_ENTREGA'].includes(
          f.situacaoMonitoramento || ''
        );
        actionItems.push({
          id: `act-doc-${f.id}`,
          category: 'DOC_CTE_PENDENTES',
          categoryLabel: missingCte ? 'CT-e pendente' : 'Documentação',
          title: missingCte
            ? `CT-e pendente de vínculo — ${f.protocol}`
            : `Documentação obrigatória pendente — ${f.protocol}`,
          subtitle: `${f.cliente} · ${routeLabel}`,
          severity: inTransitNoDoc && missingCte ? 'urgente' : 'pendente',
          targetSection: primaryFreightSection,
          targetRecordId: f.id,
          filterHint: missingCte ? 'cte=pendente' : undefined,
          timestampIso: f.updatedAtIso || f.createdAtIso,
          dateFormatted: formatIsoDateBr(f.dataColetaIso || f.updatedAtIso),
        });
      }
    }

    // Category 4: Ocorrências operacionais abertas
    if ((f.ocorrenciasAbertasCount || 0) > 0) {
      const isImpeditiva = (f.ocorrenciasImpeditivasCount || 0) > 0;
      actionItems.push({
        id: `act-occ-${f.id}`,
        category: 'OCORRENCIAS',
        categoryLabel: isImpeditiva ? 'Ocorrência impeditiva' : 'Ocorrência operacional',
        title: `${isImpeditiva ? 'Ocorrência impeditiva' : 'Ocorrência em aberto'} — ${f.protocol}`,
        subtitle: f.pendenciaPrincipal || `${f.cliente} · ${routeLabel}`,
        severity: isImpeditiva ? 'urgente' : 'pendente',
        targetSection: primaryFreightSection,
        targetRecordId: f.id,
        timestampIso: f.updatedAtIso || f.createdAtIso,
        dateFormatted: formatIsoDateBr(f.updatedAtIso || f.dataColetaIso),
      });
    }

    // Category 5: Atualização de monitoramento
    if (
      canMonitoramento &&
      ['EM_DESLOCAMENTO_COLETA', 'NO_LOCAL_COLETA', 'AGUARDANDO_EMISSAO', 'CARREGADO_EM_TRANSPORTE', 'NO_LOCAL_ENTREGA'].includes(
        f.situacaoMonitoramento || ''
      )
    ) {
      const updatedMs = Date.parse(f.updatedAtIso || '');
      const overdueDelivery = Boolean(
        f.dataEntregaPrevistaIso && f.dataEntregaPrevistaIso < todayIso && !f.entregaComprovadaEm
      );
      const needsFollowUp =
        overdueDelivery ||
        (Number.isFinite(updatedMs) && updatedMs < staleCutoffMs) ||
        f.dataEntregaPrevistaIso === todayIso;
      if (needsFollowUp) {
        actionItems.push({
          id: `act-mon-${f.id}`,
          category: 'ATUALIZACAO_MONITORAMENTO',
          categoryLabel: 'Monitoramento',
          title: overdueDelivery
            ? `Previsão de entrega vencida — ${f.protocol}`
            : `Atualizar status de monitoramento — ${f.protocol}`,
          subtitle: `${f.cliente} · ${routeLabel}${f.motoristaNome ? ` · ${f.motoristaNome}` : ''}`,
          severity: overdueDelivery ? 'urgente' : 'normal',
          targetSection: 'fretes_ativos',
          targetRecordId: f.id,
          timestampIso: f.updatedAtIso || f.createdAtIso,
          dateFormatted: formatIsoDateBr(f.dataEntregaPrevistaIso || f.updatedAtIso),
        });
      }
    }

    // Concluídas hoje (fretes entregues/finalizados hoje)
    const doneDate = bahiaDateFromIso(f.entregaComprovadaEm || f.updatedAtIso);
    if (isCompletedFreight(f) && doneDate === todayIso) {
      completedTodayItems.push({
        id: `act-done-frt-${f.id}`,
        category: 'CONCLUSAO_HOJE',
        categoryLabel: 'Entrega concluída',
        title: `Frete entregue/concluído hoje — ${f.protocol}`,
        subtitle: `${f.cliente} · ${routeLabel}`,
        severity: 'concluido',
        targetSection: primaryFreightSection,
        targetRecordId: f.id,
        timestampIso: f.entregaComprovadaEm || f.updatedAtIso,
        dateFormatted: formatIsoDateBr(todayIso),
      });
    }
  }

  // Category 7: Autorizações de coleta (Carro da Casa) — alertas só para Diretoria e Gerência
  const seesAuthAlerts = canApproveAuth || user.accessLevel === 'ADMINISTRADOR';
  for (const auth of seesAuthAlerts ? openAuths : []) {
    const isUrgent =
      auth.urgencia === 'CRITICA' ||
      auth.urgencia === 'ALTA' ||
      (auth.status === 'SOLICITADA' && auth.dataColetaIso <= todayIso);
    const severity: WorkspaceActionSeverity = isUrgent
      ? 'urgente'
      : auth.status === 'SOLICITADA' || auth.status === 'EM_ANALISE'
      ? 'pendente'
      : 'normal';
    const actionLabel =
      auth.status === 'SOLICITADA' || auth.status === 'EM_ANALISE'
        ? canApproveAuth
          ? 'Aguarda aprovação'
          : 'Solicitação em análise'
        : auth.status === 'AUTORIZADA'
        ? 'Autorizada · iniciar coleta'
        : 'Em coleta com frota própria';
    actionItems.push({
      id: `act-auth-${auth.id}`,
      category: 'AUTORIZACOES_COLETA',
      categoryLabel: 'Autorização de coleta',
      title: `${actionLabel} — ${auth.protocol}`,
      subtitle: `${auth.cliente} · ${auth.origemCidadeUf} → ${auth.destinoCidadeUf} (${auth.veiculoPlaca})`,
      severity,
      targetSection: 'autorizacoes_coleta',
      targetRecordId: auth.id,
      timestampIso: auth.updatedAtIso || auth.createdAtIso,
      dateFormatted: formatIsoDateBr(auth.dataColetaIso),
    });
  }
  for (const auth of seesAuthAlerts ? allAuths : []) {
    if (auth.status === 'CONCLUIDA' && bahiaDateFromIso(auth.updatedAtIso) === todayIso) {
      completedTodayItems.push({
        id: `act-done-auth-${auth.id}`,
        category: 'CONCLUSAO_HOJE',
        categoryLabel: 'Coleta concluída',
        title: `Autorização concluída — ${auth.protocol}`,
        subtitle: `${auth.cliente} · ${auth.veiculoPlaca}`,
        severity: 'concluido',
        targetSection: 'autorizacoes_coleta',
        targetRecordId: auth.id,
        timestampIso: auth.updatedAtIso,
        dateFormatted: formatIsoDateBr(todayIso),
      });
    }
  }

  // Category 8: Solicitações aguardando atendimento
  for (const reqItem of openRequests) {
    const dueMs = Date.parse(reqItem.currentDueAtIso || '');
    const isOverdue = Number.isFinite(dueMs) && dueMs < nowMs;
    const severity: WorkspaceActionSeverity =
      reqItem.priority === 'Urgente' || isOverdue
        ? 'urgente'
        : reqItem.status === 'Aberta' || reqItem.status === 'Aguardando funcionário'
        ? 'pendente'
        : 'normal';
    actionItems.push({
      id: `act-req-${reqItem.id}`,
      category: 'SOLICITACOES',
      categoryLabel: 'Solicitação interna',
      title: `${reqItem.protocol} — ${reqItem.subject}`,
      subtitle: `${reqItem.status} · ${reqItem.targetDepartment} · Prazo ${formatIsoDateBr(reqItem.currentDueAtIso)}`,
      severity,
      targetSection: 'solicitacoes',
      targetRecordId: reqItem.id,
      timestampIso: reqItem.createdAtIso,
      dateFormatted: formatIsoDateBr(reqItem.createdAtIso),
    });
  }
  for (const reqItem of allRequests) {
    if (reqItem.status === 'Concluída' && bahiaDateFromIso(reqItem.completedAtIso) === todayIso) {
      completedTodayItems.push({
        id: `act-done-req-${reqItem.id}`,
        category: 'CONCLUSAO_HOJE',
        categoryLabel: 'Solicitação concluída',
        title: `Concluída hoje — ${reqItem.protocol}`,
        subtitle: `${reqItem.subject} · ${reqItem.targetDepartment}`,
        severity: 'concluido',
        targetSection: 'solicitacoes',
        targetRecordId: reqItem.id,
        timestampIso: reqItem.completedAtIso || reqItem.createdAtIso,
        dateFormatted: formatIsoDateBr(todayIso),
      });
    }
  }

  actionItems.sort((a, b) => {
    const rankDiff = severityRank(a.severity) - severityRank(b.severity);
    if (rankDiff !== 0) return rankDiff;
    return String(b.timestampIso || '').localeCompare(String(a.timestampIso || ''));
  });
  completedTodayItems.sort((a, b) =>
    String(b.timestampIso || '').localeCompare(String(a.timestampIso || ''))
  );

  const urgentCount = actionItems.filter((i) => i.severity === 'urgente').length;
  const pendingCount = actionItems.filter((i) => i.severity === 'pendente').length;
  const normalCount = actionItems.filter((i) => i.severity === 'normal').length;
  const completedTodayCount = completedTodayItems.length;

  // Escala: a central de ações mostra os itens mais urgentes/recentes; os totais acima continuam completos.
  const ACTION_ITEMS_MAX = 150;
  const COMPLETED_TODAY_MAX = 50;
  const combinedActionItems = [
    ...actionItems.slice(0, ACTION_ITEMS_MAX),
    ...completedTodayItems.slice(0, COMPLETED_TODAY_MAX),
  ];

  // --------------------------------------------------------------------------
  // 5. DYNAMIC INDICATORS PER SECTOR
  // --------------------------------------------------------------------------
  const indicators: WorkspaceIndicatorCard[] = [];

  if (hasAnyFreightModule) {
    indicators.push({
      id: 'ind-coleta',
      label: 'Fretes em coleta',
      value: emColetaCount,
      sublabel:
        canExpedicao && periodFreights.some((f) => f.situacaoOperacional === 'DISPONIVEL_FILA')
          ? `${periodFreights.filter((f) => f.situacaoOperacional === 'DISPONIVEL_FILA').length} na fila disponível`
          : 'Aguardando ou em coleta',
      tone: 'yellow',
      targetSection: canExpedicao && !canMonitoramento ? 'fretes_expedicao' : primaryFreightSection,
    });

    indicators.push({
      id: 'ind-transito',
      label: 'Fretes em trânsito',
      value: emTransitoCount,
      sublabel: 'Em deslocamento / entrega',
      tone: 'blue',
      targetSection: primaryFreightSection,
    });

    indicators.push({
      id: 'ind-entregas',
      label: 'Entregas concluídas',
      value: entregasConcluidasCount,
      sublabel: period === 'today' ? 'Concluídas hoje' : 'Entregues e finalizados',
      tone: 'green',
      targetSection: primaryFreightSection,
    });

    indicators.push({
      id: 'ind-ocorrencias',
      label: 'Ocorrências',
      value: ocorrenciasFreights.length,
      sublabel:
        ocorrenciasImpeditivasCount > 0
          ? `${ocorrenciasImpeditivasCount} impeditiva(s)`
          : ocorrenciasFreights.length > 0
          ? 'Em acompanhamento'
          : 'Nenhuma ocorrência aberta',
      tone: ocorrenciasFreights.length > 0 ? 'red' : 'green',
      targetSection: primaryFreightSection,
    });
  }

  if (canPendingPayments) {
    indicators.push({
      id: 'ind-pagamentos',
      label: 'Pagamentos',
      value: paymentPendingCount,
      sublabel:
        paymentCriticalCount > 0
          ? `${paymentCriticalCount} com atraso crítico`
          : paymentPendingCount > 0
          ? 'Pendentes de liquidação'
          : 'Sem pendências em aberto',
      tone: paymentCriticalCount > 0 ? 'red' : paymentPendingCount > 0 ? 'yellow' : 'green',
      targetSection: canFinanceiro ? 'financeiro' : 'fretes_ativos',
    });
  }

  if (canSolicitacoes) {
    const reqUrgent = openRequests.filter(
      (r) => r.priority === 'Urgente' || Date.parse(r.currentDueAtIso || '') < nowMs
    ).length;
    indicators.push({
      id: 'ind-solicitacoes',
      label: 'Solicitações',
      value: openRequests.length,
      sublabel:
        reqUrgent > 0
          ? `${reqUrgent} urgente(s) ou vencida(s)`
          : 'Aguardando atendimento',
      tone: reqUrgent > 0 ? 'red' : openRequests.length > 0 ? 'blue' : 'green',
      targetSection: 'solicitacoes',
    });
  }

  // Enrich RH / non-freight profiles so indicators remain dense and meaningful
  if (!hasAnyFreightModule) {
    const concludedReqCount = periodRequests.filter((r) => r.status === 'Concluída').length;
    const overdueReqCount = openRequests.filter((r) => Date.parse(r.currentDueAtIso || '') < nowMs).length;
    const eventsCount = canAgenda ? upcomingHomeEvents(getAgendaEventsSnapshot(user), todayIso).length : 0;

    indicators.push(
      {
        id: 'ind-req-vencidas',
        label: 'Chamados em atraso',
        value: overdueReqCount,
        sublabel: 'Prazo acima de 48h',
        tone: overdueReqCount > 0 ? 'red' : 'green',
        targetSection: 'solicitacoes',
      },
      {
        id: 'ind-req-concluidas',
        label: 'Atendimentos concluídos',
        value: concludedReqCount,
        sublabel: 'No período selecionado',
        tone: 'green',
        targetSection: 'solicitacoes',
      },
      {
        id: 'ind-agenda-eventos',
        label: 'Próximos eventos',
        value: eventsCount,
        sublabel: 'Agenda corporativa',
        tone: 'blue',
        targetSection: canAgenda ? 'agenda' : 'comunicados',
      }
    );
  }

  // --------------------------------------------------------------------------
  // 6. AUTHORIZED QUICK ACTIONS
  // --------------------------------------------------------------------------
  const quickActions: WorkspaceQuickAction[] = [];
  // Páginas novas (dez/2026) em destaque para quem tem acesso
  if (hasPagePermission(user, 'monitora_2xr')) quickActions.push({ id: 'qa-monitora', label: 'MONITORA 2XR', description: 'Fila ao vivo, chapa, munk e lembretes', iconKey: 'monitora', targetSection: 'monitora_2xr' });
  if (hasPagePermission(user, 'rh_pessoas')) quickActions.push({ id: 'qa-rh', label: 'RH · Gestão de Pessoas', description: 'Fichas, fotos e contracheques', iconKey: 'rh', targetSection: 'rh_pessoas' });
  if (canComercial) {
    quickActions.push({
      id: 'qa-novo-frete',
      label: 'Novo Frete',
      description: 'Cadastrar negociação comercial',
      iconKey: 'new_freight',
      targetSection: 'fretes_comercial',
      actionHint: 'new-freight',
    });
  }
  if (canRoteirizacao) {
    quickActions.push({
      id: 'qa-roteirizacao',
      label: 'Roteirização',
      description: 'Planejar rotas e paradas',
      iconKey: 'routing',
      targetSection: 'roteirizacao',
    });
  }
  if (canAutorizacoes) {
    quickActions.push({
      id: 'qa-autorizacoes',
      label: 'Autorizações de Coleta',
      description: 'Carro da Casa e liberações',
      iconKey: 'collection_auth',
      targetSection: 'autorizacoes_coleta',
    });
  }
  if (canMonitoramento || canExpedicao || canComercial || canFinanceiro) {
    const cteTarget: MenuSection = canMonitoramento
      ? 'fretes_ativos'
      : canExpedicao
      ? 'fretes_expedicao'
      : canComercial
      ? 'fretes_comercial'
      : 'financeiro';
    quickActions.push({
      id: 'qa-cte',
      label: 'Consultar CTe',
      description: `${ctePendenteCount} pendente(s) no período`,
      iconKey: 'cte',
      targetSection: cteTarget,
      actionHint: 'cte',
    });
  }
  if (canFinanceiro) {
    quickActions.push({
      id: 'qa-financeiro',
      label: 'Financeiro',
      description: 'Pagamentos, saldos e comprovantes',
      iconKey: 'finance',
      targetSection: 'financeiro',
    });
  }
  if (canFrota) {
    quickActions.push({
      id: 'qa-frota',
      label: 'Frota Rodovar',
      description: `${fleetVehicles.filter((v) => v.statusOperacional === 'DISPONIVEL').length} veículo(s) disponível(is)`,
      iconKey: 'fleet',
      targetSection: 'frota_rodovar',
    });
  }
  if (quickActions.length < 4 && canSolicitacoes) {
    quickActions.push({
      id: 'qa-solicitacoes',
      label: 'Minhas Solicitações',
      description: 'Abrir ou acompanhar chamados',
      iconKey: 'requests',
      targetSection: 'solicitacoes',
    });
  }
  if (quickActions.length < 4 && canAgenda) {
    quickActions.push({
      id: 'qa-agenda',
      label: 'Agenda Corporativa',
      description: 'Reuniões e eventos oficiais',
      iconKey: 'agenda',
      targetSection: 'agenda',
    });
  }
  if (quickActions.length < 4 && canDocumentos) {
    quickActions.push({
      id: 'qa-documentos',
      label: 'Documentos POP',
      description: 'Manuais e normas vigentes',
      iconKey: 'documents',
      targetSection: 'documentos',
    });
  }

  // Guia rápido padronizado por setor: cada setor vê sempre os mesmos atalhos, na mesma ordem
  // (só os que a pessoa pode abrir). Setores sem lista própria seguem com os atalhos automáticos acima.
  const guideKey = sector.key === 'OPERACIONAL' && String(user.accessProfile || '') === 'EMISSAO' ? 'EMISSAO' : sector.key;
  const sectorGuide = SECTOR_GUIDES[guideKey];
  if (sectorGuide) {
    const freeFleet = fleetVehicles.filter((v) => v.statusOperacional === 'DISPONIVEL').length;
    const catalog: Record<string, WorkspaceQuickAction & { allowed: boolean }> = {
      novo_frete: { id: 'qg-novo-frete', label: 'Novo Frete', description: 'Cadastrar negociação comercial', iconKey: 'new_freight', targetSection: 'fretes_comercial', actionHint: 'new-freight', allowed: canComercial },
      expedicao: { id: 'qg-expedicao', label: 'Fretes Expedição', description: 'Fechamento e liberação', iconKey: 'expedition', targetSection: 'fretes_expedicao', allowed: canExpedicao },
      mural: { id: 'qg-mural', label: 'Mural Oficial de Comunicados', description: 'Avisos e notícias da empresa', iconKey: 'mural', targetSection: 'comunicados', allowed: canComunicados },
      ativos: { id: 'qg-ativos', label: 'Fretes Ativos', description: 'Viagens em andamento', iconKey: 'active', targetSection: 'fretes_ativos', allowed: canMonitoramento || hasPagePermission(user, 'fretes_ativos') },
      centro: { id: 'qg-centro', label: 'Centro Logístico', description: 'Pedidos, carregamento e pátio', iconKey: 'logistics', targetSection: 'centro_logistico', allowed: hasPagePermission(user, 'centro_logistico') },
      frota: { id: 'qg-frota', label: 'Frota Rodovar', description: `${freeFleet} veículo(s) disponível(is)`, iconKey: 'fleet', targetSection: 'frota_rodovar', allowed: canFrota },
      monitora: { id: 'qg-monitora', label: 'MONITORA 2XR', description: 'Fila ao vivo, chapa, munk e lembretes', iconKey: 'monitora', targetSection: 'monitora_2xr', allowed: hasPagePermission(user, 'monitora_2xr') },
      roteirizacao: { id: 'qg-roteirizacao', label: 'Roteirização', description: 'Planejar rotas e paradas', iconKey: 'routing', targetSection: 'roteirizacao', allowed: canRoteirizacao },
      financeiro: { id: 'qg-financeiro', label: 'Financeiro', description: 'Pagamentos, saldos e comprovantes', iconKey: 'finance', targetSection: 'financeiro', allowed: canFinanceiro },
      cte: { id: 'qg-cte', label: 'Consultar CTe', description: `${ctePendenteCount} pendente(s) no período`, iconKey: 'cte', targetSection: canMonitoramento ? 'fretes_ativos' : 'financeiro', actionHint: 'cte', allowed: canMonitoramento || canFinanceiro },
      emissao: { id: 'qg-emissao', label: 'Emissão de Documentos', description: 'CT-e, MDF-e, CIOT e baixas', iconKey: 'emission', targetSection: 'emissao_documentos', allowed: hasPagePermission(user, 'emissao_documentos') },
      autorizacoes: { id: 'qg-autorizacoes', label: 'Autorizações de Coleta', description: 'Carro da Casa e liberações', iconKey: 'collection_auth', targetSection: 'autorizacoes_coleta', allowed: canAutorizacoes },
      painel: { id: 'qg-painel', label: 'Painel TV', description: 'Quadro de fretes do galpão', iconKey: 'tv', targetSection: 'painel_tv', allowed: hasPagePermission(user, 'painel_tv') },
      rh: { id: 'qg-rh', label: 'RH · Gestão de Pessoas', description: 'Fichas, fotos e contracheques', iconKey: 'rh', targetSection: 'rh_pessoas', allowed: hasPagePermission(user, 'rh_pessoas') },
      solicitacoes: { id: 'qg-solicitacoes', label: 'Minhas Solicitações', description: 'Abrir ou acompanhar chamados', iconKey: 'requests', targetSection: 'solicitacoes', allowed: canSolicitacoes },
      agenda: { id: 'qg-agenda', label: 'Agenda Corporativa', description: 'Reuniões e aniversariantes', iconKey: 'agenda', targetSection: 'agenda', allowed: canAgenda },
      documentos: { id: 'qg-documentos', label: 'Documentos', description: 'Manuais e normas vigentes', iconKey: 'documents', targetSection: 'documentos', allowed: canDocumentos },
      diretorio: { id: 'qg-diretorio', label: 'Diretório', description: 'Contatos da equipe', iconKey: 'directory', targetSection: 'diretorio', allowed: hasPagePermission(user, 'diretorio') },
      propostas: { id: 'qg-propostas', label: 'Propostas de Frete', description: 'Cotações enviadas aos clientes', iconKey: 'documents', targetSection: 'propostas_frete' as any, allowed: hasPagePermission(user, 'propostas_frete') },
      clientes: { id: 'qg-clientes', label: 'Clientes', description: 'Carteira, rastreio e histórico', iconKey: 'directory', targetSection: 'clientes' as any, allowed: hasPagePermission(user, 'clientes') },
      motoristas: { id: 'qg-motoristas', label: 'Motoristas Bloqueados', description: 'Consultar CPF e placa', iconKey: 'requests', targetSection: 'motoristas_bloqueados' as any, allowed: hasPagePermission(user, 'motoristas_bloqueados') },
    };
    quickActions.length = 0;
    // A lista do setor vem primeiro; se faltar, completa com páginas gerais até 6 atalhos (computador).
    for (const k of [...sectorGuide, 'mural', 'agenda', 'solicitacoes', 'documentos', 'diretorio']) {
      if (quickActions.length >= 6) break;
      const it = catalog[k];
      if (!it || !it.allowed || quickActions.some((q) => q.id === it.id)) continue;
      const { allowed: _allowed, ...qa } = it;
      quickActions.push(qa);
    }
  }

  // --------------------------------------------------------------------------
  // 7. OPERATION SUMMARY (ADAPTED TO SECTOR & MASKING RULES)
  // --------------------------------------------------------------------------
  const summaryItems: WorkspaceSummaryItem[] = [];
  if (hasAnyFreightModule) {
    summaryItems.push({
      id: 'sum-freights-total',
      label: 'Total de fretes no recorte',
      value: periodFreights.length,
      tone: 'neutral',
      targetSection: primaryFreightSection,
    });
    summaryItems.push({
      id: 'sum-cte-pendente',
      label: 'CT-e pendente de vínculo',
      value: ctePendenteCount,
      tone: ctePendenteCount > 0 ? 'yellow' : 'green',
      targetSection: primaryFreightSection,
    });
  }
  if (canExpedicao || user.accessLevel === 'DIRETORIA' || user.accessLevel === 'ADMINISTRADOR') {
    const waitingClose = accessibleFreights.filter(isClosureOrReleaseFreight).length;
    summaryItems.push({
      id: 'sum-fechamento',
      label: 'Aguardando fechamento/liberação',
      value: waitingClose,
      tone: waitingClose > 0 ? 'yellow' : 'green',
      targetSection: canExpedicao ? 'fretes_expedicao' : primaryFreightSection,
    });
  }
  if (canFrota) {
    const avail = fleetVehicles.filter((v) => v.statusOperacional === 'DISPONIVEL').length;
    const busy = fleetVehicles.filter((v) =>
      ['EM_COLETA', 'EM_TRANSITO', 'RESERVADO'].includes(v.statusOperacional)
    ).length;
    const maint = fleetVehicles.filter((v) => v.statusOperacional === 'MANUTENCAO').length;
    summaryItems.push({
      id: 'sum-frota',
      label: 'Frota Rodovar (Disp. / Op. / Manut.)',
      value: `${avail} / ${busy} / ${maint}`,
      tone: avail > 0 ? 'blue' : 'yellow',
      targetSection: 'frota_rodovar',
    });
  }
  if (canRoteirizacao) {
    const activeRoutes = routes.filter((r) =>
      ['OTIMIZADA', 'PUBLICADA', 'EM_EXECUCAO'].includes(r.status)
    ).length;
    summaryItems.push({
      id: 'sum-rotas',
      label: 'Rotas planejadas ou em execução',
      value: activeRoutes,
      tone: 'blue',
      targetSection: 'roteirizacao',
    });
  }
  if (canAutorizacoes) {
    const pendingAuths = allAuths.filter((a) =>
      ['SOLICITADA', 'EM_ANALISE'].includes(a.status)
    ).length;
    summaryItems.push({
      id: 'sum-auth',
      label: 'Autorizações de coleta pendentes',
      value: pendingAuths,
      tone: pendingAuths > 0 ? 'yellow' : 'green',
      targetSection: 'autorizacoes_coleta',
    });
  }
  if (canPendingPayments) {
    summaryItems.push({
      id: 'sum-pay-crit',
      label: 'Pagamentos críticos (>24h saldo / >6h adiant.)',
      value: paymentCriticalCount,
      tone: paymentCriticalCount > 0 ? 'red' : 'green',
      targetSection: canFinanceiro ? 'financeiro' : 'fretes_ativos',
    });
    if (canSeeFinancialValues) {
      summaryItems.push({
        id: 'sum-pay-total',
        label: 'Valor total pendente no período',
        value: formatCentsPtBr(paymentPendingTotalCentavos),
        tone: paymentPendingTotalCentavos > 0 ? 'yellow' : 'green',
        targetSection: canFinanceiro ? 'financeiro' : 'fretes_ativos',
      });
    }
  }
  if (user.accessLevel === 'ADMINISTRADOR' && Array.isArray(db.users)) {
    const approvedActive = db.users.filter(
      (u) => u.active && u.approvalStatus === 'APROVADO'
    ).length;
    const pendingApproval = db.users.filter(
      (u) => u.approvalStatus === 'PENDENTE'
    ).length;
    summaryItems.push({
      id: 'sum-users',
      label: 'Colaboradores ativos / pend. liberação',
      value: `${approvedActive} / ${pendingApproval}`,
      tone: pendingApproval > 0 ? 'yellow' : 'neutral',
      targetSection: 'administracao',
    });
  }
  if (summaryItems.length === 0 && canSolicitacoes) {
    summaryItems.push({
      id: 'sum-req-open',
      label: 'Solicitações em andamento',
      value: openRequests.length,
      tone: openRequests.length > 0 ? 'blue' : 'green',
      targetSection: 'solicitacoes',
    });
  }

  // --------------------------------------------------------------------------
  // 8. EVENTS & ANNOUNCEMENTS (PERMISSION FILTERED)
  // --------------------------------------------------------------------------
  const visibleEvents = canAgenda
    ? upcomingHomeEvents(getAgendaEventsSnapshot(user), todayIso)
    : [];

  const matchesSectorAudience = (target: string, u: Employee) =>
    target === 'Todos' ||
    target === u.department ||
    (target === 'Comercial' && u.accessProfile === 'COMERCIAL') ||
    (target === 'Expedição' && u.accessProfile === 'EXPEDICAO') ||
    (target === 'Monitoramento' && u.accessProfile === 'MONITORAMENTO');

  const isPublisher =
    canComunicados && ['ADMINISTRADOR', 'DIRETORIA'].includes(user.accessLevel);

  const visibleAnnouncements = canComunicados
    ? [...(db.mural?.announcements || [])]
        .filter((a) => {
          const isDraft = Boolean((a as Announcement & { draft?: boolean }).draft);
          return (
            !a.archived &&
            !isDraft &&
            (isPublisher || matchesSectorAudience(a.targetAudience, user))
          );
        })
        .sort((a, b) => compareInternalFirst(a, b))
        .slice(0, 8)
    : [];

  // --------------------------------------------------------------------------
  // 6. GRÁFICOS DO PAINEL (somente registros autorizados)
  // --------------------------------------------------------------------------
  const STAGE_GROUPS: Array<{ key: string; label: string; match: (f: UnifiedFreightRecord) => boolean }> = [
    {
      key: 'preparacao',
      label: 'Em preparação',
      match: (f) => !f.situacaoMonitoramento || ['NAO_LIBERADO', 'DEVOLVIDO_EXPEDICAO'].includes(f.situacaoMonitoramento),
    },
    { key: 'coleta', label: 'Coleta', match: (f) => ['NOVO_PARA_CARREGAR', 'EM_DESLOCAMENTO_COLETA', 'NO_LOCAL_COLETA', 'AGUARDANDO_EMISSAO'].includes(f.situacaoMonitoramento || '') },
    { key: 'transito', label: 'Em trânsito', match: (f) => f.situacaoMonitoramento === 'CARREGADO_EM_TRANSPORTE' },
    { key: 'local_entrega', label: 'No local de entrega', match: (f) => f.situacaoMonitoramento === 'NO_LOCAL_ENTREGA' },
    { key: 'entregue', label: 'Entregue', match: (f) => f.situacaoMonitoramento === 'ENTREGUE' },
    { key: 'finalizado', label: 'Finalizado', match: (f) => f.situacaoMonitoramento === 'FINALIZADO' },
  ];
  const stageCounts = STAGE_GROUPS.map((g) => ({ key: g.key, label: g.label, value: 0 }));
  for (const f of accessibleFreights) {
    const idx = STAGE_GROUPS.findIndex((g) => g.match(f));
    if (idx >= 0) stageCounts[idx].value += 1;
  }
  const dailyMap = new Map<string, { created: number; delivered: number }>();
  const dailyKeys: string[] = [];
  for (let i = 13; i >= 0; i--) {
    const key = bahiaToday(new Date(nowMs - i * 86_400_000));
    dailyKeys.push(key);
    dailyMap.set(key, { created: 0, delivered: 0 });
  }
  for (const f of accessibleFreights) {
    const c = dailyMap.get(bahiaDateFromIso(f.createdAtIso));
    if (c) c.created += 1;
    const d = dailyMap.get(bahiaDateFromIso(f.entregaComprovadaEm));
    if (d) d.delivered += 1;
  }
  const typeCounts = new Map<string, number>();
  for (const item of actionItems) typeCounts.set(item.categoryLabel, (typeCounts.get(item.categoryLabel) || 0) + 1);
  const payCounts = new Map<string, number>();
  for (const item of paymentActionItems) payCounts.set(item.categoryLabel, (payCounts.get(item.categoryLabel) || 0) + 1);
  const charts = {
    stages: stageCounts,
    daily: dailyKeys.map((dateIso) => ({ dateIso, ...(dailyMap.get(dateIso) as { created: number; delivered: number }) })),
    actionsByType: [...typeCounts.entries()]
      .map(([label, value]) => ({ key: label, label, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6),
    payments: canPendingPayments
      ? [...payCounts.entries()].map(([label, value]) => ({ key: label, label, value })).sort((a, b) => b.value - a.value)
      : null,
    totalActiveFreights: accessibleFreights.filter((f) => f.situacaoMonitoramento !== 'FINALIZADO').length,
  };

  return {
    ok: true,
    generatedAtIso: now.toISOString(),
    period,
    dataVersion: getFreightsDataVersion(),
    profile: {
      sectorKey: sector.key,
      sectorLabel: sector.label,
      canViewFinancialValues: canSeeFinancialValues,
      canViewPendingPayments: canPendingPayments,
    },
    indicators,
    actionCenter: {
      urgentCount,
      pendingCount,
      normalCount,
      completedTodayCount,
      items: combinedActionItems,
    },
    quickActions,
    operationSummary: {
      headline: `Operação · ${sector.label}`,
      items: summaryItems,
    },
    events: visibleEvents,
    announcements: visibleAnnouncements,
    charts,
  };
}

export function registerWorkspaceHome(
  app: Express,
  requireApprovedSession: any,
  db: { mural?: { announcements?: Announcement[] }; users?: Employee[] }
): void {
  app.get('/api/workspace/home', requireApprovedSession, (req: any, res: Response) => {
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Vary', 'Authorization, Cookie');

    const user = req.sessionUser as Employee;
    if (!user || !hasPagePermission(user, 'inicio')) {
      res.status(403).json({
        error: 'Sem permissão para acessar o painel inicial do Workspace.',
        code: 'FORBIDDEN_WORKSPACE_HOME',
      });
      return;
    }

    const payload = buildWorkspaceHomePayload(user, req.query?.period, db);
    res.json(payload);
  });
}
