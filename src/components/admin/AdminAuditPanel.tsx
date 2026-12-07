// Administração → Auditoria inteligente: tudo o que é feito no sistema, acertos e erros,
// alertas automáticos de falhas repetidas e dica clara de como corrigir.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Clock3, Lightbulb, Loader2, Monitor, RefreshCw, Search, Server, ShieldAlert, Users, XCircle } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';
import { subscribeRealtime } from '../../lib/realtimeEvents';

interface Ev { id: string; em: string; origem: 'SERVIDOR' | 'TELA'; metodo: string; rota: string; modulo: string; acao: string; status: number; ok: boolean; ms: number; usuarioNome?: string; perfil?: string; ip?: string; erro?: string; dica?: string }
interface Alert { id: string; em: string; titulo: string; detalhe: string; dica: string; contagem: number; ultimaEm: string; resolvido: boolean; resolvidoPor?: string }
interface Resumo { total: number; acertos: number; erros: number; taxaAcerto: number; errosServidor: number; errosTela: number; pessoas: number; tempoMedioMs: number; porModulo: { nome: string; total: number; erros: number }[]; porUsuario: { nome: string; total: number; erros: number }[]; problemas: { titulo: string; dica: string; contagem: number; ultimaEm: string; status: number; modulo: string }[]; porHora: { hora: number; total: number; erros: number }[] }

const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const diaBr = (d: string) => d.split('-').reverse().join('/');

export function AdminAuditPanel() {
  const [dia, setDia] = useState('');
  const [dias, setDias] = useState<string[]>([]);
  const [filtro, setFiltro] = useState<'todos' | 'erros' | 'acertos'>('todos');
  const [modulo, setModulo] = useState('');
  const [q, setQ] = useState('');
  const [data, setData] = useState<{ resumo: Resumo; eventos: Ev[]; alertas: Alert[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string>('');

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const p = new URLSearchParams({ filtro, ...(dia ? { dia } : {}), ...(modulo ? { modulo } : {}), ...(q.trim() ? { q: q.trim() } : {}) });
      const r = await fetch(`/api/admin/auditoria?${p}`, { headers: getAuthHeaders() });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Não foi possível carregar a auditoria.');
      setData(d);
      setDias(d.dias);
      if (!dia) setDia(d.dia);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [dia, filtro, modulo, q]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), q ? 300 : 0);
    return () => window.clearTimeout(t);
  }, [load]);
  // Atualiza sozinho quando chega aviso em tempo real e a cada 30 s
  useEffect(() => {
    const off = subscribeRealtime('notificacao', () => void load());
    const t = window.setInterval(() => document.visibilityState === 'visible' && void load(), 30_000);
    return () => {
      off();
      window.clearInterval(t);
    };
  }, [load]);

  const resolve = async (id: string) => {
    const r = await fetch(`/api/admin/auditoria/alertas/${id}/resolver`, { method: 'POST', headers: getAuthHeaders(), body: '{}' });
    if (r.ok) void load();
  };

  const s = data?.resumo;
  const abertos = useMemo(() => (data?.alertas || []).filter((a) => !a.resolvido), [data]);
  const maxH = Math.max(1, ...(s?.porHora || []).map((h) => h.total));

  if (!data || !s) return <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">{error || <><Loader2 className="inline w-4 h-4 animate-spin" /> Carregando auditoria…</>}</div>;

  const tiles = [
    { label: 'Ações registradas', value: s.total.toLocaleString('pt-BR'), icon: Activity, tone: '#0f172a' },
    { label: 'Taxa de acerto', value: `${s.taxaAcerto.toLocaleString('pt-BR')}%`, icon: CheckCircle2, tone: s.taxaAcerto >= 97 ? '#059669' : s.taxaAcerto >= 90 ? '#d97706' : '#dc2626' },
    { label: 'Erros', value: s.erros.toLocaleString('pt-BR'), icon: XCircle, tone: '#dc2626', sub: `${s.errosServidor} no servidor · ${s.errosTela} nas telas` },
    { label: 'Pessoas ativas', value: String(s.pessoas), icon: Users, tone: '#2563eb' },
    { label: 'Tempo médio', value: `${s.tempoMedioMs} ms`, icon: Clock3, tone: '#7c3aed' },
  ];

  return (
    <div className="space-y-4">
      <section className="rv-photo-frame rv-frame-sunset relative overflow-hidden rounded-3xl bg-[radial-gradient(circle_at_100%_0%,rgba(255,212,0,.18),transparent_45%),linear-gradient(120deg,#07090c,#151b24)] p-5 text-white">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-12 h-12 rounded-2xl bg-[#FFD400] text-slate-950 flex items-center justify-center"><ShieldAlert className="w-6 h-6" /></span>
            <div>
              <p className="text-[11px] font-black uppercase tracking-[0.18em] text-[#FFD400]">Auditoria inteligente</p>
              <p className="text-xl font-black">Tudo o que foi feito em {diaBr(dia || '')}</p>
              <p className="text-xs text-slate-400">Cada ação de cada pessoa, com resultado. Erros repetidos viram alerta e o administrador é avisado.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <select value={dia} onChange={(e) => setDia(e.target.value)} className="rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-xs font-bold text-white [&>option]:text-slate-900" aria-label="Dia">
              {dias.map((d) => <option key={d} value={d}>{diaBr(d)}</option>)}
            </select>
            <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-bold hover:bg-white/15"><RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} /> Atualizar</button>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-5">
          {tiles.map((t) => (
            <div key={t.label} className="rounded-2xl bg-white/5 border border-white/10 p-3">
              <span className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-slate-400">{t.label}<t.icon className="w-4 h-4" style={{ color: t.tone === '#0f172a' ? '#FFD400' : t.tone }} /></span>
              <strong className="block text-2xl font-black tabular-nums">{t.value}</strong>
              {t.sub && <span className="text-[11px] text-slate-400">{t.sub}</span>}
            </div>
          ))}
        </div>
      </section>

      {abertos.length > 0 && (
        <section className="rounded-2xl border-2 border-red-200 bg-red-50 p-4 space-y-2">
          <h3 className="text-sm font-black text-red-800 flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> {abertos.length} alerta(s) para resolver</h3>
          {abertos.map((a) => (
            <div key={a.id} className="rounded-xl bg-white border border-red-200 p-3 flex flex-wrap items-start gap-3">
              <div className="flex-1 min-w-[220px]">
                <b className="block text-sm text-slate-900">{a.titulo}</b>
                <p className="text-xs text-slate-600">{a.detalhe}</p>
                <p className="mt-1 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 inline-flex items-start gap-1"><Lightbulb className="w-3.5 h-3.5 mt-0.5 shrink-0" />{a.dica}</p>
                <p className="mt-1 text-[11px] text-slate-400">Primeira vez {hora(a.em)} · última {hora(a.ultimaEm)} · {a.contagem}×</p>
              </div>
              <button type="button" onClick={() => void resolve(a.id)} className="px-3 py-2 rounded-xl bg-slate-900 text-[#FFD400] text-xs font-black">Marcar como resolvido</button>
            </div>
          ))}
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 lg:col-span-2">
          <h3 className="mb-3 text-[11px] font-black uppercase tracking-[0.14em] text-slate-500">Atividade por hora</h3>
          <div className="flex items-end gap-1 h-28">
            {s.porHora.map((h) => (
              <div key={h.hora} className="flex-1 flex flex-col justify-end h-full" title={`${h.hora}h: ${h.total} ações, ${h.erros} erros`}>
                <span className="block rounded-t bg-red-500" style={{ height: `${(h.erros / maxH) * 100}%` }} />
                <span className="block bg-slate-800" style={{ height: `${((h.total - h.erros) / maxH) * 100}%`, minHeight: h.total ? 2 : 0 }} />
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-slate-400"><span>0h</span><span>6h</span><span>12h</span><span>18h</span><span>23h</span></div>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-4">
          <h3 className="mb-3 text-[11px] font-black uppercase tracking-[0.14em] text-slate-500 flex items-center gap-1.5"><Lightbulb className="w-3.5 h-3.5" /> Problemas mais frequentes</h3>
          {s.problemas.length === 0 ? <p className="text-xs text-emerald-700 font-bold flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" /> Nenhum erro neste dia.</p> : (
            <ul className="space-y-2">
              {s.problemas.map((p, i) => (
                <li key={i} className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2"><b className="text-slate-900">{p.titulo}</b><span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 font-black text-red-800">{p.contagem}×</span></div>
                  <p className="text-slate-500">{p.modulo} · erro {p.status === 0 ? 'de conexão' : p.status}</p>
                  {p.dica && <p className="mt-1 text-amber-900">{p.dica}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {([['todos', `Tudo (${s.total})`], ['acertos', `Acertos (${s.acertos})`], ['erros', `Erros (${s.erros})`]] as const).map(([v, t]) => (
              <button key={v} type="button" aria-pressed={filtro === v} onClick={() => setFiltro(v)} className={`rounded-lg px-3 py-1.5 text-xs font-black transition ${filtro === v ? (v === 'erros' ? 'bg-red-600 text-white' : v === 'acertos' ? 'bg-emerald-600 text-white' : 'bg-white text-slate-900 shadow-sm') : 'text-slate-500'}`}>{t}</button>
            ))}
          </div>
          <select value={modulo} onChange={(e) => setModulo(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold" aria-label="Módulo">
            <option value="">Todos os módulos</option>
            {s.porModulo.map((m) => <option key={m.nome} value={m.nome}>{m.nome} ({m.total})</option>)}
          </select>
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar pessoa, ação, erro, rota…" className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-xs" />
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-[560px] overflow-y-auto">
          {data.eventos.length === 0 && <p className="p-6 text-center text-xs text-slate-500">Nada encontrado com esses filtros.</p>}
          {data.eventos.map((e) => (
            <div key={e.id} className={`px-3 py-2 text-xs ${e.ok ? '' : 'bg-red-50/50'}`}>
              <button type="button" onClick={() => setOpen(open === e.id ? '' : e.id)} className="w-full flex items-center gap-3 text-left">
                <span className={`w-2 h-2 rounded-full shrink-0 ${e.ok ? 'bg-emerald-500' : 'bg-red-500'}`} />
                <span className="w-16 shrink-0 tabular-nums text-slate-500">{hora(e.em)}</span>
                <span className="w-36 shrink-0 truncate font-bold text-slate-800">{e.usuarioNome || 'Sem sessão'}</span>
                <span className="flex-1 min-w-0 truncate"><b>{e.acao}</b> · {e.modulo}{!e.ok && e.erro ? <span className="text-red-700"> — {e.erro}</span> : null}</span>
                {e.origem === 'TELA' ? <Monitor className="w-3.5 h-3.5 text-slate-400 shrink-0" /> : <Server className="w-3.5 h-3.5 text-slate-300 shrink-0" />}
                <span className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono font-bold ${e.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-100 text-red-800'}`}>{e.status === 0 ? 'REDE' : e.status}</span>
              </button>
              {open === e.id && (
                <div className="mt-2 ml-5 grid gap-1 rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-600 sm:grid-cols-2">
                  <span><b>Rota:</b> {e.metodo} {e.rota}</span>
                  <span><b>Tempo:</b> {e.ms} ms</span>
                  <span><b>Perfil:</b> {e.perfil || '—'}</span>
                  <span><b>IP:</b> {e.ip || '—'}</span>
                  {e.erro && <span className="sm:col-span-2 text-red-700"><b>Mensagem:</b> {e.erro}</span>}
                  {e.dica && <span className="sm:col-span-2 text-amber-900 flex items-start gap-1"><Lightbulb className="w-3.5 h-3.5 shrink-0" /><b>Como corrigir:</b> {e.dica}</span>}
                </div>
              )}
            </div>
          ))}
        </div>
        <p className="text-[11px] text-slate-400">Mostra até 500 registros mais recentes do filtro. Os registros ficam guardados por 90 dias.</p>
      </section>
    </div>
  );
}
