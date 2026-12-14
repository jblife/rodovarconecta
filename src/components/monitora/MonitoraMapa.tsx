// MONITORA 2XR · Mapa inteligente do frete selecionado.
// Roteiro completo pela estrada, clima em cada parada e no caminho, chapa/munk em cada ponto,
// caminhão ao vivo pelo link de GPS do motorista (desliza no mapa e o mapa "desce" até ele)
// e a equipe do frete em fotos. Mais imagem do que texto.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Expand, Loader2, LocateFixed, MessageCircle, Navigation, Radio, RefreshCw, Route, Satellite, Unlink, X } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';
import { useShareOrigin } from '../../lib/secureLink';
import { TrackingMap, type LatLng, type MapMarker } from '../tracking/TrackingMap';
import './MonitoraMapa.css';

// ---------------------------------------------------------------- tipos da API
interface Parada {
  tipo: 'COLETA' | 'ENTREGA';
  ordem: number;
  cidadeUf: string;
  endereco: string;
  cliente?: string;
  pos: LatLng | null;
  quandoIso?: string;
  janela?: string;
  chapa?: { status: string; quantidade: number; ajudantes: number; quandoIso?: string; origem: 'MONITORAMENTO' | 'COMERCIAL' };
  munk?: { status: string; quandoIso?: string };
  guindaste?: { status: string; quandoIso?: string };
}
interface Clima {
  rotulo: string;
  pos: LatLng;
  horarioIso: string;
  tempC: number | null;
  chanceChuva: number | null;
  codigo: number | null;
  descricao: string;
  risco: 'BAIXO' | 'MEDIO' | 'ALTO';
  motivos: string[];
}
export interface Pessoa {
  papel: 'Comercial' | 'Expedição' | 'Monitoramento';
  nome: string;
  foto: string;
  acompanhando?: boolean;
}
interface MapaData {
  paradas: Parada[];
  linha: LatLng[];
  distanciaKm: number | null;
  horasViagem: number;
  chegadaEstimadaIso: string;
  clima: Clima[];
  riscoGeral: 'BAIXO' | 'MEDIO' | 'ALTO';
  equipe: Pessoa[];
}
interface Ping { lat: number; lng: number; em: string; aparelho?: string; endereco?: string; cidade?: string; uf?: string; precisaoM?: number | null; velocidadeKmh?: number | null }
export interface GpsStatus {
  ativo?: boolean;
  path?: string;
  criadoPor?: string;
  criadoEm?: string;
  aceite?: { em: string; aparelho: string } | null;
  pausadoEm?: string | null;
  aoVivo?: boolean;
  ultima?: Ping | null;
  historico?: { lat: number; lng: number; em: string }[];
  motorista?: string;
  telefone?: string;
}

// ---------------------------------------------------------------- utilidades
export const climaIcone = (codigo: number | null, iso?: string) => {
  const h = iso ? Number(new Date(iso).toLocaleString('en-US', { timeZone: 'America/Bahia', hour: 'numeric', hour12: false })) : 12;
  const noite = h >= 18 || h < 6;
  if (codigo === null) return '🌡️';
  if (codigo === 0) return noite ? '🌙' : '☀️';
  if (codigo <= 2) return noite ? '☁️' : '⛅';
  if (codigo === 3) return '☁️';
  if (codigo <= 48) return '🌫️';
  if (codigo <= 57) return '🌦️';
  if (codigo <= 67) return '🌧️';
  if (codigo <= 77) return '❄️';
  if (codigo <= 82) return '🌧️';
  return '⛈️';
};
const RISCO = {
  BAIXO: { t: 'Tempo bom na rota', c: 'bg-emerald-500/90 text-white', dot: 'bg-emerald-400' },
  MEDIO: { t: 'Atenção ao tempo', c: 'bg-amber-400 text-slate-950', dot: 'bg-amber-400' },
  ALTO: { t: 'Risco de tempo ruim', c: 'bg-red-500 text-white', dot: 'bg-red-500' },
} as const;
const PROG_COR: Record<string, string> = { SOLICITAR: 'bg-amber-400 text-slate-950', AGENDADO: 'bg-sky-400 text-slate-950', CONFIRMADO: 'bg-emerald-500 text-white', CONCLUIDO: 'bg-slate-500 text-white' };
const PROG_TXT: Record<string, string> = { SOLICITAR: 'a programar', AGENDADO: 'agendado', CONFIRMADO: 'confirmado', CONCLUIDO: 'concluído' };
const hora = (iso?: string) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
const ha = (iso?: string | null) => {
  if (!iso) return '';
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return s < 60 ? `há ${s}s` : s < 3600 ? `há ${Math.round(s / 60)} min` : `há ${Math.round(s / 3600)} h`;
};
const iniciais = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const cidade = (cUf: string) => cUf.split(/\s*[-/]\s*/)[0];

async function api<T = any>(url: string, method: 'GET' | 'POST' | 'DELETE' = 'GET'): Promise<T> {
  const r = await fetch(url, { method, credentials: 'include', headers: getAuthHeaders(method === 'POST') });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Não foi possível carregar.');
  return j as T;
}

// ---------------------------------------------------------------- dados do frete selecionado
/** Mapa (rota, clima, equipe) e GPS do motorista ao vivo do frete selecionado. */
export function useMonitoraTracking(freightId: string | null, refreshKey?: string) {
  const [mapa, setMapa] = useState<MapaData | null>(null);
  const [mapaErro, setMapaErro] = useState('');
  const [gps, setGps] = useState<GpsStatus | null>(null);
  const [gpsErro, setGpsErro] = useState('');
  const [busy, setBusy] = useState(false);
  const idRef = useRef(freightId);
  idRef.current = freightId;

  useEffect(() => {
    setMapa(null);
    setGps(null);
    setMapaErro('');
    setGpsErro('');
  }, [freightId]);

  useEffect(() => {
    if (!freightId) return;
    let vivo = true;
    void api<MapaData>(`/api/monitora2xr/${encodeURIComponent(freightId)}/mapa`)
      .then((d) => vivo && idRef.current === freightId && setMapa(d))
      .catch((e) => vivo && setMapaErro(e.message));
    return () => {
      vivo = false;
    };
  }, [freightId, refreshKey]);

  const lerGps = useCallback(async () => {
    const id = idRef.current;
    if (!id) return;
    try {
      const d = await api<GpsStatus>(`/api/motorista-gps/${encodeURIComponent(id)}`);
      if (idRef.current === id) {
        setGps(d);
        setGpsErro('');
      }
    } catch (e: any) {
      setGpsErro(e.message);
    }
  }, []);
  useEffect(() => {
    if (!freightId) return;
    void lerGps();
    // Ao vivo: posição nova a cada ~8 s enquanto a tela está aberta
    const t = window.setInterval(() => document.visibilityState === 'visible' && void lerGps(), 8000);
    return () => window.clearInterval(t);
  }, [freightId, lerGps]);

  const ativar = async () => {
    if (!freightId) return;
    setBusy(true);
    try {
      setGps(await api<GpsStatus>(`/api/motorista-gps/${encodeURIComponent(freightId)}`, 'POST'));
      setGpsErro('');
    } catch (e: any) {
      setGpsErro(e.message);
    } finally {
      setBusy(false);
    }
  };
  const desligar = async () => {
    if (!freightId || !confirm('Parar o rastreio? O link do motorista deixa de funcionar.')) return;
    setBusy(true);
    try {
      await api(`/api/motorista-gps/${encodeURIComponent(freightId)}`, 'DELETE');
      setGps({ ativo: false });
    } catch (e: any) {
      setGpsErro(e.message);
    } finally {
      setBusy(false);
    }
  };
  return { mapa, mapaErro, gps, gpsErro, busy, ativar, desligar };
}
export type MonitoraTracking = ReturnType<typeof useMonitoraTracking>;

/** Situação do rastreio em uma palavra (para cores e textos). */
export function gpsFase(g: GpsStatus | null): 'SEM_LINK' | 'AGUARDANDO' | 'AO_VIVO' | 'SEM_SINAL' | 'PAUSADO' {
  if (!g?.ativo || !g.path) return 'SEM_LINK';
  if (!g.aceite) return 'AGUARDANDO';
  if (g.pausadoEm) return 'PAUSADO';
  return g.aoVivo ? 'AO_VIVO' : 'SEM_SINAL';
}

// ---------------------------------------------------------------- caminhão deslizando
/** Posição animada: quando chega uma posição nova, o caminhão desliza até ela em ~2 s. */
function usePosicaoSuave(alvo: LatLng | null): LatLng | null {
  const [pos, setPos] = useState<LatLng | null>(alvo);
  const atual = useRef<LatLng | null>(alvo);
  const chave = alvo ? `${alvo[0].toFixed(6)},${alvo[1].toFixed(6)}` : '';
  useEffect(() => {
    if (!alvo) {
      atual.current = null;
      setPos(null);
      return;
    }
    const de = atual.current;
    if (!de || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      atual.current = alvo;
      setPos(alvo);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const passo = (now: number) => {
      const t = Math.min(1, (now - t0) / 2000);
      const e = 1 - Math.pow(1 - t, 3);
      const p: LatLng = [de[0] + (alvo[0] - de[0]) * e, de[1] + (alvo[1] - de[1]) * e];
      atual.current = p;
      setPos(p);
      if (t < 1) raf = requestAnimationFrame(passo);
    };
    raf = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);
  return pos;
}

// ---------------------------------------------------------------- equipe em fotos
export function Avatar({ p, size = 44 }: { p: Pessoa; size?: number }) {
  const [falhou, setFalhou] = useState(false);
  const anel = p.papel === 'Comercial' ? 'ring-sky-400' : p.papel === 'Expedição' ? 'ring-violet-400' : 'ring-[#FFD400]';
  return (
    <span className={`relative inline-grid place-items-center rounded-full ring-2 ${anel} bg-slate-700 text-white font-black overflow-hidden shrink-0`} style={{ width: size, height: size, fontSize: size * 0.34 }} title={`${p.papel}: ${p.nome}`}>
      {p.foto && !falhou ? <img src={p.foto} alt={p.nome} className="w-full h-full object-cover" onError={() => setFalhou(true)} /> : iniciais(p.nome || p.papel)}
    </span>
  );
}

/** Comercial, Expedição e Monitoramento do frete, em foto. O Monitoramento aparece "acompanhando". */
export function EquipeFotos({ equipe, aoVivo }: { equipe: Pessoa[]; aoVivo?: boolean }) {
  if (!equipe.length) return null;
  return (
    <div className="flex items-end gap-1.5">
      {equipe.map((p) => (
        <div key={p.papel} className="w-[64px] flex flex-col items-center gap-1 min-w-0">
          <div className="relative">
            <Avatar p={p} size={p.acompanhando ? 52 : 44} />
            {p.acompanhando && (
              <span className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full grid place-items-center text-[10px] border-2 border-[#0E141B] ${aoVivo ? 'bg-emerald-500' : 'bg-slate-500'}`} title={aoVivo ? 'Acompanhando ao vivo' : 'Responsável pelo acompanhamento'}>
                👁
              </span>
            )}
          </div>
          <span className="text-[8px] font-black uppercase tracking-wide text-white/60 truncate max-w-full">{p.papel === 'Monitoramento' ? 'Acompanha' : p.papel}</span>
          <span className="text-[10px] font-bold text-slate-200 max-w-[76px] truncate" title={p.nome}>{p.nome.split(' ')[0]}</span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- marcadores do mapa
function MarcadorParada({ p, clima }: { p: Parada; clima?: Clima }) {
  const coleta = p.tipo === 'COLETA';
  return (
    <div className="m2x-pin">
      <div className="m2x-pin-chips">
        {clima && (
          <span className="m2x-chip" title={`${clima.descricao}${clima.chanceChuva !== null ? ` · ${clima.chanceChuva}% de chuva` : ''}`}>
            <span className="text-base leading-none">{climaIcone(clima.codigo, clima.horarioIso)}</span>
            {clima.tempC !== null && <b>{Math.round(clima.tempC)}°</b>}
          </span>
        )}
        {p.chapa && <span className={`m2x-chip ${PROG_COR[p.chapa.status] || ''}`} title={`Chapa ${PROG_TXT[p.chapa.status] || ''}`}>🦺{p.chapa.quantidade + p.chapa.ajudantes > 0 ? <b>{p.chapa.quantidade + p.chapa.ajudantes}</b> : null}</span>}
        {p.munk && <span className={`m2x-chip ${PROG_COR[p.munk.status] || ''}`} title={`Munk ${PROG_TXT[p.munk.status] || ''}`}>🚛<b>Munk</b></span>}
        {p.guindaste && <span className={`m2x-chip ${PROG_COR[p.guindaste.status] || ''}`} title={`Guindaste ${PROG_TXT[p.guindaste.status] || ''}`}>🏗️<b>Guindaste</b></span>}
      </div>
      <span className={`m2x-pin-dot ${coleta ? 'm2x-pin-dot--coleta' : 'm2x-pin-dot--entrega'}`}><i>{coleta ? '📦' : '🏁'}</i></span>
      <span className="m2x-pin-label">{coleta ? 'Coleta' : `Entrega${p.ordem > 1 ? ` ${p.ordem}` : ''}`} · {cidade(p.cidadeUf)}</span>
    </div>
  );
}
function MarcadorClima({ c }: { c: Clima }) {
  return (
    <div className={`m2x-wx ${c.risco === 'ALTO' ? 'm2x-wx--alto' : c.risco === 'MEDIO' ? 'm2x-wx--medio' : ''}`} title={`${c.rotulo}: ${c.descricao}`}>
      <span className="text-lg leading-none">{climaIcone(c.codigo, c.horarioIso)}</span>
      {c.tempC !== null && <b>{Math.round(c.tempC)}°</b>}
    </div>
  );
}

// ---------------------------------------------------------------- mapa inteligente
export function MapaInteligente({ track, protocolo, motorista, compacto }: { track: MonitoraTracking; protocolo: string; motorista?: string; compacto?: boolean }) {
  const { mapa, mapaErro, gps } = track;
  const [tela, setTela] = useState(false);
  const [seguir, setSeguir] = useState(true);
  const [voo, setVoo] = useState(0);
  const fase = gpsFase(gps);
  const ultima = gps?.ultima;
  const alvo: LatLng | null = ultima && fase !== 'SEM_LINK' ? [ultima.lat, ultima.lng] : null;
  const caminhao = usePosicaoSuave(alvo);
  const rastro: LatLng[] = useMemo(() => (gps?.historico || []).map((p) => [p.lat, p.lng] as LatLng), [gps?.historico]);
  const paradas = (mapa?.paradas || []).filter((p) => p.pos) as (Parada & { pos: LatLng })[];

  // Efeito de aproximação: quando o motorista aparece (ou anda), o mapa desce até o caminhão
  const ultimaEm = ultima?.em || '';
  useEffect(() => {
    if (!alvo || !seguir) return;
    const t = window.setTimeout(() => setVoo((v) => v + 1), voo === 0 ? 900 : 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ultimaEm, seguir, !!alvo]);

  const climaDaParada = (p: Parada) => mapa?.clima.find((c) => c.pos[0] === p.pos?.[0] && c.pos[1] === p.pos?.[1]);
  const marcadores: MapMarker[] = useMemo(() => {
    if (!mapa) return [];
    const out: MapMarker[] = paradas.map((p) => ({ key: `p-${p.tipo}-${p.ordem}`, pos: p.pos, node: <MarcadorParada p={p} clima={climaDaParada(p)} />, z: 2 }));
    for (const c of mapa.clima) if (!paradas.some((p) => p.pos[0] === c.pos[0] && p.pos[1] === c.pos[1])) out.push({ key: `w-${c.rotulo}`, pos: c.pos, node: <MarcadorClima c={c} />, z: 1 });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapa]);

  const risco = mapa ? RISCO[mapa.riscoGeral] : null;
  const vel = ultima?.velocidadeKmh;
  const corpo = (alto: string) => (
    <div className={`relative ${alto} rounded-3xl overflow-hidden border border-white/10 bg-[#0b1118]`}>
      {!mapa && !mapaErro ? (
        <div className="absolute inset-0 grid place-items-center text-slate-500">
          <div className="flex flex-col items-center gap-2"><Loader2 className="w-7 h-7 animate-spin text-[#FFD400]" /><span className="text-xs font-bold">Traçando a rota e o clima…</span></div>
        </div>
      ) : (
        <TrackingMap
          tema="escuro"
          className="!absolute inset-0 !min-h-0"
          semPinos
          linha={mapa?.linha || []}
          enquadrar={paradas.map((p) => p.pos)}
          marcadores={marcadores}
          motorista={caminhao}
          motoristaPrecisaoM={fase === 'AO_VIVO' ? ultima?.precisaoM ?? null : null}
          motoristaLabel={caminhao ? `${(motorista || gps?.motorista || 'Motorista').split(' ')[0]}${vel ? ` · ${Math.round(vel)} km/h` : ''}` : undefined}
          rastro={rastro}
          foco={seguir && caminhao && voo ? { pos: alvo || caminhao, z: 12, key: voo } : null}
        />
      )}
      {mapaErro && <div className="absolute inset-x-3 top-3 z-10 rounded-xl bg-red-500/90 text-white text-xs font-bold px-3 py-2">{mapaErro}</div>}

      {/* HUD: rastreio ao vivo */}
      <div className="absolute left-3 top-3 z-10 flex flex-col gap-2 max-w-[70%] pointer-events-none">
        <span className={`m2x-glass inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-[11px] font-black ${fase === 'AO_VIVO' ? 'text-emerald-300' : fase === 'AGUARDANDO' ? 'text-amber-300' : fase === 'SEM_SINAL' ? 'text-orange-300' : 'text-slate-300'}`}>
          <span className={`relative w-2.5 h-2.5 rounded-full ${fase === 'AO_VIVO' ? 'bg-emerald-400' : fase === 'AGUARDANDO' ? 'bg-amber-400' : fase === 'SEM_SINAL' ? 'bg-orange-400' : 'bg-slate-500'}`}>
            {fase === 'AO_VIVO' && <span className="absolute inset-0 rounded-full bg-emerald-400 animate-ping" />}
          </span>
          {fase === 'AO_VIVO' ? `AO VIVO · ${ha(ultima?.em)}` : fase === 'AGUARDANDO' ? 'Aguardando o motorista autorizar' : fase === 'SEM_SINAL' ? `Sem sinal · última ${ha(ultima?.em)}` : fase === 'PAUSADO' ? 'Motorista pausou o GPS' : 'GPS do motorista desligado'}
        </span>
        {ultima && fase !== 'SEM_LINK' && (ultima.endereco || ultima.cidade) && (
          <span className="m2x-glass inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-[11px] font-bold text-white">
            <Navigation className="w-3.5 h-3.5 text-[#FFD400] shrink-0" />
            <span className="truncate">{[ultima.endereco, [ultima.cidade, ultima.uf].filter(Boolean).join('/')].filter(Boolean).join(' · ')}</span>
          </span>
        )}
      </div>

      {/* HUD: clima da rota e distância */}
      {mapa && (
        <div className="absolute left-3 bottom-3 z-10 flex flex-wrap gap-2 pointer-events-none">
          {risco && <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-black shadow-lg ${risco.c}`}>{climaIcone(mapa.clima[0]?.codigo ?? null, mapa.clima[0]?.horarioIso)} {risco.t}</span>}
          {mapa.distanciaKm ? <span className="m2x-glass inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-black text-white"><Route className="w-3.5 h-3.5 text-[#FFD400]" /> {mapa.distanciaKm.toLocaleString('pt-BR')} km · ~{mapa.horasViagem} h</span> : null}
        </div>
      )}

      {/* Ações do mapa */}
      <div className="absolute right-14 top-3 z-10 flex gap-2">
        {caminhao && (
          <button type="button" onClick={() => { setSeguir((s) => !s); setVoo((v) => v + 1); }} className={`m2x-glass px-3 py-2 rounded-xl text-[11px] font-black inline-flex items-center gap-1.5 ${seguir ? 'text-[#FFD400]' : 'text-slate-200'}`} title={seguir ? 'O mapa acompanha o caminhão' : 'Seguir o caminhão'}>
            <LocateFixed className="w-3.5 h-3.5" /> {seguir ? 'Seguindo' : 'Seguir'}
          </button>
        )}
        {!tela && (
          <button type="button" onClick={() => setTela(true)} className="m2x-glass p-2 rounded-xl text-slate-200" title="Mapa em tela cheia" aria-label="Mapa em tela cheia"><Expand className="w-4 h-4" /></button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {corpo(compacto ? 'h-[300px]' : 'h-[420px]')}
      {mapa && <RoteiroFaixa mapa={mapa} />}
      {tela && (
        <div className="fixed inset-0 z-[130] bg-black/80 backdrop-blur-sm p-3 sm:p-6 flex flex-col gap-3" role="dialog" aria-modal="true" aria-label={`Mapa do frete ${protocolo}`}>
          <div className="flex items-center gap-3 text-white">
            <Satellite className="w-5 h-5 text-[#FFD400]" />
            <div className="font-black">Mapa ao vivo · {protocolo}</div>
            <button type="button" onClick={() => setTela(false)} className="ml-auto p-2 rounded-xl bg-white/10 hover:bg-white/20" aria-label="Fechar mapa"><X className="w-5 h-5" /></button>
          </div>
          {corpo('flex-1 min-h-0')}
          {mapa && <RoteiroFaixa mapa={mapa} />}
        </div>
      )}
    </>
  );
}

/** Faixa do roteiro: um cartão por parada, com o clima grande, horário e chapa/munk. */
function RoteiroFaixa({ mapa }: { mapa: MapaData }) {
  const paradas = mapa.paradas;
  return (
    <div className="mt-3 flex gap-2 overflow-x-auto pb-1 snap-x">
      {paradas.map((p, i) => {
        const c = mapa.clima.find((x) => p.pos && x.pos[0] === p.pos[0] && x.pos[1] === p.pos[1]);
        const coleta = p.tipo === 'COLETA';
        return (
          <React.Fragment key={`${p.tipo}-${p.ordem}`}>
            {i > 0 && <div className="self-center shrink-0 text-slate-600 text-lg">›</div>}
            <div className={`snap-start shrink-0 w-[168px] rounded-2xl border p-3 ${coleta ? 'border-sky-400/30 bg-sky-500/[0.07]' : 'border-emerald-400/30 bg-emerald-500/[0.07]'}`}>
              <div className="flex items-start justify-between gap-2">
                <span className="text-2xl leading-none">{coleta ? '📦' : '🏁'}</span>
                {c && (
                  <span className="text-right">
                    <span className="block text-3xl leading-none">{climaIcone(c.codigo, c.horarioIso)}</span>
                    {c.tempC !== null && <span className="block text-sm font-black text-white">{Math.round(c.tempC)}°C</span>}
                  </span>
                )}
              </div>
              <div className="mt-1 text-[9px] font-black uppercase tracking-wider text-slate-400">{coleta ? 'Coleta' : `Entrega${paradas.filter((x) => x.tipo === 'ENTREGA').length > 1 ? ` ${p.ordem}` : ''}`}</div>
              <div className="text-sm font-black text-white truncate" title={p.cidadeUf}>{p.cidadeUf}</div>
              {(p.quandoIso || p.janela) && <div className="text-[10px] text-slate-400 truncate">🕒 {p.quandoIso ? hora(p.quandoIso) : ''}{p.janela ? ` · ${p.janela}` : ''}</div>}
              {c && c.chanceChuva !== null && c.chanceChuva >= 30 && <div className="text-[10px] font-bold text-sky-300">💧 {c.chanceChuva}% de chuva</div>}
              <div className="mt-2 flex flex-wrap gap-1">
                {p.chapa ? (
                  <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${PROG_COR[p.chapa.status] || 'bg-white/10'}`}>🦺 {p.chapa.quantidade + p.chapa.ajudantes || ''} {PROG_TXT[p.chapa.status] || ''}</span>
                ) : (
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-white/5 text-slate-500">🦺 sem chapa</span>
                )}
                {p.munk && <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${PROG_COR[p.munk.status] || 'bg-white/10'}`}>🚛 Munk {PROG_TXT[p.munk.status] || ''}</span>}
                {p.guindaste && <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${PROG_COR[p.guindaste.status] || 'bg-white/10'}`}>🏗️ Guindaste {PROG_TXT[p.guindaste.status] || ''}</span>}
              </div>
            </div>
          </React.Fragment>
        );
      })}
      {mapa.chegadaEstimadaIso && Date.parse(mapa.chegadaEstimadaIso) > Date.now() && (
        <div className="snap-start shrink-0 w-[150px] rounded-2xl border border-[#FFD400]/30 bg-[#FFD400]/[0.06] p-3 flex flex-col justify-between">
          <span className="text-2xl leading-none">⏱️</span>
          <div>
            <div className="text-[9px] font-black uppercase tracking-wider text-[#FFD400]/80">Chegada estimada</div>
            <div className="text-sm font-black text-white">{hora(mapa.chegadaEstimadaIso)}</div>
            <div className="text-[10px] text-slate-400">com as pausas da Lei do Motorista</div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- rastreio do motorista (gestão)
/** O Monitoramento liga o rastreio, manda o link ao motorista e acompanha a autorização. */
export function RastreioMotorista({ track, protocolo, motorista, telefone }: { track: MonitoraTracking; protocolo: string; motorista?: string; telefone?: string }) {
  const { gps, gpsErro, busy, ativar, desligar } = track;
  const fase = gpsFase(gps);
  const share = useShareOrigin();
  const [copiado, setCopiado] = useState(false);
  const url = gps?.path ? `${share.origin}${gps.path}` : '';
  const tel = (gps?.telefone || telefone || '').replace(/\D/g, '');
  const waTel = tel ? (tel.startsWith('55') ? tel : `55${tel}`) : '';
  const nome = (gps?.motorista || motorista || '').split(' ')[0];
  const msg = `Olá${nome ? `, ${nome}` : ''}! Aqui é o Monitoramento da RODOVAR. Para acompanharmos a viagem ${protocolo} com segurança, abra este link e toque em "Permitir localização": ${url}`;
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      /* sem área de transferência */
    }
    setCopiado(true);
    window.setTimeout(() => setCopiado(false), 1800);
  };
  const passos = [
    { t: 'Link criado', ok: fase !== 'SEM_LINK', i: '🔗' },
    { t: 'Motorista autorizou', ok: fase === 'AO_VIVO' || fase === 'SEM_SINAL' || fase === 'PAUSADO', i: '✋' },
    { t: 'Posição ao vivo', ok: fase === 'AO_VIVO', i: '📡' },
  ];
  return (
    <div className={`rounded-2xl border p-3 space-y-3 ${fase === 'AO_VIVO' ? 'border-emerald-400/40 bg-emerald-500/[0.08]' : fase === 'AGUARDANDO' ? 'border-amber-400/40 bg-amber-500/[0.08]' : 'border-white/10 bg-white/[0.03]'}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5"><Radio className="w-3.5 h-3.5 text-[#FFD400]" /> Rastreio do motorista</div>
        {fase === 'AO_VIVO' && <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500 text-white">AO VIVO</span>}
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {passos.map((p) => (
          <div key={p.t} className={`rounded-xl px-2 py-2 text-center border ${p.ok ? 'border-emerald-400/40 bg-emerald-500/15' : 'border-white/10 bg-white/[0.03] opacity-60'}`}>
            <div className="text-xl leading-none">{p.ok ? p.i : '⏳'}</div>
            <div className="mt-1 text-[9px] font-black uppercase leading-tight text-slate-200">{p.t}</div>
          </div>
        ))}
      </div>
      {fase === 'SEM_LINK' ? (
        <button type="button" disabled={busy} onClick={() => void ativar()} className="w-full py-2.5 rounded-xl bg-[#FFD400] text-slate-950 text-xs font-black hover:brightness-95 disabled:opacity-50 inline-flex items-center justify-center gap-1.5">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <LocateFixed className="w-4 h-4" />} Ativar rastreio e gerar link do motorista
        </button>
      ) : (
        <>
          {gps?.ultima && fase !== 'AGUARDANDO' && (
            <div className="text-[11px] text-slate-300">
              📍 {[gps.ultima.endereco, [gps.ultima.cidade, gps.ultima.uf].filter(Boolean).join('/')].filter(Boolean).join(' · ') || `${gps.ultima.lat.toFixed(4)}, ${gps.ultima.lng.toFixed(4)}`}
              <span className="text-slate-500"> · {ha(gps.ultima.em)}{gps.ultima.velocidadeKmh ? ` · ${Math.round(gps.ultima.velocidadeKmh)} km/h` : ''}</span>
              <div className="text-[10px] text-slate-500">A localização do frete é atualizada sozinha por este GPS.</div>
            </div>
          )}
          {fase === 'AGUARDANDO' && <div className="text-[11px] text-amber-200">Envie o link ao motorista. Quando ele tocar em “Permitir”, o caminhão aparece no mapa.</div>}
          <div className="grid grid-cols-2 gap-2">
            {waTel ? (
              <a href={`https://wa.me/${waTel}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-emerald-500 text-white text-xs font-black hover:brightness-110"><MessageCircle className="w-3.5 h-3.5" /> Enviar no WhatsApp</a>
            ) : (
              <span className="flex items-center justify-center py-2 rounded-xl bg-white/5 text-[10px] text-slate-500 text-center px-1">Sem telefone do motorista</span>
            )}
            <button type="button" onClick={() => void copiar()} className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/5 border border-white/10 text-xs font-black hover:bg-white/10">
              {copiado ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />} {copiado ? 'Copiado' : 'Copiar link'}
            </button>
          </div>
          {!share.secure && <div className="text-[10px] text-amber-300">O link precisa ser https (com cadeado) para o celular liberar o GPS. Abra o portal uma vez pelo endereço https.</div>}
          <div className="flex items-center justify-between text-[10px] text-slate-500">
            <span>{gps?.aceite ? `Autorizado ${hora(gps.aceite.em)}${gps.aceite.aparelho ? ` · ${gps.aceite.aparelho}` : ''}` : `Link criado por ${gps?.criadoPor || '—'}`}</span>
            <span className="flex gap-2">
              <button type="button" onClick={() => void track.ativar()} className="inline-flex items-center gap-1 hover:text-slate-300" title="Atualizar"><RefreshCw className="w-3 h-3" /></button>
              <button type="button" disabled={busy} onClick={() => void desligar()} className="inline-flex items-center gap-1 text-red-300/80 hover:text-red-300"><Unlink className="w-3 h-3" /> Parar</button>
            </span>
          </div>
        </>
      )}
      {gpsErro && <div className="text-[11px] font-bold text-red-300">{gpsErro}</div>}
    </div>
  );
}
