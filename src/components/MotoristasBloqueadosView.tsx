import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertOctagon, Ban, Camera, CheckCircle2, History, Loader2, Phone, Plus, Search, ShieldAlert, ShieldCheck, Truck, User, X } from 'lucide-react';
import type { Employee } from '../types';
import { getAuthHeaders } from '../lib/serverApi';
import { emitPortalToast } from './ui/GlobalToastViewport';

interface Driver {
  id: string;
  name: string;
  cpf: string;
  phone?: string;
  cnh?: string;
  plates?: string[];
  status: 'LIBERADO' | 'BLOQUEADO' | 'EM_ANALISE';
  categoria?: string;
  reason?: string;
  blockedAt?: string;
  blockedByName?: string;
  avatar?: string;
  history?: { at: string; action: string; actorName?: string; note?: string }[];
}

const STATUS: Record<Driver['status'], { label: string; cls: string }> = {
  BLOQUEADO: { label: 'Bloqueado', cls: 'bg-red-600 text-white' },
  EM_ANALISE: { label: 'Em análise', cls: 'bg-amber-400 text-slate-900' },
  LIBERADO: { label: 'Liberado', cls: 'bg-emerald-600 text-white' },
};
const ACTION_LABEL: Record<string, string> = {
  CADASTRO: 'Cadastro',
  CADASTRO_BLOQUEADO: 'Cadastrado já bloqueado',
  BLOCK: 'Bloqueado',
  UNBLOCK: 'Desbloqueado',
  REVIEW: 'Dados revisados',
  VINCULO_BLOQUEADO: 'Tentativa de usar em frete (barrada)',
  DOCUMENTO: 'Documento anexado',
  HIGHLIGHT: 'Destaque',
  REMOVE_HIGHLIGHT: 'Destaque removido',
};
const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const maskCpf = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 11);
  return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
};

async function api(path: string, init: RequestInit = {}) {
  const r = await fetch(path, { ...init, headers: { ...getAuthHeaders(), 'Content-Type': 'application/json', ...(init.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Não foi possível concluir.');
  return j;
}

function BlockForm({ categorias, onClose, onSaved }: { categorias: string[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: '', cpf: '', phone: '', cnh: '', plates: '', categoria: categorias[0] || '', reason: '', status: 'BLOQUEADO', avatar: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  const photo = (file?: File) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return setErr('Foto acima de 2 MB.');
    const r = new FileReader();
    r.onload = () => set('avatar', String(r.result));
    r.readAsDataURL(file);
  };
  const submit = async () => {
    setBusy(true);
    setErr('');
    try {
      await api('/api/drivers', { method: 'POST', body: JSON.stringify(f) });
      emitPortalToast({ type: 'success', title: f.status === 'BLOQUEADO' ? 'Motorista bloqueado' : 'Motorista cadastrado', message: `${f.name} foi registrado. Fretes com este CPF ou placa serão barrados.` });
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Falha ao salvar.');
    } finally {
      setBusy(false);
    }
  };
  const input = 'w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm';
  return (
    <div className="fixed inset-0 z-[60] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3" onClick={onClose}>
      <div className="w-full max-w-2xl max-h-[94dvh] overflow-y-auto rounded-3xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="px-6 py-5 bg-gradient-to-r from-[#3b0a0a] to-[#7f1d1d] text-white flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-black tracking-[.16em] uppercase text-red-200">Segurança da operação</p>
            <h3 className="text-xl font-black">Bloquear / cadastrar motorista</h3>
            <p className="text-sm text-red-100/80">CPF e placas ficam barrados automaticamente no cadastro dos fretes.</p>
          </div>
          <button type="button" onClick={onClose} className="w-9 h-9 rounded-xl bg-white/15 grid place-items-center" aria-label="Fechar"><X size={18} /></button>
        </div>
        <div className="p-6 grid gap-3 sm:grid-cols-2">
          <label className="sm:col-span-2 flex items-center gap-3">
            <span className="w-16 h-16 rounded-2xl bg-slate-100 overflow-hidden grid place-items-center shrink-0">
              {f.avatar ? <img src={f.avatar} alt="" className="w-full h-full object-cover" /> : <Camera className="text-slate-400" />}
            </span>
            <span className="text-xs text-slate-600"><strong className="block text-sm text-slate-900">Foto do motorista (opcional)</strong>JPG ou PNG até 2 MB<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => photo(e.target.files?.[0])} /></span>
          </label>
          <label className="text-xs font-bold text-slate-600 space-y-1 sm:col-span-2">Nome completo *<input className={input} value={f.name} onChange={(e) => set('name', e.target.value)} /></label>
          <label className="text-xs font-bold text-slate-600 space-y-1">CPF *<input className={input} value={f.cpf} inputMode="numeric" onChange={(e) => set('cpf', maskCpf(e.target.value))} placeholder="000.000.000-00" /></label>
          <label className="text-xs font-bold text-slate-600 space-y-1">Telefone<input className={input} value={f.phone} onChange={(e) => set('phone', e.target.value)} /></label>
          <label className="text-xs font-bold text-slate-600 space-y-1">CNH<input className={input} value={f.cnh} inputMode="numeric" onChange={(e) => set('cnh', e.target.value)} /></label>
          <label className="text-xs font-bold text-slate-600 space-y-1">Placas (separe por vírgula)<input className={input} value={f.plates} onChange={(e) => set('plates', e.target.value.toUpperCase())} placeholder="ABC1D23, XYZ9K88" /></label>
          <label className="text-xs font-bold text-slate-600 space-y-1">Situação *
            <select className={input} value={f.status} onChange={(e) => set('status', e.target.value)}>
              <option value="BLOQUEADO">Bloqueado</option>
              <option value="EM_ANALISE">Em análise</option>
              <option value="LIBERADO">Liberado</option>
            </select>
          </label>
          <label className="text-xs font-bold text-slate-600 space-y-1">Motivo do bloqueio
            <select className={input} value={f.categoria} onChange={(e) => set('categoria', e.target.value)}>
              {categorias.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label className="text-xs font-bold text-slate-600 space-y-1 sm:col-span-2">Relato / justificativa *<textarea className={input} rows={3} value={f.reason} onChange={(e) => set('reason', e.target.value)} placeholder="O que aconteceu, data, frete envolvido, boletim de ocorrência…" /></label>
          {err && <p className="sm:col-span-2 text-sm font-bold text-red-700">{err}</p>}
        </div>
        <div className="px-6 pb-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-slate-300 font-bold text-slate-700">Cancelar</button>
          <button type="button" disabled={busy} onClick={() => void submit()} className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-black inline-flex items-center gap-2 disabled:opacity-60">
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Ban size={16} />} Salvar
          </button>
        </div>
      </div>
    </div>
  );
}

export function MotoristasBloqueadosView(_props: { currentUser: Employee }) {
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [metrics, setMetrics] = useState<Record<string, number>>({});
  const [canManage, setCanManage] = useState(false);
  const [categorias, setCategorias] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'BLOQUEADO' | 'EM_ANALISE' | 'LIBERADO' | 'TODOS'>('BLOQUEADO');
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [openHistory, setOpenHistory] = useState('');
  const [acting, setActing] = useState<{ d: Driver; action: 'BLOCK' | 'UNBLOCK' } | null>(null);
  const [reason, setReason] = useState('');
  const [check, setCheck] = useState({ cpf: '', placa: '' });
  const [checkResult, setCheckResult] = useState<any>(null);

  const load = useCallback(async () => {
    try {
      const j = await api('/api/drivers');
      setDrivers(j.drivers || []);
      setMetrics(j.metrics || {});
      setCanManage(!!j.canManage);
      setCategorias(j.categorias || []);
    } catch (e) {
      emitPortalToast({ type: 'error', message: e instanceof Error ? e.message : 'Falha ao carregar.' });
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const qq = q.trim().toLowerCase();
    const qd = q.replace(/\D/g, '');
    const qp = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return drivers.filter(
      (d) =>
        (filter === 'TODOS' || d.status === filter) &&
        (!qq || d.name.toLowerCase().includes(qq) || (qd.length >= 3 && d.cpf.replace(/\D/g, '').includes(qd)) || (qp.length >= 3 && (d.plates || []).some((p) => p.includes(qp))))
    );
  }, [drivers, q, filter]);

  const doAction = async () => {
    if (!acting) return;
    try {
      await api(`/api/drivers/${acting.d.id}/action`, { method: 'POST', body: JSON.stringify({ action: acting.action, reason, confirm: acting.action === 'UNBLOCK' }) });
      emitPortalToast({ type: 'success', message: acting.action === 'BLOCK' ? `${acting.d.name} bloqueado.` : `${acting.d.name} desbloqueado.` });
      setActing(null);
      setReason('');
      await load();
    } catch (e) {
      emitPortalToast({ type: 'error', message: e instanceof Error ? e.message : 'Falha.' });
    }
  };
  const runCheck = async () => {
    const qs = new URLSearchParams({ cpf: check.cpf, placa: check.placa }).toString();
    try {
      setCheckResult(await api(`/api/drivers/verificar?${qs}`));
    } catch (e) {
      setCheckResult({ error: e instanceof Error ? e.message : 'Falha' });
    }
  };

  return (
    <div className="space-y-4">
      <header style={{ ['--frame-glow' as string]: 'rgba(239,68,68,.35)' }} className="rv-photo-frame rv-frame-truck relative overflow-hidden rounded-3xl p-6 text-white bg-[radial-gradient(circle_at_90%_10%,rgba(239,68,68,.35),transparent_45%),linear-gradient(120deg,#0b0f17,#1c0f14)]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-500/15 border border-red-400/30 text-red-200 text-[11px] font-black uppercase tracking-wider"><ShieldAlert size={13} /> Segurança da operação</span>
            <h1 className="text-3xl font-black tracking-tight mt-2">Motoristas Bloqueados</h1>
            <p className="text-sm text-slate-300 mt-1">CPF e placas desta lista são barrados automaticamente quando alguém tenta usá-los em um frete.</p>
          </div>
          {canManage && (
            <button type="button" onClick={() => setShowForm(true)} className="px-5 py-3 rounded-2xl bg-red-600 hover:bg-red-700 font-black inline-flex items-center gap-2 shadow-lg">
              <Plus size={18} /> Bloquear motorista
            </button>
          )}
        </div>
        <div className="mt-5 grid grid-cols-3 gap-3 max-w-xl">
          {[
            ['Bloqueados', metrics.BLOQUEADO || 0, 'text-red-300'],
            ['Em análise', metrics.EM_ANALISE || 0, 'text-amber-300'],
            ['Liberados', metrics.LIBERADO || 0, 'text-emerald-300'],
          ].map(([l, n, c]) => (
            <div key={l as string} className="rounded-2xl bg-white/5 border border-white/10 px-4 py-3">
              <strong className={`block text-3xl font-black ${c}`}>{n as number}</strong>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{l as string}</span>
            </div>
          ))}
        </div>
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[240px]">
          <p className="text-sm font-extrabold text-slate-900">Consultar antes de contratar</p>
          <p className="text-xs text-slate-500">Digite o CPF e/ou a placa para saber na hora se o motorista está bloqueado.</p>
        </div>
        <input value={check.cpf} onChange={(e) => setCheck((c) => ({ ...c, cpf: maskCpf(e.target.value) }))} placeholder="CPF" className="px-3 py-2.5 rounded-xl border border-slate-300 text-sm w-44" />
        <input value={check.placa} onChange={(e) => setCheck((c) => ({ ...c, placa: e.target.value.toUpperCase() }))} placeholder="Placa" className="px-3 py-2.5 rounded-xl border border-slate-300 text-sm w-32" />
        <button type="button" onClick={() => void runCheck()} className="px-4 py-2.5 rounded-xl bg-slate-900 text-[#FFD400] font-black text-sm inline-flex items-center gap-2"><Search size={15} /> Consultar</button>
        {checkResult && (
          <div className={`basis-full rounded-xl px-4 py-3 text-sm font-bold flex items-start gap-2 ${checkResult.blocked ? 'bg-red-50 border border-red-200 text-red-800' : 'bg-emerald-50 border border-emerald-200 text-emerald-800'}`}>
            {checkResult.blocked ? <AlertOctagon size={18} /> : <ShieldCheck size={18} />}
            {checkResult.blocked
              ? <span>BLOQUEADO: {checkResult.driver.name} · {checkResult.driver.categoria} — {checkResult.driver.reason}</span>
              : checkResult.error ? <span>{checkResult.error}</span> : <span>Nenhum bloqueio encontrado para este CPF/placa.</span>}
          </div>
        )}
      </section>

      <div className="flex flex-wrap gap-2 items-center">
        {(['BLOQUEADO', 'EM_ANALISE', 'LIBERADO', 'TODOS'] as const).map((s) => (
          <button key={s} type="button" onClick={() => setFilter(s)} className={`px-4 py-2 rounded-full text-sm font-bold border ${filter === s ? 'bg-slate-900 text-[#FFD400] border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>
            {s === 'TODOS' ? 'Todos' : STATUS[s].label}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-white min-w-[260px]">
          <Search size={15} className="text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, CPF ou placa" className="flex-1 outline-none text-sm" />
        </label>
      </div>

      {loading ? (
        <div className="p-10 text-center text-slate-500"><Loader2 className="inline animate-spin" /> Carregando…</div>
      ) : visible.length === 0 ? (
        <div className="p-12 text-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-slate-500">
          <ShieldCheck className="mx-auto mb-2 text-emerald-500" size={32} />
          Nenhum motorista nesta lista.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((d) => (
            <article key={d.id} className={`rounded-2xl border bg-white overflow-hidden shadow-[0_10px_26px_-20px_rgba(15,23,42,.5)] ${d.status === 'BLOQUEADO' ? 'border-red-300' : 'border-slate-200'}`}>
              {d.status === 'BLOQUEADO' && <div className="h-1.5 bg-[repeating-linear-gradient(45deg,#dc2626_0_10px,#111827_10px_20px)]" />}
              <div className="p-4 flex gap-3">
                <span className="w-14 h-14 rounded-2xl bg-slate-100 overflow-hidden grid place-items-center shrink-0">
                  {d.avatar ? <img src={d.avatar} alt="" className="w-full h-full object-cover" /> : <User className="text-slate-400" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <strong className="text-[15px] font-black text-slate-900 leading-tight">{d.name}</strong>
                    <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${STATUS[d.status].cls}`}>{STATUS[d.status].label}</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">CPF {d.cpf}{d.cnh ? ` · CNH ${d.cnh}` : ''}</p>
                  <div className="flex flex-wrap gap-1.5 mt-1.5 text-[11px] font-bold text-slate-700">
                    {d.phone && <span className="inline-flex items-center gap-1"><Phone size={11} /> {d.phone}</span>}
                    {(d.plates || []).map((p) => <span key={p} className="inline-flex items-center gap-1 px-1.5 rounded bg-slate-900 text-[#FFD400] font-mono"><Truck size={10} /> {p}</span>)}
                  </div>
                </div>
              </div>
              {d.status === 'BLOQUEADO' && (
                <div className="mx-4 mb-3 rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-900">
                  <p className="font-black">{d.categoria || 'Bloqueado'}</p>
                  {d.reason && <p className="mt-0.5 whitespace-pre-wrap">{d.reason}</p>}
                  <p className="mt-1 text-red-700/80">Bloqueado em {fmt(d.blockedAt)}{d.blockedByName ? ` por ${d.blockedByName}` : ''}</p>
                </div>
              )}
              <div className="px-4 pb-4 flex flex-wrap gap-2">
                <button type="button" onClick={() => setOpenHistory(openHistory === d.id ? '' : d.id)} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 inline-flex items-center gap-1"><History size={13} /> Histórico</button>
                {canManage && d.status !== 'BLOQUEADO' && (
                  <button type="button" onClick={() => { setActing({ d, action: 'BLOCK' }); setReason(''); }} className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-black inline-flex items-center gap-1"><Ban size={13} /> Bloquear</button>
                )}
                {canManage && d.status === 'BLOQUEADO' && (
                  <button type="button" onClick={() => { setActing({ d, action: 'UNBLOCK' }); setReason(''); }} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-black inline-flex items-center gap-1"><CheckCircle2 size={13} /> Desbloquear</button>
                )}
              </div>
              {openHistory === d.id && (
                <ol className="mx-4 mb-4 border-l-2 border-slate-200 pl-3 space-y-2">
                  {[...(d.history || [])].reverse().slice(0, 12).map((h, i) => (
                    <li key={i} className="text-xs">
                      <strong className="text-slate-800">{ACTION_LABEL[h.action] || h.action}</strong>
                      <span className="block text-slate-500">{fmt(h.at)}{h.actorName ? ` · ${h.actorName}` : ''}</span>
                      {h.note && <span className="block text-slate-600">{h.note}</span>}
                    </li>
                  ))}
                  {(d.history || []).length === 0 && <li className="text-xs text-slate-500">Sem registros.</li>}
                </ol>
              )}
            </article>
          ))}
        </div>
      )}

      {showForm && <BlockForm categorias={categorias} onClose={() => setShowForm(false)} onSaved={() => { setShowForm(false); void load(); }} />}
      {acting && (
        <div className="fixed inset-0 z-[60] bg-slate-950/70 flex items-center justify-center p-3" onClick={() => setActing(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-black">{acting.action === 'BLOCK' ? 'Bloquear' : 'Desbloquear'} {acting.d.name}</h3>
            <p className="text-sm text-slate-600">{acting.action === 'BLOCK' ? 'A partir de agora, fretes com este CPF ou placas serão barrados.' : 'O motorista volta a poder ser usado nos fretes.'}</p>
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Justificativa (obrigatória)" className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setActing(null)} className="px-4 py-2 rounded-xl border border-slate-300 font-bold">Cancelar</button>
              <button type="button" disabled={reason.trim().length < 5} onClick={() => void doAction()} className={`px-4 py-2 rounded-xl font-black text-white disabled:opacity-50 ${acting.action === 'BLOCK' ? 'bg-red-600' : 'bg-emerald-600'}`}>Confirmar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
