import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express } from 'express';
import type { Employee } from '../types/index.ts';
import { resolveDataRoot } from './dataRoot.ts';
import { scheduleJsonFileWrite } from './localJsonWriter.ts';
import {
  canUseNeonDatabase,
  persistDocumentRowToNeon,
  loadDocumentRowsPageFromNeon,
  persistSystemAssetToNeon,
  getSystemAssetFromNeon,
} from '../../neon.ts';
import { markDirectMessageNotificationsRead, pushDirectMessageNotification } from './unifiedFreightEngine.ts';

/**
 * Mensagens diretas entre colaboradores (substitui o chat antigo).
 * - Uma conversa por par de pessoas; só os dois participantes leem (nem o Administrador).
 * - Um arquivo por conversa em data/direct-messages/ e uma linha por conversa no banco
 *   (rodovar_documents, collection 'dm_conversation').
 * - Guarda as últimas MAX_MESSAGES mensagens de cada conversa.
 */
export interface DirectMessage {
  id: string;
  fromId: string;
  toId: string;
  text: string;
  createdAtIso: string;
  readAtIso?: string;
  /** Apagada pelo remetente: o texto é removido e os dois veem "Mensagem apagada". */
  deletedAtIso?: string;
  /** Arquivo, foto ou mensagem de voz enviada junto (no máximo um por mensagem). */
  attachment?: DirectMessageAttachment;
}

export interface DirectMessageAttachment {
  id: string;
  kind: 'imagem' | 'audio' | 'arquivo';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec?: number;
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const FILES_DIR = () => path.join(DIR, 'files');

/** Identifica o tipo real do arquivo pelos primeiros bytes (bloqueia HTML, SVG, scripts e executáveis). */
function detectAttachmentType(buf: Buffer, fileName: string): { mimeType: string; ext: string; kind: DirectMessageAttachment['kind'] } | null {
  if (buf.length < 12) return null;
  const head = buf.subarray(0, 512).toString('latin1').toLowerCase();
  if (/^\s*(<!doctype|<html|<svg|<\?xml|<script)/.test(head) || head.includes('<svg')) return null;
  const b = buf;
  const ascii = (start: number, len: number) => b.subarray(start, start + len).toString('latin1');
  const lowerName = fileName.toLowerCase();
  if (ascii(0, 4) === '%PDF') return { mimeType: 'application/pdf', ext: 'pdf', kind: 'arquivo' };
  if (b[0] === 0x89 && ascii(1, 3) === 'PNG') return { mimeType: 'image/png', ext: 'png', kind: 'imagem' };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mimeType: 'image/jpeg', ext: 'jpg', kind: 'imagem' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return { mimeType: 'image/webp', ext: 'webp', kind: 'imagem' };
  if (ascii(0, 4) === 'GIF8') return { mimeType: 'image/gif', ext: 'gif', kind: 'imagem' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE') return { mimeType: 'audio/wav', ext: 'wav', kind: 'audio' };
  if (ascii(0, 4) === 'OggS') return { mimeType: 'audio/ogg', ext: 'ogg', kind: 'audio' };
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { mimeType: 'audio/webm', ext: 'webm', kind: 'audio' };
  if (ascii(4, 4) === 'ftyp') {
    // MP4/M4A (gravação do iPhone) — trata como áudio quando vem do gravador ou com extensão de áudio
    const isAudio = /\.(m4a|mp4a|aac)$/.test(lowerName) || /voz|audio|áudio/.test(lowerName);
    return isAudio ? { mimeType: 'audio/mp4', ext: 'm4a', kind: 'audio' } : { mimeType: 'video/mp4', ext: 'mp4', kind: 'arquivo' };
  }
  if (ascii(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return { mimeType: 'audio/mpeg', ext: 'mp3', kind: 'audio' };
  // Planilhas e documentos do Office (formato zip) e texto simples
  if (b[0] === 0x50 && b[1] === 0x4b && /\.(xlsx|docx|pptx)$/.test(lowerName)) {
    const ext = lowerName.split('.').pop() as string;
    const mime =
      ext === 'xlsx'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : ext === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    return { mimeType: mime, ext, kind: 'arquivo' };
  }
  if (/\.(txt|csv)$/.test(lowerName) && !buf.subarray(0, 4096).includes(0)) {
    const ext = lowerName.endsWith('.csv') ? 'csv' : 'txt';
    return { mimeType: ext === 'csv' ? 'text/csv' : 'text/plain', ext, kind: 'arquivo' };
  }
  return null;
}

interface Conversation {
  id: string; // dm:<menorId>:<maiorId>
  participantIds: [string, string];
  messages: DirectMessage[];
  updatedAtIso: string;
  /** "Excluir conversa": a partir desta data, só some para quem excluiu (o outro mantém o histórico). */
  clearedAt?: Record<string, string>;
}

/** Mensagens que o usuário ainda vê (depois de "excluir conversa", só as novas). */
function visibleFor(conv: Conversation, userId: string): DirectMessage[] {
  const cleared = conv.clearedAt?.[userId];
  return cleared ? conv.messages.filter((m) => m.createdAtIso > cleared) : conv.messages;
}

const MAX_MESSAGES = 2000;
const MAX_TEXT = 2000;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 30;

const DIR = path.join(resolveDataRoot(), 'data', 'direct-messages');
const conversations = new Map<string, Conversation>();
/** id do anexo -> id da conversa (para conferir quem pode baixar). */
const attachmentIndex = new Map<string, string>();

function indexAttachments(conv: Conversation) {
  for (const m of conv.messages) if (m.attachment) attachmentIndex.set(m.attachment.id, conv.id);
}

function attachmentLabel(att?: DirectMessageAttachment): string {
  if (!att) return '';
  if (att.kind === 'audio') return 'Mensagem de voz';
  if (att.kind === 'imagem') return 'Foto';
  return `Arquivo: ${att.fileName}`;
}
const rateWindows = new Map<string, { start: number; count: number }>();
let loaded = false;

export function conversationIdFor(a: string, b: string): string {
  const [x, y] = [a, b].sort();
  return `dm:${x}:${y}`;
}

function fileFor(id: string): string {
  return path.join(DIR, id.replace(/[^a-zA-Z0-9_-]/g, '_') + '.json');
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  try {
    if (!fs.existsSync(DIR)) return;
    for (const name of fs.readdirSync(DIR)) {
      if (!name.endsWith('.json')) continue;
      try {
        const conv = JSON.parse(fs.readFileSync(path.join(DIR, name), 'utf8')) as Conversation;
        if (conv?.id && Array.isArray(conv.messages) && Array.isArray(conv.participantIds)) {
          conversations.set(conv.id, conv);
          indexAttachments(conv);
        }
      } catch {
        // arquivo ilegível: ignora
      }
    }
  } catch {
    // pasta inacessível
  }
}

/** Recuperação: sem conversas no disco e com banco configurado, restaura do banco. */
export async function restoreDirectMessagesFromDatabaseIfEmpty(): Promise<number> {
  ensureLoaded();
  if (conversations.size > 0 || !canUseNeonDatabase()) return 0;
  let after = '';
  let restored = 0;
  for (;;) {
    const page = await loadDocumentRowsPageFromNeon('dm_conversation', after, 500);
    if (page.length === 0) break;
    for (const row of page) {
      const conv = row.payload as Conversation;
      if (conv?.id && Array.isArray(conv.messages)) {
        conversations.set(conv.id, conv);
        indexAttachments(conv);
        save(conv, false);
        restored++;
      }
    }
    after = page[page.length - 1].id;
  }
  return restored;
}

function save(conv: Conversation, toDatabase = true): void {
  fs.mkdirSync(DIR, { recursive: true });
  scheduleJsonFileWrite(fileFor(conv.id), () => conversations.get(conv.id) || conv, { mode: 0o600 });
  if (toDatabase) void persistDocumentRowToNeon('dm_conversation', conv.id, conv);
}

function isReachableUser(u: Employee | undefined): u is Employee {
  return Boolean(u && u.active !== false && u.approvalStatus === 'APROVADO');
}

function publicUser(u: Employee) {
  return {
    id: u.id,
    name: u.name,
    roleTitle: u.roleTitle,
    department: u.department,
    avatar: u.avatar || '/assets/default-avatar.png',
  };
}

function unreadFor(conv: Conversation, userId: string): number {
  let n = 0;
  for (const m of visibleFor(conv, userId)) {
    if (m.toId === userId && !m.readAtIso && !m.deletedAtIso) n++;
  }
  return n;
}

export function registerDirectMessages(
  app: Express,
  requireApprovedSession: any,
  getUsers: () => Employee[]
): void {
  ensureLoaded();
  const findUser = (id: string) => getUsers().find((u) => u.id === id);
  const noStore = (res: any) => res.setHeader('Cache-Control', 'no-store');

  // Minhas conversas (com o outro participante, última mensagem e não lidas)
  app.get('/api/mensagens/conversas', requireApprovedSession, (req: any, res: any) => {
    noStore(res);
    const me = req.sessionUser as Employee;
    const list = [];
    for (const conv of conversations.values()) {
      if (!conv.participantIds.includes(me.id)) continue;
      const otherId = conv.participantIds[0] === me.id ? conv.participantIds[1] : conv.participantIds[0];
      const other = findUser(otherId);
      if (!other) continue;
      const visible = visibleFor(conv, me.id);
      if (visible.length === 0 && conv.clearedAt?.[me.id]) continue; // conversa excluída e sem novidades
      const last = visible[visible.length - 1];
      list.push({
        conversationId: conv.id,
        other: publicUser(other),
        lastMessage: last
          ? {
              text: last.deletedAtIso
                ? 'Mensagem apagada'
                : (last.text || attachmentLabel(last.attachment)).slice(0, 140),
              fromMe: last.fromId === me.id,
              createdAtIso: last.createdAtIso,
            }
          : null,
        unread: unreadFor(conv, me.id),
        updatedAtIso: conv.updatedAtIso,
      });
    }
    list.sort((a, b) => String(b.updatedAtIso).localeCompare(String(a.updatedAtIso)));
    res.json({ ok: true, conversations: list });
  });

  // Total de não lidas (para os avisos do menu)
  app.get('/api/mensagens/nao-lidas', requireApprovedSession, (req: any, res: any) => {
    noStore(res);
    const me = req.sessionUser as Employee;
    const porRemetente: Record<string, number> = {};
    let total = 0;
    for (const conv of conversations.values()) {
      if (!conv.participantIds.includes(me.id)) continue;
      const n = unreadFor(conv, me.id);
      if (n > 0) {
        const otherId = conv.participantIds[0] === me.id ? conv.participantIds[1] : conv.participantIds[0];
        porRemetente[otherId] = n;
        total += n;
      }
    }
    res.json({ ok: true, total, porRemetente });
  });

  // Mensagens com uma pessoa (mais recentes; ?antes=<iso> para carregar anteriores)
  app.get('/api/mensagens/com/:userId', requireApprovedSession, (req: any, res: any) => {
    noStore(res);
    const me = req.sessionUser as Employee;
    const otherId = String(req.params.userId || '');
    const other = findUser(otherId);
    if (!other || otherId === me.id) {
      res.status(404).json({ error: 'Colaborador não encontrado.' });
      return;
    }
    const conv = conversations.get(conversationIdFor(me.id, otherId));
    const limit = Math.min(100, Math.max(1, Number(req.query.limite) || 50));
    const before = String(req.query.antes || '');
    let msgs = conv ? visibleFor(conv, me.id) : [];
    if (before) msgs = msgs.filter((m) => m.createdAtIso < before);
    const page = msgs.slice(-limit);
    res.json({
      ok: true,
      other: publicUser(other),
      messages: page,
      hasMore: msgs.length > page.length,
    });
  });

  // Enviar mensagem
  app.post('/api/mensagens/com/:userId', requireApprovedSession, (req: any, res: any) => {
    noStore(res);
    const me = req.sessionUser as Employee;
    const otherId = String(req.params.userId || '');
    if (otherId === me.id) {
      res.status(400).json({ error: 'Não é possível enviar mensagem para você mesmo.' });
      return;
    }
    const other = findUser(otherId);
    if (!isReachableUser(other)) {
      res.status(404).json({ error: 'Colaborador não encontrado ou inativo.' });
      return;
    }
    const text = String(req.body?.texto ?? '').replace(/\r\n/g, '\n').trim();
    // Anexo opcional (arquivo, foto ou mensagem de voz) enviado como data URL
    const rawAnexo = req.body?.anexo;
    let attachmentBuf: Buffer | null = null;
    let attachmentMeta: DirectMessageAttachment | undefined;
    if (rawAnexo && typeof rawAnexo.dataUrl === 'string') {
      const dataUrl: string = rawAnexo.dataUrl;
      const comma = dataUrl.indexOf(',');
      if (!dataUrl.startsWith('data:') || comma < 0) {
        res.status(400).json({ error: 'Arquivo inválido.' });
        return;
      }
      try {
        attachmentBuf = Buffer.from(dataUrl.slice(comma + 1), 'base64');
      } catch {
        res.status(400).json({ error: 'Não foi possível ler o arquivo enviado.' });
        return;
      }
      if (attachmentBuf.length > MAX_ATTACHMENT_BYTES) {
        res.status(413).json({ error: 'Arquivo acima de 10 MB. Envie um arquivo menor.' });
        return;
      }
      const fileName = String(rawAnexo.fileName || 'arquivo').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120) || 'arquivo';
      const detected = detectAttachmentType(attachmentBuf, fileName);
      if (!detected) {
        res.status(400).json({
          error: 'Tipo de arquivo não permitido. Envie foto, PDF, áudio, planilha/documento do Office ou texto.',
          code: 'INVALID_DM_ATTACHMENT',
        });
        return;
      }
      const isVoice = rawAnexo.voz === true;
      attachmentMeta = {
        id: `dmf-${crypto.randomUUID()}`,
        kind: isVoice && (detected.kind === 'audio' || detected.mimeType === 'video/mp4') ? 'audio' : detected.kind,
        fileName,
        mimeType: isVoice && detected.mimeType === 'video/mp4' ? 'audio/mp4' : detected.mimeType,
        sizeBytes: attachmentBuf.length,
        durationSec: Number.isFinite(Number(rawAnexo.duracaoSeg)) ? Math.max(0, Math.min(600, Math.round(Number(rawAnexo.duracaoSeg)))) : undefined,
      };
    }
    if (!text && !attachmentMeta) {
      res.status(400).json({ error: 'Escreva a mensagem ou anexe um arquivo antes de enviar.' });
      return;
    }
    if (text.length > MAX_TEXT) {
      res.status(400).json({ error: `Mensagem muito longa (máximo ${MAX_TEXT} caracteres).` });
      return;
    }
    const now = Date.now();
    const win = rateWindows.get(me.id);
    if (!win || now - win.start > RATE_WINDOW_MS) rateWindows.set(me.id, { start: now, count: 1 });
    else if (++win.count > RATE_MAX) {
      res.status(429).json({ error: 'Muitas mensagens em pouco tempo. Aguarde um instante.' });
      return;
    }
    const id = conversationIdFor(me.id, otherId);
    let conv = conversations.get(id);
    if (!conv) {
      const pair = [me.id, otherId].sort() as [string, string];
      conv = { id, participantIds: pair, messages: [], updatedAtIso: new Date().toISOString() };
      conversations.set(id, conv);
    }
    // Reenvio idempotente (rede instável): mesma chave não duplica a mensagem
    const clientKey = String(req.body?.chave || req.headers['x-idempotency-key'] || '').slice(0, 80);
    const msgId = clientKey ? `msg-${crypto.createHash('sha1').update(me.id + ':' + clientKey).digest('hex').slice(0, 20)}` : `msg-${crypto.randomUUID()}`;
    const existing = conv.messages.find((m) => m.id === msgId);
    if (existing) {
      res.json({ ok: true, message: existing, duplicate: true });
      return;
    }
    if (attachmentMeta && attachmentBuf) {
      const ext = attachmentMeta.mimeType.split('/')[1]?.replace(/[^a-z0-9.]/g, '').slice(0, 12) || 'bin';
      const storageName = `${attachmentMeta.id}.${ext}`;
      try {
        fs.mkdirSync(FILES_DIR(), { recursive: true });
        fs.writeFileSync(path.join(FILES_DIR(), storageName), attachmentBuf, { mode: 0o600 });
      } catch {
        res.status(500).json({ error: 'Não foi possível salvar o arquivo no servidor.' });
        return;
      }
      void persistSystemAssetToNeon({
        id: storageName,
        slot: 'dmAttachment',
        mimeType: attachmentMeta.mimeType,
        dataBase64: attachmentBuf.toString('base64'),
      });
      attachmentIndex.set(attachmentMeta.id, id);
    }
    const message: DirectMessage = {
      id: msgId,
      fromId: me.id,
      toId: otherId,
      text,
      createdAtIso: new Date().toISOString(),
      ...(attachmentMeta ? { attachment: attachmentMeta } : {}),
    };
    conv.messages.push(message);
    if (conv.messages.length > MAX_MESSAGES) conv.messages.splice(0, conv.messages.length - MAX_MESSAGES);
    conv.updatedAtIso = message.createdAtIso;
    save(conv);
    pushDirectMessageNotification({
      recipientId: otherId,
      senderId: me.id,
      senderName: me.name,
      messageId: message.id,
      preview: text || attachmentLabel(attachmentMeta),
    });
    res.status(201).json({ ok: true, message });
  });

  // Baixar/abrir um anexo (só os dois participantes da conversa)
  app.get('/api/mensagens/anexos/:attachmentId', requireApprovedSession, async (req: any, res: any) => {
    noStore(res);
    const me = req.sessionUser as Employee;
    const attId = String(req.params.attachmentId || '');
    const convId = attachmentIndex.get(attId);
    const conv = convId ? conversations.get(convId) : undefined;
    const message = conv?.messages.find((m) => m.attachment?.id === attId);
    if (!conv || !message?.attachment || !conv.participantIds.includes(me.id)) {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
      return;
    }
    const att = message.attachment;
    let buffer: Buffer | null = null;
    try {
      const dir = FILES_DIR();
      const name = fs.existsSync(dir) ? fs.readdirSync(dir).find((n) => n.startsWith(att.id + '.')) : undefined;
      if (name) buffer = fs.readFileSync(path.join(dir, name));
    } catch {
      buffer = null;
    }
    if (!buffer) {
      // Recuperação: arquivo não está no disco (ex.: servidor novo) — busca a cópia do banco
      const ext = att.mimeType.split('/')[1]?.replace(/[^a-z0-9.]/g, '').slice(0, 12) || 'bin';
      const asset = await getSystemAssetFromNeon(`${att.id}.${ext}`).catch(() => null);
      if (asset?.buffer) {
        buffer = asset.buffer;
        try {
          fs.mkdirSync(FILES_DIR(), { recursive: true });
          fs.writeFileSync(path.join(FILES_DIR(), `${att.id}.${ext}`), buffer, { mode: 0o600 });
        } catch {
          // segue servindo da memória
        }
      }
    }
    if (!buffer) {
      res.status(404).json({ error: 'Arquivo indisponível no servidor.' });
      return;
    }
    const inline = att.kind === 'imagem' || att.kind === 'audio' || att.mimeType === 'application/pdf';
    res.setHeader('Content-Type', att.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(att.fileName)}`
    );
    res.send(buffer);
  });

  // Apagar uma mensagem (só quem enviou): os dois passam a ver "Mensagem apagada"
  app.delete('/api/mensagens/com/:userId/mensagens/:messageId', requireApprovedSession, (req: any, res: any) => {
    noStore(res);
    const me = req.sessionUser as Employee;
    const otherId = String(req.params.userId || '');
    const conv = conversations.get(conversationIdFor(me.id, otherId));
    const message = conv?.messages.find((m) => m.id === String(req.params.messageId || ''));
    if (!conv || !message) {
      res.status(404).json({ error: 'Mensagem não encontrada.' });
      return;
    }
    if (message.fromId !== me.id) {
      res.status(403).json({ error: 'Só quem enviou pode apagar a mensagem.' });
      return;
    }
    if (!message.deletedAtIso) {
      message.text = '';
      message.deletedAtIso = new Date().toISOString();
      if (message.attachment) {
        const att = message.attachment;
        attachmentIndex.delete(att.id);
        try {
          for (const name of fs.existsSync(FILES_DIR()) ? fs.readdirSync(FILES_DIR()) : []) {
            if (name.startsWith(att.id + '.')) fs.unlinkSync(path.join(FILES_DIR(), name));
          }
        } catch {
          // arquivo já removido
        }
        delete message.attachment;
      }
      save(conv);
      markDirectMessageNotificationsRead(otherId, me.id);
    }
    res.json({ ok: true, message });
  });

  // Excluir conversa: some só para quem excluiu (o outro participante mantém o histórico)
  app.delete('/api/mensagens/com/:userId', requireApprovedSession, (req: any, res: any) => {
    noStore(res);
    const me = req.sessionUser as Employee;
    const otherId = String(req.params.userId || '');
    const conv = conversations.get(conversationIdFor(me.id, otherId));
    if (!conv) {
      res.json({ ok: true, cleared: 0 });
      return;
    }
    const nowIso = new Date().toISOString();
    const cleared = visibleFor(conv, me.id).length;
    for (const m of conv.messages) {
      if (m.toId === me.id && !m.readAtIso) m.readAtIso = nowIso;
    }
    conv.clearedAt = { ...(conv.clearedAt || {}), [me.id]: nowIso };
    save(conv);
    markDirectMessageNotificationsRead(me.id, otherId);
    res.json({ ok: true, cleared });
  });

  // Marcar como lidas as mensagens recebidas dessa pessoa
  app.post('/api/mensagens/com/:userId/lidas', requireApprovedSession, (req: any, res: any) => {
    noStore(res);
    const me = req.sessionUser as Employee;
    const otherId = String(req.params.userId || '');
    const conv = conversations.get(conversationIdFor(me.id, otherId));
    let marked = 0;
    if (conv) {
      const nowIso = new Date().toISOString();
      for (const m of conv.messages) {
        if (m.toId === me.id && !m.readAtIso) {
          m.readAtIso = nowIso;
          marked++;
        }
      }
      if (marked > 0) save(conv);
    }
    markDirectMessageNotificationsRead(me.id, otherId);
    res.json({ ok: true, marked });
  });
}
