// Distância REAL por estrada entre cidades (rota calculada no OpenStreetMap pelo OSRM).
// Nada de linha reta × fator: o km vem do traçado das rodovias. O resultado fica guardado
// em disco (data/road-distances.json), então cada par de cidades é consultado uma vez só.
// Só as coordenadas das cidades são enviadas ao serviço de rotas, nenhum dado de cliente.
import fs from 'node:fs';
import path from 'node:path';
import type { Express } from 'express';
import { locateCity } from '../lib/brCities.ts';
import { scheduleJsonFileWrite } from './localJsonWriter.ts';

export interface RoadLeg {
  km: number;
  /** Minutos de carro calculados pelo roteador (sem pausas). */
  minutosCarro: number;
  /** Horas de direção de caminhão (roteador × 1,15, mínimo 60 km/h de média). */
  horasCaminhao: number;
  fonte: 'OSRM/OpenStreetMap';
  calculadoEmIso: string;
}

export type RoadStatus = 'ok' | 'pendente' | 'indisponivel';

const OSRM_URL = process.env.OSRM_URL || 'https://router.project-osrm.org';
const AVG_TRUCK = 60;

let file = '';
let cache: Record<string, RoadLeg | { erro: string; em: number }> = {};
const geoCache = new Map<string, { lat: number; lon: number } | null>();

export function truckHours(km: number, minutosCarro: number): number {
  const h = Math.max(km / AVG_TRUCK, (minutosCarro / 60) * 1.15);
  return Math.round(h * 10) / 10;
}

const keyOf = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => `${a.lat.toFixed(3)},${a.lon.toFixed(3)}|${b.lat.toFixed(3)},${b.lon.toFixed(3)}`;

export function initRoadDistance(dataDir: string) {
  file = path.join(dataDir, 'road-distances.json');
  try {
    if (fs.existsSync(file)) cache = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
  } catch {
    cache = {};
  }
}

const persist = () => {
  if (!file) return;
  scheduleJsonFileWrite(file, () => {
    const keep: typeof cache = {};
    for (const [k, v] of Object.entries(cache)) if ('km' in v) keep[k] = v;
    return keep;
  });
};

/** Coordenadas reais da cidade: tabela própria (conferida) ou geocodificação Open-Meteo. */
export async function cityCoords(cidadeUf: string): Promise<{ lat: number; lon: number } | null> {
  const key = cidadeUf.trim().toLowerCase();
  if (!key) return null;
  if (geoCache.has(key)) return geoCache.get(key)!;
  const p = locateCity(cidadeUf);
  if (p && !p.aproximada) {
    const c = { lat: p.lat, lon: p.lng };
    geoCache.set(key, c);
    return c;
  }
  if (!p) return null;
  try {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(p.cidade)}&count=10&language=pt&country=BR`, { signal: AbortSignal.timeout(10000) });
    const j: any = await r.json();
    const results: any[] = Array.isArray(j?.results) ? j.results : [];
    const UF_NAME: Record<string, string> = { AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins' };
    const best = results.find((x) => x.admin1 === UF_NAME[p.uf]);
    const c = best ? { lat: Number(best.latitude), lon: Number(best.longitude) } : null;
    geoCache.set(key, c);
    return c;
  } catch {
    return null; // tenta de novo na próxima consulta
  }
}

// Fila: uma consulta por vez ao servidor público de rotas (respeita o limite de uso)
let chain: Promise<unknown> = Promise.resolve();
const inFlight = new Map<string, Promise<RoadLeg | null>>();

function fetchLeg(a: { lat: number; lon: number }, b: { lat: number; lon: number }): Promise<RoadLeg | null> {
  const k = keyOf(a, b);
  const running = inFlight.get(k);
  if (running) return running;
  const job = chain.then(async () => {
    try {
      const r = await fetch(`${OSRM_URL}/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=false`, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'RodovarConecta/1.0' } });
      const j: any = await r.json().catch(() => null);
      const route = j?.code === 'Ok' ? j.routes?.[0] : null;
      if (!route) {
        cache[k] = { erro: String(j?.code || r.status), em: Date.now() };
        return null;
      }
      const km = Math.round(Number(route.distance) / 1000);
      const minutosCarro = Math.round(Number(route.duration) / 60);
      const leg: RoadLeg = { km, minutosCarro, horasCaminhao: truckHours(km, minutosCarro), fonte: 'OSRM/OpenStreetMap', calculadoEmIso: new Date().toISOString() };
      cache[k] = leg;
      persist();
      return leg;
    } catch {
      cache[k] = { erro: 'rede', em: Date.now() };
      return null;
    } finally {
      await new Promise((res) => setTimeout(res, 1100));
      inFlight.delete(k);
    }
  });
  chain = job.catch(() => null);
  inFlight.set(k, job);
  return job;
}

/** Já calculado? (síncrono, sem rede). Se não estiver, agenda o cálculo em segundo plano. */
export function cachedRoadLeg(a: { lat: number; lon: number }, b: { lat: number; lon: number }): RoadLeg | null {
  const hit = cache[keyOf(a, b)] || cache[keyOf(b, a)];
  if (hit && 'km' in hit) return hit;
  if (!hit || ('erro' in hit && Date.now() - hit.em > 10 * 60_000)) void fetchLeg(a, b);
  return null;
}

/** Distância real entre duas coordenadas (espera a consulta). */
export async function roadLegBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): Promise<RoadLeg | null> {
  if (Math.abs(a.lat - b.lat) < 0.002 && Math.abs(a.lon - b.lon) < 0.002) return { km: 0, minutosCarro: 0, horasCaminhao: 0, fonte: 'OSRM/OpenStreetMap', calculadoEmIso: new Date().toISOString() };
  return cachedRoadLeg(a, b) || (await fetchLeg(a, b));
}

/** Distância real entre duas cidades "Cidade/UF". */
export async function roadLegCities(origem: string, destino: string): Promise<{ status: RoadStatus; leg: RoadLeg | null }> {
  const [a, b] = await Promise.all([cityCoords(origem), cityCoords(destino)]);
  if (!a || !b) return { status: 'indisponivel', leg: null };
  const leg = await roadLegBetween(a, b);
  return { status: leg ? 'ok' : 'indisponivel', leg };
}

export function registerRoadDistance(app: Express, requireApprovedSession: any, dataDir: string) {
  initRoadDistance(dataDir);
  // Consulta em lote: devolve o que já está pronto e calcula o resto (o cliente pergunta de novo)
  app.post('/api/rotas/distancias', requireApprovedSession, async (req: any, res: any) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const pares: { origem: string; destino: string }[] = (Array.isArray(req.body?.pares) ? req.body.pares : [])
      .slice(0, 80)
      .map((p: any) => ({ origem: String(p?.origem || '').slice(0, 80), destino: String(p?.destino || '').slice(0, 80) }));
    const limite = Date.now() + 8000;
    const out = await Promise.all(
      pares.map(async (p) => {
        const [a, b] = await Promise.all([cityCoords(p.origem), cityCoords(p.destino)]);
        if (!a || !b) return { ...p, status: 'indisponivel' as RoadStatus, motivo: 'Cidade não localizada' };
        const coordDestino = { lat: b.lat, lon: b.lon };
        if (Math.abs(a.lat - b.lat) < 0.002 && Math.abs(a.lon - b.lon) < 0.002) return { ...p, coordDestino, status: 'ok' as RoadStatus, km: 0, horasCaminhao: 0, fonte: 'OSRM/OpenStreetMap' };
        const ready = cachedRoadLeg(a, b);
        const prevErr = cache[keyOf(a, b)];
        if (!ready && prevErr && 'erro' in prevErr && Date.now() - prevErr.em < 10 * 60_000) return { ...p, coordDestino, status: 'indisponivel' as RoadStatus, motivo: 'Serviço de rotas sem resposta agora' };
        const leg = ready || (await Promise.race([fetchLeg(a, b), new Promise<null>((r) => setTimeout(() => r(null), Math.max(0, limite - Date.now())))]));
        if (leg) return { ...p, coordDestino, status: 'ok' as RoadStatus, km: leg.km, horasCaminhao: leg.horasCaminhao, fonte: leg.fonte };
        const err = cache[keyOf(a, b)];
        return { ...p, coordDestino, status: (err && 'erro' in err ? 'indisponivel' : 'pendente') as RoadStatus };
      })
    );
    res.json({ ok: true, distancias: out });
  });
}
