// Localização do motorista por link: a equipe copia um link e envia ao motorista do frete.
// O motorista abre, lê o que será compartilhado e autoriza o GPS do celular. A partir daí o
// navegador dele envia a posição para o frete, e o mapa do rastreio (equipe e cliente) mostra onde ele está.
// Junto com cada posição guardamos o IP de origem, o aparelho (user-agent) e o endereço aproximado.
// O IP e o aparelho só aparecem para a equipe; o cliente vê apenas a posição no mapa.
import crypto from 'node:crypto';
import type { Express } from 'express';
import type { Employee, UnifiedFreightRecord } from '../types/index.ts';
import { getUnifiedFreightsSnapshot } from './unifiedFreightEngine.ts';
import { cityCoords } from './roadDistance.ts';
import { canShareTracking } from './publicTracking.ts';
import { canUseNeonDatabase, loadDocumentRowsPageFromNeon, persistDocumentRowToNeon } from '../../neon.ts';

export interface GpsPing {
  lat: number;
  lng: number;
  precisaoM: number | null;
  velocidadeKmh: number | null;
  direcao: number | null;
  em: string;
  ip: string;
  aparelho: string;
  endereco?: string;
  cidade?: string;
  uf?: string;
  /** De onde veio: página do navegador ou app de rastreamento em segundo plano. */
  fonte?: 'navegador' | 'app';
  /** Bateria do celular (0–100), quando o app informa. */
  bateria?: number;
}
export interface DriverGpsLink {
  token: string;
  freightId: string;
  protocol: string;
  createdById: string;
  createdByName: string;
  createdAtIso: string;
  revokedAtIso?: string;
  aceite?: { em: string; ip: string; aparelho: string; nome?: string };
  pausadoEm?: string;
  pings: GpsPing[];
}

const COLLECTION = 'driver_gps_link';
const TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;
const MAX_PINGS = 300;
/** Intervalo mínimo entre posições gravadas (o celular pode mandar mais rápido; ignoramos o excesso). */
export const MIN_PING_INTERVAL_MS = 15_000;
/** Posição mais velha que isso não aparece como "ao vivo". */
export const LIVE_WINDOW_MS = 30 * 60_000;

export const isValidGpsToken = (t: unknown) => typeof t === 'string' && TOKEN_RE.test(t);
const firstName = (n?: string) => String(n || '').trim().split(/\s+/)[0] || '';

/** Valida e normaliza a posição enviada pelo celular. Devolve null quando não serve. */
export function sanitizePing(b: any): Pick<GpsPing, 'lat' | 'lng' | 'precisaoM' | 'velocidadeKmh' | 'direcao'> | null {
  const lat = Number(b?.lat);
  const lng = Number(b?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  const num = (v: unknown, max: number) => {
    const n = Number(v);
    return v === null || v === undefined || v === '' || !Number.isFinite(n) || n < 0 ? null : Math.min(n, max);
  };
  const speedMs = num(b?.velocidade, 100);
  return {
    lat: Math.round(lat * 1e6) / 1e6,
    lng: Math.round(lng * 1e6) / 1e6,
    precisaoM: num(b?.precisao, 100_000) === null ? null : Math.round(num(b?.precisao, 100_000)!),
    velocidadeKmh: speedMs === null ? null : Math.round(speedMs * 3.6),
    direcao: num(b?.direcao, 360) === null ? null : Math.round(num(b?.direcao, 360)!),
  };
}

/** IP real de quem enviou (atrás do túnel/proxy usa o cabeçalho do proxy; IPv4 mapeado vira IPv4 simples). */
export function clientIp(req: any): string {
  const cf = String(req.headers?.['cf-connecting-ip'] || '').trim();
  const raw = cf || String(req.ip || req.socket?.remoteAddress || '');
  return raw.replace(/^::ffff:/, '').slice(0, 64);
}

/** Resumo do aparelho a partir do user-agent (sem guardar o texto inteiro na tela). */
export function deviceLabel(ua: string): string {
  const s = String(ua || '');
  const os = /Android\s*([\d.]+)?/i.exec(s) ? `Android ${/Android\s*([\d.]+)/i.exec(s)?.[1] || ''}`.trim() : /iPhone|iPad/i.test(s) ? `iOS ${(/OS (\d+[_.]\d+)/.exec(s)?.[1] || '').replace('_', '.')}`.trim() : /Windows/i.test(s) ? 'Windows' : /Mac OS/i.test(s) ? 'macOS' : /Linux/i.test(s) ? 'Linux' : 'Aparelho';
  const br = /SamsungBrowser/i.test(s) ? 'Samsung Internet' : /EdgA?\//i.test(s) ? 'Edge' : /CriOS|Chrome\//i.test(s) ? 'Chrome' : /FxiOS|Firefox\//i.test(s) ? 'Firefox' : /Safari\//i.test(s) ? 'Safari' : 'Navegador';
  return `${os} · ${br}`;
}

/** Nome do app de rastreamento em segundo plano (Traccar Client, gratuito, Android e iPhone). */
export const TRACKER_APP_LABEL = 'App de rastreamento (segundo plano)';

export interface TrackerPayload {
  token: string;
  ping: Pick<GpsPing, 'lat' | 'lng' | 'precisaoM' | 'velocidadeKmh' | 'direcao'>;
  emMs: number | null;
  bateria: number | null;
}

/**
 * Lê a posição enviada pelo app de rastreamento em segundo plano (protocolo OsmAnd, usado pelo Traccar Client):
 * parâmetros na URL ou no formulário (id/deviceid, lat, lon, timestamp, speed em nós, bearing, accuracy, batt)
 * ou JSON das versões novas ({ device_id, location: { timestamp, coords: { latitude, longitude, speed m/s, heading, accuracy }, battery: { level } } }).
 */
export function parseTrackerPayload(query: any, body: any): TrackerPayload | null {
  const q = { ...(query || {}), ...(body && typeof body === 'object' && !Array.isArray(body) ? body : {}) };
  const loc = q.location && typeof q.location === 'object' ? q.location : null;
  const token = String(q.id || q.deviceid || q.device_id || q.deviceId || '').trim();
  if (!isValidGpsToken(token)) return null;
  const tsToMs = (v: unknown): number | null => {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n > 10_000_000_000 ? n : n * 1000;
    const t = Date.parse(String(v));
    return Number.isFinite(t) ? t : null;
  };
  let raw: any;
  let emMs: number | null;
  let bat: unknown;
  if (loc) {
    const c = loc.coords || {};
    const speedMs = Number(c.speed);
    raw = { lat: c.latitude, lng: c.longitude, precisao: c.accuracy, velocidade: Number.isFinite(speedMs) && speedMs >= 0 ? speedMs : null, direcao: Number(c.heading) >= 0 ? c.heading : null };
    emMs = tsToMs(loc.timestamp);
    const lv = Number(loc.battery?.level);
    bat = Number.isFinite(lv) && lv >= 0 && lv <= 1 ? lv * 100 : null;
  } else {
    const knots = Number(q.speed);
    raw = { lat: q.lat, lng: q.lon ?? q.lng, precisao: q.accuracy, velocidade: Number.isFinite(knots) && knots >= 0 ? knots * 0.514444 : null, direcao: q.bearing ?? q.heading };
    emMs = tsToMs(q.timestamp);
    bat = q.batt;
  }
  const ping = sanitizePing(raw);
  if (!ping) return null;
  const b = bat === null || bat === undefined || bat === '' ? NaN : Number(bat);
  return { token, ping, emMs, bateria: Number.isFinite(b) && b >= 0 && b <= 100 ? Math.round(b) : null };
}

export function latestLivePing(link: DriverGpsLink | undefined, now = Date.now()): GpsPing | null {
  if (!link || link.revokedAtIso || link.pausadoEm) return null;
  const p = link.pings[link.pings.length - 1];
  if (!p) return null;
  return now - Date.parse(p.em) <= LIVE_WINDOW_MS ? p : null;
}

// ------------------------------------------------------------------ geografia (cache)
const reverseCache = new Map<string, { endereco: string; cidade: string; uf: string } | null>();
let lastReverseAt = 0;
async function reverseGeocode(lat: number, lng: number) {
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  if (reverseCache.has(key)) return reverseCache.get(key)!;
  // Serviço público do OpenStreetMap: no máximo 1 pedido por segundo
  const wait = lastReverseAt + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastReverseAt = Date.now();
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&addressdetails=1&accept-language=pt-BR&lat=${lat}&lon=${lng}`, {
      headers: { 'User-Agent': 'RodovarConecta/1.0 (rastreio de frete)' },
      signal: AbortSignal.timeout(6000),
    });
    const j: any = await r.json();
    const a = j?.address || {};
    const cidade = a.city || a.town || a.village || a.municipality || a.county || '';
    const ufCode = String(a['ISO3166-2-lvl4'] || '').split('-')[1] || '';
    const rua = [a.road, a.house_number].filter(Boolean).join(', ');
    const out = { endereco: [rua, a.suburb || a.neighbourhood].filter(Boolean).join(' · ') || String(j?.display_name || '').split(',').slice(0, 2).join(','), cidade, uf: ufCode };
    reverseCache.set(key, out);
    if (reverseCache.size > 2000) reverseCache.delete(reverseCache.keys().next().value as string);
    return out;
  } catch {
    return null;
  }
}

const routeCache = new Map<string, { at: number; data: { origem: [number, number] | null; destino: [number, number] | null; linha: [number, number][] } }>();
/** Coordenadas de origem/destino e a linha da estrada (OSRM), com cache de 12h por frete. */
export async function freightRouteGeo(f: Pick<UnifiedFreightRecord, 'id' | 'origemCidadeUf' | 'destinoCidadeUf'>) {
  const key = `${f.id}|${f.origemCidadeUf}|${f.destinoCidadeUf}`;
  const hit = routeCache.get(key);
  if (hit && Date.now() - hit.at < 12 * 3600_000) return hit.data;
  const [a, b] = await Promise.all([cityCoords(f.origemCidadeUf).catch(() => null), cityCoords(f.destinoCidadeUf).catch(() => null)]);
  const data = { origem: a ? ([a.lat, a.lon] as [number, number]) : null, destino: b ? ([b.lat, b.lon] as [number, number]) : null, linha: [] as [number, number][] };
  if (a && b) {
    try {
      const base = process.env.OSRM_URL || 'https://router.project-osrm.org';
      const r = await fetch(`${base}/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=simplified&geometries=geojson`, { headers: { 'User-Agent': 'RodovarConecta/1.0' }, signal: AbortSignal.timeout(8000) });
      const j: any = await r.json();
      const coords: [number, number][] = j?.routes?.[0]?.geometry?.coordinates || [];
      // Até ~300 pontos é suficiente para desenhar a estrada
      const step = Math.max(1, Math.ceil(coords.length / 300));
      data.linha = coords.filter((_, i) => i % step === 0 || i === coords.length - 1).map(([lon, lat]) => [Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5]);
    } catch {
      /* sem linha: o mapa liga os pontos em linha reta */
    }
  }
  routeCache.set(key, { at: Date.now(), data });
  return data;
}

// ------------------------------------------------------------------ rotas
export interface DriverGpsApi {
  linkForFreight: (freightId: string) => DriverGpsLink | undefined;
}

export function registerDriverGps(app: Express, deps: { db: any; save: () => void; requireApprovedSession: any }): DriverGpsApi {
  const { db, save, requireApprovedSession } = deps;
  if (!db.driverGpsLinks || typeof db.driverGpsLinks !== 'object') db.driverGpsLinks = {};
  const links = (): Record<string, DriverGpsLink> => db.driverGpsLinks;

  void (async () => {
    if (!canUseNeonDatabase()) return;
    const rows = await loadDocumentRowsPageFromNeon(COLLECTION, '', 1000).catch(() => []);
    for (const row of rows) {
      const l = row.payload as DriverGpsLink;
      if (l?.token && !links()[l.token]) links()[l.token] = { ...l, pings: Array.isArray(l.pings) ? l.pings : [] };
    }
  })();

  const activeFor = (freightId: string) => Object.values(links()).find((l) => l.freightId === freightId && !l.revokedAtIso);
  const findFreight = (id: string) => getUnifiedFreightsSnapshot().find((f) => f.id === id);
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  const persist = (l: DriverGpsLink, soon = false) => {
    void persistDocumentRowToNeon(COLLECTION, l.token, l);
    if (!soon) return save();
    // Posições chegam a cada poucos segundos: grava o arquivo no máximo a cada 20s
    if (!saveTimer) saveTimer = setTimeout(() => ((saveTimer = null), save()), 20_000);
  };

  const internalView = (l: DriverGpsLink | undefined) => {
    if (!l) return { ativo: false };
    const last = l.pings[l.pings.length - 1] || null;
    return {
      ativo: !l.revokedAtIso,
      path: `/motorista/${l.token}`,
      criadoPor: l.createdByName,
      criadoEm: l.createdAtIso,
      aceite: l.aceite || null,
      pausadoEm: l.pausadoEm || null,
      aoVivo: !!latestLivePing(l),
      ultima: last,
      historico: l.pings.slice(-60).map((p) => ({ lat: p.lat, lng: p.lng, em: p.em })),
      total: l.pings.length,
    };
  };

  // Equipe: gera (ou reaproveita) o link do motorista
  app.post('/api/motorista-gps/:freightId', requireApprovedSession, (req: any, res: any) => {
    const u = req.sessionUser as Employee;
    if (!canShareTracking(u)) return res.status(403).json({ error: 'Sem permissão para gerar o link do motorista.' });
    const f = findFreight(String(req.params.freightId));
    if (!f) return res.status(404).json({ error: 'Frete não encontrado.' });
    let link = activeFor(f.id);
    if (!link) {
      link = { token: crypto.randomBytes(24).toString('base64url'), freightId: f.id, protocol: f.protocol, createdById: u.id, createdByName: u.name, createdAtIso: new Date().toISOString(), pings: [] };
      links()[link.token] = link;
      persist(link);
    }
    res.json({ ok: true, ...internalView(link), motorista: f.motoristaNome || '', telefone: f.motoristaTelefone || '' });
  });

  // Equipe: situação do link (aceite, última posição com IP e aparelho)
  app.get('/api/motorista-gps/:freightId', requireApprovedSession, (req: any, res: any) => {
    const u = req.sessionUser as Employee;
    if (!canShareTracking(u)) return res.status(403).json({ error: 'Sem permissão.' });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, ...internalView(activeFor(String(req.params.freightId))) });
  });

  // Equipe: desativa o link (o motorista para de enviar)
  app.delete('/api/motorista-gps/:freightId', requireApprovedSession, (req: any, res: any) => {
    const u = req.sessionUser as Employee;
    if (!canShareTracking(u)) return res.status(403).json({ error: 'Sem permissão.' });
    const l = activeFor(String(req.params.freightId));
    if (l) {
      l.revokedAtIso = new Date().toISOString();
      persist(l);
    }
    res.json({ ok: true });
  });

  const publicLink = (req: any, res: any): DriverGpsLink | null => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    const token = String(req.params.token || '');
    const l = isValidGpsToken(token) ? links()[token] : undefined;
    if (!l || l.revokedAtIso) {
      res.status(404).json({ error: 'Link inválido ou desativado. Peça um novo link à RODOVAR.' });
      return null;
    }
    return l;
  };

  // Motorista (sem login): o que é o frete e se já autorizou
  app.get('/api/publico/motorista/:token', (req: any, res: any) => {
    const l = publicLink(req, res);
    if (!l) return;
    const f = findFreight(l.freightId);
    if (!f) return res.status(404).json({ error: 'Frete não encontrado.' });
    const last = l.pings[l.pings.length - 1];
    res.json({
      ok: true,
      frete: { protocolo: f.protocol, origem: f.origemCidadeUf, destino: f.destinoCidadeUf, motorista: firstName(f.motoristaNome), marca: f.empresaMarca },
      autorizado: !!l.aceite && !l.pausadoEm,
      ultimaEm: last?.em || null,
      intervaloSeg: MIN_PING_INTERVAL_MS / 1000,
    });
  });

  /**
   * Grava uma posição no link. Posições guardadas pelo app enquanto estava sem sinal chegam depois,
   * com a hora original: entram na ordem certa (ignoradas se ficarem a menos de 15 s de outra).
   */
  const recordPing = (
    l: DriverGpsLink,
    p: Pick<GpsPing, 'lat' | 'lng' | 'precisaoM' | 'velocidadeKmh' | 'direcao'>,
    extra: { ip: string; aparelho: string; fonte: 'navegador' | 'app'; emMs?: number | null; bateria?: number | null }
  ): { gravado: boolean; ping?: GpsPing; moved?: boolean; proximoEmSeg?: number } => {
    const now = Date.now();
    // Hora do aparelho: aceita até 7 dias para trás (sem sinal) e nunca no futuro
    const em = extra.emMs && extra.emMs <= now + 60_000 && extra.emMs >= now - 7 * 86400_000 ? Math.min(extra.emMs, now) : now;
    const last = l.pings[l.pings.length - 1];
    const lastMs = last ? Date.parse(last.em) : 0;
    const ping: GpsPing = { ...p, em: new Date(em).toISOString(), ip: extra.ip, aparelho: extra.aparelho, fonte: extra.fonte };
    if (extra.bateria !== null && extra.bateria !== undefined) ping.bateria = extra.bateria;
    if (last && em < lastMs) {
      // Chegou atrasada (estava guardada no celular): encaixa na ordem
      const tooClose = l.pings.some((x) => Math.abs(Date.parse(x.em) - em) < MIN_PING_INTERVAL_MS);
      if (tooClose) return { gravado: false };
      const idx = l.pings.findIndex((x) => Date.parse(x.em) > em);
      l.pings.splice(idx < 0 ? l.pings.length : idx, 0, ping);
      if (l.pings.length > MAX_PINGS) l.pings.splice(0, l.pings.length - MAX_PINGS);
      return { gravado: true, ping, moved: false };
    }
    if (last && em - lastMs < MIN_PING_INTERVAL_MS) return { gravado: false, proximoEmSeg: Math.ceil((MIN_PING_INTERVAL_MS - (em - lastMs)) / 1000) };
    // Endereço: reaproveita o anterior se andou menos de ~300 m
    const moved = !last || Math.abs(last.lat - p.lat) + Math.abs(last.lng - p.lng) > 0.003;
    if (!moved && last?.endereco) Object.assign(ping, { endereco: last.endereco, cidade: last.cidade, uf: last.uf });
    l.pings.push(ping);
    if (l.pings.length > MAX_PINGS) l.pings.splice(0, l.pings.length - MAX_PINGS);
    return { gravado: true, ping, moved };
  };
  const fillAddress = async (r: { ping?: GpsPing; moved?: boolean }) => {
    if (!r.ping || !r.moved) return;
    const geo = await reverseGeocode(r.ping.lat, r.ping.lng);
    if (geo) Object.assign(r.ping, geo);
  };

  // Motorista: envia a posição (a primeira com consentimento=true registra o aceite)
  app.post('/api/publico/motorista/:token/localizacao', async (req: any, res: any) => {
    const l = publicLink(req, res);
    if (!l) return;
    const body = req.body || {};
    if (!l.aceite && body.consentimento !== true) return res.status(400).json({ error: 'É preciso autorizar o compartilhamento da localização.' });
    const p = sanitizePing(body);
    if (!p) return res.status(400).json({ error: 'Localização inválida.' });
    const ip = clientIp(req);
    const aparelho = deviceLabel(String(req.headers['user-agent'] || ''));
    if (!l.aceite) l.aceite = { em: new Date().toISOString(), ip, aparelho };
    l.pausadoEm = undefined;
    const r = recordPing(l, p, { ip, aparelho, fonte: 'navegador' });
    if (!r.gravado) return res.json({ ok: true, gravado: false, proximoEmSeg: r.proximoEmSeg });
    persist(l, true);
    res.json({ ok: true, gravado: true, em: r.ping!.em });
    await fillAddress(r);
  });

  // App de rastreamento em segundo plano (Traccar Client): continua enviando com a tela desligada,
  // como Uber, 99, iFood e FreteBras. O "Identificador do aparelho" no app é o código do link do motorista.
  // Instalar o app e colocar o código é o aceite do motorista (ele pode parar no próprio app).
  const trackerHandler = async (req: any, res: any) => {
    res.setHeader('Cache-Control', 'no-store');
    const t = parseTrackerPayload({ ...(req.query || {}), ...(req.params?.token ? { id: req.params.token } : {}) }, req.body);
    if (!t) return res.status(400).type('text/plain').send('Posição ou identificador inválido.');
    const l = links()[t.token];
    if (!l || l.revokedAtIso) return res.status(404).type('text/plain').send('Link desativado. Peça um novo à RODOVAR.');
    const ip = clientIp(req);
    const aparelho = TRACKER_APP_LABEL;
    if (!l.aceite) l.aceite = { em: new Date().toISOString(), ip, aparelho };
    l.pausadoEm = undefined;
    const r = recordPing(l, t.ping, { ip, aparelho, fonte: 'app', emMs: t.emMs, bateria: t.bateria });
    if (r.gravado) persist(l, true);
    res.status(200).type('text/plain').send('OK');
    await fillAddress(r);
  };
  app.all('/api/publico/rastreador', trackerHandler);
  app.all('/api/publico/rastreador/:token', trackerHandler);

  // Motorista: para de compartilhar
  app.post('/api/publico/motorista/:token/parar', (req: any, res: any) => {
    const l = publicLink(req, res);
    if (!l) return;
    l.pausadoEm = new Date().toISOString();
    persist(l);
    res.json({ ok: true });
  });

  return { linkForFreight: (freightId: string) => activeFor(freightId) };
}
