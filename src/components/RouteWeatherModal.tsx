import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  Clock,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  Copy,
  Droplets,
  Gauge,
  Loader2,
  MessageCircle,
  Snowflake,
  Sun,
  Thermometer,
  Wind,
  X,
} from 'lucide-react';
import { getAuthHeaders } from '../lib/serverApi';
import { emitPortalToast } from './ui/GlobalToastViewport';

type Risk = 'BAIXO' | 'MEDIO' | 'ALTO';
interface Hour {
  timeIso: string;
  tempC: number | null;
  chuvaMm: number | null;
  chanceChuva: number | null;
  codigo: number | null;
  ventoKmh: number | null;
  rajadaKmh: number | null;
  visibilidadeM: number | null;
}
interface Point {
  rotulo: string;
  local: string;
  kmNoTrajeto: number;
  horarioPrevistoIso: string;
  previsao: Hour | null;
  descricao: string;
  risco: Risk;
  motivos: string[];
}
interface Weather {
  protocolo: string;
  origem: string;
  destino: string;
  distanciaKm: number;
  horasDirecao: number;
  horasTotais: number;
  paradasObrigatorias: { pausas30min: number; descansos11h: number };
  saidaIso: string;
  chegadaIso: string;
  riscoGeral: Risk;
  pontos: Point[];
  recomendacoes: string[];
  fonte: string;
}

const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Bahia', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
function WeatherIcon({ code, size = 30 }: { code: number | null; size?: number }) {
  const c = code ?? -1;
  if (c >= 95) return <CloudLightning size={size} />;
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(c)) return <CloudRain size={size} />;
  if ([51, 53, 55, 56, 57].includes(c)) return <CloudDrizzle size={size} />;
  if (c === 45 || c === 48) return <CloudFog size={size} />;
  if (c >= 71 && c <= 86) return <Snowflake size={size} />;
  if (c === 3) return <Cloud size={size} />;
  if (c === 1 || c === 2) return <CloudSun size={size} />;
  if (c === 0) return <Sun size={size} />;
  return <Cloud size={size} />;
}
const RISK: Record<Risk, { label: string; bg: string; ring: string; chip: string }> = {
  BAIXO: { label: 'Viagem tranquila', bg: 'linear-gradient(120deg,#064e3b,#0f766e)', ring: '#34d399', chip: 'bg-emerald-100 text-emerald-800' },
  MEDIO: { label: 'Atenção no trajeto', bg: 'linear-gradient(120deg,#78350f,#b45309)', ring: '#fbbf24', chip: 'bg-amber-100 text-amber-900' },
  ALTO: { label: 'Risco alto no trajeto', bg: 'linear-gradient(120deg,#7f1d1d,#b91c1c)', ring: '#f87171', chip: 'bg-red-100 text-red-800' },
};

/** Clima inteligente da rota: previsão na saída, no caminho e na chegada, com aviso para Comercial e motorista. */
export function RouteWeatherModal({ routeId, onClose }: { routeId: string; onClose: () => void }) {
  const [w, setW] = useState<Weather | null>(null);
  const [msg, setMsg] = useState('');
  const [wa, setWa] = useState('');
  const [error, setError] = useState('');
  const [notifying, setNotifying] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/roteirizacao/${encodeURIComponent(routeId)}/clima`, { headers: getAuthHeaders() })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!alive) return;
        if (!r.ok) throw new Error(j.error || 'Previsão indisponível.');
        setW(j.clima);
        setMsg(j.mensagemMotorista || '');
        setWa(j.whatsappMotorista || '');
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [routeId]);

  const notify = async () => {
    setNotifying(true);
    try {
      const r = await fetch(`/api/roteirizacao/${encodeURIComponent(routeId)}/clima/avisar`, { method: 'POST', headers: getAuthHeaders() });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Não foi possível avisar.');
      emitPortalToast({ type: 'success', title: 'Comercial avisado', message: j.avisados ? `${j.avisados} pessoa(s) receberam o aviso do clima.` : 'Não há outro responsável para avisar nesta rota.' });
    } catch (e) {
      emitPortalToast({ type: 'error', message: e instanceof Error ? e.message : 'Falha ao avisar.' });
    } finally {
      setNotifying(false);
    }
  };
  const copy = () => void navigator.clipboard?.writeText(msg).then(() => emitPortalToast({ type: 'info', title: 'Copiado', message: 'Mensagem do clima copiada.' }));

  const risk = w ? RISK[w.riscoGeral] : null;
  return (
    <div className="fixed inset-0 z-[60] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3" onClick={onClose}>
      <div className="w-full max-w-4xl max-h-[94dvh] overflow-y-auto rounded-3xl bg-[#f6f8fb] shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Clima da viagem">
        {!w && !error && (
          <div className="p-16 flex flex-col items-center gap-3 text-slate-600 font-semibold">
            <Loader2 className="animate-spin" /> Lendo a previsão do tempo na saída, no caminho e na chegada…
          </div>
        )}
        {error && (
          <div className="p-10 text-center space-y-3">
            <AlertTriangle className="mx-auto text-amber-500" size={34} />
            <p className="font-bold text-slate-800">{error}</p>
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-slate-900 text-[#FFD400] font-bold">Fechar</button>
          </div>
        )}
        {w && risk && (
          <>
            <header className="relative px-6 pt-6 pb-5 text-white" style={{ background: risk.bg }}>
              <button type="button" onClick={onClose} aria-label="Fechar" className="absolute top-4 right-4 w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 grid place-items-center"><X size={18} /></button>
              <p className="text-[11px] font-black tracking-[.18em] uppercase text-white/80">Clima inteligente · {w.protocolo}</p>
              <h2 className="text-2xl font-black tracking-tight mt-1 flex items-center gap-2">
                {w.riscoGeral !== 'BAIXO' && <AlertTriangle size={22} />} {risk.label}
              </h2>
              <p className="mt-1 text-sm font-semibold flex items-center gap-2 flex-wrap text-white/90">
                {w.origem} <ArrowRight size={14} /> {w.destino}
              </p>
              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  ['Distância', `${w.distanciaKm} km`, Gauge],
                  ['Direção', `~${w.horasDirecao} h`, Clock],
                  ['Com pausas', `~${w.horasTotais} h`, Clock],
                  ['Chegada', fmt(w.chegadaIso), Clock],
                ].map(([l, v, I]: any) => (
                  <div key={l} className="rounded-2xl bg-white/12 border border-white/20 px-3 py-2 backdrop-blur">
                    <p className="text-[10px] uppercase tracking-wider font-bold text-white/70 flex items-center gap-1"><I size={11} /> {l}</p>
                    <p className="text-sm font-black">{v}</p>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-white/75">
                Saída {fmt(w.saidaIso)} · inclui {w.paradasObrigatorias.pausas30min} pausa(s) de 30 min{w.paradasObrigatorias.descansos11h ? ` e ${w.paradasObrigatorias.descansos11h} descanso(s) de 11 h` : ''} (Lei do Motorista) · média de 60 km/h
              </p>
            </header>

            <div className="p-5 space-y-5">
              <ol className="grid gap-3" style={{ gridTemplateColumns: `repeat(${w.pontos.length}, minmax(0,1fr))` }}>
                {w.pontos.map((p, i) => (
                  <li key={i} className="relative rounded-2xl bg-white border p-3.5 flex flex-col gap-2 shadow-[0_8px_20px_-16px_rgba(15,23,42,.5)]" style={{ borderColor: RISK[p.risco].ring }}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">{p.rotulo}</span>
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${RISK[p.risco].chip}`}>{p.risco === 'BAIXO' ? 'OK' : p.risco === 'MEDIO' ? 'Atenção' : 'Risco'}</span>
                    </div>
                    <p className="text-[13px] font-extrabold text-slate-900 leading-tight">{p.local}</p>
                    <p className="text-[11px] text-slate-500">{fmt(p.horarioPrevistoIso)}{p.kmNoTrajeto ? ` · km ${p.kmNoTrajeto}` : ''}</p>
                    <div className="flex items-center gap-3 text-slate-800">
                      <span style={{ color: RISK[p.risco].ring === '#34d399' ? '#0f766e' : RISK[p.risco].ring }}><WeatherIcon code={p.previsao?.codigo ?? null} /></span>
                      <div>
                        <p className="text-2xl font-black leading-none">{p.previsao?.tempC !== null && p.previsao ? `${Math.round(p.previsao.tempC!)}°` : '—'}</p>
                        <p className="text-[11px] font-semibold text-slate-600">{p.descricao}</p>
                      </div>
                    </div>
                    {p.previsao && (
                      <div className="flex flex-wrap gap-1.5 text-[10.5px] font-semibold text-slate-600">
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5"><Droplets size={11} /> {p.previsao.chanceChuva ?? 0}% · {p.previsao.chuvaMm ?? 0} mm</span>
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5"><Wind size={11} /> {Math.round(p.previsao.rajadaKmh ?? p.previsao.ventoKmh ?? 0)} km/h</span>
                        {p.previsao.tempC !== null && p.previsao.tempC >= 35 && <span className="inline-flex items-center gap-1 rounded-md bg-orange-100 text-orange-800 px-1.5 py-0.5"><Thermometer size={11} /> calor</span>}
                      </div>
                    )}
                    {p.motivos.length > 0 && <p className="text-[11px] font-bold text-red-700">{p.motivos.join(' · ')}</p>}
                  </li>
                ))}
              </ol>

              <section className="rounded-2xl bg-white border border-slate-200 p-4">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 mb-2">Recomendações para o motorista</h3>
                <ul className="space-y-1.5">
                  {w.recomendacoes.map((r) => (
                    <li key={r} className="text-[13px] text-slate-800 flex gap-2"><span className="text-[#c49a00] font-black">›</span>{r}</li>
                  ))}
                </ul>
              </section>

              <div className="flex flex-wrap items-center gap-2">
                <button type="button" disabled={notifying} onClick={() => void notify()} className="px-4 py-2.5 rounded-xl bg-[#0f172a] text-[#FFD400] text-sm font-black inline-flex items-center gap-2 disabled:opacity-60">
                  {notifying ? <Loader2 size={16} className="animate-spin" /> : <BellRing size={16} />} Avisar Comercial
                </button>
                {wa ? (
                  <a href={`${wa}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer" className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-black inline-flex items-center gap-2">
                    <MessageCircle size={16} /> Enviar ao motorista (WhatsApp)
                  </a>
                ) : (
                  <span className="text-xs text-slate-500">Cadastre o telefone do motorista na rota para enviar pelo WhatsApp.</span>
                )}
                <button type="button" onClick={copy} className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold inline-flex items-center gap-2"><Copy size={15} /> Copiar mensagem</button>
                <span className="ml-auto text-[10.5px] text-slate-400">{w.fonte}</span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
