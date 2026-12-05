// Distância REAL por estrada (OpenStreetMap) vinda do servidor, com cache na tela
// e nova consulta automática enquanto alguma rota ainda está sendo calculada.
import { useEffect, useMemo, useState } from 'react';
import { getAuthHeaders } from './serverApi';

export interface RoadInfo {
  status: 'ok' | 'pendente' | 'indisponivel';
  km?: number;
  horasCaminhao?: number;
  coordDestino?: { lat: number; lon: number };
}

const memo = new Map<string, RoadInfo>();
export const roadKey = (origem: string, destino: string) => `${origem.trim().toLowerCase()}|${destino.trim().toLowerCase()}`;

/** Texto curto do km: "576 km", "calculando…" ou "sem rota". */
export function kmText(r?: RoadInfo | null): string {
  if (!r || r.status === 'pendente') return 'calculando…';
  if (r.status !== 'ok' || r.km === undefined) return 'sem rota';
  return r.km < 30 ? 'entrega local' : `${r.km.toLocaleString('pt-BR')} km`;
}

export function useRoadDistances(pares: { origem: string; destino: string }[]): Map<string, RoadInfo> {
  const wanted = useMemo(() => {
    const seen = new Map<string, { origem: string; destino: string }>();
    for (const p of pares) if (p.origem && p.destino) seen.set(roadKey(p.origem, p.destino), p);
    return seen;
  }, [pares]);
  const sig = [...wanted.keys()].sort().join('#');
  const [, bump] = useState(0);

  useEffect(() => {
    let alive = true;
    let tries = 0;
    let timer = 0;
    const run = async () => {
      const missing = [...wanted.entries()].filter(([k]) => memo.get(k)?.status !== 'ok' && memo.get(k)?.status !== 'indisponivel').map(([, p]) => p);
      if (!missing.length) return;
      try {
        const r = await fetch('/api/rotas/distancias', { method: 'POST', headers: getAuthHeaders(), credentials: 'include', body: JSON.stringify({ pares: missing }) });
        const j = await r.json().catch(() => ({}));
        for (const d of Array.isArray(j.distancias) ? j.distancias : []) memo.set(roadKey(d.origem, d.destino), { status: d.status, km: d.km, horasCaminhao: d.horasCaminhao, coordDestino: d.coordDestino });
      } catch {
        /* rede: tenta de novo */
      }
      if (!alive) return;
      bump((n) => n + 1);
      tries += 1;
      const pending = [...wanted.keys()].some((k) => !memo.get(k) || memo.get(k)!.status === 'pendente');
      if (pending && tries < 12) timer = window.setTimeout(() => void run(), 5000);
    };
    void run();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  const out = new Map<string, RoadInfo>();
  for (const k of wanted.keys()) {
    const v = memo.get(k);
    if (v) out.set(k, v);
  }
  return out;
}
