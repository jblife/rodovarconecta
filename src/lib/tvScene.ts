// Cálculos da cena do Painel TV: cor do céu pela hora do dia e tipo de clima pela previsão.

export type SceneWeatherKind = 'clear' | 'clouds' | 'drizzle' | 'rain' | 'storm' | 'fog';
export interface SceneWeather {
  kind: SceneWeatherKind;
  intensity: number; // 0..1
  windKmh: number;
}

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a: RGB, b: RGB, t: number): string =>
  `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;

// [minuto do dia, topo, meio, horizonte, escuridão 0..1, cor do sol]
const KEYS: [number, string, string, string, number, string][] = [
  [0, '#02040b', '#07102a', '#0d1a3a', 1, '#fef3c7'],
  [270, '#03061a', '#0a1535', '#152447', 0.95, '#fef3c7'],
  [330, '#1b1f4d', '#5b3b6e', '#f08a5d', 0.6, '#ffb26b'], // aurora
  [390, '#3a6fb5', '#8fb8e8', '#ffd8a8', 0.2, '#ffd27a'], // nascer do sol
  [480, '#2f7be0', '#7fb6f0', '#cfe6ff', 0, '#fff7d6'], // manhã
  [720, '#1f6fe0', '#62a8f2', '#bfe0ff', 0, '#ffffff'], // meio-dia
  [900, '#2a72d6', '#78b2ee', '#d8ecff', 0, '#fff4c2'],
  [1000, '#3d6fc0', '#e9b36b', '#ffcf7a', 0.08, '#ffc15a'], // sol da tarde
  [1060, '#3a3f86', '#e0773f', '#ff9a4d', 0.3, '#ff8a3d'], // pôr do sol
  [1110, '#1d1d4f', '#5a2f5f', '#a84a3c', 0.65, '#ff7a3d'], // anoitecer
  [1170, '#070b22', '#101a3d', '#1d2a52', 0.92, '#fef3c7'],
  [1440, '#02040b', '#07102a', '#0d1a3a', 1, '#fef3c7'],
];

export function skyAt(minutes: number) {
  const m = ((minutes % 1440) + 1440) % 1440;
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1][0] <= m) i++;
  const [m0, t0, mi0, b0, d0, s0] = KEYS[i];
  const [m1, t1, mi1, b1, d1, s1] = KEYS[i + 1];
  const t = m1 === m0 ? 0 : (m - m0) / (m1 - m0);
  // Sol: nasce 05:30 (330) e se põe 18:00 (1080). Lua: 18:30 → 05:00.
  const sunP = (m - 330) / (1080 - 330);
  const moonP = ((m - 1110 + 1440) % 1440) / (1440 - 1110 + 300);
  // Arco do sol/lua: no alto ao meio-dia e logo acima da serra ao nascer e ao se pôr
  const arc = (p: number) => ({ x: 6 + p * 88, y: 10 + 46 * (1 - Math.sin(Math.PI * Math.min(1, Math.max(0, p)))) });
  const sun = arc(sunP);
  const moon = arc(moonP);
  return {
    top: mix(hex(t0), hex(t1), t),
    mid: mix(hex(mi0), hex(mi1), t),
    bottom: mix(hex(b0), hex(b1), t),
    darkness: Math.round((d0 + (d1 - d0) * t) * 100) / 100,
    sunColor: mix(hex(s0), hex(s1), t),
    sunX: sunP >= -0.02 && sunP <= 1.02 ? sun.x : -20,
    sunY: sun.y,
    moonX: moonP >= 0 && moonP <= 1 ? moon.x : -20,
    moonY: moon.y,
    lampsOn: m >= 1050 || m < 345,
    phase: m < 330 || m >= 1170 ? 'noite' : m < 420 ? 'amanhecer' : m < 960 ? 'dia' : m < 1080 ? 'tarde' : 'anoitecer',
  };
}

/** Converte a previsão (código WMO, chuva, visibilidade, vento) no clima da animação. */
export function sceneWeatherFrom(h: { codigo: number | null; chuvaMm: number | null; visibilidadeM: number | null; rajadaKmh: number | null; ventoKmh: number | null } | null): SceneWeather {
  if (!h) return { kind: 'clear', intensity: 0, windKmh: 8 };
  const c = h.codigo ?? 0;
  const rain = h.chuvaMm ?? 0;
  const wind = h.rajadaKmh ?? h.ventoKmh ?? 8;
  if (c >= 95) return { kind: 'storm', intensity: 1, windKmh: Math.max(wind, 40) };
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(c) || rain >= 1) return { kind: 'rain', intensity: Math.min(1, rain / 6 + (c === 65 || c === 82 ? 0.5 : 0.2)), windKmh: wind };
  if (c === 45 || c === 48 || (h.visibilidadeM !== null && h.visibilidadeM < 1000)) return { kind: 'fog', intensity: 0.8, windKmh: wind };
  if (c >= 51 && c <= 57) return { kind: 'drizzle', intensity: 0.3, windKmh: wind };
  if (c === 2 || c === 3) return { kind: 'clouds', intensity: c === 3 ? 0.9 : 0.5, windKmh: wind };
  return { kind: 'clear', intensity: 0, windKmh: wind };
}
