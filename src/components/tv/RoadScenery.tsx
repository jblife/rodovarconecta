import React, { useMemo } from 'react';

/**
 * Cenário procedural do Painel TV: estrelas, serras, cidade, parque eólico,
 * coqueiros e nuvens. Tudo gerado uma única vez (sementes fixas) e animado só
 * com transform/opacity, para continuar leve em TV.
 */

/** Gerador pseudoaleatório com semente (mulberry32): mesmo desenho em toda carga. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Linha de serra natural por deslocamento do ponto médio, em viewBox 1600 x 200. */
function ridge(seed: number, base: number, amp: number, rough: number) {
  const r = rng(seed);
  // Picos principais primeiro, depois detalhe fino por subdivisão
  let pts = Array.from({ length: 9 }, () => base + (r() - 0.5) * amp);
  let a = amp * 0.45;
  for (let s = 0; s < 5; s++) {
    const next: number[] = [];
    for (let i = 0; i < pts.length - 1; i++) next.push(pts[i], (pts[i] + pts[i + 1]) / 2 + (r() - 0.5) * a);
    next.push(pts[pts.length - 1]);
    pts = next;
    a *= rough;
  }
  const dx = 1600 / (pts.length - 1);
  const line = pts.map((y, i) => `${i ? 'L' : 'M'}${(i * dx).toFixed(1)} ${Math.min(196, y).toFixed(1)}`).join(' ');
  return { fill: `${line} L1600 200 L0 200 Z`, line };
}

export function StarField() {
  const groups = useMemo(() => {
    const r = rng(7);
    const tints = ['#ffffff', '#ffffff', '#ffffff', '#dbe8ff', '#fff1d6', '#cfe0ff'];
    const out: { x: number; y: number; s: number; c: string }[][] = [[], [], []];
    for (let i = 0; i < 170; i++) {
      const big = r() > 0.92;
      out[i % 3].push({ x: r() * 1600, y: Math.pow(r(), 1.35) * 300, s: big ? 1.6 + r() * 1.1 : 0.45 + r() * 0.9, c: tints[Math.floor(r() * tints.length)] });
    }
    return out;
  }, []);
  return (
    <svg className="rs-stars" viewBox="0 0 1600 400" preserveAspectRatio="xMidYMin slice">
      {groups.map((g, gi) => (
        <g key={gi} className={`rs-stars-g rs-stars-g${gi}`}>
          {g.map((st, i) => (
            <circle key={i} cx={st.x} cy={st.y} r={st.s} fill={st.c} />
          ))}
        </g>
      ))}
    </svg>
  );
}

export function Mountains() {
  const far = useMemo(() => ridge(11, 72, 96, 0.55), []);
  const near = useMemo(() => ridge(23, 112, 70, 0.52), []);
  return (
    <>
      <svg className="rs-mtn rs-mtn--far" viewBox="0 0 1600 200" preserveAspectRatio="none">
        <path className="rs-mtn-fill" d={far.fill} />
        <path className="rs-mtn-rim" d={far.line} />
      </svg>
      <svg className="rs-mtn rs-mtn--near" viewBox="0 0 1600 200" preserveAspectRatio="none">
        <path className="rs-mtn-fill" d={near.fill} />
        <path className="rs-mtn-rim" d={near.line} />
      </svg>
    </>
  );
}

/** Silhueta de cidade ao longe, com janelas que acendem à noite. */
export function Skyline() {
  const { buildings, windows, beacons } = useMemo(() => {
    const r = rng(42);
    const b: { x: number; w: number; h: number; top: number }[] = [];
    const win: { x: number; y: number; cool: boolean }[] = [];
    const bc: { x: number; y: number }[] = [];
    let x = 140;
    while (x < 1050) {
      const center = 1 - Math.abs((x - 600) / 460);
      const w = 18 + r() * 34;
      const h = 14 + r() * 30 + center * (30 + r() * 38);
      b.push({ x, w, h, top: 100 - h });
      for (let wy = 100 - h + 4; wy < 96; wy += 5) {
        for (let wx = x + 3; wx < x + w - 3; wx += 5) {
          if (r() < 0.3) win.push({ x: wx, y: wy, cool: r() < 0.25 });
        }
      }
      if (h > 62) bc.push({ x: x + w / 2, y: 100 - h - 7 });
      x += w + (r() < 0.25 ? 6 + r() * 14 : 1);
    }
    return { buildings: b, windows: win, beacons: bc };
  }, []);
  return (
    <svg className="rs-skyline" viewBox="0 0 2400 100" preserveAspectRatio="none">
      {buildings.map((bd, i) => (
        <rect key={i} className="rs-bld" x={bd.x} y={bd.top} width={bd.w} height={bd.h + 2} />
      ))}
      {beacons.map((bc, i) => (
        <g key={`a${i}`}>
          <rect className="rs-bld" x={bc.x - 0.6} y={bc.y} width="1.2" height="7" />
          <circle className="rs-beacon-red" cx={bc.x} cy={bc.y} r="1.6" style={{ animationDelay: `${i * 0.35}s` }} />
        </g>
      ))}
      <g className="rs-windows">
        {windows.map((w, i) => (
          <rect key={i} x={w.x} y={w.y} width="2.4" height="2" fill={w.cool ? '#cfe6ff' : '#ffd98a'} />
        ))}
      </g>
    </svg>
  );
}

const TURBINES = [
  { x: 40.5, h: 24, d: 0 },
  { x: 45.5, h: 29, d: -1.3 },
  { x: 51, h: 22, d: -2.1 },
  { x: 56, h: 27, d: -0.6 },
  { x: 61.5, h: 20, d: -1.8 },
];

/** Parque eólico (marca registrada do sertão baiano), girando conforme o vento. */
export function WindFarm() {
  return (
    <div className="rs-turbines">
      {TURBINES.map((t, i) => (
        <svg key={i} className="rs-turbine" viewBox="0 0 60 120" style={{ left: `${t.x}%`, height: `${t.h}%` }}>
          <path className="rs-turbine-body" d="M28.7 40 L31.3 40 L32.4 120 L27.6 120 Z" />
          <rect className="rs-turbine-body" x="27" y="37.6" width="8.5" height="4" rx="1.6" />
          <g className="rs-turbine-rotor" style={{ animationDelay: `${t.d}s` }}>
            {[0, 120, 240].map((a) => (
              <path key={a} className="rs-turbine-body" d="M30 40 L28.9 13 Q30 8.5 31.1 13 Z" transform={`rotate(${a} 30 40)`} />
            ))}
            <circle className="rs-turbine-body" cx="30" cy="40" r="2" />
          </g>
          <circle className="rs-av-light" cx="33" cy="37" r="1.3" style={{ animationDelay: `${i * 0.27}s` }} />
        </svg>
      ))}
    </div>
  );
}

export function Hills() {
  const { mid, near } = useMemo(() => {
    const wave = (seed: number, base: number, amp: number) => {
      const r = rng(seed);
      let d = `M0 ${base}`;
      let x = 0;
      while (x < 1600) {
        const w = 160 + r() * 220;
        const y = base + (r() - 0.6) * amp;
        d += ` Q${(x + w / 2).toFixed(0)} ${y.toFixed(0)} ${(x + w).toFixed(0)} ${(base + (r() - 0.5) * 10).toFixed(0)}`;
        x += w;
      }
      return `${d} L1600 200 L0 200 Z`;
    };
    return { mid: wave(5, 118, 70), near: wave(9, 150, 46) };
  }, []);
  return (
    <svg className="rs-hills" viewBox="0 0 1600 200" preserveAspectRatio="none">
      <defs>
        <linearGradient id="rs-hill-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--hill-top)' }} />
          <stop offset="1" style={{ stopColor: 'var(--hill-bot)' }} />
        </linearGradient>
      </defs>
      <path d={mid} fill="url(#rs-hill-g)" opacity=".82" />
      <path d={near} fill="url(#rs-hill-g)" />
    </svg>
  );
}

export function TreeLine() {
  const d = useMemo(() => {
    const r = rng(77);
    let path = 'M0 100 L0 80';
    let x = 0;
    while (x < 2400) {
      const w = 10 + r() * 30;
      const top = 30 + r() * 42;
      const base = 74 + r() * 10;
      path += ` C${x.toFixed(0)} ${top.toFixed(0)} ${(x + w).toFixed(0)} ${top.toFixed(0)} ${(x + w).toFixed(0)} ${base.toFixed(0)}`;
      x += w * (0.55 + r() * 0.3);
    }
    return `${path} L2400 100 Z`;
  }, []);
  return (
    <svg className="rs-treeline" viewBox="0 0 2400 100" preserveAspectRatio="none">
      <path d={d} />
    </svg>
  );
}

const PALMS = [
  { x: 1.5, h: 25, flip: false, d: 0 },
  { x: 13, h: 30, flip: true, d: -1.4 },
  { x: 30.5, h: 22, flip: false, d: -2.6 },
  { x: 46.5, h: 27, flip: true, d: -0.8 },
  { x: 62, h: 21, flip: false, d: -3.2 },
];

/** Coqueiros na beira da BR, balançando com a brisa. */
export function Palms() {
  return (
    <div className="rs-palms">
      {PALMS.map((p, i) => (
        <svg key={i} className="rs-palm" viewBox="0 0 80 120" style={{ left: `${p.x}%`, height: `${p.h}%`, transform: p.flip ? 'scaleX(-1)' : undefined }}>
          <path d="M37 120 C39 90 35 60 44 30 L48 31 C40 60 44 90 43 120 Z" />
          <g className="rs-palm-crown" style={{ animationDelay: `${p.d}s` }}>
            <path d="M46 30 C30 20 15 26 3 46 C18 31 32 28 46 33 Z" />
            <path d="M46 30 C62 18 76 24 80 44 C68 31 58 28 46 33 Z" />
            <path d="M46 30 C40 12 28 5 13 8 C30 12 38 19 46 32 Z" />
            <path d="M46 30 C54 10 66 5 79 12 C64 12 56 19 46 32 Z" />
            <path d="M46 30 C36 27 26 37 21 56 C30 41 38 35 46 33 Z" />
            <path d="M46 30 C58 28 66 39 69 57 C62 43 54 35 46 33 Z" />
            <circle cx="46" cy="32" r="3.2" />
          </g>
        </svg>
      ))}
    </div>
  );
}

const CLOUD_SHAPES: [number, number, number][][] = [
  [[36, 70, 16], [62, 60, 26], [96, 48, 34], [136, 42, 38], [176, 55, 28], [206, 66, 18]],
  [[38, 68, 17], [74, 60, 23], [112, 54, 27], [150, 57, 24], [186, 63, 19], [214, 70, 12]],
  [[60, 70, 13], [82, 60, 22], [112, 46, 30], [146, 54, 24], [172, 66, 15]],
];

/** Nuvens com volume: cada bolha iluminada por cima e sombreada na base. */
export function Clouds({ count, layer, windFactor }: { count: number; layer: 'far' | 'near'; windFactor: number }) {
  const far = layer === 'far';
  return (
    <div className={`rs-clouds rs-clouds--${layer}`}>
      {Array.from({ length: count }, (_, i) => {
        const shape = CLOUD_SHAPES[(i + (far ? 1 : 0)) % CLOUD_SHAPES.length];
        const top = far ? 4 + ((i * 11) % 22) : 10 + ((i * 17) % 26);
        const dur = ((far ? 150 : 95) + i * 23) / windFactor;
        const scale = far ? 0.55 + ((i * 7) % 4) / 10 : 0.85 + ((i * 5) % 4) / 7;
        return (
          <div key={i} className="rs-cloud-track" style={{ animationDuration: `${dur}s`, animationDelay: `${-((i * 37) % 100) / 100 * dur}s` }}>
            <svg className="rs-cloud" viewBox="0 0 240 100" style={{ top: `${top}%`, width: `calc(var(--cloud-w) * ${scale})` }}>
              <ellipse cx="122" cy="76" rx="100" ry="11" fill="var(--cl-shade)" />
              {shape.map(([cx, cy, r], k) => (
                <circle key={k} cx={cx} cy={cy} r={r} fill="url(#rs-cloud-g)" />
              ))}
            </svg>
          </div>
        );
      })}
    </div>
  );
}

/** Gradiente compartilhado das nuvens (lido pelas variáveis --cl-*). */
export function SceneDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        <linearGradient id="rs-cloud-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--cl-lit)' }} />
          <stop offset=".55" style={{ stopColor: 'var(--cl-mid)' }} />
          <stop offset="1" style={{ stopColor: 'var(--cl-shade)' }} />
        </linearGradient>
      </defs>
    </svg>
  );
}

/** Revoada de pássaros cruzando o céu durante o dia. */
export function Birds() {
  return (
    <div className="rs-birds">
      <svg viewBox="0 0 120 40">
        {[
          [10, 22],
          [28, 14],
          [44, 24],
          [62, 10],
          [80, 20],
        ].map(([x, y], i) => (
          <path key={i} className="rs-bird" style={{ animationDelay: `${i * 0.13}s`, transformOrigin: `${x + 6}px ${y}px` }} d={`M${x} ${y} Q${x + 3} ${y - 4} ${x + 6} ${y} Q${x + 9} ${y - 4} ${x + 12} ${y}`} />
        ))}
      </svg>
    </div>
  );
}
