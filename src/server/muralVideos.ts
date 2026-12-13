// Vídeos MP4 do Mural: recebe o arquivo, converte para uma versão leve (720p, H.264, início rápido)
// e entrega por partes (Range) para tocar na hora sem baixar tudo.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import type { Express } from 'express';
import { resolveDataRoot } from './dataRoot.ts';

export interface MuralVideoMeta {
  id: string;
  nome: string;
  status: 'PROCESSANDO' | 'PRONTO' | 'ERRO';
  originalBytes: number;
  finalBytes?: number;
  convertido: boolean;
  erro?: string;
  criadoEmIso: string;
  criadoPor: string;
}

const MAX_UPLOAD = 300 * 1024 * 1024;
export const muralVideosDir = () => path.join(resolveDataRoot(), 'data', 'mural-videos');
const metaPath = (id: string) => path.join(muralVideosDir(), `${id}.json`);
const isId = (id: string) => /^[a-f0-9-]{36}$/i.test(id);

let ffmpegCache: string | null | undefined;
/** Procura o ffmpeg: variável FFMPEG_PATH, PATH do sistema ou instalação do winget. */
export function findFfmpeg(): string | null {
  if (ffmpegCache !== undefined) return ffmpegCache;
  const cands: string[] = [];
  if (process.env.FFMPEG_PATH) cands.push(process.env.FFMPEG_PATH);
  cands.push('ffmpeg');
  const la = process.env.LOCALAPPDATA;
  if (la) {
    const base = path.join(la, 'Microsoft', 'WinGet', 'Packages');
    try {
      for (const d of fs.readdirSync(base).filter((x) => /ffmpeg/i.test(x))) {
        for (const e of fs.readdirSync(path.join(base, d))) {
          const p = path.join(base, d, e, 'bin', 'ffmpeg.exe');
          if (fs.existsSync(p)) cands.push(p);
        }
      }
    } catch {
      /* sem winget */
    }
  }
  for (const c of cands) {
    try {
      if (spawnSync(c, ['-version'], { timeout: 8000, windowsHide: true }).status === 0) return (ffmpegCache = c);
    } catch {
      /* tenta o próximo */
    }
  }
  return (ffmpegCache = null);
}

/** Assinatura do arquivo: MP4/MOV ('ftyp' no byte 4) ou WebM/MKV (EBML). */
export function videoKind(head: Buffer): 'mp4' | 'webm' | null {
  if (head.length >= 12 && head.subarray(4, 8).toString('latin1') === 'ftyp') return 'mp4';
  if (head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3) return 'webm';
  return null;
}

function writeMeta(m: MuralVideoMeta) {
  fs.writeFileSync(metaPath(m.id), JSON.stringify(m, null, 2));
}
export function readVideoMeta(id: string): MuralVideoMeta | null {
  if (!isId(id)) return null;
  try {
    return JSON.parse(fs.readFileSync(metaPath(id), 'utf8'));
  } catch {
    return null;
  }
}

let queue: Promise<void> = Promise.resolve();
function convert(meta: MuralVideoMeta, src: string, kind: 'mp4' | 'webm') {
  const dir = muralVideosDir();
  const out = path.join(dir, `${meta.id}.mp4`);
  const tmp = path.join(dir, `${meta.id}.tmp.mp4`);
  queue = queue.then(
    () =>
      new Promise<void>((resolve) => {
        const ff = findFfmpeg();
        const finish = (ok: boolean, erro?: string, convertido = true) => {
          try {
            if (ok) {
              if (convertido) fs.renameSync(tmp, out);
              else fs.renameSync(src, out);
              meta.finalBytes = fs.statSync(out).size;
              meta.status = 'PRONTO';
              meta.convertido = convertido;
            } else {
              meta.status = 'ERRO';
              meta.erro = erro;
            }
          } catch (e) {
            meta.status = 'ERRO';
            meta.erro = (e as Error).message;
          }
          for (const f of [tmp, convertido ? src : '']) if (f) fs.rmSync(f, { force: true });
          writeMeta(meta);
          resolve();
        };
        if (!ff) {
          if (kind === 'mp4') return finish(true, undefined, false);
          return finish(false, 'Este servidor não tem o conversor de vídeo (ffmpeg). Envie em MP4.');
        }
        const args = ['-y', '-i', src, '-vf', "scale='trunc(min(1280,iw)/2)*2':-2", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-movflags', '+faststart', '-max_muxing_queue_size', '1024', tmp];
        const p = spawn(ff, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
        let errTail = '';
        p.stderr?.on('data', (d) => (errTail = (errTail + String(d)).slice(-600)));
        const timer = setTimeout(() => p.kill('SIGKILL'), 20 * 60_000);
        p.on('close', (code) => {
          clearTimeout(timer);
          if (code === 0) return finish(true);
          // Conversão falhou: se já é MP4, usa o original em vez de perder o envio
          if (kind === 'mp4') return finish(true, undefined, false);
          finish(false, `Não foi possível converter o vídeo. ${errTail.split('\n').filter(Boolean).pop() || ''}`.trim());
        });
        p.on('error', (e) => {
          clearTimeout(timer);
          if (kind === 'mp4') return finish(true, undefined, false);
          finish(false, e.message);
        });
      })
  );
}

export function registerMuralVideos(app: Express, guard: any, canView: (u: any) => boolean, canUpload: (u: any) => boolean) {
  // O vídeo é gravado no disco em partes, enquanto chega: nada de guardar até 300 MB na memória por envio
  // (vários envios ao mesmo tempo derrubavam o servidor por falta de memória).
  app.post('/api/mural/videos', guard, (req: any, res) => {
    const u = req.sessionUser;
    if (!canUpload(u)) return res.status(403).json({ error: 'Envio de vídeo autorizado apenas para quem publica no Mural.' });
    const declarado = Number(req.headers['content-length'] || 0);
    if (declarado > MAX_UPLOAD) return res.status(413).json({ error: 'Vídeo acima de 300 MB. Envie um arquivo menor.' });
    const id = crypto.randomUUID();
    fs.mkdirSync(muralVideosDir(), { recursive: true });
    const src = path.join(muralVideosDir(), `${id}.src`);
    const out = fs.createWriteStream(src, { mode: 0o600 });
    let bytes = 0;
    let head = Buffer.alloc(0);
    let falhou = false;
    const abortar = (status: number, error: string) => {
      if (falhou) return;
      falhou = true;
      req.unpipe(out);
      out.destroy();
      fs.rm(src, { force: true }, () => {});
      if (!res.headersSent) res.status(status).json({ error });
      req.resume();
    };
    req.on('data', (chunk: Buffer) => {
      if (falhou) return;
      bytes += chunk.length;
      if (head.length < 16) head = Buffer.concat([head, chunk.subarray(0, 16 - head.length)]);
      if (bytes > MAX_UPLOAD) abortar(413, 'Vídeo acima de 300 MB. Envie um arquivo menor.');
    });
    req.on('aborted', () => abortar(400, 'Envio interrompido.'));
    out.on('error', () => abortar(500, 'Não foi possível gravar o vídeo no servidor.'));
    req.pipe(out);
    out.on('finish', () => {
      if (falhou) return;
      if (bytes < 1024) return abortar(400, 'Arquivo de vídeo vazio ou inválido.');
      const kind = videoKind(head);
      if (!kind) return abortar(400, 'Envie um vídeo MP4, MOV ou WebM.');
      let nome = 'video';
      try {
        nome = decodeURIComponent(String(req.headers['x-file-name'] || 'video'));
      } catch {
        /* nome padrão */
      }
      const meta: MuralVideoMeta = { id, nome: nome.replace(/[\r\n<>"/\\]/g, '_').slice(0, 120), status: 'PROCESSANDO', originalBytes: bytes, convertido: false, criadoEmIso: new Date().toISOString(), criadoPor: String(u?.name || '') };
      writeMeta(meta);
      convert(meta, src, kind);
      res.status(202).json({ video: meta, conversor: Boolean(findFfmpeg()) });
    });
  });

  app.get('/api/mural/videos/:id/status', guard, (req: any, res) => {
    if (!canView(req.sessionUser)) return res.status(403).json({ error: 'Sem acesso.' });
    const m = readVideoMeta(req.params.id);
    if (!m) return res.status(404).json({ error: 'Vídeo não encontrado.' });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ video: m });
  });

  app.get('/api/mural/videos/:id', guard, (req: any, res) => {
    if (!canView(req.sessionUser)) return res.status(403).json({ error: 'Sem acesso.' });
    const m = readVideoMeta(req.params.id);
    const file = path.join(muralVideosDir(), `${req.params.id}.mp4`);
    if (!m || m.status !== 'PRONTO' || !fs.existsSync(file)) return res.status(404).json({ error: 'Vídeo ainda não está pronto.' });
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.type('video/mp4').sendFile(file, { acceptRanges: true });
  });
}
