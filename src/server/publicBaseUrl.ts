// Endereço público com cadeado (https) do portal, para links enviados ao motorista e ao cliente.
// O GPS do celular só funciona em https: quem abre pelo IP da rede (http) é levado para este endereço.
// Ordem: variável RODOVAR_PUBLIC_URL; senão, o último endereço https visto pelo túnel (Cloudflare).
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request } from 'express';
import { resolveDataRoot } from './dataRoot.ts';

let learned = '';
let loaded = false;
const file = () => path.join(resolveDataRoot(), 'data', 'public-base-url.json');

const clean = (v: string) => {
  try {
    const u = new URL(v.trim());
    return u.protocol === 'https:' ? u.origin : '';
  } catch {
    return '';
  }
};

function load() {
  if (loaded) return;
  loaded = true;
  try {
    learned = clean(JSON.parse(fs.readFileSync(file(), 'utf8'))?.url || '');
  } catch {
    /* ainda não aprendeu */
  }
}

/** Host que não é público (localhost, IP da rede, nome sem domínio). */
export const isPrivateHost = (host: string) => {
  const h = host.toLowerCase().replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  return !h.includes('.') || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || /^[\d.]+$/.test(h) || h.includes(':');
};

/** Origem https da requisição, se ela chegou por um endereço público com cadeado (túnel/proxy). */
export function httpsOriginOf(req: Pick<Request, 'headers'>): string {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const viaCloudflare = Boolean(req.headers['cf-connecting-ip'] || req.headers['cf-ray']);
  if (!host || isPrivateHost(host)) return '';
  if (proto !== 'https' && !viaCloudflare) return '';
  return clean(`https://${host}`);
}

export function notePublicOrigin(req: Pick<Request, 'headers'>): void {
  const origin = httpsOriginOf(req);
  if (!origin) return;
  load();
  if (origin === learned) return;
  learned = origin;
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify({ url: origin, em: new Date().toISOString() }));
  } catch {
    /* só memória */
  }
}

export function getPublicBaseUrl(): string {
  const env = clean(process.env.RODOVAR_PUBLIC_URL || '');
  if (env) return env;
  load();
  return learned;
}

export function registerPublicBaseUrl(app: Express): void {
  app.use((req, _res, next) => {
    notePublicOrigin(req);
    next();
  });
  // Público: só o endereço do portal (sem dado da empresa)
  app.get('/api/publico/endereco-seguro', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ url: getPublicBaseUrl() || null });
  });
}
