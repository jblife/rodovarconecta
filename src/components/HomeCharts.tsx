import React, { useMemo, useState } from 'react';
import { BarChart3, Activity, ListChecks, Wallet } from 'lucide-react';
import type { WorkspaceHomeCharts, WorkspaceChartSlice } from '../lib/homeData';
import './HomeCharts.css';

/**
 * Painel de gráficos da página Início.
 * Cores: série única em grafite RODOVAR; comparação diária em azul (criados) e laranja (entregues),
 * par validado para daltonismo. Toda cor vem acompanhada de legenda e números visíveis.
 */
const COLOR_CREATED = '#257de0';
const COLOR_DELIVERED = '#f47230';

type Tip = { x: number; y: number; title: string; lines: string[] } | null;

function useTip() {
  const [tip, setTip] = useState<Tip>(null);
  const show = (e: React.MouseEvent | React.FocusEvent, title: string, lines: string[]) => {
    const host = (e.currentTarget as Element).closest('.hc-card') as HTMLElement | null;
    const r = (e.currentTarget as Element).getBoundingClientRect();
    const h = host?.getBoundingClientRect();
    if (!h) return;
    setTip({ x: r.left - h.left + r.width / 2, y: r.top - h.top, title, lines });
  };
  return { tip, show, hide: () => setTip(null) };
}

function Tooltip({ tip }: { tip: Tip }) {
  if (!tip) return null;
  return (
    <div className="hc-tip" style={{ left: tip.x, top: tip.y }} role="status">
      <strong>{tip.title}</strong>
      {tip.lines.map((l) => <span key={l}>{l}</span>)}
    </div>
  );
}

function CardHead({ icon: Icon, title, subtitle, right }: { icon: typeof BarChart3; title: string; subtitle: string; right?: React.ReactNode }) {
  return (
    <header className="hc-head">
      <span className="hc-head-icon"><Icon size={16} /></span>
      <div className="hc-head-text">
        <h3>{title}</h3>
        <p>{subtitle}</p>
      </div>
      {right}
    </header>
  );
}

/** Barras horizontais de série única (etapas, pendências, pagamentos). */
function HorizontalBars({ data, unit, emptyText }: { data: WorkspaceChartSlice[]; unit: string; emptyText: string }) {
  const { tip, show, hide } = useTip();
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((n, d) => n + d.value, 0);
  if (total === 0) return <p className="hc-empty">{emptyText}</p>;
  return (
    <div className="hc-hbars">
      {data.map((d) => {
        const pct = total ? Math.round((d.value / total) * 100) : 0;
        return (
          <div
            key={d.key}
            className="hc-hbar-row"
            tabIndex={0}
            onMouseEnter={(e) => show(e, d.label, [`${d.value} ${unit}`, `${pct}% do total`])}
            onMouseLeave={hide}
            onFocus={(e) => show(e, d.label, [`${d.value} ${unit}`, `${pct}% do total`])}
            onBlur={hide}
          >
            <span className="hc-hbar-label">{d.label}</span>
            <span className="hc-hbar-track">
              <i style={{ width: d.value ? `${Math.max(3, (d.value / max) * 100)}%` : '0%' }} />
            </span>
            <span className="hc-hbar-value">{d.value}</span>
          </div>
        );
      })}
      <Tooltip tip={tip} />
    </div>
  );
}

/** Colunas agrupadas dos últimos 14 dias (criados x entregues), um eixo só. */
function DailyColumns({ daily }: { daily: WorkspaceHomeCharts['daily'] }) {
  const { tip, show, hide } = useTip();
  const max = Math.max(1, ...daily.map((d) => Math.max(d.created, d.delivered)));
  const niceMax = max <= 4 ? 4 : Math.ceil(max / 4) * 4;
  const ticks = [0, niceMax / 2, niceMax];
  const totals = daily.reduce((acc, d) => ({ created: acc.created + d.created, delivered: acc.delivered + d.delivered }), { created: 0, delivered: 0 });
  const fmtDay = (iso: string) => {
    const [, m, d] = iso.split('-');
    return `${d}/${m}`;
  };
  const weekday = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  return (
    <div className="hc-daily">
      <div className="hc-legend" aria-label="Legenda">
        <span><i style={{ background: COLOR_CREATED }} /> Fretes criados <b>{totals.created}</b></span>
        <span><i style={{ background: COLOR_DELIVERED }} /> Entregas comprovadas <b>{totals.delivered}</b></span>
      </div>
      <div className="hc-plot">
        <div className="hc-yaxis" aria-hidden="true">
          {[...ticks].reverse().map((t) => <span key={t}>{t}</span>)}
        </div>
        <div className="hc-plot-area">
          <div className="hc-grid" aria-hidden="true">
            {ticks.map((t) => <i key={t} style={{ bottom: `${(t / niceMax) * 100}%` }} />)}
          </div>
          <div className="hc-cols">
            {daily.map((d, idx) => {
              const lines = [`Fretes criados: ${d.created}`, `Entregas comprovadas: ${d.delivered}`];
              const isToday = idx === daily.length - 1;
              return (
                <div
                  key={d.dateIso}
                  className={'hc-col-group' + (isToday ? ' is-today' : '')}
                  tabIndex={0}
                  onMouseEnter={(e) => show(e, `${weekday(d.dateIso)}, ${fmtDay(d.dateIso)}${isToday ? ' (hoje)' : ''}`, lines)}
                  onMouseLeave={hide}
                  onFocus={(e) => show(e, `${weekday(d.dateIso)}, ${fmtDay(d.dateIso)}`, lines)}
                  onBlur={hide}
                >
                  <div className="hc-col-bars">
                    <i style={{ height: `${(d.created / niceMax) * 100}%`, background: COLOR_CREATED }} />
                    <i style={{ height: `${(d.delivered / niceMax) * 100}%`, background: COLOR_DELIVERED }} />
                  </div>
                  <span className="hc-col-label">{idx % 2 === daily.length % 2 || isToday ? fmtDay(d.dateIso) : ''}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <Tooltip tip={tip} />
    </div>
  );
}

export function HomeCharts({ charts, loading }: { charts?: WorkspaceHomeCharts | null; loading?: boolean }) {
  const stageTotal = useMemo(() => (charts?.stages || []).reduce((n, s) => n + s.value, 0), [charts]);

  if (loading && !charts) {
    return (
      <section className="hc-grid-layout" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => <div key={i} className="hc-card hc-card--skeleton" />)}
      </section>
    );
  }
  if (!charts) return null;
  const hasFreightData = stageTotal > 0 || charts.daily.some((d) => d.created || d.delivered);

  return (
    <section className="hc-grid-layout" aria-label="Painel de gráficos">
      {hasFreightData && (
        <article className="hc-card hc-card--wide">
          <CardHead icon={Activity} title="Movimento dos últimos 14 dias" subtitle="Fretes criados e entregas comprovadas por dia" />
          <DailyColumns daily={charts.daily} />
        </article>
      )}
      {hasFreightData && (
        <article className="hc-card">
          <CardHead
            icon={BarChart3}
            title="Carteira por etapa"
            subtitle="Fretes visíveis para você, sem cancelados"
            right={<span className="hc-total"><b>{charts.totalActiveFreights}</b> em andamento</span>}
          />
          <HorizontalBars data={charts.stages} unit="frete(s)" emptyText="Nenhum frete na carteira." />
        </article>
      )}
      <article className={charts.payments ? 'hc-card hc-card--wide' : 'hc-card hc-card--full'}>
        <CardHead icon={ListChecks} title="Pendências por tipo" subtitle="Itens abertos na sua Central de Ações" />
        <HorizontalBars data={charts.actionsByType} unit="pendência(s)" emptyText="Nenhuma pendência aberta. Tudo em dia." />
      </article>
      {charts.payments && (
        <article className="hc-card">
          <CardHead icon={Wallet} title="Pagamentos pendentes" subtitle="Adiantamentos e saldos por situação" />
          <HorizontalBars data={charts.payments} unit="pagamento(s)" emptyText="Nenhum pagamento pendente." />
        </article>
      )}
    </section>
  );
}
