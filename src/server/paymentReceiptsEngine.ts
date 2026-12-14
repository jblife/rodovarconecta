import { PAYMENT_PART_SEPARATOR, projectFinancialRecords } from './financialProjection.ts';
import {
  subscribeUnifiedFinance,
  subscribeUnifiedFinanceDelete,
  unifiedFinanceFreights,
  formatSaoPauloDateTime,
  syncPaymentReceiptToUnifiedFreight,
  getDeliveryProofGate,
} from './unifiedFreightEngine.ts';
import type { Express, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  Employee,
  FreightDocumentFile,
  FreightRecord,
  PaymentAuditEventType,
  PaymentAuditHistoryEntry,
  PaymentInstallmentType,
  PaymentIntentRecord,
  PaymentReceiptOrigin,
  PaymentReceiptRecord,
  PaymentVerificationStatus,
  UserRole,
} from '../types/index.ts';
import { INITIAL_FREIGHTS, formatFileSize } from '../lib/freightDatabase.ts';
import {
  canAccessFinanceiroFreights,
  canConfirmFreightPayment,
  canViewFinancialValuesAndStats,
  canViewFinanceiroPageValues,
  canViewPendingPaymentsCount,
} from '../lib/permissions.ts';
import { resolveDataRoot } from './dataRoot.ts';
import {
  persistStateSnapshotToNeon,
  persistPaymentReceiptToNeon,
  persistSystemAssetToNeon,
  getSystemAssetFromNeon,
  flushPendingNeonWrites,
  persistDocumentRowToNeon,
  deleteDocumentRowFromNeon,
  loadDocumentRowsPageFromNeon,
  canUseNeonDatabase,
} from '../../neon.ts';
import { scheduleJsonFileWrite } from './localJsonWriter.ts';

const ROOT_DIR = resolveDataRoot();
const PAYMENT_STORE_DIR = path.join(ROOT_DIR, 'data', 'payment-store');
const PAYMENT_RECEIPTS_DIR = path.join(ROOT_DIR, 'data', 'payment-receipts');

const FREIGHTS_FILE = path.join(PAYMENT_STORE_DIR, 'freights.json');
const INTENTS_FILE = path.join(PAYMENT_STORE_DIR, 'intents.json');
const RECEIPTS_FILE = path.join(PAYMENT_STORE_DIR, 'receipts.json');
const HISTORY_FILE = path.join(PAYMENT_STORE_DIR, 'history.json');
const STAGED_SHARES_FILE = path.join(PAYMENT_STORE_DIR, 'staged-shares.json');
// Escala (100 mil+ fretes): um arquivo por frete com { freight, receipts, history } daquele frete.
// Cada alteração regrava só o arquivo do frete alterado (antes: arquivos únicos com tudo).
const BY_FREIGHT_DIR = path.join(PAYMENT_STORE_DIR, 'by-freight');
const dirtyPaymentFreightIds = new Set<string>();
function paymentBundlePath(freightId: string): string {
  const safe = String(freightId).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 160);
  const bucket = crypto.createHash('sha1').update(safe).digest('hex').slice(0, 2);
  return path.join(BY_FREIGHT_DIR, bucket, `${safe}.json`);
}
function buildPaymentBundle(
  freightId: string,
  bulk?: { freightById: Map<string, FreightRecord>; receiptsByFreight: Map<string, any[]>; historyByFreight: Map<string, any[]> }
) {
  if (bulk) {
    return {
      freight: bulk.freightById.get(freightId) || null,
      receipts: bulk.receiptsByFreight.get(freightId) || [],
      history: bulk.historyByFreight.get(freightId) || [],
    };
  }
  return {
    freight: paymentStoreState.freights.find((f) => f.id === freightId) || null,
    receipts: paymentStoreState.receipts.filter((r) => r.freightId === freightId),
    history: paymentStoreState.history.filter((h) => h.freightId === freightId),
  };
}
function buildBulkPaymentMaps() {
  const idx = getPaymentIndexes();
  return {
    freightById: new Map(paymentStoreState.freights.map((f) => [f.id, f] as [string, FreightRecord])),
    receiptsByFreight: idx.receiptsByFreight as Map<string, any[]>,
    historyByFreight: idx.historyByFreight,
  };
}
/** Marca o frete cujos dados de pagamento mudaram (gravado no próximo savePaymentStore). */
function markPaymentDirty(freightId?: string | null): void {
  if (freightId) dirtyPaymentFreightIds.add(String(freightId));
}
function flushDirtyPaymentBundles(): void {
  for (const freightId of dirtyPaymentFreightIds) {
    const file = paymentBundlePath(freightId);
    const bundle = buildPaymentBundle(freightId);
    if (!bundle.freight && bundle.receipts.length === 0 && bundle.history.length === 0) {
      try {
        if (fs.existsSync(file)) fs.unlinkSync(file);
      } catch {}
      void deleteDocumentRowFromNeon('payment_bundle', freightId);
      continue;
    }
    scheduleJsonFileWrite(file, () => buildPaymentBundle(freightId));
    void persistDocumentRowToNeon('payment_bundle', freightId, bundle);
  }
  dirtyPaymentFreightIds.clear();
}

export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024; // 10 MB conforme especificação
export const DEFAULT_INTENT_VALIDITY_MINUTES = 30;

export interface StagedShareTargetRecord {
  id: string;
  createdAtIso: string;
  expiresAtMs: number;
  textOnly: boolean;
  sharedTitle?: string;
  sharedText?: string;
  sharedUrl?: string;
  fileName?: string;
  mimeType?: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes?: number;
  fileBase64?: string;
  errorMessage?: string;
}

interface PaymentStoreState {
  freights: FreightRecord[];
  intents: PaymentIntentRecord[];
  receipts: PaymentReceiptRecord[];
  history: PaymentAuditHistoryEntry[];
  stagedShares: StagedShareTargetRecord[];
}

const paymentStoreState: PaymentStoreState = {
  freights: [],
  intents: [],
  receipts: [],
  history: [],
  stagedShares: [],
};

function ensureDirectories(): void {
  if (!fs.existsSync(PAYMENT_STORE_DIR)) {
    fs.mkdirSync(PAYMENT_STORE_DIR, { recursive: true });
  }
  if (!fs.existsSync(PAYMENT_RECEIPTS_DIR)) {
    fs.mkdirSync(PAYMENT_RECEIPTS_DIR, { recursive: true });
  }
}

function createSamplePdfBuffer(title: string, subtitle: string): Buffer {
  const content = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 595 842] /Contents 5 0 R >> endobj
4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
5 0 obj << /Length 160 >> stream
BT
/F1 16 Tf
50 770 Td
(RODOVAR CONECTA - ${title.replace(/[()\\]/g, '')}) Tj
/F1 12 Tf
0 -28 Td
(${subtitle.replace(/[()\\]/g, '')}) Tj
ET
endstream
endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000229 00000 n 
0000000297 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
510
%%EOF`;
  return Buffer.from(content, 'utf8');
}

export function validatePaymentReceiptBinary(
  buf: Buffer,
  originalFileName?: string
): {
  valid: boolean;
  mimeType?: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  extension?: 'pdf' | 'jpg' | 'png' | 'webp';
  error?: string;
  code?: string;
} {
  if (!buf || buf.length === 0) {
    return {
      valid: false,
      error: 'O arquivo de comprovante enviado está vazio.',
      code: 'EMPTY_FILE',
    };
  }

  if (buf.length > MAX_RECEIPT_BYTES) {
    return {
      valid: false,
      error: 'O arquivo excede o tamanho máximo permitido de 10 MB.',
      code: 'FILE_TOO_LARGE',
    };
  }

  const lowerName = String(originalFileName || '').toLowerCase();
  if (
    lowerName.endsWith('.svg') ||
    lowerName.endsWith('.exe') ||
    lowerName.endsWith('.bat') ||
    lowerName.endsWith('.sh') ||
    lowerName.endsWith('.js') ||
    lowerName.endsWith('.html')
  ) {
    return {
      valid: false,
      error: 'Formato de arquivo não permitido. Envie apenas PDF, JPEG, PNG ou WebP.',
      code: 'INVALID_FILE_TYPE',
    };
  }

  // Check for SVG or HTML/Script disguise in first 512 bytes
  const headText = buf.subarray(0, Math.min(512, buf.length)).toString('utf8').toLowerCase();
  if (headText.includes('<svg') || headText.includes('<script') || headText.includes('<!doctype html')) {
    return {
      valid: false,
      error: 'Conteúdo de arquivo rejeitado por segurança. Envie apenas PDF, JPEG, PNG ou WebP.',
      code: 'INVALID_FILE_TYPE',
    };
  }

  // 1. PDF magic bytes: %PDF- (25 50 44 46 2D)
  if (
    buf.length >= 5 &&
    buf[0] === 0x25 &&
    buf[1] === 0x50 &&
    buf[2] === 0x44 &&
    buf[3] === 0x46 &&
    buf[4] === 0x2d
  ) {
    return {
      valid: true,
      mimeType: 'application/pdf',
      extension: 'pdf',
    };
  }

  // 2. PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return {
      valid: true,
      mimeType: 'image/png',
      extension: 'png',
    };
  }

  // 3. JPEG magic bytes: FF D8 FF
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return {
      valid: true,
      mimeType: 'image/jpeg',
      extension: 'jpg',
    };
  }

  // 4. WebP magic bytes: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return {
      valid: true,
      mimeType: 'image/webp',
      extension: 'webp',
    };
  }

  return {
    valid: false,
    error: 'Tipo real do arquivo inválido. O servidor aceita apenas comprovantes em PDF, JPEG, PNG ou WebP.',
    code: 'INVALID_FILE_TYPE',
  };
}

export function hydratePaymentReceiptsFromPayload(payload: any): void {
  if (!payload || typeof payload !== 'object') return;
  // Cópia antiga (schema 1, com tudo): só usada se este servidor ainda não tem pagamentos locais.
  const localIsEmpty =
    paymentStoreState.freights.length === 0 && paymentStoreState.receipts.length === 0;
  if (payload.schema !== 2 && localIsEmpty) {
    if (Array.isArray(payload.freights)) paymentStoreState.freights = payload.freights;
    if (Array.isArray(payload.receipts)) paymentStoreState.receipts = payload.receipts;
    if (Array.isArray(payload.history)) paymentStoreState.history = payload.history;
    const ids = new Set<string>();
    for (const f of paymentStoreState.freights) ids.add(f.id);
    for (const r of paymentStoreState.receipts) if (r.freightId) ids.add(r.freightId);
    const bulk = buildBulkPaymentMaps();
    for (const id of ids) {
      const file = paymentBundlePath(id);
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const bundle = buildPaymentBundle(id, bulk);
        fs.writeFileSync(file, JSON.stringify(bundle));
        void persistDocumentRowToNeon('payment_bundle', id, bundle);
      } catch {}
    }
  }
  if (Array.isArray(payload.intents)) {
    paymentStoreState.intents = payload.intents;
  }
  if (Array.isArray(payload.stagedShares)) {
    paymentStoreState.stagedShares = payload.stagedShares;
  }
}

function savePaymentStore(skipNeon = false): void {
  try {
    flushDirtyPaymentBundles();
    scheduleJsonFileWrite(INTENTS_FILE, () => paymentStoreState.intents);
    scheduleJsonFileWrite(STAGED_SHARES_FILE, () => paymentStoreState.stagedShares);
  } catch (err) {
    console.warn('paymentReceiptsEngine local save notice:', (err as Error).message);
  }
  if (!skipNeon) {
    // Escala: a cópia geral leva só intenções e compartilhamentos temporários (pequenos).
    // Registros, comprovantes e histórico de cada frete vão para rodovar_documents ('payment_bundle').
    void persistStateSnapshotToNeon('rodovar-payments-state', {
      schema: 2,
      intents: paymentStoreState.intents,
      stagedShares: paymentStoreState.stagedShares,
    });
  }
}

async function savePaymentStoreAsync(): Promise<void> {
  savePaymentStore(false);
  await flushPendingNeonWrites();
}

// Índice de comprovantes/histórico por frete (refeito só quando as listas mudam)
let paymentIndexCache: {
  receiptsRef: unknown;
  receiptsLen: number;
  historyRef: unknown;
  historyLen: number;
  receiptsByFreight: Map<string, PaymentReceiptRecord[]>;
  historyByFreight: Map<string, any[]>;
} | null = null;
function getPaymentIndexes() {
  const st = paymentStoreState;
  if (
    paymentIndexCache &&
    paymentIndexCache.receiptsRef === st.receipts &&
    paymentIndexCache.receiptsLen === st.receipts.length &&
    paymentIndexCache.historyRef === st.history &&
    paymentIndexCache.historyLen === st.history.length
  ) {
    return paymentIndexCache;
  }
  const receiptsByFreight = new Map<string, PaymentReceiptRecord[]>();
  for (const r of st.receipts) {
    const list = receiptsByFreight.get(r.freightId);
    if (list) list.push(r);
    else receiptsByFreight.set(r.freightId, [r]);
  }
  const historyByFreight = new Map<string, any[]>();
  for (const h of st.history as any[]) {
    const list = historyByFreight.get(h.freightId);
    if (list) list.push(h);
    else historyByFreight.set(h.freightId, [h]);
  }
  paymentIndexCache = {
    receiptsRef: st.receipts,
    receiptsLen: st.receipts.length,
    historyRef: st.history,
    historyLen: st.history.length,
    receiptsByFreight,
    historyByFreight,
  };
  return paymentIndexCache;
}

function enrichFreightWithReceipts(freight: FreightRecord): FreightRecord {
  const indexes = getPaymentIndexes();
  const freightReceipts = indexes.receiptsByFreight.get(freight.id) || [];
  const freightHistory = indexes.historyByFreight.get(freight.id) || [];

  // Latest active receipt for each installment
  const latestAdiantamento = freightReceipts.find((r) => r.installmentType === 'ADIANTAMENTO');
  const latestSaldo = freightReceipts.find((r) => r.installmentType === 'SALDO');

  const adiantamentoVerificacaoStatus: PaymentVerificationStatus =
    freight.adiantamentoPago
      ? 'PAGAMENTO_CONFIRMADO'
      : latestAdiantamento
        ? latestAdiantamento.verificationStatus
        : freight.adiantamentoVerificacaoStatus || 'SEM_COMPROVANTE';

  const saldoVerificacaoStatus: PaymentVerificationStatus =
    freight.saldoPago
      ? 'PAGAMENTO_CONFIRMADO'
      : latestSaldo
        ? latestSaldo.verificationStatus
        : freight.saldoVerificacaoStatus || 'SEM_COMPROVANTE';

  const docs = { ...freight.docs };
  if (latestAdiantamento) {
    docs.comprovanteAdiantamento = {
      id: latestAdiantamento.id,
      type: 'COMPROVANTE_ADIANTAMENTO',
      label: 'Comprovante de Adiantamento',
      fileName: latestAdiantamento.originalFileName,
      mimeType: latestAdiantamento.mimeType,
      sizeLabel: latestAdiantamento.sizeLabel,
      uploadedAt: latestAdiantamento.serverCreatedAtFormatted,
      uploadedBy: latestAdiantamento.uploadedByUserName,
      dataUrl: latestAdiantamento.downloadUrl,
    };
  }
  if (latestSaldo) {
    docs.comprovanteSaldo = {
      id: latestSaldo.id,
      type: 'COMPROVANTE_SALDO',
      label: 'Comprovante de Saldo',
      fileName: latestSaldo.originalFileName,
      mimeType: latestSaldo.mimeType,
      sizeLabel: latestSaldo.sizeLabel,
      uploadedAt: latestSaldo.serverCreatedAtFormatted,
      uploadedBy: latestSaldo.uploadedByUserName,
      dataUrl: latestSaldo.downloadUrl,
    };
  }

  return {
    ...freight,
    docs,
    adiantamentoVerificacaoStatus,
    adiantamentoComprovanteId: latestAdiantamento?.id || freight.adiantamentoComprovanteId,
    saldoVerificacaoStatus,
    saldoComprovanteId: latestSaldo?.id || freight.saldoComprovanteId,
    comprovantesList: freightReceipts,
    historicoPagamentos: freightHistory,
    // Situação da trava do saldo (canhoto conferido), para a tela avisar antes de tentar pagar
    saldoBloqueio: freight.saldoPago ? null : checkSaldoReleaseGate(freight),
  };
}

function redactReceiptForUser(r: PaymentReceiptRecord, user: Employee): PaymentReceiptRecord {
  if (canViewFinanceiroPageValues(user)) return r;
  return {
    ...r,
    expectedAmountBRL: null as any,
    expectedAmountCentavos: null as any,
  };
}

function redactIntentForUser(i: PaymentIntentRecord, user: Employee): PaymentIntentRecord {
  if (canViewFinanceiroPageValues(user)) return i;
  return {
    ...i,
    expectedAmountBRL: null as any,
    expectedAmountCentavos: null as any,
    chavePix: i.chavePix ? '••••••••' : '',
  };
}

function redactHistoryForUser(h: PaymentAuditHistoryEntry, user: Employee): PaymentAuditHistoryEntry {
  if (canViewFinanceiroPageValues(user)) return h;
  return {
    ...h,
    amountBRL: null as any,
    summary: String(h.summary || '').replace(/R\$\s?[\d.,]+/g, 'R$ ••••••'),
  };
}

function redactFreightFinancialsForUser(freight: FreightRecord, user: Employee): FreightRecord {
  if (canViewFinanceiroPageValues(user)) return freight;
  return {
    ...freight,
    valorTotal: null as any,
    valorAdiantamento: null as any,
    valorSaldo: null as any,
    valorFreteEmpresa: null as any,
    valorFreteMotorista: null as any,
    chavePix: freight.chavePix ? '••••••••' : '',
    comprovantesList: Array.isArray(freight.comprovantesList)
      ? freight.comprovantesList.map((r) => redactReceiptForUser(r, user))
      : freight.comprovantesList,
    historicoPagamentos: Array.isArray(freight.historicoPagamentos)
      ? freight.historicoPagamentos.map((h) => redactHistoryForUser(h, user))
      : freight.historicoPagamentos,
  };
}

function loadPaymentBundlesFromDisk(): boolean {
  if (!fs.existsSync(BY_FREIGHT_DIR)) return false;
  const freights: FreightRecord[] = [];
  const receipts: PaymentReceiptRecord[] = [];
  const history: any[] = [];
  for (const bucket of fs.readdirSync(BY_FREIGHT_DIR)) {
    const dir = path.join(BY_FREIGHT_DIR, bucket);
    let files: string[] = [];
    try {
      files = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of files) {
      if (!name.endsWith('.json')) continue;
      try {
        const bundle = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
        if (bundle?.freight) freights.push(bundle.freight);
        if (Array.isArray(bundle?.receipts)) receipts.push(...bundle.receipts);
        if (Array.isArray(bundle?.history)) history.push(...bundle.history);
      } catch (err) {
        console.error('Pagamentos: arquivo ilegível', name, (err as Error).message);
      }
    }
  }
  const byNewest = (a: any, b: any) =>
    String(b.serverCreatedAtIso || b.timestampIso || b.createdAtIso || '').localeCompare(
      String(a.serverCreatedAtIso || a.timestampIso || a.createdAtIso || '')
    );
  paymentStoreState.freights = freights;
  paymentStoreState.receipts = receipts.sort(byNewest);
  paymentStoreState.history = history.sort(byNewest);
  return true;
}

function loadOrSeedPaymentStore(): void {
  ensureDirectories();

  const loadedFromBundles = loadPaymentBundlesFromDisk();
  let loadedFreights: FreightRecord[] | null = loadedFromBundles ? paymentStoreState.freights : null;
  if (!loadedFromBundles && fs.existsSync(FREIGHTS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(FREIGHTS_FILE, 'utf8'));
      if (Array.isArray(parsed)) {
        loadedFreights = parsed;
      }
    } catch {
      loadedFreights = null;
    }
  }

  if (fs.existsSync(INTENTS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(INTENTS_FILE, 'utf8'));
      if (Array.isArray(parsed)) paymentStoreState.intents = parsed;
    } catch {
      paymentStoreState.intents = [];
    }
  }

  if (!loadedFromBundles && fs.existsSync(RECEIPTS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(RECEIPTS_FILE, 'utf8'));
      if (Array.isArray(parsed)) paymentStoreState.receipts = parsed;
    } catch {
      paymentStoreState.receipts = [];
    }
  }

  if (!loadedFromBundles && fs.existsSync(HISTORY_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
      if (Array.isArray(parsed)) paymentStoreState.history = parsed;
    } catch {
      paymentStoreState.history = [];
    }
  }

  if (fs.existsSync(STAGED_SHARES_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(STAGED_SHARES_FILE, 'utf8'));
      if (Array.isArray(parsed)) paymentStoreState.stagedShares = parsed;
    } catch {
      paymentStoreState.stagedShares = [];
    }
  }

  if (!loadedFreights) {
    paymentStoreState.freights = [];
    savePaymentStore(true);
  } else {
    paymentStoreState.freights = loadedFreights;
  }

  // Migração única: arquivos antigos (tudo junto) -> um arquivo por frete
  if (!loadedFromBundles) {
    const ids = new Set<string>();
    for (const f of paymentStoreState.freights) ids.add(f.id);
    for (const r of paymentStoreState.receipts) if (r.freightId) ids.add(r.freightId);
    for (const h of paymentStoreState.history) if ((h as any).freightId) ids.add((h as any).freightId);
    fs.mkdirSync(BY_FREIGHT_DIR, { recursive: true });
    const bulk = buildBulkPaymentMaps();
    for (const id of ids) {
      const file = paymentBundlePath(id);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(buildPaymentBundle(id, bulk)));
    }
    for (const legacy of [FREIGHTS_FILE, RECEIPTS_FILE, HISTORY_FILE]) {
      try {
        if (fs.existsSync(legacy)) fs.renameSync(legacy, legacy + '.migrado');
      } catch {}
    }
  }
}

function appendPaymentAuditHistory(params: {
  freightId: string;
  freightCode: string;
  installmentType: PaymentInstallmentType;
  eventType: PaymentAuditEventType;
  actorId: string;
  actorName: string;
  actorRole: string;
  summary: string;
  receiptId?: string;
  intentId?: string;
  previousReceiptId?: string;
  amountBRL?: number;
}): PaymentAuditHistoryEntry {
  const sp = formatSaoPauloDateTime();
  const entry: PaymentAuditHistoryEntry = {
    id: `payhist-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    freightId: params.freightId,
    freightCode: params.freightCode,
    installmentType: params.installmentType,
    eventType: params.eventType,
    actorId: params.actorId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    timestampIso: sp.iso,
    timestampFormatted: sp.formatted,
    summary: params.summary,
    receiptId: params.receiptId,
    intentId: params.intentId,
    previousReceiptId: params.previousReceiptId,
    amountBRL: params.amountBRL,
  };
  paymentStoreState.history.unshift(entry);
  markPaymentDirty(params.freightId);
  return entry;
}

function sweepExpiredIntents(): boolean {
  const nowMs = Date.now();
  let mutated = false;
  for (const intent of paymentStoreState.intents) {
    if (intent.status === 'AGUARDANDO_COMPROVANTE') {
      const expMs = Date.parse(intent.expiresAtIso);
      if (!Number.isNaN(expMs) && nowMs >= expMs) {
        intent.status = 'EXPIRADA';
        appendPaymentAuditHistory({
          freightId: intent.freightId,
          freightCode: intent.freightCode,
          installmentType: intent.installmentType,
          eventType: 'INTENCAO_EXPIRADA',
          actorId: intent.responsibleUserId,
          actorName: intent.responsibleUserName,
          actorRole: 'Sistema',
          summary: `Intenção de pagamento (${intent.installmentType === 'ADIANTAMENTO' ? 'Adiantamento' : 'Saldo'}) expirou após ${intent.validityMinutes} min. Associação automática encerrada sem cancelar o frete.`,
          intentId: intent.id,
          amountBRL: intent.expectedAmountBRL,
        });
        mutated = true;
      }
    }
  }
  return mutated;
}

// Parse multipart/form-data buffer without external dependencies
export function parseMultipartFormData(
  bodyBuffer: Buffer,
  contentTypeHeader: string
): {
  fields: Record<string, string>;
  files: Array<{
    fieldName: string;
    fileName: string;
    contentType: string;
    data: Buffer;
  }>;
} {
  const fields: Record<string, string> = {};
  const files: Array<{
    fieldName: string;
    fileName: string;
    contentType: string;
    data: Buffer;
  }> = [];

  const boundaryMatch = contentTypeHeader.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!boundaryMatch) {
    return { fields, files };
  }
  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const delimiter = Buffer.from(`--${boundary}`);
  const crlfDelimiter = Buffer.from(`\r\n--${boundary}`);
  const headerEndMarker = Buffer.from('\r\n\r\n');

  let pos = bodyBuffer.indexOf(delimiter);
  if (pos === -1) return { fields, files };
  pos += delimiter.length;

  while (pos < bodyBuffer.length) {
    // Check for final "--"
    if (bodyBuffer[pos] === 0x2d && bodyBuffer[pos + 1] === 0x2d) {
      break;
    }
    if (bodyBuffer[pos] === 0x0d && bodyBuffer[pos + 1] === 0x0a) {
      pos += 2;
    }

    const nextBoundaryPos = bodyBuffer.indexOf(crlfDelimiter, pos);
    if (nextBoundaryPos === -1) break;

    const partBuffer = bodyBuffer.subarray(pos, nextBoundaryPos);
    const headerEndPos = partBuffer.indexOf(headerEndMarker);
    if (headerEndPos !== -1) {
      const rawHeaders = partBuffer.subarray(0, headerEndPos).toString('utf8');
      const contentBuffer = partBuffer.subarray(headerEndPos + 4);

      const nameMatch = rawHeaders.match(/name="([^"]+)"/i);
      const fileNameMatch = rawHeaders.match(/filename="([^"]*)"/i);
      const ctMatch = rawHeaders.match(/Content-Type:\s*([^\r\n;]+)/i);

      const fieldName = nameMatch ? nameMatch[1] : 'file';
      if (fileNameMatch && fileNameMatch[1] !== '') {
        files.push({
          fieldName,
          fileName: fileNameMatch[1],
          contentType: ctMatch ? ctMatch[1].trim() : 'application/octet-stream',
          data: Buffer.from(contentBuffer),
        });
      } else {
        fields[fieldName] = contentBuffer.toString('utf8').trim();
      }
    }

    pos = nextBoundaryPos + crlfDelimiter.length;
  }

  return { fields, files };
}

function readRawRequestBody(req: Request, maxBytes: number): Promise<Buffer> {
  const anyReq = req as any;
  if (Buffer.isBuffer(anyReq.rawBody)) {
    if (anyReq.rawBody.length > maxBytes) {
      return Promise.reject(new Error('PAYLOAD_TOO_LARGE'));
    }
    return Promise.resolve(anyReq.rawBody);
  }
  if (Buffer.isBuffer(anyReq.body)) {
    if (anyReq.body.length > maxBytes) {
      return Promise.reject(new Error('PAYLOAD_TOO_LARGE'));
    }
    return Promise.resolve(anyReq.body);
  }
  if (typeof anyReq.body === 'string') {
    const buf = Buffer.from(anyReq.body, 'utf8');
    if (buf.length > maxBytes) {
      return Promise.reject(new Error('PAYLOAD_TOO_LARGE'));
    }
    return Promise.resolve(buf);
  }
  if (anyReq.readableEnded) {
    return Promise.resolve(Buffer.alloc(0));
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', (err) => reject(err));
  });
}

/**
 * Trava do saldo: o saldo só pode ser preparado, ter comprovante enviado ou ser confirmado
 * depois que a entrega estiver comprovada com o canhoto CONFERIDO.
 * Retorna null quando liberado, ou o erro a devolver ao cliente.
 */
function checkSaldoReleaseGate(
  freight: FreightRecord,
  extraDocs?: Partial<FreightRecord['docs']>
): { error: string; code: string } | null {
  if (!(Number(freight.valorSaldo) > 0)) return null;
  // Canhoto recebido pelo WhatsApp e confirmado pelo Financeiro: saldo liberado
  if (freight.canhotoWhatsappEm) return null;
  // Pagamento separado de uma parada usa o canhoto do frete de origem
  const gate = getDeliveryProofGate(freight.pagamentoPaiId || freight.id);
  if (gate.known) {
    if (gate.verified) return null;
    return gate.hasUnverified
      ? {
          error: `Saldo bloqueado no frete ${freight.code}: o canhoto de entrega foi anexado, mas ainda não foi conferido. Confira o canhoto antes de pagar o saldo.`,
          code: 'SALDO_BLOCKED_UNVERIFIED_DELIVERY_PROOF',
        }
      : {
          error: `Saldo bloqueado no frete ${freight.code}: a entrega ainda não foi comprovada. Anexe e confira o canhoto de entrega antes de pagar o saldo.`,
          code: 'SALDO_BLOCKED_MISSING_DELIVERY_PROOF',
        };
  }
  // Registro existente só no Financeiro (sem frete no módulo de Fretes): exige entrega confirmada com canhoto anexado.
  const hasCanhoto = Boolean(extraDocs?.comprovanteEntrega || freight.docs?.comprovanteEntrega);
  if (freight.entregaConfirmada && hasCanhoto) return null;
  return {
    error: `Saldo bloqueado no frete ${freight.code}: confirme a entrega anexando o canhoto antes de pagar o saldo.`,
    code: 'SALDO_BLOCKED_MISSING_DELIVERY_PROOF',
  };
}

/**
 * Recuperação: sem pagamentos no disco local e com banco configurado, restaura os arquivos por
 * frete a partir de rodovar_documents ('payment_bundle'), em lotes.
 */
export async function restorePaymentsFromDatabaseIfLocalEmpty(): Promise<number> {
  if (!canUseNeonDatabase()) return 0;
  const hasLocal =
    paymentStoreState.freights.length > 0 ||
    paymentStoreState.receipts.length > 0 ||
    (fs.existsSync(BY_FREIGHT_DIR) && fs.readdirSync(BY_FREIGHT_DIR).length > 0);
  if (hasLocal) return 0;
  let restored = 0;
  let afterId = '';
  for (;;) {
    const page = await loadDocumentRowsPageFromNeon('payment_bundle', afterId, 1000);
    if (page.length === 0) break;
    for (const row of page) {
      const b = row.payload || {};
      if (b.freight) paymentStoreState.freights.push(b.freight);
      if (Array.isArray(b.receipts)) paymentStoreState.receipts.push(...b.receipts);
      if (Array.isArray(b.history)) paymentStoreState.history.push(...b.history);
      const file = paymentBundlePath(row.id);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(b));
      restored++;
    }
    afterId = page[page.length - 1].id;
    await new Promise((r) => setImmediate(r));
  }
  if (restored > 0) console.log(`Recuperação: pagamentos de ${restored} fretes restaurados do banco.`);
  return restored;
}

/** Fonte para o envio em segundo plano ao banco (pagamentos por frete que ainda não estão lá). */
export function getPaymentBackfillSources(): import('./databaseBackfill.ts').BackfillSource[] {
  return [
    {
      collection: 'payment_bundle',
      listLocalIds: () => {
        const ids: string[] = [];
        if (!fs.existsSync(BY_FREIGHT_DIR)) return ids;
        for (const bucket of fs.readdirSync(BY_FREIGHT_DIR)) {
          try {
            for (const name of fs.readdirSync(path.join(BY_FREIGHT_DIR, bucket))) {
              if (name.endsWith('.json')) ids.push(name.slice(0, -5));
            }
          } catch {}
        }
        return ids;
      },
      loadLocal: (id) => {
        try {
          return JSON.parse(fs.readFileSync(paymentBundlePath(id), 'utf8'));
        } catch {
          return null;
        }
      },
    },
  ];
}

let resyncAllPaymentProjectionsImpl: (() => void) | null = null;
/** Recalcula, em lote, os registros financeiros a partir dos fretes (usado após restaurar fretes). */
export function resyncAllPaymentProjections(): void {
  resyncAllPaymentProjectionsImpl?.();
}

export function registerPaymentReceiptRoutes(
  app: Express,
  requireApprovedSession: any,
  appendServerAuditLog: (
    actorId: string,
    actorName: string,
    actorRole: UserRole | 'ANONIMO',
    action: string,
    details: string,
    ip?: string
  ) => void
): void {
  loadOrSeedPaymentStore();
  const syncUnified=(freight:any, skipNeon = false, indexById?: Map<string, number>, deferSave = false): boolean=>{
    let index: number;
    if (indexById) {
      const known = indexById.get(freight.id);
      index = known !== undefined && paymentStoreState.freights[known]?.id === freight.id ? known : -1;
    } else {
      index = paymentStoreState.freights.findIndex(f=>f.id===freight.id);
    }
    // Registros do frete: o principal e, quando o Comercial escolheu pagar separado, um por parada adicional
    const prefix = `${freight.id}${PAYMENT_PART_SEPARATOR}`;
    const partIdx = new Map<string, number>();
    paymentStoreState.freights.forEach((r, i) => { if (r.id.startsWith(prefix)) partIdx.set(r.id, i); });
    const findIdx = (id: string) => (id === freight.id ? index : partIdx.get(id) ?? -1);
    const records = projectFinancialRecords(freight, (id) => { const i = findIdx(id); return i >= 0 ? paymentStoreState.freights[i] : undefined; });
    if (!records.length) return false;
    let changed = false;
    for (const projected of records) {
      const i = findIdx(projected.id);
      if (i >= 0 && JSON.stringify(projected) === JSON.stringify(paymentStoreState.freights[i])) continue;
      if (i < 0) {
        paymentStoreState.freights.push(projected);
        if (projected.id === freight.id) indexById?.set(projected.id, paymentStoreState.freights.length - 1);
      } else paymentStoreState.freights[i] = projected;
      markPaymentDirty(projected.id);
      changed = true;
    }
    // Parada que voltou a ser paga junto: some do Financeiro (se ainda não teve pagamento)
    const keep = new Set(records.map((r) => r.id));
    const stale = [...partIdx.keys()].filter((id) => !keep.has(id));
    if (stale.length) {
      const drop = new Set(stale.filter((id) => { const r = paymentStoreState.freights[partIdx.get(id)!]; return r && !r.adiantamentoPago && !r.saldoPago && !(r.comprovantesList || []).length; }));
      if (drop.size) {
        paymentStoreState.freights = paymentStoreState.freights.filter((r) => !drop.has(r.id));
        drop.forEach((id) => markPaymentDirty(id));
        if (indexById) { indexById.clear(); paymentStoreState.freights.forEach((r, i) => indexById.set(r.id, i)); }
        changed = true;
      }
    }
    if (!changed) return false;
    if(!deferSave) savePaymentStore(skipNeon);
    return true;
  };
  const deleteFinancialFreightRecords = (freightId: string, skipSave = false): boolean => {
    const hadFreight = paymentStoreState.freights.some((f) => f.id === freightId || f.pagamentoPaiId === freightId);
    const removedReceipts = paymentStoreState.receipts.filter((r) => r.freightId === freightId);
    const hadRelated =
      hadFreight ||
      removedReceipts.length > 0 ||
      paymentStoreState.intents.some((i) => i.freightId === freightId) ||
      paymentStoreState.history.some((h) => h.freightId === freightId);

    if (!hadRelated) return false;

    for (const receipt of removedReceipts) {
      if (receipt.storageFileName) {
        try {
          const absPath = path.join(PAYMENT_RECEIPTS_DIR, path.basename(receipt.storageFileName));
          if (fs.existsSync(absPath)) fs.unlinkSync(absPath);
        } catch {}
      }
    }

    paymentStoreState.freights = paymentStoreState.freights.filter((f) => f.id !== freightId && f.pagamentoPaiId !== freightId);
    paymentStoreState.intents = paymentStoreState.intents.filter((i) => i.freightId !== freightId);
    paymentStoreState.receipts = paymentStoreState.receipts.filter((r) => r.freightId !== freightId);
    paymentStoreState.history = paymentStoreState.history.filter((h) => h.freightId !== freightId);
    markPaymentDirty(freightId);

    if (!skipSave) {
      savePaymentStore(false);
    }
    return true;
  };
  // Sincronização inicial em lote: índice por id (sem busca linear) e gravação única no fim
  resyncAllPaymentProjectionsImpl = () => {
    const startedAt = Date.now();
    const indexById = new Map<string, number>();
    paymentStoreState.freights.forEach((f, i) => indexById.set(f.id, i));
    let changed = 0;
    for (const freight of unifiedFinanceFreights()) {
      if (syncUnified(freight, true, indexById, true)) changed++;
    }
    if (changed > 0) {
      const bulk = buildBulkPaymentMaps();
      for (const id of dirtyPaymentFreightIds) {
        const file = paymentBundlePath(id);
        try {
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, JSON.stringify(buildPaymentBundle(id, bulk)));
        } catch (err) {
          console.error('Pagamentos: falha ao gravar', id, (err as Error).message);
        }
      }
      dirtyPaymentFreightIds.clear();
      savePaymentStore(true);
    }
    if (paymentStoreState.freights.length > 5000) {
      console.log(`Pagamentos: ${paymentStoreState.freights.length} registros, ${changed} sincronizados em ${Date.now() - startedAt} ms`);
    }
  };
  resyncAllPaymentProjectionsImpl();
  subscribeUnifiedFinance((freight)=>syncUnified(freight, false));
  subscribeUnifiedFinanceDelete((freightId)=>deleteFinancialFreightRecords(freightId, false));

  function requireFinanceiroPermission(req: any, res: Response): Employee | null {
    const user = req.sessionUser as Employee | undefined;
    if (!user || user.approvalStatus !== 'APROVADO' || user.active === false) {
      res.status(403).json({
        error: 'Sua conta não está aprovada ou ativa para acessar operações financeiras.',
        code: 'ACCOUNT_NOT_APPROVED',
      });
      return null;
    }
    if (!canAccessFinanceiroFreights(user) && !canViewPendingPaymentsCount(user)) {
      res.status(403).json({
        error: 'Acesso negado. Você não possui permissão para o módulo Financeiro de Pagamentos.',
        code: 'FORBIDDEN_FINANCEIRO',
      });
      return null;
    }
    return user;
  }

  // --------------------------------------------------------------------------
  // 1. WEB SHARE TARGET FALLBACK ROUTE: POST /receber-comprovante
  // (Handles Android Web Share Target POST if Service Worker did not intercept or on direct POST)
  // --------------------------------------------------------------------------
  // Rota pública (o app do banco não envia sessão): limitada por IP e com id imprevisível.
  const shareRateWindows = new Map<string, { count: number; windowStart: number }>();
  const MAX_SHARES_PER_IP_PER_10MIN = 20;
  const MAX_STAGED_SHARES = 100;
  app.post('/receber-comprovante', async (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    const nowMs = Date.now();
    const windowEntry = shareRateWindows.get(clientIp);
    if (!windowEntry || nowMs - windowEntry.windowStart > 10 * 60 * 1000) {
      shareRateWindows.set(clientIp, { count: 1, windowStart: nowMs });
    } else if (++windowEntry.count > MAX_SHARES_PER_IP_PER_10MIN) {
      res.status(429).json({ error: 'Muitos compartilhamentos em sequência. Aguarde alguns minutos.' });
      return;
    }
    if (shareRateWindows.size > 5000) shareRateWindows.clear();
    try {
      const contentType = String(req.headers['content-type'] || '');
      let staged: StagedShareTargetRecord;
      const shareId = `srvshare-${crypto.randomBytes(18).toString('base64url')}`;
      const nowIso = new Date().toISOString();

      if (contentType.toLowerCase().includes('multipart/form-data')) {
        const rawBuf = await readRawRequestBody(req, MAX_RECEIPT_BYTES + 2 * 1024 * 1024);
        const parsed = parseMultipartFormData(rawBuf, contentType);
        const fileItem = parsed.files[0];

        if (fileItem && fileItem.data.length > 0) {
          const validation = validatePaymentReceiptBinary(fileItem.data, fileItem.fileName);
          if (!validation.valid || !validation.mimeType) {
            staged = {
              id: shareId,
              createdAtIso: nowIso,
              expiresAtMs: Date.now() + 30 * 60 * 1000,
              textOnly: false,
              fileName: fileItem.fileName,
              errorMessage: validation.error || 'Arquivo inválido.',
            };
          } else {
            staged = {
              id: shareId,
              createdAtIso: nowIso,
              expiresAtMs: Date.now() + 30 * 60 * 1000,
              textOnly: false,
              sharedTitle: parsed.fields.title || parsed.fields.titulo || '',
              sharedText: parsed.fields.text || parsed.fields.texto || '',
              sharedUrl: parsed.fields.url || '',
              fileName: fileItem.fileName,
              mimeType: validation.mimeType,
              sizeBytes: fileItem.data.length,
              fileBase64: fileItem.data.toString('base64'),
            };
          }
        } else {
          // Requirement 3: "Se o banco compartilhar apenas texto ou link, informar que o arquivo não foi recebido, não baixar links externos automaticamente e oferecer anexação manual."
          staged = {
            id: shareId,
            createdAtIso: nowIso,
            expiresAtMs: Date.now() + 30 * 60 * 1000,
            textOnly: true,
            sharedTitle: parsed.fields.title || parsed.fields.titulo || '',
            sharedText: parsed.fields.text || parsed.fields.texto || '',
            sharedUrl: parsed.fields.url || '',
          };
        }
      } else {
        // URL-encoded or JSON fallback
        const body = req.body || {};
        staged = {
          id: shareId,
          createdAtIso: nowIso,
          expiresAtMs: Date.now() + 30 * 60 * 1000,
          textOnly: true,
          sharedTitle: String(body.title || ''),
          sharedText: String(body.text || ''),
          sharedUrl: String(body.url || ''),
        };
      }

      // Clean expired staged shares
      paymentStoreState.stagedShares = paymentStoreState.stagedShares.filter(
        (s) => s.expiresAtMs > Date.now()
      );
      paymentStoreState.stagedShares.unshift(staged);
      if (paymentStoreState.stagedShares.length > MAX_STAGED_SHARES) {
        paymentStoreState.stagedShares.length = MAX_STAGED_SHARES;
      }
      await savePaymentStoreAsync();

      // If client explicitly wants JSON (e.g. automated test or API caller), return JSON; otherwise 303 redirect to SPA route
      if (String(req.headers.accept || '').includes('application/json') || req.query.format === 'json') {
        res.status(200).json({
          ok: true,
          shareId: staged.id,
          redirectUrl: `/receber-comprovante?shared=1&serverShareId=${staged.id}`,
          textOnly: staged.textOnly,
          fileName: staged.fileName,
          mimeType: staged.mimeType,
          sizeBytes: staged.sizeBytes,
          errorMessage: staged.errorMessage,
          notice: staged.textOnly
            ? 'O aplicativo do banco compartilhou apenas texto ou link externo. O arquivo do comprovante não foi recebido e links externos não são baixados automaticamente. Por favor, anexe o PDF ou imagem manualmente.'
            : undefined,
        });
        return;
      }

      res.redirect(303, `/receber-comprovante?shared=1&serverShareId=${staged.id}`);
    } catch (err: any) {
      if (err?.message === 'PAYLOAD_TOO_LARGE') {
        res.status(413).json({
          error: 'O arquivo compartilhado excede o limite máximo de 10 MB.',
          code: 'FILE_TOO_LARGE',
        });
        return;
      }
      res.redirect(303, `/receber-comprovante?shared=1&error=1`);
    }
  });

  // Retrieve server-staged share target payload
  // Só quem está logado lê o comprovante compartilhado (o id já é imprevisível; isto é a segunda trava)
  app.get('/api/pagamentos/shared-staging/:shareId', requireApprovedSession, (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    const shareId = String(req.params.shareId || '');
    const found = paymentStoreState.stagedShares.find(
      (s) => s.id === shareId && s.expiresAtMs > Date.now()
    );
    if (!found) {
      res.status(404).json({
        error: 'Compartilhamento temporário não encontrado ou expirado.',
        code: 'SHARE_NOT_FOUND',
      });
      return;
    }
    res.json({ ok: true, stagedShare: found });
  });

  // --------------------------------------------------------------------------
  // 2. LIST FREIGHTS, ACTIVE INTENTS & PAYMENT HISTORY
  // --------------------------------------------------------------------------
  app.get('/api/pagamentos/fretes', requireApprovedSession, (req: any, res: Response) => {
    const user = requireFinanceiroPermission(req, res);
    if (!user) return;

    if (sweepExpiredIntents()) {
      savePaymentStore();
    }

    const canSeeStats = canViewFinanceiroPageValues(user);
    const rawAll = paymentStoreState.freights;
    const isPaidRaw = (f: FreightRecord) => f.status === 'Pago' || (f.adiantamentoPago && f.saldoPago);

    // Totais do painel calculados direto nos registros (sem montar cada frete)
    const kpis = {
      totalFreights: rawAll.length,
      pendingAdiantamento: rawAll.filter((f) => f.status === 'Pendente Adiantamento').length,
      pendingSaldo: rawAll.filter(
        (f) => f.status === 'Pendente Saldo' || (f.status === 'Adiantamento Pago' && !f.saldoPago)
      ).length,
      aguardandoEntrega: rawAll.filter(
        (f) =>
          f.status === 'Aguardando Entrega' ||
          (f.adiantamentoPago && !f.entregaConfirmada && !f.saldoPago)
      ).length,
      pagos: rawAll.filter(isPaidRaw).length,
    };

    const q = String(req.query?.q || '').trim().toLocaleLowerCase('pt-BR');
    const statusFilter = String(req.query?.status || '').trim();
    const regraFilter = String(req.query?.regra || '').trim();
    const hasExplicitPaginationEarly =
      req.query?.page !== undefined || req.query?.limit !== undefined;

    // Sem paginação explícita e sem busca: todos os fretes com pagamento em aberto + os pagos mais recentes.
    // (Com 100 mil fretes, mandar tudo de uma vez travaria o servidor e o celular.)
    const PAID_RECENT_DEFAULT = 500;
    const dateKey = (f: FreightRecord) => {
      const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String((f as any).saldoPagoEm || f.createdAtDate || ''));
      return m ? `${m[3]}${m[2]}${m[1]}` : '';
    };
    let baseList: FreightRecord[] = rawAll;
    let truncatedPaid = 0;
    if (!hasExplicitPaginationEarly && !q && statusFilter !== 'Pagos') {
      const open = rawAll.filter((f) => !isPaidRaw(f));
      const paid = rawAll.filter(isPaidRaw);
      const recentPaid = paid.length > PAID_RECENT_DEFAULT
        ? [...paid].sort((a, b) => dateKey(b).localeCompare(dateKey(a))).slice(0, PAID_RECENT_DEFAULT)
        : paid;
      truncatedPaid = paid.length - recentPaid.length;
      const keep = new Set([...open, ...recentPaid].map((f) => f.id));
      baseList = rawAll.filter((f) => keep.has(f.id));
    }
    // Filtros aplicados nos registros simples; só o resultado é montado por completo (comprovantes etc.)
    let filtered: FreightRecord[] = baseList;
    if (statusFilter && statusFilter !== 'Todos') {
      if (statusFilter === 'Pendente Saldo') {
        filtered = filtered.filter(
          (f) => f.status === 'Pendente Saldo' || (f.status === 'Adiantamento Pago' && !f.saldoPago)
        );
      } else if (statusFilter === 'Aguardando Entrega') {
        filtered = filtered.filter(
          (f) =>
            f.status === 'Aguardando Entrega' ||
            (f.adiantamentoPago && !f.entregaConfirmada && !f.saldoPago)
        );
      } else if (statusFilter === 'Pagos') {
        filtered = filtered.filter(
          (f) => f.status === 'Pago' || (f.adiantamentoPago && f.saldoPago)
        );
      } else {
        filtered = filtered.filter((f) => f.status === statusFilter);
      }
    }

    if (q) {
      filtered = filtered.filter((f) =>
        [f.code, f.cliente, f.origem, f.destino, f.motoristaNome, f.favorecido].some((v) =>
          String(v || '').toLocaleLowerCase('pt-BR').includes(q)
        )
      );
    }

    if (regraFilter && regraFilter !== 'all') {
      filtered = filtered.filter((f) => {
        const is70 = f.percentualAdiantamento === 70 && f.percentualSaldo === 30;
        const is80 = f.percentualAdiantamento === 80 && f.percentualSaldo === 20;
        const is100 =
          f.regraTipo === 'INTEGRAL_100' ||
          f.percentualAdiantamento === 100 ||
          f.percentualSaldo === 100;
        if (regraFilter === '100') return is100;
        if (regraFilter === '80') return is80;
        if (regraFilter === '70') return is70;
        if (regraFilter === 'custom') return !is70 && !is80 && !is100;
        return true;
      });
    }

    const hasExplicitPagination =
      req.query?.page !== undefined || req.query?.limit !== undefined;
    const limit = Math.min(200, Math.max(1, Number(req.query?.limit) || 25));
    const totalMatched = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalMatched / limit));
    const page = Math.min(totalPages, Math.max(1, Number(req.query?.page) || 1));
    const NON_PAGINATED_MAX = 3000;
    const resultFreights = (hasExplicitPagination
      ? filtered.slice((page - 1) * limit, page * limit)
      : filtered.slice(0, NON_PAGINATED_MAX)
    ).map((f) => redactFreightFinancialsForUser(enrichFreightWithReceipts(f), user));

    const userActiveIntents = paymentStoreState.intents
      .filter((i) => i.responsibleUserId === user.id && i.status === 'AGUARDANDO_COMPROVANTE')
      .map((i) => redactIntentForUser(i, user));

    res.json({
      ok: true,
      freights: resultFreights,
      kpis,
      pagination: {
        page,
        limit: hasExplicitPagination ? limit : totalMatched,
        totalMatched,
        totalPages: hasExplicitPagination ? totalPages : 1,
        hasMore: hasExplicitPagination ? page < totalPages : false,
      },
      storageArchitecture: {
        driver: process.env.FREIGHT_DB_DRIVER || 'json-sharded',
        totalRecords: rawAll.length,
        supportsServerPagination: true,
        omittedOlderPaid: truncatedPaid,
      },
      activeIntents: userActiveIntents,
      canConfirmPayment: canConfirmFreightPayment(user),
      canViewFinancialStatsAndValues: canSeeStats,
    });
  });

  // Custos de Frota Própria para o painel do Financeiro (sem exigir permissão de Expedição).
  app.get('/api/financeiro/frota-propria-custos', requireApprovedSession, (req: any, res: Response) => {
    const user = requireFinanceiroPermission(req, res);
    if (!user) return;

    const items = unifiedFinanceFreights()
      .filter((f) => f.modalidadeExecucao === 'FROTA_PROPRIA')
      .slice(0, 50);

    res.json({ ok: true, items });
  });

  // Create or update a financial freight record (e.g. New Freight modal or Confirm Delivery)
  app.post('/api/pagamentos/fretes', requireApprovedSession, async (req: any, res: Response) => {
    const user = requireFinanceiroPermission(req, res);
    if (!user) return;

    const incoming = req.body?.freight as FreightRecord | undefined;
    if (!incoming || !incoming.id || !incoming.code) {
      res.status(400).json({ error: 'Dados do frete inválidos.' });
      return;
    }

    const existingIdx = paymentStoreState.freights.findIndex((f) => f.id === incoming.id);
    if (existingIdx >= 0) {
      // Synchronization may not rewrite amounts, rules, receipts or bank-confirmed state.
      const current = paymentStoreState.freights[existingIdx];
      const immutable = ['valorTotal','valorAdiantamento','valorSaldo','regraTipo','percentualAdiantamento','percentualSaldo','adiantamentoPago','saldoPago','status'] as const;
      if (immutable.some(key => incoming[key] !== undefined && incoming[key] !== current[key])) {
        res.status(409).json({error:'O registro financeiro já existe. Valores e pagamentos devem ser tratados no fluxo autorizado.'});return;
      }
      res.status(200).json({
        ok:true,
        freight:redactFreightFinancialsForUser(enrichFreightWithReceipts(current), user),
      });
      return;
    }
    if (incoming.adiantamentoPago || incoming.saldoPago || incoming.status !== 'Pendente Adiantamento') {
      res.status(409).json({error:'Novas solicitações não podem registrar pagamento realizado.'});return;
    }
    const amounts=[incoming.valorTotal,incoming.valorAdiantamento,incoming.valorSaldo];
    if (amounts.some(value => !Number.isFinite(value) || value < 0) || incoming.valorTotal <= 0 || Math.round(incoming.valorTotal*100)!==Math.round(incoming.valorAdiantamento*100)+Math.round(incoming.valorSaldo*100) || incoming.percentualAdiantamento+incoming.percentualSaldo!==100) {
      res.status(400).json({error:'Valores ou percentuais financeiros inválidos.'});return;
    }
    const fresh={...incoming,adiantamentoPago:false,saldoPago:false,adiantamentoVerificacaoStatus:'SEM_COMPROVANTE' as const,saldoVerificacaoStatus:'SEM_COMPROVANTE' as const};
    for (const key of ['historicoPagamentos','comprovantesList','adiantamentoComprovanteId','saldoComprovanteId','adiantamentoConfirmadoPorId','saldoConfirmadoPorId','adiantamentoConfirmadoEm','saldoConfirmadoEm','codigoTransacaoAdiantamento','codigoTransacaoSaldo']) delete (fresh as any)[key];
    paymentStoreState.freights.unshift(fresh);
    markPaymentDirty(fresh.id);
    await savePaymentStoreAsync();

    res.status(201).json({
      ok: true,
      freight: redactFreightFinancialsForUser(
        enrichFreightWithReceipts(paymentStoreState.freights.find((f) => f.id === incoming.id)!),
        user
      ),
    });
  });

  app.put('/api/pagamentos/fretes/:freightId', requireApprovedSession, async (req: any, res: Response) => {
    const user = requireFinanceiroPermission(req, res);
    if (!user) return;

    const freightId = String(req.params.freightId || '');
    const existingIdx = paymentStoreState.freights.findIndex((f) => f.id === freightId);
    if (existingIdx === -1) {
      res.status(404).json({ error: 'Frete não encontrado.' });
      return;
    }

    const patch = req.body || {};
    const current = paymentStoreState.freights[existingIdx];

    if (
      (patch.status === 'Pago' && current.status !== 'Pago') ||
      (patch.status === 'Adiantamento Pago' && current.status !== 'Adiantamento Pago') ||
      patch.adiantamentoPago === true ||
      patch.saldoPago === true
    ) {
      res.status(409).json({ error: 'A confirmação de pagamento exige o fluxo bancário autorizado pelo Financeiro.' });
      return;
    }
    const confirmedDeliveryNow =
      typeof patch.entregaConfirmada === 'boolean' && patch.entregaConfirmada && !current.entregaConfirmada;
    if (confirmedDeliveryNow) {
      const gateError = checkSaldoReleaseGate(
        { ...current, entregaConfirmada: true },
        patch.docs && typeof patch.docs === 'object' ? patch.docs : undefined
      );
      if (gateError) {
        appendServerAuditLog(user.id, user.name, user.accessLevel, 'ENTREGA_CONFIRMACAO_BLOQUEADA', `Confirmação de entrega recusada no frete ${current.code}: canhoto de entrega não conferido (${gateError.code}).`, req.ip);
        res.status(409).json({
          ...gateError,
          error: gateError.error.replace(/antes de pagar o saldo\.$/, 'para confirmar a entrega.'),
        });
        return;
      }
    }
    // Prevent unverified automatic payment confirmation via generic PUT
    const updated: FreightRecord = {
      ...current,
      entregaConfirmada:
        typeof patch.entregaConfirmada === 'boolean'
          ? patch.entregaConfirmada
          : current.entregaConfirmada,
      entregaConfirmadaEm: patch.entregaConfirmadaEm ?? current.entregaConfirmadaEm,
      status: patch.status ?? current.status,
      observacoes: patch.observacoes ?? current.observacoes,
      docs: patch.docs ? { ...current.docs, ...patch.docs } : current.docs,
    };

    paymentStoreState.freights[existingIdx] = updated;
    markPaymentDirty(updated.id);
    if (confirmedDeliveryNow) {
      syncPaymentReceiptToUnifiedFreight({
        freightId: updated.id,
        freightCode: updated.code,
        cliente: updated.cliente,
        installmentType: 'SALDO',
        eventKind: 'DELIVERY_CONFIRMED',
        actor: user,
      });
    }
    await savePaymentStoreAsync();

    res.json({
      ok: true,
      freight: redactFreightFinancialsForUser(enrichFreightWithReceipts(updated), user),
    });
  });

  // Remover canhoto enviado por engano (arquivo errado). Bloqueado depois que o saldo foi pago.
  app.delete('/api/pagamentos/fretes/:freightId/canhoto', requireApprovedSession, async (req: any, res: Response) => {
    const user = requireFinanceiroPermission(req, res);
    if (!user) return;
    const freightId = String(req.params.freightId || '');
    const idx = paymentStoreState.freights.findIndex((f) => f.id === freightId);
    if (idx === -1) {
      res.status(404).json({ error: 'Frete não encontrado.' });
      return;
    }
    const current = paymentStoreState.freights[idx];
    const doc = current.docs?.comprovanteEntrega;
    if (!doc) {
      res.status(404).json({ error: 'Este frete não tem canhoto anexado.' });
      return;
    }
    if (current.saldoPago || current.status === 'Pago') {
      res.status(409).json({ error: 'O saldo deste frete já foi pago: o canhoto faz parte do comprovante e não pode ser removido.' });
      return;
    }
    const docs = { ...(current.docs || {}) } as any;
    delete docs.comprovanteEntrega;
    const updated: FreightRecord = {
      ...current,
      docs,
      entregaConfirmada: false,
      entregaConfirmadaEm: undefined as any,
      status: current.adiantamentoPago ? 'Aguardando Entrega' : current.status === 'Pendente Saldo' ? 'Aguardando Entrega' : current.status,
    };
    paymentStoreState.freights[idx] = updated;
    markPaymentDirty(updated.id);
    appendServerAuditLog(user.id, user.name, user.accessLevel, 'CANHOTO_REMOVIDO', `Removeu o canhoto "${doc.fileName}" do frete ${current.code} (arquivo errado).`, req.ip);
    await savePaymentStoreAsync();
    res.json({ ok: true, removedAttId: doc.id, freight: redactFreightFinancialsForUser(enrichFreightWithReceipts(updated), user) });
  });

  // Canhoto no WhatsApp: o Financeiro confirma que recebeu o canhoto pelo WhatsApp e libera o saldo
  app.post('/api/pagamentos/fretes/:freightId/canhoto-whatsapp', requireApprovedSession, async (req: any, res: Response) => {
    const user = requireFinanceiroPermission(req, res);
    if (!user) return;
    if (!canConfirmFreightPayment(user)) {
      res.status(403).json({ error: 'Só o Financeiro autorizado confirma o canhoto recebido pelo WhatsApp.', code: 'FORBIDDEN_CANHOTO_WHATSAPP' });
      return;
    }
    const idx = paymentStoreState.freights.findIndex((f) => f.id === String(req.params.freightId || ''));
    if (idx === -1) {
      res.status(404).json({ error: 'Frete não encontrado.' });
      return;
    }
    const current = paymentStoreState.freights[idx];
    if (current.saldoPago) {
      res.status(409).json({ error: 'O saldo deste frete já foi pago.' });
      return;
    }
    const nowFmt = new Date().toLocaleString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');
    const obs = String(req.body?.observacao || '').trim().slice(0, 300) || undefined;
    const updated: FreightRecord = {
      ...current,
      canhotoWhatsappEm: nowFmt,
      canhotoWhatsappPor: user.name,
      canhotoWhatsappObs: obs,
      entregaConfirmada: true,
      entregaConfirmadaEm: current.entregaConfirmadaEm || nowFmt,
    };
    paymentStoreState.freights[idx] = updated;
    markPaymentDirty(updated.id);
    const semCanhoto = req.body?.semCanhoto === true;
    appendServerAuditLog(user.id, user.name, user.accessLevel, semCanhoto ? 'CANHOTO_IGNORADO' : 'CANHOTO_WHATSAPP_CONFIRMADO', semCanhoto ? `Saldo do frete ${current.code} liberado sem canhoto: ${user.name} ignorou o canhoto e confirmou só o pagamento.` : `Canhoto do frete ${current.code} recebido pelo WhatsApp e confirmado por ${user.name}. Saldo liberado sem anexo.${obs ? ` Obs: ${obs}` : ''}`, req.ip);
    syncPaymentReceiptToUnifiedFreight({
      freightId: updated.id,
      freightCode: updated.code,
      cliente: updated.cliente,
      installmentType: 'SALDO',
      eventKind: 'DELIVERY_CONFIRMED',
      actor: user,
    });
    await savePaymentStoreAsync();
    res.json({ ok: true, freight: redactFreightFinancialsForUser(enrichFreightWithReceipts(updated), user) });
  });

  // --------------------------------------------------------------------------
  // 3. PREPARE PAYMENT INTENT ("Preparar pagamento")
  // Requirement 2: Creates a payment intent linked to authenticated user with 30-min default TTL
  // --------------------------------------------------------------------------
  app.post('/api/pagamentos/intencoes', requireApprovedSession, async (req: any, res: Response) => {
    const user = requireFinanceiroPermission(req, res);
    if (!user) return;

    if (sweepExpiredIntents()) {
      savePaymentStore();
    }

    const { freightId, installmentType, validityMinutes, validitySeconds } = req.body || {};
    const normalizedType: PaymentInstallmentType | null =
      installmentType === 'ADIANTAMENTO' || installmentType === 'SALDO' ? installmentType : null;

    if (!freightId || !normalizedType) {
      res.status(400).json({
        error: 'Informe o frete e a parcela (ADIANTAMENTO ou SALDO) para preparar o pagamento.',
        code: 'INVALID_INTENT_PARAMS',
      });
      return;
    }

    const freight = paymentStoreState.freights.find((f) => f.id === String(freightId));
    if (!freight) {
      res.status(404).json({
        error: 'Frete não encontrado.',
        code: 'FREIGHT_NOT_FOUND',
      });
      return;
    }

    if (normalizedType === 'SALDO') {
      const gateError = checkSaldoReleaseGate(freight);
      if (gateError) {
        appendServerAuditLog(user.id, user.name, user.accessLevel, 'PAGAMENTO_SALDO_BLOQUEADO', `Preparar pagamento do saldo recusado no frete ${freight.code}: canhoto de entrega não conferido (${gateError.code}).`, req.ip);
        res.status(409).json(gateError);
        return;
      }
    }

    const expectedAmountBRL =
      normalizedType === 'ADIANTAMENTO' ? freight.valorAdiantamento : freight.valorSaldo;
    const expectedAmountCentavos = Math.round(expectedAmountBRL * 100);

    if (expectedAmountCentavos <= 0) {
      res.status(400).json({
        error: `A parcela ${normalizedType === 'ADIANTAMENTO' ? 'Adiantamento' : 'Saldo'} possui valor R$ 0,00 neste frete.`,
        code: 'ZERO_INSTALLMENT_AMOUNT',
      });
      return;
    }

    // If the exact same user already has an active intent for the exact same freight + installment, cancel/supersede it cleanly
    for (const existing of paymentStoreState.intents) {
      if (
        existing.responsibleUserId === user.id &&
        existing.freightId === freight.id &&
        existing.installmentType === normalizedType &&
        existing.status === 'AGUARDANDO_COMPROVANTE'
      ) {
        existing.status = 'CANCELADA';
      }
    }

    const mins =
      typeof validityMinutes === 'number' && validityMinutes > 0
        ? Math.min(180, validityMinutes)
        : DEFAULT_INTENT_VALIDITY_MINUTES;

    const ttlMs =
      typeof validitySeconds === 'number'
        ? validitySeconds * 1000
        : mins * 60 * 1000;

    const nowDate = new Date();
    const expiresDate = new Date(nowDate.getTime() + ttlMs);
    const spNow = formatSaoPauloDateTime(nowDate);
    const spExp = formatSaoPauloDateTime(expiresDate);

    const intent: PaymentIntentRecord = {
      id: `pint-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      freightId: freight.id,
      freightCode: freight.code,
      installmentId: `${freight.id}:${normalizedType}`,
      installmentType: normalizedType,
      expectedAmountCentavos,
      expectedAmountBRL,
      favorecido: freight.favorecido,
      chavePix: freight.chavePix,
      banco: freight.banco,
      origem: freight.origem,
      destino: freight.destino,
      cliente: freight.cliente,
      responsibleUserId: user.id,
      responsibleUserName: user.name,
      responsibleUserEmail: user.email,
      createdAtIso: spNow.iso,
      createdAtFormatted: spNow.formatted,
      expiresAtIso: spExp.iso,
      expiresAtFormatted: spExp.formatted,
      validityMinutes: mins,
      status: 'AGUARDANDO_COMPROVANTE',
    };

    paymentStoreState.intents.unshift(intent);

    appendPaymentAuditHistory({
      freightId: freight.id,
      freightCode: freight.code,
      installmentType: normalizedType,
      eventType: 'INTENCAO_CRIADA',
      actorId: user.id,
      actorName: user.name,
      actorRole: user.roleTitle,
      summary: `Pagamento preparado para ${normalizedType === 'ADIANTAMENTO' ? 'Adiantamento' : 'Saldo'} (${expectedAmountBRL.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}) — Aguardando comprovante até ${spExp.formatted}.`,
      intentId: intent.id,
      amountBRL: expectedAmountBRL,
    });

    appendServerAuditLog(
      user.id,
      user.name,
      user.accessLevel,
      'PREPARAR_PAGAMENTO_FRETE',
      `Intenção de pagamento ${intent.id} criada para o frete ${freight.code} (${normalizedType}) no valor de R$ ${expectedAmountBRL.toFixed(2)}.`,
      req.ip
    );

    await savePaymentStoreAsync();

    res.status(201).json({
      ok: true,
      intent: redactIntentForUser(intent, user),
      guidance: 'Faça o pagamento no seu banco. Depois, compartilhe o comprovante com Rodovar Conecta.',
      disclaimer:
        'Preparar o pagamento não executa PIX, não acessa conta bancária e não significa pagamento realizado.',
    });
  });

  // --------------------------------------------------------------------------
  // 4. LIST ELIGIBLE PAYMENT INTENTS FOR AUTHENTICATED USER
  // Requirement 4: Determines 0, 1, or >1 eligible intents for the logged-in user
  // --------------------------------------------------------------------------
  app.get('/api/pagamentos/intencoes', requireApprovedSession, (req: any, res: Response) => {
    const user = requireFinanceiroPermission(req, res);
    if (!user) return;

    if (sweepExpiredIntents()) {
      savePaymentStore();
    }

    const eligibleIntents = paymentStoreState.intents
      .filter((i) => i.responsibleUserId === user.id && i.status === 'AGUARDANDO_COMPROVANTE')
      .map((i) => redactIntentForUser(i, user));

    const recentUserIntents = paymentStoreState.intents
      .filter((i) => i.responsibleUserId === user.id)
      .slice(0, 20)
      .map((i) => redactIntentForUser(i, user));

    res.json({
      ok: true,
      eligibleCount: eligibleIntents.length,
      associationMode:
        eligibleIntents.length === 1
          ? 'SINGLE_PREFILL'
          : eligibleIntents.length > 1
            ? 'MULTIPLE_CHOOSE'
            : 'MANUAL_SELECT',
      eligibleIntents,
      recentUserIntents,
    });
  });

  app.post(
    '/api/pagamentos/intencoes/:intentId/cancel',
    requireApprovedSession,
    async (req: any, res: Response) => {
      const user = requireFinanceiroPermission(req, res);
      if (!user) return;

      const intentId = String(req.params.intentId || '');
      const intent = paymentStoreState.intents.find((i) => i.id === intentId);
      if (!intent) {
        res.status(404).json({ error: 'Intenção de pagamento não encontrada.' });
        return;
      }
      if (intent.responsibleUserId !== user.id && user.accessLevel !== 'ADMINISTRADOR') {
        res.status(403).json({
          error: 'Você não pode cancelar a intenção de pagamento de outro usuário.',
          code: 'FORBIDDEN_INTENT_OWNER',
        });
        return;
      }

      intent.status = 'CANCELADA';
      appendPaymentAuditHistory({
        freightId: intent.freightId,
        freightCode: intent.freightCode,
        installmentType: intent.installmentType,
        eventType: 'INTENCAO_CANCELADA',
        actorId: user.id,
        actorName: user.name,
        actorRole: user.roleTitle,
        summary: `Intenção de pagamento (${intent.installmentType === 'ADIANTAMENTO' ? 'Adiantamento' : 'Saldo'}) cancelada pelo usuário.`,
        intentId: intent.id,
        amountBRL: intent.expectedAmountBRL,
      });
      await savePaymentStoreAsync();

      res.json({ ok: true, intent: redactIntentForUser(intent, user) });
    }
  );

  // --------------------------------------------------------------------------
  // 5. UPLOAD & SAVE RECEIPT ON SERVER ("Conferir e salvar")
  // Requirement 5, 6, 7: Validates real file type (PDF/JPEG/PNG <= 10 MB), idempotency,
  // duplicate hash check, saves to private storage, sets status AGUARDANDO_CONFERENCIA
  // (never marks as Paid automatically!)
  // --------------------------------------------------------------------------
  app.post('/api/pagamentos/comprovantes', requireApprovedSession, async (req: any, res: Response) => {
    const user = requireFinanceiroPermission(req, res);
    if (!user) return;

    if (sweepExpiredIntents()) {
      savePaymentStore();
    }

    try {
      let freightId = '';
      let installmentTypeRaw = '';
      let intentId = '';
      let originRaw = '';
      let originalFileName = 'comprovante.pdf';
      let transactionCode = '';
      let observations = '';
      let isScheduledProof = false;
      let idempotencyKey = String(req.headers['x-idempotency-key'] || '').trim();
      let fileBuffer: Buffer | null = null;

      const contentType = String(req.headers['content-type'] || '');
      if (contentType.toLowerCase().includes('multipart/form-data')) {
        const rawBuf = await readRawRequestBody(req, MAX_RECEIPT_BYTES + 2 * 1024 * 1024);
        const parsed = parseMultipartFormData(rawBuf, contentType);
        freightId = String(parsed.fields.freightId || '');
        installmentTypeRaw = String(parsed.fields.installmentType || '');
        intentId = String(parsed.fields.intentId || '');
        originRaw = String(parsed.fields.origin || 'COMPARTILHAMENTO');
        transactionCode = String(parsed.fields.transactionCode || '');
        observations = String(parsed.fields.observations || '');
        isScheduledProof = parsed.fields.isScheduledProof === 'true';
        if (!idempotencyKey && parsed.fields.idempotencyKey) {
          idempotencyKey = String(parsed.fields.idempotencyKey).trim();
        }
        if (parsed.files[0]) {
          originalFileName = parsed.files[0].fileName || originalFileName;
          fileBuffer = parsed.files[0].data;
        }
      } else {
        const body = req.body || {};
        freightId = String(body.freightId || '');
        installmentTypeRaw = String(body.installmentType || '');
        intentId = String(body.intentId || '');
        originRaw = String(body.origin || 'ANEXACAO_MANUAL');
        originalFileName = String(body.fileName || originalFileName);
        transactionCode = String(body.transactionCode || '');
        observations = String(body.observations || '');
        isScheduledProof = Boolean(body.isScheduledProof);
        if (!idempotencyKey && body.idempotencyKey) {
          idempotencyKey = String(body.idempotencyKey).trim();
        }
        const rawBase64 = String(body.fileBase64 || body.dataUrl || '');
        if (rawBase64) {
          const cleanBase64 = rawBase64.includes(',') ? rawBase64.split(',')[1] : rawBase64;
          fileBuffer = Buffer.from(cleanBase64, 'base64');
        }
      }

      const installmentType: PaymentInstallmentType | null =
        installmentTypeRaw === 'ADIANTAMENTO' || installmentTypeRaw === 'SALDO'
          ? installmentTypeRaw
          : null;

      if (!freightId || !installmentType) {
        res.status(400).json({
          error: 'Selecione o frete e a parcela (Adiantamento ou Saldo) antes de salvar o comprovante.',
          code: 'MISSING_FREIGHT_OR_INSTALLMENT',
        });
        return;
      }

      const freightIdx = paymentStoreState.freights.findIndex((f) => f.id === freightId);
      if (freightIdx === -1) {
        res.status(404).json({
          error: 'Frete selecionado não foi encontrado no servidor.',
          code: 'FREIGHT_NOT_FOUND',
        });
        return;
      }
      const freight = paymentStoreState.freights[freightIdx];

      if (installmentType === 'SALDO') {
        const gateError = checkSaldoReleaseGate(freight);
        if (gateError) {
          appendServerAuditLog(user.id, user.name, user.accessLevel, 'PAGAMENTO_SALDO_BLOQUEADO', `Envio de comprovante do saldo recusado no frete ${freight.code}: canhoto de entrega não conferido (${gateError.code}).`, req.ip);
          res.status(409).json(gateError);
          return;
        }
      }

      // If an intentId was provided, verify that the intent belongs to the logged-in user and matches the freight/installment
      let matchedIntent: PaymentIntentRecord | undefined;
      if (intentId) {
        matchedIntent = paymentStoreState.intents.find((i) => i.id === intentId);
        if (!matchedIntent) {
          res.status(400).json({
            error: 'A intenção de pagamento informada não existe.',
            code: 'INTENT_NOT_FOUND',
          });
          return;
        }
        // Requirement 7: "Se a conta tiver mudado, não reutilizar a intenção do usuário anterior."
        if (matchedIntent.responsibleUserId !== user.id) {
          res.status(403).json({
            error:
              'A intenção de pagamento pertence a outro usuário. Revalide o frete e a parcela com a sua conta atual.',
            code: 'INTENT_USER_MISMATCH',
          });
          return;
        }
        if (matchedIntent.status === 'EXPIRADA') {
          res.status(409).json({
            error:
              'A intenção de pagamento expirou. Confirme manualmente o frete e a parcela para salvar o comprovante.',
            code: 'INTENT_EXPIRED',
          });
          return;
        }
      }

      // Idempotency check: prevent duplicate creation on network retry
      if (idempotencyKey) {
        const existingIdempotent = paymentStoreState.receipts.find(
          (r) => r.idempotencyKey === idempotencyKey && r.uploadedByUserId === user.id
        );
        if (existingIdempotent) {
          res.status(200).json({
            ok: true,
            idempotentReplay: true,
            receipt: redactReceiptForUser(existingIdempotent, user),
            freight: redactFreightFinancialsForUser(enrichFreightWithReceipts(freight), user),
            message: 'Comprovante salvo no servidor (requisição idempotente confirmada).',
          });
          return;
        }
      } else {
        idempotencyKey = `idem-${user.id}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      }

      if (!fileBuffer || fileBuffer.length === 0) {
        res.status(400).json({
          error: 'Nenhum arquivo de comprovante foi recebido. Anexe um PDF, JPEG ou PNG válido.',
          code: 'EMPTY_FILE',
        });
        return;
      }

      const validation = validatePaymentReceiptBinary(fileBuffer, originalFileName);
      if (!validation.valid || !validation.mimeType || !validation.extension) {
        const status = validation.code === 'FILE_TOO_LARGE' ? 413 : 400;
        res.status(status).json({
          error: validation.error || 'Arquivo inválido.',
          code: validation.code || 'INVALID_FILE_TYPE',
        });
        return;
      }

      // Compute SHA-256 hash to detect duplicate file uploads
      const sha256Hash = crypto.createHash('sha256').update(fileBuffer).digest('hex');
      const duplicateReceipt = paymentStoreState.receipts.find((r) => r.sha256Hash === sha256Hash);

      // Check if this freight + installment already has an attached receipt (for audit trail of replacement without silent overwrite)
      const previousInstallmentReceipt = paymentStoreState.receipts.find(
        (r) => r.freightId === freight.id && r.installmentType === installmentType
      );

      const receiptId = `rec-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      const safeStorageName = `comprovante-${freight.id}-${installmentType.toLowerCase()}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${validation.extension}`;
      const absStoragePath = path.join(PAYMENT_RECEIPTS_DIR, safeStorageName);

      fs.writeFileSync(absStoragePath, fileBuffer);
      void persistSystemAssetToNeon({
        id: safeStorageName,
        slot: 'paymentReceipt',
        mimeType: validation.mimeType || 'application/octet-stream',
        dataBase64: fileBuffer.toString('base64'),
      });

      const spNow = formatSaoPauloDateTime();
      const expectedAmountBRL =
        installmentType === 'ADIANTAMENTO' ? freight.valorAdiantamento : freight.valorSaldo;
      const expectedAmountCentavos = Math.round(expectedAmountBRL * 100);
      const origin: PaymentReceiptOrigin =
        originRaw === 'COMPARTILHAMENTO' ? 'COMPARTILHAMENTO' : 'ANEXACAO_MANUAL';

      // Auto-detect if filename or observations mention "agendamento"
      const scheduledDetected =
        isScheduledProof ||
        originalFileName.toLowerCase().includes('agendamento') ||
        observations.toLowerCase().includes('agendamento');

      const receiptRecord: PaymentReceiptRecord = {
        id: receiptId,
        freightId: freight.id,
        freightCode: freight.code,
        installmentId: `${freight.id}:${installmentType}`,
        installmentType,
        title:
          installmentType === 'ADIANTAMENTO'
            ? 'Comprovante de Adiantamento'
            : 'Comprovante de Saldo',
        expectedAmountCentavos,
        expectedAmountBRL,
        favorecido: freight.favorecido,
        uploadedByUserId: user.id,
        uploadedByUserName: user.name,
        uploadedByUserEmail: user.email,
        originalFileName: path.basename(originalFileName).replace(/[^\w.\-() ]+/g, '_'),
        storageFileName: safeStorageName,
        storageRelativePath: `data/payment-receipts/${safeStorageName}`,
        mimeType: validation.mimeType,
        sizeBytes: fileBuffer.length,
        sizeLabel: formatFileSize(fileBuffer.length),
        sha256Hash,
        idempotencyKey,
        origin,
        isScheduledProof: scheduledDetected,
        transactionCode: transactionCode || undefined,
        observations: observations || undefined,
        intentId: matchedIntent?.id,
        uploadStatus: 'SALVO_NO_SERVIDOR',
        verificationStatus: 'AGUARDANDO_CONFERENCIA',
        isDuplicateHashWarning: Boolean(duplicateReceipt),
        duplicateOfReceiptId: duplicateReceipt?.id,
        replacedReceiptId: previousInstallmentReceipt?.id,
        serverCreatedAtIso: spNow.iso,
        serverCreatedAtFormatted: spNow.formatted,
        downloadUrl: `/api/pagamentos/comprovantes/${receiptId}/download`,
      };

      paymentStoreState.receipts.unshift(receiptRecord);
      markPaymentDirty(receiptRecord.freightId);

      if (matchedIntent) {
        matchedIntent.status = 'COMPROVANTE_VINCULADO';
        matchedIntent.linkedReceiptId = receiptRecord.id;
      }

      // Update freight verification status to AGUARDANDO_CONFERENCIA (Requirement 6: Never mark as paid automatically!)
      if (installmentType === 'ADIANTAMENTO') {
        freight.adiantamentoVerificacaoStatus = 'AGUARDANDO_CONFERENCIA';
        freight.adiantamentoComprovanteId = receiptRecord.id;
        if (transactionCode) {
          freight.codigoTransacaoAdiantamento = transactionCode;
        }
      } else {
        freight.saldoVerificacaoStatus = 'AGUARDANDO_CONFERENCIA';
        freight.saldoComprovanteId = receiptRecord.id;
        if (transactionCode) {
          freight.codigoTransacaoSaldo = transactionCode;
        }
      }

      const eventType: PaymentAuditEventType = previousInstallmentReceipt
        ? 'COMPROVANTE_SUBSTITUIDO'
        : 'COMPROVANTE_ANEXADO';

      const scheduledNote = scheduledDetected
        ? ' [Atenção: Comprovante de Agendamento — exige conferência de liquidação]'
        : '';
      const duplicateNote = duplicateReceipt
        ? ` [Aviso: Hash de arquivo idêntico ao comprovante ${duplicateReceipt.id} (${duplicateReceipt.freightCode})]`
        : '';

      appendPaymentAuditHistory({
        freightId: freight.id,
        freightCode: freight.code,
        installmentType,
        eventType,
        actorId: user.id,
        actorName: user.name,
        actorRole: user.roleTitle,
        summary: `${previousInstallmentReceipt ? 'Comprovante substituído' : 'Comprovante anexado'} (${receiptRecord.title} — ${receiptRecord.originalFileName}) via ${origin === 'COMPARTILHAMENTO' ? 'compartilhamento do banco' : 'anexação manual'}. Situação: Aguardando conferência.${scheduledNote}${duplicateNote}`,
        receiptId: receiptRecord.id,
        intentId: matchedIntent?.id,
        previousReceiptId: previousInstallmentReceipt?.id,
        amountBRL: expectedAmountBRL,
      });

      appendServerAuditLog(
        user.id,
        user.name,
        user.accessLevel,
        eventType === 'COMPROVANTE_SUBSTITUIDO'
          ? 'SUBSTITUICAO_COMPROVANTE_PAGAMENTO'
          : 'UPLOAD_COMPROVANTE_PAGAMENTO',
        `Comprovante ${receiptRecord.id} (${receiptRecord.originalFileName}, ${receiptRecord.sizeLabel}) salvo no servidor para o frete ${freight.code} (${installmentType}). Situação: AGUARDANDO_CONFERENCIA.`,
        req.ip
      );

      void persistPaymentReceiptToNeon(receiptRecord);
      syncPaymentReceiptToUnifiedFreight({
        freightId: freight.id,
        freightCode: freight.code,
        cliente: freight.cliente,
        installmentType,
        eventKind: 'RECEIPT_UPLOADED',
        actor: user,
        receipt: {
          id: receiptRecord.id,
          title: receiptRecord.title,
          originalFileName: receiptRecord.originalFileName,
          storageFileName: receiptRecord.storageFileName,
          mimeType: receiptRecord.mimeType,
          sizeBytes: receiptRecord.sizeBytes,
          sizeLabel: receiptRecord.sizeLabel,
        },
        fileBuffer,
      });
      await savePaymentStoreAsync();

      res.status(201).json({
        ok: true,
        receipt: redactReceiptForUser(receiptRecord, user),
        freight: redactFreightFinancialsForUser(enrichFreightWithReceipts(freight), user),
        message:
          'Comprovante anexado e salvo com sucesso! Responsável pelo frete e Monitoramento notificados.',
      });
    } catch (err: any) {
      if (err?.message === 'PAYLOAD_TOO_LARGE') {
        res.status(413).json({
          error: 'O arquivo excede o tamanho máximo permitido de 10 MB.',
          code: 'FILE_TOO_LARGE',
        });
        return;
      }
      res.status(500).json({
        error: 'Falha ao salvar o comprovante no servidor.',
        code: 'UPLOAD_FAILED',
      });
    }
  });

  // --------------------------------------------------------------------------
  // 6. CONFIRM PAYMENT SETTLEMENT ("Confirmar pagamento")
  // Requirement 6: Separates "Comprovante recebido / Aguardando conferência" from
  // "Pagamento confirmado por usuário autorizado" (requires 'financeiro_confirmar')
  // --------------------------------------------------------------------------
  app.post(
    '/api/pagamentos/comprovantes/:receiptId/confirmar',
    requireApprovedSession,
    async (req: any, res: Response) => {
      const user = requireFinanceiroPermission(req, res);
      if (!user) return;

      if (!canConfirmFreightPayment(user)) {
        res.status(403).json({
          error:
            'Acesso negado. Apenas usuários do setor Financeiro autorizados podem finalizar e confirmar a liquidação bancária de pagamentos.',
          code: 'FORBIDDEN_CONFIRM_PAYMENT',
        });
        return;
      }

      const receiptId = String(req.params.receiptId || '');
      const receipt = paymentStoreState.receipts.find((r) => r.id === receiptId);
      if (!receipt) {
        res.status(404).json({
          error: 'Comprovante não encontrado no servidor.',
          code: 'RECEIPT_NOT_FOUND',
        });
        return;
      }

      const freight = paymentStoreState.freights.find((f) => f.id === receipt.freightId);
      if (!freight) {
        res.status(404).json({
          error: 'Frete vinculado ao comprovante não foi encontrado.',
          code: 'FREIGHT_NOT_FOUND',
        });
        return;
      }

      if (receipt.installmentType === 'SALDO') {
        const gateError = checkSaldoReleaseGate(freight);
        if (gateError) {
          appendServerAuditLog(user.id, user.name, user.accessLevel, 'PAGAMENTO_SALDO_BLOQUEADO', `Confirmação bancária do saldo recusado no frete ${freight.code}: canhoto de entrega não conferido (${gateError.code}).`, req.ip);
          res.status(409).json(gateError);
          return;
        }
      }

      const { transactionCode, acknowledgeScheduledProof, acknowledgeDuplicateProof } = req.body || {};

      // Comprovante idêntico (mesmo arquivo) a outro já registrado: exige confirmação explícita,
      // para que um mesmo PIX não marque dois fretes/parcelas como pagos sem ninguém perceber.
      const duplicateOf = receipt.duplicateOfReceiptId
        ? paymentStoreState.receipts.find((r) => r.id === receipt.duplicateOfReceiptId)
        : undefined;
      const isDuplicateElsewhere = Boolean(
        duplicateOf &&
          (duplicateOf.freightId !== receipt.freightId || duplicateOf.installmentType !== receipt.installmentType)
      );
      if (isDuplicateElsewhere && !acknowledgeDuplicateProof) {
        res.status(409).json({
          error: `Este comprovante é o MESMO arquivo já usado no frete ${duplicateOf!.freightCode || duplicateOf!.freightId} (${duplicateOf!.installmentType === 'ADIANTAMENTO' ? 'adiantamento' : 'saldo'}). Confirme apenas se o mesmo PIX realmente quitou as duas parcelas.`,
          code: 'DUPLICATE_PROOF_ACK_REQUIRED',
          duplicateOf: {
            receiptId: duplicateOf!.id,
            freightId: duplicateOf!.freightId,
            freightCode: duplicateOf!.freightCode,
            installmentType: duplicateOf!.installmentType,
          },
        });
        return;
      }

      // Requirement 6: "Comprovantes de agendamento também devem passar por conferência."
      if (receipt.isScheduledProof && !acknowledgeScheduledProof) {
        res.status(400).json({
          error:
            'Este arquivo foi identificado como comprovante de agendamento. Para confirmar a liquidação, ateste que a compensação bancária efetiva foi conferida no extrato.',
          code: 'SCHEDULED_PROOF_ACK_REQUIRED',
        });
        return;
      }

      const spNow = formatSaoPauloDateTime();
      receipt.verificationStatus = 'PAGAMENTO_CONFIRMADO';
      markPaymentDirty(receipt.freightId);
      receipt.verifiedByUserId = user.id;
      receipt.verifiedByUserName = user.name;
      receipt.verifiedAtIso = spNow.iso;
      receipt.verifiedAtFormatted = spNow.formatted;
      if (transactionCode) {
        receipt.transactionCode = String(transactionCode).trim();
      }
      if (isDuplicateElsewhere) {
        (receipt as any).duplicateAcknowledgedBy = `${user.name} em ${spNow.formatted}`;
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'PAGAMENTO_CONFIRMADO_COM_COMPROVANTE_REPETIDO',
          `Confirmou pagamento do frete ${freight.code} usando comprovante idêntico ao do frete ${duplicateOf!.freightCode || duplicateOf!.freightId}.`,
          req.ip
        );
      }

      if (receipt.intentId) {
        const linkedIntent = paymentStoreState.intents.find((i) => i.id === receipt.intentId);
        if (linkedIntent) {
          linkedIntent.status = 'CONCLUIDA';
        }
      }

      if (receipt.installmentType === 'ADIANTAMENTO') {
        freight.adiantamentoPago = true;
        freight.adiantamentoPagoEm = spNow.formatted;
        freight.adiantamentoVerificacaoStatus = 'PAGAMENTO_CONFIRMADO';
        freight.adiantamentoConfirmadoPorId = user.id;
        freight.adiantamentoConfirmadoPorNome = user.name;
        freight.adiantamentoConfirmadoEm = spNow.formatted;
        if (receipt.transactionCode) {
          freight.codigoTransacaoAdiantamento = receipt.transactionCode;
        }

        const isIntegralNoBalance =
          freight.regraTipo === 'INTEGRAL_100' && freight.valorSaldo === 0;
        if (isIntegralNoBalance) {
          freight.saldoPago = true;
          freight.saldoPagoEm = spNow.formatted;
          freight.saldoVerificacaoStatus = 'PAGAMENTO_CONFIRMADO';
          freight.status = 'Pago';
        } else {
          freight.status = freight.entregaConfirmada ? 'Pendente Saldo' : 'Adiantamento Pago';
        }
      } else {
        freight.saldoPago = true;
        freight.saldoPagoEm = spNow.formatted;
        freight.saldoVerificacaoStatus = 'PAGAMENTO_CONFIRMADO';
        freight.saldoConfirmadoPorId = user.id;
        freight.saldoConfirmadoPorNome = user.name;
        freight.saldoConfirmadoEm = spNow.formatted;
        if (receipt.transactionCode) {
          freight.codigoTransacaoSaldo = receipt.transactionCode;
        }
        freight.status = 'Pago';
      }

      appendPaymentAuditHistory({
        freightId: freight.id,
        freightCode: freight.code,
        installmentType: receipt.installmentType,
        eventType: 'PAGAMENTO_CONFIRMADO',
        actorId: user.id,
        actorName: user.name,
        actorRole: user.roleTitle,
        summary: `Pagamento de ${receipt.installmentType === 'ADIANTAMENTO' ? 'Adiantamento' : 'Saldo'} (${receipt.expectedAmountBRL.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}) conferido e confirmado por ${user.name}.`,
        receiptId: receipt.id,
        intentId: receipt.intentId,
        amountBRL: receipt.expectedAmountBRL,
      });

      appendServerAuditLog(
        user.id,
        user.name,
        user.accessLevel,
        'CONFIRMACAO_PAGAMENTO_FRETE',
        `Pagamento de ${receipt.installmentType} do frete ${freight.code} confirmado por ${user.name} (Comprovante ${receipt.id}).`,
        req.ip
      );

      void persistPaymentReceiptToNeon(receipt);
      syncPaymentReceiptToUnifiedFreight({
        freightId: freight.id,
        freightCode: freight.code,
        cliente: freight.cliente,
        installmentType: receipt.installmentType,
        eventKind: 'PAYMENT_CONFIRMED',
        actor: user,
        receipt: {
          id: receipt.id,
          title: receipt.title,
          originalFileName: receipt.originalFileName,
          storageFileName: receipt.storageFileName,
          mimeType: receipt.mimeType,
          sizeBytes: receipt.sizeBytes,
          sizeLabel: receipt.sizeLabel,
        },
        freightPago: freight.status === 'Pago',
      });
      await savePaymentStoreAsync();

      res.json({
        ok: true,
        receipt: redactReceiptForUser(receipt, user),
        freight: redactFreightFinancialsForUser(enrichFreightWithReceipts(freight), user),
        message: `Pago — Pagamento de ${receipt.installmentType === 'ADIANTAMENTO' ? 'Adiantamento' : 'Saldo'} confirmado por ${user.name}. Responsável e Monitoramento notificados.`,
      });
    }
  );

  // --------------------------------------------------------------------------
  // 7. PROTECTED PRIVATE DOWNLOAD ROUTE
  // Requirement 7: "Não usar links públicos permanentes para comprovantes."
  // --------------------------------------------------------------------------
  app.get(
    '/api/pagamentos/comprovantes/:receiptId/download',
    requireApprovedSession,
    async (req: any, res: Response) => {
      const user = requireFinanceiroPermission(req, res);
      if (!user) return;

      const receiptId = String(req.params.receiptId || '');
      const receipt = paymentStoreState.receipts.find((r) => r.id === receiptId);
      if (!receipt) {
        res.status(404).json({
          error: 'Comprovante não encontrado.',
          code: 'RECEIPT_NOT_FOUND',
        });
        return;
      }

      const safeFile = path.basename(receipt.storageFileName);
      const absPath = path.join(PAYMENT_RECEIPTS_DIR, safeFile);
      if (!fs.existsSync(absPath)) {
        const neonAsset = await getSystemAssetFromNeon(safeFile);
        if (neonAsset && neonAsset.buffer) {
          try {
            ensureDirectories();
            fs.writeFileSync(absPath, neonAsset.buffer);
          } catch {}
          res.setHeader('Content-Type', receipt.mimeType || neonAsset.mimeType);
          res.setHeader('Cache-Control', 'private, no-store, max-age=0');
          res.setHeader(
            'Content-Disposition',
            `inline; filename="${encodeURIComponent(receipt.originalFileName)}"`
          );
          res.send(neonAsset.buffer);
          return;
        }
        res.status(404).json({
          error: 'Arquivo binário do comprovante não encontrado no armazenamento privado.',
          code: 'BINARY_NOT_FOUND',
        });
        return;
      }

      res.setHeader('Content-Type', receipt.mimeType);
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${encodeURIComponent(receipt.originalFileName)}"`
      );
      fs.createReadStream(absPath).pipe(res);
    }
  );

  // List audit history & receipts for a specific freight
  app.get(
    '/api/pagamentos/fretes/:freightId/historico',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = requireFinanceiroPermission(req, res);
      if (!user) return;

      const freightId = String(req.params.freightId || '');
      const receipts = paymentStoreState.receipts
        .filter((r) => r.freightId === freightId)
        .map((r) => redactReceiptForUser(r, user));
      const history = paymentStoreState.history
        .filter((h) => h.freightId === freightId)
        .map((h) => redactHistoryForUser(h, user));
      const intents = paymentStoreState.intents
        .filter((i) => i.freightId === freightId)
        .map((i) => redactIntentForUser(i, user));

      res.json({
        ok: true,
        receipts,
        history,
        intents,
      });
    }
  );

  app.delete(
    '/api/pagamentos/fretes/:freightId',
    requireApprovedSession,
    async (req: any, res: Response) => {
      const user = requireFinanceiroPermission(req, res);
      if (!user) return;

      const confirmPassword = String(req.body?.confirmPassword || '');
      if (!confirmPassword) {
        res.status(400).json({
          error: 'Informe sua senha para confirmar a exclusão do registro financeiro/pagamento.',
          code: 'PASSWORD_REQUIRED',
        });
        return;
      }
      const verifyFn = req.app?.locals?.verifyUserPassword;
      if (typeof verifyFn !== 'function' || !(await verifyFn(user.id, confirmPassword))) {
        res.status(403).json({
          error: 'Senha incorreta. Exclusão do pagamento não autorizada.',
          code: 'INVALID_PASSWORD',
        });
        return;
      }

      const freightId = String(req.params.freightId || '');
      const removed = deleteFinancialFreightRecords(freightId, true);
      if (!removed) {
        res.status(404).json({ error: 'Registro financeiro do frete não encontrado.' });
        return;
      }

      await savePaymentStoreAsync();
      appendServerAuditLog(
        user.id,
        user.name,
        user.accessLevel,
        'EXCLUSAO_FINANCEIRO_FRETE',
        `Excluiu registros financeiros/pagamento do frete ${freightId} mediante confirmação por senha.`,
        req.ip
      );

      res.json({ ok: true, deletedId: freightId });
    }
  );
}

export function getPaymentFreightsSnapshot(): FreightRecord[] {
  return paymentStoreState.freights.map((f) => enrichFreightWithReceipts(f));
}
