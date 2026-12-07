// Mapa leve (sem biblioteca): blocos do OpenStreetMap, linha da estrada, origem, destino
// e o caminhão do motorista ao vivo. Arrasta com o dedo/mouse, zoom por botões, roda do mouse e duplo toque.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Minus, Plus } from 'lucide-react';
import './TrackingMap.css';

export type LatLng = [number, number];
export interface TrackingMapProps {
  origem?: LatLng | null;
  destino?: LatLng | null;
  motorista?: (LatLng & {}) | null;
  motoristaLabel?: string;
  motoristaPrecisaoM?: number | null;
  linha?: LatLng[];
  rastro?: LatLng[];
  origemLabel?: string;
  destinoLabel?: string;
  className?: string;
}

const TILE = 256;
const MIN_Z = 3;
const MAX_Z = 17;
const tileUrl = (z: number, x: number, y: number) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;

/** Projeção Web Mercator: lat/lng → pixel no mundo no zoom z. */
export function project([lat, lng]: LatLng, z: number): [number, number] {
  const s = TILE * 2 ** z;
  const sin = Math.min(Math.max(Math.sin((lat * Math.PI) / 180), -0.9999), 0.9999);
  return [((lng + 180) / 360) * s, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s];
}
export function unproject([x, y]: [number, number], z: number): LatLng {
  const s = TILE * 2 ** z;
  const lng = (x / s) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / s;
  return [(180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), lng];
}
/** Maior zoom em que todos os pontos cabem na área (com margem). */
export function fitZoom(points: LatLng[], w: number, h: number, pad = 56): number {
  if (points.length < 2) return 12;
  for (let z = 15; z >= MIN_Z; z--) {
    const px = points.map((p) => project(p, z));
    const xs = px.map((p) => p[0]);
    const ys = px.map((p) => p[1]);
    if (Math.max(...xs) - Math.min(...xs) <= w - pad * 2 && Math.max(...ys) - Math.min(...ys) <= h - pad * 2) return z;
  }
  return MIN_Z;
}
const centerOf = (points: LatLng[]): LatLng => {
  const lats = points.map((p) => p[0]);
  const lngs = points.map((p) => p[1]);
  return [(Math.min(...lats) + Math.max(...lats)) / 2, (Math.min(...lngs) + Math.max(...lngs)) / 2];
};

export function TrackingMap({ origem, destino, motorista, motoristaLabel, motoristaPrecisaoM, linha = [], rastro = [], origemLabel, destinoLabel, className }: TrackingMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 600, h: 360 });
  const fitPoints = useMemo(() => [origem, destino, motorista].filter(Boolean) as LatLng[], [origem, destino, motorista]);
  const [view, setView] = useState<{ z: number; c: LatLng } | null>(null);
  const userMoved = useRef(false);
  const drag = useRef<{ x: number; y: number; c: [number, number] } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.max(200, e.contentRect.width), h: Math.max(200, e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = useCallback(() => {
    if (!fitPoints.length) return;
    // Com o motorista ao vivo, centraliza nele com zoom de estrada; senão mostra a rota toda
    const z = fitPoints.length === 1 ? 12 : fitZoom(fitPoints, size.w, size.h);
    setView({ z, c: fitPoints.length === 1 ? fitPoints[0] : centerOf(fitPoints) });
  }, [fitPoints, size.w, size.h]);
  useEffect(() => {
    if (!userMoved.current) fit();
  }, [fit]);

  const v = view || { z: 4, c: [-14.2, -51.9] as LatLng };
  const [cx, cy] = project(v.c, v.z);
  const left = cx - size.w / 2;
  const top = cy - size.h / 2;
  const toScreen = (p: LatLng) => {
    const [x, y] = project(p, v.z);
    return [x - left, y - top] as [number, number];
  };

  const tiles = useMemo(() => {
    const out: { key: string; src: string; x: number; y: number }[] = [];
    const n = 2 ** v.z;
    for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + size.w) / TILE); tx++)
      for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + size.h) / TILE); ty++) {
        if (ty < 0 || ty >= n) continue;
        const wx = ((tx % n) + n) % n;
        out.push({ key: `${v.z}-${tx}-${ty}`, src: tileUrl(v.z, wx, ty), x: tx * TILE - left, y: ty * TILE - top });
      }
    return out;
  }, [v.z, left, top, size.w, size.h]);

  const zoomBy = (d: number, at?: [number, number]) => {
    userMoved.current = true;
    setView((cur) => {
      const c = cur || v;
      const z = Math.min(MAX_Z, Math.max(MIN_Z, c.z + d));
      if (z === c.z) return c;
      if (!at) return { z, c: c.c };
      // Mantém o ponto sob o cursor no mesmo lugar
      const [px, py] = project(c.c, c.z);
      const worldAt: [number, number] = [px - size.w / 2 + at[0], py - size.h / 2 + at[1]];
      const geoAt = unproject(worldAt, c.z);
      const [nx, ny] = project(geoAt, z);
      return { z, c: unproject([nx - at[0] + size.w / 2, ny - at[1] + size.h / 2], z) };
    });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, c: project(v.c, v.z) };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    userMoved.current = true;
    const d = drag.current;
    setView({ z: v.z, c: unproject([d.c[0] - (e.clientX - d.x), d.c[1] - (e.clientY - d.y)], v.z) });
  };
  const onPointerUp = () => (drag.current = null);
  const onWheel = (e: React.WheelEvent) => {
    const r = box.current!.getBoundingClientRect();
    zoomBy(e.deltaY < 0 ? 1 : -1, [e.clientX - r.left, e.clientY - r.top]);
  };

  const path = (pts: LatLng[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${toScreen(p).map((n) => n.toFixed(1)).join(',')}`).join(' ');
  const road = linha.length > 1 ? linha : origem && destino ? [origem, destino] : [];
  const mPx = motorista ? toScreen(motorista) : null;
  const metersPerPx = motorista ? (156543.03392 * Math.cos((motorista[0] * Math.PI) / 180)) / 2 ** v.z : 0;
  const accuracyPx = motorista && motoristaPrecisaoM ? Math.min(240, motoristaPrecisaoM / metersPerPx) : 0;

  return (
    <div
      ref={box}
      className={`tkm ${className || ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={onWheel}
      onDoubleClick={(e) => {
        const r = box.current!.getBoundingClientRect();
        zoomBy(1, [e.clientX - r.left, e.clientY - r.top]);
      }}
      role="img"
      aria-label={`Mapa do frete${motoristaLabel ? `: motorista em ${motoristaLabel}` : ''}`}
    >
      <div className="tkm-tiles" aria-hidden="true">
        {tiles.map((t) => (
          <img key={t.key} src={t.src} alt="" draggable={false} loading="lazy" decoding="async" style={{ transform: `translate(${t.x}px, ${t.y}px)` }} />
        ))}
      </div>
      <svg className="tkm-svg" width={size.w} height={size.h} aria-hidden="true">
        {road.length > 1 && (
          <>
            <path d={path(road)} className="tkm-road-casing" />
            <path d={path(road)} className={linha.length > 1 ? 'tkm-road' : 'tkm-road tkm-road--straight'} />
          </>
        )}
        {rastro.length > 1 && <path d={path(rastro)} className="tkm-trail" />}
        {accuracyPx > 8 && mPx && <circle cx={mPx[0]} cy={mPx[1]} r={accuracyPx} className="tkm-accuracy" />}
      </svg>
      {origem && (
        <span className="tkm-pin tkm-pin--origin" style={{ transform: `translate(${toScreen(origem)[0]}px, ${toScreen(origem)[1]}px)` }} title={origemLabel}>
          <i>A</i>
          {origemLabel && <b>{origemLabel}</b>}
        </span>
      )}
      {destino && (
        <span className="tkm-pin tkm-pin--dest" style={{ transform: `translate(${toScreen(destino)[0]}px, ${toScreen(destino)[1]}px)` }} title={destinoLabel}>
          <i>B</i>
          {destinoLabel && <b>{destinoLabel}</b>}
        </span>
      )}
      {mPx && (
        <span className="tkm-truck" style={{ transform: `translate(${mPx[0]}px, ${mPx[1]}px)` }} title={motoristaLabel}>
          <span className="tkm-truck-pulse" />
          <span className="tkm-truck-dot">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" /><path d="M15 18H9" /><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14" /><circle cx="17" cy="18" r="2" /><circle cx="7" cy="18" r="2" /></svg>
          </span>
          {motoristaLabel && <b>{motoristaLabel}</b>}
        </span>
      )}
      <div className="tkm-controls" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" aria-label="Aproximar" onClick={() => zoomBy(1)}><Plus size={17} /></button>
        <button type="button" aria-label="Afastar" onClick={() => zoomBy(-1)}><Minus size={17} /></button>
        <button type="button" aria-label="Centralizar no frete" onClick={() => ((userMoved.current = false), fit())}><Crosshair size={16} /></button>
      </div>
      <a className="tkm-attr" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" onPointerDown={(e) => e.stopPropagation()}>
        © OpenStreetMap
      </a>
    </div>
  );
}
