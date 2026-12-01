import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownCircle, ArrowUpCircle, Eye, EyeOff, Landmark, Loader2, RefreshCw, Scale } from 'lucide-react';
import type { Employee } from '../types';
import { getAuthHeaders } from '../lib/serverApi';
import { canViewFinancialValuesAndStats } from '../lib/permissions';
import { REQUISITION_TYPE_META, type PaymentRequisitionType } from '../lib/paymentRequisitions';

interface Summary {
  period: 'mes' | '30d' | 'ano' | 'tudo';
  desdeIso: string;
  ateIso: string;
  entradas: { faturamentoFretesCentavos: number; fretes: number };
  saidas: { motoristasCentavos: number; requisicoesCentavos: number; frotaPropriaCentavos: number; totalCentavos: number; requisicoesPorTipo: Record<string, number> };
  resultadoCentavos: number;
  margemPercentual: number | null;
  pendentes: { aPagarMotoristasCentavos: number; requisicoesAbertasCentavos: number };
  mensal: { mes: string; entradasCentavos: number; saidasCentavos: number }[];
}

const PERIODS: { id: Summary['period']; label: string }[] = [
  { id: 'mes', label: 'Este mês' },
  { id: '30d', label: '30 dias' },
  { id: 'ano', label: 'Ano' },
  { id: 'tudo', label: 'Tudo' },
];

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Painel de entradas e saídas da empresa. Só aparece para Financeiro e Diretoria. */
export function CompanyFinancePanel({ user }: { user: Employee }) {
  const allowed = canViewFinancialValuesAndStats(user) && user.accessLevel !== 'ADMINISTRADOR';
  const [period, setPeriod] = useState<Summary['period']>('mes');
  const [data, setData] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const hideKey = `rodovar_stats_hide_values_${user.id}`;
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(`rodovar_stats_hide_values_${user.id}`) === '1';
    } catch {
      return false;
    }
  });

  const load = useCallback(async () => {
    if (!allowed) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/estatisticas/financeiro?periodo=${period}`, { headers: getAuthHeaders() });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Não foi possível carregar os valores.');
      setData(json.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar.');
    } finally {
      setLoading(false);
    }
  }, [allowed, period]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!allowed) return null;

  const brl = (c: number) => (hidden ? 'R$ ••••••' : (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
  const toggleHidden = () => {
    const next = !hidden;
    setHidden(next);
    try {
      if (next) localStorage.setItem(hideKey, '1');
      else localStorage.removeItem(hideKey);
    } catch {
      /* ignora */
    }
  };
  const maxBar = Math.max(1, ...(data?.mensal || []).flatMap((m) => [m.entradasCentavos, m.saidasCentavos]));
  const positive = (data?.resultadoCentavos || 0) >= 0;

  return (
    <section aria-label="Entradas e saídas da empresa" className="ws-card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="ws-panel-title">
            <Landmark size={18} aria-hidden="true" />
            <span>Entradas e saídas da empresa</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Calculado automaticamente com fretes, pagamentos a motoristas, requisições pagas e frota própria · visível só para Financeiro e Diretoria
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Período" className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={period === p.id}
                onClick={() => setPeriod(p.id)}
                className={`px-2.5 py-1 text-xs font-bold rounded-md min-h-[30px] ${period === p.id ? 'bg-[#080B0D] text-[#FFD400]' : 'text-slate-600 hover:text-[#080B0D]'}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={toggleHidden} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold min-h-[34px]">
            {hidden ? <Eye size={13} /> : <EyeOff size={13} />} {hidden ? 'Mostrar valores' : 'Ocultar valores'}
          </button>
          <button type="button" onClick={() => void load()} disabled={loading} aria-label="Atualizar valores" className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 min-h-[34px] disabled:opacity-60">
            {loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
          </button>
        </div>
      </div>

      {error && <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}

      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-800 flex items-center gap-1"><ArrowUpCircle size={14} /> Entradas</p>
              <p className="text-[clamp(18px,1.8vw,24px)] font-black text-emerald-700 tabular-nums mt-1 break-words">{brl(data.entradas.faturamentoFretesCentavos)}</p>
              <p className="text-[11px] text-emerald-900/70">Faturamento de {data.entradas.fretes} frete(s)</p>
            </div>
            <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-red-800 flex items-center gap-1"><ArrowDownCircle size={14} /> Saídas</p>
              <p className="text-[clamp(18px,1.8vw,24px)] font-black text-red-700 tabular-nums mt-1 break-words">{brl(data.saidas.totalCentavos)}</p>
              <p className="text-[11px] text-red-900/70">Motoristas, requisições e frota</p>
            </div>
            <div className={`rounded-2xl border p-4 ${positive ? 'border-sky-200 bg-sky-50' : 'border-orange-300 bg-orange-50'}`}>
              <p className={`text-[11px] font-extrabold uppercase tracking-wider flex items-center gap-1 ${positive ? 'text-sky-800' : 'text-orange-800'}`}><Scale size={14} /> Resultado líquido</p>
              <p className={`text-[clamp(18px,1.8vw,24px)] font-black tabular-nums mt-1 break-words ${positive ? 'text-sky-700' : 'text-orange-700'}`}>{brl(data.resultadoCentavos)}</p>
              <p className="text-[11px] text-slate-600">{data.margemPercentual === null ? 'Sem faturamento no período' : `Margem de ${hidden ? '••' : data.margemPercentual.toLocaleString('pt-BR')}%`}</p>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-800">A pagar (em aberto)</p>
              <p className="text-[clamp(18px,1.8vw,24px)] font-black text-amber-700 tabular-nums mt-1 break-words">{brl(data.pendentes.aPagarMotoristasCentavos + data.pendentes.requisicoesAbertasCentavos)}</p>
              <p className="text-[11px] text-amber-900/70">Motoristas {brl(data.pendentes.aPagarMotoristasCentavos)} · Requisições {brl(data.pendentes.requisicoesAbertasCentavos)}</p>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <div className="rounded-2xl border border-slate-200 p-4">
              <p className="text-xs font-extrabold text-slate-700 mb-3">Últimos 6 meses</p>
              <div className="flex items-end gap-3 h-40" role="img" aria-label="Entradas e saídas por mês">
                {data.mensal.map((m) => {
                  const [y, mo] = m.mes.split('-');
                  return (
                    <div key={m.mes} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                      <div className="flex items-end gap-1 h-32 w-full justify-center">
                        <div className="w-1/3 max-w-[18px] rounded-t bg-emerald-500" style={{ height: `${Math.max(2, (m.entradasCentavos / maxBar) * 100)}%` }} title={`Entradas: ${brl(m.entradasCentavos)}`} />
                        <div className="w-1/3 max-w-[18px] rounded-t bg-red-500" style={{ height: `${Math.max(2, (m.saidasCentavos / maxBar) * 100)}%` }} title={`Saídas: ${brl(m.saidasCentavos)}`} />
                      </div>
                      <span className="text-[10px] font-bold text-slate-500">{MONTHS[Number(mo) - 1]}/{y.slice(2)}</span>
                    </div>
                  );
                })}
              </div>
              <div className="flex gap-4 mt-2 text-[11px] text-slate-600">
                <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" /> Entradas</span>
                <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-red-500 inline-block" /> Saídas</span>
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 p-4 space-y-2">
              <p className="text-xs font-extrabold text-slate-700">Para onde foi o dinheiro</p>
              {[
                ['Motoristas / terceiros', data.saidas.motoristasCentavos],
                ['Requisições (Chapa, Munk…)', data.saidas.requisicoesCentavos],
                ['Frota própria', data.saidas.frotaPropriaCentavos],
              ].map(([label, v]) => (
                <div key={label as string} className="flex items-center justify-between gap-2 text-[13px] border-b border-slate-100 py-1.5">
                  <span className="text-slate-600">{label}</span>
                  <strong className="tabular-nums">{brl(v as number)}</strong>
                </div>
              ))}
              {Object.entries(data.saidas.requisicoesPorTipo).length > 0 && (
                <div className="pt-1">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Requisições por tipo</p>
                  {Object.entries(data.saidas.requisicoesPorTipo).map(([t, v]) => (
                    <div key={t} className="flex justify-between text-[12px] text-slate-600 py-0.5">
                      <span>{REQUISITION_TYPE_META[t as PaymentRequisitionType]?.label || t}</span>
                      <span className="tabular-nums font-bold">{brl(v)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
      {!data && loading && <div className="h-28 rounded-xl bg-slate-100 animate-pulse" aria-hidden="true" />}
    </section>
  );
}
