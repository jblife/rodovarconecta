// Fotos dos motoristas: guardadas uma vez por CPF (ou pelo nome, quando o frete não tem CPF)
// e mostradas em todos os fretes daquele motorista.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express } from 'express';
import type { Employee } from '../types/index.ts';
import { hasMonitoringGrant, isManagerRole, resolveAccessProfileFromSector } from '../lib/permissions.ts';
import { scheduleJsonFileWrite } from './localJsonWriter.ts';

type PhotoEntry = { fileId: string; mime: string; nome: string; atualizadoEm: string; por: string };

/** Chave da foto: CPF com 11 dígitos; sem CPF, o nome sem acento e em minúsculas. */
export function driverPhotoKey(cpf?: unknown, nome?: unknown): string {
  const d = String(cpf ?? '').replace(/\D/g, '');
  if (d.length === 11) return `cpf:${d}`;
  const n = String(nome ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return n.length >= 3 ? `nome:${n}` : '';
}

/** Lê a imagem de um data URL e confere que é JPG, PNG ou WEBP de verdade (até 4 MB). */
export function parsePhotoDataUrl(dataUrl: unknown): { buf: Buffer; mime: string; ext: string } | { error: string } {
  const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return { error: 'Foto inválida.' };
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 4 * 1024 * 1024) return { error: 'A foto pode ter até 4 MB.' };
  if (buf[0] === 0xff && buf[1] === 0xd8) return { buf, mime: 'image/jpeg', ext: 'jpg' };
  if (buf[0] === 0x89 && buf[1] === 0x50) return { buf, mime: 'image/png', ext: 'png' };
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return { buf, mime: 'image/webp', ext: 'webp' };
  return { error: 'A foto precisa ser JPG, PNG ou WEBP.' };
}

/** Quem pode trocar a foto: Comercial, Expedição, Monitoramento, gerentes e a gestão (todos os logados veem). */
export const canEditDriverPhoto = (u?: Employee | null) => {
  if (!u || u.active !== true || u.approvalStatus !== 'APROVADO') return false;
  if (u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA' || isManagerRole(u) || hasMonitoringGrant(u)) return true;
  const prof = u.accessProfile || resolveAccessProfileFromSector(u.department, u.accessLevel, u.accessProfile, u.roleTitle);
  return ['COMERCIAL', 'EXPEDICAO', 'MONITORAMENTO'].includes(String(prof || ''));
};

export function registerDriverPhotos(app: Express, deps: { requireApprovedSession: any; dataDir: string }) {
  const { requireApprovedSession, dataDir } = deps;
  const storePath = path.join(dataDir, 'driver-photos.json');
  const filesDir = path.join(dataDir, 'driver-photos');
  let store: Record<string, PhotoEntry> = {};
  try {
    const p = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    if (p && typeof p === 'object' && !Array.isArray(p)) store = p;
  } catch {
    store = {};
  }
  const save = () => scheduleJsonFileWrite(storePath, () => store);
  const keyOf = (q: any) => driverPhotoKey(q?.cpf, q?.nome);
  // Procura primeiro pelo CPF e, se não houver, pelo nome
  const find = (q: any) => {
    const byCpf = driverPhotoKey(q?.cpf, '');
    if (byCpf && store[byCpf]) return store[byCpf];
    const byName = driverPhotoKey('', q?.nome);
    return byName ? store[byName] : undefined;
  };

  app.get('/api/motoristas/foto', requireApprovedSession, (req: any, res: any) => {
    const e = find(req.query);
    const file = e ? path.join(filesDir, path.basename(e.fileId)) : '';
    if (!e || !fs.existsSync(file)) {
      res.status(404).json({ error: 'Motorista sem foto.' });
      return;
    }
    res.setHeader('Content-Type', e.mime);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(fs.readFileSync(file));
  });

  app.post('/api/motoristas/foto', requireApprovedSession, (req: any, res: any) => {
    const u = req.sessionUser as Employee;
    if (!canEditDriverPhoto(u)) {
      res.status(403).json({ error: 'Sem permissão para trocar a foto do motorista.' });
      return;
    }
    const key = keyOf(req.body);
    if (!key) {
      res.status(400).json({ error: 'Informe o CPF ou o nome do motorista.' });
      return;
    }
    const img = parsePhotoDataUrl(req.body?.foto);
    if ('error' in img) {
      res.status(400).json({ error: img.error });
      return;
    }
    fs.mkdirSync(filesDir, { recursive: true });
    const old = store[key];
    const fileId = `${crypto.randomUUID()}.${img.ext}`;
    fs.writeFileSync(path.join(filesDir, fileId), img.buf);
    if (old) fs.rmSync(path.join(filesDir, path.basename(old.fileId)), { force: true });
    store[key] = {
      fileId,
      mime: img.mime,
      nome: String(req.body?.nome || '').trim().slice(0, 120),
      atualizadoEm: new Date().toISOString(),
      por: u.name,
    };
    save();
    res.json({ ok: true, atualizadoEm: store[key].atualizadoEm });
  });

  app.delete('/api/motoristas/foto', requireApprovedSession, (req: any, res: any) => {
    const u = req.sessionUser as Employee;
    if (!canEditDriverPhoto(u)) {
      res.status(403).json({ error: 'Sem permissão para remover a foto do motorista.' });
      return;
    }
    const key = keyOf(req.query);
    const old = key ? store[key] : undefined;
    if (old) {
      fs.rmSync(path.join(filesDir, path.basename(old.fileId)), { force: true });
      delete store[key];
      save();
    }
    res.json({ ok: true });
  });
}
