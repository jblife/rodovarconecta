import React from 'react';
import { carrierLogoForArt, type ArtLogo } from '../../lib/carrierLogos';

/**
 * Caminhões em vista lateral (SVG), com a logo da transportadora do frete no baú (RODOVAR, VL, RCK ou grupo cadastrado).
 * Tipos: baú, sider (cortina), tanque, graneleiro, refrigerado e truck (toco).
 */
export type TruckKind = 'bau' | 'sider' | 'tanque' | 'graneleiro' | 'frigorifico' | 'toco';
export const TRUCK_KINDS: TruckKind[] = ['bau', 'sider', 'tanque', 'graneleiro', 'frigorifico', 'toco'];

const CAB_COLORS = [
  { body: '#f5b800', dark: '#c48f00', light: '#ffd84d' }, // amarelo RODOVAR
  { body: '#1f2937', dark: '#0b1220', light: '#374151' }, // grafite
  { body: '#f8fafc', dark: '#cbd5e1', light: '#ffffff' }, // branco
];

function Wheel({ cx, cy = 92, r = 13 }: { cx: number; cy?: number; r?: number }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#0a0d12" />
      <circle cx={cx} cy={cy} r={r - 3.2} fill="#1f2530" />
      <g className="rt-spin" style={{ transformOrigin: `${cx}px ${cy}px` }}>
        <circle cx={cx} cy={cy} r={r - 5} fill="url(#rt-rim)" />
        {[0, 60, 120, 180, 240, 300].map((a) => (
          <rect key={a} x={cx - 0.9} y={cy - (r - 5.5)} width="1.8" height={r - 6} fill="#6b7280" transform={`rotate(${a} ${cx} ${cy})`} />
        ))}
        <circle cx={cx} cy={cy} r="2.6" fill="#111827" />
      </g>
    </g>
  );
}

/** Cavalo mecânico cara-chata (padrão das estradas brasileiras). x = início da cabine. */
function Cab({ x, color, night }: { x: number; color: (typeof CAB_COLORS)[number]; night: boolean }) {
  return (
    <g>
      {/* chassi e tanque */}
      <rect x={x - 6} y="78" width="72" height="7" rx="1.5" fill="#111827" />
      <rect x={x + 6} y="70" width="22" height="11" rx="3" fill="#9ca3af" />
      <rect x={x + 6} y="70" width="22" height="3" rx="1.5" fill="#d1d5db" />
      {/* cabine */}
      <path d={`M${x} 80 L${x} 30 Q${x} 22 ${x + 8} 21 L${x + 46} 19 Q${x + 54} 19 ${x + 56} 27 L${x + 62} 52 L${x + 63} 80 Z`} fill={color.body} />
      <path d={`M${x} 80 L${x} 30 Q${x} 22 ${x + 8} 21 L${x + 46} 19 Q${x + 54} 19 ${x + 56} 27 L${x + 62} 52 L${x + 63} 80 Z`} fill="url(#rt-cabshade)" />
      {/* defletor de ar */}
      <path d={`M${x + 4} 21 L${x + 6} 8 Q${x + 7} 4 ${x + 12} 4 L${x + 40} 4 Q${x + 46} 5 ${x + 46} 12 L${x + 46} 19`} fill={color.dark} />
      {/* janelas */}
      <path d={`M${x + 33} 26 L${x + 50} 25 Q${x + 53} 25 ${x + 54} 29 L${x + 58} 48 L${x + 33} 48 Z`} fill={night ? '#0b1626' : 'url(#rt-glass)'} />
      <rect x={x + 10} y="27" width="19" height="17" rx="2.5" fill={night ? '#0b1626' : 'url(#rt-glass)'} />
      {night && <rect x={x + 12} y="30" width="14" height="10" rx="2" fill="#ffd27a" opacity=".35" />}
      {/* porta, degraus, faixa */}
      <path d={`M${x + 8} 49 H${x + 31} V78 H${x + 8} Z`} fill="none" stroke={color.dark} strokeWidth="1.2" />
      <rect x={x + 8} y="58" width="54" height="3.2" fill="#f5b800" opacity={color.body === '#f5b800' ? 0 : 1} />
      <rect x={x + 12} y="66" width="12" height="2.2" rx="1" fill={color.dark} />
      {/* para-choque e farol */}
      <rect x={x + 56} y="70" width="10" height="11" rx="2" fill="#1f2937" />
      <rect x={x + 58} y="62" width="7" height="6" rx="1.5" className="rt-headlamp" fill="#fff7d1" />
      <rect x={x + 59} y="45" width="3" height="2" fill="#fbbf24" />
      {/* retrovisor */}
      <rect x={x + 56} y="28" width="2.4" height="14" rx="1" fill="#111827" />
      <rect x={x + 58} y="27" width="4.5" height="9" rx="1.5" fill="#111827" />
      {/* escapamento */}
      <rect x={x - 3} y="10" width="3.6" height="42" rx="1.5" fill="#9ca3af" />
      {/* para-lama */}
      <path d={`M${x + 28} 80 Q${x + 41} 64 ${x + 54} 80`} fill="#0f172a" />
    </g>
  );
}

const FlipCtx = React.createContext(false);
const BrandCtx = React.createContext<ArtLogo>(carrierLogoForArt('RODOVAR'));
function LogoPanel({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const flipped = React.useContext(FlipCtx);
  const brand = React.useContext(BrandCtx);
  const cx = x + w / 2;
  // Caminhão virado para a esquerda: a logo é desvirada para continuar legível
  const unflip = flipped ? `translate(${cx * 2} 0) scale(-1 1)` : undefined;
  if (!brand.url) {
    return (
      <text x={cx} y={y + h / 2} transform={unflip} textAnchor="middle" dominantBaseline="central" fontSize={Math.min(h * 0.62, (w * 0.8) / Math.max(3, brand.sigla.length * 0.62))} fontWeight={900} fill="#10151c" fontFamily="Inter, Arial, sans-serif">
        {brand.sigla}
      </text>
    );
  }
  // Logo mais "quadrada" (RCK, VL) ganha mais altura para ficar do mesmo peso visual da RODOVAR
  const ratio = brand.crop ? brand.crop.cw / brand.crop.ch : 3;
  const lw = w * 0.8;
  const lh = h * (ratio < 4 ? 1.35 : 0.86);
  const lx = x + (w - lw) / 2;
  const ly = y + (h - lh) / 2;
  if (brand.crop) {
    const c = brand.crop;
    return (
      <g transform={unflip}>
        <svg x={lx} y={ly} width={lw} height={lh} viewBox={`${c.x} ${c.y} ${c.cw} ${c.ch}`} preserveAspectRatio="xMidYMid meet">
          <image href={brand.url} x={0} y={0} width={c.w} height={c.h} />
        </svg>
      </g>
    );
  }
  return <image href={brand.url} x={lx} y={ly} width={lw} height={lh} preserveAspectRatio="xMidYMid meet" transform={unflip} />;
}

function Trailer({ kind, night }: { kind: TruckKind; night: boolean }) {
  const tail = <rect x="6" y="66" width="5" height="6" rx="1" className="rt-taillamp" fill="#ef4444" />;
  if (kind === 'tanque') {
    return (
      <g>
        <rect x="14" y="76" width="232" height="7" fill="#111827" />
        <rect x="12" y="30" width="236" height="44" rx="22" fill="url(#rt-steel)" />
        <rect x="12" y="30" width="236" height="44" rx="22" fill="url(#rt-cabshade)" opacity=".5" />
        {[60, 120, 180].map((x) => <rect key={x} x={x} y="30" width="2" height="44" fill="#9ca3af" opacity=".6" />)}
        <rect x="70" y="40" width="120" height="24" rx="5" fill="#ffffff" opacity=".96" />
        <LogoPanel x={70} y={40} w={120} h={24} />
        <rect x="40" y="24" width="18" height="7" rx="2" fill="#6b7280" />
        <rect x="150" y="24" width="18" height="7" rx="2" fill="#6b7280" />
        {tail}
      </g>
    );
  }
  if (kind === 'graneleiro') {
    return (
      <g>
        <rect x="12" y="76" width="236" height="7" fill="#111827" />
        <path d="M14 40 Q40 22 130 22 Q220 22 246 40 Z" fill="#c8a96a" />
        <path d="M14 40 Q40 26 130 26 Q220 26 246 40 Z" fill="#a8864a" opacity=".6" />
        <rect x="12" y="38" width="236" height="38" rx="3" fill="#f8fafc" />
        {[40, 70, 100, 130, 160, 190, 220].map((x) => <rect key={x} x={x} y="38" width="1.6" height="38" fill="#cbd5e1" />)}
        <rect x="58" y="46" width="144" height="22" rx="3" fill="#ffffff" />
        <LogoPanel x={58} y={46} w={144} h={22} />
        {tail}
      </g>
    );
  }
  const box = (
    <g>
      <rect x="12" y="76" width="236" height="7" fill="#111827" />
      <rect x="10" y="16" width="240" height="60" rx="3" fill={kind === 'sider' ? '#f1f5f9' : '#fbfdff'} />
      <rect x="10" y="16" width="240" height="60" rx="3" fill="url(#rt-boxshade)" />
      <rect x="10" y="16" width="240" height="4" fill="#e2e8f0" />
      {kind === 'sider' &&
        Array.from({ length: 22 }, (_, i) => <rect key={i} x={16 + i * 10.6} y="20" width="1.4" height="54" fill="#cbd5e1" opacity=".75" />)}
      {kind !== 'sider' && [70, 130, 190].map((x) => <rect key={x} x={x} y="16" width="1.2" height="60" fill="#e2e8f0" />)}
      <rect x="40" y="30" width="180" height="32" rx="4" fill="#ffffff" opacity={kind === 'sider' ? 0.92 : 0} />
      <LogoPanel x={40} y={30} w={180} h={32} />
      <rect x="10" y="68" width="240" height="3" fill="#f5b800" />
      {tail}
    </g>
  );
  if (kind === 'frigorifico') {
    return (
      <g>
        {box}
        <rect x="244" y="22" width="10" height="34" rx="2" fill="#94a3b8" />
        {[26, 32, 38, 44, 50].map((y) => <rect key={y} x="245" y={y} width="8" height="1.4" fill="#475569" />)}
      </g>
    );
  }
  return box;
}

export function RodovarTruck({ kind, colorIndex = 0, night = false, facing = 'right', brand }: { kind: TruckKind; colorIndex?: number; night?: boolean; facing?: 'left' | 'right'; brand?: string }) {
  const logo = React.useMemo(() => carrierLogoForArt(brand), [brand]);
  const color = CAB_COLORS[colorIndex % CAB_COLORS.length];
  const isToco = kind === 'toco';
  const width = isToco ? 250 : 340;
  return (
    <svg viewBox={`0 0 ${width} 112`} className="rt-truck" aria-hidden="true">
      <defs>
        <linearGradient id="rt-rim" x1="0" x2="1">
          <stop offset="0" stopColor="#e5e7eb" />
          <stop offset="1" stopColor="#9ca3af" />
        </linearGradient>
        <linearGradient id="rt-glass" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#a5d8ff" />
          <stop offset=".55" stopColor="#3b6ea5" />
          <stop offset="1" stopColor="#1e3a5f" />
        </linearGradient>
        <linearGradient id="rt-cabshade" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".28" />
          <stop offset=".45" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".28" />
        </linearGradient>
        <linearGradient id="rt-boxshade" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".6" />
          <stop offset=".6" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".18" />
        </linearGradient>
        <linearGradient id="rt-steel" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#f3f4f6" />
          <stop offset=".4" stopColor="#cbd5e1" />
          <stop offset=".75" stopColor="#94a3b8" />
          <stop offset="1" stopColor="#64748b" />
        </linearGradient>
      </defs>
      <ellipse cx={width / 2} cy="106" rx={width / 2 - 8} ry="5" fill="#000" opacity=".35" />
      <BrandCtx.Provider value={logo}>
      <FlipCtx.Provider value={facing === 'left'}>
      <g transform={facing === 'left' ? `translate(${width} 0) scale(-1 1)` : undefined}>
      {isToco ? (
        <g>
          <g transform="translate(-6 0) scale(0.72 1)">
            <Trailer kind="bau" night={night} />
          </g>
          <Cab x={176} color={color} night={night} />
          <Wheel cx={40} />
          <Wheel cx={70} />
          <Wheel cx={218} />
        </g>
      ) : (
        <g>
          <Trailer kind={kind} night={night} />
          <rect x="248" y="74" width="20" height="6" fill="#111827" />
          <Cab x={264} color={color} night={night} />
          <Wheel cx={34} />
          <Wheel cx={62} />
          <Wheel cx={90} />
          <Wheel cx={250} />
          <Wheel cx={275} />
          <Wheel cx={305} />
        </g>
      )}
      </g>
      </FlipCtx.Provider>
      </BrandCtx.Provider>
    </svg>
  );
}
