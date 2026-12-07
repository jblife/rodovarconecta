import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlarmClock,
  AlertTriangle,
  ArrowRight,
  Ban,
  Bell,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck2,
  FileText,
  FileX2,
  Filter,
  Loader2,
  Monitor,
  Pin,
  Plus,
  RefreshCw,
  StickyNote,
  Trash2,
  Truck,
  Wallet,
  Wrench,
} from 'lucide-react';
import type { Employee } from '../types';
import { getAuthHeaders } from '../lib/serverApi';
import { emitPortalToast } from './ui/GlobalToastViewport';

interface Occ {
  id: string;
  freightId: string;
  protocol: string;
  cliente: string;
  rota: string;
  motorista: string;
  placa: string;
  titulo: string;
  descricao: string;
  gravidade: 'BAIXA' | 'MEDIA' | 'IMPEDITIVA';
  criadaEm: string;
  criadaPor: string;
  resolvidaEm: string;
  resolvidaPor: string;
  tratativa: string;
}
interface Data {
  gerente: { nome: string; cargo: string; setor: string; unidade: string };
  unidades?: string[];
  unidade?: string;
  kpis: Record<string, number>;
  oficina?: { key: string; placa: string; modelo: string; motorista: string; status: 'QUEBRADO' | 'MANUTENCAO' | 'PARADO'; label: string; protocol: string }[];
  ocorrencias: Occ[];
  resolvidasRecentes: Occ[];
  notas: { id: string; text: string; color: string; pinned: boolean; updatedAtIso: string }[];
  lembretes: { id: string; text: string; dueIso: string; done: boolean }[];
  checklist: { date: string; itens: { key: string; label: string; feitoEm: string }[] };
}

const SEV: Record<Occ['gravidade'], { label: string; cls: string; bar: string }> = {
  IMPEDITIVA: { label: 'Impeditiva', cls: 'bg-red-600 text-white', bar: 'bg-red-600' },
  MEDIA: { label: 'Média', cls: 'bg-amber-400 text-slate-900', bar: 'bg-amber-400' },
  BAIXA: { label: 'Baixa', cls: 'bg-sky-100 text-sky-800', bar: 'bg-sky-400' },
};
const NOTE_COLORS: Record<string, string> = { amarelo: 'bg-[#fff7c2] border-[#f5d94a]', azul: 'bg-sky-50 border-sky-300', verde: 'bg-emerald-50 border-emerald-300', rosa: 'bg-pink-50 border-pink-300' };

async function api(path: string, init: RequestInit = {}) {
  const r = await fetch(path, { ...init, headers: { ...getAuthHeaders(), 'Content-Type': 'application/json', ...(init.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Não foi possível concluir.');
  return j;
}
const go = (section: string, recordId?: string) => window.dispatchEvent(new CustomEvent('rodovar:workspace-navigate', { detail: { section, ...(recordId ? { recordId } : {}) } }));
const SHOP_TONE: Record<string, string> = { QUEBRADO: 'bg-red-100 text-red-800', MANUTENCAO: 'bg-amber-100 text-amber-900', PARADO: 'bg-slate-200 text-slate-700' };
const greeting = () => {
  const h = Number(new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia', hour: '2-digit', hour12: false }).format(new Date()));
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
};

export function EscritorioGerenteView({ currentUser }: { currentUser: Employee }) {
  const [d, setD] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'abertas' | 'resolvidas'>('abertas');
  const [treating, setTreating] = useState<string>('');
  const [nota, setNota] = useState('');
  const [busy, setBusy] = useState(false);
  const [newNote, setNewNote] = useState({ text: '', color: 'amarelo' });
  const [newRem, setNewRem] = useState({ text: '', due: '' });
  const [now, setNow] = useState(new Date());
  const [unidade, setUnidade] = useState('');

  const load = useCallback(async () => {
    try {
      setD(await api(`/api/escritorio${unidade ? `?unidade=${encodeURIComponent(unidade)}` : ''}`));
    } catch (e) {
      emitPortalToast({ type: 'error', message: e instanceof Error ? e.message : 'Falha ao carregar.' });
    } finally {
      setLoading(false);
    }
  }, [unidade]);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => document.visibilityState === 'visible' && void load(), 30_000);
    const c = window.setInterval(() => setNow(new Date()), 30_000);
    return () => {
      window.clearInterval(t);
      window.clearInterval(c);
    };
  }, [load]);

  const resolve = async (o: Occ) => {
    setBusy(true);
    try {
      await api(`/api/meus-fretes/${encodeURIComponent(o.freightId)}/occurrences/${encodeURIComponent(o.id)}/resolve`, { method: 'POST', body: JSON.stringify({ nota }) });
      emitPortalToast({ type: 'success', title: 'Ocorrência resolvida', message: `${o.protocol}: ${o.titulo}` });
      setTreating('');
      setNota('');
      await load();
    } catch (e) {
      emitPortalToast({ type: 'error', message: e instanceof Error ? e.message : 'Falha.' });
    } finally {
      setBusy(false);
    }
  };
  const saveNote = async () => {
    if (!newNote.text.trim()) return;
    const j = await api('/api/escritorio/notas', { method: 'POST', body: JSON.stringify(newNote) });
    setD((p) => (p ? { ...p, notas: j.notas } : p));
    setNewNote({ text: '', color: newNote.color });
  };
  const togglePin = async (n: Data['notas'][number]) => {
    const j = await api('/api/escritorio/notas', { method: 'POST', body: JSON.stringify({ ...n, pinned: !n.pinned }) });
    setD((p) => (p ? { ...p, notas: j.notas } : p));
  };
  const delNote = async (id: string) => {
    const j = await api(`/api/escritorio/notas/${id}`, { method: 'DELETE' });
    setD((p) => (p ? { ...p, notas: j.notas } : p));
  };
  const addRem = async () => {
    if (!newRem.text.trim() || !newRem.due) return emitPortalToast({ type: 'error', message: 'Informe o lembrete e a data/hora.' });
    await api('/api/escritorio/lembretes', { method: 'POST', body: JSON.stringify({ text: newRem.text, dueIso: new Date(newRem.due).toISOString() }) });
    setNewRem({ text: '', due: '' });
    await load();
  };
  const toggleRem = async (id: string, done: boolean) => {
    await api(`/api/escritorio/lembretes/${id}`, { method: 'PATCH', body: JSON.stringify({ done }) });
    await load();
  };
  const delRem = async (id: string) => {
    await api(`/api/escritorio/lembretes/${id}`, { method: 'DELETE' });
    await load();
  };
  const toggleCheck = async (key: string, done: boolean) => {
    setD((p) => (p ? { ...p, checklist: { ...p.checklist, itens: p.checklist.itens.map((i) => (i.key === key ? { ...i, feitoEm: done ? '…' : '' } : i)) } } : p));
    await api('/api/escritorio/checklist', { method: 'PUT', body: JSON.stringify({ key, done }) });
    await load();
  };

  const notes = useMemo(() => [...(d?.notas || [])].sort((a, b) => Number(b.pinned) - Number(a.pinned)), [d?.notas]);
  if (loading && !d) return <div className="p-10 text-center text-slate-500"><Loader2 className="inline animate-spin" /> Abrindo seu escritório…</div>;
  if (!d) return null;
  const k = d.kpis;
  const first = (d.gerente.nome || currentUser.name).split(' ')[0];
  const doneCount = d.checklist.itens.filter((i) => i.feitoEm).length;
  const list = tab === 'abertas' ? d.ocorrencias : d.resolvidasRecentes;

  return (
    <div className="space-y-4">
      {/* Boas-vindas */}
      <header className="rv-photo-frame rv-frame-highway relative overflow-hidden rounded-3xl text-white bg-[radial-gradient(circle_at_100%_0%,rgba(255,212,0,.16),transparent_40%),linear-gradient(120deg,#070b14,#111b2e_60%,#1a2740)] shadow-[0_24px_50px_-24px_rgba(7,11,20,.8)]">
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#FFD400] via-[#FFD400]/70 to-transparent" aria-hidden="true" />
        <div className="relative grid gap-5 p-6 sm:p-7 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FFD400]/15 text-[#FFD400] text-[11px] font-black uppercase tracking-wider"><Building2 size={13} /> Escritório do Gerente</span>
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight mt-3">{greeting()}, {first}!</h1>
            <p className="text-sm text-slate-300 mt-1">
              {d.gerente.cargo || 'Gerência'}{d.gerente.setor ? ` · ${d.gerente.setor}` : ''}{d.gerente.unidade ? ` · Unidade ${d.gerente.unidade}` : ''}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {k.ocorrenciasAbertas === 0 ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-400/15 text-emerald-300 text-[13px] font-bold"><CheckCircle2 size={15} /> Nenhuma ocorrência aberta</span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-500/15 text-red-200 text-[13px] font-bold"><AlertTriangle size={15} /> {k.ocorrenciasAbertas} ocorrência(s) para tratar{k.impeditivas ? ` · ${k.impeditivas} impeditiva(s)` : ''}</span>
              )}
              {!!k.atrasados && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400/15 text-amber-200 text-[13px] font-bold"><Clock size={15} /> {k.atrasados} frete(s) com entrega atrasada</span>
              )}
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.07] text-slate-200 text-[13px] font-bold"><Truck size={15} /> {k.emTransporte} em transporte</span>
            </div>
          </div>
          <div className="rounded-2xl bg-white/[0.06] border border-white/10 backdrop-blur px-5 py-4 min-w-[220px] lg:text-right">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Agora · Salvador</span>
            <strong className="block text-5xl font-black text-[#FFD400] tabular-nums leading-none mt-1">{now.toLocaleTimeString('pt-BR', { timeZone: 'America/Bahia', hour: '2-digit', minute: '2-digit' })}</strong>
            <span className="block text-[13px] text-slate-300 mt-1.5 capitalize">{now.toLocaleDateString('pt-BR', { timeZone: 'America/Bahia', weekday: 'long', day: '2-digit', month: 'long' })}</span>
            <div className="mt-3 pt-3 border-t border-white/10 flex flex-wrap lg:justify-end gap-1.5">
              {(d.unidades?.length || 0) > 1 && (
                <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 text-xs font-bold">
                  <Filter size={12} />
                  <select aria-label="Filtrar por unidade" value={unidade} onChange={(e) => setUnidade(e.target.value)} className="bg-transparent outline-none text-white [&>option]:text-slate-900">
                    <option value="">Todas as unidades</option>
                    {d.unidades!.map((un) => <option key={un} value={un}>{un}</option>)}
                  </select>
                </label>
              )}
              <button type="button" onClick={() => void load()} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold inline-flex items-center gap-1"><RefreshCw size={12} /> Atualizar</button>
            </div>
          </div>
        </div>
      </header>

      {/* Indicadores */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2.5">
        {[
          ['Em transporte', k.emTransporte, 'text-emerald-600', Truck, 'fretes_ativos'],
          ['Aguard. coleta', k.aguardandoColeta, 'text-amber-600', Clock, 'fretes_ativos'],
          ['Em preparação', k.emPreparacao, 'text-sky-600', ClipboardCheck, 'fretes_ativos'],
          ['Coletas hoje', k.coletasHoje, 'text-slate-800', CalendarClock, 'fretes_ativos'],
          ['Entregas hoje', k.entregasPrevistasHoje, 'text-slate-800', CheckCircle2, 'fretes_ativos'],
          ['Atrasados', k.atrasados, k.atrasados ? 'text-red-600' : 'text-slate-800', AlertTriangle, 'fretes_ativos'],
          ['Autorizações', k.autorizacoesPendentes, 'text-violet-600', Bell, 'autorizacoes_coleta'],
          ['Requisições', k.requisicoesAbertas, 'text-orange-600', Wallet, 'solicitacoes'],
        ].map(([label, n, cls, Icon, target]: any) => (
          <button key={label} type="button" onClick={() => go(target)} className="min-w-0 rounded-2xl bg-white border border-slate-200 p-3 text-left hover:border-[#e9be00] hover:shadow-md transition">
            <Icon size={16} className="text-slate-400" />
            <strong className={`block text-2xl font-black mt-1 tabular-nums ${cls}`}>{n}</strong>
            <span className="block text-[11px] font-bold uppercase leading-tight tracking-wide text-slate-500 [overflow-wrap:anywhere]">{label}</span>
          </button>
        ))}
      </div>

      {/* Fluxo, documentos, canhotos, oficina e pagamentos (só quantidades) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2.5">
        {[
          ['Entregues 48h', k.entregues48h ?? 0, 'text-emerald-700', CheckCircle2, 'fretes_ativos', k.entreguesHoje ? `${k.entreguesHoje} hoje` : ''],
          ['Aguard. emissão', k.aguardandoEmissao ?? 0, k.emissaoMais1h ? 'text-red-600' : 'text-violet-700', FileCheck2, 'emissao_documentos', k.emissaoMais1h ? `${k.emissaoMais1h} há +1h` : ''],
          ['Baixas CT-e / MDF-e', k.baixasPendentes ?? 0, k.baixasPendentes ? 'text-amber-700' : 'text-slate-800', FileX2, 'emissao_documentos', ''],
          ['Canhotos a conferir', k.canhotosAConferir ?? 0, k.canhotosAConferir ? 'text-amber-700' : 'text-slate-800', ClipboardCheck, 'fretes_ativos', ''],
          ['Veículos na oficina', k.veiculosOficina ?? 0, k.veiculosOficina ? 'text-red-600' : 'text-slate-800', Wrench, 'painel_tv', ''],
          ['Adiant. a pagar', k.adiantamentosAPagar ?? 0, 'text-slate-800', Wallet, 'financeiro', ''],
          ['Saldos a pagar', k.saldosAPagar ?? 0, 'text-slate-800', Wallet, 'financeiro', ''],
          ['Viagens consolidadas', k.viagensAtivas ?? 0, 'text-[#B8860B]', Truck, 'fretes_ativos', k.viagensEntregasRestantes ? `${k.viagensEntregasRestantes} entrega(s) restantes` : ''],
        ].map(([label, n, cls, Icon, target, hint]: any) => (
          <button key={label} type="button" onClick={() => go(target)} className="min-w-0 rounded-2xl bg-white border border-slate-200 p-3 text-left hover:border-[#e9be00] hover:shadow-md transition">
            <Icon size={16} className="text-slate-400" />
            <strong className={`block text-2xl font-black mt-1 tabular-nums ${cls}`}>{n}</strong>
            <span className="block text-[11px] font-bold uppercase leading-tight tracking-wide text-slate-500 [overflow-wrap:anywhere]">{label}</span>
            {hint && <span className="block text-[10px] font-bold text-red-600 mt-0.5">{hint}</span>}
          </button>
        ))}
      </div>


      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        {/* Ocorrências */}
        <section className="rounded-3xl bg-white border border-slate-200 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="text-lg font-black text-slate-900 flex items-center gap-2"><AlertTriangle size={18} className="text-red-500" /> Ocorrências para tratar</h2>
            <div className="inline-flex rounded-xl border border-slate-200 p-0.5">
              {(['abertas', 'resolvidas'] as const).map((t) => (
                <button key={t} type="button" onClick={() => setTab(t)} className={`px-3 py-1.5 rounded-lg text-xs font-black ${tab === t ? 'bg-slate-900 text-[#FFD400]' : 'text-slate-600'}`}>
                  {t === 'abertas' ? `Abertas (${d.ocorrencias.length})` : 'Resolvidas recentes'}
                </button>
              ))}
            </div>
          </div>
          {list.length === 0 ? (
            <div className="py-12 text-center text-slate-500"><CheckCircle2 className="mx-auto mb-2 text-emerald-500" size={34} />{tab === 'abertas' ? 'Nenhuma ocorrência aberta. O Monitoramento avisa aqui quando houver problema.' : 'Nada resolvido recentemente.'}</div>
          ) : (
            <ul className="space-y-2.5 max-h-[640px] overflow-y-auto pr-1">
              {list.map((o) => (
                <li key={o.id} className="relative rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 pl-5 overflow-hidden">
                  <span className={`absolute left-0 top-0 bottom-0 w-1.5 ${SEV[o.gravidade].bar}`} />
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-black text-slate-500">{o.protocol} · {o.cliente}</p>
                      <p className="text-[15px] font-black text-slate-900">{o.titulo}</p>
                    </div>
                    <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${SEV[o.gravidade].cls}`}>{SEV[o.gravidade].label}</span>
                  </div>
                  {o.descricao && <p className="text-[13px] text-slate-700 mt-1 whitespace-pre-wrap">{o.descricao}</p>}
                  <p className="text-[11px] text-slate-500 mt-1.5 flex flex-wrap gap-x-3">
                    <span>{o.rota}</span>
                    {o.motorista && <span><Truck size={11} className="inline" /> {o.motorista}{o.placa ? ` · ${o.placa}` : ''}</span>}
                    <span>Aberta {o.criadaEm} por {o.criadaPor}</span>
                  </p>
                  {o.resolvidaEm && (
                    <p className="mt-1.5 text-[12px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1">
                      Resolvida {o.resolvidaEm} por {o.resolvidaPor}{o.tratativa ? ` — ${o.tratativa}` : ''}
                    </p>
                  )}
                  {tab === 'abertas' && (
                    treating === o.id ? (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        <input autoFocus value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Como foi tratado? (opcional)" className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                        <button type="button" disabled={busy} onClick={() => void resolve(o)} className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black inline-flex items-center gap-1 disabled:opacity-60"><CheckCircle2 size={14} /> Marcar resolvida</button>
                        <button type="button" onClick={() => setTreating('')} className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold">Cancelar</button>
                      </div>
                    ) : (
                      <div className="mt-2.5 flex gap-2">
                        <button type="button" onClick={() => { setTreating(o.id); setNota(''); }} className="px-3 py-1.5 rounded-lg bg-slate-900 text-[#FFD400] text-xs font-black">Tratar</button>
                        <button type="button" onClick={() => go('fretes_ativos', o.freightId)} className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold inline-flex items-center gap-1">Ver frete <ArrowRight size={12} /></button>
                      </div>
                    )
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-4">
          {/* Oficina: veículos quebrados, em manutenção ou parados (mesma regra do Painel TV) */}
          <section className="rounded-3xl bg-white border border-slate-200 p-4">
            <h2 className="text-base font-black text-slate-900 flex items-center gap-2 mb-2"><Wrench size={17} className="text-red-500" /> Veículos parados / na oficina</h2>
            {(d.oficina || []).length === 0 ? (
              <p className="text-xs text-slate-500">Nenhum veículo parado. Quebras e manutenções marcadas na Frota, no Painel TV ou em ocorrências aparecem aqui.</p>
            ) : (
              <ul className="space-y-1.5 max-h-56 overflow-y-auto">
                {d.oficina!.map((v) => (
                  <li key={v.key} className="flex items-center gap-2 rounded-xl border border-slate-200 px-2.5 py-2">
                    <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${SHOP_TONE[v.status] || SHOP_TONE.PARADO}`}>{v.label}</span>
                    <span className="flex-1 min-w-0 text-[12px] text-slate-800 truncate">
                      <b className="font-mono">{v.placa || '—'}</b>{v.modelo ? ` · ${v.modelo}` : ''}{v.motorista ? ` · ${v.motorista}` : ''}
                    </span>
                    {v.protocol && <span className="text-[11px] font-black text-[#B8860B]">{v.protocol}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Lembretes */}
          <section className="rounded-3xl bg-white border border-slate-200 p-4">
            <h2 className="text-base font-black text-slate-900 flex items-center gap-2 mb-2"><AlarmClock size={17} className="text-violet-600" /> Lembretes</h2>
            <div className="flex flex-wrap gap-2 mb-2">
              <input value={newRem.text} onChange={(e) => setNewRem((r) => ({ ...r, text: e.target.value }))} placeholder="Ex.: Ligar para o cliente BRF" className="flex-1 min-w-[160px] px-3 py-2 rounded-xl border border-slate-300 text-sm" />
              <input type="datetime-local" value={newRem.due} onChange={(e) => setNewRem((r) => ({ ...r, due: e.target.value }))} className="px-2 py-2 rounded-xl border border-slate-300 text-sm" />
              <button type="button" onClick={() => void addRem()} className="px-3 py-2 rounded-xl bg-violet-600 text-white text-xs font-black inline-flex items-center gap-1"><Plus size={14} /> Adicionar</button>
            </div>
            <ul className="space-y-1.5 max-h-60 overflow-y-auto">
              {d.lembretes.length === 0 && <li className="text-xs text-slate-500">Nenhum lembrete. Você recebe um aviso no sino na hora marcada.</li>}
              {d.lembretes.map((r) => {
                const late = !r.done && Date.parse(r.dueIso) < Date.now();
                return (
                  <li key={r.id} className={`flex items-center gap-2 rounded-xl px-2.5 py-2 border ${r.done ? 'bg-slate-50 border-slate-100 opacity-60' : late ? 'bg-red-50 border-red-200' : 'bg-white border-slate-200'}`}>
                    <input type="checkbox" checked={r.done} onChange={(e) => void toggleRem(r.id, e.target.checked)} className="w-4 h-4 accent-violet-600" />
                    <span className={`flex-1 text-sm ${r.done ? 'line-through' : ''}`}>{r.text}</span>
                    <span className={`text-[11px] font-bold ${late ? 'text-red-600' : 'text-slate-500'}`}>{new Date(r.dueIso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                    <button type="button" onClick={() => void delRem(r.id)} aria-label="Excluir lembrete" className="text-slate-400 hover:text-red-600"><Trash2 size={14} /></button>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Checklist do galpão */}
          <section className="rounded-3xl bg-white border border-slate-200 p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-base font-black text-slate-900 flex items-center gap-2"><ClipboardCheck size={17} className="text-emerald-600" /> Checklist do galpão · hoje</h2>
              <span className="text-xs font-black text-slate-600">{doneCount}/{d.checklist.itens.length}</span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden mb-2"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${d.checklist.itens.length ? (doneCount / d.checklist.itens.length) * 100 : 0}%` }} /></div>
            <ul className="space-y-1">
              {d.checklist.itens.map((i) => (
                <li key={i.key}>
                  <label className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 cursor-pointer">
                    <input type="checkbox" checked={!!i.feitoEm} onChange={(e) => void toggleCheck(i.key, e.target.checked)} className="w-4 h-4 accent-emerald-600" />
                    <span className={`flex-1 text-[13px] ${i.feitoEm ? 'text-slate-400 line-through' : 'text-slate-800'}`}>{i.label}</span>
                    {i.feitoEm && <span className="text-[11px] font-bold text-emerald-700">{i.feitoEm}</span>}
                  </label>
                </li>
              ))}
            </ul>
          </section>

          {/* Atalhos */}
          <section className="rounded-3xl bg-slate-900 text-white p-4">
            <h2 className="text-sm font-black uppercase tracking-wider text-[#FFD400] mb-2">Atalhos da gerência</h2>
            <div className="grid grid-cols-2 gap-2">
              {[
                ['Fretes Ativos', 'fretes_ativos', Truck],
                ['Painel TV', 'painel_tv', Monitor],
                ['Motoristas bloqueados', 'motoristas_bloqueados', Ban],
                ['Clientes', 'clientes', Building2],
                ['Autorizações de coleta', 'autorizacoes_coleta', Bell],
                ['Requisições', 'solicitacoes', FileText],
              ].map(([l, s, I]: any) => (
                <button key={s} type="button" onClick={() => go(s)} className="flex items-center gap-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 px-3 py-2.5 text-left text-xs font-bold">
                  <I size={15} className="text-[#FFD400]" /> {l}
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* Anotações */}
      <section className="rounded-3xl bg-white border border-slate-200 p-4 sm:p-5">
        <h2 className="text-lg font-black text-slate-900 flex items-center gap-2 mb-3"><StickyNote size={18} className="text-[#c49a00]" /> Anotações</h2>
        <div className="flex flex-wrap gap-2 mb-3">
          <textarea value={newNote.text} onChange={(e) => setNewNote((n) => ({ ...n, text: e.target.value }))} rows={2} placeholder="Escreva uma anotação (turno, combinados com clientes, pendências da equipe…)" className="flex-1 min-w-[240px] px-3 py-2 rounded-xl border border-slate-300 text-sm" />
          <div className="flex flex-col gap-2">
            <div className="flex gap-1">
              {Object.keys(NOTE_COLORS).map((c) => (
                <button key={c} type="button" onClick={() => setNewNote((n) => ({ ...n, color: c }))} aria-label={`Cor ${c}`} className={`w-7 h-7 rounded-lg border-2 ${NOTE_COLORS[c]} ${newNote.color === c ? 'ring-2 ring-slate-900' : ''}`} />
              ))}
            </div>
            <button type="button" onClick={() => void saveNote()} className="px-3 py-2 rounded-xl bg-[#FFD400] border border-[#E9BE00] text-xs font-black inline-flex items-center justify-center gap-1"><Plus size={14} /> Salvar nota</button>
          </div>
        </div>
        {notes.length === 0 ? (
          <p className="text-sm text-slate-500">Suas anotações ficam salvas aqui, só você vê.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {notes.map((n) => (
              <div key={n.id} className={`relative rounded-2xl border-2 p-3 shadow-[0_8px_18px_-14px_rgba(0,0,0,.5)] ${NOTE_COLORS[n.color] || NOTE_COLORS.amarelo}`}>
                <p className="text-sm text-slate-800 whitespace-pre-wrap pr-10">{n.text}</p>
                <p className="text-[10px] text-slate-500 mt-2">{new Date(n.updatedAtIso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</p>
                <div className="absolute top-2 right-2 flex gap-1">
                  <button type="button" onClick={() => void togglePin(n)} aria-label="Fixar" className={n.pinned ? 'text-slate-900' : 'text-slate-400'}><Pin size={14} /></button>
                  <button type="button" onClick={() => void delNote(n.id)} aria-label="Excluir" className="text-slate-400 hover:text-red-600"><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
