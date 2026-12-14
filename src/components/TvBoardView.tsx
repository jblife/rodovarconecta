import { progBadge, type FreightMonitora } from '../lib/monitora2xr';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarClock, Clock, MapPin, Maximize2, Minimize2, Moon, Navigation, Pause, Phone, Play, Route as RouteIcon, Sun, Sunrise, Truck as TruckIcon, User, Wrench, X } from 'lucide-react';
import { kmText, roadKey, useRoadDistances } from '../lib/roadDistanceClient';
import { getAuthHeaders } from '../lib/serverApi';
import { FREIGHTS_UPDATED_EVENT } from '../lib/freightQueryCache';
import { CarrierBrandLogo } from '../lib/carrierLogos';
import { RodovarLogo } from './RodovarLogo';
import './TvBoardView.css';
import { boardStatus, type Tone } from '../lib/tvBoardStatus';
import { FLEET_PER_LANE, RoadScene, useSceneClock, type SceneArrival, type SceneDockVehicle, type SceneFleetTruck, type SceneYardVehicle } from './tv/RoadScene';
import { ARRIVAL_MS, DOCK_LEAVE_MS, stageTransitions, vehicleStage, type VehicleStage } from '../lib/tvVehicleStage';
import { subscribeRealtime } from '../lib/realtimeEvents';
import { skyAt } from '../lib/tvScene';
import { normalizePlate, type WorkshopItem, type WorkshopStatus } from '../lib/tvWorkshop';

/** "Entrega hoje", "Entrega amanhã", "Faltam 3 dias" ou "Atrasado 2 dias" (horário da Bahia). */
function deliveryCountdown(iso: string): { text: string; late: boolean } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return null;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(new Date());
  const days = Math.round((Date.parse(`${m[1]}-${m[2]}-${m[3]}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  if (days === 0) return { text: 'Entrega hoje', late: false };
  if (days === 1) return { text: 'Entrega amanhã', late: false };
  if (days > 1) return { text: `Faltam ${days} dias`, late: false };
  return { text: `Atrasado ${-days} dia${days === -1 ? '' : 's'}`, late: true };
}
const weekdayBr = (iso?: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'UTC' }) : '';
};
const hashIndex = (s: string) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

interface Row {
  viagemProtocolo?: string;
  monitora?: FreightMonitora | null;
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
  motoristaTelefone?: string;
  placa: string;
  veiculoStatus?: WorkshopStatus | '';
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

/** Chapa e munk programados no MONITORA 2XR (aparecem na hora no painel). */
const tvProg = (m?: FreightMonitora | null) => (m ? ([progBadge('chapa', m.chapa), progBadge('munk', m.munk), progBadge('guindaste', m.guindaste)].filter(Boolean) as { label: string; tone: string }[]) : []);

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
  const [oficina, setOficina] = useState<WorkshopItem[]>([]);
  const [patio, setPatio] = useState<SceneYardVehicle[]>([]);
  const [frotaNaRua, setFrotaNaRua] = useState(0);
  const [vehBusy, setVehBusy] = useState(false);
  const [vehError, setVehError] = useState('');
  const closeTimer = useRef<number | null>(null);

  const selectFreight = useCallback((id: string) => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    if (id === selectedId) {
      setSelectedId('');
      return;
    }
    setSelectedId(id);
    // Na TV, volta sozinho para a visão geral depois de 60 s
    closeTimer.current = window.setTimeout(() => setSelectedId(''), 60_000);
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
      setOficina(Array.isArray(j.oficina) ? j.oficina : []);
      setPatio(Array.isArray(j.patio) ? j.patio : []);
      setFrotaNaRua(Number(j.frotaNaRua) || 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao atualizar.');
    }
  }, []);

  // Marca o veículo do frete como quebrado / em manutenção / parado (entra na oficina) ou rodando
  const setVehicleStatus = useCallback(async (id: string, status: WorkshopStatus | '') => {
    setVehBusy(true);
    setVehError('');
    try {
      const r = await fetch(`/api/painel-fretes/${encodeURIComponent(id)}/veiculo`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ status }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Não foi possível alterar a situação do veículo.');
      await load(true);
    } catch (e) {
      setVehError(e instanceof Error ? e.message : 'Falha ao salvar.');
    } finally {
      setVehBusy(false);
    }
  }, [load]);

  useEffect(() => {
    void load(true);
    const poll = window.setInterval(() => void load(), 10000);
    const clock = window.setInterval(() => setNow(new Date()), 1000);
    const onChange = () => void load();
    window.addEventListener(FREIGHTS_UPDATED_EVENT, onChange);
    // Tempo real: o Monitoramento mudou um status (ou criou/excluiu um frete) → a cena muda na hora
    const offFlow = subscribeRealtime('fluxo', onChange);
    const onFs = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      offFlow();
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
    <div key={(dup ? 'd-' : '') + r.id} className={`tvb-row tvb-row--${r.st.tone} ${changed.has(r.id) ? 'is-changed' : ''} ${selectedId === r.id ? 'is-selected' : ''} is-clickable`} aria-hidden={dup || undefined} role="button" tabIndex={dup ? -1 : 0} onClick={() => selectFreight(r.id)} onKeyDown={(e) => { if (e.key === 'Enter') selectFreight(r.id); }} title="Toque para ver a previsão de entrega e o motorista">
      <div className="tvb-c tvb-c--logo">
        <span className="tvb-logo"><CarrierBrandLogo brand={(r.empresaMarca as any) || 'RODOVAR'} size="sm" /></span>
      </div>
      <div className="tvb-c tvb-c--proto"><FlapText text={r.protocol} />{r.viagemProtocolo && <small className="tvb-trip">🔗 {r.viagemProtocolo}</small>}{tvProg(r.monitora).map((b) => <small key={b.label} className={`tvb-prog tvb-prog--${b.tone}`}>{b.label}</small>)}</div>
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
        {r.veiculoStatus ? <small className="tvb-where"><Wrench size={11} /> Na oficina</small> : r.ultimaLocalizacao && <small className="tvb-where">{r.ultimaLocalizacao}</small>}
      </div>
    </div>
  );

  const duration = Math.max(20, visible.length * 3.2);
  const sky = skyAt(sceneMinutes);
  const selectedRow = decorated.find((r) => r.id === selectedId) || null;
  const selectedShop = selectedRow && selectedRow.veiculoStatus
    ? oficina.find((o) => o.protocol === selectedRow.protocol) || oficina.find((o) => normalizePlate(o.placa) !== '' && normalizePlate(o.placa) === normalizePlate(selectedRow.placa)) || null
    : null;
  const countdown = selectedRow && selectedRow.st.tone !== 'done' ? deliveryCountdown(selectedRow.entregaPrevistaIso) : null;
  const ticker = decorated.filter((r) => r.st.tone !== 'prep' && r.st.tone !== 'deal').slice(0, 14);

  // Um caminhão na estrada para cada frete ativo (entra quando o frete é criado, sai quando é excluído,
  // entregue ou vai para a oficina). Faixa da frente: em viagem; faixa do fundo: coleta e preparação.
  // Faixa do fundo: indo coletar / preparação. Ponto de coleta: carregando ou esperando o CT-e.
  // Faixa da frente: em viagem. Entregue: para na estrada e some.
  const stages = useMemo(() => new Map<string, VehicleStage>(decorated.map((r) => [r.id, vehicleStage(r, r.st.tone)])), [decorated]);
  const prevStages = useRef<Map<string, VehicleStage>>(new Map());
  const [leaving, setLeaving] = useState<Map<string, SceneDockVehicle>>(new Map());
  const [arrivals, setArrivals] = useState<SceneArrival[]>([]);
  useEffect(() => {
    const { leftDock, arrived } = stageTransitions(prevStages.current, stages);
    const before = prevStages.current;
    prevStages.current = stages;
    const byId = new Map(decorated.map((r) => [r.id, r]));
    if (leftDock.length) {
      setLeaving((m) => {
        const next = new Map(m);
        for (const id of leftDock) {
          const r = byId.get(id);
          if (r) next.set(id, { key: id, protocol: r.protocol, cliente: r.cliente, stage: before.get(id) === 'carregado' ? 'carregado' : 'coletando', leaving: true, kindIndex: hashIndex(id), brand: r.empresaMarca || 'RODOVAR' });
        }
        return next;
      });
      window.setTimeout(() => setLeaving((m) => {
        const next = new Map(m);
        leftDock.forEach((id) => next.delete(id));
        return next;
      }), DOCK_LEAVE_MS);
    }
    if (arrived.length) {
      const items = arrived.map((id) => byId.get(id)).filter(Boolean).map((r) => ({ key: r!.id, protocol: r!.protocol, kindIndex: hashIndex(r!.id), brand: r!.empresaMarca || 'RODOVAR' }));
      setArrivals((a) => [...a.filter((x) => !arrived.includes(x.key)), ...items].slice(-3));
      window.setTimeout(() => setArrivals((a) => a.filter((x) => !arrived.includes(x.key))), ARRIVAL_MS);
    }
  }, [stages, decorated]);
  const dock = useMemo<SceneDockVehicle[]>(() => {
    const here = decorated
      .filter((r) => !leaving.has(r.id))
      .filter((r) => stages.get(r.id) === 'coletando' || stages.get(r.id) === 'carregado')
      .map((r) => ({ key: r.id, protocol: r.protocol, cliente: r.cliente, stage: stages.get(r.id) as 'coletando' | 'carregado', kindIndex: hashIndex(r.id), brand: r.empresaMarca || 'RODOVAR', alert: r.st.tone === 'alert' }));
    // Ordem na vaga: saindo (animação de saída), carregando (equipe trabalhando), carregado esperando CT-e
    here.sort((a, b) => Number(b.stage === 'coletando') - Number(a.stage === 'coletando'));
    return [...leaving.values(), ...here];
  }, [decorated, stages, leaving]);
  const fleetAll = useMemo<SceneFleetTruck[]>(
    () =>
      decorated
        .filter((r) => (stages.get(r.id) === 'indo' || stages.get(r.id) === 'viagem') && !leaving.has(r.id))
        .map((r) => ({ id: r.id, protocol: r.protocol, tone: r.st.tone, lane: stages.get(r.id) === 'viagem' ? ('near' as const) : ('far' as const), kindIndex: hashIndex(r.id), brand: r.empresaMarca || 'RODOVAR' })),
    [decorated, stages, leaving]
  );
  const fleet = useMemo(() => fleetAll.filter((t) => t.id !== selectedId), [fleetAll, selectedId]);
  const dockCount = dock.filter((d) => !d.leaving).length;
  // Veículo na oficina leva a logo da transportadora do frete dele
  const oficinaComMarca = useMemo(
    () => oficina.map((o) => ({ ...o, brand: decorated.find((r) => r.protocol === o.protocol)?.empresaMarca || 'RODOVAR' })),
    [oficina, decorated]
  );
  const fleetHidden = Math.max(0, fleetAll.filter((t) => t.lane === 'near').length - FLEET_PER_LANE) + Math.max(0, fleetAll.filter((t) => t.lane === 'far').length - FLEET_PER_LANE);

  // Distância REAL pela estrada do frete escolhido (OpenStreetMap)
  const pares = useMemo(() => (selectedRow ? [{ origem: selectedRow.origem, destino: selectedRow.destino }] : []), [selectedRow?.origem, selectedRow?.destino]);
  const roads = useRoadDistances(pares);
  const road = selectedRow ? roads.get(roadKey(selectedRow.origem, selectedRow.destino)) : undefined;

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
          weather={null}
          workshop={oficinaComMarca}
          yard={patio}
          yardOnRoad={frotaNaRua}
          fleet={fleet}
          dock={dock}
          arrivals={arrivals}
          highlight={
            // Veículo no ponto de coleta já aparece lá (não roda na estrada)
            selectedRow && stages.get(selectedRow.id) !== 'coletando' && stages.get(selectedRow.id) !== 'carregado'
              ? { protocol: selectedRow.protocol, label: selectedRow.st.label, tone: selectedRow.st.tone, kindIndex: hashIndex(selectedRow.id), workshopKey: selectedShop?.key, brand: selectedRow.empresaMarca || 'RODOVAR' }
              : null
          }
        />
        <div className="tvb-scene-time">
          {sky.phase === 'noite' ? <Moon size={14} /> : sky.phase === 'amanhecer' ? <Sunrise size={14} /> : <Sun size={14} />}
          <span>{dayCycle ? 'Ciclo do dia' : 'Agora'} · {String(Math.floor(sceneMinutes / 60)).padStart(2, '0')}:{String(Math.floor(sceneMinutes % 60)).padStart(2, '0')} · {sky.phase}</span>
        </div>
        {!selectedId && <div className="tvb-scene-hint">Toque em um frete para ver a entrega e o motorista</div>}
        <div className="tvb-scene-count">
          <TruckIcon size={13} /> {fleetAll.length} na estrada · {dockCount} na coleta · {patio.length} no pátio · {oficina.length} na oficina{fleetHidden > 0 ? ` · +${fleetHidden} fora da tela` : ''}
        </div>
      </div>

      {selectedId && selectedRow && (
        <div className="tvb-modal" role="dialog" aria-modal="true" aria-label={`Frete ${selectedRow.protocol}`} onClick={(e) => { if (e.target === e.currentTarget) selectFreight(selectedId); }}>
          <section className={`tvb-card tvb-info--${selectedRow.st.tone}`}>
            <header className="tvb-card-head">
              <span className="tvb-card-logo"><CarrierBrandLogo brand={(selectedRow.empresaMarca as any) || 'RODOVAR'} size="sm" /></span>
              <div className="tvb-card-title">
                <span className="tvb-wx-proto">{selectedRow.protocol}{selectedRow.viagemProtocolo ? ` · 🔗 ${selectedRow.viagemProtocolo}` : ''}</span>
                <strong>{selectedRow.cliente}</strong>
                <small>{city(selectedRow.origem)} <span aria-hidden="true">→</span> {city(selectedRow.destino)}</small>
              </div>
              <span className="tvb-status tvb-card-status">{selectedRow.st.tone === 'alert' && <AlertTriangle size={14} />}{selectedRow.st.label}</span>
              <button type="button" className="tvb-wx-close" onClick={() => selectFreight(selectedId)} aria-label="Fechar detalhes"><X size={18} /></button>
            </header>

            <div className="tvb-card-progress">
              <span>Coleta {dateBr(selectedRow.dataColetaIso)}</span>
              <div className="tvb-track"><div className="tvb-track-fill" style={{ width: `${selectedRow.st.progress}%` }} /><span className="tvb-track-truck" style={{ left: `${selectedRow.st.progress}%` }}><TruckIcon size={16} /></span></div>
              <span>Entrega {dateBr(selectedRow.entregaPrevistaIso)}</span>
            </div>

            <div className="tvb-card-grid">
              <div className="tvb-info-block">
                <small><CalendarClock size={13} /> {selectedRow.st.tone === 'done' ? 'Entregue em' : 'Previsão de entrega'}</small>
                <b>{dateBr(selectedRow.st.tone === 'done' ? selectedRow.entregaComprovadaEm || selectedRow.entregaPrevistaIso : selectedRow.entregaPrevistaIso)}</b>
                <span>
                  {selectedRow.st.tone === 'done' ? 'Concluída' : weekdayBr(selectedRow.entregaPrevistaIso)}
                  {countdown && <em className={countdown.late ? 'is-late' : ''}>{countdown.text}</em>}
                </span>
                <span className="tvb-info-sub">Coleta {dateBr(selectedRow.dataColetaIso)} · {weekdayBr(selectedRow.dataColetaIso)}</span>
              </div>
              <div className="tvb-info-block">
                <small><User size={13} /> Motorista e veículo</small>
                <b className="tvb-info-name">{selectedRow.motorista || 'A definir'}</b>
                <span><TruckIcon size={13} /> {selectedRow.placa || 'Placa não informada'}</span>
                {selectedRow.motoristaTelefone && <span><Phone size={13} /> {selectedRow.motoristaTelefone}</span>}
                <span className="tvb-info-sub"><MapPin size={12} /> {selectedRow.ultimaLocalizacao || 'Sem localização informada'}</span>
              </div>
              <div className="tvb-info-block">
                <small><RouteIcon size={13} /> Rota pela estrada</small>
                <b>{kmText(road)}</b>
                {road?.status === 'ok' && road.horasCaminhao !== undefined && road.km !== undefined && road.km >= 30 && <span><Clock size={13} /> {road.horasCaminhao.toLocaleString('pt-BR')} h de direção</span>}
                <span className="tvb-info-sub"><Navigation size={12} /> Distância real (OpenStreetMap)</span>
                <span className="tvb-info-sub">Atualizado {selectedRow.atualizadoEm ? new Date(selectedRow.atualizadoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}</span>
              </div>
            </div>

            <footer className="tvb-card-foot">
              {selectedShop && <p className="tvb-info-shop"><Wrench size={14} /> Veículo na oficina · {selectedShop.label}</p>}
              {selectedRow.st.tone !== 'done' && (
                <div className="tvb-info-veh">
                  <small><Wrench size={12} /> Situação do veículo</small>
                  <div className="tvb-veh-btns">
                    {([['', 'Rodando'], ['PARADO', 'Parado'], ['MANUTENCAO', 'Manutenção'], ['QUEBRADO', 'Quebrado']] as const).map(([v, label]) => (
                      <button
                        key={v || 'ok'}
                        type="button"
                        disabled={vehBusy}
                        className={`tvb-veh-btn is-${(v || 'ok').toLowerCase()} ${(selectedRow.veiculoStatus || '') === v ? 'is-on' : ''}`}
                        onClick={() => void setVehicleStatus(selectedRow.id, v)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {vehError && <span className="tvb-veh-err">{vehError}</span>}
                </div>
              )}
              <span className="tvb-card-auto">Fecha sozinho em 60 s</span>
            </footer>
          </section>
        </div>
      )}

      <section className="tvb-board" aria-label="Lista de fretes">
        <div className="tvb-row tvb-row--head" role="row">
          <div className="tvb-c tvb-c--logo">Marca</div>
          <div className="tvb-c tvb-c--proto">Frete</div>
          <div className="tvb-c tvb-c--client">Cliente</div>
          <div className="tvb-c tvb-c--route">Rota</div>
          <div className="tvb-c tvb-c--date">Coleta</div>
          <div className="tvb-c tvb-c--date">Entrega</div>
          <div className="tvb-c tvb-c--driver">Motorista</div>
          <div className="tvb-c tvb-c--status">Situação</div>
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
