import React, { useEffect, useMemo, useState } from 'react';
import { RodovarTruck, TRUCK_KINDS, type TruckKind } from './RodovarTrucks';
import { skyAt, type SceneWeather } from '../../lib/tvScene';
import './RoadScene.css';

interface FleetItem {
  id: string;
  kind: TruckKind;
  color: number;
  lane: 'near' | 'far';
  duration: number;
  delay: number;
}

// Mesma velocidade e espaçamento igual em cada faixa: ninguém atravessa ninguém
const FLEET: FleetItem[] = [
  { id: 'a', kind: 'bau', color: 0, lane: 'near', duration: 30, delay: 0 },
  { id: 'c', kind: 'sider', color: 2, lane: 'near', duration: 30, delay: -10 },
  { id: 'e', kind: 'frigorifico', color: 1, lane: 'near', duration: 30, delay: -20 },
  { id: 'b', kind: 'tanque', color: 1, lane: 'far', duration: 39, delay: -4 },
  { id: 'd', kind: 'graneleiro', color: 0, lane: 'far', duration: 39, delay: -17 },
  { id: 'f', kind: 'toco', color: 2, lane: 'far', duration: 39, delay: -30 },
];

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
}

/** Oficina na beira da estrada: veículos quebrados, em manutenção ou parados ficam aqui. */
function Workshop({ vehicles, focusKey, night }: { vehicles: SceneWorkshopVehicle[]; focusKey: string; night: boolean }) {
  const sorted = [...vehicles].sort((a, b) => Number(b.key === focusKey) - Number(a.key === focusKey));
  const shown = sorted.slice(0, 2);
  const extra = vehicles.length - shown.length;
  return (
    <div className={`rs-shop ${vehicles.length ? 'is-busy' : ''} ${focusKey ? 'is-opening' : ''}`}>
      <div className="rs-shop-roof">
        <span className="rs-shop-sign">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" fill="currentColor" /></svg>
          MANUTENÇÃO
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
                <RodovarTruck kind={TRUCK_KINDS[(v.key.length + i) % TRUCK_KINDS.length]} colorIndex={i} night={night} />
                {v.status === 'QUEBRADO' && <i className="rs-shop-smoke" />}
                <i className="rs-shop-hazard" />
              </div>
            </div>
          ))}
        </div>
        {extra > 0 && <span className="rs-shop-more">+{extra} na oficina</span>}
      </div>
    </div>
  );
}

export function RoadScene({
  minutes,
  weather,
  highlight,
  workshop = [],
}: {
  minutes: number;
  weather: SceneWeather | null;
  highlight?: { protocol: string; label: string; tone: string; kindIndex: number; workshopKey?: string } | null;
  workshop?: SceneWorkshopVehicle[];
}) {
  const sky = useMemo(() => skyAt(minutes), [minutes]);
  const w = weather || { kind: 'clear' as const, intensity: 0, windKmh: 8 };
  const night = sky.darkness > 0.55;
  const cloudCount = w.kind === 'clear' ? 3 : w.kind === 'clouds' ? 6 : 8;
  const cloudTone = w.kind === 'storm' ? 0.55 : w.kind === 'rain' || w.kind === 'drizzle' ? 0.35 : 0;
  const rainy = w.kind === 'rain' || w.kind === 'storm' || w.kind === 'drizzle';
  const windFactor = Math.min(2.6, Math.max(0.6, (w.windKmh || 8) / 15));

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
          '--cloud-tone': cloudTone,
          '--wind': windFactor,
          '--rain-opacity': w.kind === 'drizzle' ? 0.35 : w.kind === 'storm' ? 0.95 : w.kind === 'rain' ? 0.6 + 0.35 * Math.min(1, w.intensity) : 0,
          '--fog-opacity': w.kind === 'fog' ? 0.75 : w.kind === 'storm' ? 0.25 : rainy ? 0.15 : 0,
        } as React.CSSProperties
      }
      aria-hidden="true"
    >
      <div className="rs-sky" />
      <div className="rs-stars" />
      <div className="rs-sun" />
      <div className="rs-moon" />
      <div className="rs-clouds">
        {Array.from({ length: cloudCount }, (_, i) => (
          <span key={i} className="rs-cloud" style={{ top: `${6 + ((i * 13) % 34)}%`, animationDuration: `${(70 + i * 17) / windFactor}s`, animationDelay: `${-i * 19}s`, transform: `scale(${0.6 + ((i * 7) % 5) / 6})` }} />
        ))}
      </div>
      <svg className="rs-mountains" viewBox="0 0 1600 200" preserveAspectRatio="none">
        <path d="M0 140 L120 90 L230 120 L360 60 L480 115 L600 80 L720 128 L860 70 L990 118 L1110 75 L1240 122 L1370 84 L1500 116 L1600 92 L1600 200 L0 200 Z" />
      </svg>
      <svg className="rs-hills" viewBox="0 0 1600 200" preserveAspectRatio="none">
        <path d="M0 150 Q160 110 320 145 T640 140 T960 150 T1280 135 T1600 148 L1600 200 L0 200 Z" />
      </svg>
      <div className="rs-trees" />
      <div className="rs-lamps">
        {[6, 22, 38, 54, 70, 86].map((x) => (
          <span key={x} className="rs-lamp" style={{ left: `${x}%` }}>
            <i className="rs-lamp-glow" />
          </span>
        ))}
      </div>
      <Workshop vehicles={workshop} focusKey={highlight?.workshopKey || ''} night={night} />
      <div className="rs-road">
        <div className="rs-guard" />
        <div className="rs-lane rs-lane--edge-top" />
        <div className="rs-lane rs-lane--center" />
        <div className="rs-lane rs-lane--edge-bottom" />
        <div className="rs-wet" />
        <div className="rs-truckline rs-truckline--far">
          {FLEET.filter((f) => f.lane === 'far').map((f) => (
            <div key={f.id} className="rs-vehicle rs-vehicle--far" style={{ animationDuration: `${f.duration}s`, animationDelay: `${f.delay}s` }}>
              <div className="rs-body">
                <i className="rs-beam" />
                <RodovarTruck kind={f.kind} colorIndex={f.color} night={night} facing={f.lane === 'far' ? 'left' : 'right'} />
              </div>
            </div>
          ))}
        </div>
        <div className="rs-truckline rs-truckline--near">
          {FLEET.filter((f) => f.lane === 'near').map((f) => (
            <div key={f.id} className="rs-vehicle" style={{ animationDuration: `${f.duration}s`, animationDelay: `${f.delay}s` }}>
              <div className="rs-body">
                <i className="rs-beam" />
                <RodovarTruck kind={f.kind} colorIndex={f.color} night={night} facing={f.lane === 'far' ? 'left' : 'right'} />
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
                <RodovarTruck kind={TRUCK_KINDS[highlight.kindIndex % TRUCK_KINDS.length]} colorIndex={highlight.kindIndex} night={night} />
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="rs-night-tint" />
      <div className="rs-fog" />
      <div className="rs-rain rs-rain--back" />
      <div className="rs-rain rs-rain--front" />
      {w.kind === 'storm' && <div className="rs-lightning" />}
    </div>
  );
}
