// Financeiro → Contas da unidade: água, luz, telefone, internet, aluguel, orçamento etc. por filial,
// com orçamento do mês e relatórios (XLSX e PDF). Filiais novas aparecem sozinhas.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Building2, CheckCircle2, Download, Eye, FileSpreadsheet, Loader2, Paperclip, Pencil, Plus, Trash2, Undo2, Wallet, X } from 'lucide-react';
import type { Employee } from '../../types';
import { getAuthHeaders } from '../../lib/serverApi';
import { useOperationalUnits } from '../../lib/operationalUnits';
import { buildXlsx, downloadBlob } from '../../lib/xlsxWriter';
import { emitPortalToast } from '../ui/GlobalToastViewport';
import { COMPANY_BRANDS, brandLabel, drawLogo, loadCompanyLogo, normalizeBrand } from '../../lib/companyLogoPdf';

interface Expense {
  id: string;
  unidade: string;
  categoria: string;
  descricao: string;
  fornecedor: string;
  competencia: string;
  vencimento: string;
  valorCentavos: number;
  status: 'PENDENTE' | 'PAGO';
  pagoEm?: string;
  formaPagamento?: string;
  empresa?: string;
  comprovanteNome?: string;
  temComprovante?: boolean;
  criadoPor: string;
  atualizadoPor: string;
}
interface Budget {
  id: string;
  unidade: string;
  competencia: string;
  valorCentavos: number;
}
type Draft = Partial<Expense> & { valorTexto: string; comprovanteDataUrl?: string };

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const DEFAULT_CATS = ['Água', 'Energia (luz)', 'Telefone', 'Internet', 'Aluguel', 'Condomínio', 'Orçamento', 'Manutenção', 'Limpeza', 'Material de escritório', 'Combustível', 'Impostos e taxas', 'Outros'];
const CAT_COLORS: Record<string, string> = {
  Água: '#0ea5e9',
  'Energia (luz)': '#f59e0b',
  Telefone: '#8b5cf6',
  Internet: '#6366f1',
  Aluguel: '#ef4444',
  Condomínio: '#f97316',
  Orçamento: '#10b981',
  Manutenção: '#64748b',
  Limpeza: '#14b8a6',
  'Material de escritório': '#a855f7',
  Combustível: '#dc2626',
  'Impostos e taxas': '#334155',
  Outros: '#94a3b8',
};
const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** "1.234,56", "1234.56" ou "1234" → centavos */
export const parseMoneyToCents = (t: string) => {
  let s = String(t || '').replace(/[^\d,.-]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const fmtDay = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('/') : '—');
const localDay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const field = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-200';
const ascii = (v: unknown) => String(v ?? '').replace(/[^\x09\x0A\x0D\x20-\x7E -ÿ]/g, '');

function readFile(file: File): Promise<string> {
  return new Promise((res, rej) => {
    if (file.size > 3 * 1024 * 1024) return rej(new Error('Arquivo acima de 3 MB.'));
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result || ''));
    fr.onerror = () => rej(new Error('Não foi possível ler o arquivo.'));
    fr.readAsDataURL(file);
  });
}

export function UnitExpensesPanel({ currentUser, onClose }: { currentUser: Employee; onClose: () => void }) {
  const { units } = useOperationalUnits();
  const today = localDay();
  const [month, setMonth] = useState(today.slice(0, 7));
  const year = month.slice(0, 4);
  const [unit, setUnit] = useState('');
  const [list, setList] = useState<Expense[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [cats, setCats] = useState<string[]>(DEFAULT_CATS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [budgetEdit, setBudgetEdit] = useState<{ unidade: string; texto: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/despesas-unidade?de=${year}-01&ate=${year}-12`, { headers: getAuthHeaders() });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || 'Não foi possível carregar as contas.');
      setList(j.despesas || []);
      setBudgets(j.orcamentos || []);
      if (Array.isArray(j.categorias) && j.categorias.length) setCats(j.categorias);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [year]);
  useEffect(() => {
    void load();
  }, [load]);

  // Filiais ativas (novas entram sozinhas) + as que já têm contas lançadas
  const unitNames = useMemo(() => {
    const s = new Set(units.map((u) => u.nome));
    list.forEach((e) => s.add(e.unidade));
    return [...s];
  }, [units, list]);
  const shown = useMemo(
    () => list.filter((e) => e.competencia === month && (!unit || e.unidade === unit)).sort((a, b) => (a.vencimento || '').localeCompare(b.vencimento || '')),
    [list, month, unit]
  );
  const total = shown.reduce((a, e) => a + e.valorCentavos, 0);
  const pago = shown.filter((e) => e.status === 'PAGO').reduce((a, e) => a + e.valorCentavos, 0);
  const atrasadas = shown.filter((e) => e.status === 'PENDENTE' && e.vencimento && e.vencimento < today).length;
  const budgetFor = (u: string, m = month) => budgets.find((b) => b.unidade === u && b.competencia === m)?.valorCentavos || 0;
  const orcamento = unit ? budgetFor(unit) : unitNames.reduce((a, u) => a + budgetFor(u), 0);
  const byCat = useMemo(() => {
    const m = new Map<string, number>();
    shown.forEach((e) => m.set(e.categoria, (m.get(e.categoria) || 0) + e.valorCentavos));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [shown]);

  const call = async (url: string, method: string, body?: unknown) => {
    const r = await fetch(url, { method, credentials: 'include', headers: getAuthHeaders(true), body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error || 'Não foi possível salvar.');
    return j;
  };

  const save = async () => {
    if (!draft) return;
    const valorCentavos = parseMoneyToCents(draft.valorTexto);
    setSaving(true);
    try {
      const body = { ...draft, valorCentavos };
      if (draft.id) await call(`/api/despesas-unidade/${encodeURIComponent(draft.id)}`, 'PUT', body);
      else await call('/api/despesas-unidade', 'POST', body);
      emitPortalToast({ type: 'success', title: draft.id ? 'Conta atualizada' : 'Conta registrada', message: `${draft.categoria} · ${draft.unidade} · ${brl(valorCentavos)}` });
      setDraft(null);
      void load();
    } catch (e) {
      emitPortalToast({ type: 'error', title: 'Contas da unidade', message: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };
  const quick = async (e: Expense, action: 'pay' | 'unpay' | 'delete') => {
    if (action === 'delete' && !window.confirm(`Excluir a conta ${e.categoria} de ${brl(e.valorCentavos)} (${e.unidade})?`)) return;
    setBusyId(e.id);
    try {
      if (action === 'delete') await call(`/api/despesas-unidade/${encodeURIComponent(e.id)}`, 'DELETE');
      else await call(`/api/despesas-unidade/${encodeURIComponent(e.id)}`, 'PUT', { status: action === 'pay' ? 'PAGO' : 'PENDENTE', pagoEm: today });
      void load();
    } catch (err) {
      emitPortalToast({ type: 'error', title: 'Contas da unidade', message: (err as Error).message });
    } finally {
      setBusyId('');
    }
  };
  const viewReceipt = async (e: Expense) => {
    try {
      const j = await call(`/api/despesas-unidade/${encodeURIComponent(e.id)}/comprovante`, 'GET');
      const blob = await (await fetch(j.dataUrl)).blob();
      const url = URL.createObjectURL(blob);
      const w = window.open(url, '_blank', 'noopener');
      if (!w) downloadBlob(blob, j.nome);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      emitPortalToast({ type: 'error', title: 'Comprovante', message: (err as Error).message });
    }
  };
  const saveBudget = async () => {
    if (!budgetEdit) return;
    try {
      await call('/api/despesas-unidade-orcamento', 'PUT', { unidade: budgetEdit.unidade, competencia: month, valorCentavos: parseMoneyToCents(budgetEdit.texto) });
      setBudgetEdit(null);
      void load();
    } catch (e) {
      emitPortalToast({ type: 'error', title: 'Orçamento', message: (e as Error).message });
    }
  };

  // ---------------- Relatórios ----------------
  const reportRows = (scope: 'mes' | 'ano') => list.filter((e) => (scope === 'mes' ? e.competencia === month : e.competencia.startsWith(year)) && (!unit || e.unidade === unit));
  const fileName = (scope: 'mes' | 'ano', ext: string) => `contas-unidade-${scope === 'mes' ? month : year}${unit ? '-' + unit.replace(/[^\w]+/g, '') : ''}.${ext}`;

  const exportXlsx = (scope: 'mes' | 'ano') => {
    const rows = reportRows(scope).sort((a, b) => a.competencia.localeCompare(b.competencia) || a.unidade.localeCompare(b.unidade));
    const head = ['Unidade', 'Competência', 'Categoria', 'Descrição', 'Fornecedor', 'Vencimento', 'Valor', 'Situação', 'Pago em', 'Forma de pagamento', 'Comprovante', 'Lançado por'];
    const widths = [20, 12, 20, 30, 24, 12, 14, 10, 12, 18, 12, 20];
    const toRow = (e: Expense) => [e.unidade, e.competencia.split('-').reverse().join('/'), e.categoria, e.descricao, e.fornecedor, fmtDay(e.vencimento), e.valorCentavos / 100, e.status === 'PAGO' ? 'Pago' : 'Pendente', fmtDay(e.pagoEm), e.formaPagamento || '', e.temComprovante ? 'Sim' : 'Não', e.criadoPor];
    const unitsIn = unit ? [unit] : [...new Set([...unitNames, ...rows.map((e) => e.unidade)])];
    const months = scope === 'mes' ? [month] : Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
    const resumo: (string | number)[][] = [['Unidade', 'Mês', 'Orçamento', 'Total', 'Pago', 'Pendente', 'Saldo do orçamento']];
    for (const u of unitsIn)
      for (const m of months) {
        const r = rows.filter((e) => e.unidade === u && e.competencia === m);
        const b = budgetFor(u, m);
        if (!r.length && !b) continue;
        const t = r.reduce((a, e) => a + e.valorCentavos, 0);
        const p = r.filter((e) => e.status === 'PAGO').reduce((a, e) => a + e.valorCentavos, 0);
        resumo.push([u, `${MONTHS[Number(m.slice(5)) - 1]}/${m.slice(0, 4)}`, b / 100, t / 100, p / 100, (t - p) / 100, b ? (b - t) / 100 : '']);
      }
    const cat: (string | number)[][] = [['Categoria', ...unitsIn, 'Total']];
    for (const c of [...new Set(rows.map((e) => e.categoria))]) {
      const vals = unitsIn.map((u) => rows.filter((e) => e.unidade === u && e.categoria === c).reduce((a, e) => a + e.valorCentavos, 0) / 100);
      cat.push([c, ...vals, vals.reduce((a, v) => a + v, 0)]);
    }
    const blob = buildXlsx([
      { name: 'Resumo', rows: resumo, moneyCols: [2, 3, 4, 5, 6], widths: [22, 16, 16, 16, 16, 16, 20] },
      { name: 'Por categoria', rows: cat, moneyCols: unitsIn.map((_, i) => i + 1).concat(unitsIn.length + 1), widths: [24, ...unitsIn.map(() => 18), 18] },
      { name: 'Todas as contas', rows: [head, ...rows.map(toRow)], moneyCols: [6], widths },
      ...unitsIn.map((u) => ({ name: u, rows: [head, ...rows.filter((e) => e.unidade === u).map(toRow)], moneyCols: [6], widths })),
    ]);
    downloadBlob(blob, fileName(scope, 'xlsx'));
  };

  /** Recibo individual da conta, com a logo da empresa (RODOVAR, VL ou RCK). */
  const receiptPdf = async (e: Expense) => {
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({ unit: 'mm', format: 'a5', orientation: 'landscape' });
    const brand = normalizeBrand(e.empresa);
    const logo = await loadCompanyLogo(brand);
    doc.setFillColor(17, 21, 28);
    doc.rect(0, 0, 210, 26, 'F');
    doc.setFillColor(250, 204, 21);
    doc.rect(0, 26, 210, 1.2, 'F');
    drawLogo(doc, logo, 12, 6, 44, 14);
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(e.status === 'PAGO' ? 'RECIBO DE PAGAMENTO' : 'CONTA A PAGAR', 198, 12, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(ascii(`${brandLabel(brand)} - ${e.unidade}`), 198, 19, { align: 'right' });
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.text(brl(e.valorCentavos), 12, 42);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    const lines: [string, string][] = [
      ['Categoria', e.categoria],
      ['Descricao', e.descricao || '-'],
      ['Fornecedor', e.fornecedor || '-'],
      ['Competencia', `${e.competencia.slice(5)}/${e.competencia.slice(0, 4)}`],
      ['Vencimento', fmtDay(e.vencimento) || '-'],
      ['Situacao', e.status === 'PAGO' ? `Pago em ${fmtDay(e.pagoEm)}` : 'Pendente'],
      ['Forma de pagamento', e.formaPagamento || '-'],
      ['Comprovante anexado', e.temComprovante ? 'Sim' : 'Nao'],
    ];
    let y = 52;
    for (const [k, v] of lines) {
      doc.setTextColor(100, 116, 139);
      doc.text(k, 12, y);
      doc.setTextColor(15, 23, 42);
      doc.text(doc.splitTextToSize(ascii(v), 130)[0] || '', 62, y);
      doc.setDrawColor(241, 245, 249);
      doc.line(12, y + 2, 198, y + 2);
      y += 7.5;
    }
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(ascii(`Registrado por ${e.criadoPor}. Gerado por ${currentUser.name} em ${new Date().toLocaleString('pt-BR')}. ID ${e.id}`), 12, 143);
    downloadBlob(doc.output('blob'), `recibo-${e.categoria.replace(/[^\w]+/g, '-').toLowerCase()}-${e.competencia}-${e.id.slice(-6)}.pdf`);
  };

  const exportPdf = async (scope: 'mes' | 'ano') => {
    const rows = reportRows(scope).sort((a, b) => a.unidade.localeCompare(b.unidade) || a.competencia.localeCompare(b.competencia));
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const brands = [...new Set(rows.map((e) => normalizeBrand(e.empresa)))];
    const headBrand = brands.length === 1 ? brands[0] : 'RODOVAR';
    const logos = Object.fromEntries(await Promise.all(['RODOVAR', 'VL TRANSPORTES', 'RCK FLUX LOG LTDA'].map(async (b) => [b, await loadCompanyLogo(b)] as const)));
    const period = scope === 'mes' ? `${MONTHS[Number(month.slice(5)) - 1]} de ${year}` : `Ano de ${year}`;
    const X = [16, 32, 70, 134, 156, 194];
    const WCOL = [15, 36, 62, 20, 36, 30];
    let y = 0;
    const head = () => {
      doc.setFillColor(17, 21, 28);
      doc.rect(0, 0, 210, 22, 'F');
      doc.setFillColor(250, 204, 21);
      doc.rect(0, 22, 210, 1, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      const lw = drawLogo(doc, logos[headBrand], 14, 5, 34, 12);
      const tx = 14 + (lw ? lw + 4 : 0);
      doc.setTextColor(255, 255, 255);
      doc.text(ascii(`Contas da unidade - ${brands.length === 1 ? brandLabel(headBrand) : 'RODOVAR, VL e RCK'}`), tx, 10);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.text(ascii(`${period}${unit ? ' - ' + unit : ' - todas as unidades'}`), tx, 16);
      doc.setTextColor(15, 23, 42);
      y = 32;
    };
    head();
    const unitsIn = unit ? [unit] : [...new Set(rows.map((e) => e.unidade))];
    if (!unitsIn.length) {
      doc.setFontSize(10);
      doc.text('Nenhuma conta lancada no periodo.', 14, y);
    }
    for (const u of unitsIn) {
      const r = rows.filter((e) => e.unidade === u);
      if (y > 250) {
        doc.addPage();
        head();
      }
      const t = r.reduce((a, e) => a + e.valorCentavos, 0);
      const p = r.filter((e) => e.status === 'PAGO').reduce((a, e) => a + e.valorCentavos, 0);
      const b = scope === 'mes' ? budgetFor(u) : 0;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text(ascii(u), 14, y);
      const ub = [...new Set(r.map((e) => normalizeBrand(e.empresa)))];
      if (brands.length > 1) {
        let bx = 14 + doc.getTextWidth(ascii(u)) + 4;
        for (const b of ub) bx += drawLogo(doc, logos[b], bx, y - 4.2, 14, 5) + 2;
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.text(ascii(`Total ${brl(t)} - Pago ${brl(p)} - Pendente ${brl(t - p)}${b ? ` - Orcamento ${brl(b)}` : ''}`), 196, y, { align: 'right' });
      y += 4;
      doc.setFillColor(241, 245, 249);
      doc.rect(14, y, 182, 6, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      ['Mes', 'Categoria', 'Descricao / fornecedor', 'Vencimento', 'Situacao', 'Valor'].forEach((h, i) => doc.text(h, X[i], y + 4.2, i === 5 ? { align: 'right' } : undefined));
      doc.setFont('helvetica', 'normal');
      y += 6;
      for (const e of r) {
        if (y > 280) {
          doc.addPage();
          head();
        }
        const vals = [`${e.competencia.slice(5)}/${e.competencia.slice(2, 4)}`, e.categoria, [e.descricao, e.fornecedor].filter(Boolean).join(' - '), fmtDay(e.vencimento), e.status === 'PAGO' ? `Pago ${fmtDay(e.pagoEm)}` : 'Pendente', brl(e.valorCentavos)];
        vals.forEach((v, i) => doc.text(doc.splitTextToSize(ascii(v), WCOL[i])[0] || '', X[i], y + 4, i === 5 ? { align: 'right' } : undefined));
        doc.setDrawColor(241, 245, 249);
        doc.line(14, y + 5.6, 196, y + 5.6);
        y += 5.8;
      }
      y += 8;
    }
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(ascii(`Gerado por ${currentUser.name} em ${new Date().toLocaleString('pt-BR')}`), 14, 290);
      doc.text(`${i}/${pages}`, 196, 290, { align: 'right' });
    }
    downloadBlob(doc.output('blob'), fileName(scope, 'pdf'));
  };

  const pct = orcamento ? Math.min(100, Math.round((total / orcamento) * 100)) : 0;
  const newDraft = (): Draft => ({ unidade: unit || unitNames[0] || '', categoria: 'Água', descricao: '', fornecedor: '', competencia: month, vencimento: '', valorTexto: '', status: 'PENDENTE', formaPagamento: 'PIX', empresa: 'RODOVAR' });

  return createPortal(
    <div className="fixed inset-0 z-[140] flex items-stretch justify-center bg-slate-950/60 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Contas da unidade" onClick={onClose}>
      <div className="flex w-full max-w-6xl flex-col overflow-hidden bg-slate-50 shadow-2xl sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <header className="relative overflow-hidden bg-[#11151C] px-5 py-5 text-white sm:px-7">
          <div className="absolute inset-0 bg-cover bg-center opacity-35" style={{ backgroundImage: "url('/assets/_opt/aistudio/DSC00410_9423424f-1600.webp')" }} />
          <div className="absolute inset-0 bg-gradient-to-r from-[#11151C] via-[#11151C]/85 to-transparent" />
          <div className="relative flex items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#FACC15] text-[#11151C]">
              <Building2 size={22} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-black uppercase tracking-[0.18em] text-amber-300">Financeiro</p>
              <h2 className="text-lg font-black sm:text-xl">Contas da unidade</h2>
              <p className="text-xs font-semibold text-slate-300">Água, luz, telefone, internet, aluguel, orçamento e outras contas de cada filial.</p>
            </div>
            <button type="button" aria-label="Fechar" onClick={onClose} className="rounded-xl p-2 hover:bg-white/10">
              <X size={20} />
            </button>
          </div>
        </header>

        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-black" aria-label="Mês" />
          <div className="flex flex-wrap gap-1.5">
            {['', ...unitNames].map((u) => (
              <button
                key={u || 'all'}
                type="button"
                aria-pressed={unit === u}
                onClick={() => setUnit(u)}
                className={`rounded-xl px-3 py-2 text-xs font-black transition ${unit === u ? 'bg-[#11151C] text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
              >
                {u || 'Todas as unidades'}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setDraft(newDraft())} className="ml-auto inline-flex items-center gap-2 rounded-xl bg-[#FACC15] px-4 py-2.5 text-sm font-black text-[#11151C] hover:bg-[#FFD400]">
            <Plus size={16} /> Lançar conta
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700">{error}</p>}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
              <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Total do mês</p>
              <p className="mt-1 text-lg font-black">{brl(total)}</p>
              <p className="text-[11px] font-semibold text-slate-400">{shown.length} conta(s)</p>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5 shadow-sm">
              <p className="text-[10px] font-black uppercase tracking-wider text-emerald-700">Pago</p>
              <p className="mt-1 text-lg font-black text-emerald-800">{brl(pago)}</p>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-3.5 shadow-sm">
              <p className="text-[10px] font-black uppercase tracking-wider text-amber-700">Pendente</p>
              <p className="mt-1 text-lg font-black text-amber-800">{brl(total - pago)}</p>
              {atrasadas > 0 && <p className="text-[11px] font-black text-rose-600">{atrasadas} vencida(s)</p>}
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Orçamento</p>
                {unit && (
                  <button type="button" onClick={() => setBudgetEdit({ unidade: unit, texto: budgetFor(unit) ? (budgetFor(unit) / 100).toFixed(2).replace('.', ',') : '' })} className="text-[11px] font-black text-sky-700 hover:underline">
                    Definir
                  </button>
                )}
              </div>
              <p className="mt-1 text-lg font-black">{orcamento ? brl(orcamento) : '—'}</p>
              {orcamento > 0 && (
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <span className={`block h-full rounded-full ${total > orcamento ? 'bg-rose-500' : pct > 85 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
                </div>
              )}
              {!unit && <p className="text-[11px] font-semibold text-slate-400">Escolha uma unidade para definir</p>}
            </div>
          </div>
          {budgetEdit && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-sky-200 bg-sky-50 p-3">
              <span className="text-xs font-black text-sky-900">
                Orçamento de {budgetEdit.unidade} em {MONTHS[Number(month.slice(5)) - 1]}:
              </span>
              <input autoFocus value={budgetEdit.texto} onChange={(e) => setBudgetEdit({ ...budgetEdit, texto: e.target.value })} placeholder="0,00" className="w-36 rounded-xl border border-sky-200 px-3 py-1.5 text-sm font-bold" />
              <button type="button" onClick={() => void saveBudget()} className="rounded-xl bg-sky-700 px-3 py-1.5 text-xs font-black text-white">
                Salvar
              </button>
              <button type="button" onClick={() => setBudgetEdit(null)} className="rounded-xl px-3 py-1.5 text-xs font-bold text-sky-800">
                Cancelar
              </button>
            </div>
          )}

          {byCat.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="mb-3 text-xs font-black uppercase tracking-wider text-slate-500">Por categoria</h3>
              <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
                {byCat.map(([c, v]) => (
                  <span key={c} title={`${c}: ${brl(v)}`} style={{ width: `${(v / total) * 100}%`, background: CAT_COLORS[c] || '#94a3b8' }} />
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
                {byCat.map(([c, v]) => (
                  <span key={c} className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    <i className="h-2.5 w-2.5 rounded-full" style={{ background: CAT_COLORS[c] || '#94a3b8' }} />
                    {c} <b className="text-slate-900">{brl(v)}</b>
                  </span>
                ))}
              </div>
            </section>
          )}

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-black uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Categoria</th>
                    <th className="px-2 py-2.5">Unidade</th>
                    <th className="px-2 py-2.5">Descrição / fornecedor</th>
                    <th className="px-2 py-2.5">Vencimento</th>
                    <th className="px-2 py-2.5 text-right">Valor</th>
                    <th className="px-2 py-2.5">Situação</th>
                    <th className="px-2 py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        <Loader2 size={18} className="mx-auto animate-spin" />
                      </td>
                    </tr>
                  )}
                  {!loading &&
                    shown.map((e) => {
                      const late = e.status === 'PENDENTE' && !!e.vencimento && e.vencimento < today;
                      return (
                        <tr key={e.id} className="border-t border-slate-100">
                          <td className="px-3 py-2">
                            <span className="inline-flex items-center gap-1.5 font-black text-slate-800">
                              <i className="h-2.5 w-2.5 rounded-full" style={{ background: CAT_COLORS[e.categoria] || '#94a3b8' }} />
                              {e.categoria}
                            </span>
                          </td>
                          <td className="px-2 py-2 font-semibold">{e.unidade}</td>
                          <td className="max-w-[240px] px-2 py-2">
                            <p className="truncate font-bold text-slate-800">{e.descricao || '—'}</p>
                            <p className="truncate text-[11px] text-slate-500">{e.fornecedor}</p>
                          </td>
                          <td className={`px-2 py-2 font-semibold ${late ? 'text-rose-600' : ''}`}>
                            {fmtDay(e.vencimento)}
                            {late ? ' · vencida' : ''}
                          </td>
                          <td className="px-2 py-2 text-right font-black">{brl(e.valorCentavos)}</td>
                          <td className="px-2 py-2">
                            {e.status === 'PAGO' ? (
                              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-black text-emerald-700">Pago {fmtDay(e.pagoEm)}</span>
                            ) : (
                              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-black text-amber-700">Pendente</span>
                            )}
                          </td>
                          <td className="px-2 py-2">
                            <div className="flex justify-end gap-1">
                              <button type="button" title={`Recibo em PDF com a logo ${brandLabel(e.empresa)}`} onClick={() => void receiptPdf(e)} className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50">
                                <Download size={14} />
                              </button>
                              {e.temComprovante && (
                                <button type="button" title="Ver comprovante" onClick={() => void viewReceipt(e)} className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50">
                                  <Eye size={14} />
                                </button>
                              )}
                              {e.status === 'PENDENTE' ? (
                                <button type="button" title="Marcar como paga" disabled={busyId === e.id} onClick={() => void quick(e, 'pay')} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1.5 text-[11px] font-black text-white hover:bg-emerald-700">
                                  <CheckCircle2 size={13} /> Paga
                                </button>
                              ) : (
                                <button type="button" title="Voltar para pendente" disabled={busyId === e.id} onClick={() => void quick(e, 'unpay')} className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50">
                                  <Undo2 size={14} />
                                </button>
                              )}
                              <button type="button" title="Editar" onClick={() => setDraft({ ...e, valorTexto: (e.valorCentavos / 100).toFixed(2).replace('.', ',') })} className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50">
                                <Pencil size={14} />
                              </button>
                              <button type="button" title="Excluir" disabled={busyId === e.id} onClick={() => void quick(e, 'delete')} className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50">
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  {!loading && !shown.length && (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-sm font-semibold text-slate-400">
                        Nenhuma conta lançada neste mês{unit ? ` para ${unit}` : ''}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <footer className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
          <p className="mr-auto flex items-center gap-1.5 text-xs font-semibold text-slate-500">
            <Wallet size={14} /> Relatórios {unit ? `de ${unit}` : 'de todas as unidades'}
          </p>
          <button type="button" onClick={() => exportXlsx('mes')} className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-black text-emerald-800 hover:bg-emerald-100">
            <FileSpreadsheet size={14} /> XLSX do mês
          </button>
          <button type="button" onClick={() => exportXlsx('ano')} className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-black text-emerald-800 hover:bg-emerald-100">
            <FileSpreadsheet size={14} /> XLSX do ano
          </button>
          <button type="button" onClick={() => void exportPdf('mes')} className="inline-flex items-center gap-2 rounded-xl bg-[#11151C] px-3.5 py-2 text-xs font-black text-white hover:bg-black">
            <Download size={14} /> PDF do mês
          </button>
          <button type="button" onClick={() => void exportPdf('ano')} className="inline-flex items-center gap-2 rounded-xl bg-[#11151C] px-3.5 py-2 text-xs font-black text-white hover:bg-black">
            <Download size={14} /> PDF do ano
          </button>
        </footer>
      </div>

      {draft && (
        <div
          className="fixed inset-0 z-[150] grid place-items-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={(ev) => {
            ev.stopPropagation();
            if (!saving) setDraft(null);
          }}
        >
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl" onClick={(ev) => ev.stopPropagation()}>
            <header className="flex items-center gap-3 bg-[#11151C] px-5 py-4 text-white">
              <Building2 size={20} className="text-[#FACC15]" />
              <h3 className="flex-1 text-base font-black">{draft.id ? 'Editar conta' : 'Lançar conta da unidade'}</h3>
              <button type="button" aria-label="Fechar" onClick={() => setDraft(null)} className="rounded-lg p-1 hover:bg-white/10">
                <X size={18} />
              </button>
            </header>
            <div className="grid gap-3 p-5 sm:grid-cols-2">
              <label className="text-xs font-bold text-slate-600">
                Unidade *
                <select className={field} value={draft.unidade} onChange={(e) => setDraft({ ...draft, unidade: e.target.value })}>
                  {unitNames.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-bold text-slate-600">
                Categoria *
                <select className={field} value={draft.categoria} onChange={(e) => setDraft({ ...draft, categoria: e.target.value })}>
                  {cats.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-bold text-slate-600 sm:col-span-2">
                Descrição
                <input className={field} value={draft.descricao || ''} maxLength={160} onChange={(e) => setDraft({ ...draft, descricao: e.target.value })} placeholder="Ex.: Conta de luz do galpão" />
              </label>
              <label className="text-xs font-bold text-slate-600 sm:col-span-2">
                Fornecedor
                <input className={field} value={draft.fornecedor || ''} maxLength={120} onChange={(e) => setDraft({ ...draft, fornecedor: e.target.value })} placeholder="Ex.: Coelba, Embasa, Vivo" />
              </label>
              <label className="text-xs font-bold text-slate-600">
                Mês de competência *
                <input type="month" className={field} value={draft.competencia || ''} onChange={(e) => setDraft({ ...draft, competencia: e.target.value })} />
              </label>
              <label className="text-xs font-bold text-slate-600">
                Vencimento
                <input type="date" className={field} value={draft.vencimento || ''} onChange={(e) => setDraft({ ...draft, vencimento: e.target.value })} />
              </label>
              <label className="text-xs font-bold text-slate-600">
                Valor (R$) *
                <input inputMode="decimal" className={field} value={draft.valorTexto} onChange={(e) => setDraft({ ...draft, valorTexto: e.target.value })} placeholder="0,00" />
              </label>
              <label className="text-xs font-bold text-slate-600">
                Empresa (logo do recibo)
                <select className={field} value={normalizeBrand(draft.empresa)} onChange={(e) => setDraft({ ...draft, empresa: e.target.value })}>
                  {COMPANY_BRANDS.map((b) => (
                    <option key={b.value} value={b.value}>{b.label}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-bold text-slate-600">
                Forma de pagamento
                <select className={field} value={draft.formaPagamento || ''} onChange={(e) => setDraft({ ...draft, formaPagamento: e.target.value })}>
                  {['PIX', 'Boleto', 'Débito automático', 'Transferência', 'Cartão', 'Dinheiro'].map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-bold text-slate-600">
                Situação
                <select className={field} value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as Expense['status'] })}>
                  <option value="PENDENTE">Pendente</option>
                  <option value="PAGO">Paga</option>
                </select>
              </label>
              {draft.status === 'PAGO' && (
                <label className="text-xs font-bold text-slate-600">
                  Pago em
                  <input type="date" className={field} value={draft.pagoEm || today} onChange={(e) => setDraft({ ...draft, pagoEm: e.target.value })} />
                </label>
              )}
              <div className="text-xs font-bold text-slate-600 sm:col-span-2">
                Comprovante / boleto (PDF ou foto, até 3 MB)
                <div className="mt-1 flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-black hover:bg-slate-50">
                    <Paperclip size={14} /> {draft.comprovanteDataUrl || draft.temComprovante ? 'Trocar arquivo' : 'Anexar'}
                    <input
                      type="file"
                      accept="application/pdf,image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        try {
                          const data = await readFile(f);
                          setDraft((d) => (d ? { ...d, comprovanteDataUrl: data, comprovanteNome: f.name } : d));
                        } catch (err) {
                          emitPortalToast({ type: 'error', title: 'Comprovante', message: (err as Error).message });
                        }
                      }}
                    />
                  </label>
                  {(draft.comprovanteDataUrl || draft.temComprovante) && (
                    <>
                      <span className="truncate text-[11px] text-slate-500">{draft.comprovanteNome || 'comprovante'}</span>
                      <button type="button" aria-label="Remover comprovante" onClick={() => setDraft({ ...draft, comprovanteDataUrl: '', temComprovante: false, comprovanteNome: '' })} className="text-rose-600">
                        <X size={14} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
            <footer className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4">
              <button type="button" onClick={() => setDraft(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold">
                Cancelar
              </button>
              <button type="button" disabled={saving} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-xl bg-[#11151C] px-4 py-2 text-sm font-black text-white">
                {saving && <Loader2 size={14} className="animate-spin" />} Salvar
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
