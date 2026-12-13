// Radar RODOVAR: robô que lê feeds RSS públicos de transporte, combustível, estrada e clima
// (sem chave de API), escolhe as notícias mais relevantes e publica no Mural com foto, resumo e fonte.
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { Express } from 'express';
import { resolveDataRoot } from './dataRoot.ts';
import { muralSystemHooks } from './mural.ts';
import { persistSystemAssetToNeon, getSystemAssetFromNeon } from '../../neon.ts';

export interface NewsSource {
  name: string;
  url: string;
  /** especializado = tudo é do tema; geral = precisa de palavra-chave forte */
  kind: 'especializado' | 'geral' | 'busca';
}

/** Sites de referência do tema da RODOVAR (testados: respondem RSS sem API). */
export const NEWS_SOURCES: NewsSource[] = [
  { name: 'Estradas.com.br', url: 'https://estradas.com.br/feed/', kind: 'especializado' },
  { name: 'Blog do Caminhoneiro', url: 'https://www.blogdocaminhoneiro.com/feed/', kind: 'especializado' },
  { name: 'Portal NTC&Logística', url: 'https://www.portalntc.org.br/feed/', kind: 'especializado' },
  { name: 'Transporte Moderno', url: 'https://transportemoderno.com.br/feed/', kind: 'especializado' },
  { name: 'Diário do Transporte', url: 'https://diariodotransporte.com.br/feed/', kind: 'geral' },
  { name: 'Agência Brasil', url: 'https://agenciabrasil.ebc.com.br/rss/economia/feed.xml', kind: 'geral' },
  { name: 'g1 Economia', url: 'https://g1.globo.com/rss/g1/economia/', kind: 'geral' },
  { name: 'Poder360', url: 'https://www.poder360.com.br/feed/', kind: 'geral' },
  { name: 'Google Notícias', url: 'https://news.google.com/rss/search?q=diesel+OR+caminhoneiros+OR+frete+rodovi%C3%A1rio&hl=pt-BR&gl=BR&ceid=BR:pt-419', kind: 'busca' },
  { name: 'Google Notícias', url: 'https://news.google.com/rss/search?q=pre%C3%A7o+gasolina+diesel+postos&hl=pt-BR&gl=BR&ceid=BR:pt-419', kind: 'busca' },
  { name: 'Google Notícias', url: 'https://news.google.com/rss/search?q=chuva+rodovias+previs%C3%A3o+do+tempo+BR&hl=pt-BR&gl=BR&ceid=BR:pt-419', kind: 'busca' },
];

const TOPIC: [RegExp, number][] = [
  [/\bdiesel\b/i, 5],
  [/gasolina|etanol|combust[ií]ve/i, 4],
  [/petrobras|\banp\b|refinaria|pre[çc]o.{0,20}(litro|bomba|postos?)/i, 3],
  [/caminhoneir|caminh[ãa]o|caminh[õo]es|carreta|cegonha|bitrem/i, 5],
  [/\bfrete|transporte (rodovi[áa]rio )?de cargas?|transportador|log[íi]stica/i, 4],
  [/rodovi|estrada|\bbr[- ]?\d{3}\b|ped[áa]gio|\bantt\b|\bprf\b|dnit/i, 4],
  [/chuva|temporal|tempestade|previs[ãa]o do tempo|frente fria|alagament|neblina|onda de calor|inmet|defesa civil/i, 3],
  [/interdi|bloquei|acidente|engavetamento|greve|paralisa/i, 2],
];
const STRONG = /diesel|gasolina|combust[ií]ve|caminhoneir|caminh[ãa]o|caminh[õo]es|\bfrete|rodovi|estrada|ped[áa]gio|\bantt\b|transporte de carga/i;
const OFFTOPIC = /\b(bbb|novela|futebol|campeonato|celebridade|hor[óo]scopo|loteria|mega-sena)\b/i;

export interface FeedItem {
  title: string;
  link: string;
  description: string;
  pubDate: string;
  image: string;
  source: string;
  kind: NewsSource['kind'];
  /** Site do veículo que publicou (Google Notícias informa em <source url>) */
  site?: string;
}

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
const stripHtml = (s: string) => decode(decode(s).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const tag = (block: string, name: string) => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return m ? m[1] : '';
};

/** Lê um RSS (sem biblioteca): título, link, resumo, data e imagem. */
export function parseRss(xml: string, source: NewsSource): FeedItem[] {
  const items: FeedItem[] = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (const block of blocks.slice(0, 60)) {
    const title = stripHtml(tag(block, 'title'));
    const link = stripHtml(tag(block, 'link')) || (/<guid[^>]*>(https?:[^<]+)<\/guid>/i.exec(block)?.[1] ?? '');
    const raw = tag(block, 'content:encoded') || tag(block, 'description');
    const img =
      /<media:content[^>]+url="([^"]+)"/i.exec(block)?.[1] ||
      /<media:thumbnail[^>]+url="([^"]+)"/i.exec(block)?.[1] ||
      /<enclosure[^>]+url="([^"]+)"[^>]*type="image/i.exec(block)?.[1] ||
      /<enclosure[^>]+type="image[^"]*"[^>]*url="([^"]+)"/i.exec(block)?.[1] ||
      /<img[^>]+src="([^"]+)"/i.exec(decode(raw))?.[1] ||
      '';
    let description = stripHtml(raw);
    if (source.kind === 'busca') description = ''; // Google Notícias traz só links no resumo
    if (!title || !/^https?:\/\//.test(link)) continue;
    items.push({
      title: title.replace(/\s+-\s+[^-]{2,60}$/, source.kind === 'busca' ? '' : '$&').trim(),
      link,
      description,
      pubDate: stripHtml(tag(block, 'pubDate')) || stripHtml(tag(block, 'dc:date')),
      image: decode(img),
      source: source.kind === 'busca' ? /\s-\s([^-]{2,60})$/.exec(title)?.[1]?.trim() || source.name : source.name,
      kind: source.kind,
      site: decode(/<source[^>]+url="([^"]+)"/i.exec(block)?.[1] || '') || (() => { try { return new URL(link).origin; } catch { return ''; } })(),
    });
  }
  return items;
}

/** Nota de relevância para a RODOVAR (0 = fora do tema). */
export function scoreNews(item: Pick<FeedItem, 'title' | 'description' | 'kind' | 'pubDate'>, now = Date.now()): number {
  const text = `${item.title} ${item.description}`;
  if (OFFTOPIC.test(text)) return 0;
  if (item.kind !== 'especializado' && !STRONG.test(text)) return 0;
  let score = 0;
  for (const [re, w] of TOPIC) if (re.test(item.title)) score += w * 2;
  else if (re.test(item.description)) score += w;
  if (item.kind === 'especializado') score += 3;
  if (score === 0) return 0;
  // Feed do próprio site traz o link direto da matéria e a foto: vale mais que a busca do Google Notícias
  if (item.kind !== 'busca') score += 2;
  const t = Date.parse(item.pubDate);
  if (Number.isFinite(t)) {
    const hours = (now - t) / 3_600_000;
    if (hours > 24 * 7) return 0; // mais de 7 dias: notícia velha
    score += Math.max(0, 6 - hours / 8);
  }
  return Math.round(score * 10) / 10;
}

/** Assunto da notícia (para variar o Mural). */
export function newsTopic(it: Pick<FeedItem, 'title' | 'description'>): 'combustivel' | 'clima' | 'estrada' | 'caminhao' | 'outros' {
  const t = `${it.title} ${it.description}`;
  if (/diesel|gasolina|etanol|combust[ií]ve|petrobras|\banp\b/i.test(t)) return 'combustivel';
  if (/chuva|temporal|tempestade|previs[ãa]o do tempo|frente fria|alagament|neblina|onda de calor|inmet/i.test(t)) return 'clima';
  if (/rodovi|estrada|\bbr[- ]?\d{3}\b|ped[áa]gio|\bantt\b|\bprf\b|dnit/i.test(t)) return 'estrada';
  if (/caminh|carreta|frete|transportador/i.test(t)) return 'caminhao';
  return 'outros';
}

export const normalizeTitle = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);

/** Bloqueia endereços internos (proteção contra uso do robô para acessar a rede local). */
async function isPublicUrl(raw: string): Promise<boolean> {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname;
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
    const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address);
    return ips.every((ip) => {
      if (ip.includes(':')) return !/^(::1|fc|fd|fe80)/i.test(ip);
      const [a, b] = ip.split('.').map(Number);
      return !(a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127));
    });
  } catch {
    return false;
  }
}

const UA = 'Mozilla/5.0 (compatible; RadarRodovar/1.0; +portal interno)';
async function fetchText(url: string, maxBytes = 2_000_000): Promise<string> {
  if (!(await isPublicUrl(url))) throw new Error('Endereço não permitido.');
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml,application/xml,text/html;q=0.9,*/*;q=0.5' }, signal: AbortSignal.timeout(12000), redirect: 'follow' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  return buf.subarray(0, maxBytes).toString('utf8');
}

async function findOgImage(articleUrl: string): Promise<string> {
  try {
    const html = await fetchText(articleUrl, 600_000);
    const m =
      /<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i.exec(html) ||
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i.exec(html) ||
      /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i.exec(html);
    return m ? new URL(decode(m[1]), articleUrl).toString() : '';
  } catch {
    return '';
  }
}

const IMAGES_DIR = () => path.join(resolveDataRoot(), 'data', 'news-images');
function sniffImage(buf: Buffer): { ext: string; mime: string } | null {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf[0] === 0x89 && buf.subarray(1, 4).toString('latin1') === 'PNG') return { ext: 'png', mime: 'image/png' };
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}

/** Baixa a foto da notícia (só JPG/PNG/WEBP até 4 MB) e guarda no portal. */
async function storeImage(url: string): Promise<string> {
  if (!url || !(await isPublicUrl(url))) return '';
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(12000) });
    if (!r.ok) return '';
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 2000 || buf.length > 4 * 1024 * 1024) return '';
    const kind = sniffImage(buf);
    if (!kind) return '';
    const id = crypto.randomUUID();
    fs.mkdirSync(IMAGES_DIR(), { recursive: true });
    fs.writeFileSync(path.join(IMAGES_DIR(), `${id}.${kind.ext}`), buf);
    void persistSystemAssetToNeon({ id: `news-${id}.${kind.ext}`, slot: 'news-image', mimeType: kind.mime, dataBase64: buf.toString('base64') });
    return `/api/noticias/imagem/${id}.${kind.ext}`;
  } catch {
    return '';
  }
}

const FALLBACK_IMAGES = ['/assets/banner-rodovar-conecta-highway.png', '/assets/login-rodovar-sunset-v2.png'];

function buildContent(item: FeedItem): { summary: string; content: string } {
  const desc = item.description.length > 320 ? item.description.slice(0, 317).replace(/\s+\S*$/, '') + '…' : item.description;
  const when = Number.isFinite(Date.parse(item.pubDate))
    ? new Date(item.pubDate).toLocaleString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '';
  const summary = desc || `Notícia de ${item.source} sobre transporte e estradas.`;
  // Só o texto da matéria (fonte, data e link ficam em "source" e a tela monta a ficha da matéria)
  const content = desc || summary;
  void when;
  return { summary, content };
}

interface RobotState {
  enabled: boolean;
  intervalHours: number;
  perRun: number;
  seen: string[];
  lastRunIso?: string;
  lastResult?: { published: string[]; checked: number; errors: string[] };
  legacyArchived?: boolean;
}

export function registerNewsRobot(app: Express, deps: { db: any; save: () => void; requireAdminSession: any }) {
  const { db, save, requireAdminSession } = deps;
  const st = (): RobotState => {
    if (!db.newsRobot) db.newsRobot = { enabled: true, intervalHours: 3, perRun: 2, seen: [] } satisfies RobotState;
    return db.newsRobot as RobotState;
  };
  let running = false;

  async function run(opts: { initial?: boolean } = {}) {
    if (running || !muralSystemHooks.publish) return st().lastResult;
    running = true;
    const state = st();
    const errors: string[] = [];
    const published: string[] = [];
    try {
      // Pedido da RODOVAR (29/11/2026): retirar os avisos de teste e começar o Mural com notícias reais
      if (!state.legacyArchived && muralSystemHooks.archiveWhere) {
        muralSystemHooks.archiveWhere((a) => !a.autoNews);
        state.legacyArchived = true;
      }
      const all: FeedItem[] = [];
      await Promise.all(
        NEWS_SOURCES.map(async (src) => {
          try {
            all.push(...parseRss(await fetchText(src.url), src));
          } catch (e) {
            errors.push(`${src.name}: ${(e as Error).message}`);
          }
        })
      );
      const seen = new Set(state.seen);
      const activeTitles = new Set((muralSystemHooks.list?.() || []).filter((a: any) => a.autoNews).map((a: any) => normalizeTitle(a.title)));
      const ranked = all
        .map((it) => ({ it, score: scoreNews(it) }))
        .filter((x) => x.score > 0 && !seen.has(x.it.link) && !seen.has(normalizeTitle(x.it.title)) && !activeTitles.has(normalizeTitle(x.it.title)))
        .sort((a, b) => b.score - a.score);
      const picked: FeedItem[] = [];
      const pickedTitles = new Set<string>();
      const limit = opts.initial ? 6 : state.perRun;
      const perTopic = new Map<string, number>();
      for (const pass of [2, 99]) {
        for (const { it } of ranked) {
          if (picked.length >= limit) break;
          const key = normalizeTitle(it.title);
          // evita duas notícias quase iguais de sites diferentes
          if (pickedTitles.has(key) || [...pickedTitles].some((t) => t.slice(0, 40) === key.slice(0, 40))) continue;
          const topic = newsTopic(it);
          if ((perTopic.get(topic) || 0) >= pass) continue; // variedade: no máximo 2 por assunto na 1ª passada
          picked.push(it);
          pickedTitles.add(key);
          perTopic.set(topic, (perTopic.get(topic) || 0) + 1);
        }
      }
      // Publica do menos para o mais relevante (o mais relevante fica no topo e em destaque)
      for (let i = picked.length - 1; i >= 0; i--) {
        const it = picked[i];
        let imageUrl = it.image;
        if (!imageUrl && it.kind !== 'busca') imageUrl = await findOgImage(it.link);
        const image = (await storeImage(imageUrl)) || FALLBACK_IMAGES[i % FALLBACK_IMAGES.length];
        const { summary, content } = buildContent(it);
        await muralSystemHooks.publish({
          title: it.title,
          summary,
          content,
          image,
          featured: i === 0,
          source: { name: it.source, url: it.link, publishedAt: it.pubDate, site: it.site || '', viaGoogle: it.kind === 'busca' },
        });
        published.push(it.title);
        state.seen.push(it.link, normalizeTitle(it.title));
      }
      if (state.seen.length > 800) state.seen.splice(0, state.seen.length - 800);
      // Mantém o Mural fresco: notícias com mais de 10 dias vão para o arquivo; no máximo 12 ativas
      if (muralSystemHooks.archiveWhere && muralSystemHooks.list) {
        const cutoff = Date.now() - 10 * 86_400_000;
        muralSystemHooks.archiveWhere((a) => a.autoNews && Date.parse(a.createdAtIso) < cutoff);
        const active = muralSystemHooks.list().filter((a: any) => a.autoNews && !a.archived);
        const extra = new Set(active.slice(12).map((a: any) => a.id));
        if (extra.size) muralSystemHooks.archiveWhere((a) => extra.has(a.id));
      }
      state.lastRunIso = new Date().toISOString();
      state.lastResult = { published, checked: all.length, errors: errors.slice(0, 12) };
      save();
      if (published.length) console.log(`Radar RODOVAR: ${published.length} notícia(s) publicada(s) no Mural.`);
      return state.lastResult;
    } finally {
      running = false;
    }
  }

  // Primeira leitura logo após o servidor subir; depois no intervalo configurado
  setTimeout(() => {
    const s = st();
    if (s.enabled) void run({ initial: !s.lastRunIso }).catch((e) => console.warn('Radar RODOVAR:', e.message));
  }, 20_000).unref?.();
  setInterval(() => {
    const s = st();
    if (!s.enabled) return;
    const last = s.lastRunIso ? Date.parse(s.lastRunIso) : 0;
    if (Date.now() - last >= s.intervalHours * 3_600_000) void run().catch((e) => console.warn('Radar RODOVAR:', e.message));
  }, 10 * 60_000).unref?.();

  // Foto da notícia (pública: é conteúdo de notícia, sem dado da empresa)
  app.get('/api/noticias/imagem/:file', async (req: any, res: any) => {
    const file = String(req.params.file || '');
    if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(file)) return res.sendStatus(404);
    const mime = file.endsWith('.png') ? 'image/png' : file.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
    let buf: Buffer | null = null;
    try {
      buf = fs.readFileSync(path.join(IMAGES_DIR(), file));
    } catch {
      const asset = await getSystemAssetFromNeon(`news-${file}`).catch(() => null);
      buf = asset?.buffer || null;
    }
    if (!buf) return res.sendStatus(404);
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buf);
  });

  app.get('/api/noticias/robo', requireAdminSession, (_req: any, res: any) => {
    const s = st();
    res.json({ ok: true, enabled: s.enabled, intervalHours: s.intervalHours, perRun: s.perRun, lastRunIso: s.lastRunIso || null, lastResult: s.lastResult || null, sources: NEWS_SOURCES.map((x) => ({ name: x.name, url: x.url, kind: x.kind })) });
  });
  app.post('/api/noticias/robo/executar', requireAdminSession, async (_req: any, res: any) => {
    try {
      res.json({ ok: true, result: await run() });
    } catch (e) {
      res.status(500).json({ error: (e as Error).message });
    }
  });
  app.put('/api/noticias/robo', requireAdminSession, (req: any, res: any) => {
    const s = st();
    if (typeof req.body?.enabled === 'boolean') s.enabled = req.body.enabled;
    const h = Number(req.body?.intervalHours);
    if (Number.isFinite(h)) s.intervalHours = Math.min(24, Math.max(1, Math.round(h)));
    const n = Number(req.body?.perRun);
    if (Number.isFinite(n)) s.perRun = Math.min(6, Math.max(1, Math.round(n)));
    save();
    res.json({ ok: true, enabled: s.enabled, intervalHours: s.intervalHours, perRun: s.perRun });
  });
}
