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

export function RoadScene({
  minutes,
  weather,
  highlight,
}: {
  minutes: number;
  weather: SceneWeather | null;
  highlight?: { protocol: string; label: string; tone: string; kindIndex: number } | null;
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
          {highlight && (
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
