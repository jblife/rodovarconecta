import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { once } from 'node:events';
import type { Express } from 'express';
import express from 'express';
import { resolveDataRoot } from './dataRoot.ts';
import { flushAllJsonFileWritesSync } from './localJsonWriter.ts';

/**
 * Backups completos do servidor (Administração › Backups).
 *
 * - O que entra: a pasta data/ inteira e as imagens/documentos enviados (public/uploads) — usuários,
 *   fretes, pagamentos, comprovantes, anexos, fotos de motoristas e de perfil, PDFs corporativos,
 *   mural, agenda, solicitações, frota e fotos, mensagens, RH criptografado etc.).
 * - O que NÃO entra: segredos (data/.session-secret e a chave de criptografia do RH) e arquivos temporários.
 *   Na restauração esses segredos são preservados do servidor atual.
 * - Formato: .tar.gz padrão (abre no 7-Zip/WinRAR), com o manifesto RODOVAR-BACKUP.json no fim
 *   contendo o SHA-256 de cada arquivo, usado na verificação de integridade.
 * - Restauração: é agendada e aplicada no próximo início do servidor (restoreOnBoot.ts), antes de
 *   qualquer dado ser carregado. Antes, um backup de segurança do estado atual é criado.
 * - Automático: um backup por dia (padrão 02:00, horário de Brasília) e mantém os últimos 14 automáticos.
 */

export const BACKUP_MANIFEST_NAME = 'RODOVAR-BACKUP.json';
export const BACKUP_FORMAT = 'rodovar-backup-v1';
const SECRET_RELATIVE_PATHS = new Set(['data/.session-secret', 'data/rh-external/encryption.key']);
/** Pastas que entram no backup: os dados e as imagens/documentos enviados (fotos de perfil, capas, PDFs). */
export const BACKUP_PREFIXES = ['data/', 'public/uploads/'];
export const isBackupPath = (name: string) =>
  !name.startsWith('/') && !name.split('/').includes('..') && BACKUP_PREFIXES.some((p) => name.startsWith(p));
export function uploadsRoot(): string {
  return path.join(resolveDataRoot(), 'public', 'uploads');
}
const AUTO_KEEP = Math.max(3, Number(process.env.RODOVAR_BACKUP_KEEP || 14));
const AUTO_HOUR = Math.min(23, Math.max(0, Number(process.env.RODOVAR_BACKUP_HOUR ?? 2)));
const MAX_UPLOAD_BYTES = Math.max(50, Number(process.env.RODOVAR_BACKUP_MAX_UPLOAD_MB || 2048)) * 1024 * 1024;

export type BackupKind = 'manual' | 'automatico' | 'seguranca' | 'importado';

export interface BackupEntry {
  id: string;
  fileName: string;
  kind: BackupKind;
  createdAtIso: string;
  createdBy: string;
  sizeBytes: number;
  fileCount: number;
  dataBytes: number;
  counts: Record<string, number>;
  verifiedAtIso?: string;
  verifiedOk?: boolean;
  note?: string;
}

interface BackupIndex {
  entries: BackupEntry[];
  lastAutoIso?: string;
  /** Última vez que um administrador baixou uma cópia (guardar fora do servidor). */
  lastDownloadIso?: string;
  lastAutoError?: { atIso: string; message: string };
  /** Plano B: última cópia do backup na pasta de segurança (RODOVAR_BACKUP_COPY_DIR). */
  lastOffsiteIso?: string;
  lastOffsiteError?: { atIso: string; message: string };
}

export interface BackupSchedule {
  enabled: boolean;
  hour: number;
  keep: number;
  /** Desligado pela variável RODOVAR_DISABLE_AUTO_BACKUP (não dá para ligar pela tela). */
  lockedByEnv: boolean;
}

function scheduleFile(): string {
  return path.join(backupsDir(), 'agenda.json');
}

export function sanitizeSchedule(raw: any): { enabled: boolean; hour: number; keep: number } {
  const hour = Math.round(Number(raw?.hour));
  const keep = Math.round(Number(raw?.keep));
  return {
    enabled: raw?.enabled !== false,
    hour: Number.isFinite(hour) ? Math.min(23, Math.max(0, hour)) : AUTO_HOUR,
    keep: Number.isFinite(keep) ? Math.min(90, Math.max(3, keep)) : AUTO_KEEP,
  };
}

export function getSchedule(): BackupSchedule {
  const lockedByEnv = process.env.RODOVAR_DISABLE_AUTO_BACKUP === '1';
  let saved: any = {};
  try {
    saved = JSON.parse(fs.readFileSync(scheduleFile(), 'utf8'));
  } catch {
    /* usa o padrão */
  }
  const s = sanitizeSchedule({ enabled: true, hour: AUTO_HOUR, keep: AUTO_KEEP, ...saved });
  return { ...s, enabled: lockedByEnv ? false : s.enabled, lockedByEnv };
}

export interface PendingRestore {
  backupId: string;
  fileName: string;
  requestedAtIso: string;
  requestedBy: string;
  safetyBackupId: string;
  /** 'mesclar' = só traz o que falta (padrão do "Restaurar agora"); 'substituir' = troca tudo. */
  modo?: 'mesclar' | 'substituir';
}

export function backupRoot(): string {
  return path.join(resolveDataRoot(), 'data');
}

export function backupsDir(): string {
  return process.env.RODOVAR_BACKUP_DIR ? path.resolve(process.env.RODOVAR_BACKUP_DIR) : path.join(resolveDataRoot(), 'backups');
}

export function pendingRestoreFile(): string {
  return path.join(backupsDir(), 'restauracao-pendente.json');
}

function indexFile(): string {
  return path.join(backupsDir(), 'index.json');
}

function readIndex(): BackupIndex {
  try {
    const idx = JSON.parse(fs.readFileSync(indexFile(), 'utf8')) as BackupIndex;
    if (Array.isArray(idx.entries)) {
      // Remove do índice arquivos que não existem mais
      idx.entries = idx.entries.filter((e) => fs.existsSync(path.join(backupsDir(), e.fileName)));
      return idx;
    }
  } catch {
    /* índice ausente ou ilegível */
  }
  return { entries: [] };
}

function writeIndex(idx: BackupIndex): void {
  fs.mkdirSync(backupsDir(), { recursive: true });
  const tmp = indexFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(idx, null, 2));
  fs.renameSync(tmp, indexFile());
}

function safeId(id: string): string {
  return String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
}

// ── TAR (ustar) mínimo ────────────────────────────────────────────────

function octal(value: number, length: number): string {
  return value.toString(8).padStart(length - 1, '0') + '\0';
}

function tarHeader(name: string, size: number, mtimeMs: number): Buffer {
  const header = Buffer.alloc(512, 0);
  let fileName = name;
  let prefix = '';
  if (Buffer.byteLength(fileName) > 100) {
    const cut = name.lastIndexOf('/', 154);
    prefix = name.slice(0, cut);
    fileName = name.slice(cut + 1);
    if (Buffer.byteLength(fileName) > 100 || Buffer.byteLength(prefix) > 155) throw new Error(`Caminho muito longo para o backup: ${name}`);
  }
  header.write(fileName, 0, 100, 'utf8');
  header.write(octal(0o644, 8), 100, 8, 'ascii');
  header.write(octal(0, 8), 108, 8, 'ascii');
  header.write(octal(0, 8), 116, 8, 'ascii');
  header.write(octal(size, 12), 124, 12, 'ascii');
  header.write(octal(Math.floor(mtimeMs / 1000), 12), 136, 12, 'ascii');
  header.write('        ', 148, 8, 'ascii');
  header.write('0', 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  header.write(prefix, 345, 155, 'utf8');
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += header[i];
  header.write(octal(sum, 7) + ' ', 148, 8, 'ascii');
  return header;
}

function parseTarHeader(block: Buffer): { name: string; size: number; type: string } | null {
  if (block.every((b) => b === 0)) return null;
  const str = (start: number, len: number) => block.subarray(start, start + len).toString('utf8').replace(/\0.*$/s, '');
  const name = str(0, 100);
  const prefix = str(345, 155);
  const size = parseInt(str(124, 12).trim() || '0', 8);
  const type = str(156, 1) || '0';
  return { name: prefix ? `${prefix}/${name}` : name, size, type };
}

/** Lê um .tar.gz em fluxo, chamando onFile para cada arquivo comum (conteúdo inteiro em memória por arquivo). */
async function readTarGz(file: string, onFile: (name: string, data: Buffer) => void | Promise<void>): Promise<void> {
  let buffer = Buffer.alloc(0);
  let current: { name: string; size: number; type: string } | null = null;
  let finished = false;
  const stream = fs.createReadStream(file).pipe(zlib.createGunzip());
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    if (finished) continue;
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
    for (;;) {
      if (!current) {
        if (buffer.length < 512) break;
        const header = parseTarHeader(buffer.subarray(0, 512));
        buffer = buffer.subarray(512);
        if (!header) {
          finished = true;
          break;
        }
        current = header;
      }
      const padded = Math.ceil(current.size / 512) * 512;
      if (buffer.length < padded) break;
      const data = Buffer.from(buffer.subarray(0, current.size));
      buffer = buffer.subarray(padded);
      const entry = current;
      current = null;
      if (entry.type === '0' || entry.type === '\0') await onFile(entry.name, data);
    }
  }
}

// ── Coleta de arquivos ────────────────────────────────────────────────

function listDataFiles(): Array<{ rel: string; abs: string; size: number; mtimeMs: number }> {
  const root = resolveDataRoot();
  const base = backupRoot();
  const out: Array<{ rel: string; abs: string; size: number; mtimeMs: number }> = [];
  const walk = (dir: string) => {
    let names: fs.Dirent[] = [];
    try {
      names = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of names) {
      const abs = path.join(dir, d.name);
      if (d.isDirectory()) {
        walk(abs);
        continue;
      }
      if (!d.isFile()) continue;
      if (d.name.endsWith('.tmp')) continue;
      const rel = path.relative(root, abs).split(path.sep).join('/');
      if (SECRET_RELATIVE_PATHS.has(rel)) continue;
      try {
        const st = fs.statSync(abs);
        out.push({ rel, abs, size: st.size, mtimeMs: st.mtimeMs });
      } catch {
        /* arquivo removido durante a leitura */
      }
    }
  };
  walk(base);
  // Imagens e documentos enviados pelos usuários ficam fora de data/ (são servidos em /uploads)
  walk(uploadsRoot());
  out.sort((a, b) => a.rel.localeCompare(b.rel));
  return out;
}

function countRecords(files: Array<{ rel: string }>): Record<string, number> {
  const counts: Record<string, number> = { fretes: 0, pagamentos: 0, anexos: 0, conversas: 0, fotosFrota: 0, requisicoes: 0 };
  for (const f of files) {
    if (/^data\/freights-store\/shards\/.+\/[^/]+(?<!\.sub)\.json$/.test(f.rel)) counts.fretes++;
    else if (f.rel.startsWith('data/payment-store/by-freight/')) counts.pagamentos++;
    else if (
      f.rel.startsWith('data/freight-attachments/') ||
      f.rel.startsWith('data/payment-receipts/') ||
      f.rel.startsWith('data/payment-requisitions/')
    )
      counts.anexos++;
    else if (f.rel.startsWith('data/direct-messages/')) counts.conversas++;
    else if (f.rel.startsWith('data/fleet-photos/')) counts.fotosFrota++;
    if (
      f.rel.startsWith('public/uploads/') ||
      f.rel.startsWith('data/driver-photos/') ||
      f.rel.startsWith('data/logistics-center-photos/') ||
      f.rel.startsWith('data/news-images/') ||
      f.rel.startsWith('data/rh-files/')
    )
      counts.imagensDocumentos = (counts.imagensDocumentos || 0) + 1;
  }
  try {
    const db = JSON.parse(fs.readFileSync(path.join(backupRoot(), 'rodovar-server-db.json'), 'utf8'));
    counts.usuarios = Array.isArray(db.users) ? db.users.length : 0;
    counts.requisicoes = Array.isArray(db.paymentRequisitions) ? db.paymentRequisitions.length : 0;
  } catch {
    counts.usuarios = 0;
  }
  return counts;
}

// ── Criar / verificar / restaurar ─────────────────────────────────────

let busy: Promise<unknown> | null = null;

async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  while (busy) await busy.catch(() => undefined);
  const p = fn();
  busy = p;
  try {
    return await p;
  } finally {
    if (busy === p) busy = null;
  }
}

export function createBackup(kind: BackupKind, createdBy: string, note?: string): Promise<BackupEntry> {
  return exclusive(async () => {
    try {
      flushAllJsonFileWritesSync();
    } catch {
      /* segue com o que está em disco */
    }
    fs.mkdirSync(backupsDir(), { recursive: true });
    const now = new Date();
    const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
    const id = `${stamp}-${kind}-${crypto.randomBytes(3).toString('hex')}`;
    const fileName = `rodovar-backup-${id}.tar.gz`;
    const finalPath = path.join(backupsDir(), fileName);
    const tmpPath = finalPath + '.parcial';
    const files = listDataFiles();
    const hashes: Record<string, string> = {};
    let dataBytes = 0;

    const gzip = zlib.createGzip({ level: 6 });
    const out = fs.createWriteStream(tmpPath, { mode: 0o600 });
    const done = pipeline(gzip, out);
    const write = async (buf: Buffer) => {
      if (!gzip.write(buf)) await once(gzip, 'drain');
    };

    let written = 0;
    for (const f of files) {
      let data: Buffer;
      try {
        data = fs.readFileSync(f.abs);
      } catch {
        continue; // removido durante o backup
      }
      hashes[f.rel] = crypto.createHash('sha256').update(data).digest('hex');
      dataBytes += data.length;
      await write(tarHeader(f.rel, data.length, f.mtimeMs));
      await write(data);
      const pad = (512 - (data.length % 512)) % 512;
      if (pad) await write(Buffer.alloc(pad, 0));
      written++;
    }
    const counts = countRecords(files);
    const manifest = Buffer.from(
      JSON.stringify(
        {
          format: BACKUP_FORMAT,
          id,
          kind,
          createdAtIso: now.toISOString(),
          createdBy,
          note: note || '',
          fileCount: written,
          dataBytes,
          counts,
          excludedSecrets: [...SECRET_RELATIVE_PATHS],
          files: hashes,
        },
        null,
        1
      )
    );
    await write(tarHeader(BACKUP_MANIFEST_NAME, manifest.length, now.getTime()));
    await write(manifest);
    const mpad = (512 - (manifest.length % 512)) % 512;
    if (mpad) await write(Buffer.alloc(mpad, 0));
    await write(Buffer.alloc(1024, 0));
    gzip.end();
    await done;
    fs.renameSync(tmpPath, finalPath);

    const entry: BackupEntry = {
      id,
      fileName,
      kind,
      createdAtIso: now.toISOString(),
      createdBy,
      sizeBytes: fs.statSync(finalPath).size,
      fileCount: written,
      dataBytes,
      counts,
      note,
    };
    const idx = readIndex();
    idx.entries.unshift(entry);
    if (kind === 'automatico') {
      idx.lastAutoIso = entry.createdAtIso;
      const autos = idx.entries.filter((e) => e.kind === 'automatico');
      const keepN = getSchedule().keep;
      for (const old of autos.slice(keepN)) {
        try {
          fs.rmSync(path.join(backupsDir(), old.fileName), { force: true });
        } catch {
          /* mantém se não conseguir remover */
        }
      }
      const keep = new Set(autos.slice(0, keepN).map((e) => e.id));
      idx.entries = idx.entries.filter((e) => e.kind !== 'automatico' || keep.has(e.id));
    }
    writeIndex(idx);
    return entry;
  });
}

/** Confere o arquivo: lê tudo, recalcula o SHA-256 de cada arquivo e compara com o manifesto. */
export async function verifyBackupFile(file: string): Promise<{ ok: boolean; fileCount: number; problems: string[]; manifest: any }> {
  const hashes: Record<string, string> = {};
  let manifest: any = null;
  const problems: string[] = [];
  try {
    await readTarGz(file, (name, data) => {
      if (name === BACKUP_MANIFEST_NAME) {
        manifest = JSON.parse(data.toString('utf8'));
        return;
      }
      if (!isBackupPath(name)) {
        problems.push(`Caminho inválido no arquivo: ${name}`);
        return;
      }
      hashes[name] = crypto.createHash('sha256').update(data).digest('hex');
    });
  } catch (err) {
    problems.push(`Arquivo corrompido ou incompleto: ${(err as Error).message}`);
  }
  if (!manifest || manifest.format !== BACKUP_FORMAT) {
    problems.push('Manifesto RODOVAR-BACKUP.json ausente ou de formato desconhecido.');
  } else {
    for (const [name, sha] of Object.entries(manifest.files || {})) {
      if (!hashes[name]) problems.push(`Faltando: ${name}`);
      else if (hashes[name] !== sha) problems.push(`Conteúdo alterado: ${name}`);
    }
    if (!Object.keys(hashes).some((n) => n === 'data/rodovar-server-db.json')) problems.push('Banco principal (rodovar-server-db.json) não está no backup.');
  }
  return { ok: problems.length === 0, fileCount: Object.keys(hashes).length, problems: problems.slice(0, 20), manifest };
}

/** Extrai um backup verificado para a pasta indicada (usado na restauração, no início do servidor). */
export async function extractBackupTo(file: string, targetRoot: string): Promise<number> {
  let n = 0;
  await readTarGz(file, (name, data) => {
    if (name === BACKUP_MANIFEST_NAME) return;
    if (!isBackupPath(name)) return;
    const dest = path.join(targetRoot, ...name.split('/'));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, data);
    n++;
  });
  return n;
}

export function getPendingRestore(): PendingRestore | null {
  try {
    return JSON.parse(fs.readFileSync(pendingRestoreFile(), 'utf8')) as PendingRestore;
  } catch {
    return null;
  }
}

// ── Agendamento automático ────────────────────────────────────────────

function brasiliaHour(d = new Date()): number {
  return Number(new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', hour12: false, timeZone: 'America/Sao_Paulo' }).format(d));
}

/**
 * Plano B: cópia de cada backup conferido numa segunda pasta, fora do disco do servidor
 * (pasta do OneDrive/Google Drive sincronizada, HD externo ou pasta de rede).
 * Liga com RODOVAR_BACKUP_COPY_DIR no .env. Guarda na cópia os mesmos backups que o índice guarda.
 */
export function offsiteBackupDir(): string | null {
  const dir = String(process.env.RODOVAR_BACKUP_COPY_DIR || '').trim();
  return dir ? path.resolve(dir) : null;
}

export async function copyBackupOffsite(fileName: string, log: (m: string) => void = console.log): Promise<boolean> {
  const dir = offsiteBackupDir();
  if (!dir || !/^rodovar-backup-[\w.-]+\.tar\.gz$/.test(fileName)) return false;
  const src = path.join(backupsDir(), fileName);
  const dst = path.join(dir, fileName);
  const tmp = `${dst}.copiando`;
  try {
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.copyFile(src, tmp);
    const [a, b] = await Promise.all([fs.promises.stat(src), fs.promises.stat(tmp)]);
    if (a.size !== b.size) throw new Error('tamanho da cópia diferente do original');
    await fs.promises.rename(tmp, dst);
    // Remove da cópia os backups que o servidor já descartou pela regra de quantos guardar
    const manter = new Set(readIndex().entries.map((e) => e.fileName));
    for (const f of await fs.promises.readdir(dir)) {
      if (/^rodovar-backup-[\w.-]+\.tar\.gz$/.test(f) && !manter.has(f)) await fs.promises.rm(path.join(dir, f), { force: true });
    }
    const idx = readIndex();
    idx.lastOffsiteIso = new Date().toISOString();
    delete idx.lastOffsiteError;
    writeIndex(idx);
    log(`Backup copiado para a pasta de segurança: ${dst}`);
    return true;
  } catch (err) {
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
    const message = `Cópia de segurança do backup falhou (${dir}): ${(err as Error).message}`.slice(0, 300);
    console.warn(message);
    try {
      const idx = readIndex();
      idx.lastOffsiteError = { atIso: new Date().toISOString(), message };
      writeIndex(idx);
    } catch {
      /* sem onde registrar */
    }
    return false;
  }
}

/** Confere o backup recém-criado e grava o resultado no índice. */
export async function verifyAndRecord(entry: BackupEntry): Promise<boolean> {
  const result = await verifyBackupFile(path.join(backupsDir(), entry.fileName)).catch(() => ({ ok: false }));
  const idx = readIndex();
  const e = idx.entries.find((x) => x.id === entry.id);
  if (e) {
    e.verifiedAtIso = new Date().toISOString();
    e.verifiedOk = result.ok;
    writeIndex(idx);
  }
  entry.verifiedAtIso = e?.verifiedAtIso;
  entry.verifiedOk = result.ok;
  if (result.ok) void copyBackupOffsite(entry.fileName);
  return result.ok;
}

export function startAutomaticBackups(log: (m: string) => void = console.log): void {
  if (process.env.RODOVAR_DISABLE_AUTO_BACKUP === '1') return;
  const tick = async () => {
    const schedule = getSchedule();
    if (!schedule.enabled) return;
    try {
      const idx = readIndex();
      const last = idx.lastAutoIso ? Date.parse(idx.lastAutoIso) : 0;
      const hoursSince = (Date.now() - last) / 3_600_000;
      // Um por dia no horário configurado; se o servidor passou mais de 26h sem backup, faz na hora.
      if ((brasiliaHour() === schedule.hour && hoursSince > 20) || hoursSince > 26) {
        const e = await createBackup('automatico', 'Sistema (automático)');
        const ok = await verifyAndRecord(e);
        log(`Backup automático criado: ${e.fileName} (${(e.sizeBytes / 1048576).toFixed(1)} MB) · ${ok ? 'verificado' : 'COM PROBLEMAS'}`);
        const after = readIndex();
        if (after.lastAutoError) {
          delete after.lastAutoError;
          writeIndex(after);
        }
      }
    } catch (err) {
      console.warn('Backup automático não concluído:', (err as Error).message);
      try {
        const idx = readIndex();
        idx.lastAutoError = { atIso: new Date().toISOString(), message: (err as Error).message.slice(0, 300) };
        writeIndex(idx);
      } catch {
        /* sem onde registrar */
      }
    }
  };
  setTimeout(() => void tick(), 90_000).unref?.();
  setInterval(() => void tick(), 15 * 60_000).unref?.();
}

// ── Rotas ─────────────────────────────────────────────────────────────

export function registerAdminBackups(
  app: Express,
  requireAdminSession: any,
  audit: (user: any, action: string, details: string, ip?: string) => void
): void {
  const who = (req: any) => `${req.sessionUser?.name || 'Administrador'} (${req.sessionUser?.email || req.sessionUser?.id})`;
  const find = (id: string) => readIndex().entries.find((e) => e.id === safeId(id));
  const disk = () => {
    try {
      const st = (fs as any).statfsSync?.(backupsDir());
      return st ? { freeBytes: Number(st.bavail) * Number(st.bsize), totalBytes: Number(st.blocks) * Number(st.bsize) } : null;
    } catch {
      return null;
    }
  };

  app.get('/api/admin/backups', requireAdminSession, (_req: any, res: any) => {
    res.setHeader('Cache-Control', 'no-store');
    fs.mkdirSync(backupsDir(), { recursive: true });
    const idx = readIndex();
    const files = listDataFiles();
    res.json({
      ok: true,
      entries: idx.entries,
      lastAutoIso: idx.lastAutoIso || null,
      lastDownloadIso: idx.lastDownloadIso || null,
      lastAutoError: idx.lastAutoError || null,
      offsite: { configured: Boolean(offsiteBackupDir()), lastIso: idx.lastOffsiteIso || null, lastError: idx.lastOffsiteError || null },
      schedule: getSchedule(),
      pendingRestore: getPendingRestore(),
      restaurarAgoraDisponivel: process.env.RODOVAR_SUPERVISOR === '1',
      lastRestore: (() => {
        try {
          return JSON.parse(fs.readFileSync(path.join(backupsDir(), 'ultima-restauracao.json'), 'utf8'));
        } catch {
          return null;
        }
      })(),
      folder: backupsDir(),
      current: { fileCount: files.length, dataBytes: files.reduce((n, f) => n + f.size, 0), counts: countRecords(files) },
      disk: disk(),
    });
  });

  app.post('/api/admin/backups', requireAdminSession, async (req: any, res: any) => {
    try {
      const note = String(req.body?.observacao || '').slice(0, 200);
      const entry = await createBackup('manual', who(req), note);
      await verifyAndRecord(entry);
      audit(req.sessionUser, 'BACKUP_CRIADO', `Backup manual ${entry.fileName} (${entry.fileCount} arquivos, ${(entry.sizeBytes / 1048576).toFixed(1)} MB).`, req.ip);
      res.status(201).json({ ok: true, entry });
    } catch (err) {
      res.status(500).json({ error: `Não foi possível criar o backup: ${(err as Error).message}` });
    }
  });

  app.get('/api/admin/backups/:id/download', requireAdminSession, (req: any, res: any) => {
    const entry = find(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Backup não encontrado.' });
    audit(req.sessionUser, 'BACKUP_BAIXADO', `Download do backup ${entry.fileName}.`, req.ip);
    try {
      const idx = readIndex();
      idx.lastDownloadIso = new Date().toISOString();
      writeIndex(idx);
    } catch {
      /* não impede o download */
    }
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', `attachment; filename="${entry.fileName}"`);
    res.setHeader('Content-Length', String(entry.sizeBytes));
    fs.createReadStream(path.join(backupsDir(), entry.fileName)).pipe(res);
  });

  // Agenda do backup automático (ligar/desligar, horário e quantos guardar)
  app.put('/api/admin/backups/agenda', requireAdminSession, (req: any, res: any) => {
    if (getSchedule().lockedByEnv) {
      return res.status(409).json({ error: 'O backup automático foi desligado na configuração do servidor (RODOVAR_DISABLE_AUTO_BACKUP).' });
    }
    const next = sanitizeSchedule(req.body || {});
    fs.mkdirSync(backupsDir(), { recursive: true });
    fs.writeFileSync(scheduleFile(), JSON.stringify(next, null, 2));
    const desc = next.enabled ? `ligado às ${String(next.hour).padStart(2, '0')}:00, guardando ${next.keep}` : 'desligado';
    audit(req.sessionUser, 'BACKUP_AGENDA_ALTERADA', `Backup automático ${desc}.`, req.ip);
    res.json({ ok: true, schedule: getSchedule() });
  });

  app.post('/api/admin/backups/:id/verificar', requireAdminSession, async (req: any, res: any) => {
    const entry = find(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Backup não encontrado.' });
    const result = await verifyBackupFile(path.join(backupsDir(), entry.fileName));
    const idx = readIndex();
    const e = idx.entries.find((x) => x.id === entry.id);
    if (e) {
      e.verifiedAtIso = new Date().toISOString();
      e.verifiedOk = result.ok;
      writeIndex(idx);
    }
    audit(req.sessionUser, 'BACKUP_VERIFICADO', `Verificação de ${entry.fileName}: ${result.ok ? 'íntegro' : 'com problemas'} (${result.fileCount} arquivos).`, req.ip);
    res.json({ ok: true, valid: result.ok, fileCount: result.fileCount, problems: result.problems });
  });

  app.post('/api/admin/backups/:id/restaurar', requireAdminSession, async (req: any, res: any) => {
    const entry = find(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Backup não encontrado.' });
    if (String(req.body?.confirmacao || '').trim().toUpperCase() !== 'RESTAURAR') {
      return res.status(400).json({ error: 'Digite RESTAURAR para confirmar.' });
    }
    if (req.body?.agora === true && process.env.RODOVAR_SUPERVISOR !== '1') {
      return res.status(409).json({ error: 'Este servidor não foi iniciado pelo supervisor e não pode reiniciar sozinho. Use "Agendar restauração" e reinicie o servidor.' });
    }
    if (getPendingRestore()) return res.status(409).json({ error: 'Já existe uma restauração pendente. Cancele-a antes de pedir outra.' });
    const check = await verifyBackupFile(path.join(backupsDir(), entry.fileName));
    if (!check.ok) return res.status(422).json({ error: 'O backup não passou na verificação de integridade e não será restaurado.', problems: check.problems });
    try {
      const safety = await createBackup('seguranca', who(req), `Estado anterior à restauração de ${entry.id}`);
      const modo: 'mesclar' | 'substituir' = req.body?.modo === 'substituir' ? 'substituir' : 'mesclar';
      const agora = req.body?.agora === true;
      const pending: PendingRestore = {
        backupId: entry.id,
        fileName: entry.fileName,
        requestedAtIso: new Date().toISOString(),
        requestedBy: who(req),
        safetyBackupId: safety.id,
        modo,
      };
      fs.writeFileSync(pendingRestoreFile(), JSON.stringify(pending, null, 2));
      const comoTxt = modo === 'mesclar' ? 'só o que falta, sem sobrescrever' : 'substituindo os dados atuais';
      audit(req.sessionUser, agora ? 'BACKUP_RESTAURACAO_IMEDIATA' : 'BACKUP_RESTAURACAO_AGENDADA', `Restauração de ${entry.fileName} (${comoTxt}) ${agora ? 'aplicada agora, com reinício do servidor' : 'agendada para o próximo início do servidor'}. Backup de segurança: ${safety.fileName}.`, req.ip);
      res.json({ ok: true, pending, safety, reiniciando: agora });
      if (agora) {
        // Reinício planejado: o supervisor sobe o servidor de novo e a restauração roda antes de carregar os dados
        try {
          const logs = path.join(backupRoot(), 'logs');
          fs.mkdirSync(logs, { recursive: true });
          fs.writeFileSync(path.join(logs, 'reinicio-planejado.json'), JSON.stringify({ em: new Date().toISOString(), motivo: 'restauracao' }));
        } catch {
          /* sem marcador: só aparece como queda no aviso */
        }
        setTimeout(() => process.emit('SIGTERM' as any), 800);
      }
    } catch (err) {
      res.status(500).json({ error: `Não foi possível agendar a restauração: ${(err as Error).message}` });
    }
  });

  app.delete('/api/admin/backups/restauracao-pendente', requireAdminSession, (req: any, res: any) => {
    const p = getPendingRestore();
    if (!p) return res.json({ ok: true, cancelled: false });
    fs.rmSync(pendingRestoreFile(), { force: true });
    audit(req.sessionUser, 'BACKUP_RESTAURACAO_CANCELADA', `Restauração de ${p.fileName} cancelada antes de ser aplicada.`, req.ip);
    res.json({ ok: true, cancelled: true });
  });

  app.delete('/api/admin/backups/:id', requireAdminSession, (req: any, res: any) => {
    const entry = find(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Backup não encontrado.' });
    const pending = getPendingRestore();
    if (pending && (pending.backupId === entry.id || pending.safetyBackupId === entry.id)) {
      return res.status(409).json({ error: 'Este backup faz parte de uma restauração pendente. Cancele a restauração antes.' });
    }
    fs.rmSync(path.join(backupsDir(), entry.fileName), { force: true });
    const idx = readIndex();
    idx.entries = idx.entries.filter((e) => e.id !== entry.id);
    writeIndex(idx);
    audit(req.sessionUser, 'BACKUP_EXCLUIDO', `Backup ${entry.fileName} excluído.`, req.ip);
    res.json({ ok: true });
  });

  // Envio de um arquivo de backup (.tar.gz) baixado antes, para restaurar neste servidor
  app.post(
    '/api/admin/backups/importar',
    requireAdminSession,
    express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES }),
    async (req: any, res: any) => {
      const body: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (body.length < 100 || body[0] !== 0x1f || body[1] !== 0x8b) {
        return res.status(400).json({ error: 'Envie um arquivo de backup .tar.gz gerado pelo portal.' });
      }
      fs.mkdirSync(backupsDir(), { recursive: true });
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
      const id = `${stamp}-importado-${crypto.randomBytes(3).toString('hex')}`;
      const fileName = `rodovar-backup-${id}.tar.gz`;
      const dest = path.join(backupsDir(), fileName);
      fs.writeFileSync(dest + '.parcial', body, { mode: 0o600 });
      const check = await verifyBackupFile(dest + '.parcial');
      if (!check.ok) {
        fs.rmSync(dest + '.parcial', { force: true });
        return res.status(422).json({ error: 'Arquivo recusado: não é um backup válido do portal ou está corrompido.', problems: check.problems });
      }
      fs.renameSync(dest + '.parcial', dest);
      const entry: BackupEntry = {
        id,
        fileName,
        kind: 'importado',
        createdAtIso: new Date().toISOString(),
        createdBy: who(req),
        sizeBytes: body.length,
        fileCount: check.fileCount,
        dataBytes: Number(check.manifest?.dataBytes) || 0,
        counts: check.manifest?.counts || {},
        verifiedAtIso: new Date().toISOString(),
        verifiedOk: true,
        note: `Original de ${check.manifest?.createdAtIso ? new Date(check.manifest.createdAtIso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : 'data desconhecida'}`,
      };
      const idx = readIndex();
      idx.entries.unshift(entry);
      writeIndex(idx);
      audit(req.sessionUser, 'BACKUP_IMPORTADO', `Arquivo de backup importado e verificado: ${fileName}.`, req.ip);
      res.status(201).json({ ok: true, entry });
    }
  );
}
