import React, { useEffect, useMemo, useState } from 'react';
import { RodovarTruck, TRUCK_KINDS, type TruckKind } from './RodovarTrucks';
import { skyAt, type SceneWeather } from '../../lib/tvScene';
import { Birds, Clouds, Hills, Mountains, Palms, SceneDefs, Skyline, StarField, TreeLine, WindFarm } from './RoadScenery';
import './RoadScene.css';

type RGB = [number, number, number];
const toRgb = (c: string): RGB => {
  if (c.startsWith('#')) return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  const m = c.match(/\d+/g) || ['0', '0', '0'];
  return [Number(m[0]), Number(m[1]), Number(m[2])];
};
const mixC = (a: string, b: string, t: number) => {
  const A = toRgb(a);
  const B = toRgb(b);
  const k = Math.min(1, Math.max(0, t));
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(',')})`;
};
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const bell = (m: number, center: number, width: number) => clamp01(1 - Math.abs(m - center) / width);

const LAMPS = [6, 22, 38, 54, 70, 86];

interface FleetItem {
  id: string;
  protocol?: string;
  tone?: string;
  brand?: string;
  kind: TruckKind;
  color: number;
  lane: 'near' | 'far';
  duration: number;
  delay: number;
}

// Mesma velocidade e espaçamento igual em cada faixa: ninguém atravessa ninguém
const FLEET: FleetItem[] = [
  { id: 'a', kind: 'bau', color: 0, lane: 'near', duration: 14, delay: 0 },
  { id: 'c', kind: 'sider', color: 2, lane: 'near', duration: 14, delay: -4.7 },
  { id: 'e', kind: 'frigorifico', color: 1, lane: 'near', duration: 14, delay: -9.4 },
  { id: 'b', kind: 'tanque', color: 1, lane: 'far', duration: 19, delay: -2 },
  { id: 'd', kind: 'graneleiro', color: 0, lane: 'far', duration: 19, delay: -8.3 },
  { id: 'f', kind: 'toco', color: 2, lane: 'far', duration: 19, delay: -14.6 },
];

/** Um caminhão na estrada para cada frete real (near = em viagem, far = indo coletar / em preparação). */
export interface SceneFleetTruck {
  id: string;
  protocol: string;
  tone: string;
  lane: 'near' | 'far';
  kindIndex: number;
  /** Transportadora do frete: a logo dela vai no baú. */
  brand?: string;
}
export const FLEET_PER_LANE = 4;

/** Distribui os caminhões dos fretes com o mesmo espaçamento em cada faixa (ninguém atravessa ninguém). */
export function fleetFromFreights(trucks: SceneFleetTruck[]): FleetItem[] {
  const out: FleetItem[] = [];
  for (const lane of ['near', 'far'] as const) {
    const list = trucks.filter((t) => t.lane === lane).slice(0, FLEET_PER_LANE);
    // Velocidade na pista: perto mais rápido, faixa do fundo um pouco mais lenta (efeito de distância)
    const duration = lane === 'near' ? 14 : 19;
    list.forEach((t, i) =>
      out.push({ id: t.id, protocol: t.protocol, tone: t.tone, brand: t.brand, kind: TRUCK_KINDS[t.kindIndex % TRUCK_KINDS.length], color: t.kindIndex % 3, lane, duration, delay: -((duration * i) / list.length) - (lane === 'far' ? 2 : 0) })
    );
  }
  return out;
}

/** Minutos do dia no horário da Bahia; no modo "ciclo do dia" percorre 24 h em 2 minutos. */
export function useSceneClock(accelerated: boolean) {
  const realMinutes = () => {
    const parts = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Bahia', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === 'hour')?.value || 0);
    const m = Number(parts.find((p) => p.type === 'minute')?.value || 0);
    return h * 60 + m;
  };
  const [minutes, setMinutes] = useState(realMinutes);
  useEffect(() => {
    if (!accelerated) {
      setMinutes(realMinutes());
      const t = window.setInterval(() => setMinutes(realMinutes()), 20_000);
      return () => window.clearInterval(t);
    }
    const start = Date.now();
    const base = realMinutes();
    const t = window.setInterval(() => setMinutes((base + ((Date.now() - start) / 120_000) * 1440) % 1440), 100);
    return () => window.clearInterval(t);
  }, [accelerated]);
  return minutes;
}

export interface SceneWorkshopVehicle {
  key: string;
  placa: string;
  label: string;
  status: 'QUEBRADO' | 'MANUTENCAO' | 'PARADO';
  protocol: string;
  brand?: string;
}

/** Celular (tela estreita): a oficina desenha só 1 veículo. */
function useNarrow(max = 820): boolean {
  const q = `(max-width:${max}px)`;
  const [narrow, setNarrow] = React.useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches);
  React.useEffect(() => {
    const m = window.matchMedia?.(q);
    if (!m) return;
    const on = () => setNarrow(m.matches);
    on();
    m.addEventListener?.('change', on);
    return () => m.removeEventListener?.('change', on);
  }, [q]);
  return narrow;
}

/** Veículos além dos 2 desenhados: só a numeração (3, 4, 5…) com placa/protocolo e o status. */
function OverflowList({ items, start = 3, tone, maxLines = 4 }: { items: { key: string; id: string; status: string }[]; start?: number; tone: 'shop' | 'yard'; maxLines?: number }) {
  if (!items.length) return null;
  const lines = items.slice(0, Math.max(0, maxLines));
  const rest = items.length - lines.length;
  return (
    <ol className={`rs-more rs-more--${tone}`} start={start} aria-label={`Mais ${items.length} veículo(s)`}>
      {lines.map((it, i) => (
        <li key={it.key}>
          <b>{start + i}</b>
          <span className="rs-more-id">{it.id}</span>
          <span className="rs-more-st">{it.status}</span>
        </li>
      ))}
      {rest > 0 && <li className="rs-more-rest">+{rest} veículo{rest > 1 ? 's' : ''}</li>}
    </ol>
  );
}

/** Oficina na beira da estrada: veículos quebrados, em manutenção ou parados ficam aqui. */
function Workshop({ vehicles, focusKey, night }: { vehicles: SceneWorkshopVehicle[]; focusKey: string; night: boolean }) {
  const sorted = [...vehicles].sort((a, b) => Number(b.key === focusKey) - Number(a.key === focusKey));
  const narrow = useNarrow();
  const SHOW = narrow ? 1 : 2;
  const shown = sorted.slice(0, SHOW);
  const extra = vehicles.length - shown.length;
  return (
    <div className={`rs-shop ${vehicles.length ? 'is-busy' : ''} ${focusKey ? 'is-opening' : ''}`}>
      <div className="rs-shop-roof">
        <span className="rs-shop-sign">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" fill="currentColor" /></svg>
          MANUTENÇÃO
          {vehicles.length > 0 && <em className="rs-shop-count">{vehicles.length}</em>}
        </span>
        {vehicles.length > 0 && <i className="rs-shop-beacon" />}
      </div>
      <div className="rs-shop-bay">
        <div className="rs-shop-door" />
        {shown.length === 0 && <span className="rs-shop-free">Oficina livre</span>}
        <div className="rs-shop-slots">
          {shown.map((v, i) => (
            <div
              key={v.key === focusKey ? `${v.key}-chegando` : v.key}
              className={`rs-shop-slot is-${v.status.toLowerCase()} ${v.key === focusKey ? 'is-focus is-arriving' : ''}`}
              style={v.key === focusKey ? undefined : { animationDelay: `${i * 0.6}s` }}
            >
              <span className="rs-shop-tag">
                <b>{v.placa || v.protocol}</b> {v.label}
              </span>
              <div className="rs-shop-truck">
                <RodovarTruck kind={TRUCK_KINDS[(v.key.length + i) % TRUCK_KINDS.length]} colorIndex={i} night={night} brand={v.brand} />
                {v.status === 'QUEBRADO' && <i className="rs-shop-smoke" />}
                <i className="rs-shop-hazard" />
              </div>
            </div>
          ))}
        </div>
        {extra > 0 && <OverflowList tone="shop" start={SHOW + 1} maxLines={Math.max(1, 5 - shown.length)} items={sorted.slice(SHOW).map((v) => ({ key: v.key, id: v.placa || v.protocol, status: v.label }))} />}
      </div>
    </div>
  );
}

export interface SceneYardVehicle {
  key: string;
  placa: string;
  modelo: string;
  tipo: string;
}

/** Pátio RODOVAR (lado esquerdo): veículos da frota livres, estacionados com a placa. */
function Yard({ vehicles, night, onRoad = 0 }: { vehicles: SceneYardVehicle[]; night: boolean; onRoad?: number }) {
  const shown = vehicles.slice(0, 2);
  const extra = vehicles.length - shown.length;
  return (
    <div className={`rs-yard ${vehicles.length ? 'is-busy' : ''}`}>
      <span className="rs-yard-sign">
        <b>P</b> PÁTIO RODOVAR
        <span className="rs-sign-row">
          <em className="rs-sign-n">{vehicles.length}<i> aguardando</i></em>
          <em className="rs-sign-n rs-sign-n--blue">{onRoad}<i> na rua</i></em>
        </span>
      </span>
      <div className="rs-yard-lot">
        {shown.map((v, i) => (
          <div key={v.key} className="rs-yard-slot" style={{ animationDelay: `${i * 0.5}s` }}>
            <span className="rs-yard-tag" title={[v.placa, v.modelo, v.tipo].filter(Boolean).join(' · ')}>{v.placa}{v.tipo ? <small> · {v.tipo}</small> : null}</span>
            <RodovarTruck kind={TRUCK_KINDS[(v.key.charCodeAt(0) + i) % TRUCK_KINDS.length]} colorIndex={i} night={night} />
          </div>
        ))}
        {shown.length === 0 && <span className="rs-yard-empty">Nenhum veículo aguardando</span>}
        {extra > 0 && <OverflowList tone="yard" items={vehicles.slice(2).map((v) => ({ key: v.key, id: v.placa, status: 'Parado no pátio' }))} />}
      </div>
    </div>
  );
}

export interface SceneDockVehicle {
  key: string;
  protocol: string;
  cliente?: string;
  /** coletando = equipe carregando; carregado = esperando o CT-e para sair */
  stage: 'coletando' | 'carregado';
  /** Acabou de sair para a estrada (toca a animação de saída e some). */
  leaving?: boolean;
  kindIndex: number;
  brand?: string;
  /** Ocorrência aberta ou veículo com problema: etiqueta vermelha. */
  alert?: boolean;
}

export interface SceneArrival {
  key: string;
  protocol: string;
  kindIndex: number;
  brand?: string;
}

/** Um funcionário levando caixa da pilha até o caminhão e voltando para buscar outra. */
function Worker({ delay, vest }: { delay: number; vest: string }) {
  return (
    <span className="rs-worker" style={{ animationDelay: `${delay}s`, '--vest': vest } as React.CSSProperties}>
      <svg viewBox="0 0 20 40" className="rs-worker-body">
        <circle cx="10" cy="5" r="4" fill="#f1c27d" />
        <path d="M5.5 3.6 Q10 -.6 14.5 3.6 L14.5 4.4 L5.5 4.4 Z" fill="#FFD400" />
        <rect x="6" y="10" width="8" height="13" rx="2.5" fill="var(--vest)" />
        <rect x="6" y="15" width="8" height="1.6" fill="#e5e7eb" opacity=".9" />
        <g className="rs-worker-leg rs-worker-leg--a"><rect x="6.6" y="22" width="2.8" height="14" rx="1.3" fill="#1e3a5f" /></g>
        <g className="rs-worker-leg rs-worker-leg--b"><rect x="10.6" y="22" width="2.8" height="14" rx="1.3" fill="#1e3a5f" /></g>
        <path d="M6 12 L2.5 10 M14 12 L17.5 10" stroke="#f1c27d" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      <i className="rs-worker-box" style={{ animationDelay: `${delay}s` }} />
    </span>
  );
}

/** Ponto de coleta: veículos pequenos parados sendo carregados; quando saem, vão para a estrada. */
function CollectionDock({ vehicles, night }: { vehicles: SceneDockVehicle[]; night: boolean }) {
  // Graficamente só 1 veículo; a placa mostra a quantidade real (5, 10, 20…)
  const shown = vehicles.slice(0, 1);
  const loading = vehicles.filter((v) => v.stage === 'coletando' && !v.leaving).length;
  const waiting = vehicles.filter((v) => v.stage === 'carregado' && !v.leaving).length;
  return (
    <div className={`rs-dock ${vehicles.length ? 'is-busy' : ''}`}>
      <span className="rs-dock-sign">
        <b>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z M3 7.5 12 12l9-4.5 M12 12v9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" /></svg>
        </b>
        PONTO DE COLETA
        <span className="rs-sign-row">
          <em className="rs-sign-n">{loading}<i> coletando</i></em>
          {waiting > 0 && <em className="rs-sign-n rs-sign-n--blue">{waiting}<i> aguardando CT-e</i></em>}
        </span>
      </span>
      <div className="rs-dock-floor">
        {shown.map((v, i) => (
          <div key={v.key} className={`rs-dock-slot is-${v.stage} ${v.leaving ? 'is-leaving' : ''} ${v.alert ? 'is-alert' : ''}`} style={{ animationDelay: `${i * 0.4}s` }}>
            <span className="rs-dock-tag">
              <b>{v.protocol}</b> {v.leaving ? 'Saindo para a estrada' : v.stage === 'coletando' ? 'Carregando' : 'Carregado · aguardando CT-e'}
              {v.alert && !v.leaving && <span className="rs-dock-alert">⚠ ocorrência</span>}
            </span>
            <div className="rs-dock-bay">
              {v.stage === 'coletando' && !v.leaving && (
                <>
                  <span className="rs-dock-pile"><i /><i /><i /><i /><i /></span>
                  <Worker delay={0} vest="#f97316" />
                  <Worker delay={1.3} vest="#22c55e" />
                </>
              )}
              {v.stage === 'carregado' && !v.leaving && <span className="rs-dock-doc" title="Aguardando CT-e">CT-e</span>}
              <div className="rs-dock-truck">
                <RodovarTruck kind={v.kindIndex % 2 ? 'toco' : 'bau'} colorIndex={v.kindIndex} night={night} brand={v.brand} />
              </div>
            </div>
          </div>
        ))}
        {shown.length === 0 && <span className="rs-dock-empty">Nenhum veículo coletando</span>}
      </div>
    </div>
  );
}

export function RoadScene({
  minutes,
  weather,
  highlight,
  workshop = [],
  yard,
  yardOnRoad = 0,
  fleet,
  dock,
  arrivals = [],
}: {
  minutes: number;
  weather: SceneWeather | null;
  /** Caminhões dos fretes reais; sem esta lista a cena usa a frota decorativa. */
  fleet?: SceneFleetTruck[];
  highlight?: { protocol: string; label: string; tone: string; kindIndex: number; workshopKey?: string; brand?: string } | null;
  workshop?: SceneWorkshopVehicle[];
  /** Veículos livres da frota (pátio). Sem a lista o pátio não aparece. */
  yard?: SceneYardVehicle[];
  /** Veículos da frota própria rodando em frete (na rua). */
  yardOnRoad?: number;
  /** Veículos parados no ponto de coleta (carregando ou esperando o CT-e). Sem a lista a área não aparece. */
  dock?: SceneDockVehicle[];
  /** Fretes que acabaram de ser entregues: o caminhão para na estrada e some. */
  arrivals?: SceneArrival[];
}) {
  const sky = useMemo(() => skyAt(minutes), [minutes]);
  const trucks = useMemo(() => (fleet ? fleetFromFreights(fleet) : FLEET), [fleet]);
  const w = weather || { kind: 'clear' as const, intensity: 0, windKmh: 8 };
  const night = sky.darkness > 0.55;
  const cloudTone = w.kind === 'storm' ? 0.6 : w.kind === 'rain' || w.kind === 'drizzle' ? 0.38 : w.kind === 'fog' ? 0.15 : 0;
  const rainy = w.kind === 'rain' || w.kind === 'storm' || w.kind === 'drizzle';
  const overcast = rainy || w.kind === 'fog';
  const windFactor = Math.min(2.6, Math.max(0.6, (w.windKmh || 8) / 15));
  const farClouds = w.kind === 'clear' ? 3 : w.kind === 'clouds' ? 5 : 6;
  const nearClouds = w.kind === 'clear' ? 2 : w.kind === 'clouds' ? 4 : overcast ? 6 : 3;

  // Luz da cena: "hora dourada" no nascer/pôr do sol, luzes artificiais à noite
  const m = ((minutes % 1440) + 1440) % 1440;
  const golden = clamp01(bell(m, 380, 75) + bell(m, 1075, 85)) * (overcast ? 0.45 : 1);
  const lights = clamp01((sky.darkness - 0.35) * 2);
  const stars = overcast ? 0 : clamp01((sky.darkness - 0.5) * 2.2) * (w.kind === 'clouds' ? 0.55 : 1);
  const sunUp = sky.sunX > -10;
  const glowX = sunUp ? sky.sunX : m < 720 ? 6 : 94;
  const flare = sunUp && !overcast && w.kind !== 'clouds' ? clamp01(1 - sky.darkness * 1.6) * 0.85 : 0;

  // Nuvens: brancas de dia, douradas no pôr do sol, azul-ardósia à noite, chumbo na tempestade
  const lit0 = mixC('#ffffff', sky.sunColor, golden * 0.7);
  const cloudLit = mixC(mixC(lit0, '#2c3858', sky.darkness * 0.86), '#59606e', cloudTone);
  const cloudShade = mixC(mixC(mixC('#a9b9d2', '#7d5f86', golden * 0.45), '#0d1325', sky.darkness * 0.92), '#2f3542', cloudTone * 0.8);
  const cloudMid = mixC(cloudLit, sky.mid, 0.3);
  const [sr, sg, sb] = toRgb(sky.sunColor);

  return (
    <div
      className={`rs rs--${w.kind} ${night ? 'is-night' : ''} ${sky.lampsOn ? 'lamps-on' : ''}`}
      style={
        {
          '--sky-top': sky.top,
          '--sky-mid': sky.mid,
          '--sky-bottom': sky.bottom,
          '--dark': sky.darkness,
          '--sun-x': `${sky.sunX}%`,
          '--sun-y': `${sky.sunY}%`,
          '--moon-x': `${sky.moonX}%`,
          '--moon-y': `${sky.moonY}%`,
          '--sun-color': sky.sunColor,
          '--sun-rgb': `${sr},${sg},${sb}`,
          '--golden': golden,
          '--lights': lights,
          '--stars': stars,
          '--glow-x': `${glowX}%`,
          '--flare': flare,
          '--rim': golden > 0.08 ? sky.sunColor : '#c9d7ff',
          '--rim-o': Math.max(golden * 0.75, lights * 0.22),
          '--cl-lit': cloudLit,
          '--cl-mid': cloudMid,
          '--cl-shade': cloudShade,
          '--cl-rim': `rgba(${sr},${sg},${sb},${(golden * 0.55).toFixed(2)})`,
          '--cloud-tone': cloudTone,
          '--wind': windFactor,
          '--rain-opacity': w.kind === 'drizzle' ? 0.35 : w.kind === 'storm' ? 0.95 : w.kind === 'rain' ? 0.6 + 0.35 * Math.min(1, w.intensity) : 0,
          '--fog-opacity': w.kind === 'fog' ? 0.75 : w.kind === 'storm' ? 0.25 : rainy ? 0.15 : 0,
        } as React.CSSProperties
      }
      aria-hidden="true"
    >
      <SceneDefs />
      {/* Céu */}
      <div className="rs-sky" />
      <div className="rs-milkyway" />
      <StarField />
      <div className="rs-meteors">
        <i className="rs-meteor" />
        <i className="rs-meteor rs-meteor--2" />
      </div>
      <div className="rs-horizon" />
      <div className="rs-sun">
        <i className="rs-sun-rays" />
      </div>
      <div className="rs-flare">
        <i style={{ '--k': 0.55, '--s': 1 } as React.CSSProperties} />
        <i style={{ '--k': 0.85, '--s': 0.45 } as React.CSSProperties} />
        <i style={{ '--k': 1.25, '--s': 1.8 } as React.CSSProperties} />
      </div>
      <div className="rs-moon" />
      <Clouds count={farClouds} layer="far" windFactor={windFactor} />
      <div className="rs-plane">
        <i className="rs-plane-body">
          <b className="rs-strobe" />
          <b className="rs-nav" />
        </i>
      </div>
      <Birds />
      <Clouds count={nearClouds} layer="near" windFactor={windFactor} />

      {/* Paisagem, de trás para frente */}
      <Mountains />
      <Skyline />
      <div className="rs-haze" />
      <WindFarm />
      <Hills />
      <TreeLine />
      <Palms />
      <div className="rs-night-tint" />

      {/* Postes de LED */}
      <div className="rs-lamps">
        {LAMPS.map((x) => (
          <span key={x} className="rs-lamp" style={{ left: `${x}%` }}>
            <svg viewBox="0 0 60 200" className="rs-lamp-pole">
              <path d="M7.6 200 L8.6 16 L11.4 16 L12.4 200 Z" />
              <path d="M10 17 Q11 5 34 7.4 L34 9.8 Q13 8.4 11.6 18 Z" />
              <rect x="32" y="5.6" width="24" height="6" rx="2.4" />
              <rect className="rs-lamp-led" x="35" y="10.6" width="18" height="2" rx="1" />
              <rect x="5" y="195" width="10" height="5" rx="1" />
            </svg>
            <i className="rs-lamp-cone" />
          </span>
        ))}
      </div>
      {yard && <Yard vehicles={yard} night={night} onRoad={yardOnRoad} />}
      {dock && <CollectionDock vehicles={dock} night={night} />}
      <Workshop vehicles={workshop} focusKey={highlight?.workshopKey || ''} night={night} />

      {/* Rodovia */}
      <div className="rs-road">
        <div className="rs-guard" />
        <div className="rs-road-shade" />
        <div className="rs-wear" />
        <div className="rs-sheen" />
        <div className="rs-shoulder rs-shoulder--top" />
        <div className="rs-shoulder rs-shoulder--bottom" />
        <div className="rs-lane rs-lane--edge-top" />
        <div className="rs-lane rs-lane--center" />
        <div className="rs-studs" />
        <div className="rs-lane rs-lane--edge-bottom" />
        {LAMPS.map((x) => (
          <i key={x} className="rs-pool" style={{ left: `calc(${x}% + var(--scene-h) * .0765)` }} />
        ))}
        <div className="rs-wet" />
        <div className="rs-truckline rs-truckline--far">
          {trucks.filter((f) => f.lane === 'far').map((f) => (
            <div key={f.id} className={`rs-vehicle rs-vehicle--far ${f.tone ? `tone-${f.tone}` : ''}`} style={{ animationDuration: `${f.duration}s`, animationDelay: `${f.delay}s` }}>
              <div className="rs-body">
                {f.protocol && <span className="rs-fleet-tag">{f.protocol}</span>}
                <i className="rs-beam" />
                <RodovarTruck kind={f.kind} colorIndex={f.color} night={night} facing={f.lane === 'far' ? 'left' : 'right'} brand={f.brand} />
              </div>
            </div>
          ))}
        </div>
        <div className="rs-truckline rs-truckline--near">
          {trucks.filter((f) => f.lane === 'near').map((f) => (
            <div key={f.id} className={`rs-vehicle ${f.tone ? `tone-${f.tone}` : ''}`} style={{ animationDuration: `${f.duration}s`, animationDelay: `${f.delay}s` }}>
              <div className="rs-body">
                {f.protocol && <span className="rs-fleet-tag">{f.protocol}</span>}
                <i className="rs-beam" />
                <RodovarTruck kind={f.kind} colorIndex={f.color} night={night} facing={f.lane === 'far' ? 'left' : 'right'} brand={f.brand} />
              </div>
            </div>
          ))}
          {arrivals.map((a) => (
            <div key={`chegada-${a.key}`} className="rs-vehicle rs-vehicle--arrive tone-done">
              <div className="rs-body">
                <span className="rs-hero-tag">
                  <b>{a.protocol}</b> ✓ Entregue
                </span>
                <RodovarTruck kind={TRUCK_KINDS[a.kindIndex % TRUCK_KINDS.length]} colorIndex={a.kindIndex} night={night} brand={a.brand} />
              </div>
            </div>
          ))}
          {highlight && !highlight.workshopKey && (
            <div className={`rs-vehicle rs-vehicle--hero tone-${highlight.tone}`}>
              <div className="rs-body">
                <span className="rs-hero-tag">
                  <b>{highlight.protocol}</b> {highlight.label}
                </span>
                <i className="rs-beam" />
                <RodovarTruck kind={TRUCK_KINDS[highlight.kindIndex % TRUCK_KINDS.length]} colorIndex={highlight.kindIndex} night={night} brand={highlight.brand} />
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="rs-fog" />
      <div className="rs-rain rs-rain--back" />
      <div className="rs-rain rs-rain--front" />
      {w.kind === 'storm' && <div className="rs-lightning" />}
      <div className="rs-post" />
    </div>
  );
}
