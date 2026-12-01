import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSun, Droplets, Loader2, Maximize2, Minimize2, Moon, Pause, Play, Sun, Sunrise, Truck as TruckIcon, Wind, X } from 'lucide-react';
import { getAuthHeaders } from '../lib/serverApi';
import { FREIGHTS_UPDATED_EVENT } from '../lib/freightQueryCache';
import { CarrierBrandLogo } from '../lib/carrierLogos';
import { RodovarLogo } from './RodovarLogo';
import './TvBoardView.css';
import { boardStatus, type Tone } from '../lib/tvBoardStatus';
import { RoadScene, useSceneClock } from './tv/RoadScene';
import { sceneWeatherFrom, skyAt } from '../lib/tvScene';

interface WxHour { codigo: number | null; tempC: number | null; chuvaMm: number | null; chanceChuva: number | null; rajadaKmh: number | null; ventoKmh: number | null; visibilidadeM: number | null }
interface WxPoint { rotulo: string; local: string; horarioPrevistoIso: string; previsao: WxHour | null; descricao: string; risco: 'BAIXO' | 'MEDIO' | 'ALTO'; motivos: string[] }
interface FreightWx { origem: string; destino: string; distanciaKm: number; horasTotais: number; chegadaIso: string; riscoGeral: 'BAIXO' | 'MEDIO' | 'ALTO'; pontos: WxPoint[]; pontoAtual: number; recomendacoes: string[] }

function WxIcon({ code, size = 22 }: { code: number | null; size?: number }) {
  const c = code ?? -1;
  if (c >= 95) return <CloudLightning size={size} />;
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(c)) return <CloudRain size={size} />;
  if (c >= 51 && c <= 57) return <CloudDrizzle size={size} />;
  if (c === 45 || c === 48) return <CloudFog size={size} />;
  if (c === 3) return <Cloud size={size} />;
  if (c === 1 || c === 2) return <CloudSun size={size} />;
  return <Sun size={size} />;
}
const hhmm = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const hashIndex = (s: string) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

interface Row {
  id: string;
  protocol: string;
  empresaMarca?: string;
  cliente: string;
  situacao: string;
  situacaoLabel: string;
  monitoramento: string;
  monitoramentoLabel: string;
  origem: string;
  destino: string;
  dataColetaIso: string;
  entregaPrevistaIso: string;
  entregaComprovadaEm: string;
  motorista: string;
  placa: string;
  ultimaLocalizacao: string;
  ocorrenciasAbertas: number;
  atualizadoEm: string;
}

const TONE_ORDER: Record<Tone, number> = { alert: 0, route: 1, pickup: 2, prep: 3, deal: 4, done: 5 };
const dateBr = (iso?: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${m[3]}/${m[2]}` : '—';
};
const city = (s: string) => (s || '—').replace(/\s*[-/]\s*([A-Z]{2})$/, ' · $1');

function FlapText({ text }: { text: string }) {
  return (
    <span className="tvb-flap" aria-label={text}>
      {text.split('').map((ch, i) => (
        <span key={i} style={{ animationDelay: `${i * 45}ms` }}>{ch}</span>
      ))}
    </span>
  );
}

/** Caminhão em SVG (cavalo amarelo RODOVAR + carreta), com rodas girando. */
function Truck({ variant = 0 }: { variant?: number }) {
  const trailer = ['#111827', '#1f2937', '#0b1220'][variant % 3];
  return (
    <svg viewBox="0 0 220 70" className="tvb-truck-svg" aria-hidden="true">
      <defs>
        <linearGradient id={`cab${variant}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#ffe14d" />
          <stop offset="1" stopColor="#f5b700" />
        </linearGradient>
      </defs>
      <rect x="4" y="8" width="150" height="40" rx="4" fill={trailer} stroke="#FFD400" strokeOpacity=".35" />
      <text x="79" y="34" textAnchor="middle" fontSize="15" fontWeight="900" fill="#FFD400" fontFamily="Inter,Arial" letterSpacing="2">RODOVAR</text>
      <rect x="10" y="44" width="138" height="3" fill="#FFD400" opacity=".8" />
      <path d="M158 18h28l18 16v14h-46z" fill={`url(#cab${variant})`} />
      <path d="M168 22h16l12 11h-28z" fill="#0b1220" opacity=".85" />
      <rect x="198" y="38" width="8" height="4" rx="1" fill="#fff7c2" className="tvb-headlight" />
      <rect x="154" y="44" width="54" height="5" fill="#0b1220" />
      {[30, 52, 120, 142, 180].map((cx) => (
        <g key={cx} className="tvb-wheel" style={{ transformOrigin: `${cx}px 54px` }}>
          <circle cx={cx} cy="54" r="9" fill="#05070d" />
          <circle cx={cx} cy="54" r="4" fill="#9ca3af" />
          <rect x={cx - 1} y="46" width="2" height="16" fill="#4b5563" />
        </g>
      ))}
    </svg>
  );
}

function Road() {
  return (
    <div className="tvb-road" aria-hidden="true">
      <div className="tvb-skyline" />
      <div className="tvb-asphalt">
        <div className="tvb-lane" />
        <div className="tvb-truck tvb-truck--a"><Truck variant={0} /></div>
        <div className="tvb-truck tvb-truck--b"><Truck variant={1} /></div>
        <div className="tvb-truck tvb-truck--c"><Truck variant={2} /></div>
        <div className="tvb-truck tvb-truck--d"><Truck variant={0} /></div>
      </div>
    </div>
  );
}

type Filter = 'todos' | 'route' | 'pickup' | 'prep' | 'done';

export function TvBoardView() {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [now, setNow] = useState(new Date());
  const [filter, setFilter] = useState<Filter>('todos');
  const [paused, setPaused] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const [dayCycle, setDayCycle] = useState(false);
  const sceneMinutes = useSceneClock(dayCycle);
  const [selectedId, setSelectedId] = useState('');
  const [wx, setWx] = useState<FreightWx | null>(null);
  const [wxLoading, setWxLoading] = useState(false);
  const [wxError, setWxError] = useState('');
  const closeTimer = useRef<number | null>(null);

  const selectFreight = useCallback(async (id: string) => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    if (id === selectedId) {
      setSelectedId('');
      setWx(null);
      return;
    }
    setSelectedId(id);
    setWx(null);
    setWxError('');
    setWxLoading(true);
    try {
      const r = await fetch('/api/painel-fretes/clima/' + encodeURIComponent(id), { headers: getAuthHeaders() });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Previsão indisponível.');
      setWx(j.clima);
    } catch (e) {
      setWxError(e instanceof Error ? e.message : 'Previsão indisponível.');
    } finally {
      setWxLoading(false);
    }
    // Na TV, volta sozinho para a visão geral depois de 60 s
    closeTimer.current = window.setTimeout(() => {
      setSelectedId('');
      setWx(null);
    }, 60_000);
  }, [selectedId]);
  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [needsScroll, setNeedsScroll] = useState(false);
  const versionRef = useRef('');
  const prev = useRef<Map<string, string>>(new Map());

  const load = useCallback(async (force = false) => {
    try {
      const qs = !force && versionRef.current ? `?versao=${encodeURIComponent(versionRef.current)}` : '';
      const r = await fetch(`/api/painel-fretes${qs}`, { headers: getAuthHeaders() });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Não foi possível atualizar o painel.');
      setError('');
      if (j.unchanged) return;
      const list: Row[] = j.rows || [];
      if (prev.current.size) {
        const diff = new Set<string>();
        for (const x of list) {
          const sig = `${x.situacao}|${x.monitoramento}|${x.ocorrenciasAbertas}`;
          const before = prev.current.get(x.id);
          if (before !== undefined && before !== sig) diff.add(x.id);
          if (before === undefined) diff.add(x.id);
        }
        if (diff.size) {
          setChanged(diff);
          window.setTimeout(() => setChanged(new Set()), 6000);
        }
      }
      prev.current = new Map(list.map((x) => [x.id, `${x.situacao}|${x.monitoramento}|${x.ocorrenciasAbertas}`]));
      versionRef.current = j.version;
      setRows(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao atualizar.');
    }
  }, []);

  useEffect(() => {
    void load(true);
    const poll = window.setInterval(() => void load(), 10000);
    const clock = window.setInterval(() => setNow(new Date()), 1000);
    const onChange = () => void load();
    window.addEventListener(FREIGHTS_UPDATED_EVENT, onChange);
    const onFs = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(clock);
      window.removeEventListener(FREIGHTS_UPDATED_EVENT, onChange);
      document.removeEventListener('fullscreenchange', onFs);
    };
  }, [load]);

  const decorated = useMemo(
    () =>
      rows
        .map((r) => ({ ...r, st: boardStatus(r) }))
        .sort((a, b) => TONE_ORDER[a.st.tone] - TONE_ORDER[b.st.tone] || (a.dataColetaIso || '').localeCompare(b.dataColetaIso || '')),
    [rows]
  );
  const visible = useMemo(
    () =>
      decorated.filter((r) => {
        if (filter === 'todos') return true;
        if (filter === 'route') return r.st.tone === 'route' || r.st.tone === 'alert';
        if (filter === 'prep') return r.st.tone === 'prep' || r.st.tone === 'deal';
        return r.st.tone === filter;
      }),
    [decorated, filter]
  );
  const counts = useMemo(() => {
    const c = { route: 0, pickup: 0, prep: 0, done: 0, alert: 0 };
    for (const r of decorated) {
      if (r.st.tone === 'route') c.route++;
      else if (r.st.tone === 'alert') (c.alert++, c.route++);
      else if (r.st.tone === 'pickup') c.pickup++;
      else if (r.st.tone === 'done') c.done++;
      else c.prep++;
    }
    return c;
  }, [decorated]);

  // Só rola quando a lista não cabe na tela
  useEffect(() => {
    const check = () => {
      const vp = viewportRef.current;
      const list = listRef.current;
      if (!vp || !list) return;
      const single = needsScroll ? list.scrollHeight / 2 : list.scrollHeight;
      setNeedsScroll(single > vp.clientHeight + 4);
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [visible.length, fullscreen, needsScroll]);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await rootRef.current?.requestFullscreen();
    } catch {
      /* navegador recusou */
    }
  };

  const renderRow = (r: (typeof visible)[number], dup = false) => (
    <div key={(dup ? 'd-' : '') + r.id} className={`tvb-row tvb-row--${r.st.tone} ${changed.has(r.id) ? 'is-changed' : ''} ${selectedId === r.id ? 'is-selected' : ''} is-clickable`} aria-hidden={dup || undefined} role="button" tabIndex={dup ? -1 : 0} onClick={() => void selectFreight(r.id)} onKeyDown={(e) => { if (e.key === 'Enter') void selectFreight(r.id); }} title="Toque para ver o clima da rota deste frete">
      <div className="tvb-c tvb-c--logo">
        <span className="tvb-logo"><CarrierBrandLogo brand={(r.empresaMarca as any) || 'RODOVAR'} size="sm" /></span>
      </div>
      <div className="tvb-c tvb-c--proto"><FlapText text={r.protocol} /></div>
      <div className="tvb-c tvb-c--client"><strong>{r.cliente}</strong></div>
      <div className="tvb-c tvb-c--route">
        <div className="tvb-route-names">
          <span>{city(r.origem)}</span>
          <span>{city(r.destino)}</span>
        </div>
        <div className="tvb-track">
          <div className="tvb-track-fill" style={{ width: `${r.st.progress}%` }} />
          <span className="tvb-track-truck" style={{ left: `${r.st.progress}%` }}><TruckIcon size={16} /></span>
        </div>
      </div>
      <div className="tvb-c tvb-c--date"><small>Coleta</small><b>{dateBr(r.dataColetaIso)}</b></div>
      <div className="tvb-c tvb-c--date"><small>{r.st.tone === 'done' ? 'Entregue' : 'Previsão'}</small><b>{dateBr(r.st.tone === 'done' ? r.entregaComprovadaEm || r.entregaPrevistaIso : r.entregaPrevistaIso)}</b></div>
      <div className="tvb-c tvb-c--driver">
        <strong>{r.motorista || 'Motorista a definir'}</strong>
        <small>{r.placa || '—'}</small>
      </div>
      <div className="tvb-c tvb-c--status">
        <span className="tvb-status">
          {r.st.tone === 'alert' && <AlertTriangle size={14} />}
          {r.st.label}
        </span>
        {r.ultimaLocalizacao && <small className="tvb-where">{r.ultimaLocalizacao}</small>}
      </div>
    </div>
  );

  const duration = Math.max(20, visible.length * 3.2);
  const sky = skyAt(sceneMinutes);
  const selectedRow = decorated.find((r) => r.id === selectedId) || null;
  const ticker = decorated.filter((r) => r.st.tone !== 'prep' && r.st.tone !== 'deal').slice(0, 14);

  return (
    <div ref={rootRef} className={`tvb ${fullscreen ? 'is-fullscreen' : ''}`}>
      <div className="tvb-bg" aria-hidden="true" />
      <header className="tvb-head">
        <div className="tvb-brand">
          <RodovarLogo size="md" />
          <div>
            <h1>Painel de Fretes</h1>
            <p><i className="tvb-live" /> Operação ao vivo</p>
          </div>
        </div>
        <div className="tvb-clock">
          <strong>{now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}<em>{now.toLocaleTimeString('pt-BR', { second: '2-digit' }).padStart(2, '0')}</em></strong>
          <span>{now.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })}</span>
        </div>
        <div className="tvb-actions">
          <button type="button" className={dayCycle ? 'is-on' : ''} onClick={() => setDayCycle((d) => !d)} aria-label="Ciclo do dia" title="Mostra o dia passando (24 h em 2 minutos)"><Sunrise size={18} /> <span>Ciclo do dia</span></button>
          <button type="button" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Continuar rolagem' : 'Pausar rolagem'}>{paused ? <Play size={18} /> : <Pause size={18} />}</button>
          <button type="button" onClick={() => void toggleFullscreen()} aria-label={fullscreen ? 'Sair da tela cheia' : 'Tela cheia'}>
            {fullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />} <span>{fullscreen ? 'Sair' : 'Modo TV'}</span>
          </button>
        </div>
      </header>

      <div className="tvb-kpis">
        {([
          ['route', 'Em viagem', counts.route],
          ['pickup', 'Coleta', counts.pickup],
          ['prep', 'Preparação', counts.prep],
          ['done', 'Entregues 48h', counts.done],
          ['alert', 'Ocorrências', counts.alert],
        ] as const).map(([tone, label, n]) => (
          <button
            key={tone}
            type="button"
            className={`tvb-kpi tvb-kpi--${tone} ${tone !== 'alert' && filter === tone ? 'is-on' : ''}`}
            onClick={() => setFilter((f) => (tone === 'alert' ? (f === 'route' ? 'todos' : 'route') : f === tone ? 'todos' : (tone as Filter)))}
          >
            <strong>{n}</strong>
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="tvb-scene">
        <RoadScene
          minutes={sceneMinutes}
          weather={wx ? sceneWeatherFrom(wx.pontos[wx.pontoAtual]?.previsao || null) : null}
          highlight={
            selectedRow
              ? { protocol: selectedRow.protocol, label: selectedRow.st.label, tone: selectedRow.st.tone, kindIndex: hashIndex(selectedRow.id) }
              : null
          }
        />
        <div className="tvb-scene-time">
          {sky.phase === 'noite' ? <Moon size={14} /> : sky.phase === 'amanhecer' ? <Sunrise size={14} /> : <Sun size={14} />}
          <span>{dayCycle ? 'Ciclo do dia' : 'Agora'} · {String(Math.floor(sceneMinutes / 60)).padStart(2, '0')}:{String(Math.floor(sceneMinutes % 60)).padStart(2, '0')} · {sky.phase}</span>
        </div>
        {!selectedId && <div className="tvb-scene-hint">Toque em um frete para ver o clima da rota</div>}
        {selectedId && selectedRow && (
          <aside className={`tvb-wx tvb-wx--${(wx?.riscoGeral || 'BAIXO').toLowerCase()}`}>
            <button type="button" className="tvb-wx-close" onClick={() => void selectFreight(selectedId)} aria-label="Fechar clima"><X size={16} /></button>
            <div className="tvb-wx-head">
              <span className="tvb-wx-proto">{selectedRow.protocol}</span>
              <strong>{selectedRow.cliente}</strong>
              <small>{city(selectedRow.origem)} → {city(selectedRow.destino)}</small>
            </div>
            {wxLoading && <p className="tvb-wx-msg"><Loader2 size={16} className="tvb-spin" /> Lendo a previsão da rota…</p>}
            {wxError && <p className="tvb-wx-msg">{wxError}</p>}
            {wx && (() => {
              const now = wx.pontos[wx.pontoAtual];
              return (
                <>
                  <div className="tvb-wx-now">
                    <span className="tvb-wx-icon"><WxIcon code={now?.previsao?.codigo ?? null} size={40} /></span>
                    <div>
                      <small>{wx.pontoAtual === 0 ? 'Na saída' : wx.pontoAtual === wx.pontos.length - 1 ? 'Na chegada' : 'No caminho agora'} · {now?.local}</small>
                      <b>{now?.previsao?.tempC != null ? Math.round(now.previsao.tempC) + '°' : '—'}</b>
                      <span>{now?.descricao}</span>
                    </div>
                    <div className="tvb-wx-meta">
                      <span><Droplets size={13} /> {now?.previsao?.chanceChuva ?? 0}%</span>
                      <span><Wind size={13} /> {Math.round(now?.previsao?.rajadaKmh ?? now?.previsao?.ventoKmh ?? 0)} km/h</span>
                    </div>
                  </div>
                  <ol className="tvb-wx-points">
                    {wx.pontos.map((p, i) => (
                      <li key={i} className={`risk-${p.risco.toLowerCase()} ${i === wx.pontoAtual ? 'is-now' : ''}`}>
                        <small>{p.rotulo}</small>
                        <WxIcon code={p.previsao?.codigo ?? null} size={20} />
                        <b>{p.previsao?.tempC != null ? Math.round(p.previsao.tempC) + '°' : '—'}</b>
                        <em>{hhmm(p.horarioPrevistoIso)}</em>
                      </li>
                    ))}
                  </ol>
                  <p className="tvb-wx-foot">
                    <span className={`tvb-wx-risk risk-${wx.riscoGeral.toLowerCase()}`}>{wx.riscoGeral === 'ALTO' ? 'Risco alto' : wx.riscoGeral === 'MEDIO' ? 'Atenção' : 'Viagem tranquila'}</span>
                    ~{wx.distanciaKm} km · chegada {hhmm(wx.chegadaIso)}
                  </p>
                  {wx.pontos.some((p) => p.motivos.length) && <p className="tvb-wx-alert"><AlertTriangle size={13} /> {wx.pontos.flatMap((p) => p.motivos).slice(0, 3).join(' · ')}</p>}
                </>
              );
            })()}
          </aside>
        )}
      </div>

      <section className="tvb-board" aria-label="Lista de fretes">
        <div className="tvb-row tvb-row--head" role="row">
          <div className="tvb-c tvb-c--logo">Marca</div>
          <div className="tvb-c tvb-c--proto">Frete</div>
          <div className="tvb-c tvb-c--client">Cliente</div>
          <div className="tvb-c tvb-c--route">Rota</div>
          <div className="tvb-c tvb-c--date">Coleta</div>
          <div className="tvb-c tvb-c--date">Entrega</div>
          <div className="tvb-c tvb-c--driver">Motorista</div>
          <div className="tvb-c tvb-c--status">Status</div>
        </div>
        <div ref={viewportRef} className="tvb-viewport" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
          {visible.length === 0 ? (
            <div className="tvb-empty">{error || 'Nenhum frete neste filtro agora.'}</div>
          ) : (
            <div
              ref={listRef}
              className={`tvb-list ${needsScroll ? 'is-scrolling' : ''}`}
              style={{ animationDuration: `${duration}s`, animationPlayState: paused ? 'paused' : 'running' }}
            >
              {visible.map((r) => renderRow(r))}
              {needsScroll && visible.map((r) => renderRow(r, true))}
            </div>
          )}
        </div>
      </section>

      <footer className="tvb-ticker" aria-hidden="true">
        <span className="tvb-ticker-label">AO VIVO</span>
        <div className="tvb-ticker-track">
          <div className="tvb-ticker-move" style={{ animationDuration: `${Math.max(30, ticker.length * 6)}s` }}>
            {[...ticker, ...ticker].map((r, i) => (
              <span key={i}>
                <b>{r.protocol}</b> {r.cliente} · {r.st.label}
                {r.ultimaLocalizacao ? ` · ${r.ultimaLocalizacao}` : ` · ${city(r.origem)} → ${city(r.destino)}`}
              </span>
            ))}
            {ticker.length === 0 && <span>RODOVAR CONECTA · Juntos levando o Brasil mais longe</span>}
          </div>
        </div>
        {error && <span className="tvb-err">{error}</span>}
      </footer>
    </div>
  );
}
