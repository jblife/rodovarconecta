// Modo offline do RODOVAR CONECTA.
// - Consultas (GET /api) que deram certo ficam guardadas neste navegador (IndexedDB), por usuário.
// - Se o servidor cair, as telas passam a ler essa cópia e o sistema entra em "modo offline".
// - Ações (salvar, enviar, excluir) feitas sem servidor entram numa fila segura neste aparelho,
//   com chave de idempotência; quando o servidor volta, a fila é enviada na ordem, sem duplicar.
// Limites honestos: login, troca de senha e envio de arquivos grandes precisam do servidor.

export interface OfflineState {
  online: boolean;
  queued: number;
  failed: OfflineFailure[];
  syncing: boolean;
  lastSyncIso?: string;
  lastSyncSent?: number;
  needsLogin?: boolean;
}
export interface OfflineFailure {
  id: number;
  method: string;
  url: string;
  status: number;
  error: string;
  at: string;
}
interface OutboxItem {
  id?: number;
  userId: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
  createdAt: string;
  fingerprint: string;
}

const DB_NAME = 'rodovar_offline_v1';
const CACHE = 'cache';
const OUTBOX = 'outbox';
const FAILED = 'failed';
const MAX_CACHE_BYTES = 1_500_000;
const MAX_QUEUED_BODY = 2_000_000;
const GATEWAY = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 530]);

/** Nunca guardar nem enfileirar: autenticação, senhas, eventos em tempo real e arquivos. */
const NO_CACHE = /^\/api\/(auth\/(?!session$)|tempo-real|health|neon|admin\/backups|admin\/auditoria|.*(senha|password|contracheque|comprovante|rh-files|attachments|fotos|videos|download))/i;
const NO_QUEUE = /^\/api\/(auth\/|tempo-real|auditoria|admin\/backups|.*(senha|password|login|logout|videos))/i;

let state: OfflineState = { online: true, queued: 0, failed: [], syncing: false };
const listeners = new Set<(s: OfflineState) => void>();
const emit = (patch: Partial<OfflineState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l(state));
};
export const getOfflineState = () => state;
export function subscribeOffline(fn: (s: OfflineState) => void): () => void {
  listeners.add(fn);
  fn(state);
  return () => listeners.delete(fn);
}

let userId = '';
try {
  userId = localStorage.getItem('rodovar:offline:uid') || '';
} catch {
  /* sem armazenamento */
}
export function setOfflineUser(id: string | null) {
  userId = id || '';
  try {
    if (id) localStorage.setItem('rodovar:offline:uid', id);
    else localStorage.removeItem('rodovar:offline:uid');
  } catch {
    /* ignora */
  }
  void refreshCounts().then(() => {
    // Acabou de entrar: envia o que ficou guardado com o token novo.
    if (id && state.queued) void syncOutbox();
  });
}

// ── IndexedDB ──────────────────────────────────────────────────────────
let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(CACHE)) d.createObjectStore(CACHE);
        if (!d.objectStoreNames.contains(OUTBOX)) d.createObjectStore(OUTBOX, { keyPath: 'id', autoIncrement: true });
        if (!d.objectStoreNames.contains(FAILED)) d.createObjectStore(FAILED, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}
async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => resolve(r ? (r as IDBRequest<T>).result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
const all = <T>(store: string) => tx<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>).then((r) => r || []);

const cacheKey = (url: string) => `${userId}|${url}`;
async function putCache(url: string, body: string) {
  if (!userId || body.length > MAX_CACHE_BYTES) return;
  await tx(CACHE, 'readwrite', (s) => s.put({ body, at: Date.now() }, cacheKey(url))).catch(() => undefined);
}
async function getCache(url: string): Promise<{ body: string; at: number } | undefined> {
  if (!userId) return undefined;
  return tx<{ body: string; at: number }>(CACHE, 'readonly', (s) => s.get(cacheKey(url)) as IDBRequest<{ body: string; at: number }>).catch(() => undefined);
}
/** Apaga a cópia local das consultas (ao sair do sistema). A fila de ações é mantida. */
export async function clearOfflineCache() {
  await tx(CACHE, 'readwrite', (s) => s.clear()).catch(() => undefined);
}

async function refreshCounts() {
  try {
    const items = (await all<OutboxItem>(OUTBOX)).filter((i) => i.userId === userId);
    const failed = (await all<OfflineFailure & { userId: string }>(FAILED)).filter((f) => f.userId === userId);
    emit({ queued: items.length, failed });
  } catch {
    /* IndexedDB indisponível (modo privado antigo) */
  }
}

// ── fetch resiliente ───────────────────────────────────────────────────
const nativeFetch: typeof fetch = typeof window !== 'undefined' ? window.fetch.bind(window) : (fetch as any);

function headersToObject(h?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  if (!h) return out;
  new Headers(h).forEach((v, k) => (out[k] = v));
  return out;
}
const sameOriginApiPath = (input: RequestInfo | URL): string | null => {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const u = new URL(raw, window.location.origin);
    if (u.origin !== window.location.origin || !u.pathname.startsWith('/api/')) return null;
    return u.pathname + u.search;
  } catch {
    return null;
  }
};
const offlineJson = (body: unknown, status = 200) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Rodovar-Offline': '1' } });

function markOffline() {
  if (state.online) emit({ online: false });
  scheduleProbe();
}
function markOnline() {
  if (!state.online) {
    emit({ online: true });
    void syncOutbox();
  }
}

/**
 * "Token de proteção CSRF ausente ou inválido": acontece quando o token guardado nesta aba ficou velho
 * (ex.: entrou de novo em outra aba). Busca o token da sessão atual e repete a ação UMA vez — só se a
 * sessão ainda for da mesma pessoa. Se outra conta entrou neste navegador, avisa e recarrega a aba,
 * para nunca fazer a ação no nome de outra pessoa.
 */
let tokenSetter: ((csrf: string) => void) | null = null;
let otherAccountWarned = false;
async function retryAfterCsrfRefresh(res: Response, input: RequestInfo | URL, init: RequestInit | undefined, headers: Record<string, string>): Promise<Response | null> {
  const data = await res.clone().json().catch(() => null);
  if (data?.code !== 'CSRF_INVALID') return null;
  try {
    const s = await nativeFetch('/api/auth/session', { credentials: 'include', cache: 'no-store' });
    const sj = await s.json().catch(() => null);
    if (!sj?.authenticated || !sj.csrfToken) return null;
    const sessionUser = String(sj.user?.id || '');
    if (userId && sessionUser && sessionUser !== userId) {
      if (!otherAccountWarned) {
        otherAccountWarned = true;
        window.alert(`Outra conta (${sj.user?.name || 'outro usuário'}) entrou neste navegador. Esta aba vai recarregar para continuar com a conta certa.`);
        window.location.reload();
      }
      return null;
    }
    tokenSetter?.(sj.csrfToken);
    const h: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) if (k.toLowerCase() !== 'x-csrf-token') h[k] = v;
    h['X-CSRF-Token'] = sj.csrfToken;
    return await nativeFetch(input, { ...init, headers: h });
  } catch {
    return null;
  }
}

async function resilientFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const apiPath = sameOriginApiPath(input);
  if (!apiPath) return nativeFetch(input, init);
  const method = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const pathOnly = apiPath.split('?')[0];

  if (method === 'GET' || method === 'HEAD') {
    try {
      const res = await nativeFetch(input, init);
      if (GATEWAY.has(res.status)) throw Object.assign(new Error('gateway'), { gatewayResponse: res });
      markOnline();
      if (res.ok && method === 'GET' && !NO_CACHE.test(pathOnly) && /json/i.test(res.headers.get('content-type') || '')) {
        res.clone().text().then((t) => putCache(apiPath, t)).catch(() => undefined);
      }
      return res;
    } catch (err: any) {
      if (err?.name === 'AbortError' && init?.signal?.aborted) throw err;
      const cached = method === 'GET' && !NO_CACHE.test(pathOnly) ? await getCache(apiPath) : undefined;
      markOffline();
      if (cached) return offlineJson(cached.body);
      if (err?.gatewayResponse) return err.gatewayResponse as Response;
      throw err;
    }
  }

  // Ações (POST/PUT/PATCH/DELETE)
  const headers = headersToObject(init?.headers);
  const body = init?.body;
  const queueable = !NO_QUEUE.test(pathOnly) && (body === undefined || body === null || typeof body === 'string') && String(body || '').length <= MAX_QUEUED_BODY && Boolean(userId);
  if (queueable && !headers['x-idempotency-key']) headers['x-idempotency-key'] = `off-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    const res = await nativeFetch(input, queueable ? { ...init, headers } : init);
    if (GATEWAY.has(res.status) && queueable) throw Object.assign(new Error('gateway'), { gatewayResponse: res });
    markOnline();
    if (res.status === 403 && pathOnly !== '/api/auth/session') {
      const retried = await retryAfterCsrfRefresh(res, input, init, queueable ? headers : headersToObject(init?.headers));
      if (retried) return retried;
    }
    return res;
  } catch (err: any) {
    if (err?.name === 'AbortError' && init?.signal?.aborted) throw err;
    markOffline();
    if (!queueable) {
      if (err?.gatewayResponse) return err.gatewayResponse as Response;
      throw err;
    }
    await enqueue({ userId, method, url: apiPath, headers, body: typeof body === 'string' ? body : undefined, createdAt: new Date().toISOString(), fingerprint: `${method} ${apiPath} ${typeof body === 'string' ? body.length + ':' + body.slice(0, 400) : ''}` });
    return offlineJson({ error: 'Servidor fora do ar no momento. Sua ação foi GUARDADA neste aparelho e será enviada automaticamente assim que a conexão voltar.', offlineQueued: true, code: 'OFFLINE_QUEUED' }, 503);
  }
}

async function enqueue(item: OutboxItem) {
  try {
    const items = await all<OutboxItem>(OUTBOX);
    if (items.some((i) => i.userId === item.userId && (i.fingerprint === item.fingerprint || (item.headers['x-idempotency-key'] && i.headers['x-idempotency-key'] === item.headers['x-idempotency-key'])))) return;
    await tx(OUTBOX, 'readwrite', (s) => s.add(item));
  } catch {
    /* sem IndexedDB: a ação não pode ser guardada */
  }
  await refreshCounts();
}

// Cabeçalhos de autenticação nunca são reaproveitados da hora em que a ação foi guardada:
// o token CSRF muda a cada login. Os nomes são comparados sem diferenciar maiúsculas, senão o
// token velho ("x-csrf-token") e o novo ("X-CSRF-Token") iriam juntos e o servidor recusaria.
const AUTH_HEADERS = new Set(['x-csrf-token', 'x-rodovar-session', 'authorization']);
export function replayHeaders(stored: Record<string, string>, fresh: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(stored || {})) {
    const key = k.toLowerCase();
    if (!AUTH_HEADERS.has(key)) out[key] = v;
  }
  for (const [k, v] of Object.entries(fresh || {})) {
    if (v) out[k.toLowerCase()] = v;
  }
  const idem = Object.entries(stored || {}).find(([k]) => k.toLowerCase() === 'x-idempotency-key')?.[1];
  if (idem) out['x-idempotency-key'] = idem;
  out['x-rodovar-offline-replay'] = '1';
  return out;
}
async function isCsrfRejection(res: Response): Promise<boolean> {
  try {
    const d = await res.clone().json();
    return d?.code === 'CSRF_INVALID';
  } catch {
    return false;
  }
}

let syncing = false;
/** Envia a fila na ordem. Para no primeiro sinal de servidor fora; 401 pede novo login. */
export async function syncOutbox(currentHeaders?: () => Record<string, string>): Promise<{ sent: number; failed: number }> {
  if (syncing || !userId) return { sent: 0, failed: 0 };
  syncing = true;
  let sent = 0;
  let failed = 0;
  try {
    const items = (await all<OutboxItem>(OUTBOX)).filter((i) => i.userId === userId).sort((a, b) => (a.id || 0) - (b.id || 0));
    if (!items.length) return { sent, failed };
    emit({ syncing: true, needsLogin: false });
    const fresh = currentHeaders?.() || authHeadersProvider?.() || {};
    for (const it of items) {
      let res: Response;
      try {
        const h = replayHeaders(it.headers, fresh);
        res = await nativeFetch(it.url, { method: it.method, headers: h, body: it.body, credentials: 'include' });
      } catch {
        break; // servidor ainda fora
      }
      if (GATEWAY.has(res.status)) break;
      if (res.status === 401 || (res.status === 403 && (await isCsrfRejection(res)))) {
        // Sessão ou token de segurança vencidos (ex.: servidor reiniciado): a ação CONTINUA guardada
        // e é reenviada sozinha com o token novo assim que a pessoa entrar de novo.
        emit({ needsLogin: true });
        break;
      }
      if (res.ok || res.status === 409) {
        sent++;
      } else {
        failed++;
        let msg = `HTTP ${res.status}`;
        try {
          const d = await res.clone().json();
          msg = String(d.error || msg);
        } catch {
          /* sem corpo */
        }
        await tx(FAILED, 'readwrite', (s) => s.put({ id: it.id, userId: it.userId, method: it.method, url: it.url, status: res.status, error: msg.slice(0, 300), at: new Date().toISOString() })).catch(() => undefined);
      }
      await tx(OUTBOX, 'readwrite', (s) => s.delete(it.id as number)).catch(() => undefined);
    }
  } finally {
    syncing = false;
    await refreshCounts();
    emit({ syncing: false, ...(sent || failed ? { lastSyncIso: new Date().toISOString(), lastSyncSent: sent } : {}) });
    if (sent) window.dispatchEvent(new Event('rodovar:workspace-updated'));
  }
  return { sent, failed };
}

export async function discardFailure(id: number) {
  await tx(FAILED, 'readwrite', (s) => s.delete(id)).catch(() => undefined);
  await refreshCounts();
}

// ── sonda de saúde ─────────────────────────────────────────────────────
let probeTimer: number | undefined;
function scheduleProbe(delay = 5000) {
  if (probeTimer) return;
  probeTimer = window.setTimeout(async () => {
    probeTimer = undefined;
    const ok = await probe();
    if (ok) markOnline();
    else scheduleProbe(Math.min(30_000, delay * 1.5));
  }, delay);
}
async function probe(): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const t = window.setTimeout(() => ctrl.abort(), 6000);
    const r = await nativeFetch('/api/health', { cache: 'no-store', signal: ctrl.signal });
    window.clearTimeout(t);
    return r.ok;
  } catch {
    return false;
  }
}

let authHeadersProvider: (() => Record<string, string>) | null = null;
let installed = false;
/** Liga o modo offline no navegador (uma vez, no início do app). */
export function installOfflineMode(getHeaders: () => Record<string, string>, setCsrf?: (csrf: string) => void) {
  if (installed || typeof window === 'undefined' || !('indexedDB' in window)) return;
  installed = true;
  tokenSetter = setCsrf || null;
  authHeadersProvider = () => {
    const h = getHeaders();
    delete h['Content-Type'];
    return h;
  };
  window.fetch = resilientFetch as typeof fetch;
  window.addEventListener('online', () => void probe().then((ok) => (ok ? markOnline() : scheduleProbe())));
  window.addEventListener('offline', () => markOffline());
  void refreshCounts().then(() => {
    if (state.queued) void probe().then((ok) => ok && syncOutbox());
  });
}
