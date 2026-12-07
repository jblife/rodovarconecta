// Administração → Armazenamento: quanto o sistema ocupa no disco, por área, maiores arquivos e crescimento.
import React, { useCallback, useEffect, useState } from 'react';
import { Database, HardDrive, Loader2, RefreshCw, TrendingUp } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';

interface Report {
  geradoEmIso: string;
  totalBytes: number;
  totalArquivos: number;
  categorias: { id: string; nome: string; bytes: number; arquivos: number }[];
  maiores: { nome: string; area: string; bytes: number }[];
  disco: { livreBytes: number; totalBytes: number } | null;
  historico: { dia: string; bytes: number }[];
}

export const fmtBytes = (b: number) => {
  if (b < 1024) return `${b} B`;
  const u = ['KB', 'MB', 'GB', 'TB'];
  let v = b / 1024;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString('pt-BR', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${u[i]}`;
};

const COLORS = ['#0f172a', '#c49a00', '#2563eb', '#059669', '#7c3aed', '#dc2626', '#0891b2', '#ea580c', '#64748b', '#db2777', '#65a30d', '#475569', '#a16207'];

export function AdminStoragePanel() {
  const [r, setR] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async (force = false) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/armazenamento${force ? '?atualizar=1' : ''}`, { headers: getAuthHeaders() });
      const d = await res.json();
      if (!res.ok) throw Error(d.error || 'Não foi possível medir o armazenamento.');
      setR(d);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (!r) return <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">{error || <><Loader2 className="inline w-4 h-4 animate-spin" /> Medindo os arquivos do sistema…</>}</div>;

  const usedPct = r.disco ? Math.round(((r.disco.totalBytes - r.disco.livreBytes) / r.disco.totalBytes) * 100) : null;
  const hist = r.historico;
  const first = hist[0]?.bytes || r.totalBytes;
  const growth = r.totalBytes - first;
  const maxH = Math.max(1, ...hist.map((h) => h.bytes));

  return (
    <div className="space-y-4">
      <section className="rv-photo-frame rv-frame-sunset relative overflow-hidden rounded-3xl bg-[radial-gradient(circle_at_100%_0%,rgba(255,212,0,.18),transparent_45%),linear-gradient(120deg,#07090c,#151b24)] p-5 text-white">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-12 h-12 rounded-2xl bg-[#FFD400] text-slate-950 flex items-center justify-center"><HardDrive className="w-6 h-6" /></span>
            <div>
              <p className="text-[11px] font-black uppercase tracking-[0.18em] text-[#FFD400]">Unidade de armazenamento</p>
              <p className="text-3xl font-black tabular-nums">{fmtBytes(r.totalBytes)}</p>
              <p className="text-xs text-slate-400">{r.totalArquivos.toLocaleString('pt-BR')} arquivos · medido {new Date(r.geradoEmIso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</p>
            </div>
          </div>
          <button type="button" disabled={busy} onClick={() => void load(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-bold hover:bg-white/15 disabled:opacity-50"><RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} /> Medir agora</button>
        </div>
        <div className="mt-4 h-3 w-full overflow-hidden rounded-full bg-white/10 flex">
          {r.categorias.map((c, i) => <span key={c.id} title={`${c.nome}: ${fmtBytes(c.bytes)}`} style={{ width: `${(c.bytes / Math.max(1, r.totalBytes)) * 100}%`, background: i === 0 ? '#FFD400' : COLORS[i % COLORS.length] }} />)}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
            <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400">Disco do servidor</span>
            {r.disco ? <><strong className="block text-lg">{fmtBytes(r.disco.livreBytes)} livres</strong><span className="text-xs text-slate-400">{usedPct}% usado de {fmtBytes(r.disco.totalBytes)}</span></> : <strong className="block text-lg">—</strong>}
          </div>
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
            <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400">Crescimento ({hist.length} dia{hist.length === 1 ? '' : 's'})</span>
            <strong className="block text-lg">{growth >= 0 ? '+' : '−'}{fmtBytes(Math.abs(growth))}</strong>
            <span className="text-xs text-slate-400">desde {hist[0] ? hist[0].dia.split('-').reverse().join('/') : 'hoje'}</span>
          </div>
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
            <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400">Situação</span>
            <strong className={`block text-lg ${usedPct !== null && usedPct > 90 ? 'text-red-400' : usedPct !== null && usedPct > 75 ? 'text-amber-300' : 'text-emerald-400'}`}>{usedPct === null ? 'Sem leitura do disco' : usedPct > 90 ? 'Disco quase cheio' : usedPct > 75 ? 'Atenção ao espaço' : 'Espaço saudável'}</strong>
            <span className="text-xs text-slate-400">Backups ocupam {fmtBytes(r.categorias.find((c) => c.id === 'backups')?.bytes || 0)}</span>
          </div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="rounded-2xl border border-slate-200 bg-white p-4">
          <h3 className="mb-3 text-[11px] font-black uppercase tracking-[0.14em] text-slate-500 flex items-center gap-1.5"><Database className="w-3.5 h-3.5" /> Por área do sistema</h3>
          <ul className="space-y-2.5">
            {r.categorias.map((c, i) => (
              <li key={c.id}>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 font-bold text-slate-800"><i className="w-2.5 h-2.5 rounded-full" style={{ background: i === 0 ? '#c49a00' : COLORS[i % COLORS.length] }} />{c.nome}</span>
                  <span className="tabular-nums text-slate-600"><b className="text-slate-900">{fmtBytes(c.bytes)}</b> · {c.arquivos.toLocaleString('pt-BR')} arq.</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-slate-100 overflow-hidden"><span className="block h-full rounded-full" style={{ width: `${Math.max(1, (c.bytes / Math.max(1, r.totalBytes)) * 100)}%`, background: i === 0 ? '#c49a00' : COLORS[i % COLORS.length] }} /></div>
              </li>
            ))}
          </ul>
        </section>
        <div className="space-y-4">
          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-[11px] font-black uppercase tracking-[0.14em] text-slate-500 flex items-center gap-1.5"><TrendingUp className="w-3.5 h-3.5" /> Crescimento diário</h3>
            {hist.length < 2 ? <p className="text-xs text-slate-500">O gráfico aparece a partir do segundo dia de medição.</p> : (
              <div className="flex items-end gap-1 h-28">
                {hist.slice(-30).map((h) => <span key={h.dia} title={`${h.dia.split('-').reverse().join('/')}: ${fmtBytes(h.bytes)}`} className="flex-1 rounded-t bg-slate-800 hover:bg-[#c49a00]" style={{ height: `${Math.max(4, (h.bytes / maxH) * 100)}%` }} />)}
              </div>
            )}
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-[11px] font-black uppercase tracking-[0.14em] text-slate-500">Maiores arquivos</h3>
            <ul className="divide-y divide-slate-100 text-xs">
              {r.maiores.map((f) => (
                <li key={f.area + f.nome} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="min-w-0"><b className="block truncate text-slate-800" title={f.nome}>{f.nome.split('/').pop()}</b><span className="text-slate-500">{f.area}</span></span>
                  <span className="tabular-nums font-bold text-slate-900 shrink-0">{fmtBytes(f.bytes)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
