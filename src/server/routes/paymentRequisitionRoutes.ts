// Requisições de pagamento (Chapa, descarga, Munk, diárias, pedágio, manutenção…).
// Fluxo: colaborador solicita → Financeiro assume/analisa → paga e anexa o comprovante (ou devolve/recusa).
// O solicitante acompanha e baixa o comprovante profissional gerado a partir destes dados.
import type { Express } from 'express';
import crypto from 'crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { RouteContext } from './routeContext.ts';
import type { AuthenticatedRequest } from '../serverTypes.ts';
import type { Employee } from '../../types/index.ts';
import { canConfirmFreightPayment, canCreatePaymentRequisition } from '../../lib/permissions.ts';
import { carrierGroupCanonical } from './carrierGroupsRoutes.ts';
import { resolveDataRoot } from '../dataRoot.ts';
import { pushPortalNotification } from '../unifiedFreightEngine.ts';
import {
  canUseNeonDatabase,
  loadDocumentRowsPageFromNeon,
  persistDocumentRowToNeon,
  persistSystemAssetToNeon,
  getSystemAssetFromNeon,
} from '../../../neon.ts';

const COLLECTION = 'payment_requisition';
const FILES_DIR = () => path.join(resolveDataRoot(), 'data', 'payment-requisitions', 'files');
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 10;
const MAX_VALUE_CENTS = 100_000_000; // R$ 1.000.000,00

export const PAYMENT_REQUISITION_TYPES = [
  'CHAPA',
  'DESCARGA',
  'MUNK',
  'DIARIA',
  'PEDAGIO',
  'MANUTENCAO',
  'ABASTECIMENTO',
  'OUTROS',
] as const;
export type PaymentRequisitionType = (typeof PAYMENT_REQUISITION_TYPES)[number];

export type PaymentRequisitionStatus = 'ENVIADA' | 'EM_ANALISE' | 'DEVOLVIDA' | 'PAGA' | 'RECUSADA' | 'CANCELADA';

export interface PaymentRequisitionFile {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'imagem' | 'pdf';
}

export interface PaymentRequisition {
  id: string;
  numero: string;
  tipo: PaymentRequisitionType;
  titulo: string;
  descricao: string;
  cteNumero?: string;
  local?: string;
  dataServico?: string;
  urgente: boolean;
  valorCentavos: number;
  beneficiario: {
    nome: string;
    documento?: string;
    chavePix?: string;
    dadosBancarios?: string;
    telefone?: string;
  };
  anexos: PaymentRequisitionFile[];
  status: PaymentRequisitionStatus;
  solicitante: { id: string; name: string; department?: string; roleTitle?: string };
  responsavel?: { id: string; name: string };
  createdAtIso: string;
  updatedAtIso: string;
  pagamento?: {
    pagoEmIso: string;
    dataPagamento: string;
    forma: string;
    valorPagoCentavos: number;
    observacao?: string;
    pagoPor: { id: string; name: string };
    comprovante?: PaymentRequisitionFile;
    codigoAutenticacao: string;
  };
  motivo?: string;
  /** Empresa do grupo que paga (RODOVAR, VL, RCK ou filial cadastrada na Administração) */
  empresa?: string;
  historico: { atIso: string; byName: string; acao: string; nota?: string }[];
}

type Viewer = Pick<Employee, 'id' | 'accessLevel' | 'accessProfile' | 'active' | 'approvalStatus'> & Partial<Employee>;

/** Financeiro opera (assume, paga, devolve, recusa). */
export function canProcessPaymentRequisitions(user: Viewer | undefined | null): boolean {
  return canConfirmFreightPayment(user as Employee);
}

/** Vê todas as requisições (somente leitura para Diretoria e Administrador). */
export function canViewAllPaymentRequisitions(user: Viewer | undefined | null): boolean {
  if (!user || user.active !== true || user.approvalStatus !== 'APROVADO') return false;
  return (
    canProcessPaymentRequisitions(user) ||
    user.accessLevel === 'ADMINISTRADOR' ||
    user.accessLevel === 'DIRETORIA' ||
    user.accessProfile === 'DIRETORIA'
  );
}

export function canSeePaymentRequisition(user: Viewer | undefined | null, reqItem: Pick<PaymentRequisition, 'solicitante'>): boolean {
  if (!user) return false;
  return reqItem.solicitante.id === user.id || canViewAllPaymentRequisitions(user);
}

function cleanText(v: unknown, max: number): string {
  return String(v ?? '')
    .replace(/[<>]/g, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, max);
}

export function parseValueToCents(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.round(v);
  const raw = String(v ?? '').replace(/[^\d,.-]/g, '');
  if (!raw) return 0;
  // "1.234,56" → 123456 ; "1234.56" → 123456 ; "1234" → 123400
  let normalized = raw;
  if (raw.includes(',')) normalized = raw.replace(/\./g, '').replace(',', '.');
  else if ((raw.match(/\./g) || []).length > 1) normalized = raw.replace(/\./g, '');
  const n = Number(normalized);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function detectFile(buf: Buffer): { mimeType: string; ext: string; kind: PaymentRequisitionFile['kind'] } | null {
  if (buf.length < 12) return null;
  const head = buf.subarray(0, 512).toString('latin1').toLowerCase();
  if (head.includes('<svg') || head.includes('<html') || head.includes('<script')) return null;
  const ascii = (s: number, l: number) => buf.subarray(s, s + l).toString('latin1');
  if (ascii(0, 4) === '%PDF') return { mimeType: 'application/pdf', ext: 'pdf', kind: 'pdf' };
  if (buf[0] === 0x89 && ascii(1, 3) === 'PNG') return { mimeType: 'image/png', ext: 'png', kind: 'imagem' };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mimeType: 'image/jpeg', ext: 'jpg', kind: 'imagem' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return { mimeType: 'image/webp', ext: 'webp', kind: 'imagem' };
  return null;
}

function decodeUpload(raw: any): { buf: Buffer; fileName: string; meta: ReturnType<typeof detectFile> } | { error: string } {
  const dataUrl = String(raw?.dataUrl || '');
  const comma = dataUrl.indexOf(',');
  if (!dataUrl.startsWith('data:') || comma < 0) return { error: 'Arquivo inválido.' };
  let buf: Buffer;
  try {
    buf = Buffer.from(dataUrl.slice(comma + 1), 'base64');
  } catch {
    return { error: 'Não foi possível ler o arquivo.' };
  }
  if (buf.length > MAX_FILE_BYTES) return { error: 'Cada arquivo deve ter até 8 MB.' };
  const meta = detectFile(buf);
  if (!meta) return { error: 'Envie fotos (JPG, PNG, WEBP) ou PDF.' };
  const fileName = String(raw?.fileName || 'arquivo').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120) || 'arquivo';
  return { buf, fileName, meta };
}

function storeFile(buf: Buffer, fileName: string, meta: NonNullable<ReturnType<typeof detectFile>>): PaymentRequisitionFile {
  const id = `prf-${crypto.randomUUID()}`;
  const storageName = `${id}.${meta.ext}`;
  fs.mkdirSync(FILES_DIR(), { recursive: true });
  fs.writeFileSync(path.join(FILES_DIR(), storageName), buf, { mode: 0o600 });
  void persistSystemAssetToNeon({
    id: storageName,
    slot: 'paymentRequisition',
    mimeType: meta.mimeType,
    dataBase64: buf.toString('base64'),
  });
  return { id, fileName, mimeType: meta.mimeType, sizeBytes: buf.length, kind: meta.kind };
}

export function buildAuthenticationCode(id: string, paidAtIso: string, cents: number): string {
  const hex = crypto.createHash('sha256').update(`${id}|${paidAtIso}|${cents}`).digest('hex').slice(0, 20).toUpperCase();
  return hex.match(/.{1,4}/g)!.join('-');
}

const STATUS_LABEL: Record<PaymentRequisitionStatus, string> = {
  ENVIADA: 'Enviada',
  EM_ANALISE: 'Em análise',
  DEVOLVIDA: 'Devolvida para ajuste',
  PAGA: 'Paga',
  RECUSADA: 'Recusada',
  CANCELADA: 'Cancelada',
};

function formatBrl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function registerPaymentRequisitionRoutes(app: Express, ctx: RouteContext): void {
  const { appendAuditLog, dbState, requireApprovedSession, saveDatabaseAsync } = ctx;
  const db = dbState as any;
  if (!Array.isArray(db.paymentRequisitions)) db.paymentRequisitions = [];
  const store = (): PaymentRequisition[] => db.paymentRequisitions as PaymentRequisition[];
  // Registros antigos usavam 'freightProtocol' para o mesmo campo (agora CT-e)
  const migrate = () => {
    for (const r of store() as any[]) {
      if (r.freightProtocol && !r.cteNumero) r.cteNumero = r.freightProtocol;
      delete r.freightProtocol;
    }
  };
  migrate();

  // Servidor novo: recupera do banco
  void (async () => {
    if (store().length > 0 || !canUseNeonDatabase()) return;
    let after = '';
    for (;;) {
      const page = await loadDocumentRowsPageFromNeon(COLLECTION, after, 500).catch(() => []);
      if (page.length === 0) break;
      for (const row of page) {
        const item = row.payload as PaymentRequisition;
        if (item?.id && !(item as any).removida && !store().some((r) => r.id === item.id)) store().push(item);
      }
      after = page[page.length - 1].id;
    }
    migrate();
    store().sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
  })();

  const persist = async (item: PaymentRequisition) => {
    void persistDocumentRowToNeon(COLLECTION, item.id, item);
    await saveDatabaseAsync(dbState);
  };

  const processors = (): Employee[] =>
    (Array.isArray(db.users) ? (db.users as Employee[]) : []).filter((u) => canProcessPaymentRequisitions(u));

  const notifyRequester = (item: PaymentRequisition, title: string, subtitle: string, color: 'red' | 'yellow' | 'blue' = 'blue') =>
    pushPortalNotification({
      recipientId: item.solicitante.id,
      title,
      subtitle,
      targetSection: 'solicitacoes',
      targetId: item.id,
      dedupeKey: `preq:${item.id}:${item.status}:${item.updatedAtIso}`,
      dotColor: color,
    });

  const nextNumber = (): string => {
    const year = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Bahia', year: 'numeric' });
    const prefix = `REQ-${year}-`;
    const max = store()
      .filter((r) => r.numero.startsWith(prefix))
      .reduce((m, r) => Math.max(m, Number(r.numero.slice(prefix.length)) || 0), 0);
    return `${prefix}${String(max + 1).padStart(4, '0')}`;
  };

  app.get('/api/requisicoes-pagamento', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = req.sessionUser!;
    const viewAll = canViewAllPaymentRequisitions(user);
    const items = store().filter((r) => viewAll || r.solicitante.id === user.id);
    res.json({
      ok: true,
      canProcess: canProcessPaymentRequisitions(user),
      canDelete: user.accessLevel === 'ADMINISTRADOR',
      canViewAll: viewAll,
      items,
    });
  });

  app.post('/api/requisicoes-pagamento', requireApprovedSession, async (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser!;
    const body = req.body || {};
    if (!canCreatePaymentRequisition(user)) {
      res.status(403).json({ error: 'O Comercial e a Expedição não registram requisições de pagamento. Peça ao Monitoramento ou ao Financeiro.', code: 'REQUISITION_NOT_ALLOWED' });
      return;
    }
    const empresa = carrierGroupCanonical(body.empresa);
    if (!empresa) {
      res.status(400).json({ error: 'Escolha a empresa (RODOVAR, VL, RCK ou outra filial cadastrada).' });
      return;
    }
    const tipo = String(body.tipo || '').toUpperCase() as PaymentRequisitionType;
    if (!PAYMENT_REQUISITION_TYPES.includes(tipo)) {
      res.status(400).json({ error: 'Escolha o tipo de pagamento.' });
      return;
    }
    const valorCentavos = parseValueToCents(body.valor);
    if (valorCentavos <= 0 || valorCentavos > MAX_VALUE_CENTS) {
      res.status(400).json({ error: 'Informe um valor válido (até R$ 1.000.000,00).' });
      return;
    }
    const nome = cleanText(body.beneficiario?.nome, 120);
    const chavePix = cleanText(body.beneficiario?.chavePix, 140);
    const dadosBancarios = cleanText(body.beneficiario?.dadosBancarios, 300);
    if (nome.length < 3) {
      res.status(400).json({ error: 'Informe o nome de quem vai receber.' });
      return;
    }
    if (!chavePix && !dadosBancarios) {
      res.status(400).json({ error: 'Informe a chave PIX ou os dados bancários de quem vai receber.' });
      return;
    }
    const descricao = cleanText(body.descricao, 2000);
    if (descricao.length < 5) {
      res.status(400).json({ error: 'Descreva o serviço (mínimo 5 caracteres).' });
      return;
    }
    const rawFiles = Array.isArray(body.anexos) ? body.anexos.slice(0, MAX_FILES) : [];
    const decoded: { buf: Buffer; fileName: string; meta: NonNullable<ReturnType<typeof detectFile>> }[] = [];
    for (const raw of rawFiles) {
      const d = decodeUpload(raw);
      if ('error' in d) {
        res.status(400).json({ error: d.error });
        return;
      }
      decoded.push(d as any);
    }
    let anexos: PaymentRequisitionFile[];
    try {
      anexos = decoded.map((d) => storeFile(d.buf, d.fileName, d.meta));
    } catch {
      res.status(500).json({ error: 'Não foi possível salvar os anexos.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const item: PaymentRequisition = {
      id: `preq-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      numero: nextNumber(),
      empresa,
      tipo,
      titulo: cleanText(body.titulo, 120) || tipo,
      descricao,
      cteNumero: cleanText(body.cteNumero, 40) || undefined,
      local: cleanText(body.local, 160) || undefined,
      dataServico: cleanText(body.dataServico, 10) || undefined,
      urgente: body.urgente === true,
      valorCentavos,
      beneficiario: {
        nome,
        documento: cleanText(body.beneficiario?.documento, 20) || undefined,
        chavePix: chavePix || undefined,
        dadosBancarios: dadosBancarios || undefined,
        telefone: cleanText(body.beneficiario?.telefone, 20) || undefined,
      },
      anexos,
      status: 'ENVIADA',
      solicitante: { id: user.id, name: user.name, department: user.department, roleTitle: user.roleTitle },
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
      historico: [{ atIso: nowIso, byName: user.name, acao: 'Requisição enviada ao Financeiro' }],
    };
    store().unshift(item);
    appendAuditLog(user.id, user.name, user.accessLevel, 'REQUISICAO_PAGAMENTO_CRIADA', `${item.numero} · ${item.tipo} · ${formatBrl(valorCentavos)}`, req.ip);
    await persist(item);
    for (const p of processors()) {
      pushPortalNotification({
        recipientId: p.id,
        title: `${item.urgente ? 'URGENTE · ' : ''}Nova requisição de pagamento ${item.numero}`,
        subtitle: `${user.name} · ${item.titulo} · ${formatBrl(valorCentavos)}`,
        targetSection: 'solicitacoes',
        targetId: item.id,
        dedupeKey: `preq:${item.id}:nova`,
        dotColor: item.urgente ? 'red' : 'yellow',
      });
    }
    res.status(201).json({ ok: true, item });
  });

  app.post('/api/requisicoes-pagamento/:id/acao', requireApprovedSession, async (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser!;
    const item = store().find((r) => r.id === String(req.params.id || ''));
    if (!item || !canSeePaymentRequisition(user, item)) {
      res.status(404).json({ error: 'Requisição não encontrada.' });
      return;
    }
    const acao = String(req.body?.acao || '');
    const nota = cleanText(req.body?.nota, 600);
    const isOwner = item.solicitante.id === user.id;
    const canProcess = canProcessPaymentRequisitions(user);
    const nowIso = new Date().toISOString();
    const open = item.status === 'ENVIADA' || item.status === 'EM_ANALISE';

    if (acao === 'cancelar') {
      if (!isOwner || !(open || item.status === 'DEVOLVIDA')) {
        res.status(403).json({ error: 'Só quem solicitou pode cancelar, e antes do pagamento.' });
        return;
      }
      item.status = 'CANCELADA';
      item.motivo = nota || undefined;
    } else if (acao === 'reenviar') {
      if (!isOwner || item.status !== 'DEVOLVIDA') {
        res.status(403).json({ error: 'Só é possível reenviar uma requisição devolvida.' });
        return;
      }
      const body = req.body || {};
      if (body.descricao !== undefined) {
        const d = cleanText(body.descricao, 2000);
        if (d.length >= 5) item.descricao = d;
      }
      if (body.valor !== undefined) {
        const cents = parseValueToCents(body.valor);
        if (cents > 0 && cents <= MAX_VALUE_CENTS) item.valorCentavos = cents;
      }
      if (body.beneficiario) {
        item.beneficiario = {
          nome: cleanText(body.beneficiario.nome, 120) || item.beneficiario.nome,
          documento: cleanText(body.beneficiario.documento, 20) || undefined,
          chavePix: cleanText(body.beneficiario.chavePix, 140) || undefined,
          dadosBancarios: cleanText(body.beneficiario.dadosBancarios, 300) || undefined,
          telefone: cleanText(body.beneficiario.telefone, 20) || undefined,
        };
      }
      item.status = 'ENVIADA';
      item.responsavel = undefined;
    } else if (acao === 'assumir') {
      if (!canProcess || !open) {
        res.status(403).json({ error: 'Somente o Financeiro pode assumir requisições em aberto.' });
        return;
      }
      item.status = 'EM_ANALISE';
      item.responsavel = { id: user.id, name: user.name };
    } else if (acao === 'devolver' || acao === 'recusar') {
      if (!canProcess || !open) {
        res.status(403).json({ error: 'Somente o Financeiro pode devolver ou recusar requisições em aberto.' });
        return;
      }
      if (nota.length < 5) {
        res.status(400).json({ error: 'Explique o motivo (mínimo 5 caracteres).' });
        return;
      }
      item.status = acao === 'devolver' ? 'DEVOLVIDA' : 'RECUSADA';
      item.motivo = nota;
      item.responsavel = { id: user.id, name: user.name };
    } else if (acao === 'pagar') {
      if (!canProcess || !open) {
        res.status(403).json({ error: 'Somente o Financeiro pode registrar o pagamento.' });
        return;
      }
      const forma = cleanText(req.body?.forma, 40) || 'PIX';
      const dataPagamento = cleanText(req.body?.dataPagamento, 10) || nowIso.slice(0, 10);
      const valorPago = req.body?.valorPago !== undefined ? parseValueToCents(req.body.valorPago) : item.valorCentavos;
      if (valorPago <= 0 || valorPago > MAX_VALUE_CENTS) {
        res.status(400).json({ error: 'Valor pago inválido.' });
        return;
      }
      let comprovante: PaymentRequisitionFile | undefined;
      if (req.body?.comprovante?.dataUrl) {
        const d = decodeUpload(req.body.comprovante);
        if ('error' in d) {
          res.status(400).json({ error: d.error });
          return;
        }
        try {
          comprovante = storeFile(d.buf, d.fileName, d.meta!);
        } catch {
          res.status(500).json({ error: 'Não foi possível salvar o comprovante.' });
          return;
        }
      } else {
        res.status(400).json({ error: 'Anexe o comprovante do banco (foto ou PDF).' });
        return;
      }
      item.status = 'PAGA';
      item.responsavel = item.responsavel || { id: user.id, name: user.name };
      item.pagamento = {
        pagoEmIso: nowIso,
        dataPagamento,
        forma,
        valorPagoCentavos: valorPago,
        observacao: nota || undefined,
        pagoPor: { id: user.id, name: user.name },
        comprovante,
        codigoAutenticacao: buildAuthenticationCode(item.id, nowIso, valorPago),
      };
    } else {
      res.status(400).json({ error: 'Ação desconhecida.' });
      return;
    }

    item.updatedAtIso = nowIso;
    const label: Record<string, string> = {
      cancelar: 'Requisição cancelada pelo solicitante',
      reenviar: 'Requisição corrigida e reenviada',
      assumir: 'Financeiro assumiu a análise',
      devolver: 'Devolvida para ajuste',
      recusar: 'Requisição recusada',
      pagar: `Pagamento realizado (${item.pagamento ? formatBrl(item.pagamento.valorPagoCentavos) : ''})`,
    };
    item.historico.push({ atIso: nowIso, byName: user.name, acao: label[acao], nota: nota || undefined });
    appendAuditLog(user.id, user.name, user.accessLevel, 'REQUISICAO_PAGAMENTO_' + acao.toUpperCase(), `${item.numero} → ${STATUS_LABEL[item.status]}`, req.ip);
    await persist(item);

    if (!isOwner) {
      const subtitle =
        item.status === 'PAGA'
          ? `${formatBrl(item.pagamento!.valorPagoCentavos)} pago a ${item.beneficiario.nome}. Comprovante disponível.`
          : item.motivo || `Situação: ${STATUS_LABEL[item.status]}`;
      notifyRequester(item, `Requisição ${item.numero}: ${STATUS_LABEL[item.status]}`, subtitle, item.status === 'PAGA' ? 'blue' : item.status === 'EM_ANALISE' ? 'yellow' : 'red');
    } else if (acao === 'reenviar') {
      for (const p of processors()) {
        pushPortalNotification({
          recipientId: p.id,
          title: `Requisição ${item.numero} corrigida`,
          subtitle: `${user.name} reenviou após ajuste.`,
          targetSection: 'solicitacoes',
          targetId: item.id,
          dedupeKey: `preq:${item.id}:reenvio:${nowIso}`,
        });
      }
    }
    res.json({ ok: true, item });
  });

  // Excluir uma requisição (inclusive paga, com recibo): somente o Administrador, confirmando a própria senha
  app.delete('/api/requisicoes-pagamento/:id', requireApprovedSession, async (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser!;
    if (user.accessLevel !== 'ADMINISTRADOR') {
      res.status(403).json({ error: 'Somente o Administrador pode excluir requisições de pagamento.' });
      return;
    }
    const verifyFn = (req as any).app?.locals?.verifyUserPassword;
    if (typeof verifyFn !== 'function' || !(await verifyFn(user.id, String(req.body?.senha || '')))) {
      res.status(403).json({ error: 'Senha incorreta. Exclusão não autorizada.' });
      return;
    }
    const idx = store().findIndex((r) => r.id === String(req.params.id || ''));
    if (idx < 0) {
      res.status(404).json({ error: 'Requisição não encontrada.' });
      return;
    }
    const [item] = store().splice(idx, 1);
    const motivo = cleanText(req.body?.motivo, 300);
    for (const f of [...item.anexos, ...(item.pagamento?.comprovante ? [item.pagamento.comprovante] : [])]) {
      const ext = f.mimeType === 'application/pdf' ? 'pdf' : f.mimeType === 'image/png' ? 'png' : f.mimeType === 'image/webp' ? 'webp' : 'jpg';
      try {
        fs.rmSync(path.join(FILES_DIR(), `${f.id}.${ext}`), { force: true });
      } catch {
        /* segue */
      }
    }
    appendAuditLog(
      user.id,
      user.name,
      user.accessLevel,
      'REQUISICAO_PAGAMENTO_EXCLUIDA',
      `${item.numero} (${STATUS_LABEL[item.status]}, ${formatBrl(item.pagamento?.valorPagoCentavos ?? item.valorCentavos)}) excluída${motivo ? ` · motivo: ${motivo}` : ''}`,
      req.ip
    );
    void persistDocumentRowToNeon(COLLECTION, item.id, { ...item, removida: true, removidaEmIso: new Date().toISOString(), removidaPor: user.name });
    await saveDatabaseAsync(dbState);
    res.json({ ok: true });
  });

  // Abrir anexo/comprovante (solicitante, Financeiro, Diretoria e Administrador)
  app.get('/api/requisicoes-pagamento/:id/arquivos/:fileId', requireApprovedSession, async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = req.sessionUser!;
    const item = store().find((r) => r.id === String(req.params.id || ''));
    const fileId = String(req.params.fileId || '');
    const file = item ? [...item.anexos, ...(item.pagamento?.comprovante ? [item.pagamento.comprovante] : [])].find((f) => f.id === fileId) : undefined;
    if (!item || !file || !canSeePaymentRequisition(user, item)) {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
      return;
    }
    const ext = file.mimeType === 'application/pdf' ? 'pdf' : file.mimeType === 'image/png' ? 'png' : file.mimeType === 'image/webp' ? 'webp' : 'jpg';
    const storageName = `${file.id}.${ext}`;
    let buffer: Buffer | null = null;
    try {
      const full = path.join(FILES_DIR(), storageName);
      if (fs.existsSync(full)) buffer = fs.readFileSync(full);
    } catch {
      buffer = null;
    }
    if (!buffer) {
      const asset = await getSystemAssetFromNeon(storageName).catch(() => null);
      if (asset?.buffer) {
        buffer = asset.buffer;
        try {
          fs.mkdirSync(FILES_DIR(), { recursive: true });
          fs.writeFileSync(path.join(FILES_DIR(), storageName), buffer, { mode: 0o600 });
        } catch {
          /* serve da memória */
        }
      }
    }
    if (!buffer) {
      res.status(404).json({ error: 'Arquivo indisponível no servidor.' });
      return;
    }
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
    res.send(buffer);
  });
}
