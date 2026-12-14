import { stickerPreview } from '../lib/rodovarStickers.ts';
import { formatSaoPauloDateTime } from './saoPauloTime.ts';
import { publishFlowChange, publishNotification } from './realtimeBus.ts';
import {
  computeFreightMargin,
  formatMargemIndice,
  MARGEM_INDICE_MINIMO,
  MARGEM_INDICE_CRITICO,
} from '../lib/freightMargin.ts';
import { SALDO_PRAZO_HORAS,
  buildAndValidatePaymentConfig,
  classifyMandatoryDocumentByFileName,
  computeMandatoryDocumentsStatus,
  effectiveExpeditionChecklist,
  evaluateFinancialObligationDeadline,
  expeditionChecklistCount,
  expeditionPaymentMode,
  formatBRLFromCentavos,
  getMissingMandatoryDocumentsErrors,
  getVideochamadaVerificationStatus,
  hasVideochamadaProofOrDispensation,
  MANDATORY_FREIGHT_DOC_LABELS,
  MANDATORY_FREIGHT_DOC_TYPES,
} from '../lib/expeditionValidation.ts';
import type { Express, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  JsonShardedFreightRepository,
  listAllFreightDocFilePaths,
  resolveShardedDocPaths,
} from './storage/jsonShardedFreightRepository.ts';
import type {
  CarrierBrand,
  CommercialFreightStatus,
  CorporateNotification,
  Employee,
  FinancialDeadlineNotificationMeta,
  FinancialFreightStatus,
  FreightAttachmentCategory,
  FreightCommercialOrigin,
  FreightCteControl,
  FreightCteFiscalStatus,
  FreightExecutionModality,
  FreightHistoryEventType,
  FreightPaymentConditionsConfig,
  FreteBrasExternalInfo,
  MandatoryDocDispensation,
  MandatoryFreightDocType,
  MonitoringFreightStatus,
  OperationalFreightStatus,
  OperationalUnit,
  OwnFleetTripCosts,
  UnifiedFreightAttachment,
  UnifiedFreightChecklist,
  UnifiedFreightComment,
  UnifiedFreightDetailsPayload,
  UnifiedFreightHistoryEntry,
  UnifiedFreightOccurrence,
  UnifiedFreightRecord,
  UserRole,
  VideochamadaStageDispensation,
} from '../types/index.ts';
import {
  canOperateMonitoring,
  canOperateEmission,
  canAccessComercialFreights,
  canAccessExpedicaoFreights,
  canAccessFinanceiroFreights,
  canAccessMonitoramentoFreights,
  canViewFinancialValuesAndStats,
  canViewFreightTeam,
  hasFreightAlertAudience,
  hasPagePermission,
  isLogisticsManager,
  shouldUserReceiveNotification,
} from '../lib/permissions.ts';
import {
  formatIsoDateBr,
  formatTextEmbeddedIsoDatesBr,
} from '../lib/freightClassificationLabels.ts';
import {
  isNeonConfigured,
  isIsolatedTestEnv,
  persistNotificationToNeon,
  loadNotificationsFromNeon,
  loadDismissedNotificationIdsFromNeon,
  markNotificationReadInNeon,
  dismissNotificationInNeon,
  markAllNotificationsReadInNeon,
  flushPendingNeonWrites,
  persistFreightToNeon,
  deleteFreightFromNeon,
  persistStateSnapshotToNeon,
  persistSystemAssetToNeon,
  getSystemAssetFromNeon,
  queryMonitoringFreightsFromNeon,
  persistDocumentRowToNeon,
  deleteDocumentRowFromNeon,
  loadDocumentRowsPageFromNeon,
  loadFreightPayloadsPageFromNeon,
  canUseNeonDatabase,
  sql,
} from '../../neon.ts';
import { resolveDataRoot } from './dataRoot.ts';
import { registerFreightNotificationRoutes } from './routes/freightNotificationRoutes.ts';
import { registerFreightQueryRoutes } from './routes/freightQueryRoutes.ts';
import { registerFreightCommercialRoutes } from './routes/freightCommercialRoutes.ts';
import { registerFreightOperationRoutes } from './routes/freightOperationRoutes.ts';
import { registerEmissionRoutes } from './routes/emissionRoutes.ts';
import { registerTripRoutes } from './routes/tripRoutes.ts';
import { registerCteTrackingRoutes } from './routes/cteTrackingRoutes.ts';
import { registerLogisticsCenterRoutes } from './routes/logisticsCenterRoutes.ts';
import { registerMonitora2xrRoutes } from './routes/monitora2xrRoutes.ts';
import { registerMonitoraMapRoutes } from './routes/monitoraMapRoutes.ts';
import { registerFreightRecordRoutes } from './routes/freightRecordRoutes.ts';
import { registerFreightImportRoutes } from './routes/freightImportRoutes.ts';
import { registerFreightChatRoutes } from './routes/freightChatRoutes.ts';
import { registerPixIssueRoutes } from './routes/pixIssueRoutes.ts';
import {
  checkCteDuplicityAcrossFreights,
  computeOperationalDatesSummaryForEntity,
  getOrLoadLogisticsHubState,
  parseCteXmlContent,
  registerLogisticsHubRoutes,
  unlinkFreightFromLogisticsHub,
} from './logisticsHubEngine.ts';

export const RODOVAR_CNPJ = '49.908.710/0001-03';
export const RODOVAR_RAZAO_SOCIAL = 'RODOVAR LOGÍSTICA E TRANSPORTES RODOVIÁRIOS LTDA';

export const COMPANY_OFFICIAL_PROFILES: Record<
  'RODOVAR' | 'VL TRANSPORTES' | 'RCK FLUX LOG LTDA',
  {
    razaoSocial: string;
    cnpj: string;
    ie: string;
    endereco: string;
    telefone: string;
  }
> = {
  RODOVAR: {
    razaoSocial: 'RODOVAR TRANSPORTES E LOGISTICA',
    cnpj: '49908710000103',
    ie: '205429099',
    endereco: 'TRAVESSA ACALANTO / JARDIM DAS MARGARIDAS - SALVADOR - BA',
    telefone: '(71) 9 9920-2476',
  },
  'RCK FLUX LOG LTDA': {
    razaoSocial: 'RCK FLUX LOG LTDA',
    cnpj: '29235047000116',
    ie: '',
    endereco: 'SALVADOR - BA',
    telefone: '(71) 9 9920-2476',
  },
  'VL TRANSPORTES': {
    razaoSocial: 'VL TRANSPORTES LTDA',
    cnpj: '54506363000122',
    ie: '',
    endereco: 'R JUBIABA, 292 - LUIS EDUARDO MAGALHAES - SIMOES FILHO / BA',
    telefone: '(71) 9 9920-2476',
  },
};

const ROOT_DIR = resolveDataRoot();
const FREIGHTS_STORE_DIR = path.join(ROOT_DIR, 'data', 'freights-store');
const FREIGHT_ATTACHMENTS_DIR = path.join(ROOT_DIR, 'data', 'freight-attachments');
const NOTIFICATIONS_FILE = path.join(FREIGHTS_STORE_DIR, '_notifications.json');
const SEQUENCE_FILE = path.join(FREIGHTS_STORE_DIR, '_sequence.json');

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

// Movida para saoPauloTime.ts (evita dependência circular com logisticsHubEngine.ts)
export { formatSaoPauloDateTime } from './saoPauloTime.ts';

export interface FreightSubDocument {
  freightId: string;
  anexos: UnifiedFreightAttachment[];
  comentarios: UnifiedFreightComment[];
  ocorrencias: UnifiedFreightOccurrence[];
  historico: UnifiedFreightHistoryEntry[];
}

export interface ServerNotificationRecord extends CorporateNotification {
  recipientId: string;
  createdAtIso: string;
  dedupeKey?: string;
  dismissed?: boolean;
}

// In-memory index of individual freight documents for fast cursor queries and atomic locks
// ---------------------------------------------------------------------------
// Índices secundários (escala: 100 mil+ fretes). Evitam percorrer TODOS os fretes
// para achar outros fretes do mesmo cliente ou do mesmo motorista/placa.
// São atualizados automaticamente em freightsIndex.set/delete/clear.
// ---------------------------------------------------------------------------
const customerKeyIndex = new Map<string, Set<string>>();
const driverKeyIndex = new Map<string, Set<string>>();
const indexedKeysByFreightId = new Map<string, { customer: string[]; driver: string[] }>();
// Perfil cadastral por cliente (dados mais recentes), calculado 1 vez por cliente e reaproveitado
const customerProfileCache = new Map<string, Partial<UnifiedFreightRecord>>();

function indexNormalizeName(value?: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}
function indexNormalizePlate(value?: string): string {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
}
function customerIndexKeys(f: Partial<UnifiedFreightRecord>): string[] {
  const keys: string[] = [];
  const doc = String(f.clienteCnpj || f.remetenteCnpjCpf || '').replace(/\D/g, '');
  if (doc.length >= 11) keys.push('doc:' + doc);
  const name = indexNormalizeName(f.cliente);
  if (name.length >= 2) keys.push('name:' + name);
  return keys;
}
function driverIndexKeys(f: { placaVeiculo?: string; placaCarreta?: string; motoristaCpf?: string; motoristaNome?: string }): string[] {
  const keys: string[] = [];
  const plate = indexNormalizePlate(f.placaVeiculo);
  if (plate) keys.push('plate:' + plate);
  const carreta = indexNormalizePlate(f.placaCarreta);
  if (carreta) keys.push('plate:' + carreta);
  const cpf = String(f.motoristaCpf || '').replace(/\D/g, '');
  if (cpf.length >= 11) keys.push('cpf:' + cpf);
  const name = String(f.motoristaNome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
  if (name.length >= 3) keys.push('name:' + name);
  return keys;
}
function addToKeyIndex(index: Map<string, Set<string>>, keys: string[], id: string) {
  for (const k of keys) {
    let set = index.get(k);
    if (!set) index.set(k, (set = new Set()));
    set.add(id);
  }
}
function removeFromKeyIndex(index: Map<string, Set<string>>, keys: string[], id: string) {
  for (const k of keys) {
    const set = index.get(k);
    if (!set) continue;
    set.delete(id);
    if (set.size === 0) index.delete(k);
  }
}
class IndexedFreightMap extends Map<string, UnifiedFreightRecord> {
  set(id: string, freight: UnifiedFreightRecord): this {
    super.set(id, freight);
    const prev = indexedKeysByFreightId.get(id);
    if (prev) {
      removeFromKeyIndex(customerKeyIndex, prev.customer, id);
      removeFromKeyIndex(driverKeyIndex, prev.driver, id);
      for (const k of prev.customer) customerProfileCache.delete(k);
    }
    const next = { customer: customerIndexKeys(freight), driver: driverIndexKeys(freight) };
    for (const k of next.customer) customerProfileCache.delete(k);
    addToKeyIndex(customerKeyIndex, next.customer, id);
    addToKeyIndex(driverKeyIndex, next.driver, id);
    indexedKeysByFreightId.set(id, next);
    return this;
  }
  delete(id: string): boolean {
    const prev = indexedKeysByFreightId.get(id);
    if (prev) {
      removeFromKeyIndex(customerKeyIndex, prev.customer, id);
      removeFromKeyIndex(driverKeyIndex, prev.driver, id);
      indexedKeysByFreightId.delete(id);
    }
    return super.delete(id);
  }
  clear(): void {
    customerProfileCache.clear();
    customerKeyIndex.clear();
    driverKeyIndex.clear();
    indexedKeysByFreightId.clear();
    super.clear();
  }
}
const freightsIndex = new IndexedFreightMap();

const CUSTOMER_PROFILE_FIELDS: Array<[keyof UnifiedFreightRecord, (d: UnifiedFreightRecord) => unknown]> = [
  ['clienteNomeFantasia', (d) => d.clienteNomeFantasia],
  ['clienteCnpj', (d) => d.clienteCnpj || d.remetenteCnpjCpf],
  ['clienteInscricaoEstadual', (d) => d.clienteInscricaoEstadual || d.remetenteIe],
  ['clienteResponsavel', (d) => d.clienteResponsavel || d.clienteContato],
  ['clienteContato', (d) => d.clienteContato || d.clienteResponsavel],
  ['clienteTelefone', (d) => d.clienteTelefone || d.remetenteTelefone],
  ['clienteEmail', (d) => d.clienteEmail],
  ['clienteEndereco', (d) => d.clienteEndereco || d.remetenteEndereco],
  ['clienteObservacoes', (d) => d.clienteObservacoes || d.condicoesComerciais],
];
/** Dados cadastrais mais recentes de um cliente (por CNPJ ou nome), do frete mais novo para o mais antigo. */
function customerProfileForKey(key: string): Partial<UnifiedFreightRecord> {
  const cached = customerProfileCache.get(key);
  if (cached) return cached;
  const donors: UnifiedFreightRecord[] = [];
  for (const id of customerKeyIndex.get(key) || []) {
    const f = freightsIndex.get(id);
    if (f) donors.push(f);
  }
  donors.sort((a, b) => String(b.updatedAtIso || '').localeCompare(String(a.updatedAtIso || '')));
  const profile: Partial<UnifiedFreightRecord> = {};
  let missing = CUSTOMER_PROFILE_FIELDS.length;
  for (const donor of donors) {
    for (const [field, pick] of CUSTOMER_PROFILE_FIELDS) {
      if ((profile as any)[field]) continue;
      const v = pick(donor);
      if (v) {
        (profile as any)[field] = v;
        missing--;
      }
    }
    if (missing <= 0) break;
  }
  customerProfileCache.set(key, profile);
  return profile;
}

/** Fretes que PODEM ser do mesmo cliente (confirmar com isSameCustomerRecord). */
function customerCandidates(freight: UnifiedFreightRecord): UnifiedFreightRecord[] {
  const ids = new Set<string>();
  for (const k of customerIndexKeys(freight)) for (const id of customerKeyIndex.get(k) || []) ids.add(id);
  ids.delete(freight.id);
  const out: UnifiedFreightRecord[] = [];
  for (const id of ids) {
    const f = freightsIndex.get(id);
    if (f) out.push(f);
  }
  return out;
}

// Resumo de viagens por motorista/placa: calculado uma vez por versão dos dados (muitos fretes da mesma
// tela costumam ter o mesmo motorista/placa; antes era recalculado para cada frete de cada lista).
const operationalSummaryCache = new Map<string, ReturnType<typeof computeOperationalDatesSummaryForEntity>>();
let operationalSummaryCacheVersion = -1;
function cachedOperationalDatesSummary(freight: UnifiedFreightRecord) {
  if (operationalSummaryCacheVersion !== freightsDataVersion) {
    operationalSummaryCache.clear();
    operationalSummaryCacheVersion = freightsDataVersion;
  }
  const filter = {
    placaVeiculo: freight.placaVeiculo,
    motoristaCpf: freight.motoristaCpf,
    motoristaNome: freight.motoristaNome,
  };
  const key = driverIndexKeys(filter).join('|') + '#' + indexNormalizePlate(freight.placaVeiculo);
  let summary = operationalSummaryCache.get(key);
  if (!summary) {
    summary = computeOperationalDatesSummaryForEntity(driverCandidates(filter), filter);
    operationalSummaryCache.set(key, summary);
    if (operationalSummaryCache.size > 20000) operationalSummaryCache.clear();
  }
  return summary;
}

/** Fretes do mesmo motorista/placa (o filtro fino continua em computeOperationalDatesSummaryForEntity). */
export function driverCandidates(filter: { placaVeiculo?: string; motoristaCpf?: string; motoristaNome?: string }): UnifiedFreightRecord[] {
  const keys = driverIndexKeys(filter);
  const ids = new Set<string>();
  for (const k of keys) for (const id of driverKeyIndex.get(k) || []) ids.add(id);
  const out: UnifiedFreightRecord[] = [];
  for (const id of ids) {
    const f = freightsIndex.get(id);
    if (f) out.push(f);
  }
  return out;
}
const protocolToFreightIdIndex = new Map<string, string>();
const freightStorageRepo = new JsonShardedFreightRepository(freightsIndex, protocolToFreightIdIndex);
// Histórico/anexos/comentários de cada frete: carregados sob demanda do disco (não ficam todos na memória).
// Cache LRU com os mais usados; toda alteração já é gravada no disco em persistFreightAndSubDoc.
const SUBDOC_CACHE_MAX = Math.max(200, Number(process.env.RODOVAR_SUBDOC_CACHE || 3000));
class SubDocLruCache extends Map<string, FreightSubDocument> {
  get(id: string): FreightSubDocument | undefined {
    const value = super.get(id);
    if (value !== undefined) {
      super.delete(id);
      super.set(id, value);
    }
    return value;
  }
  set(id: string, value: FreightSubDocument): this {
    if (super.has(id)) super.delete(id);
    super.set(id, value);
    while (this.size > SUBDOC_CACHE_MAX) {
      const oldest = this.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      super.delete(oldest);
    }
    return this;
  }
}
const freightSubDocs = new SubDocLruCache();

/** Devolve o histórico/anexos do frete (do cache ou do disco). undefined se ainda não existir. */
function loadSubDoc(freightId: string): FreightSubDocument | undefined {
  const cached = freightSubDocs.get(freightId);
  if (cached) return cached;
  try {
    const paths = resolveShardedDocPaths(FREIGHTS_STORE_DIR, freightId);
    const file = fs.existsSync(paths.subDocPath)
      ? paths.subDocPath
      : fs.existsSync(paths.legacyFlatSubDocPath)
      ? paths.legacyFlatSubDocPath
      : '';
    if (!file) return undefined;
    const sub = JSON.parse(fs.readFileSync(file, 'utf8')) as FreightSubDocument;
    if (!sub || typeof sub !== 'object') return undefined;
    sub.freightId = sub.freightId || freightId;
    sub.anexos = Array.isArray(sub.anexos) ? sub.anexos : [];
    sub.comentarios = Array.isArray(sub.comentarios) ? sub.comentarios : [];
    sub.ocorrencias = Array.isArray(sub.ocorrencias) ? sub.ocorrencias : [];
    sub.historico = Array.isArray(sub.historico) ? sub.historico : [];
    freightSubDocs.set(freightId, sub);
    return sub;
  } catch {
    return undefined;
  }
}
const idempotencyCache = new Map<string, { timestamp: number; status: number; body: unknown }>();
const activeFreightLocks = new Set<string>();
let serverNotifications: ServerNotificationRecord[] = [];
let nextProtocolNumber = 1;
let nextOrderSeqByBrand: Record<'RODOVAR' | 'VL TRANSPORTES' | 'RCK FLUX LOG LTDA', number> = {
  RODOVAR: 1,
  'VL TRANSPORTES': 1,
  'RCK FLUX LOG LTDA': 1,
};
let freightsDataVersion = 1;
let seededFromDefaultsOnly = false;

export function getFreightsDataVersion(): number {
  return freightsDataVersion;
}

function bumpFreightsDataVersion(): void {
  freightsDataVersion += 1;
}

function ensureDirectories() {
  if (!fs.existsSync(FREIGHTS_STORE_DIR)) {
    fs.mkdirSync(FREIGHTS_STORE_DIR, { recursive: true });
  }
  const shardsDir = path.join(FREIGHTS_STORE_DIR, 'shards');
  if (!fs.existsSync(shardsDir)) {
    fs.mkdirSync(shardsDir, { recursive: true });
  }
  if (!fs.existsSync(FREIGHT_ATTACHMENTS_DIR)) {
    fs.mkdirSync(FREIGHT_ATTACHMENTS_DIR, { recursive: true });
  }
}

function getFreightDocPath(freightId: string): string {
  return resolveShardedDocPaths(FREIGHTS_STORE_DIR, freightId).docPath;
}

function getFreightSubDocPath(freightId: string): string {
  return resolveShardedDocPaths(FREIGHTS_STORE_DIR, freightId).subDocPath;
}

function writeJsonAtomically(targetPath: string, data: unknown): void {
  ensureDirectories();
  const parentDir = path.dirname(targetPath);
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
  }
  const tmp = `${targetPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
  fs.renameSync(tmp, targetPath);
}

// 5 functional verifications in Expedição:
// 1. Dados do motorista conferidos (motoristaConfirmado)
// 2. Veículo conferido (veiculoConfirmado)
// 3. Condições e documentos conferidos (condicoesConferidas && documentosConferidos)
// 4. Videochamada realizada com o motorista (videochamadaRealizada)
// 5. Ordem de coleta enviada ao motorista (ordemColetaEnviadaMotorista)
export function computeChecklistCount(c?: UnifiedFreightChecklist): number {
  if (!c) return 0;
  let count = 0;
  if (c.motoristaConfirmado) count++;
  if (c.veiculoConfirmado) count++;
  if (c.condicoesConferidas && c.documentosConferidos) count++;
  if (c.videochamadaRealizada) count++;
  if (c.ordemColetaEnviadaMotorista) count++;
  return count;
}

export function computePendingForExpedicao(freight: UnifiedFreightRecord): string[] {
  const pending: string[] = [];
  // Retirado 'Endereço detalhado de entrega' da Expedição (a confirmar pelo Monitoramento)
  if (!freight.pesoKg || freight.pesoKg <= 0 || !freight.volumes || freight.volumes <= 0) {
    pending.push('Peso (kg) e volumes da carga');
  }
  if (!freight.veiculoNecessario || freight.veiculoNecessario.trim().length < 2) {
    pending.push('Tipo de veículo necessário');
  }
  if (
    !freight.motoristaNome ||
    freight.motoristaNome.trim().length < 3 ||
    !freight.motoristaCpf ||
    !freight.motoristaTelefone
  ) {
    pending.push('Dados do motorista (nome, CPF e telefone)');
  }
  if (!freight.transportadorNome || freight.transportadorNome.trim().length < 2) {
    pending.push('Transportador / proprietário');
  }
  if (!freight.placaVeiculo || freight.placaVeiculo.trim().length < 6) {
    pending.push('Placas do veículo / carreta');
  }
  if (!freight.valorContratadoCentavos || freight.valorContratadoCentavos <= 0) {
    pending.push('Valor contratado com o motorista');
  }
  return pending;
}

function getOrCreateSubDoc(freightId: string): FreightSubDocument {
  let sub = loadSubDoc(freightId);
  if (!sub) {
    sub = {
      freightId,
      anexos: [],
      comentarios: [],
      ocorrencias: [],
      historico: [],
    };
    freightSubDocs.set(freightId, sub);
  }
  return sub;
}

function isDeliveryProofAttachment(att: UnifiedFreightAttachment): boolean {
  if (att.category === 'COMPROVANTE_ENTREGA') return true;
  if (att.category === 'COMPROVANTE_PAGAMENTO' || att.category === 'COMERCIAL') {
    return false;
  }
  const text = `${att.label || ''} ${att.fileName || ''}`;
  return /canhoto/i.test(text) || /comprovante.*entrega|entrega.*comprovante/i.test(text);
}

/**
 * Situação do canhoto (comprovante de entrega) de um frete, usada para travar o pagamento do saldo.
 * known=false quando o frete não existe no módulo de Fretes (registro só do Financeiro).
 */
export function getDeliveryProofGate(freightId: string): {
  known: boolean;
  verified: boolean;
  hasUnverified: boolean;
} {
  const freight = freightsIndex.get(freightId);
  if (!freight) return { known: false, verified: false, hasUnverified: false };
  const sub = loadSubDoc(freight.id);
  const proofs = (sub?.anexos || []).filter((a) => isDeliveryProofAttachment(a));
  const verified = proofs.some((a) => a.conferido);
  return { known: true, verified, hasUnverified: !verified && proofs.length > 0 };
}

function normalizeCustomerLookupKey(value?: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function normalizeCustomerDocDigits(value?: string): string {
  return String(value || '').replace(/\D/g, '');
}

function isSameCustomerRecord(a: UnifiedFreightRecord, b: UnifiedFreightRecord): boolean {
  const docA = normalizeCustomerDocDigits(a.clienteCnpj || a.remetenteCnpjCpf);
  const docB = normalizeCustomerDocDigits(b.clienteCnpj || b.remetenteCnpjCpf);
  if (docA.length >= 11 && docB.length >= 11 && docA === docB) {
    return true;
  }
  const nameA = normalizeCustomerLookupKey(a.cliente);
  const nameB = normalizeCustomerLookupKey(b.cliente);
  return Boolean(nameA.length >= 2 && nameA === nameB);
}

const KNOWN_CUSTOMER_PROFILES: Array<{
  keys: string[];
  cnpj: string;
  nomeFantasia: string;
  inscricaoEstadual: string;
  responsavel: string;
  telefone: string;
  email: string;
  endereco: string;
  observacoes: string;
}> = [
  {
    keys: ['INDUSTRIA METALURGICA BAHIA LTDA', 'METALBAHIA'],
    cnpj: '12.345.678/0001-90',
    nomeFantasia: 'METALBAHIA',
    inscricaoEstadual: '104.559.221',
    responsavel: 'Roberto Silva (Gerente Logístico)',
    telefone: '(71) 99888-7766',
    email: 'logistica@metalbahia.com.br',
    endereco: 'Av. Industrial, 1500 - CIA Sul, Simões Filho/BA - CEP 43700-000',
    observacoes: 'Cliente exige CT-e e MDF-e antes da saída do pátio.',
  },
  {
    keys: ['AMBEV S A', 'AMBEV'],
    cnpj: '56.222.126/0001-92',
    nomeFantasia: 'AMBEV',
    inscricaoEstadual: '110.042.490.114',
    responsavel: 'Central de Cargas AMBEV',
    telefone: '(11) 98765-4321',
    email: 'logistica.cargas@ambev.com.br',
    endereco: 'Polo Industrial - Feira de Santana/BA',
    observacoes: 'Frete dedicado CIF. Seguro averbado.',
  },
  {
    keys: ['NESTLE BRASIL LTDA', 'NESTLE'],
    cnpj: '60.409.075/0001-52',
    nomeFantasia: 'NESTLÉ BRASIL',
    inscricaoEstadual: '104.221.890',
    responsavel: 'Coord. Logística SP',
    telefone: '(11) 99120-4450',
    email: 'expedicao.cd@br.nestle.com',
    endereco: 'Av. das Nações Unidas, 17007 - São Paulo/SP',
    observacoes: 'Agendamento prévio de doca obrigatório.',
  },
  {
    keys: ['BRF S A', 'BRF'],
    cnpj: '01.838.723/0001-27',
    nomeFantasia: 'BRF',
    inscricaoEstadual: '254.119.302',
    responsavel: 'Despacho e Frota BRF',
    telefone: '(71) 99234-5566',
    email: 'transporte.ba@brf.com',
    endereco: 'Rod. BA-526, Km 12 - Simões Filho/BA',
    observacoes: 'Controle de lacre e checklist sanitário na portaria.',
  },
  {
    keys: ['SUZANO S A', 'SUZANO'],
    cnpj: '16.404.287/0001-55',
    nomeFantasia: 'SUZANO PAPEL E CELULOSE',
    inscricaoEstadual: '081.445.901',
    responsavel: 'Recepção Florestal / Logística',
    telefone: '(71) 99411-2233',
    email: 'logistica.ba@suzano.com.br',
    endereco: 'Via Matoim, s/n - Distrito Industrial, Candeias/BA',
    observacoes: 'Uso obrigatório de EPI completo e lona impermeável.',
  },
];

/**
 * Recupera automaticamente os dados do cliente vinculado ao frete a partir do próprio frete
 * (remetente / endereço de coleta / condições comerciais), de outros fretes do mesmo cliente
 * já existentes no banco atual ou da base cadastral corporativa, sem duplicar cadastros.
 */
function enrichFreightCustomerDataFromExisting(freight: UnifiedFreightRecord): void {
  // 1. Preenchimento a partir de campos correlatos do próprio frete quando ausentes
  if (!freight.clienteCnpj && freight.remetenteCnpjCpf) {
    const remName = normalizeCustomerLookupKey(freight.remetenteNome);
    const cliName = normalizeCustomerLookupKey(freight.cliente);
    if (!remName || remName === cliName || cliName.includes(remName) || remName.includes(cliName)) {
      freight.clienteCnpj = freight.remetenteCnpjCpf;
    }
  }
  if (!freight.clienteInscricaoEstadual && freight.remetenteIe) {
    freight.clienteInscricaoEstadual = freight.remetenteIe;
  }
  if (!freight.clienteResponsavel && freight.clienteContato) {
    freight.clienteResponsavel = freight.clienteContato;
  }
  if (!freight.clienteContato && freight.clienteResponsavel) {
    freight.clienteContato = freight.clienteResponsavel;
  }
  if (!freight.clienteTelefone) {
    if (freight.remetenteTelefone) {
      freight.clienteTelefone = freight.remetenteTelefone;
    } else if (freight.clienteContato) {
      const phoneMatch = freight.clienteContato.match(/(\(?\d{2}\)?\s*9?\d{4}[-\s]?\d{4})/);
      if (phoneMatch) {
        freight.clienteTelefone = phoneMatch[1].trim();
      }
    }
  }
  if (!freight.clienteEndereco) {
    if (freight.remetenteEndereco) {
      const parts = [
        freight.remetenteEndereco,
        freight.remetenteBairro,
        freight.remetenteMunicipio || freight.origemCidadeUf,
        freight.remetenteCep ? `CEP ${freight.remetenteCep}` : '',
      ].filter(Boolean);
      freight.clienteEndereco = parts.join(' - ');
    } else if (freight.enderecoColeta) {
      freight.clienteEndereco = `${freight.enderecoColeta}${freight.origemCidadeUf ? ` — ${freight.origemCidadeUf}` : ''}`;
    }
  }
  if (!freight.clienteObservacoes && freight.condicoesComerciais) {
    freight.clienteObservacoes = freight.condicoesComerciais;
  }

  // 2. Recupera de outros fretes do mesmo cliente no banco atual (ordenados do mais recente ao mais antigo)
  // Usa o perfil cadastral do cliente (calculado 1 vez por cliente) em vez de percorrer seus fretes.
  for (const key of customerIndexKeys(freight)) {
    const profile = customerProfileForKey(key);
    for (const [field] of CUSTOMER_PROFILE_FIELDS) {
      if (!(freight as any)[field] && (profile as any)[field]) (freight as any)[field] = (profile as any)[field];
    }
  }
  const matchingFreights: UnifiedFreightRecord[] = [];

  for (const donor of matchingFreights) {
    if (!freight.clienteNomeFantasia && donor.clienteNomeFantasia) {
      freight.clienteNomeFantasia = donor.clienteNomeFantasia;
    }
    if (!freight.clienteCnpj && (donor.clienteCnpj || donor.remetenteCnpjCpf)) {
      freight.clienteCnpj = donor.clienteCnpj || donor.remetenteCnpjCpf;
    }
    if (!freight.clienteInscricaoEstadual && (donor.clienteInscricaoEstadual || donor.remetenteIe)) {
      freight.clienteInscricaoEstadual = donor.clienteInscricaoEstadual || donor.remetenteIe;
    }
    if (!freight.clienteResponsavel && (donor.clienteResponsavel || donor.clienteContato)) {
      freight.clienteResponsavel = donor.clienteResponsavel || donor.clienteContato;
    }
    if (!freight.clienteContato && (donor.clienteContato || donor.clienteResponsavel)) {
      freight.clienteContato = donor.clienteContato || donor.clienteResponsavel;
    }
    if (!freight.clienteTelefone && (donor.clienteTelefone || donor.remetenteTelefone)) {
      freight.clienteTelefone = donor.clienteTelefone || donor.remetenteTelefone;
    }
    if (!freight.clienteEmail && donor.clienteEmail) {
      freight.clienteEmail = donor.clienteEmail;
    }
    if (!freight.clienteEndereco && (donor.clienteEndereco || donor.remetenteEndereco)) {
      freight.clienteEndereco = donor.clienteEndereco || donor.remetenteEndereco;
    }
    if (!freight.clienteObservacoes && (donor.clienteObservacoes || donor.condicoesComerciais)) {
      freight.clienteObservacoes = donor.clienteObservacoes || donor.condicoesComerciais;
    }
  }

  // 3. Fallback da base cadastral corporativa para clientes conhecidos quando algum campo ainda estiver em branco
  const normName = normalizeCustomerLookupKey(freight.cliente);
  const normDoc = normalizeCustomerDocDigits(freight.clienteCnpj || freight.remetenteCnpjCpf);
  const knownProfile = KNOWN_CUSTOMER_PROFILES.find(
    (p) =>
      p.keys.includes(normName) ||
      (normDoc.length >= 11 && normalizeCustomerDocDigits(p.cnpj) === normDoc)
  );
  if (knownProfile) {
    if (!freight.clienteNomeFantasia) freight.clienteNomeFantasia = knownProfile.nomeFantasia;
    if (!freight.clienteCnpj) freight.clienteCnpj = knownProfile.cnpj;
    if (!freight.clienteInscricaoEstadual)
      freight.clienteInscricaoEstadual = knownProfile.inscricaoEstadual;
    if (!freight.clienteResponsavel) freight.clienteResponsavel = knownProfile.responsavel;
    if (!freight.clienteContato) freight.clienteContato = knownProfile.responsavel;
    if (!freight.clienteTelefone) freight.clienteTelefone = knownProfile.telefone;
    if (!freight.clienteEmail) freight.clienteEmail = knownProfile.email;
    if (!freight.clienteEndereco) freight.clienteEndereco = knownProfile.endereco;
    if (!freight.clienteObservacoes) freight.clienteObservacoes = knownProfile.observacoes;
  }
}

/**
 * Propaga atualizações cadastrais do cliente para os demais fretes do mesmo cliente no banco,
 * mantendo cadastro único sem duplicar registros.
 */
function propagateCustomerDataAcrossMatchingFreights(source: UnifiedFreightRecord): void {
  for (const other of customerCandidates(source)) {
    if (other.id === source.id || !isSameCustomerRecord(source, other)) continue;
    let changed = false;
    const fieldsToSync = [
      'clienteNomeFantasia',
      'clienteCnpj',
      'clienteInscricaoEstadual',
      'clienteResponsavel',
      'clienteContato',
      'clienteTelefone',
      'clienteEmail',
      'clienteEndereco',
      'clienteObservacoes',
    ] as const;
    for (const f of fieldsToSync) {
      if (source[f] && other[f] !== source[f]) {
        other[f] = source[f];
        changed = true;
      }
    }
    if (changed) {
      writeJsonAtomically(getFreightDocPath(other.id), other);
      void persistFreightToNeon(other);
    }
  }
}

function syncSubDocCounters(freight: UnifiedFreightRecord, sub: FreightSubDocument): void {
  enrichFreightCustomerDataFromExisting(freight);
  freight.anexosCount = sub.anexos.length;
  freight.comentariosCount = sub.comentarios.length;
  const openOccs = sub.ocorrencias.filter((o) => !o.resolved);
  freight.ocorrenciasAbertasCount = openOccs.length;
  freight.ocorrenciasImpeditivasCount = openOccs.filter((o) => o.severity === 'IMPEDITIVA').length;

  // Sincronizar comprovante da videochamada anexado ao protocolo do frete
  const videocallProofAtt =
    sub.anexos.find((a) => a.category === 'COMPROVANTE_VIDEOCHAMADA') ||
    (freight.checklistFechamento?.videochamadaComprovanteAnexoId
      ? sub.anexos.find((a) => a.id === freight.checklistFechamento.videochamadaComprovanteAnexoId)
      : undefined);

  if (videocallProofAtt) {
    freight.checklistFechamento.videochamadaComprovanteAnexoId = videocallProofAtt.id;
    freight.checklistFechamento.videochamadaComprovanteNome = videocallProofAtt.fileName;
    freight.checklistFechamento.videochamadaComprovanteEnviadoEm =
      videocallProofAtt.uploadedAtFormatted;
    freight.checklistFechamento.videochamadaComprovanteEnviadoPorNome =
      videocallProofAtt.uploadedByName;
    freight.checklistFechamento.videochamadaRealizada = true;
  } else {
    freight.checklistFechamento.videochamadaComprovanteAnexoId = undefined;
    freight.checklistFechamento.videochamadaComprovanteNome = undefined;
    freight.checklistFechamento.videochamadaComprovanteEnviadoEm = undefined;
    freight.checklistFechamento.videochamadaComprovanteEnviadoPorNome = undefined;
    if (freight.videochamadaDispensa?.ignored) {
      freight.checklistFechamento.videochamadaRealizada = true;
    } else if (
      !['FECHADO', 'LIBERADO_MONITORAMENTO', 'AGUARDANDO_COLETA', 'EM_TRANSPORTE', 'CONCLUIDO'].includes(
        freight.situacaoOperacional
      )
    ) {
      freight.checklistFechamento.videochamadaRealizada = false;
    }
  }

  // Normalizar configuracaoPagamento se ausente mas valorContratadoCentavos e condicoesPagamento existirem
  if (
    !freight.configuracaoPagamento &&
    freight.valorContratadoCentavos > 0 &&
    freight.condicoesPagamento
  ) {
    const evaluated = buildAndValidatePaymentConfig({
      valorTotalCentavos: freight.valorContratadoCentavos,
      condicoesPagamentoTexto: freight.condicoesPagamento,
      defaultVencimentoAdiantamentoIso:
        freight.dataColetaIso || freight.liberadoMonitoramentoEm || freight.createdAtIso,
      defaultVencimentoSaldoIso:
        freight.dataEntregaPrevistaIso || freight.dataColetaIso || freight.createdAtIso,
    });
    if (evaluated.valid) {
      freight.configuracaoPagamento = evaluated.config;
    }
  }

  freight.checklistConcluidosCount = expeditionChecklistCount(freight, sub.anexos);
  freight.camposPendentesExpedicao = computePendingForExpedicao(freight);
  freight.documentosObrigatoriosStatus = computeMandatoryDocumentsStatus(freight, sub.anexos);
  freight.pendenciaDocumentalIgnorada = Object.values(freight.documentosObrigatoriosStatus).some(
    (s) => s === 'IGNORADO'
  );

  const deliveryProofs = sub.anexos.filter((a) => isDeliveryProofAttachment(a));
  const verifiedProof =
    deliveryProofs.find((a) => a.conferido) ||
    (freight.comprovanteEntregaAnexoId
      ? sub.anexos.find(
          (a) =>
            a.id === freight.comprovanteEntregaAnexoId &&
            a.conferido &&
            a.category !== 'COMPROVANTE_PAGAMENTO' &&
            a.category !== 'COMERCIAL' &&
            a.category !== 'COMPROVANTE_VIDEOCHAMADA'
        )
      : undefined);
  if (verifiedProof) {
    freight.comprovanteEntregaAnexoId = verifiedProof.id;
    freight.comprovanteEntregaConferido = true;
  } else if (deliveryProofs.length > 0) {
    freight.comprovanteEntregaAnexoId = deliveryProofs[0].id;
    freight.comprovanteEntregaConferido = false;
  } else {
    freight.comprovanteEntregaAnexoId = undefined;
    freight.comprovanteEntregaConferido = false;
  }

  // Derive main pendency message for card display
  if (freight.devolvidoParaCorrecao && freight.motivoDevolucao) {
    freight.pendenciaPrincipal = `Devolvido p/ correção: ${freight.motivoDevolucao}`;
  } else if (freight.requerReconfirmacaoOperacional) {
    freight.pendenciaPrincipal =
      freight.motivoReconfirmacao || 'Alteração comercial aguarda reconfirmação';
  } else if (freight.ocorrenciasImpeditivasCount > 0) {
    const imp = openOccs.find((o) => o.severity === 'IMPEDITIVA');
    freight.pendenciaPrincipal = `Ocorrência impeditiva: ${imp?.title || 'Verificar'}`;
  } else if (freight.ocorrenciasAbertasCount > 0) {
    const anyOcc = openOccs[0];
    freight.pendenciaPrincipal = `Ocorrência: ${anyOcc.title}`;
  } else if (
    ['RECEBIDO', 'EM_PREPARACAO', 'AGUARDANDO_FECHAMENTO'].includes(freight.situacaoOperacional) &&
    freight.checklistConcluidosCount < 5
  ) {
    freight.pendenciaPrincipal = `Conferências da Expedição (${freight.checklistConcluidosCount}/5)`;
  } else if (freight.pendenciaDocumentalIgnorada) {
    const ignoredLabels = MANDATORY_FREIGHT_DOC_TYPES.filter(
      (dt) => freight.documentosObrigatoriosStatus?.[dt] === 'IGNORADO'
    ).map((dt) => MANDATORY_FREIGHT_DOC_LABELS[dt].short);
    freight.pendenciaPrincipal = `Pendência documental dispensada (${ignoredLabels.join(', ')})`;
  } else {
    freight.pendenciaPrincipal = undefined;
  }
}

let activeGetAllServerUsers: () => Employee[] = () => [];
const financeListeners = new Set<(freight:UnifiedFreightRecord)=>void>();
export const subscribeUnifiedFinance=(listener:(freight:UnifiedFreightRecord)=>void)=>{financeListeners.add(listener);return ()=>financeListeners.delete(listener);};
const freightDeleteListeners = new Set<(freightId: string) => void>();
// Frete excluído: muda a versão dos dados e avisa as telas na hora (some dos quadros, números e Painel TV)
freightDeleteListeners.add(() => {
  bumpFreightsDataVersion();
  publishFlowChange();
});
export const subscribeUnifiedFinanceDelete = (listener: (freightId: string) => void) => {
  freightDeleteListeners.add(listener);
  return () => freightDeleteListeners.delete(listener);
};
// Notificações: limite POR PESSOA (e um teto geral), em vez de 500 para a empresa toda.
const NOTIFICATIONS_PER_RECIPIENT_MAX = 150;
const NOTIFICATIONS_GLOBAL_MAX = 20000;
function pruneServerNotifications(): void {
  if (serverNotifications.length <= NOTIFICATIONS_PER_RECIPIENT_MAX) return;
  const perRecipient = new Map<string, number>();
  const kept: ServerNotificationRecord[] = [];
  // serverNotifications está em ordem do mais novo para o mais antigo (unshift)
  for (const n of serverNotifications) {
    const count = perRecipient.get(n.recipientId) || 0;
    if (count >= NOTIFICATIONS_PER_RECIPIENT_MAX) continue;
    perRecipient.set(n.recipientId, count + 1);
    kept.push(n);
    if (kept.length >= NOTIFICATIONS_GLOBAL_MAX) break;
  }
  serverNotifications = kept;
}

// Recálculo geral dos prazos financeiros: em SEGUNDO PLANO, em lotes, no máximo a cada 2 minutos.
// Antes rodava dentro de cada consulta de notificações (com 100 mil fretes levava mais de 1 minuto).
let lastFullFinancialSyncMs = 0;
let fullFinancialSyncRunning = false;
const FINANCIAL_SYNC_BATCH = 500;
export function syncFinancialDeadlineNotificationsThrottled(): void {
  const now = Date.now();
  if (fullFinancialSyncRunning || now - lastFullFinancialSyncMs < 120_000) return;
  lastFullFinancialSyncMs = now;
  fullFinancialSyncRunning = true;
  const ids = unifiedFinanceFreights()
    .filter((f) => f.situacaoFinanceira !== 'PAGO')
    .map((f) => f.id);
  let offset = 0;
  const step = () => {
    try {
      const slice = ids.slice(offset, offset + FINANCIAL_SYNC_BATCH);
      offset += FINANCIAL_SYNC_BATCH;
      if (slice.length > 0) syncFinancialDeadlineNotifications(undefined, slice);
    } catch (err) {
      console.warn('Prazos financeiros: falha no lote', (err as Error).message);
    }
    if (offset < ids.length) setTimeout(step, 60);
    else fullFinancialSyncRunning = false;
  };
  setTimeout(step, 0);
}

export const unifiedFinanceFreights=()=>[...freightsIndex.values()].filter(f=>f.situacaoMonitoramento!=='NAO_LIBERADO'&&f.situacaoMonitoramento!=='DEVOLVIDO_EXPEDICAO'&&f.situacaoOperacional!=='CANCELADO');


// ---------------------------------------------------------------------------
// Avisos financeiros para públicos grandes
// ---------------------------------------------------------------------------
interface FinancialAlertTemplate {
  key: string;
  freightId: string;
  instId: string;
  protocol: string;
  cliente: string;
  motoristaNome?: string;
  isSaldoInstallment: boolean;
  isPaid: boolean;
  needsAttention: boolean;
  escalate: boolean;
  monitoramentoResponsavelId: string | null;
  title: string;
  statusText: string;
  valorFormatted: string;
  responsavelNome: string;
  meta: FinancialDeadlineNotificationMeta;
  deadline: { paymentStatus: any; dotColor: any; vencimentoFormatted: string };
}
const LAZY_FINANCIAL_AUDIENCE_THRESHOLD = Math.max(50, Number(process.env.RODOVAR_LAZY_AUDIENCE) || 300);
const financialAlertTemplates = new Map<string, FinancialAlertTemplate>();
let financialAudienceCache: { at: number; size: number; value: any } | null = null;

function getFinancialAudience(allUsers: Employee[]) {
  const now = Date.now();
  if (financialAudienceCache && financialAudienceCache.size === allUsers.length && now - financialAudienceCache.at < 60_000) {
    return financialAudienceCache.value as {
      userById: Map<string, Employee>; financeAndDirectorUsers: Employee[]; managerUsers: Employee[]; monitoringUsers: Employee[];
    };
  }
  const activeApprovedUsers = allUsers.filter((u) => u.active && u.approvalStatus === 'APROVADO');
  const userById = new Map<string, Employee>(activeApprovedUsers.map((u) => [u.id, u]));
  const alertEligibleUsers = activeApprovedUsers.filter((u) => hasFreightAlertAudience(u));
  const value = {
    userById,
    financeAndDirectorUsers: alertEligibleUsers.filter((u) => isFinanceAudience(u)),
    managerUsers: alertEligibleUsers.filter((u) => isLogisticsManager(u)),
    monitoringUsers: alertEligibleUsers.filter((u) => u.accessProfile === 'MONITORAMENTO' || canOperateMonitoring(u)),
  };
  financialAudienceCache = { at: now, size: allUsers.length, value };
  return value;
}

function isFinanceAudience(u: Employee): boolean {
  return canAccessFinanceiroFreights(u) || u.accessProfile === 'FINANCEIRO' || u.accessLevel === 'DIRETORIA' || u.accessProfile === 'DIRETORIA';
}

function applyFinancialAlertToRecipient(
  tpl: FinancialAlertTemplate,
  recipientUser: Employee,
  notifByDedupe: Map<string, ServerNotificationRecord>,
  sp: { formatted: string; iso: string }
): boolean {
  let changed = false;
    const canSeeValue = canViewFinancialValuesAndStats(recipientUser);
    const recipientTargetSection: CorporateNotification['targetSection'] =
      canAccessFinanceiroFreights(recipientUser)
        ? 'financeiro'
        : 'fretes_ativos';
    if (!hasPagePermission(recipientUser, recipientTargetSection)) return false;

    const dueTypeLabel = tpl.isSaldoInstallment ? 'Vencimento Saldo' : 'Vencimento Adiantamento';
    const formattedVenc = formatTextEmbeddedIsoDatesBr(tpl.deadline.vencimentoFormatted);
    const subtitle = canSeeValue
      ? `Valor: ${tpl.valorFormatted} • Responsável: ${tpl.responsavelNome} • Frete: ${tpl.protocol} (${tpl.cliente}) • Vencimento: ${formattedVenc} • Status: ${tpl.statusText}`
      : `Frete: ${tpl.protocol} (${tpl.cliente}) • Motorista: ${tpl.motoristaNome || 'Não informado'} • ${dueTypeLabel}: ${formattedVenc} • Status: ${tpl.statusText}`;

    const recipientMeta: FinancialDeadlineNotificationMeta = canSeeValue
      ? tpl.meta
      : { ...tpl.meta, valorCentavos: 0, valorFormatted: 'Sigiloso' };

    const dedupeKey = `findeadline:${tpl.freightId}:${tpl.instId}:${recipientUser.id}`;
    const existingNotif = notifByDedupe.get(recipientUser.id + '|' + dedupeKey);

    const notifType: CorporateNotification['type'] =
      tpl.deadline.paymentStatus === 'ATRASADO_CRITICO' ? 'alerta_sla' : 'prazo';

    if (existingNotif) {
      const prevStatus = existingNotif.financialDeadlineMeta?.paymentStatus;
      const prevColor = existingNotif.dotColor;
      const prevSubtitle = existingNotif.subtitle;
      const prevTitle = existingNotif.title;

      existingNotif.type = notifType;
      existingNotif.dotColor = tpl.deadline.dotColor;
      existingNotif.title = tpl.title;
      existingNotif.subtitle = subtitle;
      existingNotif.targetSection = recipientTargetSection;
      existingNotif.financialDeadlineMeta = recipientMeta;

      // Se mudou para atraso crítico (> 24h) ou entrou em pendência de saldo (amarelo), reativa destaque de não lida apenas na transição
      if (
        prevStatus !== 'ATRASADO_CRITICO' &&
        tpl.deadline.paymentStatus === 'ATRASADO_CRITICO'
      ) {
        existingNotif.read = false;
        existingNotif.dismissed = false;
        existingNotif.timeLabel = sp.formatted;
        existingNotif.createdAtIso = sp.iso;
      } else if (
        prevColor !== 'yellow' &&
        tpl.deadline.dotColor === 'yellow' &&
        !tpl.isPaid
      ) {
        existingNotif.read = false;
        existingNotif.dismissed = false;
        existingNotif.timeLabel = sp.formatted;
      } else if (tpl.deadline.paymentStatus === 'PAGO') {
        existingNotif.dotColor = 'blue';
      }

      if (
        prevStatus !== tpl.deadline.paymentStatus ||
        prevColor !== tpl.deadline.dotColor ||
        prevSubtitle !== subtitle ||
        prevTitle !== tpl.title
      ) {
        void persistNotificationToNeon(existingNotif).catch(() => {});
        changed = true;
      }
    } else if (tpl.needsAttention) {
      const newNotif: ServerNotificationRecord = {
        id: `fnotif-fin-${tpl.freightId}-${tpl.instId}-${crypto.randomBytes(2).toString('hex')}`,
        recipientId: recipientUser.id,
        type: notifType,
        dotColor: tpl.deadline.dotColor,
        title: tpl.title,
        subtitle,
        timeLabel: sp.formatted,
        createdAtIso: sp.iso,
        read: tpl.isPaid,
        dismissed: false,
        targetSection: recipientTargetSection,
        targetId: tpl.freightId,
        dedupeKey,
        financialDeadlineMeta: recipientMeta,
      };
      serverNotifications.unshift(newNotif);
      publishNotification(recipientUser.id);
      notifByDedupe.set(recipientUser.id + '|' + dedupeKey, newNotif);
      void persistNotificationToNeon(newNotif).catch(() => {});
      changed = true;
    }
  return changed;
}

/** Cria/atualiza, só para esta pessoa, os avisos financeiros dos públicos grandes (chamado ao abrir o sino). */
export function materializeFinancialAlertsForUser(user: Employee): void {
  if (!financialAlertTemplates.size || !user || !user.active || user.approvalStatus !== 'APROVADO' || !hasFreightAlertAudience(user)) return;
  const finance = isFinanceAudience(user);
  const ops = isLogisticsManager(user) || user.accessProfile === 'MONITORAMENTO' || canOperateMonitoring(user);
  const notifByDedupe = new Map<string, ServerNotificationRecord>();
  for (const n of serverNotifications) {
    if (n.recipientId === user.id && n.dedupeKey) notifByDedupe.set(n.recipientId + '|' + n.dedupeKey, n);
  }
  const sp = formatSaoPauloDateTime();
  let changed = false;
  for (const tpl of financialAlertTemplates.values()) {
    const member = finance || (tpl.escalate && (ops || tpl.monitoramentoResponsavelId === user.id));
    if (!member) continue;
    if (applyFinancialAlertToRecipient(tpl, user, notifByDedupe, sp)) changed = true;
  }
  if (changed) {
    pruneServerNotifications();
    saveNotifications();
  }
}

/**
 * Sincroniza as notificações de controle de prazo para obrigações financeiras e SALDO:
 * - Saldo com atraso superior a 24 horas: MENSAGEM VERMELHA (dotColor: 'red', type: 'alerta_sla')
 *   enviada para Financeiro, Diretoria, Gerente e Monitoramento.
 * - Frete com pendência de saldo (no prazo ou vencido há até 24h): ALERTA AMARELO (dotColor: 'yellow')
 *   enviado para Financeiro, Diretoria, Gerente e Monitoramento.
 * - Adiantamento dentro do prazo ou vencido <= 24h: AZUL (dotColor: 'blue'); > 24h: VERMELHO (dotColor: 'red').
 * - Quando o pagamento é confirmado (pago: true), encerra alertas de atraso preservando o histórico, sem enviar notificações repetidas.
 */
export function syncFinancialDeadlineNotifications(targetFreightId?: string, freightIdsBatch?: string[]): void {
  const allUsers = activeGetAllServerUsers();
  if (!allUsers || allUsers.length === 0) return;

  const { userById, financeAndDirectorUsers, managerUsers, monitoringUsers } = getFinancialAudience(allUsers);

  // Recálculo geral ignora fretes já quitados: a confirmação do pagamento já atualiza o aviso daquele frete.
  const freightsToEvaluate = targetFreightId
    ? ([freightsIndex.get(targetFreightId)].filter(Boolean) as UnifiedFreightRecord[])
    : freightIdsBatch
    ? (freightIdsBatch.map((id) => freightsIndex.get(id)).filter(Boolean) as UnifiedFreightRecord[])
    : unifiedFinanceFreights().filter((f) => f.situacaoFinanceira !== 'PAGO');

  // Índice dos avisos existentes (evita percorrer a lista inteira para cada destinatário)
  const notifByDedupe = new Map<string, ServerNotificationRecord>();
  for (const n of serverNotifications) {
    if (n.dedupeKey) notifByDedupe.set(n.recipientId + '|' + n.dedupeKey, n);
  }

  let notificationsChanged = false;
  const sp = formatSaoPauloDateTime();
  const nowMs = Date.now();

  for (const freight of freightsToEvaluate) {
    if (
      !freight ||
      freight.situacaoOperacional === 'CANCELADO' ||
      ['NAO_LIBERADO', 'DEVOLVIDO_EXPEDICAO'].includes(freight.situacaoMonitoramento || 'NAO_LIBERADO') ||
      !(freight.valorContratadoCentavos > 0)
    ) {
      continue;
    }

    const evaluated = buildAndValidatePaymentConfig({
      valorTotalCentavos: freight.valorContratadoCentavos,
      modoCalculo: freight.configuracaoPagamento?.modoCalculo,
      condicoesPagamentoTexto: freight.condicoesPagamento,
      configInput: freight.configuracaoPagamento,
      defaultVencimentoAdiantamentoIso:
        freight.configuracaoPagamento?.vencimentoAdiantamentoIso ||
        freight.dataColetaIso ||
        freight.liberadoMonitoramentoEm ||
        freight.createdAtIso,
      defaultVencimentoSaldoIso:
        freight.configuracaoPagamento?.vencimentoSaldoIso ||
        freight.entregaComprovadaEm ||
        freight.dataEntregaPrevistaIso ||
        freight.dataColetaIso ||
        freight.createdAtIso,
    });

    const cfg = evaluated.config;
    const isAllPaid = freight.situacaoFinanceira === 'PAGO';
    const isAdvPaid =
      isAllPaid ||
      freight.situacaoFinanceira === 'ADIANTAMENTO_PAGO' ||
      freight.situacaoFinanceira === 'PENDENTE_SALDO';

    const responsavelNome =
      freight.expedicaoResponsavelNome ||
      freight.comercialResponsavelNome ||
      freight.autorNome ||
      'Expedição RODOVAR';

    const baseFinanceRecipients = new Set<string>(financeAndDirectorUsers.map((u) => u.id));

    const saldoAlertRecipients = new Set<string>([
      ...financeAndDirectorUsers.map((u) => u.id),
      ...managerUsers.map((u) => u.id),
      ...monitoringUsers.map((u) => u.id),
    ]);
    if (
      freight.monitoramentoResponsavelId &&
      hasFreightAlertAudience(userById.get(freight.monitoramentoResponsavelId))
    ) {
      saldoAlertRecipients.add(freight.monitoramentoResponsavelId);
    }

    const isDeliveredOrFinalized = Boolean(
      freight.situacaoMonitoramento === 'ENTREGUE' ||
        freight.situacaoMonitoramento === 'FINALIZADO' ||
        freight.entregaComprovadaEm
    );

    // Saldo só fica "pendente" (cobrável) depois da entrega comprovada; antes disso ele está bloqueado.
    const isSaldoPendingState =
      !isAllPaid && (isDeliveredOrFinalized || Boolean(freight.comprovanteEntregaConferido));

    for (const inst of cfg.parcelas) {
      if (inst.valorCentavos <= 0) continue;

      const isSaldoInstallment = inst.tipo !== 'ADIANTAMENTO';
      const isPaid = Boolean(
        inst.pago ||
          isAllPaid ||
          (inst.tipo === 'ADIANTAMENTO' && isAdvPaid)
      );

      const vencIso =
        inst.vencimentoIso ||
        (inst.tipo === 'ADIANTAMENTO'
          ? cfg.vencimentoAdiantamentoIso || freight.dataColetaIso || freight.createdAtIso
          : cfg.vencimentoSaldoIso ||
            freight.entregaComprovadaEm ||
            freight.dataEntregaPrevistaIso ||
            freight.dataColetaIso ||
            freight.createdAtIso);

      const criticalThresholdHours = isSaldoInstallment ? SALDO_PRAZO_HORAS : 6;
      const deadlineInfo = evaluateFinancialObligationDeadline({
        vencimentoIso: vencIso,
        pago: isPaid,
        isPendingSaldo: isSaldoInstallment && isSaldoPendingState,
        criticalThresholdHours,
        nowMs,
      });

      const valorFormatted = formatBRLFromCentavos(inst.valorCentavos);
      const installmentLabel =
        inst.tipo === 'ADIANTAMENTO'
          ? `Adiantamento (${inst.percentual}%)`
          : inst.tipo === 'SALDO'
          ? `Saldo (${inst.percentual}%)`
          : `${inst.descricao} (${inst.percentual}%)`;

      const statusText =
        deadlineInfo.paymentStatus === 'PAGO'
          ? 'Pago (alerta encerrado)'
          : deadlineInfo.paymentStatus === 'ATRASADO_CRITICO'
          ? isSaldoInstallment
            ? `PRAZO DE 48H EXCEDIDO • ${deadlineInfo.delayLabel}`
            : `ADIANTAMENTO > 6H EM ATRASO • ${deadlineInfo.delayLabel}`
          : deadlineInfo.paymentStatus === 'VENCIDO'
          ? isSaldoInstallment
            ? `Pendência de Saldo (vencido há até 48h) • ${deadlineInfo.delayLabel}`
            : `Adiantamento vencido (até 6h) • ${deadlineInfo.delayLabel}`
          : isSaldoInstallment && isSaldoPendingState
          ? 'Pendência de Saldo'
          : 'Dentro do prazo';

      const title =
        isSaldoInstallment && deadlineInfo.paymentStatus === 'ATRASADO_CRITICO'
          ? `ALERTA VERMELHO: Saldo atrasado (> 48h) — Frete ${freight.protocol}`
          : !isSaldoInstallment && deadlineInfo.paymentStatus === 'ATRASADO_CRITICO'
          ? `ALERTA VERMELHO: Adiantamento atrasado (> 6h) — Frete ${freight.protocol}`
          : isSaldoInstallment && !isPaid && deadlineInfo.dotColor === 'yellow'
          ? `Pendência de Saldo — Frete ${freight.protocol}`
          : deadlineInfo.paymentStatus === 'VENCIDO'
          ? `Obrigação Financeira Vencida — Frete ${freight.protocol}`
          : deadlineInfo.paymentStatus === 'PAGO'
          ? `Obrigação Financeira Quitada — Frete ${freight.protocol}`
          : `Prazo Financeiro (${installmentLabel}) — Frete ${freight.protocol}`;

      const recipients = new Set<string>(baseFinanceRecipients);
      // Só o atraso crítico (alerta vermelho) é escalado para gerência e monitoramento;
      // pendência amarela fica com Financeiro/Diretoria.
      // Saldo antes da entrega comprovada está bloqueado (não pode ser pago), então não gera cobrança.
      const saldoBlockedAwaitingDelivery = isSaldoInstallment && !isPaid && !isSaldoPendingState;
      const shouldEscalateToAllOpsAndManagement =
        !isPaid && !saldoBlockedAwaitingDelivery && deadlineInfo.paymentStatus === 'ATRASADO_CRITICO';
      // Não criar notificação nova para parcela já paga ou ainda dentro do prazo (sem ação a tomar).
      const needsAttention =
        !isPaid &&
        !saldoBlockedAwaitingDelivery &&
        (deadlineInfo.paymentStatus === 'VENCIDO' ||
          deadlineInfo.paymentStatus === 'ATRASADO_CRITICO' ||
          (isSaldoInstallment && deadlineInfo.dotColor === 'yellow'));

      if (shouldEscalateToAllOpsAndManagement) {
        for (const uid of saldoAlertRecipients) {
          recipients.add(uid);
        }
      }

      const meta: FinancialDeadlineNotificationMeta = {
        freightId: freight.id,
        protocol: freight.protocol,
        installmentId: `${freight.id}:${inst.id}`,
        installmentLabel,
        valorCentavos: inst.valorCentavos,
        valorFormatted,
        responsavelNome,
        vencimentoIso: vencIso,
        vencimentoFormatted: deadlineInfo.vencimentoFormatted,
        paymentStatus: deadlineInfo.paymentStatus,
        delayMs: deadlineInfo.delayMs,
        delayHours: deadlineInfo.delayHours,
        delayLabel: deadlineInfo.delayLabel,
        paid: isPaid,
      };

      const tpl: FinancialAlertTemplate = {
        key: `${freight.id}:${inst.id}`,
        freightId: freight.id,
        instId: inst.id,
        protocol: freight.protocol,
        cliente: freight.cliente,
        motoristaNome: freight.motoristaNome,
        isSaldoInstallment,
        isPaid,
        needsAttention,
        escalate: shouldEscalateToAllOpsAndManagement,
        monitoramentoResponsavelId: freight.monitoramentoResponsavelId || null,
        title,
        statusText,
        valorFormatted,
        responsavelNome,
        meta,
        deadline: {
          paymentStatus: deadlineInfo.paymentStatus,
          dotColor: deadlineInfo.dotColor,
          vencimentoFormatted: deadlineInfo.vencimentoFormatted,
        },
      };
      // Público grande (empresas com milhares de pessoas): guarda um único modelo e cada pessoa
      // recebe o seu aviso quando abre o sino (materializeFinancialAlertsForUser).
      if (recipients.size > LAZY_FINANCIAL_AUDIENCE_THRESHOLD) {
        financialAlertTemplates.set(tpl.key, tpl);
        continue;
      }
      financialAlertTemplates.delete(tpl.key);
      for (const recipientId of recipients) {
        const recipientUser = userById.get(recipientId);
        if (!recipientUser || !hasFreightAlertAudience(recipientUser)) continue;
        if (applyFinancialAlertToRecipient(tpl, recipientUser, notifByDedupe, sp)) notificationsChanged = true;
      }
    }
  }
  if (notificationsChanged) {
    pruneServerNotifications();
    saveNotifications();
  }
}

export function syncPaymentReceiptToUnifiedFreight(params: {
  freightId: string;
  freightCode?: string;
  cliente?: string;
  installmentType: 'ADIANTAMENTO' | 'SALDO';
  eventKind: 'RECEIPT_UPLOADED' | 'PAYMENT_CONFIRMED' | 'DELIVERY_CONFIRMED';
  actor: Employee;
  receipt?: {
    id: string;
    title: string;
    originalFileName: string;
    storageFileName: string;
    mimeType: string;
    sizeBytes: number;
    sizeLabel: string;
  };
  fileBuffer?: Buffer;
  freightPago?: boolean;
}): void {
  const freight = freightsIndex.get(params.freightId);
  const sub = freight ? loadSubDoc(freight.id) : undefined;
  const sp = formatSaoPauloDateTime();
  const freightLabel = freight?.protocol || params.freightCode || params.freightId;
  const clientLabel = freight?.cliente || params.cliente || 'Frete Rodovar';

  if (freight && sub) {
    if (params.eventKind === 'RECEIPT_UPLOADED' && params.receipt) {
      let storageName = params.receipt.storageFileName;
      if (params.fileBuffer && params.fileBuffer.length > 0) {
        try {
          if (!fs.existsSync(FREIGHT_ATTACHMENTS_DIR)) {
            fs.mkdirSync(FREIGHT_ATTACHMENTS_DIR, { recursive: true });
          }
          const copyName = `fpay-${freight.id}-${params.receipt.id}.${params.receipt.storageFileName.split('.').pop() || 'pdf'}`;
          fs.writeFileSync(path.join(FREIGHT_ATTACHMENTS_DIR, copyName), params.fileBuffer);
          storageName = copyName;
          void persistSystemAssetToNeon({
            id: copyName,
            slot: 'freightAttachment',
            mimeType: params.receipt.mimeType || 'application/octet-stream',
            dataBase64: params.fileBuffer.toString('base64'),
          });
        } catch {
          // fallback keeping storageFileName
        }
      }
      const existingAtt = sub.anexos.find((a) => a.id === `fpay-${params.receipt!.id}`);
      if (!existingAtt) {
        sub.anexos.unshift({
          id: `fpay-${params.receipt.id}`,
          freightId: freight.id,
          category: 'COMPROVANTE_PAGAMENTO',
          label: params.receipt.title,
          fileName: params.receipt.originalFileName,
          storageName,
          mimeType: params.receipt.mimeType,
          sizeBytes: params.receipt.sizeBytes,
          sizeLabel: params.receipt.sizeLabel,
          conferido: false,
          uploadedById: params.actor.id,
          uploadedByName: params.actor.name,
          uploadedAtIso: sp.iso,
          uploadedAtFormatted: sp.formatted,
        });
      }
      if (freight.situacaoFinanceira === 'NAO_INICIADO') {
        freight.situacaoFinanceira =
          params.installmentType === 'ADIANTAMENTO' ? 'PENDENTE_ADIANTAMENTO' : 'PENDENTE_SALDO';
      }
      appendHistoryEntry(sub, {
        actorId: params.actor.id,
        actorName: params.actor.name,
        actorSector: 'Financeiro',
        eventType: 'UPLOAD_ANEXO',
        summary: `${params.receipt.title} (${params.receipt.originalFileName}) anexado no Financeiro por ${params.actor.name}. Aguardando conferência.`,
      });
    } else if (params.eventKind === 'PAYMENT_CONFIRMED' && params.receipt) {
      const targetAtt = sub.anexos.find(
        (a) =>
          a.id === `fpay-${params.receipt!.id}` ||
          (a.category === 'COMPROVANTE_PAGAMENTO' && a.label === params.receipt!.title)
      );
      if (targetAtt) {
        targetAtt.conferido = true;
        targetAtt.conferidoPorId = params.actor.id;
        targetAtt.conferidoPorNome = params.actor.name;
        targetAtt.conferidoEmFormatado = sp.formatted;
      }
      freight.situacaoFinanceira = params.freightPago
        ? 'PAGO'
        : params.installmentType === 'ADIANTAMENTO'
        ? 'ADIANTAMENTO_PAGO'
        : 'PENDENTE_SALDO';

      // Marcar parcela paga na configuracaoPagamento para encerrar alertas de atraso
      if (freight.configuracaoPagamento && Array.isArray(freight.configuracaoPagamento.parcelas)) {
        freight.configuracaoPagamento.parcelas = freight.configuracaoPagamento.parcelas.map((p) => {
          if (params.freightPago) {
            return {
              ...p,
              pago: true,
              pagoEmIso: p.pagoEmIso || sp.iso,
              pagoEmFormatado: p.pagoEmFormatado || sp.formatted,
            };
          }
          if (params.installmentType === 'ADIANTAMENTO' && p.tipo === 'ADIANTAMENTO') {
            return {
              ...p,
              pago: true,
              pagoEmIso: sp.iso,
              pagoEmFormatado: sp.formatted,
            };
          }
          if (params.installmentType === 'SALDO' && p.tipo !== 'ADIANTAMENTO') {
            return {
              ...p,
              pago: true,
              pagoEmIso: sp.iso,
              pagoEmFormatado: sp.formatted,
            };
          }
          return p;
        });
      }

      appendHistoryEntry(sub, {
        actorId: params.actor.id,
        actorName: params.actor.name,
        actorSector: 'Financeiro',
        eventType: 'CONFIRMACAO_PAGAMENTO',
        summary: `Pagamento de ${params.installmentType === 'ADIANTAMENTO' ? 'Adiantamento' : 'Saldo'} confirmado (Pago) no Financeiro por ${params.actor.name} em ${sp.formatted}. Alertas de atraso desta parcela encerrados.`,
      });
    } else if (params.eventKind === 'DELIVERY_CONFIRMED') {
      if (freight.situacaoFinanceira !== 'PAGO') {
        freight.situacaoFinanceira = 'PENDENTE_SALDO';
      }
      appendHistoryEntry(sub, {
        actorId: params.actor.id,
        actorName: params.actor.name,
        actorSector: 'Financeiro',
        eventType: 'CONFERENCIA_ANEXO',
        summary: `Entrega validada no Financeiro por ${params.actor.name} — Saldo liberado para pagamento.`,
      });
    }

    freight.updatedAtIso = sp.iso;
    freight.updatedAtFormatted = sp.formatted;
    freight.revision += 1;
    persistFreightAndSubDoc(freight, sub);
    syncFinancialDeadlineNotifications(freight.id);
  }

  // Comprovante apenas anexado ainda não muda nada para Comercial/Expedição/Monitoramento:
  // notificamos só quando o pagamento é confirmado ou o saldo é liberado (reduz notificações repetidas).
  if (params.eventKind === 'RECEIPT_UPLOADED') return;

  // Notificar imediatamente o responsável pelo frete (Comercial/Expedição) e o Monitoramento
  const title =
    params.eventKind === 'PAYMENT_CONFIRMED'
      ? `Pagamento confirmado (Pago) — Frete ${freightLabel}`
      : params.eventKind === 'DELIVERY_CONFIRMED'
      ? `Saldo liberado no Financeiro — Frete ${freightLabel}`
      : `Comprovante anexado no Frete ${freightLabel}`;
  const subtitle =
    params.eventKind === 'PAYMENT_CONFIRMED'
      ? `${params.receipt?.title || 'Parcela'} liquidada por ${params.actor.name} (${clientLabel}).`
      : params.eventKind === 'DELIVERY_CONFIRMED'
      ? `Entrega conferida no Financeiro por ${params.actor.name} (${clientLabel}).`
      : `${params.receipt?.title || 'Comprovante'} (${params.receipt?.originalFileName || 'arquivo'}) anexado por ${params.actor.name} (${clientLabel}).`;

  const targets: Array<{ recipientId: string; section: 'fretes_comercial' | 'fretes_expedicao' | 'fretes_ativos'; key: string }> = [];
  if (freight?.comercialResponsavelId && freight.comercialResponsavelId !== params.actor.id) {
    targets.push({
      recipientId: freight.comercialResponsavelId,
      section: 'fretes_comercial',
      key: 'com',
    });
  }
  if (freight?.expedicaoResponsavelId && freight.expedicaoResponsavelId !== params.actor.id) {
    targets.push({
      recipientId: freight.expedicaoResponsavelId,
      section: 'fretes_expedicao',
      key: 'exp',
    });
  }

  const monitorIds = new Set<string>();
  if (freight?.monitoramentoResponsavelId && freight.monitoramentoResponsavelId !== params.actor.id) {
    monitorIds.add(freight.monitoramentoResponsavelId);
  } else {
    for (const u of activeGetAllServerUsers()) {
      if (u.id !== params.actor.id && canOperateMonitoring(u)) {
        monitorIds.add(u.id);
      }
    }
  }
  for (const mid of monitorIds) {
    targets.push({
      recipientId: mid,
      section: 'fretes_ativos',
      key: `mon:${mid}`,
    });
  }

  const eventNonce = params.receipt?.id || `${Date.now()}`;
  for (const t of targets) {
    pushFreightNotification({
      recipientId: t.recipientId,
      title,
      subtitle,
      dotColor: params.eventKind === 'PAYMENT_CONFIRMED' ? 'blue' : 'blue',
      targetSection: t.section,
      targetId: params.freightId,
      dedupeKey: `finpay:${params.eventKind}:${params.freightId}:${eventNonce}:${t.key}`,
    });
  }
}
function saveFreightsSnapshotToNeon(): void {
  // Escala: a cópia geral leva só numeração e avisos recentes. Cada frete vai para sua linha em
  // rodovar_fretes e o histórico de cada frete para rodovar_documents (collection 'freight_sub').
  void persistStateSnapshotToNeon('rodovar-freights-state', {
    schema: 2,
    nextProtocolNumber,
    nextOrderSeqByBrand,
    notifications: serverNotifications.slice(0, 300),
    updatedAtIso: new Date().toISOString(),
  });
}

export function hydrateUnifiedFreightsFromPayload(payload: any): void {
  if (!payload || typeof payload !== 'object') return;
  if (payload.purgedAtIso || (Array.isArray(payload.freights) && payload.freights.length === 0 && payload.authoritativeEmpty)) {
    freightsIndex.clear();
    freightSubDocs.clear();
    seededFromDefaultsOnly = false;
    nextProtocolNumber = typeof payload.nextProtocolNumber === 'number' && payload.nextProtocolNumber >= 1
      ? payload.nextProtocolNumber
      : 1;
    if (payload.nextOrderSeqByBrand && typeof payload.nextOrderSeqByBrand === 'object') {
      const rdv = Number(payload.nextOrderSeqByBrand.RODOVAR);
      const vl = Number(payload.nextOrderSeqByBrand['VL TRANSPORTES']);
      const rck = Number(payload.nextOrderSeqByBrand['RCK FLUX LOG LTDA']);
      if (!Number.isNaN(rdv) && rdv >= 1) nextOrderSeqByBrand.RODOVAR = rdv;
      if (!Number.isNaN(vl) && vl >= 1) nextOrderSeqByBrand['VL TRANSPORTES'] = vl;
      if (!Number.isNaN(rck) && rck >= 1) nextOrderSeqByBrand['RCK FLUX LOG LTDA'] = rck;
    }
    bumpFreightsDataVersion();
    return;
  }
  if (typeof payload.nextProtocolNumber === 'number' && payload.nextProtocolNumber > nextProtocolNumber) {
    nextProtocolNumber = payload.nextProtocolNumber;
  }
  if (payload.nextOrderSeqByBrand && typeof payload.nextOrderSeqByBrand === 'object') {
    const rdv = Number(payload.nextOrderSeqByBrand.RODOVAR);
    const vl = Number(payload.nextOrderSeqByBrand['VL TRANSPORTES']);
      const rck = Number(payload.nextOrderSeqByBrand['RCK FLUX LOG LTDA']);
    if (!Number.isNaN(rdv) && rdv > nextOrderSeqByBrand.RODOVAR) nextOrderSeqByBrand.RODOVAR = rdv;
    if (!Number.isNaN(vl) && vl > nextOrderSeqByBrand['VL TRANSPORTES']) nextOrderSeqByBrand['VL TRANSPORTES'] = vl;
    if (!Number.isNaN(rck) && rck > nextOrderSeqByBrand['RCK FLUX LOG LTDA']) nextOrderSeqByBrand['RCK FLUX LOG LTDA'] = rck;
  }
  // Cópia antiga (schema 1, com todos os fretes): só é usada se este servidor ainda não tem fretes
  // locais (migração vinda da Vercel). Nesse caso os fretes são gravados no disco local.
  const legacyFreights = payload.schema !== 2 && Array.isArray(payload.freights) ? payload.freights : [];
  const localIsEmpty = freightsIndex.size === 0 || seededFromDefaultsOnly;
  if (legacyFreights.length > 0 && localIsEmpty) {
    freightsIndex.clear();
    freightSubDocs.clear();
    seededFromDefaultsOnly = false;
    const subsById = new Map<string, FreightSubDocument>();
    for (const sub of Array.isArray(payload.subDocs) ? payload.subDocs : []) {
      if (sub && sub.freightId) subsById.set(sub.freightId, sub);
    }
    for (const f of legacyFreights) {
      if (!f || !f.id) continue;
      freightsIndex.set(f.id, f);
      if (f.protocol) protocolToFreightIdIndex.set(String(f.protocol).trim().toUpperCase(), f.id);
      writeJsonAtomically(getFreightDocPath(f.id), f);
      const sub = subsById.get(f.id);
      if (sub) {
        writeJsonAtomically(getFreightSubDocPath(f.id), sub);
        void persistDocumentRowToNeon('freight_sub', f.id, sub);
      }
      if (typeof f.ordemColetaSequencia === 'number' && f.empresaMarca !== 'AXD') {
        const b = f.empresaMarca === 'VL TRANSPORTES' ? 'VL TRANSPORTES' : f.empresaMarca === 'RCK FLUX LOG LTDA' ? 'RCK FLUX LOG LTDA' : 'RODOVAR';
        if (f.ordemColetaSequencia >= nextOrderSeqByBrand[b]) {
          nextOrderSeqByBrand[b] = f.ordemColetaSequencia + 1;
        }
      }
    }
    // Regrava a cópia geral já no formato novo (pequeno)
    saveFreightsSnapshotToNeon();
  }
  if (Array.isArray(payload.notifications) && payload.notifications.length > 0) {
    const existingIds = new Set(serverNotifications.map((n) => n.id));
    for (const n of payload.notifications) {
      if (n && n.id && !existingIds.has(n.id)) {
        serverNotifications.push(n);
        existingIds.add(n.id);
      }
    }
  }
  bumpFreightsDataVersion();
}

export function persistFreightAndSubDoc(
  freight: UnifiedFreightRecord,
  sub?: FreightSubDocument,
  options?: { skipNeon?: boolean }
): void {
  const existingSub = sub ||
    loadSubDoc(freight.id) || {
      freightId: freight.id,
      anexos: [],
      comentarios: [],
      ocorrencias: [],
      historico: [],
    };
  syncSubDocCounters(freight, existingSub);
  freightsIndex.set(freight.id, freight);
  if (freight.protocol) {
    protocolToFreightIdIndex.set(freight.protocol.trim().toUpperCase(), freight.id);
  }
  freightSubDocs.set(freight.id, existingSub);
  if (!options?.skipNeon) {
    seededFromDefaultsOnly = false;
  }
  bumpFreightsDataVersion();
  writeJsonAtomically(getFreightDocPath(freight.id), freight);
  writeJsonAtomically(getFreightSubDocPath(freight.id), existingSub);
  for (const listener of financeListeners) listener(freight);
  publishFlowChange();
  if (!options?.skipNeon) {
    void persistFreightToNeon(freight);
    void persistDocumentRowToNeon('freight_sub', freight.id, existingSub);
    saveFreightsSnapshotToNeon();
  }
}

function saveNotifications(): void {
  bumpFreightsDataVersion();
  writeJsonAtomically(NOTIFICATIONS_FILE, serverNotifications);
  saveFreightsSnapshotToNeon();
}

function saveSequence(skipNeon = false): void {
  writeJsonAtomically(SEQUENCE_FILE, { nextProtocolNumber, nextOrderSeqByBrand });
  if (!skipNeon) {
    saveFreightsSnapshotToNeon();
  }
}

export function allocateNextOrderNumber(
  brand: 'RODOVAR' | 'VL TRANSPORTES' | 'RCK FLUX LOG LTDA',
  year?: number
): { orderNumber: string; sequence: number; year: number } {
  const spYear = year || Number(formatSaoPauloDateTime().dateOnlyIso.slice(0, 4)) || new Date().getFullYear();
  let nextSeq = Math.max(1, nextOrderSeqByBrand[brand] || 1);
  const prefix = brand === 'VL TRANSPORTES' ? 'OC-VL-' : brand === 'RCK FLUX LOG LTDA' ? 'OC-RCK-' : 'OC-RDV-';
  for (const rec of freightsIndex.values()) {
    const recBrand = rec.empresaMarca === 'VL TRANSPORTES' ? 'VL TRANSPORTES' : rec.empresaMarca === 'RCK FLUX LOG LTDA' ? 'RCK FLUX LOG LTDA' : rec.empresaMarca === 'RODOVAR' ? 'RODOVAR' : null;
    if (recBrand !== brand) continue;
    if (typeof rec.ordemColetaSequencia === 'number' && rec.ordemColetaSequencia >= nextSeq) {
      nextSeq = rec.ordemColetaSequencia + 1;
    }
    if (rec.ordemCarregamentoNumero && rec.ordemCarregamentoNumero.startsWith(prefix)) {
      const m = rec.ordemCarregamentoNumero.match(/^OC-(?:RDV|VL|RCK)-(\d+)/);
      if (m) {
        const parsed = parseInt(m[1], 10);
        if (!Number.isNaN(parsed) && parsed >= nextSeq) {
          nextSeq = parsed + 1;
        }
      }
    }
  }
  nextOrderSeqByBrand[brand] = nextSeq + 1;
  saveSequence();
  const orderNumber = `${prefix}${String(nextSeq).padStart(6, '0')}`;
  return { orderNumber, sequence: nextSeq, year: spYear };
}

export function formatProtocolNumber(seq: number): string {
  if (seq < 1000) {
    return `RDV-${String(seq).padStart(3, '0')}`;
  }
  return `RDV-${seq}`;
}

export function normalizeFreightProtocol(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return formatProtocolNumber(nextProtocolNumber++);
  if (/^RDV-\d+$/i.test(clean)) {
    const num = parseInt(clean.replace(/^RDV-/i, ''), 10);
    return formatProtocolNumber(num);
  }
  const match = clean.match(/^#?(\d+)$/);
  if (match) {
    return formatProtocolNumber(parseInt(match[1], 10));
  }
  return clean;
}

export function allocateNextProtocol(): string {
  const num = nextProtocolNumber++;
  saveSequence();
  return formatProtocolNumber(num);
}

export function pushFreightNotification(params: {
  recipientId: string;
  title: string;
  subtitle: string;
  dotColor?: 'red' | 'yellow' | 'blue';
  targetSection: 'fretes_comercial' | 'fretes_expedicao' | 'fretes_ativos' | 'financeiro' | 'emissao_documentos' | 'centro_logistico' | 'monitora_2xr';
  targetId: string;
  dedupeKey?: string;
}): void {
  if (!params.recipientId) return;
  const recipientUser = activeGetAllServerUsers().find((u) => u.id === params.recipientId);
  if (recipientUser) {
    if (!hasPagePermission(recipientUser, params.targetSection)) return;
    if (
      !shouldUserReceiveNotification(recipientUser, {
        type: 'prazo',
        targetSection: params.targetSection,
        title: params.title,
        subtitle: params.subtitle,
      })
    ) {
      return;
    }
  }
  const cleanTitle = formatTextEmbeddedIsoDatesBr(String(params.title || '').trim());
  let cleanSubtitle = formatTextEmbeddedIsoDatesBr(String(params.subtitle || '').trim());
  if (recipientUser && !canViewFinancialValuesAndStats(recipientUser)) {
    cleanSubtitle = cleanSubtitle.replace(/R\$\s*[\d.,]+/g, 'R$ ••••••');
  }
  if (params.dedupeKey) {
    const existsKey = serverNotifications.some(
      (n) => n.recipientId === params.recipientId && n.dedupeKey === params.dedupeKey
    );
    if (existsKey) return;
  }
  // Rule: notify the exact same information only once (updates alter title/subtitle and are allowed)
  const existsSameContent = serverNotifications.some(
    (n) =>
      n.recipientId === params.recipientId &&
      n.targetSection === params.targetSection &&
      (n.targetId || '') === (params.targetId || '') &&
      String(n.title || '').trim() === cleanTitle &&
      String(n.subtitle || '').trim() === cleanSubtitle
  );
  if (existsSameContent) return;

  const sp = formatSaoPauloDateTime();
  const notif: ServerNotificationRecord = {
    id: `fnotif-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    recipientId: params.recipientId,
    type: 'prazo',
    dotColor: params.dotColor || 'blue',
    title: cleanTitle,
    subtitle: cleanSubtitle,
    timeLabel: sp.formatted,
    createdAtIso: sp.iso,
    read: false,
    dismissed: false,
    targetSection: params.targetSection,
    targetId: params.targetId,
    dedupeKey: params.dedupeKey,
  };
  serverNotifications.unshift(notif);
  pruneServerNotifications();
  saveNotifications();
  publishNotification(notif.recipientId);
  void persistNotificationToNeon(notif).catch(() => {});
}

/**
 * Mensagens diretas: uma notificação (sino) por mensagem recebida, com chave única por mensagem
 * (dispensar uma não silencia as próximas). Abrir a conversa marca todas daquele remetente como lidas.
 */
export function pushDirectMessageNotification(params: {
  recipientId: string;
  senderId: string;
  senderName: string;
  messageId: string;
  preview: string;
}): void {
  if (!params.recipientId || !params.messageId) return;
  const id = `dmnotif-${params.messageId}`;
  if (serverNotifications.some((n) => n.id === id)) return;
  const sp = formatSaoPauloDateTime();
  const text = stickerPreview(String(params.preview || '').replace(/\s+/g, ' ').trim());
  const notif: ServerNotificationRecord = {
    id,
    recipientId: params.recipientId,
    type: 'mensagem',
    dotColor: 'blue',
    title: `Nova mensagem de ${params.senderName}`,
    subtitle: text.length > 140 ? `${text.slice(0, 137)}…` : text,
    timeLabel: sp.formatted,
    createdAtIso: sp.iso,
    read: false,
    dismissed: false,
    targetSection: 'mensagens',
    targetId: params.senderId,
    dedupeKey: `dm:${params.senderId}:${params.messageId}`,
  };
  serverNotifications.unshift(notif);
  pruneServerNotifications();
  saveNotifications();
  publishNotification(notif.recipientId);
  void persistNotificationToNeon(notif).catch(() => {});
}

/** Aviso simples no sino (ex.: requisições de pagamento). Não duplica pela dedupeKey. */
export function pushPortalNotification(params: {
  recipientId: string;
  title: string;
  subtitle: string;
  targetSection: CorporateNotification['targetSection'];
  targetId?: string;
  dedupeKey: string;
  dotColor?: 'red' | 'yellow' | 'blue';
  type?: CorporateNotification['type'];
}): void {
  if (!params.recipientId || !params.dedupeKey) return;
  if (serverNotifications.some((n) => n.recipientId === params.recipientId && n.dedupeKey === params.dedupeKey)) return;
  const sp = formatSaoPauloDateTime();
  const notif: ServerNotificationRecord = {
    id: `pnotif-${crypto.randomUUID()}`,
    recipientId: params.recipientId,
    type: params.type || 'solicitacao',
    dotColor: params.dotColor || 'yellow',
    title: String(params.title || '').slice(0, 140),
    subtitle: String(params.subtitle || '').slice(0, 180),
    timeLabel: sp.formatted,
    createdAtIso: sp.iso,
    read: false,
    dismissed: false,
    targetSection: params.targetSection,
    targetId: params.targetId,
    dedupeKey: params.dedupeKey,
  };
  serverNotifications.unshift(notif);
  pruneServerNotifications();
  saveNotifications();
  publishNotification(notif.recipientId);
  void persistNotificationToNeon(notif).catch(() => {});
}
export function markDirectMessageNotificationsRead(recipientId: string, senderId: string): number {
  const prefix = `dm:${senderId}:`;
  let changed = 0;
  for (const n of serverNotifications) {
    if (n.recipientId === recipientId && !n.read && String(n.dedupeKey || '').startsWith(prefix)) {
      n.read = true;
      changed++;
      void persistNotificationToNeon(n).catch(() => {});
    }
  }
  if (changed > 0) saveNotifications();
  return changed;
}

// Non-destructively adapt legacy records to the 3-stage workflow without losing history or sending retroactive notifications
function normalizeLegacyFreightRecord(rec: UnifiedFreightRecord): boolean {
  let mutated = false;
  const normProto = normalizeFreightProtocol(rec.protocol);
  if (normProto !== rec.protocol) {
    rec.protocol = normProto;
    mutated = true;
  }
  if (!rec.checklistFechamento) {
    rec.checklistFechamento = {
      motoristaConfirmado: false,
      veiculoConfirmado: false,
      condicoesConferidas: false,
      documentosConferidos: false,
      videochamadaRealizada: false,
      ordemColetaEnviadaMotorista: false,
    };
    mutated = true;
  } else {
    if (rec.checklistFechamento.videochamadaRealizada === undefined) {
      const wasReleased = ['EM_TRANSPORTE', 'AGUARDANDO_COLETA', 'CONCLUIDO', 'LIBERADO_MONITORAMENTO'].includes(
        rec.situacaoOperacional
      );
      rec.checklistFechamento.videochamadaRealizada = wasReleased;
      if (wasReleased) {
        rec.checklistFechamento.videochamadaRealizadaPorId =
          rec.expedicaoResponsavelId || 'emp-4';
        rec.checklistFechamento.videochamadaRealizadaPorNome =
          rec.expedicaoResponsavelNome || 'Carlos Eduardo Mendes';
        rec.checklistFechamento.videochamadaRealizadaEm =
          rec.checklistFechamento.conferidoEmFormatado || rec.updatedAtFormatted;
        rec.checklistFechamento.videochamadaObservacoes =
          'Videochamada validada com conferência de CNH e equipamento.';
      }
      mutated = true;
    }
    if (rec.checklistFechamento.ordemColetaEnviadaMotorista === undefined) {
      const wasReleased = ['EM_TRANSPORTE', 'AGUARDANDO_COLETA', 'CONCLUIDO', 'LIBERADO_MONITORAMENTO'].includes(
        rec.situacaoOperacional
      );
      rec.checklistFechamento.ordemColetaEnviadaMotorista = wasReleased;
      if (wasReleased) {
        rec.checklistFechamento.ordemColetaEnviadaPorId =
          rec.expedicaoResponsavelId || 'emp-4';
        rec.checklistFechamento.ordemColetaEnviadaPorNome =
          rec.expedicaoResponsavelNome || 'Carlos Eduardo Mendes';
        rec.checklistFechamento.ordemColetaEnviadaEm =
          rec.ordemCarregamentoEmitidaEm || rec.updatedAtFormatted;
      }
      mutated = true;
    }
  }

  // Normalize Commercial status
  if (rec.situacaoComercial === 'NA_EXPEDICAO' || rec.situacaoComercial === 'CONTRATADO') {
    rec.situacaoComercial = 'AGUARDANDO_EXPEDICAO';
    mutated = true;
  } else if (rec.situacaoComercial === 'EM_TRANSPORTE') {
    rec.situacaoComercial = 'EM_MONITORAMENTO';
    mutated = true;
  }

  // Normalize Operational & Monitoring statuses
  if (rec.situacaoOperacional === 'EM_TRANSPORTE' || rec.situacaoOperacional === 'AGUARDANDO_COLETA') {
    const wasInTransit = rec.situacaoOperacional === 'EM_TRANSPORTE';
    rec.situacaoOperacional = 'LIBERADO_MONITORAMENTO';
    rec.situacaoComercial = 'EM_MONITORAMENTO';
    if (!rec.situacaoMonitoramento || rec.situacaoMonitoramento === 'NAO_LIBERADO') {
      rec.situacaoMonitoramento = wasInTransit
        ? 'CARREGADO_EM_TRANSPORTE'
        : 'NOVO_PARA_CARREGAR';
    }
    if (!rec.monitoramentoResponsavelId) {
      rec.monitoramentoResponsavelId = rec.expedicaoResponsavelId || 'emp-4';
      rec.monitoramentoResponsavelNome =
        rec.expedicaoResponsavelNome || 'Carlos Eduardo Mendes';
    }
    if (!rec.ordemCarregamentoNumero) {
      rec.ordemCarregamentoNumero = `OC-RDV-${rec.protocol.replace('#', '')}`;
      rec.ordemCarregamentoEmitidaEm = rec.updatedAtFormatted;
    }
    if (!rec.liberadoMonitoramentoEm) {
      rec.liberadoMonitoramentoEm = rec.coletaProgramadaEm || rec.updatedAtFormatted;
    }
    if (!rec.ultimaLocalizacaoInformada && wasInTransit) {
      rec.ultimaLocalizacaoInformada = 'BR-116 — Trecho Teófilo Otoni/MG (informado pelo motorista)';
      rec.ultimaLocalizacaoAtualizadaEm = rec.updatedAtFormatted;
      rec.ultimaLocalizacaoAtualizadaPor = rec.monitoramentoResponsavelNome || 'Operador';
    }
    mutated = true;
  } else if (rec.situacaoOperacional === 'FECHADO') {
    // Legacy #0840 was FECHADO: if it is #0840, let's make it available in Monitoring as NOVO_PARA_CARREGAR so Fretes Ativos has both a NOVO_PARA_CARREGAR and a CARREGADO_EM_TRANSPORTE freight out of the box
    if (rec.id === 'frete-0840' && (!rec.situacaoMonitoramento || rec.situacaoMonitoramento === 'NAO_LIBERADO')) {
      rec.situacaoOperacional = 'LIBERADO_MONITORAMENTO';
      rec.situacaoComercial = 'EM_MONITORAMENTO';
      rec.situacaoMonitoramento = 'NOVO_PARA_CARREGAR';
      rec.monitoramentoResponsavelId = rec.expedicaoResponsavelId || 'emp-4';
      rec.monitoramentoResponsavelNome = rec.expedicaoResponsavelNome || 'Carlos Eduardo Mendes';
      rec.checklistFechamento.videochamadaRealizada = true;
      rec.checklistFechamento.videochamadaRealizadaPorId = 'emp-4';
      rec.checklistFechamento.videochamadaRealizadaPorNome = 'Carlos Eduardo Mendes';
      rec.checklistFechamento.videochamadaRealizadaEm = '27/10/2027 16:05';
      rec.checklistFechamento.videochamadaObservacoes = 'Conferência visual realizada via WhatsApp Vídeo com motorista Marcos.';
      rec.checklistFechamento.ordemColetaEnviadaMotorista = true;
      rec.checklistFechamento.ordemColetaEnviadaPorId = 'emp-4';
      rec.checklistFechamento.ordemColetaEnviadaPorNome = 'Carlos Eduardo Mendes';
      rec.checklistFechamento.ordemColetaEnviadaEm = '27/10/2027 16:10';
      rec.ordemCarregamentoNumero = 'OC-RDV-0840';
      rec.ordemCarregamentoEmitidaEm = '27/10/2027 16:08';
      rec.liberadoMonitoramentoEm = '27/10/2027 16:10';
      mutated = true;
    } else {
      rec.situacaoOperacional = 'EM_PREPARACAO';
      if (!rec.situacaoMonitoramento) rec.situacaoMonitoramento = 'NAO_LIBERADO';
      mutated = true;
    }
  } else if (rec.situacaoOperacional === 'AGUARDANDO_FECHAMENTO') {
    rec.situacaoOperacional =
      rec.motoristaNome || rec.checklistFechamento?.motoristaConfirmado
        ? 'EM_PREPARACAO'
        : 'RECEBIDO';
    if (!rec.situacaoMonitoramento) rec.situacaoMonitoramento = 'NAO_LIBERADO';
    mutated = true;
  } else if (rec.situacaoOperacional === 'CONCLUIDO') {
    rec.situacaoComercial = 'FINALIZADO';
    if (!rec.situacaoMonitoramento || rec.situacaoMonitoramento !== 'FINALIZADO') {
      rec.situacaoMonitoramento = 'FINALIZADO';
      mutated = true;
    }
  } else if (!rec.situacaoMonitoramento) {
    rec.situacaoMonitoramento = 'NAO_LIBERADO';
    mutated = true;
  }

  return mutated;
}

function ensurePaymentSlaDemoFreights(): void {
  if (isIsolatedTestEnv()) return;

  const nowMs = Date.now();
  const h = (hoursDelta: number) => new Date(nowMs + hoursDelta * 60 * 60 * 1000);
  const spNow = formatSaoPauloDateTime(new Date(nowMs));

  const buildDemoChecklist = (doneAtFormatted: string): UnifiedFreightChecklist => ({
    motoristaConfirmado: true,
    veiculoConfirmado: true,
    condicoesConferidas: true,
    documentosConferidos: true,
    videochamadaRealizada: true,
    videochamadaRealizadaPorId: 'emp-4',
    videochamadaRealizadaPorNome: 'Carlos Eduardo Mendes',
    videochamadaRealizadaEm: doneAtFormatted,
    videochamadaObservacoes: 'Conferência documental e visual concluída antes do carregamento.',
    ordemColetaEnviadaMotorista: true,
    ordemColetaEnviadaPorId: 'emp-4',
    ordemColetaEnviadaPorNome: 'Carlos Eduardo Mendes',
    ordemColetaEnviadaEm: doneAtFormatted,
    conferidoPorId: 'emp-4',
    conferidoPorNome: 'Carlos Eduardo Mendes',
    conferidoEmIso: spNow.iso,
    conferidoEmFormatado: doneAtFormatted,
  });

  // 1) Exemplo de frete com SALDO PENDENTE COM MAIS DE 24H DE ATRASO (Alerta Vermelho > 24h)
  if (!freightsIndex.has('frete-sla-saldo-24h')) {
    const createdSp = formatSaoPauloDateTime(h(-72));
    const coletaSp = formatSaoPauloDateTime(h(-60));
    const entregaSp = formatSaoPauloDateTime(h(-30));
    const advPaidSp = formatSaoPauloDateTime(h(-58));
    const saldoDueIso = entregaSp.iso;

    const payEval = buildAndValidatePaymentConfig({
      valorTotalCentavos: 680000,
      modoCalculo: 'PERCENTUAL',
      condicoesPagamentoTexto: '70% Adiantamento / 30% Saldo',
      defaultVencimentoAdiantamentoIso: coletaSp.iso,
      defaultVencimentoSaldoIso: saldoDueIso,
    });
    const cfg = {
      ...payEval.config,
      vencimentoAdiantamentoIso: coletaSp.iso,
      vencimentoSaldoIso: saldoDueIso,
      parcelas: payEval.config.parcelas.map((p) =>
        p.tipo === 'ADIANTAMENTO'
          ? {
              ...p,
              vencimentoIso: coletaSp.iso,
              pago: true,
              pagoEmIso: advPaidSp.iso,
              pagoEmFormatado: advPaidSp.formatted,
            }
          : {
              ...p,
              vencimentoIso: saldoDueIso,
              pago: false,
            }
      ),
    };

    const rec: UnifiedFreightRecord = {
      id: 'frete-sla-saldo-24h',
      protocol: 'RDV-901',
      empresaMarca: 'RODOVAR',
      unidadeOperacional: 'BA - Salvador',
      origemComercial: 'CLIENTE_DIRETO',
      modalidadeExecucao: 'MOTORISTA_AUTONOMO',
      cliente: 'AÇOS NORDESTE INDUSTRIAL LTDA',
      clienteNomeFantasia: 'Aços Nordeste',
      clienteCnpj: '14.528.901/0001-32',
      clienteResponsavel: 'Eng. Marcelo Vasconcelos',
      clienteTelefone: '(71) 3622-4810',
      clienteEmail: 'logistica@acosnordeste.com.br',
      origemCidadeUf: 'Camaçari - BA',
      enderecoColeta: 'Polo Industrial de Camaçari, Via Parafuso, Galpão 04',
      destinoCidadeUf: 'Recife - PE',
      enderecoEntrega: 'Av. Mascarenhas de Morais, 4120 — Imbiribeira, Recife/PE',
      tipoCarga: 'Bobinas e Chapas de Aço Laminado',
      pesoKg: 24800,
      volumes: 14,
      veiculoNecessario: 'Carreta Grade Baixa',
      dataColetaIso: coletaSp.dateOnlyIso,
      janelaColetaInicio: '08:00',
      janelaColetaFim: '12:00',
      coletaProgramadaEm: coletaSp.formatted,
      coletaConfirmadaEm: coletaSp.formatted,
      dataEntregaPrevistaIso: entregaSp.dateOnlyIso,
      janelaEntregaInicio: '08:00',
      janelaEntregaFim: '17:00',
      entregaComprovadaEm: entregaSp.iso,
      comercialResponsavelId: 'emp-5',
      comercialResponsavelNome: 'Mariana Souza Lima',
      expedicaoResponsavelId: 'emp-4',
      expedicaoResponsavelNome: 'Carlos Eduardo Mendes',
      monitoramentoResponsavelId: 'emp-4',
      monitoramentoResponsavelNome: 'Carlos Eduardo Mendes',
      valorCobradoClienteCentavos: 895000,
      valorContratadoCentavos: 680000,
      transportadorNome: 'Marcos Antônio Ferreira (Autônomo)',
      transportadorDocumento: '312.489.775-20',
      motoristaNome: 'Marcos Antônio Ferreira',
      motoristaCpf: '312.489.775-20',
      motoristaCnh: '04891233410',
      motoristaTelefone: '(71) 99142-3380',
      placaVeiculo: 'PLR-7A42',
      placaCarreta: 'PLR-8B19',
      condicoesPagamento: '70% Adiantamento / 30% Saldo',
      configuracaoPagamento: cfg,
      favorecidoPagamento: 'Marcos Antônio Ferreira',
      bancoPagamento: 'Banco do Brasil',
      tipoChavePix: 'CPF/CNPJ',
      chavePix: '312.489.775-20',
      condicoesComerciais: 'Frete fechado com descarga agendada e pagamento de saldo em até 24h após entrega.',
      condicoesOperacionais: 'Lona dupla e cintas de amarração conferidas na saída.',
      observacoes: 'Exemplo operacional: entrega concluída há ~30h com saldo ainda em aberto (gera Alerta Vermelho > 24h).',
      ultimaLocalizacaoInformada: 'Descarga concluída no CD Imbiribeira — Recife/PE',
      ultimaLocalizacaoAtualizadaEm: entregaSp.formatted,
      ultimaLocalizacaoAtualizadaPor: 'Carlos Eduardo Mendes',
      devolvidoParaCorrecao: false,
      requerReconfirmacaoOperacional: false,
      comprovanteEntregaConferido: true,
      ordemCarregamentoNumero: 'OC-RDV-901',
      ordemCarregamentoEmitidaEm: createdSp.formatted,
      liberadoMonitoramentoEm: coletaSp.formatted,
      liberadoMonitoramentoPorId: 'emp-4',
      liberadoMonitoramentoPorNome: 'Carlos Eduardo Mendes',
      situacaoComercial: 'EM_MONITORAMENTO',
      situacaoOperacional: 'LIBERADO_MONITORAMENTO',
      situacaoMonitoramento: 'ENTREGUE',
      situacaoFinanceira: 'PENDENTE_SALDO',
      checklistFechamento: buildDemoChecklist(coletaSp.formatted),
      anexosCount: 0,
      comentariosCount: 0,
      ocorrenciasAbertasCount: 0,
      ocorrenciasImpeditivasCount: 0,
      checklistConcluidosCount: 5,
      autorId: 'emp-5',
      autorNome: 'Mariana Souza Lima',
      createdAtIso: createdSp.iso,
      createdAtFormatted: createdSp.formatted,
      updatedAtIso: spNow.iso,
      updatedAtFormatted: spNow.formatted,
      revision: 1,
    };

    const sub: FreightSubDocument = {
      freightId: rec.id,
      anexos: [],
      comentarios: [],
      ocorrencias: [],
      historico: [
        {
          id: `hist-${rec.id}-1`,
          freightId: rec.id,
          timestampIso: createdSp.iso,
          timestampFormatted: createdSp.formatted,
          timeShort: createdSp.timeShort,
          actorId: 'emp-5',
          actorName: 'Mariana Souza Lima',
          actorSector: 'Comercial',
          eventType: 'CONTRATACAO',
          summary: 'Frete RDV-901 contratado (70% Adiantamento / 30% Saldo) e enviado à Expedição.',
        },
        {
          id: `hist-${rec.id}-2`,
          freightId: rec.id,
          timestampIso: advPaidSp.iso,
          timestampFormatted: advPaidSp.formatted,
          timeShort: advPaidSp.timeShort,
          actorId: 'emp-6',
          actorName: 'Fernanda Ribeiro Costa',
          actorSector: 'Financeiro',
          eventType: 'CONFIRMACAO_PAGAMENTO',
          summary: 'Adiantamento de 70% (R$ 4.760,00) quitado. Saldo de 30% (R$ 2.040,00) aguardando pagamento após entrega.',
        },
        {
          id: `hist-${rec.id}-3`,
          freightId: rec.id,
          timestampIso: entregaSp.iso,
          timestampFormatted: entregaSp.formatted,
          timeShort: entregaSp.timeShort,
          actorId: 'emp-4',
          actorName: 'Carlos Eduardo Mendes',
          actorSector: 'Monitoramento',
          eventType: 'AVANCO_MONITORAMENTO',
          summary: 'Entrega comprovada no destino. Saldo pendente excedeu o prazo de 24 horas (Alerta Vermelho ativo).',
        },
      ],
    };

    freightsIndex.set(rec.id, rec);
    freightSubDocs.set(rec.id, sub);
    writeJsonAtomically(getFreightDocPath(rec.id), rec);
    writeJsonAtomically(getFreightSubDocPath(rec.id), sub);
  }

  // 2) Exemplo de frete com PENDÊNCIA DE SALDO DENTRO DO PRAZO DE 24H (Destaque Amarelo)
  if (!freightsIndex.has('frete-sla-saldo-pendente')) {
    const createdSp = formatSaoPauloDateTime(h(-26));
    const coletaSp = formatSaoPauloDateTime(h(-20));
    const advPaidSp = formatSaoPauloDateTime(h(-18));
    const saldoDueSp = formatSaoPauloDateTime(h(12));

    const payEval = buildAndValidatePaymentConfig({
      valorTotalCentavos: 540000,
      modoCalculo: 'PERCENTUAL',
      condicoesPagamentoTexto: '70% Adiantamento / 30% Saldo',
      defaultVencimentoAdiantamentoIso: coletaSp.iso,
      defaultVencimentoSaldoIso: saldoDueSp.iso,
    });
    const cfg = {
      ...payEval.config,
      vencimentoAdiantamentoIso: coletaSp.iso,
      vencimentoSaldoIso: saldoDueSp.iso,
      parcelas: payEval.config.parcelas.map((p) =>
        p.tipo === 'ADIANTAMENTO'
          ? {
              ...p,
              vencimentoIso: coletaSp.iso,
              pago: true,
              pagoEmIso: advPaidSp.iso,
              pagoEmFormatado: advPaidSp.formatted,
            }
          : {
              ...p,
              vencimentoIso: saldoDueSp.iso,
              pago: false,
            }
      ),
    };

    const rec: UnifiedFreightRecord = {
      id: 'frete-sla-saldo-pendente',
      protocol: 'RDV-902',
      empresaMarca: 'RODOVAR',
      unidadeOperacional: 'BA - Salvador',
      origemComercial: 'CONTRATO',
      modalidadeExecucao: 'TRANSPORTADOR_TERCEIRIZADO',
      cliente: 'PETROQUÍMICA BAHIA LOGÍSTICA S/A',
      clienteNomeFantasia: 'Petroquímica Bahia',
      clienteCnpj: '09.331.440/0001-88',
      clienteResponsavel: 'Patrícia Alencar',
      clienteTelefone: '(71) 3296-8400',
      clienteEmail: 'expedicao@petroquimicabahia.com.br',
      origemCidadeUf: 'Simões Filho - BA',
      enderecoColeta: 'CIA Sul, Rod. BA-526, Km 12 — Simões Filho/BA',
      destinoCidadeUf: 'Maceió - AL',
      enderecoEntrega: 'Distrito Industrial Governador Luís Cavalcante, Quadra C — Maceió/AL',
      tipoCarga: 'Resinas Termoplásticas Paletizadas',
      pesoKg: 18400,
      volumes: 22,
      veiculoNecessario: 'Carreta Sider',
      dataColetaIso: coletaSp.dateOnlyIso,
      janelaColetaInicio: '07:30',
      janelaColetaFim: '11:30',
      coletaProgramadaEm: coletaSp.formatted,
      coletaConfirmadaEm: coletaSp.formatted,
      dataEntregaPrevistaIso: saldoDueSp.dateOnlyIso,
      janelaEntregaInicio: '08:00',
      janelaEntregaFim: '18:00',
      comercialResponsavelId: 'emp-5',
      comercialResponsavelNome: 'Mariana Souza Lima',
      expedicaoResponsavelId: 'emp-4',
      expedicaoResponsavelNome: 'Carlos Eduardo Mendes',
      monitoramentoResponsavelId: 'emp-4',
      monitoramentoResponsavelNome: 'Carlos Eduardo Mendes',
      valorCobradoClienteCentavos: 720000,
      valorContratadoCentavos: 540000,
      transportadorNome: 'TransBahia Cargas Express Ltda',
      transportadorDocumento: '33.719.205/0001-44',
      motoristaNome: 'José Roberto da Silva',
      motoristaCpf: '429.881.204-15',
      motoristaCnh: '05128499231',
      motoristaTelefone: '(71) 98824-1955',
      placaVeiculo: 'QTP-4C89',
      placaCarreta: 'QTP-5D12',
      condicoesPagamento: '70% Adiantamento / 30% Saldo',
      configuracaoPagamento: cfg,
      favorecidoPagamento: 'TransBahia Cargas Express Ltda',
      bancoPagamento: 'Itaú',
      tipoChavePix: 'CPF/CNPJ',
      chavePix: '33.719.205/0001-44',
      condicoesComerciais: 'Contrato mensal — saldo liberado mediante canhoto assinado.',
      condicoesOperacionais: 'Veículo sider lacrado com controle de entrada em portaria.',
      observacoes: 'Exemplo operacional: adiantamento pago, saldo pendente dentro do prazo de 24h (Destaque Amarelo).',
      ultimaLocalizacaoInformada: 'BR-101 Km 194 — Aracaju/SE (em trânsito normal)',
      ultimaLocalizacaoAtualizadaEm: spNow.formatted,
      ultimaLocalizacaoAtualizadaPor: 'Carlos Eduardo Mendes',
      devolvidoParaCorrecao: false,
      requerReconfirmacaoOperacional: false,
      comprovanteEntregaConferido: false,
      ordemCarregamentoNumero: 'OC-RDV-902',
      ordemCarregamentoEmitidaEm: createdSp.formatted,
      liberadoMonitoramentoEm: coletaSp.formatted,
      liberadoMonitoramentoPorId: 'emp-4',
      liberadoMonitoramentoPorNome: 'Carlos Eduardo Mendes',
      situacaoComercial: 'EM_MONITORAMENTO',
      situacaoOperacional: 'LIBERADO_MONITORAMENTO',
      situacaoMonitoramento: 'CARREGADO_EM_TRANSPORTE',
      situacaoFinanceira: 'PENDENTE_SALDO',
      checklistFechamento: buildDemoChecklist(coletaSp.formatted),
      anexosCount: 0,
      comentariosCount: 0,
      ocorrenciasAbertasCount: 0,
      ocorrenciasImpeditivasCount: 0,
      checklistConcluidosCount: 5,
      autorId: 'emp-5',
      autorNome: 'Mariana Souza Lima',
      createdAtIso: createdSp.iso,
      createdAtFormatted: createdSp.formatted,
      updatedAtIso: spNow.iso,
      updatedAtFormatted: spNow.formatted,
      revision: 1,
    };

    const sub: FreightSubDocument = {
      freightId: rec.id,
      anexos: [],
      comentarios: [],
      ocorrencias: [],
      historico: [
        {
          id: `hist-${rec.id}-1`,
          freightId: rec.id,
          timestampIso: createdSp.iso,
          timestampFormatted: createdSp.formatted,
          timeShort: createdSp.timeShort,
          actorId: 'emp-5',
          actorName: 'Mariana Souza Lima',
          actorSector: 'Comercial',
          eventType: 'CONTRATACAO',
          summary: 'Frete RDV-902 contratado com condição 70/30.',
        },
        {
          id: `hist-${rec.id}-2`,
          freightId: rec.id,
          timestampIso: advPaidSp.iso,
          timestampFormatted: advPaidSp.formatted,
          timeShort: advPaidSp.timeShort,
          actorId: 'emp-6',
          actorName: 'Fernanda Ribeiro Costa',
          actorSector: 'Financeiro',
          eventType: 'CONFIRMACAO_PAGAMENTO',
          summary: 'Adiantamento de 70% (R$ 3.780,00) pago. Saldo de 30% (R$ 1.620,00) em pendência dentro do prazo.',
        },
      ],
    };

    freightsIndex.set(rec.id, rec);
    freightSubDocs.set(rec.id, sub);
    writeJsonAtomically(getFreightDocPath(rec.id), rec);
    writeJsonAtomically(getFreightSubDocPath(rec.id), sub);
  }

  // 3) Exemplo de frete com ADIANTAMENTO COM MAIS DE 6H DE ATRASO (Alerta Vermelho > 6h)
  if (!freightsIndex.has('frete-sla-adiant-6h')) {
    const createdSp = formatSaoPauloDateTime(h(-14));
    const coletaSp = formatSaoPauloDateTime(h(-9));
    const entregaPrevSp = formatSaoPauloDateTime(h(36));
    const advDueIso = coletaSp.iso;
    const saldoDueIso = entregaPrevSp.iso;

    const payEval = buildAndValidatePaymentConfig({
      valorTotalCentavos: 450000,
      modoCalculo: 'PERCENTUAL',
      condicoesPagamentoTexto: '80% Adiantamento / 20% Saldo',
      defaultVencimentoAdiantamentoIso: advDueIso,
      defaultVencimentoSaldoIso: saldoDueIso,
    });
    const cfg = {
      ...payEval.config,
      vencimentoAdiantamentoIso: advDueIso,
      vencimentoSaldoIso: saldoDueIso,
      parcelas: payEval.config.parcelas.map((p) =>
        p.tipo === 'ADIANTAMENTO'
          ? { ...p, vencimentoIso: advDueIso, pago: false }
          : { ...p, vencimentoIso: saldoDueIso, pago: false }
      ),
    };

    const rec: UnifiedFreightRecord = {
      id: 'frete-sla-adiant-6h',
      protocol: 'RDV-903',
      empresaMarca: 'RODOVAR',
      unidadeOperacional: 'BA - Salvador',
      origemComercial: 'FRETEBRAS',
      modalidadeExecucao: 'MOTORISTA_AUTONOMO',
      cliente: 'DISTRIBUIDORA CERRADO ALIMENTOS LTDA',
      clienteNomeFantasia: 'Cerrado Alimentos',
      clienteCnpj: '21.845.102/0001-65',
      clienteResponsavel: 'Ricardo Menezes',
      clienteTelefone: '(75) 3614-9200',
      clienteEmail: 'fretes@cerradoalimentos.com.br',
      origemCidadeUf: 'Feira de Santana - BA',
      enderecoColeta: 'CIS — Centro Industrial do Subaé, Av. Sudene, 890',
      destinoCidadeUf: 'Aracaju - SE',
      enderecoEntrega: 'Av. Tancredo Neves, 5400 — Jabotiana, Aracaju/SE',
      tipoCarga: 'Alimentos Secos e Grãos Ensacados',
      pesoKg: 14200,
      volumes: 320,
      veiculoNecessario: 'Truck Baú Seco',
      dataColetaIso: coletaSp.dateOnlyIso,
      janelaColetaInicio: '08:00',
      janelaColetaFim: '11:00',
      coletaProgramadaEm: coletaSp.formatted,
      coletaConfirmadaEm: coletaSp.formatted,
      dataEntregaPrevistaIso: entregaPrevSp.dateOnlyIso,
      janelaEntregaInicio: '09:00',
      janelaEntregaFim: '16:00',
      comercialResponsavelId: 'emp-5',
      comercialResponsavelNome: 'Mariana Souza Lima',
      expedicaoResponsavelId: 'emp-4',
      expedicaoResponsavelNome: 'Carlos Eduardo Mendes',
      monitoramentoResponsavelId: 'emp-4',
      monitoramentoResponsavelNome: 'Carlos Eduardo Mendes',
      valorCobradoClienteCentavos: 610000,
      valorContratadoCentavos: 450000,
      transportadorNome: 'Cláudio Henrique Oliveira (Autônomo)',
      transportadorDocumento: '589.114.630-04',
      motoristaNome: 'Cláudio Henrique Oliveira',
      motoristaCpf: '589.114.630-04',
      motoristaCnh: '06219388402',
      motoristaTelefone: '(75) 99210-6642',
      placaVeiculo: 'RDO-9E15',
      condicoesPagamento: '80% Adiantamento / 20% Saldo',
      configuracaoPagamento: cfg,
      favorecidoPagamento: 'Cláudio Henrique Oliveira',
      bancoPagamento: 'Caixa Econômica',
      tipoChavePix: 'Celular',
      chavePix: '(75) 99210-6642',
      condicoesComerciais: 'Adiantamento de 80% liberado no carregamento (prazo máximo de 6h).',
      condicoesOperacionais: 'Carga seca paletizada; motorista carregado aguardando PIX de adiantamento.',
      observacoes: 'Exemplo operacional: adiantamento vencido há ~9 horas (acima do prazo de 6h — gera Alerta Vermelho > 6h).',
      ultimaLocalizacaoInformada: 'BR-116 Km 415 — Feira de Santana/BA (aguardando adiantamento)',
      ultimaLocalizacaoAtualizadaEm: spNow.formatted,
      ultimaLocalizacaoAtualizadaPor: 'Carlos Eduardo Mendes',
      devolvidoParaCorrecao: false,
      requerReconfirmacaoOperacional: false,
      comprovanteEntregaConferido: false,
      ordemCarregamentoNumero: 'OC-RDV-903',
      ordemCarregamentoEmitidaEm: createdSp.formatted,
      liberadoMonitoramentoEm: coletaSp.formatted,
      liberadoMonitoramentoPorId: 'emp-4',
      liberadoMonitoramentoPorNome: 'Carlos Eduardo Mendes',
      situacaoComercial: 'EM_MONITORAMENTO',
      situacaoOperacional: 'LIBERADO_MONITORAMENTO',
      situacaoMonitoramento: 'CARREGADO_EM_TRANSPORTE',
      situacaoFinanceira: 'PENDENTE_ADIANTAMENTO',
      checklistFechamento: buildDemoChecklist(coletaSp.formatted),
      anexosCount: 0,
      comentariosCount: 0,
      ocorrenciasAbertasCount: 0,
      ocorrenciasImpeditivasCount: 0,
      checklistConcluidosCount: 5,
      autorId: 'emp-5',
      autorNome: 'Mariana Souza Lima',
      createdAtIso: createdSp.iso,
      createdAtFormatted: createdSp.formatted,
      updatedAtIso: spNow.iso,
      updatedAtFormatted: spNow.formatted,
      revision: 1,
    };

    const sub: FreightSubDocument = {
      freightId: rec.id,
      anexos: [],
      comentarios: [],
      ocorrencias: [],
      historico: [
        {
          id: `hist-${rec.id}-1`,
          freightId: rec.id,
          timestampIso: createdSp.iso,
          timestampFormatted: createdSp.formatted,
          timeShort: createdSp.timeShort,
          actorId: 'emp-5',
          actorName: 'Mariana Souza Lima',
          actorSector: 'Comercial',
          eventType: 'CONTRATACAO',
          summary: 'Frete RDV-903 contratado (80% Adiantamento / 20% Saldo).',
        },
        {
          id: `hist-${rec.id}-2`,
          freightId: rec.id,
          timestampIso: coletaSp.iso,
          timestampFormatted: coletaSp.formatted,
          timeShort: coletaSp.timeShort,
          actorId: 'emp-4',
          actorName: 'Carlos Eduardo Mendes',
          actorSector: 'Expedição',
          eventType: 'LIBERACAO_MONITORAMENTO',
          summary: 'Carregamento concluído e liberado. Adiantamento de R$ 3.600,00 pendente há mais de 6 horas (Alerta Vermelho ativo).',
        },
      ],
    };

    freightsIndex.set(rec.id, rec);
    freightSubDocs.set(rec.id, sub);
    writeJsonAtomically(getFreightDocPath(rec.id), rec);
    writeJsonAtomically(getFreightSubDocPath(rec.id), sub);
  }
}

export function loadOrSeedUnifiedFreights(): void {
  ensureDirectories();

  if (fs.existsSync(NOTIFICATIONS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(NOTIFICATIONS_FILE, 'utf8'));
      if (Array.isArray(parsed)) serverNotifications = parsed;
    } catch {
      serverNotifications = [];
    }
  }

  if (fs.existsSync(SEQUENCE_FILE)) {
    try {
      const seq = JSON.parse(fs.readFileSync(SEQUENCE_FILE, 'utf8'));
      if (seq && typeof seq.nextProtocolNumber === 'number') {
        nextProtocolNumber = Math.max(1, seq.nextProtocolNumber);
      }
      if (seq && seq.nextOrderSeqByBrand && typeof seq.nextOrderSeqByBrand === 'object') {
        const rdv = Number(seq.nextOrderSeqByBrand.RODOVAR);
        const vl = Number(seq.nextOrderSeqByBrand['VL TRANSPORTES']);
        const rck = Number(seq.nextOrderSeqByBrand['RCK FLUX LOG LTDA']);
        if (!Number.isNaN(rdv) && rdv > nextOrderSeqByBrand.RODOVAR) nextOrderSeqByBrand.RODOVAR = rdv;
        if (!Number.isNaN(vl) && vl > nextOrderSeqByBrand['VL TRANSPORTES']) nextOrderSeqByBrand['VL TRANSPORTES'] = vl;
        if (!Number.isNaN(rck) && rck > nextOrderSeqByBrand['RCK FLUX LOG LTDA']) nextOrderSeqByBrand['RCK FLUX LOG LTDA'] = rck;
      }
    } catch {
      // ignore
    }
  }

  const freightDocPaths = listAllFreightDocFilePaths(FREIGHTS_STORE_DIR);
  localFreightFilesAtStartup = freightDocPaths.length;

  if (freightDocPaths.length > 0) {
    freightsIndex.clear();
    protocolToFreightIdIndex.clear();
    freightSubDocs.clear();
    for (const fullPath of freightDocPaths) {
      try {
        const rec = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as UnifiedFreightRecord;
        if (rec && rec.id) {
          // Escala: o histórico/anexos (sub-documento) NÃO é lido na inicialização; é carregado sob demanda.
          // Os contadores (anexos, comentários, ocorrências) já ficam gravados no próprio frete.
          const mutated = normalizeLegacyFreightRecord(rec);
          freightsIndex.set(rec.id, rec);
          if (rec.protocol) {
            protocolToFreightIdIndex.set(rec.protocol.trim().toUpperCase(), rec.id);
          }
          if (mutated) {
            writeJsonAtomically(getFreightDocPath(rec.id), rec);
          }

          const numMatch = rec.protocol.replace('#', '');
          const parsedNum = parseInt(numMatch, 10);
          if (!isNaN(parsedNum) && parsedNum >= nextProtocolNumber) {
            nextProtocolNumber = parsedNum + 1;
          }
          if (typeof rec.ordemColetaSequencia === 'number' && rec.empresaMarca !== 'AXD') {
            const b = rec.empresaMarca === 'VL TRANSPORTES' ? 'VL TRANSPORTES' : 'RODOVAR';
            if (rec.ordemColetaSequencia >= nextOrderSeqByBrand[b]) {
              nextOrderSeqByBrand[b] = rec.ordemColetaSequencia + 1;
            }
          }
        }
      } catch (err) {
        console.error('Error loading freight doc:', fullPath, err);
      }
    }
    ensurePaymentSlaDemoFreights();
    // Second pass after all freights are in freightsIndex so customer data cross-enrichment covers all records
    for (const rec of freightsIndex.values()) {
      enrichFreightCustomerDataFromExisting(rec);
    }
    saveSequence(true);
    return;
  }

  freightsIndex.clear();
  protocolToFreightIdIndex.clear();
  freightSubDocs.clear();
  ensurePaymentSlaDemoFreights();
  seededFromDefaultsOnly = false;
  saveSequence(true);
}

// Validate PDF / PNG / JPEG / WebP attachment magic bytes (blocking SVG, HTML, executables)
function validateAttachmentFileBuffer(
  buf: Buffer,
  originalFileName: string
): {
  valid: boolean;
  error?: string;
  mimeType?: string;
  extension?: string;
} {
  if (!buf || buf.length < 8) {
    return { valid: false, error: 'Arquivo vazio ou inválido.' };
  }
  if (buf.length > MAX_ATTACHMENT_BYTES) {
    return { valid: false, error: 'O anexo excede o limite máximo de 10 MB.' };
  }

  const headAscii = buf.subarray(0, Math.min(buf.length, 512)).toString('utf8').trim().toLowerCase();
  const looksLikeHtml = headAscii.startsWith('<!doctype') || headAscii.startsWith('<html');
  if (looksLikeHtml && /\.(pdf|jpe?g|png|webp)$/i.test(originalFileName || '')) {
    return {
      valid: false,
      error:
        'Este arquivo não é um PDF/imagem de verdade: é uma página da web salva com esse nome (arquivo baixado pela metade). Baixe o documento novamente e anexe o arquivo correto.',
    };
  }
  if (
    headAscii.startsWith('<svg') ||
    headAscii.includes('<svg') ||
    headAscii.startsWith('<?xml') ||
    headAscii.startsWith('<!doctype') ||
    headAscii.startsWith('<html') ||
    headAscii.startsWith('<script') ||
    (buf[0] === 0x4d && buf[1] === 0x5a) || // MZ EXE
    (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) || // ELF
    (buf[0] === 0x23 && buf[1] === 0x21) // #!
  ) {
    return {
      valid: false,
      error: 'Formato bloqueado por segurança (SVG, HTML, script ou executável não permitido).',
    };
  }

  // PDF magic bytes: %PDF- (25 50 44 46 2D)
  if (
    buf[0] === 0x25 &&
    buf[1] === 0x50 &&
    buf[2] === 0x44 &&
    buf[3] === 0x46 &&
    buf[4] === 0x2d
  ) {
    return { valid: true, mimeType: 'application/pdf', extension: 'pdf' };
  }

  // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { valid: true, mimeType: 'image/png', extension: 'png' };
  }

  // JPEG magic bytes: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { valid: true, mimeType: 'image/jpeg', extension: 'jpg' };
  }

  // WebP magic bytes: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { valid: true, mimeType: 'image/webp', extension: 'webp' };
  }

  return {
    valid: false,
    error: `Formato do arquivo "${originalFileName}" não suportado. Envie PDF, PNG, JPEG ou WebP de até 10 MB.`,
  };
}

// Sanitize freight record according to the authenticated user's permissions
export function sanitizeFreightForUser(
  freight: UnifiedFreightRecord,
  user: Employee,
  isSharedAvailableQueueItem = false
): UnifiedFreightRecord {
  enrichFreightCustomerDataFromExisting(freight);
  if (!freight.origemComercial) {
    freight.origemComercial = freight.fretebrasInfo?.anuncioRef ? 'FRETEBRAS' : 'CLIENTE_DIRETO';
  }
  if (!freight.modalidadeExecucao) {
    freight.modalidadeExecucao = freight.veiculoFrotaId
      ? 'FROTA_PROPRIA'
      : 'TRANSPORTADOR_TERCEIRIZADO';
  }
  if (freight.placaVeiculo || freight.motoristaCpf || freight.motoristaNome) {
    freight.datasOperacionaisResumo = cachedOperationalDatesSummary(freight);
  }
  const canSeeCommercialValue =
    (user.accessLevel !== 'ADMINISTRADOR' && canAccessComercialFreights(user)) ||
    canViewFinancialValuesAndStats(user);
  const canSeeContractedValue =
    (user.accessLevel !== 'ADMINISTRADOR' &&
      (canAccessComercialFreights(user) || canAccessExpedicaoFreights(user))) ||
    canViewFinancialValuesAndStats(user);

  if (isSharedAvailableQueueItem && user.accessLevel === 'FUNCIONARIO' && !canViewFreightTeam(user)) {
    return {
      id: freight.id,
      protocol: freight.protocol,
      empresaMarca: freight.empresaMarca,
      unidadeOperacional: freight.unidadeOperacional,
      origemComercial: freight.origemComercial,
      modalidadeExecucao: freight.modalidadeExecucao,
      cteControle: freight.cteControle,
      cliente: freight.cliente,
      origemCidadeUf: freight.origemCidadeUf,
      enderecoColeta: freight.enderecoColeta,
      destinoCidadeUf: freight.destinoCidadeUf,
      enderecoEntrega: freight.enderecoEntrega,
      tipoCarga: freight.tipoCarga,
      pesoKg: freight.pesoKg,
      volumes: freight.volumes,
      veiculoNecessario: freight.veiculoNecessario,
      dataColetaIso: freight.dataColetaIso,
      janelaColetaInicio: freight.janelaColetaInicio,
      janelaColetaFim: freight.janelaColetaFim,
      dataEntregaPrevistaIso: freight.dataEntregaPrevistaIso,
      janelaEntregaInicio: freight.janelaEntregaInicio,
      janelaEntregaFim: freight.janelaEntregaFim,
      comercialResponsavelId: freight.comercialResponsavelId,
      comercialResponsavelNome: freight.comercialResponsavelNome,
      expedicaoResponsavelId: null,
      expedicaoResponsavelNome: null,
      monitoramentoResponsavelId: null,
      monitoramentoResponsavelNome: null,
      valorContratadoCentavos: canSeeContractedValue
        ? freight.valorContratadoCentavos
        : (undefined as any),
      ...(canSeeContractedValue ? {} : { valorOculto: true }),
      condicoesComerciais: '',
      condicoesOperacionais: freight.condicoesOperacionais,
      camposPendentesExpedicao: freight.camposPendentesExpedicao,
      devolvidoParaCorrecao: freight.devolvidoParaCorrecao,
      requerReconfirmacaoOperacional: freight.requerReconfirmacaoOperacional,
      comprovanteEntregaConferido: false,
      situacaoComercial: freight.situacaoComercial,
      situacaoOperacional: freight.situacaoOperacional,
      situacaoMonitoramento: freight.situacaoMonitoramento || 'NAO_LIBERADO',
      situacaoFinanceira: freight.situacaoFinanceira,
      checklistFechamento: freight.checklistFechamento,
      anexosCount: freight.anexosCount,
      comentariosCount: freight.comentariosCount,
      ocorrenciasAbertasCount: freight.ocorrenciasAbertasCount,
      ocorrenciasImpeditivasCount: freight.ocorrenciasImpeditivasCount,
      checklistConcluidosCount: freight.checklistConcluidosCount,
      autorId: freight.autorId,
      autorNome: freight.autorNome,
      createdAtIso: freight.createdAtIso,
      createdAtFormatted: freight.createdAtFormatted,
      updatedAtIso: freight.updatedAtIso,
      updatedAtFormatted: freight.updatedAtFormatted,
      revision: freight.revision,
    };
  }

  const copy: UnifiedFreightRecord = { ...freight };
  if (!canSeeCommercialValue) {
    delete copy.valorCobradoClienteCentavos;
    delete copy.margemIndice;
    delete copy.margemNivel;
  }
  if (!canSeeContractedValue) {
    delete (copy as any).valorContratadoCentavos;
    copy.valorOculto = true;
  }
  return copy;
}

// Check if authenticated user can read a specific freight record
export function canUserAccessFreightRecord(
  freight: UnifiedFreightRecord,
  user: Employee
): boolean {
  if (!user || user.approvalStatus !== 'APROVADO' || !user.active) return false;
  if (user.accessLevel === 'ADMINISTRADOR' || user.accessLevel === 'DIRETORIA') return true;

  const hasComercial = canAccessComercialFreights(user);
  const hasExpedicao = canAccessExpedicaoFreights(user);
  const hasMonitoramento = canAccessMonitoramentoFreights(user);
  const hasTeam = canViewFreightTeam(user);
  if (user.accessProfile === 'FINANCEIRO') return true;
  // Emissão de Documentos: vê e anexa documentos dos fretes que estão (ou passaram) pela fila dela
  if (freight.emissaoDocumentos && canOperateEmission(user)) return true;

  if (!hasComercial && !hasExpedicao && !hasMonitoramento) return false;

  if (hasComercial) {
    if (freight.comercialResponsavelId === user.id || hasTeam) return true;
  }
  if (hasExpedicao) {
    if (freight.expedicaoResponsavelId === user.id || hasTeam) return true;

    if (
      freight.expedicaoResponsavelId === null &&
      freight.situacaoOperacional === 'DISPONIVEL_FILA'
    ) {
      return true;
    }
  }
  if (hasMonitoramento) {
    if (freight.monitoramentoResponsavelId === user.id || hasTeam) return true;

  }

  return false;
}

function appendHistoryEntry(
  sub: FreightSubDocument,
  params: {
    actorId: string;
    actorName: string;
    actorSector: string;
    eventType: FreightHistoryEventType;
    summary: string;
    horarioRealEvento?: string;
    reason?: string;
    previousResponsibleName?: string;
    newResponsibleName?: string;
  }
): UnifiedFreightHistoryEntry {
  const sp = formatSaoPauloDateTime();
  const entry: UnifiedFreightHistoryEntry = {
    id: `fhist-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    freightId: sub.freightId,
    timestampIso: sp.iso,
    timestampFormatted: sp.formatted,
    timeShort: sp.timeShort,
    horarioRealEvento: params.horarioRealEvento,
    actorId: params.actorId,
    actorName: params.actorName,
    actorSector: params.actorSector,
    eventType: params.eventType,
    summary: params.summary,
    reason: params.reason,
    previousResponsibleName: params.previousResponsibleName,
    newResponsibleName: params.newResponsibleName,
  };
  sub.historico.unshift(entry);
  return entry;
}

let activeMarginAuditLogger:
  | ((actorId: string, actorName: string, actorRole: any, action: string, details: string, ip?: string) => void)
  | null = null;

/**
 * Recalcula o índice de margem do frete e, quando o nível muda, avisa o vendedor responsável
 * e o Financeiro (só em amarelo/vermelho) e registra na auditoria. Apenas alerta: não bloqueia nada.
 * O índice não vai para o histórico do frete, que Expedição e Monitoramento também leem.
 */
function evaluateFreightMarginAlert(freight: UnifiedFreightRecord, actor?: Employee, ip?: string): void {
  const margin = computeFreightMargin(freight.valorCobradoClienteCentavos, freight.valorContratadoCentavos);
  const prevLevel = freight.margemNivel;
  if (!margin) {
    freight.margemIndice = undefined;
    freight.margemNivel = undefined;
    return;
  }
  freight.margemIndice = margin.indice;
  freight.margemNivel = margin.nivel;
  if (prevLevel === margin.nivel) return;
  if (!prevLevel && margin.nivel === 'VERDE') return;

  const indiceLabel = formatMargemIndice(margin.indice);
  const minLabel = String(MARGEM_INDICE_MINIMO).replace('.', ',');
  const critLabel = String(MARGEM_INDICE_CRITICO).replace('.', ',');
  const levelLabel =
    margin.nivel === 'VERMELHO' ? 'VERMELHO' : margin.nivel === 'AMARELO' ? 'AMARELO' : 'normalizada (verde)';

  activeMarginAuditLogger?.(
    actor?.id || 'sistema',
    actor?.name || 'Sistema',
    (actor?.accessLevel as any) || 'ANONIMO',
    margin.nivel === 'VERDE' ? 'MARGEM_FRETE_NORMALIZADA' : 'MARGEM_FRETE_ALERTA',
    `Margem do frete ${freight.protocol} (${freight.cliente}) ${prevLevel ? `mudou de ${prevLevel} para` : 'entrou em'} ${levelLabel}: índice ${indiceLabel} (mínimo ${minLabel}; crítico ${critLabel}).`,
    ip
  );

  if (margin.nivel === 'VERDE') return;

  const title =
    margin.nivel === 'VERMELHO'
      ? `Margem crítica (vermelho) — Frete ${freight.protocol}`
      : `Margem abaixo do desejado — Frete ${freight.protocol}`;
  const subtitle = `${freight.cliente} • Frete empresa ÷ frete motorista = ${indiceLabel} (mínimo ${minLabel}${margin.nivel === 'VERMELHO' ? `; crítico abaixo de ${critLabel}` : ''}). Apenas alerta: o frete segue normalmente.`;
  const dotColor = margin.nivel === 'VERMELHO' ? 'red' : 'yellow';
  const dedupe = `margem:${freight.id}:${margin.nivel}:${freight.valorCobradoClienteCentavos}:${freight.valorContratadoCentavos}`;

  if (freight.comercialResponsavelId) {
    pushFreightNotification({
      recipientId: freight.comercialResponsavelId,
      title,
      subtitle,
      dotColor,
      targetSection: 'fretes_comercial',
      targetId: freight.id,
      dedupeKey: dedupe,
    });
  }
  for (const u of activeGetAllServerUsers()) {
    if (!u || u.active === false || u.approvalStatus !== 'APROVADO') continue;
    if (String(u.accessProfile || '').toUpperCase() !== 'FINANCEIRO') continue;
    if (u.id === freight.comercialResponsavelId) continue;
    pushFreightNotification({
      recipientId: u.id,
      title,
      subtitle,
      dotColor,
      targetSection: 'financeiro',
      targetId: freight.id,
      dedupeKey: dedupe,
    });
  }
}

// Contexto entregue aos módulos de rotas de fretes em src/server/routes/ (divisão do motor, nov/2026).
export function buildFreightRouteContext(locals: {
  requireApprovedSession: any;
  getAllServerUsers: () => Employee[];
  appendServerAuditLog: (actorId: string, actorName: string, actorRole: UserRole | 'ANONIMO', action: string, details: string, ip?: string) => void;
  checkIdempotency: (req: any, res: Response, userId: string) => string | null;
  storeIdempotentResponse: (compositeKey: string | null, status: number, body: unknown) => void;
}) {
  return {
    ...locals,
    COMPANY_OFFICIAL_PROFILES,
    FREIGHTS_STORE_DIR,
    FREIGHT_ATTACHMENTS_DIR,
    activeFreightLocks,
    allocateNextOrderNumber,
    allocateNextProtocol,
    appendHistoryEntry,
    canUserAccessFreightRecord,
    computePendingForExpedicao,
    ensureDirectories,
    evaluateFreightMarginAlert,
    freightDeleteListeners,
    freightStorageRepo,
    freightSubDocs,
    freightsIndex,
    getOrCreateSubDoc,
    isDeliveryProofAttachment,
    loadSubDoc,
    persistFreightAndSubDoc,
    propagateCustomerDataAcrossMatchingFreights,
    protocolToFreightIdIndex,
    pushFreightNotification,
    sanitizeFreightForUser,
    saveNotifications,
    syncFinancialDeadlineNotifications,
    syncFinancialDeadlineNotificationsThrottled,
    syncSubDocCounters,
    validateAttachmentFileBuffer,
    getFreightsDataVersion,
    bumpFreightsDataVersion,
    getServerNotifications: () => serverNotifications,
    setServerNotifications: (list: ServerNotificationRecord[]) => {
      serverNotifications = list;
    },
  };
}

export function registerUnifiedFreightRoutes(
  app: Express,
  requireApprovedSession: any,
  getAllServerUsers: () => Employee[],
  appendServerAuditLog: (
    actorId: string,
    actorName: string,
    actorRole: UserRole | 'ANONIMO',
    action: string,
    details: string,
    ip?: string
  ) => void
): void {
  activeGetAllServerUsers = getAllServerUsers;
  activeMarginAuditLogger = appendServerAuditLog;
  loadOrSeedUnifiedFreights();
  const idemFile = path.join(FREIGHTS_STORE_DIR, '_idempotency.json');
  if (fs.existsSync(idemFile)) {
    for (const [key,value] of Object.entries(JSON.parse(fs.readFileSync(idemFile,'utf8')))) idempotencyCache.set(key,value as any);
  }

  // Helper to check idempotency key per user
  function checkIdempotency(req: any, res: Response, userId: string): string | null {
    const rawKey =
      (req.headers['x-idempotency-key'] as string | undefined) ||
      (req.body && typeof req.body.idempotencyKey === 'string' ? req.body.idempotencyKey : '') ||
      `auto-${Date.now()}-${Math.random()}`;
    const compositeKey = `${userId}:${req.method}:${req.path}:${rawKey}`;
    const existing = idempotencyCache.get(compositeKey);
    if (existing) {
      res.status(existing.status).json(existing.body);
      return '__HANDLED__';
    }
    return compositeKey;
  }

  function storeIdempotentResponse(
    compositeKey: string | null,
    status: number,
    body: unknown
  ): void {
    if (!compositeKey || compositeKey === '__HANDLED__') return;
    idempotencyCache.set(compositeKey, {
      timestamp: Date.now(),
      status,
      body,
    });
    writeJsonAtomically(idemFile, Object.fromEntries(idempotencyCache));
    if (idempotencyCache.size > 2000) {
      const oldestKey = idempotencyCache.keys().next().value;
      if (oldestKey) idempotencyCache.delete(oldestKey);
    }
  }

  const freightCtx = buildFreightRouteContext({
    requireApprovedSession,
    getAllServerUsers,
    appendServerAuditLog,
    checkIdempotency,
    storeIdempotentResponse,
  });
  registerFreightNotificationRoutes(app, freightCtx);
  registerFreightQueryRoutes(app, freightCtx);
  registerFreightCommercialRoutes(app, freightCtx);
  registerFreightOperationRoutes(app, freightCtx);
  registerEmissionRoutes(app, freightCtx);
  registerTripRoutes(app, freightCtx);
  registerCteTrackingRoutes(app, freightCtx);
  registerLogisticsCenterRoutes(app, freightCtx);
  registerMonitora2xrRoutes(app, freightCtx);
  registerMonitoraMapRoutes(app, freightCtx);
  registerFreightRecordRoutes(app, freightCtx);
  registerFreightImportRoutes(app, freightCtx);
  registerFreightChatRoutes(app, freightCtx);
  registerPixIssueRoutes(app, freightCtx);
}


let localFreightFilesAtStartup = -1;

/** Fontes para o envio em segundo plano ao banco (fretes e históricos que ainda não estão lá). */
export function getFreightBackfillSources(): import('./databaseBackfill.ts').BackfillSource[] {
  return [
    {
      collection: 'freight',
      listLocalIds: () => Array.from(freightsIndex.keys()),
      loadLocal: (id) => freightsIndex.get(id) || null,
    },
    {
      collection: 'freight_sub',
      listLocalIds: () =>
        Array.from(freightsIndex.keys()).filter((id) => fs.existsSync(getFreightSubDocPath(id))),
      loadLocal: (id) => loadSubDoc(id) || null,
    },
  ];
}

/**
 * Recuperação: se o servidor iniciou SEM fretes no disco local (máquina nova, pasta data/ perdida)
 * e o banco está configurado, restaura fretes (rodovar_fretes) e históricos (rodovar_documents)
 * do banco para o disco, em lotes. Devolve quantos fretes foram restaurados.
 */
export async function restoreFreightsFromDatabaseIfLocalEmpty(): Promise<number> {
  if (localFreightFilesAtStartup !== 0 || !canUseNeonDatabase()) return 0;
  localFreightFilesAtStartup = -1; // roda uma vez só
  let restored = 0;
  let afterId = '';
  for (;;) {
    const page = await loadFreightPayloadsPageFromNeon(afterId, 1000);
    if (page.length === 0) break;
    for (const f of page) {
      afterId = f.id > afterId ? f.id : afterId;
      normalizeLegacyFreightRecord(f);
      freightsIndex.set(f.id, f);
      if (f.protocol) protocolToFreightIdIndex.set(String(f.protocol).trim().toUpperCase(), f.id);
      writeJsonAtomically(getFreightDocPath(f.id), f);
      const num = parseInt(String(f.protocol || '').replace(/\D/g, ''), 10);
      if (!isNaN(num) && num >= nextProtocolNumber) nextProtocolNumber = num + 1;
      restored++;
    }
    afterId = page[page.length - 1].id;
    await new Promise((r) => setImmediate(r));
  }
  if (restored === 0) return 0;
  let subAfter = '';
  for (;;) {
    const page = await loadDocumentRowsPageFromNeon('freight_sub', subAfter, 1000);
    if (page.length === 0) break;
    for (const row of page) {
      if (row.payload && typeof row.payload === 'object') {
        writeJsonAtomically(getFreightSubDocPath(row.id), { ...row.payload, freightId: row.id });
      }
    }
    subAfter = page[page.length - 1].id;
    await new Promise((r) => setImmediate(r));
  }
  freightSubDocs.clear();
  seededFromDefaultsOnly = false;
  saveSequence(true);
  bumpFreightsDataVersion();
  console.log(`Recuperação: ${restored} fretes restaurados do banco para o disco local.`);
  return restored;
}

/**
 * GPS do motorista (link aceito): grava a posição atual no cadastro do frete, que aparece no
 * Monitoramento e na página do cliente. A primeira posição (aceite) fica no histórico.
 * Não muda a revisão do frete, para não travar quem está editando o frete na mesma hora.
 */
export function applyDriverGpsLocation(freightId: string, info: { texto: string; aceite: boolean; aparelho?: string }): boolean {
  const freight = freightsIndex.get(freightId);
  const texto = String(info.texto || '').trim().slice(0, 200);
  if (!freight || !texto) return false;
  const sp = formatSaoPauloDateTime();
  freight.ultimaLocalizacaoInformada = texto;
  freight.ultimaLocalizacaoAtualizadaEm = sp.formatted;
  freight.ultimaLocalizacaoAtualizadaPor = 'GPS do motorista';
  freight.updatedAtIso = sp.iso;
  freight.updatedAtFormatted = sp.formatted;
  const sub = loadSubDoc(freightId) || undefined;
  if (info.aceite && sub) {
    appendHistoryEntry(sub, {
      actorId: 'gps-motorista',
      actorName: freight.motoristaNome || 'Motorista',
      actorSector: 'Motorista',
      eventType: 'REGISTRO_LOCALIZACAO',
      summary: `Motorista autorizou o rastreamento pelo link${info.aparelho ? ` (${info.aparelho})` : ''}. Localização atual: ${texto}.`,
    });
  }
  persistFreightAndSubDoc(freight, sub);
  return true;
}

export function getUnifiedFreightsSnapshot() { return Array.from(freightsIndex.values()); }
/** Anexos, ocorrências e histórico de um frete (somente leitura, para a página Clientes). */
export function getFreightSubDocSnapshot(freightId: string): FreightSubDocument | undefined { return loadSubDoc(freightId); }
/** Caminho no disco de um anexo de frete. */
export function freightAttachmentDiskPath(storageName: string): string { return path.join(FREIGHT_ATTACHMENTS_DIR, path.basename(storageName)); }
/** É canhoto/comprovante de entrega? */
export function isFreightDeliveryProof(att: UnifiedFreightAttachment): boolean { return isDeliveryProofAttachment(att); }
