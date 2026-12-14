// Rastreio público do frete: a equipe gera um link e envia ao cliente, que acompanha
// sem senha onde está a carga, o andamento e a previsão de entrega.
// O link mostra só dados seguros: nada de valores, CPF, telefone, placas completas ou histórico interno.
import crypto from 'node:crypto';
import type { Express } from 'express';
import type { Employee, UnifiedFreightRecord } from '../types/index.ts';
import { hasPagePermission } from '../lib/permissions.ts';
import { getUnifiedFreightsSnapshot } from './unifiedFreightEngine.ts';
import { computeFreightWeather, describeWeather } from './routeWeather.ts';
import { freightRouteGeo, latestLivePing } from './driverGps.ts';
import { canUseNeonDatabase, loadDocumentRowsPageFromNeon, persistDocumentRowToNeon } from '../../neon.ts';

export interface PublicTrackingLink {
  token: string;
  freightId: string;
  protocol: string;
  createdById: string;
  createdByName: string;
  createdAtIso: string;
  revokedAtIso?: string;
  views: number;
  lastViewIso?: string;
}

const COLLECTION = 'public_tracking_link';
const TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;
const FREIGHT_PAGES = ['fretes_ativos', 'fretes_comercial', 'fretes_expedicao', 'clientes', 'financeiro', 'painel_tv', 'monitora_2xr'];

export const canShareTracking = (u: Employee | undefined) => !!u && (u.accessLevel === 'ADMINISTRADOR' || FREIGHT_PAGES.some((p) => hasPagePermission(u, p as any)));

export const newTrackingToken = () => crypto.randomBytes(24).toString('base64url');
export const isValidTrackingToken = (t: unknown) => typeof t === 'string' && TOKEN_RE.test(t);

export const TRACKING_STEPS = [
  { key: 'confirmado', label: 'Pedido confirmado' },
  { key: 'programado', label: 'Coleta programada' },
  { key: 'coleta', label: 'Em coleta' },
  { key: 'transito', label: 'Em trânsito' },
  { key: 'chegando', label: 'Chegando ao destino' },
  { key: 'entregue', label: 'Entregue' },
] as const;

/** Etapa (0..5) do frete para o cliente, a partir das situações da Expedição e do Monitoramento. */
export function trackingStepIndex(f: Pick<UnifiedFreightRecord, 'situacaoOperacional' | 'situacaoMonitoramento' | 'entregaComprovadaEm'>): number {
  const op = f.situacaoOperacional;
  const mon = f.situacaoMonitoramento;
  if (op === 'CONCLUIDO' || mon === 'ENTREGUE' || mon === 'FINALIZADO' || f.entregaComprovadaEm) return 5;
  if (mon === 'NO_LOCAL_ENTREGA') return 4;
  if (op === 'EM_TRANSPORTE' || mon === 'CARREGADO_EM_TRANSPORTE') return 3;
  if (mon === 'EM_DESLOCAMENTO_COLETA' || mon === 'NO_LOCAL_COLETA' || mon === 'AGUARDANDO_EMISSAO') return 2;
  if (op === 'AGUARDANDO_COLETA' || op === 'LIBERADO_MONITORAMENTO' || op === 'FECHADO' || mon === 'NOVO_PARA_CARREGAR') return 1;
  return 0;
}

const endOfDayMs = (iso: string, hhmm?: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return NaN;
  const t = /^\d{2}:\d{2}$/.test(hhmm || '') ? hhmm : '18:00';
  return Date.parse(`${iso}T${t}:00-03:00`);
};
const parseWhen = (v?: string) => {
  if (!v) return NaN;
  const iso = Date.parse(v);
  if (Number.isFinite(iso)) return iso;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})(?:[ ,]+(\d{2}):(\d{2}))?/.exec(v);
  return m ? Date.parse(`${m[3]}-${m[2]}-${m[1]}T${m[4] || '12'}:${m[5] || '00'}:00-03:00`) : NaN;
};

/** Percentual de andamento (0–100). No trânsito, avança pelo tempo entre a coleta e a previsão. */
export function trackingProgress(f: UnifiedFreightRecord, now = Date.now()): number {
  const step = trackingStepIndex(f);
  const base = [6, 18, 30, 45, 90, 100][step];
  if (step !== 3) return base;
  const start = parseWhen(f.coletaConfirmadaEm) || endOfDayMs(f.dataColetaIso, f.janelaColetaInicio);
  const end = endOfDayMs(f.dataEntregaPrevistaIso, f.janelaEntregaFim || f.janelaEntregaInicio);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 60;
  const frac = Math.min(1, Math.max(0, (now - start) / (end - start)));
  return Math.round(45 + frac * 40); // 45% → 85%
}

const firstName = (n?: string | null) => (n || '').trim().split(/\s+/)[0] || '';
const maskPlate = (p?: string) => {
  const s = (p || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return s.length >= 7 ? `${s.slice(0, 3)}-${s[3]}•••` : '';
};

export function buildPublicTrackingView(f: UnifiedFreightRecord, now = Date.now()) {
  const cancelado = f.situacaoOperacional === 'CANCELADO' || f.situacaoMonitoramento === 'CANCELADO';
  const step = trackingStepIndex(f);
  const previsaoMs = endOfDayMs(f.dataEntregaPrevistaIso, f.janelaEntregaFim || f.janelaEntregaInicio);
  const atrasado = !cancelado && step < 5 && Number.isFinite(previsaoMs) && previsaoMs < now;
  const eventos: { quando: string; titulo: string; detalhe?: string }[] = [];
  const push = (quando: string | undefined, titulo: string, detalhe?: string) => {
    if (quando) eventos.push({ quando, titulo, detalhe });
  };
  push(f.createdAtIso, 'Pedido de frete registrado', `${f.origemCidadeUf} → ${f.destinoCidadeUf}`);
  push(f.liberadoMonitoramentoEm, 'Carga liberada para coleta', 'Documentação conferida pela equipe RODOVAR');
  push(f.coletaConfirmadaEm, 'Coleta realizada', f.origemCidadeUf);
  if (f.ultimaLocalizacaoInformada && step < 5) push(f.ultimaLocalizacaoAtualizadaEm || f.updatedAtIso, 'Posição atualizada', f.ultimaLocalizacaoInformada);
  push(f.entregaComprovadaEm, 'Entrega realizada', f.destinoCidadeUf);
  if (cancelado) push(f.updatedAtIso, 'Frete cancelado');
  eventos.sort((a, b) => (parseWhen(b.quando) || 0) - (parseWhen(a.quando) || 0));

  return {
    protocolo: f.protocol,
    marca: f.empresaMarca,
    unidade: f.unidadeOperacional,
    cliente: f.clienteNomeFantasia || f.cliente,
    origem: f.origemCidadeUf,
    destino: f.destinoCidadeUf,
    carga: { tipo: f.tipoCarga || '', volumes: f.volumes || 0, pesoKg: f.pesoKg || 0 },
    coleta: { data: f.dataColetaIso, janela: [f.janelaColetaInicio, f.janelaColetaFim].filter(Boolean).join(' – '), realizadaEm: f.coletaConfirmadaEm || '' },
    previsao: { data: f.dataEntregaPrevistaIso, janela: [f.janelaEntregaInicio, f.janelaEntregaFim].filter(Boolean).join(' – '), atrasado },
    entregueEm: f.entregaComprovadaEm || '',
    cancelado,
    etapa: step,
    etapas: TRACKING_STEPS.map((s, i) => ({ ...s, status: cancelado ? 'cancelado' : i < step ? 'feito' : i === step ? (step === 5 ? 'feito' : 'atual') : 'pendente' })),
    progresso: cancelado ? 0 : trackingProgress(f, now),
    ultimaPosicao: step < 5 && f.ultimaLocalizacaoInformada ? { local: f.ultimaLocalizacaoInformada, em: f.ultimaLocalizacaoAtualizadaEm || '' } : null,
    motorista: step >= 2 && step < 5 ? firstName(f.motoristaNome) : '',
    veiculo: step >= 2 && step < 5 ? maskPlate(f.placaVeiculo) : '',
    eventos,
    atualizadoEm: f.updatedAtIso,
  };
}

export function registerPublicTracking(app: Express, deps: { db: any; save: () => void; requireApprovedSession: any; gps?: { linkForFreight: (freightId: string) => any } }) {
  const { db, save, requireApprovedSession, gps } = deps;
  if (!db.publicTrackingLinks || typeof db.publicTrackingLinks !== 'object') db.publicTrackingLinks = {};
  const links = (): Record<string, PublicTrackingLink> => db.publicTrackingLinks;

  void (async () => {
    if (!canUseNeonDatabase()) return;
    const rows = await loadDocumentRowsPageFromNeon(COLLECTION, '', 500).catch(() => []);
    for (const row of rows) {
      const l = row.payload as PublicTrackingLink;
      if (l?.token && !links()[l.token]) links()[l.token] = l;
    }
  })();

  const activeFor = (freightId: string) => Object.values(links()).find((l) => l.freightId === freightId && !l.revokedAtIso);
  const findFreight = (id: string) => getUnifiedFreightsSnapshot().find((f) => f.id === id);
  const persist = (l: PublicTrackingLink) => {
    void persistDocumentRowToNeon(COLLECTION, l.token, l);
    save();
  };

  // Gera (ou reaproveita) o link público do frete
  app.post('/api/rastreio-publico/:freightId', requireApprovedSession, (req: any, res: any) => {
    const u = req.sessionUser as Employee;
    if (!canShareTracking(u)) return res.status(403).json({ error: 'Sem permissão para compartilhar o rastreio.' });
    const f = findFreight(String(req.params.freightId));
    if (!f) return res.status(404).json({ error: 'Frete não encontrado.' });
    let link = activeFor(f.id);
    if (!link) {
      link = { token: newTrackingToken(), freightId: f.id, protocol: f.protocol, createdById: u.id, createdByName: u.name, createdAtIso: new Date().toISOString(), views: 0 };
      links()[link.token] = link;
      persist(link);
    }
    res.json({ ok: true, token: link.token, path: `/rastreio/${link.token}`, criadoPor: link.createdByName, criadoEm: link.createdAtIso, visualizacoes: link.views });
  });

  // Desativa o link (o cliente perde o acesso; um novo link pode ser gerado depois)
  app.delete('/api/rastreio-publico/:freightId', requireApprovedSession, (req: any, res: any) => {
    const u = req.sessionUser as Employee;
    if (!canShareTracking(u)) return res.status(403).json({ error: 'Sem permissão.' });
    const link = activeFor(String(req.params.freightId));
    if (!link) return res.json({ ok: true });
    link.revokedAtIso = new Date().toISOString();
    persist(link);
    res.json({ ok: true });
  });

  const weatherCache = new Map<string, { at: number; data: any }>();
  const destinationWeather = async (f: UnifiedFreightRecord) => {
    const hit = weatherCache.get(f.id);
    if (hit && Date.now() - hit.at < 30 * 60_000) return hit.data;
    let data: any = null;
    try {
      const w = await computeFreightWeather(f);
      const last = w.pontos[w.pontos.length - 1];
      const h = last?.previsao || null;
      data = last && h ? { cidade: f.destinoCidadeUf, descricao: last.descricao || describeWeather(h.codigo), temperatura: h.tempC, chanceChuva: h.chanceChuva, risco: last.risco } : null;
    } catch {
      data = null;
    }
    weatherCache.set(f.id, { at: Date.now(), data });
    return data;
  };

  // Página pública (sem login): somente leitura e somente campos seguros
  app.get('/api/publico/rastreio/:token', async (req: any, res: any) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    const token = String(req.params.token || '');
    const link = isValidTrackingToken(token) ? links()[token] : undefined;
    if (!link || link.revokedAtIso) return res.status(404).json({ error: 'Link de rastreio inválido ou desativado. Peça um novo link à RODOVAR.' });
    const f = findFreight(link.freightId);
    if (!f) return res.status(404).json({ error: 'Frete não encontrado.' });
    link.views = (link.views || 0) + 1;
    link.lastViewIso = new Date().toISOString();
    if (link.views % 10 === 1) persist(link);
    const view = buildPublicTrackingView(f);
    const emRota = !view.cancelado && view.etapa < 5;
    const [clima, geo] = await Promise.all([
      emRota ? Promise.race([destinationWeather(f), new Promise((r) => setTimeout(() => r(null), 4000))]) : null,
      Promise.race([freightRouteGeo(f), new Promise((r) => setTimeout(() => r(null), 5000))]) as Promise<Awaited<ReturnType<typeof freightRouteGeo>> | null>,
    ]);
    // Posição do motorista ao vivo (só durante a viagem; o cliente vê cidade e ponto no mapa, nunca IP/aparelho)
    const p = emRota ? latestLivePing(gps?.linkForFreight(f.id)) : null;
    const mapa = {
      origem: geo?.origem || null,
      destino: geo?.destino || null,
      linha: geo?.linha || [],
      motorista: p ? { lat: p.lat, lng: p.lng, em: p.em, precisaoM: p.precisaoM, velocidadeKmh: p.velocidadeKmh, local: [p.cidade, p.uf].filter(Boolean).join(' - ') } : null,
    };
    res.json({ ok: true, rastreio: { ...view, clima, mapa } });
  });
}
