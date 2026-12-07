// Financeiro → Registros mensais de pagamento: todos os fretes que o Financeiro confirmou como pagos,
// organizados por mês, com prévia editável e relatórios (PDF com CT-e e canhoto, ou planilha XLSX só texto).
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, CheckSquare, Download, FileSpreadsheet, FileText, Loader2, Paperclip, Search, Square, X } from 'lucide-react';
import type { FreightRecord } from '../../types';
import { useOperationalUnits } from '../../lib/operationalUnits';
import { useCarrierGroups } from '../../lib/carrierGroups';
import { buildXlsx, downloadBlob } from '../../lib/xlsxWriter';
import { buildPaymentReportPdf, type PaymentReportRow } from './paymentReportPdf';

const brl = (v?: number) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** Lê "2026-12-03T…", "03/12/2026" ou "03/12/2026 às 10:20". */
export function parsePaidDate(v?: string): Date | null {
  if (!v) return null;
  const br = /(\d{2})\/(\d{2})\/(\d{4})/.exec(v);
  if (br) return new Date(Number(br[3]), Number(br[2]) - 1, Number(br[1]));
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}
export const isFreightFullyPaid = (f: FreightRecord) => f.status === 'Pago' || f.saldoPago || (f.adiantamentoPago && (f.percentualSaldo === 0 || !f.valorSaldo));
export const freightPaidAt = (f: FreightRecord) =>
  parsePaidDate(f.saldoPagoEm) || parsePaidDate(f.saldoConfirmadoEm) || (f.percentualSaldo === 0 || !f.valorSaldo ? parsePaidDate(f.adiantamentoPagoEm) || parsePaidDate(f.adiantamentoConfirmadoEm) : null);
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const fmt = (d: Date) => d.toLocaleDateString('pt-BR');

type Edits = { title?: string; notes?: string; excluded?: string[]; obs?: Record<string, string> };
const loadEdits = (m: string): Edits => {
  try {
    return JSON.parse(localStorage.getItem(`rodovar:fin-mensal:${m}`) || '{}');
  } catch {
    return {};
  }
};

export function MonthlyPaymentRecords({ freights, currentUserName, onClose }: { freights: FreightRecord[]; currentUserName: string; onClose: () => void }) {
  const { units } = useOperationalUnits(true);
  const { groups } = useCarrierGroups(true);
  const paid = useMemo(() => freights.filter(isFreightFullyPaid).map((f) => ({ f, at: freightPaidAt(f) })).filter((x): x is { f: FreightRecord; at: Date } => !!x.at), [freights]);
  const monthsAvailable = useMemo(() => {
    const s = new Set(paid.map((x) => monthKey(x.at)));
    s.add(monthKey(new Date()));
    return [...s].sort().reverse();
  }, [paid]);
  const [month, setMonth] = useState(monthsAvailable[0]);
  const [unit, setUnit] = useState('');
  const [brand, setBrand] = useState('');
  const [q, setQ] = useState('');
  const [edits, setEdits] = useState<Edits>(() => loadEdits(month));
  const [busy, setBusy] = useState<'' | 'pdf' | 'pdf-text' | 'xlsx'>('');
  const [progress, setProgress] = useState('');

  useEffect(() => setEdits(loadEdits(month)), [month]);
  useEffect(() => {
    localStorage.setItem(`rodovar:fin-mensal:${month}`, JSON.stringify(edits));
  }, [edits, month]);

  const [y, m] = month.split('-').map(Number);
  const periodLabel = `${MONTHS[m - 1]} de ${y}`;
  const title = edits.title ?? `Registro de pagamentos — ${periodLabel}`;
  const excluded = new Set(edits.excluded || []);

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return paid
      .filter((x) => monthKey(x.at) === month)
      .filter((x) => !unit || x.f.unidadeOperacional === unit)
      .filter((x) => !brand || (x.f.empresaMarca || 'RODOVAR') === brand)
      .filter((x) => !t || [x.f.code, x.f.cliente, x.f.origem, x.f.destino, x.f.motoristaNome, x.f.favorecido].join(' ').toLowerCase().includes(t))
      .sort((a, b) => a.at.getTime() - b.at.getTime());
  }, [paid, month, unit, brand, q]);
  const included = rows.filter((x) => !excluded.has(x.f.id));
  const sum = (k: 'valorTotal' | 'valorAdiantamento' | 'valorSaldo') => included.reduce((a, x) => a + (Number(x.f[k]) || 0), 0);
  const withCanhoto = included.filter((x) => x.f.docs?.comprovanteEntrega).length;

  const toggle = (id: string) => setEdits((e) => {
    const s = new Set(e.excluded || []);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    return { ...e, excluded: [...s] };
  });
  const allOn = rows.length > 0 && rows.every((x) => !excluded.has(x.f.id));
  const toggleAll = () => setEdits((e) => ({ ...e, excluded: allOn ? rows.map((x) => x.f.id) : (e.excluded || []).filter((id) => !rows.some((x) => x.f.id === id)) }));
  const reportRows = (): PaymentReportRow[] => included.map((x) => ({ freight: x.f, pagoEm: fmt(x.at), obs: edits.obs?.[x.f.id] || '' }));
  const fileBase = `pagamentos-${month}${unit ? '-' + unit.replace(/[^\w]+/g, '') : ''}`;

  const exportPdf = async (withAttachments: boolean, only?: PaymentReportRow[]) => {
    const list = only || reportRows();
    if (!list.length) return;
    setBusy(withAttachments ? 'pdf' : 'pdf-text');
    setProgress('Preparando…');
    try {
      const { blob, extraPdfs } = await buildPaymentReportPdf({ title: only ? `Relatório de entrega — ${list[0].freight.code}` : title, periodLabel: unit ? `${periodLabel} · ${unit}` : periodLabel, notes: only ? '' : edits.notes || '', rows: list, generatedBy: currentUserName, withAttachments, onProgress: setProgress });
      downloadBlob(blob, only ? `relatorio-entrega-${list[0].freight.code.replace(/[^\w-]+/g, '')}.pdf` : `${fileBase}${withAttachments ? '-com-cte-canhoto' : ''}.pdf`);
      for (const p of extraPdfs) {
        const a = document.createElement('a');
        a.href = p.data;
        a.download = p.name.endsWith('.pdf') ? p.name : `${p.name}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        await new Promise((r) => setTimeout(r, 350));
      }
    } finally {
      setBusy('');
      setProgress('');
    }
  };

  const exportXlsx = () => {
    setBusy('xlsx');
    try {
      const head = ['Protocolo', 'Pago em', 'Cliente', 'Origem', 'Destino', 'Coleta', 'Entrega', 'Entrega confirmada', 'Empresa', 'Unidade', 'Motorista', 'Favorecido', 'Regra', 'Adiantamento', 'Adiant. pago em', 'Saldo', 'Saldo pago em', 'Valor total', 'Valor cobrado do cliente', 'CT-e', 'Canhoto', 'Observação'];
      const data = included.map((x) => {
        const f = x.f;
        return [f.code, fmt(x.at), f.cliente, f.origem, f.destino, f.dataColeta, f.dataEntrega, f.entregaConfirmadaEm || (f.entregaConfirmada ? 'Sim' : ''), f.empresaMarca || 'RODOVAR', f.unidadeOperacional || '', f.motoristaNome || '', f.favorecido, f.regraLabel, f.valorAdiantamento || 0, f.adiantamentoPagoEm || '', f.valorSaldo || 0, f.saldoPagoEm || '', f.valorTotal || 0, f.valorFreteEmpresa ?? '', f.docs?.cte ? 'Anexado' : 'Não', f.docs?.comprovanteEntrega ? 'Anexado' : 'Não', [edits.obs?.[f.id], f.observacoes].filter(Boolean).join(' | ')];
      });
      const totalRow = ['TOTAL', `${included.length} frete(s)`, '', '', '', '', '', '', '', '', '', '', '', sum('valorAdiantamento'), '', sum('valorSaldo'), '', sum('valorTotal'), '', '', '', ''];
      const resumo = [['Relatório', title], ['Período', periodLabel], ['Unidade', unit || 'Todas'], ['Transportadora', brand || 'Todas'], ['Fretes pagos', included.length], ['Total pago', sum('valorTotal')], ['Adiantamentos', sum('valorAdiantamento')], ['Saldos', sum('valorSaldo')], ['Observações', edits.notes || ''], ['Gerado por', currentUserName], ['Gerado em', new Date().toLocaleString('pt-BR')]];
      const blob = buildXlsx([
        { name: 'Pagamentos', rows: [head, ...data, totalRow], moneyCols: [13, 15, 17, 18], widths: [12, 11, 28, 22, 22, 10, 10, 16, 16, 16, 22, 22, 14, 14, 14, 14, 14, 14, 16, 10, 10, 36] },
        { name: 'Resumo', rows: [['Campo', 'Valor'], ...resumo], moneyCols: [1], widths: [18, 60] },
      ]);
      downloadBlob(blob, `${fileBase}.xlsx`);
    } finally {
      setBusy('');
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[140] flex items-stretch justify-center bg-slate-950/60 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Registros mensais de pagamento" onClick={onClose}>
      <div className="flex w-full max-w-6xl flex-col overflow-hidden bg-slate-50 shadow-2xl sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <header className="relative overflow-hidden bg-[#11151C] px-5 py-5 text-white sm:px-7">
          <div className="absolute inset-0 bg-cover bg-center opacity-35" style={{ backgroundImage: "url('/assets/_opt/header-sunset-1600.webp')" }} />
          <div className="absolute inset-0 bg-gradient-to-r from-[#11151C] via-[#11151C]/85 to-transparent" />
          <div className="relative flex items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#FACC15] text-[#11151C]"><CalendarDays size={22} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-black uppercase tracking-[0.18em] text-amber-300">Financeiro</p>
              <h2 className="text-lg font-black sm:text-xl">Registros mensais de pagamento</h2>
              <p className="text-xs font-semibold text-slate-300">Fretes que o Financeiro confirmou como pagos, com relatório de entrega de cada cliente.</p>
            </div>
            <button type="button" aria-label="Fechar" onClick={onClose} className="rounded-xl p-2 hover:bg-white/10"><X size={20} /></button>
          </div>
        </header>

        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <select value={month} onChange={(e) => setMonth(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-black capitalize">
            {monthsAvailable.map((k) => {
              const [yy, mm] = k.split('-').map(Number);
              return <option key={k} value={k}>{MONTHS[mm - 1]} {yy}</option>;
            })}
          </select>
          <select value={unit} onChange={(e) => setUnit(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold">
            <option value="">Todas as unidades</option>
            {units.filter((u) => !u.removida).map((u) => <option key={u.id} value={u.nome}>{u.nome}</option>)}
          </select>
          <select value={brand} onChange={(e) => setBrand(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold">
            <option value="">Todas as transportadoras</option>
            {groups.map((g) => <option key={g.id} value={g.nome}>{g.rotulo || g.nome}</option>)}
          </select>
          <label className="relative min-w-[180px] flex-1">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar protocolo, cliente, motorista…" className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm font-semibold outline-none focus:border-amber-400" />
          </label>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {([['Fretes pagos', String(included.length)], ['Total pago', brl(sum('valorTotal'))], ['Adiantamentos', brl(sum('valorAdiantamento'))], ['Saldos', brl(sum('valorSaldo'))]] as const).map(([l, v]) => (
              <div key={l} className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">{l}</p>
                <p className="mt-1 text-lg font-black text-slate-900">{v}</p>
              </div>
            ))}
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-slate-500">Prévia do relatório (editável)</h3>
            <input value={title} onChange={(e) => setEdits((x) => ({ ...x, title: e.target.value }))} className="mb-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-black outline-none focus:border-amber-400" aria-label="Título do relatório" />
            <textarea value={edits.notes || ''} onChange={(e) => setEdits((x) => ({ ...x, notes: e.target.value }))} rows={2} placeholder="Observações que vão no começo do relatório (opcional)" className="w-full resize-y rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-amber-400" aria-label="Observações do relatório" />
            <p className="mt-1 text-[11px] font-semibold text-slate-400">As edições ficam salvas neste computador para o mês escolhido. {withCanhoto}/{included.length} frete(s) com canhoto.</p>
          </section>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-black uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5"><button type="button" onClick={toggleAll} aria-label={allOn ? 'Tirar todos' : 'Incluir todos'}>{allOn ? <CheckSquare size={16} /> : <Square size={16} />}</button></th>
                    <th className="px-2 py-2.5">Protocolo</th>
                    <th className="px-2 py-2.5">Pago em</th>
                    <th className="px-2 py-2.5">Cliente / rota</th>
                    <th className="px-2 py-2.5">Motorista</th>
                    <th className="px-2 py-2.5 text-right">Valor</th>
                    <th className="px-2 py-2.5">Docs</th>
                    <th className="px-2 py-2.5">Observação no relatório</th>
                    <th className="px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => {
                    const f = x.f;
                    const on = !excluded.has(f.id);
                    return (
                      <tr key={f.id} className={`border-t border-slate-100 ${on ? '' : 'opacity-45'}`}>
                        <td className="px-3 py-2"><button type="button" onClick={() => toggle(f.id)} aria-label={on ? 'Tirar do relatório' : 'Incluir no relatório'}>{on ? <CheckSquare size={16} className="text-emerald-600" /> : <Square size={16} />}</button></td>
                        <td className="px-2 py-2 font-black text-slate-900">{f.code}</td>
                        <td className="px-2 py-2 font-semibold">{fmt(x.at)}</td>
                        <td className="max-w-[220px] px-2 py-2"><p className="truncate font-bold text-slate-800">{f.cliente}</p><p className="truncate text-[11px] text-slate-500">{f.origem} → {f.destino}</p></td>
                        <td className="max-w-[150px] truncate px-2 py-2">{f.motoristaNome || f.favorecido}</td>
                        <td className="px-2 py-2 text-right font-black">{brl(f.valorTotal)}</td>
                        <td className="px-2 py-2">
                          <span className={`mr-1 rounded-md px-1.5 py-0.5 text-[10px] font-black ${f.docs?.cte ? 'bg-sky-50 text-sky-700' : 'bg-slate-100 text-slate-400'}`}>CT-e</span>
                          <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-black ${f.docs?.comprovanteEntrega ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>Canhoto</span>
                        </td>
                        <td className="px-2 py-2"><input value={edits.obs?.[f.id] || ''} onChange={(e) => setEdits((s) => ({ ...s, obs: { ...(s.obs || {}), [f.id]: e.target.value } }))} placeholder="—" className="w-full min-w-[140px] rounded-lg border border-slate-200 px-2 py-1 text-xs outline-none focus:border-amber-400" /></td>
                        <td className="px-2 py-2"><button type="button" disabled={!!busy} onClick={() => void exportPdf(true, [{ freight: f, pagoEm: fmt(x.at), obs: edits.obs?.[f.id] || '' }])} title="Relatório de entrega deste frete (PDF com canhoto e CT-e)" className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-black text-slate-700 hover:bg-slate-50"><FileText size={13} /> Entrega</button></td>
                      </tr>
                    );
                  })}
                  {!rows.length && (
                    <tr><td colSpan={9} className="px-4 py-10 text-center text-sm font-semibold text-slate-400">Nenhum frete pago em {periodLabel}{unit ? ` na unidade ${unit}` : ''}.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <footer className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
          <p className="mr-auto text-xs font-semibold text-slate-500">{busy ? progress || 'Gerando…' : `${included.length} frete(s) no relatório`}</p>
          <button type="button" disabled={!!busy || !included.length} onClick={exportXlsx} className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-black text-emerald-800 hover:bg-emerald-100 disabled:opacity-50">
            {busy === 'xlsx' ? <Loader2 size={15} className="animate-spin" /> : <FileSpreadsheet size={15} />} Somente texto (XLSX)
          </button>
          <button type="button" disabled={!!busy || !included.length} onClick={() => void exportPdf(false)} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-black text-slate-800 hover:bg-slate-50 disabled:opacity-50">
            {busy === 'pdf-text' ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} PDF sem anexos
          </button>
          <button type="button" disabled={!!busy || !included.length} onClick={() => void exportPdf(true)} className="inline-flex items-center gap-2 rounded-xl bg-[#11151C] px-4 py-2.5 text-sm font-black text-white hover:bg-black disabled:opacity-50">
            {busy === 'pdf' ? <Loader2 size={15} className="animate-spin" /> : <Paperclip size={15} className="text-[#FACC15]" />} PDF com CT-e e canhoto
          </button>
        </footer>
      </div>
    </div>,
    document.body
  );
}
