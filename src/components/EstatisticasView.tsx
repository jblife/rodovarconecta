import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Inbox,
  RefreshCw,
  Route as RouteIcon,
  Truck,
  Wallet,
} from 'lucide-react';
import type { Employee } from '../types';
import {
  WORKSPACE_PERIOD_OPTIONS,
  type WorkspaceHomePayload,
  type WorkspacePeriodKey as WorkspacePeriod,
} from '../lib/homeData';
import { appQueryClient, FREIGHTS_UPDATED_EVENT, freightQueryKeys } from '../lib/freightQueryCache';
import { fetchWorkspaceHome, type WorkspaceNavigationTarget } from './HomePremium';
import { HomeCharts } from './HomeCharts';
import { CompanyFinancePanel } from './CompanyFinancePanel';
import './HomePremium.css';

/**
 * Página Estatísticas: indicadores, gráficos e resumo da operação.
 * Visível somente para Gerente, Diretoria, Financeiro e Monitoramento (ver canViewStatistics).
 */

type Props = {
  user: Employee;
  navigateWorkspace: (target: WorkspaceNavigationTarget) => void;
};

function renderIndicatorIcon(id: string) {
  switch (id) {
    case 'ind-coleta':
      return <Truck size={20} aria-hidden="true" />;
    case 'ind-transito':
      return <RouteIcon size={20} aria-hidden="true" />;
    case 'ind-entregas':
    case 'ind-req-concluidas':
      return <CheckCircle2 size={20} aria-hidden="true" />;
    case 'ind-ocorrencias':
    case 'ind-req-vencidas':
      return <AlertTriangle size={20} aria-hidden="true" />;
    case 'ind-pagamentos':
      return <Wallet size={20} aria-hidden="true" />;
    case 'ind-agenda-eventos':
      return <CalendarDays size={20} aria-hidden="true" />;
    default:
      return <Inbox size={20} aria-hidden="true" />;
  }
}

function formatUpdatedClock(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleTimeString('pt-BR', {
    timeZone: 'America/Bahia',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const TONE_CLASS: Record<string, string> = {
  red: 'text-red-700',
  yellow: 'text-amber-800',
  green: 'text-emerald-700',
  blue: 'text-blue-700',
};

export function EstatisticasView({ user, navigateWorkspace }: Props) {
  const [period, setPeriod] = useState<WorkspacePeriod>('all');
  const [workspace, setWorkspace] = useState<WorkspaceHomePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const permsSignature = JSON.stringify(user.permissoesPaginas || []);

  useEffect(() => {
    let alive = true;
    if (!workspace) setLoading(true);
    else setRefreshing(true);
    setLoadError(null);
    void appQueryClient
      .fetchQuery({
        queryKey: freightQueryKeys.workspaceHome(user.id, period),
        queryFn: () => fetchWorkspaceHome(period),
        staleTime: 30_000,
      })
      .then((payload) => {
        if (!alive) return;
        setWorkspace(payload);
        setLoading(false);
        setRefreshing(false);
      })
      .catch((err: any) => {
        if (!alive) return;
        setLoadError(err?.message || 'Falha ao atualizar as estatísticas.');
        setLoading(false);
        setRefreshing(false);
      });
    return () => {
      alive = false;
    };
  }, [user.id, user.accessProfile, permsSignature, period, reloadTick]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await appQueryClient.invalidateQueries({ queryKey: ['rodovar-workspace', user.id || 'anon', 'home'] });
    setReloadTick((t) => t + 1);
  }, [user.id]);

  useEffect(() => {
    const onChange = () => void refresh();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener(FREIGHTS_UPDATED_EVENT, onChange);
    window.addEventListener('rodovar:workspace-updated', onChange);
    window.addEventListener('focus', onVisible);
    return () => {
      window.removeEventListener(FREIGHTS_UPDATED_EVENT, onChange);
      window.removeEventListener('rodovar:workspace-updated', onChange);
      window.removeEventListener('focus', onVisible);
    };
  }, [refresh]);

  const indicators = workspace?.indicators || [];
  const summaryItems = workspace?.operationSummary.items || [];
  const updatedClock = formatUpdatedClock(workspace?.generatedAtIso);

  return (
    <div className="home-workspace" data-testid="rodovar-estatisticas">
      {/* CABEÇALHO E FILTROS */}
      <section aria-label="Estatísticas" className="space-y-2.5">
        <div className="ws-section-head">
          <div>
            <h1 className="text-[20px] font-extrabold text-[#080B0D] tracking-tight flex items-center gap-2">
              <BarChart3 size={20} aria-hidden="true" />
              Estatísticas
            </h1>
            <p className="text-xs text-slate-600">
              {workspace?.profile.sectorLabel
                ? `Visão do setor: ${workspace.profile.sectorLabel}`
                : 'Indicadores consolidados da operação'}
              {updatedClock ? ` · Atualizado às ${updatedClock}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Filtrar por período"
              className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5"
            >
              {WORKSPACE_PERIOD_OPTIONS.map((opt) => {
                const active = period === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPeriod(opt.key)}
                    className={`px-2.5 py-1 text-xs font-bold rounded-md transition-colors min-h-[30px] ${
                      active ? 'bg-[#080B0D] text-[#FFD400]' : 'text-slate-600 hover:text-[#080B0D]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              disabled={loading || refreshing}
              onClick={() => void refresh()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-[#080B0D] min-h-[34px] disabled:opacity-60"
            >
              <RefreshCw size={13} className={refreshing || loading ? 'animate-spin' : ''} aria-hidden="true" />
              <span>{refreshing || loading ? 'Atualizando…' : 'Atualizar'}</span>
            </button>
          </div>
        </div>

        {loadError && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-950"
          >
            <span>{loadError}</span>
            <button type="button" onClick={() => void refresh()} className="inline-flex items-center gap-1.5 font-bold underline">
              <RefreshCw size={12} />
              Tentar novamente
            </button>
          </div>
        )}

        {/* INDICADORES */}
        <div className="ws-kpi-grid">
          {loading && !workspace
            ? [1, 2, 3, 4].map((idx) => (
                <div key={idx} className="ws-kpi-card animate-pulse" aria-hidden="true">
                  <div className="w-10 h-10 rounded-lg bg-slate-200 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-24 bg-slate-200 rounded" />
                    <div className="h-6 w-12 bg-slate-200 rounded" />
                  </div>
                </div>
              ))
            : indicators.map((ind) => (
                <button
                  key={ind.id}
                  type="button"
                  onClick={() => navigateWorkspace({ section: ind.targetSection, actionHint: ind.filterHint })}
                  className="ws-kpi-card"
                >
                  <span className="ws-kpi-icon" data-tone={ind.tone}>
                    {renderIndicatorIcon(ind.id)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-700 leading-tight line-clamp-2 sm:truncate">{ind.label}</div>
                    <div className="ws-kpi-value mt-0.5">{ind.value}</div>
                    <div className="text-[11px] text-slate-500 leading-tight line-clamp-2 sm:truncate mt-0.5">{ind.sublabel}</div>
                  </div>
                  <ChevronRight size={15} className="text-slate-400 shrink-0" aria-hidden="true" />
                </button>
              ))}
        </div>
      </section>

      {/* ENTRADAS E SAÍDAS (só Financeiro e Diretoria) */}
      <CompanyFinancePanel user={user} />

      {/* GRÁFICOS */}
      <HomeCharts charts={workspace?.charts} loading={loading} />

      {/* RESUMO DA OPERAÇÃO */}
      <section aria-label="Resumo da Operação" className="ws-card">
        <div className="ws-panel-head">
          <div>
            <h2 className="ws-panel-title">
              <BarChart3 size={18} aria-hidden="true" />
              <span>Resumo da Operação</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {workspace?.operationSummary.headline || 'Síntese operacional do período'}
            </p>
          </div>
        </div>
        {loading && !workspace ? (
          <div className="space-y-2.5" aria-hidden="true">
            {[1, 2, 3, 4].map((idx) => (
              <div key={idx} className="h-9 rounded bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : summaryItems.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">Nenhum dado operacional disponível para este perfil.</p>
        ) : (
          <div className="grid gap-x-8 md:grid-cols-2">
            {summaryItems.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={!item.targetSection}
                onClick={() => item.targetSection && navigateWorkspace({ section: item.targetSection })}
                className="w-full flex items-center justify-between gap-3 py-2.5 px-2 rounded-lg border-b border-slate-100 hover:bg-slate-50 text-left disabled:cursor-default"
              >
                <span className="text-[13px] font-medium text-slate-700">{item.label}</span>
                <span className={`text-[14px] font-extrabold tabular-nums shrink-0 ${TONE_CLASS[item.tone || ''] || 'text-[#080B0D]'}`}>
                  {item.value}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
