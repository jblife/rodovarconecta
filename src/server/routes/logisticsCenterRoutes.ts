// Centro Logístico: controle de tudo que entra e sai dos galpões (Salvador-BA e Guarulhos-SP),
// estoque endereçado por volume, transferências entre unidades com conferência e fotos.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Express } from 'express';
import type { FreightRouteContext } from './freightRouteContext.ts';
import type { AuthenticatedRequest } from '../serverTypes.ts';
import type { Employee, UnifiedFreightRecord } from '../../types/index.ts';
import { canOperateLogisticsCenter, hasPagePermission } from '../../lib/permissions.ts';
import {
  LC_UNITS,
  allPositions,
  dwellTone,
  hoursSince,
  isInWarehouse,
  lcLayout,
  lcUnit,
  otherUnit,
  suggestAddress,
  volumeCode,
  zoneOf,
  type LcUnitId,
  type LcVolumeStatus,
} from '../../lib/logisticsCenter.ts';
import { formatSaoPauloDateTime } from '../saoPauloTime.ts';
import { scheduleJsonFileWrite } from '../localJsonWriter.ts';

export interface LcEvent {
  emIso: string;
  emFormatado: string;
  porNome: string;
  tipo: 'ENTRADA' | 'ENDERECO' | 'AVARIA' | 'SEPARACAO' | 'SAIDA' | 'TRANSFERENCIA_SAIDA' | 'TRANSFERENCIA_CHEGADA' | 'FALTA' | 'OBSERVACAO';
  texto: string;
  fotos?: string[];
}

export interface LcVehicleInfo {
  motorista: string;
  motoristaDoc?: string;
  placa: string;
  veiculo?: string;
  transportadora?: string;
}

export interface LcVolume {
  id: string;
  codigo: string;
  unidade: LcUnitId;
  status: LcVolumeStatus;
  endereco: string;
  freightId?: string;
  protocolo?: string;
  cte?: string;
  nfe?: string;
  cliente: string;
  clienteDoc?: string;
  vendedor?: string;
  descricao: string;
  quantidade: number;
  pesoKg: number;
  origem: string;
  destino: string;
  entradaEmIso: string;
  entradaEmFormatado: string;
  entradaPor: string;
  entradaTipo: 'COLETA' | 'TRANSFERENCIA' | 'CLIENTE_ENTREGOU' | 'DEVOLUCAO';
  entradaMovimentoId: string;
  saidaMovimentoId?: string;
  transferenciaId?: string;
  avaria?: string;
  eventos: LcEvent[];
}

export interface LcMovement extends LcVehicleInfo {
  id: string;
  tipo: 'ENTRADA' | 'SAIDA';
  unidade: LcUnitId;
  emIso: string;
  emFormatado: string;
  porNome: string;
  origemDestino: string;
  doca?: string;
  volumeIds: string[];
  fotos: string[];
  observacao?: string;
  freightIds: string[];
  motivo?: string;
}

export interface LcTransfer extends LcVehicleInfo {
  id: string;
  codigo: string;
  origem: LcUnitId;
  destino: LcUnitId;
  status: 'EM_TRANSITO' | 'RECEBIDA' | 'RECEBIDA_COM_DIVERGENCIA';
  volumeIds: string[];
  saidaEmIso: string;
  saidaEmFormatado: string;
  saidaPor: string;
  previsaoChegadaIso: string;
  chegadaEmIso?: string;
  chegadaEmFormatado?: string;
  recebidaPor?: string;
  faltas: string[];
  avariados: string[];
  fotosSaida: string[];
  fotosChegada: string[];
  observacao?: string;
}

interface LcStore {
  seqVolume: number;
  seqTransfer: number;
  volumes: LcVolume[];
  movimentos: LcMovement[];
  transferencias: LcTransfer[];
}

let store: LcStore | null = null;
let storePath = '';
let photosDir = '';
const save = () => store && scheduleJsonFileWrite(storePath, () => store);

/** Para outros módulos (Escritório do Gerente, testes). */
export function getLogisticsCenterSnapshot(): LcStore {
  return store || { seqVolume: 0, seqTransfer: 0, volumes: [], movimentos: [], transferencias: [] };
}

const MAX_PHOTOS = 6;
const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

function savePhotos(list: unknown): { ids: string[]; error?: string } {
  const arr = Array.isArray(list) ? list.slice(0, MAX_PHOTOS) : [];
  const ids: string[] = [];
  for (const raw of arr) {
    const m = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(raw || ''));
    if (!m) return { ids, error: 'Foto inválida: envie imagens JPG, PNG ou WEBP.' };
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > MAX_PHOTO_BYTES) return { ids, error: 'Cada foto pode ter até 4 MB.' };
    const isJpg = buf[0] === 0xff && buf[1] === 0xd8;
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isWebp = buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
    if (!isJpg && !isPng && !isWebp) return { ids, error: 'O arquivo enviado não é uma imagem válida.' };
    const id = `${crypto.randomUUID()}.${isJpg ? 'jpg' : isPng ? 'png' : 'webp'}`;
    fs.mkdirSync(photosDir, { recursive: true });
    fs.writeFileSync(path.join(photosDir, id), buf);
    ids.push(id);
  }
  return { ids };
}

const clean = (v: unknown, max = 160) => String(v ?? '').trim().slice(0, max);
const isUnit = (v: unknown): v is LcUnitId => LC_UNITS.some((u) => u.id === v);

export function registerLogisticsCenterRoutes(app: Express, ctx: FreightRouteContext): void {
  const { requireApprovedSession, freightsIndex, pushFreightNotification, getAllServerUsers, FREIGHTS_STORE_DIR } = ctx;
  const dataDir = path.dirname(FREIGHTS_STORE_DIR);
  storePath = path.join(dataDir, 'logistics-center-store.json');
  photosDir = path.join(dataDir, 'logistics-center-photos');
  if (!store) {
    try {
      const p = JSON.parse(fs.readFileSync(storePath, 'utf8'));
      store = {
        seqVolume: Number(p.seqVolume) || 0,
        seqTransfer: Number(p.seqTransfer) || 0,
        volumes: Array.isArray(p.volumes) ? p.volumes : [],
        movimentos: Array.isArray(p.movimentos) ? p.movimentos : [],
        transferencias: Array.isArray(p.transferencias) ? p.transferencias : [],
      };
    } catch {
      store = { seqVolume: 0, seqTransfer: 0, volumes: [], movimentos: [], transferencias: [] };
    }
  }
  const S = store!;

  const allowed = (u: Employee) => hasPagePermission(u, 'centro_logistico');
  const guard = (req: any, res: any, next: any) => (allowed(req.sessionUser) ? next() : res.status(403).json({ error: 'Sem permissão para o Centro Logístico.' }));
  // Registros (entrada, saída, transferência, endereço, avaria, conferência): Expedição e Comercial só consultam
  const opGuard = (req: any, res: any, next: any) =>
    canOperateLogisticsCenter(req.sessionUser) ? next() : res.status(403).json({ error: 'Seu acesso ao Centro Logístico é só para consulta. Os registros são feitos pelo Monitoramento.' });
  const ev = (u: Employee, tipo: LcEvent['tipo'], texto: string, fotos?: string[]): LcEvent => {
    const sp = formatSaoPauloDateTime();
    return { emIso: sp.iso, emFormatado: sp.formatted, porNome: u.name, tipo, texto, ...(fotos?.length ? { fotos } : {}) };
  };
  const occupancy = (unit: LcUnitId) => {
    const occ: Record<string, number> = {};
    for (const v of S.volumes) if (v.unidade === unit && isInWarehouse(v.status) && v.endereco) occ[v.endereco] = (occ[v.endereco] || 0) + 1;
    return occ;
  };
  const cteOf = (f: UnifiedFreightRecord) => f.cteControle?.numero || f.emissaoDocumentos?.docs?.CTE?.numero || '';
  const nfeOf = (f: UnifiedFreightRecord) => f.emissaoDocumentos?.notasFiscais || '';

  /** Avisa o vendedor, Monitoramento e Expedição do frete (cada um na sua página) e a equipe da unidade. */
  const notify = (unit: LcUnitId, author: Employee, title: string, subtitle: string, key: string, freights: UnifiedFreightRecord[]) => {
    const unitName = lcUnit(unit).unidadeOperacional;
    const users = getAllServerUsers().filter((x) => x.active && x.approvalStatus === 'APROVADO');
    const active = new Set(users.map((x) => x.id));
    const sent = new Set<string>([author.id]);
    const send = (id: string | null | undefined, targetSection: 'fretes_comercial' | 'fretes_ativos' | 'fretes_expedicao' | 'centro_logistico', targetId: string) => {
      if (!id || sent.has(id) || !active.has(id)) return;
      sent.add(id);
      pushFreightNotification({ recipientId: id, title, subtitle, dotColor: 'blue', targetSection, targetId, dedupeKey: `centro:${key}:${id}` });
    };
    for (const f of freights) {
      send(f.comercialResponsavelId, 'fretes_comercial', f.id);
      send(f.monitoramentoResponsavelId, 'fretes_ativos', f.id);
      send(f.expedicaoResponsavelId, 'fretes_expedicao', f.id);
    }
    for (const x of users) if (x.accessLevel !== 'ADMINISTRADOR' && allowed(x) && x.accessProfile !== 'COMERCIAL' && String((x as any).location || 'BA - Salvador') === unitName) send(x.id, 'centro_logistico', key);
  };

  const view = (v: LcVolume, now = Date.now()) => {
    const h = hoursSince(v.entradaEmIso, now);
    return { ...v, permanenciaHoras: Math.round(h * 10) / 10, radar: isInWarehouse(v.status) ? dwellTone(h) : null, zona: zoneOf(v.unidade, v.endereco)?.nome || '' };
  };

  // Painel da unidade: mapa do galpão, estoque, movimentos, transferências, indicadores e alertas
  app.get('/api/centro-logistico', requireApprovedSession, guard, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const unit: LcUnitId = isUnit(req.query?.unidade) ? (req.query.unidade as LcUnitId) : 'SSA-BA';
    const now = Date.now();
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bahia' });
    const isToday = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'America/Bahia' }) === today : false);
    const here = S.volumes.filter((v) => v.unidade === unit && isInWarehouse(v.status));
    const occ = occupancy(unit);
    const positions = allPositions(unit);
    const posInfo: Record<string, { volumes: number; maxHoras: number; destinos: string[] }> = {};
    for (const v of here) {
      if (!v.endereco) continue;
      const p = (posInfo[v.endereco] ||= { volumes: 0, maxHoras: 0, destinos: [] });
      p.volumes += 1;
      p.maxHoras = Math.max(p.maxHoras, hoursSince(v.entradaEmIso, now));
      if (!p.destinos.includes(v.destino)) p.destinos.push(v.destino);
    }
    const movs = S.movimentos.filter((m) => m.unidade === unit);
    const trf = S.transferencias.filter((t) => t.origem === unit || t.destino === unit);
    const dwell = here.map((v) => hoursSince(v.entradaEmIso, now));
    const alertas: { tipo: string; texto: string; volumeId?: string; transferenciaId?: string }[] = [];
    // Frete já em viagem/entregue/cancelado mas a mercadoria ainda consta no galpão: dado real divergente
    const SAIU_OP: Record<string, string> = { EM_TRANSPORTE: 'em viagem', CONCLUIDO: 'entregue', CANCELADO: 'cancelado' };
    const SAIU_MON: Record<string, string> = { CARREGADO_EM_TRANSPORTE: 'em viagem', NO_LOCAL_ENTREGA: 'no local de entrega', ENTREGUE: 'entregue', FINALIZADO: 'finalizado' };
    let freteJaSaiu = 0;
    for (const v of here) {
      const fr = v.freightId ? (freightsIndex.get(v.freightId) as UnifiedFreightRecord | undefined) : undefined;
      const sit = fr ? SAIU_MON[String(fr.situacaoMonitoramento || '')] || SAIU_OP[String(fr.situacaoOperacional || '')] : '';
      if (fr && sit) {
        freteJaSaiu += 1;
        alertas.push({ tipo: 'FRETE_SAIU', texto: `${v.codigo}: o frete ${fr.protocol} já está ${sit}, mas a mercadoria ainda consta no galpão (${v.endereco || 'sem endereço'}). Registre a saída ou confira.`, volumeId: v.id });
      }
    }
    for (const v of here) {
      const h = hoursSince(v.entradaEmIso, now);
      if (v.status === 'AVARIADO') alertas.push({ tipo: 'AVARIA', texto: `${v.codigo} avariado: ${v.avaria || 'em análise'}`, volumeId: v.id });
      else if (h > 72) alertas.push({ tipo: 'PARADO', texto: `${v.codigo} (${v.cliente}) parado há ${Math.round(h)} h em ${v.endereco || 'sem endereço'}`, volumeId: v.id });
      else if (v.status === 'RECEBIDO' && h > 4) alertas.push({ tipo: 'SEM_ENDERECO', texto: `${v.codigo} recebido há ${Math.round(h)} h e ainda sem endereço`, volumeId: v.id });
    }
    for (const t of trf) if (t.status === 'EM_TRANSITO' && Date.parse(t.previsaoChegadaIso) < now) alertas.push({ tipo: 'TRANSFERENCIA_ATRASADA', texto: `${t.codigo} atrasada (previsão ${new Date(t.previsaoChegadaIso).toLocaleString('pt-BR')})`, transferenciaId: t.id });
    const capacity = positions.length * 4;
    res.json({
      ok: true,
      unidade: lcUnit(unit),
      unidades: LC_UNITS.map((u) => {
        const n = S.volumes.filter((v) => v.unidade === u.id && isInWarehouse(v.status)).length;
        return { ...u, volumes: n, ocupacao: Math.round((n / (allPositions(u.id).length * 4)) * 100), chegando: S.transferencias.filter((t) => t.destino === u.id && t.status === 'EM_TRANSITO').length };
      }),
      layout: lcLayout(unit).map((z) => ({ ...z, posicoes: z.posicoes.map((p) => ({ id: p, volumes: posInfo[p]?.volumes || 0, radar: posInfo[p] ? dwellTone(posInfo[p].maxHoras) : null, destinos: posInfo[p]?.destinos || [] })) })),
      kpis: {
        volumes: here.length,
        pesoKg: here.reduce((n, v) => n + v.pesoKg, 0),
        ocupacao: Math.round((Object.values(occ).reduce((a, b) => a + b, 0) / capacity) * 100),
        entradasHoje: movs.filter((m) => m.tipo === 'ENTRADA' && isToday(m.emIso)).reduce((n, m) => n + m.volumeIds.length, 0),
        saidasHoje: movs.filter((m) => m.tipo === 'SAIDA' && isToday(m.emIso)).reduce((n, m) => n + m.volumeIds.length, 0),
        chegando: trf.filter((t) => t.destino === unit && t.status === 'EM_TRANSITO').length,
        saindoTransferencia: trf.filter((t) => t.origem === unit && t.status === 'EM_TRANSITO').length,
        permanenciaMediaHoras: dwell.length ? Math.round((dwell.reduce((a, b) => a + b, 0) / dwell.length) * 10) / 10 : 0,
        parados72h: dwell.filter((h) => h > 72).length,
        avariados: here.filter((v) => v.status === 'AVARIADO').length,
        semEndereco: here.filter((v) => v.status === 'RECEBIDO').length,
        freteJaSaiu,
      },
      atualizadoEmIso: new Date(now).toISOString(),
      volumes: here.map((v) => view(v, now)).sort((a, b) => b.entradaEmIso.localeCompare(a.entradaEmIso)),
      movimentos: movs.slice(-60).reverse(),
      transferencias: trf
        .map((t) => ({ ...t, volumes: t.volumeIds.map((id) => S.volumes.find((v) => v.id === id)).filter(Boolean).map((v) => ({ id: v!.id, codigo: v!.codigo, cliente: v!.cliente, destino: v!.destino, status: v!.status, pesoKg: v!.pesoKg })) }))
        .sort((a, b) => b.saidaEmIso.localeCompare(a.saidaEmIso))
        .slice(0, 40),
      alertas: alertas.slice(0, 40),
    });
  });

  // Fretes que podem dar entrada (puxa cliente, CT-e, NF-e, destino)
  app.get('/api/centro-logistico/fretes', requireApprovedSession, guard, (req: AuthenticatedRequest, res) => {
    const q = clean(req.query?.q, 60).toLowerCase();
    const rows = Array.from(freightsIndex.values() as Iterable<UnifiedFreightRecord>)
      .filter((f) => f.situacaoOperacional !== 'CANCELADO' && f.situacaoOperacional !== 'NAO_ENVIADO')
      .filter((f) => !q || [f.protocol, f.cliente, f.clienteNomeFantasia, cteOf(f), f.placaVeiculo, f.destinoCidadeUf].join(' ').toLowerCase().includes(q))
      .sort((a, b) => String(b.updatedAtIso || '').localeCompare(String(a.updatedAtIso || '')))
      .slice(0, 30)
      .map((f) => ({
        id: f.id,
        protocol: f.protocol,
        cliente: f.clienteNomeFantasia || f.cliente,
        clienteDoc: f.clienteCnpj || '',
        cte: cteOf(f),
        nfe: nfeOf(f),
        origem: f.origemCidadeUf,
        destino: f.destinoCidadeUf,
        pesoKg: Number(f.pesoKg || 0),
        volumes: Number(f.volumes || 1),
        tipoCarga: f.tipoCarga || '',
        motorista: f.motoristaNome || '',
        placa: f.placaVeiculo || '',
        vendedor: f.comercialResponsavelNome || '',
      }));
    res.json({ ok: true, rows });
  });

  // Busca única: código da etiqueta, CT-e, NF-e, cliente, protocolo, placa, destino
  app.get('/api/centro-logistico/busca', requireApprovedSession, guard, (req: AuthenticatedRequest, res) => {
    const q = clean(req.query?.q, 80).toLowerCase();
    if (q.length < 2) {
      res.json({ ok: true, rows: [] });
      return;
    }
    const movById = new Map(S.movimentos.map((m) => [m.id, m]));
    const rows = S.volumes
      .filter((v) => {
        const ent = movById.get(v.entradaMovimentoId);
        const sai = v.saidaMovimentoId ? movById.get(v.saidaMovimentoId) : undefined;
        return [v.codigo, v.cte, v.nfe, v.cliente, v.clienteDoc, v.protocolo, v.destino, v.origem, v.descricao, ent?.placa, ent?.motorista, sai?.placa, sai?.motorista].join(' ').toLowerCase().includes(q);
      })
      .slice(0, 60)
      .map((v) => view(v));
    res.json({ ok: true, rows });
  });

  // Ficha do frete pelo CT-e: dados do frete + onde está cada volume (galpão, em transferência, saiu, ainda não chegou)
  const SIT_MON: Record<string, string> = {
    DEVOLVIDO_EXPEDICAO: 'Devolvido à Expedição', NAO_LIBERADO: 'Não liberado', NOVO_PARA_CARREGAR: 'Aguardando coleta',
    EM_DESLOCAMENTO_COLETA: 'Indo para a coleta', NO_LOCAL_COLETA: 'No local de coleta', CARREGADO_EM_TRANSPORTE: 'Em viagem',
    NO_LOCAL_ENTREGA: 'No local de entrega', ENTREGUE: 'Entregue', FINALIZADO: 'Finalizado',
  };
  const SIT_OP: Record<string, string> = {
    DISPONIVEL_FILA: 'Na fila da Expedição', RECEBIDO: 'Recebido na Expedição', EM_PREPARACAO: 'Em preparação',
    AGUARDANDO_FECHAMENTO: 'Aguardando fechamento', DEVOLVIDO_CORRECAO: 'Devolvido para correção', FECHADO: 'Fechado na Expedição',
    AGUARDANDO_COLETA: 'Aguardando coleta', EM_TRANSPORTE: 'Em viagem', CONCLUIDO: 'Concluído', LIBERADO_MONITORAMENTO: 'No Monitoramento', CANCELADO: 'Cancelado',
  };
  const digits = (x: string) => x.replace(/\D/g, '');
  app.get('/api/centro-logistico/frete-cte', requireApprovedSession, guard, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const q = clean(req.query?.q, 80).toLowerCase();
    if (q.length < 2) {
      res.json({ ok: true, rows: [] });
      return;
    }
    const qd = digits(q);
    // CT-e e NF-e batem também sem zeros à esquerda e sem pontuação (000123 = 123)
    const docHit = (doc: string) => {
      const d = digits(doc).replace(/^0+/, '');
      const qq = qd.replace(/^0+/, '');
      return !!d && qq.length >= 2 && d.includes(qq);
    };
    // CT-e/NF-e informados na entrada do volume também levam ao frete
    const viaVolume = new Map<string, number>();
    for (const v of S.volumes) {
      if (!v.freightId) continue;
      const sc = docHit(v.cte || '') ? 3 : docHit(v.nfe || '') ? 2 : 0;
      if (sc) viaVolume.set(v.freightId, Math.max(viaVolume.get(v.freightId) || 0, sc));
    }
    const matches = Array.from(freightsIndex.values() as Iterable<UnifiedFreightRecord>)
      .filter((f) => f.situacaoOperacional !== 'NAO_ENVIADO')
      .map((f) => {
        const volCte = S.volumes.find((v) => v.freightId === f.id && v.cte)?.cte || '';
        const cte = cteOf(f) || volCte;
        const nfe = nfeOf(f) || S.volumes.find((v) => v.freightId === f.id && v.nfe)?.nfe || '';
        const byDoc = Math.max(docHit(cte) ? 3 : docHit(nfe) ? 2 : 0, viaVolume.get(f.id) || 0);
        const byText = [f.protocol, f.cliente, f.clienteNomeFantasia, cte, nfe, f.placaVeiculo].join(' ').toLowerCase().includes(q) ? 1 : 0;
        return { f, cte, nfe, score: Math.max(byDoc, byText) };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || String(b.f.updatedAtIso || '').localeCompare(String(a.f.updatedAtIso || '')))
      .slice(0, 8);
    const movById = new Map(S.movimentos.map((m) => [m.id, m]));
    const rows = matches.map(({ f, cte, nfe }) => {
      const vols = S.volumes.filter((v) => v.freightId === f.id || (!!cte && !!v.cte && digits(v.cte).replace(/^0+/, '') === digits(cte).replace(/^0+/, '')));
      const volumes = vols.map((v) => {
        const ent = movById.get(v.entradaMovimentoId);
        const sai = v.saidaMovimentoId ? movById.get(v.saidaMovimentoId) : undefined;
        const trf = v.transferenciaId ? S.transferencias.find((t) => t.id === v.transferenciaId) : undefined;
        const unitName = lcUnit(v.unidade).nome;
        let onde = '';
        if (isInWarehouse(v.status)) onde = `${unitName} · ${v.endereco ? `posição ${v.endereco}` : 'aguardando endereço'}`;
        else if (v.status === 'EM_TRANSFERENCIA' && trf) onde = `Em transferência ${trf.codigo} para ${lcUnit(trf.destino).nome} · previsão ${new Date(trf.previsaoChegadaIso).toLocaleString('pt-BR', { timeZone: 'America/Bahia', dateStyle: 'short', timeStyle: 'short' })}`;
        else if (v.status === 'EXPEDIDO') onde = `Saiu de ${unitName}${sai ? ` em ${sai.emFormatado}${sai.placa ? ` · placa ${sai.placa}` : ''}${sai.origemDestino ? ` · ${sai.origemDestino}` : ''}` : ''}`;
        else if (v.status === 'FALTA') onde = `Falta: não chegou em ${unitName}`;
        else onde = unitName;
        return { ...view(v), onde, entradaPlaca: ent?.placa || '', saidaEmFormatado: sai?.emFormatado || '' };
      });
      const noGalpao = volumes.filter((v) => isInWarehouse(v.status)).length;
      const emTransf = volumes.filter((v) => v.status === 'EM_TRANSFERENCIA').length;
      const saiu = volumes.filter((v) => v.status === 'EXPEDIDO').length;
      const sitFrete = SIT_MON[String(f.situacaoMonitoramento || '')] || SIT_OP[String(f.situacaoOperacional || '')] || '';
      // Resumo em uma frase: onde a carga está agora
      let resumo: string;
      const jaSeguiu = ['CARREGADO_EM_TRANSPORTE', 'NO_LOCAL_ENTREGA', 'ENTREGUE', 'FINALIZADO'].includes(String(f.situacaoMonitoramento || '')) || ['EM_TRANSPORTE', 'CONCLUIDO'].includes(String(f.situacaoOperacional || ''));
      if (!volumes.length) resumo = jaSeguiu ? `Este frete não passou pelo Centro Logístico: a carga seguiu direto da coleta para o destino (${sitFrete.toLowerCase() || 'em andamento'}).` : 'A mercadoria deste CT-e ainda não deu entrada no Centro Logístico.';
      else if (noGalpao === volumes.length) resumo = `Toda a mercadoria está no galpão (${noGalpao} ${noGalpao === 1 ? 'volume' : 'volumes'}).`;
      else if (saiu === volumes.length) resumo = 'A mercadoria já saiu do galpão.';
      else if (emTransf === volumes.length) resumo = 'A mercadoria está em transferência entre as unidades.';
      else resumo = [noGalpao && `${noGalpao} no galpão`, emTransf && `${emTransf} em transferência`, saiu && `${saiu} já saíram`].filter(Boolean).join(' · ') + '.';
      return {
        id: f.id,
        protocol: f.protocol,
        cte,
        nfe,
        cliente: f.clienteNomeFantasia || f.cliente,
        origem: f.origemCidadeUf,
        destino: f.destinoCidadeUf,
        tipoCarga: f.tipoCarga || '',
        pesoKg: Number(f.pesoKg || 0),
        volumesFrete: Number(f.volumes || 0),
        motorista: f.motoristaNome || '',
        placa: f.placaVeiculo || '',
        vendedor: f.comercialResponsavelNome || '',
        situacao: sitFrete,
        cancelado: f.situacaoOperacional === 'CANCELADO',
        resumo,
        volumes,
      };
    });
    res.json({ ok: true, rows });
  });

  app.get('/api/centro-logistico/volumes/:id', requireApprovedSession, guard, (req: AuthenticatedRequest, res) => {
    const v = S.volumes.find((x) => x.id === req.params.id || x.codigo === req.params.id);
    if (!v) {
      res.status(404).json({ error: 'Volume não encontrado.' });
      return;
    }
    const entrada = S.movimentos.find((m) => m.id === v.entradaMovimentoId);
    const saida = v.saidaMovimentoId ? S.movimentos.find((m) => m.id === v.saidaMovimentoId) : undefined;
    const transferencia = v.transferenciaId ? S.transferencias.find((t) => t.id === v.transferenciaId) : undefined;
    res.json({ ok: true, row: view(v), entrada, saida, transferencia });
  });

  app.get('/api/centro-logistico/fotos/:id', requireApprovedSession, guard, (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id || '');
    if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(id)) {
      res.status(400).json({ error: 'Foto inválida.' });
      return;
    }
    const file = path.join(photosDir, id);
    if (!fs.existsSync(file)) {
      res.status(404).json({ error: 'Foto não encontrada.' });
      return;
    }
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.sendFile(file);
  });

  // Entrada: veículo descarregou mercadoria no galpão
  app.post('/api/centro-logistico/entrada', requireApprovedSession, guard, opGuard, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const b = req.body || {};
    if (!isUnit(b.unidade)) {
      res.status(400).json({ error: 'Escolha a unidade (Salvador ou Guarulhos).' });
      return;
    }
    const unit = b.unidade as LcUnitId;
    const motorista = clean(b.motorista, 120);
    const placa = clean(b.placa, 10).toUpperCase();
    if (!motorista || !placa) {
      res.status(400).json({ error: 'Informe o motorista e a placa do veículo que descarregou.' });
      return;
    }
    const itens: any[] = Array.isArray(b.volumes) ? b.volumes.slice(0, 50) : [];
    if (!itens.length) {
      res.status(400).json({ error: 'Informe pelo menos uma mercadoria (volume).' });
      return;
    }
    const tipo = ['COLETA', 'TRANSFERENCIA', 'CLIENTE_ENTREGOU', 'DEVOLUCAO'].includes(b.tipo) ? b.tipo : 'COLETA';
    const photos = savePhotos(b.fotos);
    if (photos.error) {
      res.status(400).json({ error: photos.error });
      return;
    }
    const sp = formatSaoPauloDateTime();
    const mov: LcMovement = {
      id: `mov-${crypto.randomUUID()}`,
      tipo: 'ENTRADA',
      unidade: unit,
      emIso: sp.iso,
      emFormatado: sp.formatted,
      porNome: u.name,
      motorista,
      motoristaDoc: clean(b.motoristaDoc, 20) || undefined,
      placa,
      veiculo: clean(b.veiculo, 60) || undefined,
      transportadora: clean(b.transportadora, 120) || undefined,
      origemDestino: clean(b.origem, 120),
      doca: clean(b.doca, 20) || undefined,
      volumeIds: [],
      fotos: photos.ids,
      observacao: clean(b.observacao, 500) || undefined,
      freightIds: [],
    };
    const occ = occupancy(unit);
    const created: LcVolume[] = [];
    const freights: UnifiedFreightRecord[] = [];
    for (const it of itens) {
      const f = it.freightId ? (freightsIndex.get(String(it.freightId)) as UnifiedFreightRecord | undefined) : undefined;
      if (f && !freights.includes(f)) freights.push(f);
      const destino = clean(it.destino, 120) || f?.destinoCidadeUf || '';
      const cliente = clean(it.cliente, 160) || f?.clienteNomeFantasia || f?.cliente || '';
      if (!cliente || !destino) {
        res.status(400).json({ error: 'Cada mercadoria precisa de cliente e destino (ou vínculo com um frete).' });
        return;
      }
      const requested = clean(it.endereco, 10).toUpperCase();
      const endereco = requested && allPositions(unit).includes(requested) ? requested : b.enderecarAgora === false ? '' : suggestAddress(unit, destino, occ);
      if (endereco) occ[endereco] = (occ[endereco] || 0) + 1;
      S.seqVolume += 1;
      const v: LcVolume = {
        id: `vol-${crypto.randomUUID()}`,
        codigo: volumeCode(unit, S.seqVolume),
        unidade: unit,
        status: endereco ? 'ARMAZENADO' : 'RECEBIDO',
        endereco,
        freightId: f?.id,
        protocolo: f?.protocol,
        cte: clean(it.cte, 20) || (f ? cteOf(f) : '') || undefined,
        nfe: clean(it.nfe, 200) || (f ? nfeOf(f) : '') || undefined,
        cliente,
        clienteDoc: clean(it.clienteDoc, 20) || f?.clienteCnpj || undefined,
        vendedor: f?.comercialResponsavelNome || undefined,
        descricao: clean(it.descricao, 200) || f?.tipoCarga || 'Mercadoria',
        quantidade: Math.max(1, Math.round(Number(it.quantidade) || 1)),
        pesoKg: Math.max(0, Number(it.pesoKg) || 0),
        origem: clean(it.origem, 120) || f?.origemCidadeUf || mov.origemDestino,
        destino,
        entradaEmIso: sp.iso,
        entradaEmFormatado: sp.formatted,
        entradaPor: u.name,
        entradaTipo: tipo,
        entradaMovimentoId: mov.id,
        eventos: [],
      };
      v.eventos.push(ev(u, 'ENTRADA', `Entrada em ${lcUnit(unit).nome} (${tipo === 'COLETA' ? 'coleta' : tipo === 'TRANSFERENCIA' ? 'transferência' : tipo === 'DEVOLUCAO' ? 'devolução' : 'cliente entregou'}). Veículo ${placa}, motorista ${motorista}.${endereco ? ` Endereçado em ${endereco} (rota ${destino}).` : ''}`, photos.ids));
      created.push(v);
    }
    mov.volumeIds = created.map((v) => v.id);
    mov.freightIds = freights.map((f) => f.id);
    S.volumes.push(...created);
    S.movimentos.push(mov);
    save();
    const resumo = created.length === 1 ? `${created[0].codigo} · ${created[0].cliente} → ${created[0].destino}` : `${created.length} volumes (${[...new Set(created.map((v) => v.cliente))].slice(0, 3).join(', ')})`;
    notify(unit, u, `Mercadoria entrou no galpão — ${lcUnit(unit).nome}`, `${resumo}. Veículo ${placa}, motorista ${motorista}. Registrado por ${u.name}.`, mov.id, freights);
    res.status(201).json({ ok: true, movimento: mov, volumes: created.map((v) => view(v)) });
  });

  const findVolume = (req: AuthenticatedRequest, res: any): LcVolume | null => {
    const v = S.volumes.find((x) => x.id === req.params.id);
    if (!v) {
      res.status(404).json({ error: 'Volume não encontrado.' });
      return null;
    }
    return v;
  };

  // Mudar o endereço (guardar, mover, separar na doca)
  app.post('/api/centro-logistico/volumes/:id/endereco', requireApprovedSession, guard, opGuard, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const v = findVolume(req, res);
    if (!v) return;
    if (!isInWarehouse(v.status)) {
      res.status(409).json({ error: 'O volume não está no galpão.' });
      return;
    }
    const pos = clean(req.body?.endereco, 10).toUpperCase();
    if (!allPositions(v.unidade).includes(pos)) {
      res.status(400).json({ error: 'Endereço inexistente nesta unidade.' });
      return;
    }
    const zone = zoneOf(v.unidade, pos)!;
    const from = v.endereco || 'recebimento';
    v.endereco = pos;
    const wasDamaged = v.status === 'AVARIADO';
    if (zone.tipo === 'EXPEDICAO') v.status = 'SEPARADO';
    else if (zone.tipo === 'RECEBIMENTO') v.status = 'RECEBIDO';
    else if (zone.tipo === 'AVARIAS') v.status = wasDamaged ? 'AVARIADO' : 'ARMAZENADO';
    else v.status = 'ARMAZENADO';
    const liberada = wasDamaged && v.status !== 'AVARIADO';
    if (liberada) v.avaria = undefined;
    v.eventos.push(ev(u, zone.tipo === 'EXPEDICAO' ? 'SEPARACAO' : 'ENDERECO', `Movido de ${from} para ${pos} (${zone.nome}).${liberada ? ' Avaria liberada.' : ''}`));
    save();
    res.json({ ok: true, row: view(v) });
  });

  // Registrar avaria (com fotos): volume vai para a área de avarias
  app.post('/api/centro-logistico/volumes/:id/avaria', requireApprovedSession, guard, opGuard, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const v = findVolume(req, res);
    if (!v) return;
    const desc = clean(req.body?.descricao, 300);
    if (desc.length < 5) {
      res.status(400).json({ error: 'Descreva a avaria (mínimo 5 caracteres).' });
      return;
    }
    const photos = savePhotos(req.body?.fotos);
    if (photos.error) {
      res.status(400).json({ error: photos.error });
      return;
    }
    const occ = occupancy(v.unidade);
    const avr = lcLayout(v.unidade).find((z) => z.tipo === 'AVARIAS')!.posicoes;
    // Cada avaria ganha o seu quadrado (o mapa cresce sozinho quando passam de 4).
    v.endereco = avr.find((p) => !occ[p]) || avr.find((p) => (occ[p] || 0) < 4) || avr[0];
    v.status = 'AVARIADO';
    v.avaria = desc;
    v.eventos.push(ev(u, 'AVARIA', `Avaria registrada: ${desc}. Movido para ${v.endereco}.`, photos.ids));
    save();
    const f = v.freightId ? (freightsIndex.get(v.freightId) as UnifiedFreightRecord | undefined) : undefined;
    notify(v.unidade, u, `Avaria no galpão — ${v.codigo}`, `${v.cliente} → ${v.destino}: ${desc}.`, `avaria:${v.id}`, f ? [f] : []);
    res.json({ ok: true, row: view(v) });
  });

  // Saída: veículo carregou mercadoria e saiu do galpão
  app.post('/api/centro-logistico/saida', requireApprovedSession, guard, opGuard, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const b = req.body || {};
    const ids: string[] = Array.isArray(b.volumeIds) ? [...new Set(b.volumeIds.map(String))] as string[] : [];
    const vols = ids.map((id) => S.volumes.find((v) => v.id === id)).filter(Boolean) as LcVolume[];
    if (!vols.length || vols.length !== ids.length) {
      res.status(400).json({ error: 'Selecione os volumes que estão saindo.' });
      return;
    }
    const unit = vols[0].unidade;
    if (vols.some((v) => v.unidade !== unit || !isInWarehouse(v.status))) {
      res.status(409).json({ error: 'Todos os volumes precisam estar no galpão desta unidade.' });
      return;
    }
    const motorista = clean(b.motorista, 120);
    const placa = clean(b.placa, 10).toUpperCase();
    if (!motorista || !placa) {
      res.status(400).json({ error: 'Informe o motorista e a placa do veículo que carregou.' });
      return;
    }
    const photos = savePhotos(b.fotos);
    if (photos.error) {
      res.status(400).json({ error: photos.error });
      return;
    }
    const sp = formatSaoPauloDateTime();
    const freights = [...new Set(vols.map((v) => v.freightId).filter(Boolean))].map((id) => freightsIndex.get(id!) as UnifiedFreightRecord).filter(Boolean);
    const mov: LcMovement = {
      id: `mov-${crypto.randomUUID()}`,
      tipo: 'SAIDA',
      unidade: unit,
      emIso: sp.iso,
      emFormatado: sp.formatted,
      porNome: u.name,
      motorista,
      motoristaDoc: clean(b.motoristaDoc, 20) || undefined,
      placa,
      veiculo: clean(b.veiculo, 60) || undefined,
      transportadora: clean(b.transportadora, 120) || undefined,
      origemDestino: clean(b.destino, 120) || [...new Set(vols.map((v) => v.destino))].join(', '),
      doca: clean(b.doca, 20) || undefined,
      motivo: clean(b.motivo, 40) || 'ENTREGA',
      volumeIds: vols.map((v) => v.id),
      fotos: photos.ids,
      observacao: clean(b.observacao, 500) || undefined,
      freightIds: freights.map((f) => f.id),
    };
    for (const v of vols) {
      v.status = 'EXPEDIDO';
      v.saidaMovimentoId = mov.id;
      v.eventos.push(ev(u, 'SAIDA', `Saiu de ${v.endereco || 'galpão'} no veículo ${placa} (motorista ${motorista}) para ${v.destino}.${mov.doca ? ` Caminhão na ${mov.doca}.` : ''}`, photos.ids));
      v.endereco = '';
    }
    S.movimentos.push(mov);
    save();
    notify(unit, u, `Mercadoria saiu do galpão — ${lcUnit(unit).nome}`, `${vols.length} volume(s) no veículo ${placa}, motorista ${motorista}, destino ${mov.origemDestino}.`, mov.id, freights);
    res.status(201).json({ ok: true, movimento: mov });
  });

  // Transferência entre unidades (SP ⇄ BA): romaneio, saída e recebimento com conferência
  app.post('/api/centro-logistico/transferencias', requireApprovedSession, guard, opGuard, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const b = req.body || {};
    const ids: string[] = Array.isArray(b.volumeIds) ? [...new Set(b.volumeIds.map(String))] as string[] : [];
    const vols = ids.map((id) => S.volumes.find((v) => v.id === id)).filter(Boolean) as LcVolume[];
    if (!vols.length || vols.length !== ids.length) {
      res.status(400).json({ error: 'Selecione os volumes da transferência.' });
      return;
    }
    const origem = vols[0].unidade;
    if (vols.some((v) => v.unidade !== origem || !isInWarehouse(v.status) || v.status === 'AVARIADO')) {
      res.status(409).json({ error: 'Os volumes precisam estar no galpão de origem e sem avaria.' });
      return;
    }
    const motorista = clean(b.motorista, 120);
    const placa = clean(b.placa, 10).toUpperCase();
    if (!motorista || !placa) {
      res.status(400).json({ error: 'Informe o motorista e a placa da transferência.' });
      return;
    }
    const photos = savePhotos(b.fotos);
    if (photos.error) {
      res.status(400).json({ error: photos.error });
      return;
    }
    const destino = otherUnit(origem).id;
    const sp = formatSaoPauloDateTime();
    const prev = Date.parse(String(b.previsaoChegadaIso || ''));
    S.seqTransfer += 1;
    const t: LcTransfer = {
      id: `trf-${crypto.randomUUID()}`,
      codigo: `TRF-${String(S.seqTransfer).padStart(3, '0')}`,
      origem,
      destino,
      status: 'EM_TRANSITO',
      volumeIds: vols.map((v) => v.id),
      saidaEmIso: sp.iso,
      saidaEmFormatado: sp.formatted,
      saidaPor: u.name,
      previsaoChegadaIso: Number.isFinite(prev) ? new Date(prev).toISOString() : new Date(Date.now() + 40 * 3600_000).toISOString(),
      motorista,
      motoristaDoc: clean(b.motoristaDoc, 20) || undefined,
      placa,
      veiculo: clean(b.veiculo, 60) || undefined,
      transportadora: clean(b.transportadora, 120) || undefined,
      faltas: [],
      avariados: [],
      fotosSaida: photos.ids,
      fotosChegada: [],
      observacao: clean(b.observacao, 500) || undefined,
    };
    for (const v of vols) {
      v.status = 'EM_TRANSFERENCIA';
      v.transferenciaId = t.id;
      v.eventos.push(ev(u, 'TRANSFERENCIA_SAIDA', `Saiu de ${v.endereco || 'galpão'} na transferência ${t.codigo} para ${lcUnit(destino).nome} (veículo ${placa}, motorista ${motorista}).`, photos.ids));
      v.endereco = '';
    }
    S.transferencias.push(t);
    save();
    const freights = [...new Set(vols.map((v) => v.freightId).filter(Boolean))].map((id) => freightsIndex.get(id!) as UnifiedFreightRecord).filter(Boolean);
    notify(destino, u, `Transferência a caminho — ${t.codigo}`, `${vols.length} volume(s) saindo de ${lcUnit(origem).nome} no veículo ${placa}. Previsão: ${new Date(t.previsaoChegadaIso).toLocaleString('pt-BR', { timeZone: 'America/Bahia' })}.`, t.id, freights);
    res.status(201).json({ ok: true, transferencia: t });
  });

  // Volume marcado como FALTA na conferência que apareceu depois: entra no galpão de destino da transferência
  app.post('/api/centro-logistico/volumes/:id/chegada-tardia', requireApprovedSession, guard, opGuard, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const v = findVolume(req, res);
    if (!v) return;
    const t = v.transferenciaId ? S.transferencias.find((x) => x.id === v.transferenciaId) : undefined;
    if (v.status !== 'FALTA' || !t) {
      res.status(409).json({ error: 'Este volume não está marcado como falta em uma transferência.' });
      return;
    }
    const sp = formatSaoPauloDateTime();
    const occ = occupancy(t.destino);
    v.unidade = t.destino;
    v.entradaEmIso = sp.iso;
    v.entradaEmFormatado = sp.formatted;
    v.endereco = suggestAddress(t.destino, v.destino, occ);
    v.status = 'ARMAZENADO';
    v.eventos.push(ev(u, 'TRANSFERENCIA_CHEGADA', `Chegou depois em ${lcUnit(t.destino).nome} (estava como falta na ${t.codigo}). Endereço ${v.endereco}.`));
    t.faltas = t.faltas.filter((id) => id !== v.id);
    if (!t.faltas.length && !t.avariados.length) t.status = 'RECEBIDA';
    save();
    notify(t.origem, u, `${t.codigo}: volume localizado`, `${v.codigo} (${v.cliente}) chegou depois em ${lcUnit(t.destino).nome} e foi guardado em ${v.endereco}.`, `${t.id}:tardia:${v.id}`, []);
    res.json({ ok: true, row: view(v), transferencia: t });
  });

  app.post('/api/centro-logistico/transferencias/:id/receber', requireApprovedSession, guard, opGuard, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const t = S.transferencias.find((x) => x.id === req.params.id);
    if (!t) {
      res.status(404).json({ error: 'Transferência não encontrada.' });
      return;
    }
    if (t.status !== 'EM_TRANSITO') {
      res.status(409).json({ error: 'Esta transferência já foi recebida.' });
      return;
    }
    const b = req.body || {};
    const recebidos = new Set<string>((Array.isArray(b.recebidos) ? b.recebidos : []).map(String));
    const avariados = new Set<string>((Array.isArray(b.avariados) ? b.avariados : []).map(String));
    const photos = savePhotos(b.fotos);
    if (photos.error) {
      res.status(400).json({ error: photos.error });
      return;
    }
    const sp = formatSaoPauloDateTime();
    const occ = occupancy(t.destino);
    const avrZone = lcLayout(t.destino).find((z) => z.tipo === 'AVARIAS')!.posicoes;
    for (const id of t.volumeIds) {
      const v = S.volumes.find((x) => x.id === id);
      if (!v) continue;
      if (!recebidos.has(id) && !avariados.has(id)) {
        v.status = 'FALTA';
        t.faltas.push(id);
        v.eventos.push(ev(u, 'FALTA', `Não chegou na conferência da ${t.codigo} em ${lcUnit(t.destino).nome}.`));
        continue;
      }
      v.unidade = t.destino;
      v.entradaEmIso = sp.iso; // permanência conta a partir da chegada nesta unidade
      v.entradaEmFormatado = sp.formatted;
      if (avariados.has(id)) {
        v.status = 'AVARIADO';
        v.avaria = clean(b.descricaoAvaria, 300) || 'Avaria identificada na chegada da transferência';
        v.endereco = avrZone.find((p) => (occ[p] || 0) < 4) || avrZone[0];
        t.avariados.push(id);
      } else {
        v.endereco = suggestAddress(t.destino, v.destino, occ);
        v.status = 'ARMAZENADO';
      }
      occ[v.endereco] = (occ[v.endereco] || 0) + 1;
      v.eventos.push(ev(u, 'TRANSFERENCIA_CHEGADA', `Chegou em ${lcUnit(t.destino).nome} pela ${t.codigo}${avariados.has(id) ? ' com AVARIA' : ''}. Endereço ${v.endereco}.`, photos.ids));
    }
    t.status = t.faltas.length || t.avariados.length ? 'RECEBIDA_COM_DIVERGENCIA' : 'RECEBIDA';
    t.chegadaEmIso = sp.iso;
    t.chegadaEmFormatado = sp.formatted;
    t.recebidaPor = u.name;
    t.fotosChegada = photos.ids;
    if (clean(b.observacao, 500)) t.observacao = [t.observacao, clean(b.observacao, 500)].filter(Boolean).join(' | ');
    save();
    notify(
      t.origem,
      u,
      `${t.codigo} ${t.status === 'RECEBIDA' ? 'recebida sem divergência' : 'recebida com divergência'}`,
      `${lcUnit(t.destino).nome}: ${t.volumeIds.length - t.faltas.length - t.avariados.length} ok, ${t.avariados.length} avariado(s), ${t.faltas.length} falta(s).`,
      `${t.id}:recebida`,
      []
    );
    res.json({ ok: true, transferencia: t });
  });
}
