// MONITORA 2XR · Mapa inteligente do frete selecionado: roteiro completo (coleta e todas as
// entregas) pela estrada, clima em cada ponto e no caminho, chapa/munk/guindaste programados em cada parada
// e a equipe do frete com foto (Comercial, Expedição e Monitoramento).
// A posição do motorista ao vivo vem do link de GPS (/api/motorista-gps/:id), consultado à parte.
import type { Express } from 'express';
import type { FreightRouteContext } from './freightRouteContext.ts';
import type { AuthenticatedRequest } from '../serverTypes.ts';
import type { Employee, UnifiedFreightRecord } from '../../types/index.ts';
import { canAccessMonitoramentoFreights, hasPagePermission } from '../../lib/permissions.ts';
import { deliveryLegs } from '../../lib/freightExtras.ts';
import { cityCoords } from '../roadDistance.ts';
import { assessRisk, describeWeather, forecast, pickHour, estimateDrivingHours, travelHoursWithRests } from '../routeWeather.ts';

type LL = [number, number];

export interface MapaParada {
  tipo: 'COLETA' | 'ENTREGA';
  ordem: number;
  cidadeUf: string;
  endereco: string;
  cliente?: string;
  pos: LL | null;
  quandoIso?: string;
  janela?: string;
  chapa?: { status: string; quantidade: number; ajudantes: number; quandoIso?: string; origem: 'MONITORAMENTO' | 'COMERCIAL' };
  munk?: { status: string; quandoIso?: string };
  guindaste?: { status: string; quandoIso?: string };
}
export interface MapaClima {
  rotulo: string;
  pos: LL;
  horarioIso: string;
  tempC: number | null;
  chanceChuva: number | null;
  codigo: number | null;
  descricao: string;
  risco: 'BAIXO' | 'MEDIO' | 'ALTO';
  motivos: string[];
}
export interface MapaPessoa {
  papel: 'Comercial' | 'Expedição' | 'Monitoramento';
  nome: string;
  foto: string;
  /** Monitoramento que está acompanhando o frete agora. */
  acompanhando?: boolean;
}

const routeCache = new Map<string, { at: number; linha: LL[]; km: number; minutos: number }>();

/** Linha da estrada passando por todas as paradas (OSRM), com cache de 12 h. */
/** Douglas-Peucker: tira pontos que não mudam o desenho mais que `tol` graus. */
function simplificar(pts: LL[], tol: number): LL[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const pilha: [number, number][] = [[0, pts.length - 1]];
  while (pilha.length) {
    const [a, b] = pilha.pop()!;
    const [ay, ax] = pts[a];
    const [by, bx] = pts[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1e-12;
    let max = 0;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * pts[i][1] - dx * pts[i][0] + bx * ay - by * ax) / len;
      if (d > max) { max = d; idx = i; }
    }
    if (max > tol && idx > 0) {
      keep[idx] = 1;
      pilha.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

async function linhaPelasParadas(pontos: LL[]): Promise<{ linha: LL[]; km: number; minutos: number }> {
  const key = pontos.map((p) => p.map((n) => n.toFixed(3)).join(',')).join(';');
  const hit = routeCache.get(key);
  if (hit && Date.now() - hit.at < 12 * 3600_000) return hit;
  let out = { linha: pontos, km: 0, minutos: 0 };
  if (pontos.length >= 2 && process.env.RODOVAR_DISABLE_GEOCODE !== '1') {
    try {
      const base = process.env.OSRM_URL || 'https://router.project-osrm.org';
      const coords = pontos.map(([lat, lng]) => `${lng},${lat}`).join(';');
      const r = await fetch(`${base}/route/v1/driving/${coords}?overview=full&geometries=geojson`, { headers: { 'User-Agent': 'RodovarConecta/1.0' }, signal: AbortSignal.timeout(9000) });
      const j: any = await r.json();
      const rt = j?.routes?.[0];
      const cs: [number, number][] = rt?.geometry?.coordinates || [];
      if (cs.length > 1) {
        // Traçado completo, enxugado sem sair da estrada (o mapa aproxima até o caminhão)
        const pts = cs.map(([lon, lat]) => [lat, lon] as LL);
        let tol = 0.00025;
        let enx = simplificar(pts, tol);
        while (enx.length > 2500) enx = simplificar(pts, (tol *= 2));
        out = {
          linha: enx.map(([lat, lng]) => [Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5] as LL),
          km: Math.round(Number(rt.distance || 0) / 1000),
          minutos: Math.round(Number(rt.duration || 0) / 60),
        };
      }
    } catch {
      /* sem estrada: liga as paradas em linha reta */
    }
  }
  routeCache.set(key, { at: Date.now(), ...out });
  return out;
}

/** Ponto a uma fração do caminho, medindo pela linha desenhada. */
function pontoNaLinha(linha: LL[], fracao: number): LL {
  if (linha.length < 2) return linha[0];
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < linha.length; i++) {
    const d = Math.hypot(linha[i][0] - linha[i - 1][0], linha[i][1] - linha[i - 1][1]);
    seg.push(d);
    total += d;
  }
  let alvo = total * fracao;
  for (let i = 0; i < seg.length; i++) {
    if (alvo <= seg[i]) {
      const t = seg[i] ? alvo / seg[i] : 0;
      return [linha[i][0] + (linha[i + 1][0] - linha[i][0]) * t, linha[i][1] + (linha[i + 1][1] - linha[i][1]) * t];
    }
    alvo -= seg[i];
  }
  return linha[linha.length - 1];
}

async function climaEm(rotulo: string, pos: LL, planejadoIso: string): Promise<MapaClima> {
  // Horário combinado já passou (viagem em andamento ou frete atrasado): mostra o tempo de agora
  const quandoIso = new Date(Math.max(Date.parse(planejadoIso) || 0, Date.now())).toISOString();
  const data = process.env.RODOVAR_DISABLE_GEOCODE === '1' ? null : await forecast({ lat: pos[0], lon: pos[1] }).catch(() => null);
  const h = data ? pickHour(data, quandoIso) : null;
  const { risco, motivos } = assessRisk(h);
  return { rotulo, pos, horarioIso: quandoIso, tempC: h?.tempC ?? null, chanceChuva: h?.chanceChuva ?? null, codigo: h?.codigo ?? null, descricao: h ? describeWeather(h.codigo) : 'Sem previsão', risco, motivos };
}

const dataHora = (dia?: string, hhmm?: string) => {
  if (!dia || !/^\d{4}-\d{2}-\d{2}/.test(dia)) return undefined;
  const t = Date.parse(`${dia.slice(0, 10)}T${/^\d{2}:\d{2}/.test(hhmm || '') ? hhmm!.slice(0, 5) : '08:00'}:00-03:00`);
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
};

export function registerMonitoraMapRoutes(app: Express, ctx: FreightRouteContext): void {
  const { requireApprovedSession, freightsIndex, getAllServerUsers } = ctx;
  const allowed = (u: Employee) => hasPagePermission(u, 'monitora_2xr') && (canAccessMonitoramentoFreights(u) || u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA');
  const cache = new Map<string, { at: number; chave: string; data: any }>();

  app.get('/api/monitora2xr/:id/mapa', requireApprovedSession, async (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser as Employee;
    if (!allowed(user)) {
      res.status(403).json({ error: 'MONITORA 2XR é exclusivo do Monitoramento e da gestão.' });
      return;
    }
    const f = freightsIndex.get(String(req.params.id)) as UnifiedFreightRecord | undefined;
    if (!f) {
      res.status(404).json({ error: 'Frete não encontrado.' });
      return;
    }
    res.setHeader('Cache-Control', 'private, no-store');

    // Equipe com foto: sempre atual (troca de responsável aparece na hora)
    const users = getAllServerUsers();
    const pessoa = (papel: MapaPessoa['papel'], id?: string | null, nome?: string | null): MapaPessoa | null => {
      if (!id && !nome) return null;
      const u = users.find((x) => x.id === id);
      const foto = u?.hasCustomAvatar && u.avatar && !u.avatar.includes('default-avatar') ? u.avatar : '';
      return { papel, nome: u?.name || nome || '', foto };
    };
    const equipe = [
      pessoa('Comercial', f.comercialResponsavelId, f.comercialResponsavelNome),
      pessoa('Expedição', f.expedicaoResponsavelId, f.expedicaoResponsavelNome),
      pessoa('Monitoramento', f.monitoramentoResponsavelId, f.monitoramentoResponsavelNome),
    ].filter(Boolean) as MapaPessoa[];
    const mon = equipe.find((p) => p.papel === 'Monitoramento');
    if (mon) mon.acompanhando = true;

    // Roteiro, estrada e clima mudam pouco: cache de 20 min por frete (refaz se a rota ou a programação mudar)
    const legs = deliveryLegs(f);
    const m = (f as any).monitora || {};
    const chave = JSON.stringify([f.origemCidadeUf, legs.map((l) => l.cidadeUf), f.dataColetaIso, f.dataEntregaPrevistaIso, m.chapa?.status, m.chapa?.local, m.chapa?.quandoIso, m.munk?.status, m.munk?.local, m.guindaste?.status, m.guindaste?.local, f.equipeApoio?.chapas]);
    const hit = cache.get(f.id);
    if (hit && hit.chave === chave && Date.now() - hit.at < 20 * 60_000) {
      res.json({ ...hit.data, equipe });
      return;
    }

    const paradas: MapaParada[] = ([
      { tipo: 'COLETA' as const, ordem: 0, cidadeUf: f.origemCidadeUf || '', endereco: f.enderecoColeta || '', pos: null as LL | null, quandoIso: dataHora(f.dataColetaIso, f.janelaColetaInicio), janela: [f.janelaColetaInicio, f.janelaColetaFim].filter(Boolean).join(' – ') },
      ...legs.map((l, i) => ({ tipo: 'ENTREGA' as const, ordem: i + 1, cidadeUf: l.cidadeUf, endereco: l.endereco || '', cliente: l.cliente || (i === 0 ? f.clienteNomeFantasia || f.cliente : undefined), pos: null as LL | null, quandoIso: i === 0 ? dataHora(f.dataEntregaPrevistaIso, f.janelaEntregaInicio) : undefined, janela: i === 0 ? [f.janelaEntregaInicio, f.janelaEntregaFim].filter(Boolean).join(' – ') : undefined })),
    ] as MapaParada[]).filter((p) => p.cidadeUf);
    await Promise.all(
      paradas.map(async (p) => {
        const c = process.env.RODOVAR_DISABLE_GEOCODE === '1' ? null : await cityCoords(p.cidadeUf).catch(() => null);
        p.pos = c ? [c.lat, c.lon] : null;
      })
    );

    // Chapa e munk: na coleta ou na entrega principal, conforme a programação do Monitoramento
    const alvo = (local?: string) => (local === 'ENTREGA' ? paradas.find((p) => p.tipo === 'ENTREGA') : paradas[0]);
    if (m.chapa && m.chapa.status !== 'CANCELADO') {
      const p = alvo(m.chapa.local);
      if (p) p.chapa = { status: m.chapa.status, quantidade: Number(m.chapa.quantidade || 0), ajudantes: Number(m.chapa.ajudantes || 0), quandoIso: m.chapa.quandoIso, origem: 'MONITORAMENTO' };
    } else if (f.equipeApoio && (f.equipeApoio.chapas || f.equipeApoio.ajudantes)) {
      // Combinado pelo Comercial e ainda não programado: mostra na entrega como "a programar"
      const p = alvo('ENTREGA');
      if (p) p.chapa = { status: 'SOLICITAR', quantidade: Number(f.equipeApoio.chapas || 0), ajudantes: Number(f.equipeApoio.ajudantes || 0), origem: 'COMERCIAL' };
    }
    if (m.munk && m.munk.status !== 'CANCELADO') {
      const p = alvo(m.munk.local);
      if (p) p.munk = { status: m.munk.status, quandoIso: m.munk.quandoIso };
    }
    if (m.guindaste && m.guindaste.status !== 'CANCELADO') {
      const p = alvo(m.guindaste.local);
      if (p) p.guindaste = { status: m.guindaste.status, quandoIso: m.guindaste.quandoIso };
    }

    const comPos = paradas.filter((p) => p.pos) as (MapaParada & { pos: LL })[];
    const rota = await linhaPelasParadas(comPos.map((p) => p.pos));

    // Clima: em cada parada (no horário combinado) e no meio dos trechos longos
    const saida = comPos[0]?.quandoIso || new Date().toISOString();
    const horas = travelHoursWithRests(estimateDrivingHours(Math.max(1, rota.km || 1), rota.minutos));
    const chegadaEstimada = new Date(Date.parse(saida) + horas * 3_600_000).toISOString();
    const pedidos: Promise<MapaClima>[] = comPos.map((p, i) =>
      climaEm(p.tipo === 'COLETA' ? `Coleta · ${p.cidadeUf}` : `Entrega ${p.ordem} · ${p.cidadeUf}`, p.pos, p.quandoIso || (i === 0 ? saida : chegadaEstimada))
    );
    if (rota.km > 300 && rota.linha.length > 2) {
      for (const fr of [1 / 3, 2 / 3]) {
        const quando = new Date(Date.parse(saida) + travelHoursWithRests(estimateDrivingHours(rota.km * fr)) * 3_600_000).toISOString();
        pedidos.push(climaEm(`Na estrada · ~${Math.round(rota.km * fr)} km`, pontoNaLinha(rota.linha, fr), quando));
      }
    }
    const clima = await Promise.all(pedidos);
    const ordem = { BAIXO: 0, MEDIO: 1, ALTO: 2 } as const;
    const riscoGeral = clima.reduce<'BAIXO' | 'MEDIO' | 'ALTO'>((a, c) => (ordem[c.risco] > ordem[a] ? c.risco : a), 'BAIXO');

    const data = {
      ok: true,
      paradas,
      linha: rota.linha,
      distanciaKm: rota.km || null,
      horasViagem: Math.round(horas * 10) / 10,
      chegadaEstimadaIso: chegadaEstimada,
      clima,
      riscoGeral,
      geradoEmIso: new Date().toISOString(),
    };
    cache.set(f.id, { at: Date.now(), chave, data });
    if (cache.size > 300) cache.delete(cache.keys().next().value as string);
    res.json({ ...data, equipe });
  });
}
