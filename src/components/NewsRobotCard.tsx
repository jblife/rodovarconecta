import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Newspaper, RefreshCw } from 'lucide-react';
import { getAuthHeaders } from '../lib/serverApi';

interface Status {
  enabled: boolean;
  intervalHours: number;
  perRun: number;
  lastRunIso: string | null;
  lastResult: { published: string[]; checked: number; errors: string[] } | null;
  sources: { name: string; url: string; kind: string }[];
}

/** Administração › Radar RODOVAR (robô que publica notícias da estrada no Mural). */
export function NewsRobotCard() {
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    const r = await fetch('/api/noticias/robo', { headers: getAuthHeaders() }).catch(() => null);
    if (r?.ok) setSt(await r.json());
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const save = async (patch: Partial<Status>) => {
    await fetch('/api/noticias/robo', { method: 'PUT', headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
    await load();
  };
  const runNow = async () => {
    setBusy(true);
    setMsg('');
    try {
      const r = await fetch('/api/noticias/robo/executar', { method: 'POST', headers: getAuthHeaders() });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Falha ao buscar notícias.');
      const n = j.result?.published?.length || 0;
      setMsg(n ? `${n} notícia(s) nova(s) publicada(s) no Mural.` : 'Nenhuma notícia nova relevante agora.');
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Falha.');
    } finally {
      setBusy(false);
    }
  };
  if (!st) return null;
  const sources = [...new Set(st.sources.map((s) => s.name))];
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#0f172a] text-[#FFD400] grid place-items-center shrink-0"><Newspaper size={18} /></span>
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-extrabold text-slate-900">Radar RODOVAR · notícias automáticas no Mural</h3>
          <p className="text-xs text-slate-500">
            Lê sites de referência (sem API) e publica notícias de diesel, gasolina, caminhoneiros, rodovias e clima, com foto e link da fonte.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
          <input type="checkbox" checked={st.enabled} onChange={(e) => void save({ enabled: e.target.checked })} className="w-4 h-4 accent-emerald-600" /> Ligado
        </label>
      </div>
      <div className="flex flex-wrap items-end gap-3 text-xs">
        <label className="font-bold text-slate-600 space-y-1">
          <span className="block">Buscar a cada</span>
          <select value={st.intervalHours} onChange={(e) => void save({ intervalHours: Number(e.target.value) })} className="px-2 py-1.5 rounded-lg border border-slate-300">
            {[1, 2, 3, 6, 12, 24].map((h) => <option key={h} value={h}>{h} h</option>)}
          </select>
        </label>
        <label className="font-bold text-slate-600 space-y-1">
          <span className="block">Publicar por vez</span>
          <select value={st.perRun} onChange={(e) => void save({ perRun: Number(e.target.value) })} className="px-2 py-1.5 rounded-lg border border-slate-300">
            {[1, 2, 3, 4, 6].map((n) => <option key={n} value={n}>até {n}</option>)}
          </select>
        </label>
        <button type="button" disabled={busy} onClick={() => void runNow()} className="ml-auto px-4 py-2 rounded-xl bg-[#FFD400] border border-[#E9BE00] font-black text-slate-950 inline-flex items-center gap-1.5 disabled:opacity-60">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Buscar notícias agora
        </button>
      </div>
      <p className="text-[11px] text-slate-500">
        Última busca: {st.lastRunIso ? new Date(st.lastRunIso).toLocaleString('pt-BR') : 'ainda não executada'}
        {st.lastResult ? ` · ${st.lastResult.checked} notícias lidas · ${st.lastResult.published.length} publicadas` : ''}
      </p>
      {msg && <p className="text-xs font-semibold text-emerald-700">{msg}</p>}
      <p className="text-[11px] text-slate-500"><strong>Fontes:</strong> {sources.join(' · ')}</p>
    </section>
  );
}
