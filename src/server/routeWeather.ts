// Clima inteligente da rota: previsão na saída, ao longo do caminho e na chegada,
// com estimativa de horário pela distância (incluindo as paradas obrigatórias do motorista),
// avaliação de risco e aviso para o Comercial e para o motorista.
// Fonte: Open-Meteo (gratuita, sem chave de API).
import type { Express } from 'express';
import type { Employee, IntelligentRouteRecord } from '../types/index.ts';
import { canAccessRoteirizacao, hasPagePermission } from '../lib/permissions.ts';
import { getOrLoadLogisticsHubState } from './logisticsHubEngine.ts';
import { getUnifiedFreightsSnapshot, pushPortalNotification } from './unifiedFreightEngine.ts';
import { roadLegBetween } from './roadDistance.ts';

export type RiskLevel = 'BAIXO' | 'MEDIO' | 'ALTO';

export interface WeatherHour {
  timeIso: string;
  tempC: number | null;
  chuvaMm: number | null;
  chanceChuva: number | null;
  codigo: number | null;
  ventoKmh: number | null;
  rajadaKmh: number | null;
  visibilidadeM: number | null;
}

export interface WeatherPoint {
  rotulo: string;
  local: string;
  latitude: number;
  longitude: number;
  kmNoTrajeto: number;
  horarioPrevistoIso: string;
  previsao: WeatherHour | null;
  descricao: string;
  risco: RiskLevel;
  motivos: string[];
}

const WMO: Record<number, string> = {
  0: 'Céu limpo', 1: 'Poucas nuvens', 2: 'Parcialmente nublado', 3: 'Nublado',
  45: 'Neblina', 48: 'Neblina com geada',
  51: 'Garoa fraca', 53: 'Garoa', 55: 'Garoa forte', 56: 'Garoa congelante', 57: 'Garoa congelante forte',
  61: 'Chuva fraca', 63: 'Chuva moderada', 65: 'Chuva forte', 66: 'Chuva congelante', 67: 'Chuva congelante forte',
  71: 'Neve fraca', 73: 'Neve', 75: 'Neve forte', 77: 'Granizo fino',
  80: 'Pancadas de chuva fracas', 81: 'Pancadas de chuva', 82: 'Pancadas de chuva fortes',
  85: 'Neve em pancadas', 86: 'Neve forte em pancadas',
  95: 'Tempestade com raios', 96: 'Tempestade com granizo', 99: 'Tempestade forte com granizo',
};
export const describeWeather = (code: number | null) => (code === null ? 'Sem previsão' : WMO[code] || 'Tempo variável');

/** Velocidade média de caminhão pesado em rodovia brasileira (km/h), já considerando trechos urbanos. */
export const AVG_TRUCK_SPEED = 60;

/**
 * Horas totais de viagem a partir das horas de direção, aplicando a Lei do Motorista (13.103/2015):
 * 30 min de pausa a cada 5h30 de direção e descanso de 11h a cada 10h de direção no dia.
 */
export function travelHoursWithRests(drivingHours: number): number {
  if (drivingHours <= 0) return 0;
  const shortBreaks = Math.floor(drivingHours / 5.5) * 0.5;
  const dailyRests = Math.floor(Math.max(0, drivingHours - 0.0001) / 10) * 11;
  return drivingHours + shortBreaks + dailyRests;
}

export function estimateDrivingHours(km: number, osrmMinutes?: number): number {
  const byKm = km / AVG_TRUCK_SPEED;
  const byOsrm = osrmMinutes && osrmMinutes > 0 ? (osrmMinutes / 60) * 1.15 : 0; // caminhão anda ~15% mais devagar que o roteador
  return Math.max(byKm, byOsrm);
}

/** Avalia o risco de uma hora de previsão para quem dirige caminhão. */
export function assessRisk(h: WeatherHour | null): { risco: RiskLevel; motivos: string[] } {
  if (!h) return { risco: 'BAIXO', motivos: [] };
  const motivos: string[] = [];
  let level = 0;
  const up = (n: number, why: string) => {
    level = Math.max(level, n);
    motivos.push(why);
  };
  const c = h.codigo ?? -1;
  if (c >= 95) up(2, 'Tempestade com raios');
  else if ([65, 67, 82].includes(c)) up(2, 'Chuva forte');
  else if ([61, 63, 80, 81, 53, 55].includes(c)) up(1, 'Chuva na pista');
  if (c === 45 || c === 48) up(1, 'Neblina');
  if ((h.chuvaMm ?? 0) >= 5) up(2, `Chuva intensa (${h.chuvaMm} mm/h)`);
  else if ((h.chuvaMm ?? 0) >= 1) up(1, `Chuva (${h.chuvaMm} mm/h)`);
  if ((h.chanceChuva ?? 0) >= 80 && level < 1) up(1, `${h.chanceChuva}% de chance de chuva`);
  if ((h.rajadaKmh ?? 0) >= 60) up(2, `Rajadas de vento de ${Math.round(h.rajadaKmh!)} km/h`);
  else if ((h.rajadaKmh ?? 0) >= 45) up(1, `Vento forte (${Math.round(h.rajadaKmh!)} km/h)`);
  if (h.visibilidadeM !== null && h.visibilidadeM < 1000) up(h.visibilidadeM < 300 ? 2 : 1, `Visibilidade baixa (${Math.round(h.visibilidadeM)} m)`);
  if ((h.tempC ?? 0) >= 38) up(1, `Calor extremo (${Math.round(h.tempC!)} °C): atenção a pneus e freios`);
  return { risco: level === 2 ? 'ALTO' : level === 1 ? 'MEDIO' : 'BAIXO', motivos: [...new Set(motivos)] };
}

export function recommendations(points: WeatherPoint[]): string[] {
  const all = points.flatMap((p) => p.motivos.join(' ').toLowerCase());
  const txt = all.join(' ');
  const out: string[] = [];
  if (/tempestade/.test(txt)) out.push('Tempestade prevista: se possível, aguarde em local seguro (posto ou pátio) até passar; não pare no acostamento.');
  if (/chuva/.test(txt)) out.push('Pista molhada: reduza a velocidade, aumente a distância do veículo da frente e confira lonas e amarração da carga.');
  if (/neblina|visibilidade/.test(txt)) out.push('Neblina/visibilidade baixa: farol baixo aceso, sem pisca-alerta em movimento, velocidade reduzida.');
  if (/vento/.test(txt)) out.push('Vento forte: atenção redobrada com carga alta ou baú vazio, principalmente em pontes e serras.');
  if (/calor/.test(txt)) out.push('Calor extremo: verifique pressão dos pneus e arrefecimento; hidratação do motorista.');
  if (!out.length) out.push('Condições favoráveis no trajeto previsto. Boa viagem e respeite as pausas obrigatórias.');
  return out;
}

interface Coord {
  lat: number;
  lon: number;
}

const geoCache = new Map<string, Coord | null>();
export async function geocode(cidadeUf: string): Promise<Coord | null> {
  const key = cidadeUf.trim().toLowerCase();
  if (geoCache.has(key)) return geoCache.get(key)!;
  const name = cidadeUf.split(/[-/,]/)[0].trim();
  try {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=5&language=pt&country=BR`, { signal: AbortSignal.timeout(10000) });
    const j: any = await r.json();
    const uf = (/[-/,]\s*([A-Za-z]{2})\s*$/.exec(cidadeUf)?.[1] || '').toUpperCase();
    const UF_NAME: Record<string, string> = { BA: 'Bahia', SP: 'São Paulo', SE: 'Sergipe', AL: 'Alagoas', PE: 'Pernambuco', MG: 'Minas Gerais', RJ: 'Rio de Janeiro', ES: 'Espírito Santo', GO: 'Goiás', PR: 'Paraná', SC: 'Santa Catarina', RS: 'Rio Grande do Sul', PB: 'Paraíba', RN: 'Rio Grande do Norte', CE: 'Ceará', PI: 'Piauí', MA: 'Maranhão', TO: 'Tocantins', DF: 'Distrito Federal', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', PA: 'Pará', AM: 'Amazonas' };
    const results: any[] = Array.isArray(j?.results) ? j.results : [];
    const best = results.find((x) => !uf || x.admin1 === UF_NAME[uf]) || results[0];
    const out = best ? { lat: best.latitude, lon: best.longitude } : null;
    geoCache.set(key, out);
    return out;
  } catch {
    return null;
  }
}

const fcCache = new Map<string, { at: number; data: any }>();
export async function forecast(c: Coord): Promise<any | null> {
  const key = `${c.lat.toFixed(2)},${c.lon.toFixed(2)}`;
  const hit = fcCache.get(key);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.data;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}&hourly=temperature_2m,precipitation,precipitation_probability,weathercode,windspeed_10m,windgusts_10m,visibility&forecast_days=16&past_days=2&timezone=UTC`;
    const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!r.ok) return null;
    const data = await r.json();
    fcCache.set(key, { at: Date.now(), data });
    return data;
  } catch {
    return null;
  }
}

export function pickHour(data: any, targetIso: string): WeatherHour | null {
  const times: string[] = data?.hourly?.time || [];
  if (!times.length) return null;
  const target = Date.parse(targetIso);
  let best = -1;
  let diff = Infinity;
  for (let i = 0; i < times.length; i++) {
    const d = Math.abs(Date.parse(times[i] + 'Z') - target);
    if (d < diff) (diff = d), (best = i);
  }
  if (best < 0 || diff > 90 * 60_000) return null; // fora do alcance da previsão (16 dias)
  const v = (k: string) => (Array.isArray(data.hourly[k]) && data.hourly[k][best] !== null && data.hourly[k][best] !== undefined ? Number(data.hourly[k][best]) : null);
  return {
    timeIso: new Date(Date.parse(times[best] + 'Z')).toISOString(),
    tempC: v('temperature_2m'),
    chuvaMm: v('precipitation'),
    chanceChuva: v('precipitation_probability'),
    codigo: v('weathercode'),
    ventoKmh: v('windspeed_10m'),
    rajadaKmh: v('windgusts_10m'),
    visibilidadeM: v('visibility'),
  };
}

/** Saída no fuso da Bahia (UTC−3) a partir da data e hora da rota. */
export function departureIso(dateIso: string, hhmm: string): string {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(dateIso) ? dateIso : new Date().toISOString().slice(0, 10);
  const t = /^\d{2}:\d{2}$/.test(hhmm) ? hhmm : '07:00';
  return new Date(`${d}T${t}:00-03:00`).toISOString();
}

export async function computeRouteWeather(route: IntelligentRouteRecord) {
  const stops = [...(route.paradas || [])].sort((a, b) => a.ordem - b.ordem);
  if (stops.length < 2) throw new Error('A rota precisa de saída e destino.');
  const km = Math.max(1, Number(route.distanciaTotalKm || 0) || stops.reduce((s, x) => s + Number(x.distanciaTrechoKm || 0), 0));
  const driving = estimateDrivingHours(km, route.tempoEstimadoMinutos);
  const total = travelHoursWithRests(driving);
  const saida = departureIso(route.dataOperacaoIso, route.horarioSaidaPrevisto);
  const chegada = new Date(Date.parse(saida) + total * 3_600_000).toISOString();

  const coordOf = async (s: (typeof stops)[number]) =>
    Number(s.latitude) && Number(s.longitude) ? { lat: Number(s.latitude), lon: Number(s.longitude) } : await geocode(s.cidadeUf);
  const first = stops[0];
  const last = stops[stops.length - 1];
  const a = await coordOf(first);
  const b = await coordOf(last);
  if (!a || !b) throw new Error('Não foi possível localizar a cidade de saída ou de entrega.');

  // Pontos: saída, 1/3, 2/3 do caminho (interpolados) e chegada
  const fractions = km > 250 ? [0, 1 / 3, 2 / 3, 1] : [0, 1];
  const points: WeatherPoint[] = [];
  for (const f of fractions) {
    const c = { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f };
    const hoursAt = travelHoursWithRests(driving * f);
    const when = new Date(Date.parse(saida) + hoursAt * 3_600_000).toISOString();
    const data = await forecast(c);
    const h = data ? pickHour(data, when) : null;
    const { risco, motivos } = assessRisk(h);
    points.push({
      rotulo: f === 0 ? 'Saída' : f === 1 ? 'Chegada' : `Trecho ${Math.round(f * 100)}%`,
      local: f === 0 ? first.cidadeUf : f === 1 ? last.cidadeUf : `~${Math.round(km * f)} km da saída`,
      latitude: c.lat,
      longitude: c.lon,
      kmNoTrajeto: Math.round(km * f),
      horarioPrevistoIso: when,
      previsao: h,
      descricao: h ? describeWeather(h.codigo) : 'Fora do alcance da previsão (até 16 dias)',
      risco,
      motivos,
    });
  }
  const order: Record<RiskLevel, number> = { BAIXO: 0, MEDIO: 1, ALTO: 2 };
  const riscoGeral = points.reduce<RiskLevel>((m, p) => (order[p.risco] > order[m] ? p.risco : m), 'BAIXO');
  return {
    rotaId: route.id,
    protocolo: route.protocol,
    origem: first.cidadeUf,
    destino: last.cidadeUf,
    distanciaKm: Math.round(km),
    horasDirecao: Math.round(driving * 10) / 10,
    horasTotais: Math.round(total * 10) / 10,
    paradasObrigatorias: { pausas30min: Math.floor(driving / 5.5), descansos11h: Math.floor(Math.max(0, driving - 0.0001) / 10) },
    saidaIso: saida,
    chegadaIso: chegada,
    riscoGeral,
    pontos: points,
    recomendacoes: recommendations(points),
    geradoEmIso: new Date().toISOString(),
    fonte: 'Open-Meteo (previsão numérica, atualizada a cada hora)',
  };
}

/** Distância aproximada por estrada entre duas coordenadas (linha reta × 1,3). */
export function roadKmBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)) * 1.3);
}

/** Previsão do tempo para um frete (coleta → entrega), com o ponto onde o caminhão deve estar agora. */
export async function computeFreightWeather(f: { id: string; protocol: string; origemCidadeUf: string; destinoCidadeUf: string; dataColetaIso: string; janelaColetaInicio?: string }) {
  const a = await geocode(f.origemCidadeUf);
  const b = await geocode(f.destinoCidadeUf);
  if (!a || !b) throw new Error('Não foi possível localizar as cidades do frete.');
  // Distância real por estrada (OpenStreetMap); só usa a estimativa se o serviço de rotas não responder
  const real = await roadLegBetween({ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon }).catch(() => null);
  const km = Math.max(5, real ? real.km : roadKmBetween(a, b));
  const w = await computeRouteWeather({
    id: f.id,
    protocol: f.protocol,
    dataOperacaoIso: f.dataColetaIso,
    horarioSaidaPrevisto: f.janelaColetaInicio || '07:00',
    distanciaTotalKm: km,
    tempoEstimadoMinutos: real ? real.minutosCarro : 0,
    paradas: [
      { ordem: 1, cidadeUf: f.origemCidadeUf, latitude: a.lat, longitude: a.lon },
      { ordem: 2, cidadeUf: f.destinoCidadeUf, latitude: b.lat, longitude: b.lon },
    ],
  } as any);
  const now = Date.now();
  let atual = 0;
  w.pontos.forEach((p, i) => {
    if (Date.parse(p.horarioPrevistoIso) <= now) atual = i;
  });
  return { ...w, pontoAtual: atual, distanciaEstimada: !real, fonteDistancia: real ? 'OpenStreetMap (rota pelas rodovias)' : 'Estimativa: serviço de rotas indisponível' };
}

const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function buildDriverMessage(w: Awaited<ReturnType<typeof computeRouteWeather>>, motorista?: string): string {
  const icon = w.riscoGeral === 'ALTO' ? '🔴' : w.riscoGeral === 'MEDIO' ? '🟡' : '🟢';
  const lines = [
    `${icon} *RODOVAR · Clima da viagem ${w.protocolo}*`,
    motorista ? `Motorista: ${motorista}` : '',
    `${w.origem} → ${w.destino} (${w.distanciaKm} km)`,
    `Saída: ${fmt(w.saidaIso)} · Chegada prevista: ${fmt(w.chegadaIso)}`,
    `Direção ~${w.horasDirecao} h · total com pausas ~${w.horasTotais} h`,
    '',
    ...w.pontos.map((p) => `• ${p.rotulo} (${fmt(p.horarioPrevistoIso)}): ${p.descricao}${p.previsao?.tempC !== null && p.previsao ? `, ${Math.round(p.previsao.tempC!)} °C` : ''}${p.motivos.length ? ` ⚠️ ${p.motivos.join(', ')}` : ''}`),
    '',
    ...w.recomendacoes.map((r) => `👉 ${r}`),
  ];
  return lines.filter((l, i, arr) => l !== '' || arr[i - 1] !== '').join('\n');
}

export function registerRouteWeather(app: Express, requireApprovedSession: any) {
  const findRoute = (id: string) => getOrLoadLogisticsHubState().routes.find((r) => r.id === id);

  // Clima de um frete para o Painel TV (ao tocar no frete)
  const freightCache = new Map<string, { at: number; data: any }>();
  app.get('/api/painel-fretes/clima/:freightId', requireApprovedSession, async (req: any, res: any) => {
    const user = req.sessionUser as Employee;
    if (!hasPagePermission(user, 'painel_tv')) return res.status(403).json({ error: 'Sem permissão para o Painel de Fretes.' });
    const id = String(req.params.freightId || '');
    const hit = freightCache.get(id);
    if (hit && Date.now() - hit.at < 20 * 60_000) return res.json({ ok: true, clima: hit.data });
    const f = getUnifiedFreightsSnapshot().find((x) => x.id === id);
    if (!f) return res.status(404).json({ error: 'Frete não encontrado.' });
    try {
      const data = await computeFreightWeather(f);
      freightCache.set(id, { at: Date.now(), data });
      res.json({ ok: true, clima: data });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message || 'Previsão indisponível.' });
    }
  });

  app.get('/api/roteirizacao/:routeId/clima', requireApprovedSession, async (req: any, res: any) => {
    const user = req.sessionUser as Employee;
    if (!canAccessRoteirizacao(user)) return res.status(403).json({ error: 'Sem permissão para a Roteirização.' });
    const route = findRoute(String(req.params.routeId || ''));
    if (!route) return res.status(404).json({ error: 'Rota não encontrada.' });
    try {
      const w = await computeRouteWeather(route);
      const wa = String(route.motoristaTelefone || '').replace(/\D/g, '');
      res.json({ ok: true, clima: w, mensagemMotorista: buildDriverMessage(w, route.motoristaNome), whatsappMotorista: wa.length >= 10 ? `https://wa.me/${wa.startsWith('55') ? wa : '55' + wa}` : '' });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message || 'Previsão do tempo indisponível agora.' });
    }
  });

  // Avisa o Comercial (responsáveis pelos fretes da rota) e quem criou a rota
  app.post('/api/roteirizacao/:routeId/clima/avisar', requireApprovedSession, async (req: any, res: any) => {
    const user = req.sessionUser as Employee;
    if (!canAccessRoteirizacao(user)) return res.status(403).json({ error: 'Sem permissão para a Roteirização.' });
    const route = findRoute(String(req.params.routeId || ''));
    if (!route) return res.status(404).json({ error: 'Rota não encontrada.' });
    try {
      const w = await computeRouteWeather(route);
      const freights = getUnifiedFreightsSnapshot().filter((f) => route.fretesVinculadosIds?.includes(f.id));
      const recipients = new Set<string>([route.criadoPorId, ...freights.map((f) => f.comercialResponsavelId)].filter((id) => id && id !== user.id));
      const label = w.riscoGeral === 'ALTO' ? 'RISCO ALTO' : w.riscoGeral === 'MEDIO' ? 'Atenção' : 'Tempo bom';
      const worst = w.pontos.find((p) => p.risco === w.riscoGeral && p.motivos.length);
      for (const id of recipients) {
        pushPortalNotification({
          recipientId: id,
          title: `Clima da rota ${route.protocol}: ${label}`,
          subtitle: `${w.origem} → ${w.destino} · chegada ${fmt(w.chegadaIso)}${worst ? ` · ${worst.rotulo}: ${worst.motivos.join(', ')}` : ''}`,
          targetSection: 'roteirizacao',
          targetId: route.id,
          dedupeKey: `clima:${route.id}:${w.riscoGeral}:${w.chegadaIso.slice(0, 13)}`,
          dotColor: w.riscoGeral === 'ALTO' ? 'red' : w.riscoGeral === 'MEDIO' ? 'yellow' : 'blue',
          type: 'prazo',
        });
      }
      res.json({ ok: true, avisados: recipients.size });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message || 'Previsão do tempo indisponível agora.' });
    }
  });
}
