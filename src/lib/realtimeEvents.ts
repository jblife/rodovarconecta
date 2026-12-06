// Tempo real no navegador: uma única conexão (EventSource) compartilhada por toda a aba.
// Quem assina recebe o aviso e busca os dados atualizados; se a conexão cair, o navegador reconecta sozinho.
export type RealtimeKind = 'notificacao' | 'fluxo' | 'pronto';
export type RealtimeStatus = 'conectando' | 'conectado' | 'offline';

type Listener = () => void;
const listeners = new Map<RealtimeKind, Set<Listener>>();
const statusListeners = new Set<(s: RealtimeStatus) => void>();
let source: EventSource | null = null;
let status: RealtimeStatus = 'offline';
let users = 0;

function setStatus(s: RealtimeStatus) {
  if (s === status) return;
  status = s;
  statusListeners.forEach((fn) => fn(s));
}

function emit(kind: RealtimeKind) {
  listeners.get(kind)?.forEach((fn) => {
    try {
      fn();
    } catch {
      /* um assinante com erro não derruba os outros */
    }
  });
}

function open() {
  if (source || typeof window === 'undefined' || typeof EventSource === 'undefined') return;
  setStatus('conectando');
  const es = new EventSource('/api/tempo-real/eventos', { withCredentials: true });
  source = es;
  es.addEventListener('pronto', () => {
    setStatus('conectado');
    emit('pronto');
  });
  es.addEventListener('notificacao', () => emit('notificacao'));
  es.addEventListener('fluxo', () => emit('fluxo'));
  es.onerror = () => {
    // Sessão expirada ou servidor fora: o EventSource tenta de novo; se fechou de vez, reabre depois.
    setStatus(es.readyState === EventSource.CLOSED ? 'offline' : 'conectando');
    if (es.readyState === EventSource.CLOSED) {
      source = null;
      window.setTimeout(() => {
        if (users > 0) open();
      }, 15_000);
    }
  };
}

function close() {
  source?.close();
  source = null;
  setStatus('offline');
}

/** Assina um tipo de aviso. Abre a conexão no primeiro assinante e fecha quando não sobra nenhum. */
export function subscribeRealtime(kind: RealtimeKind, fn: Listener): () => void {
  if (!listeners.has(kind)) listeners.set(kind, new Set());
  listeners.get(kind)!.add(fn);
  users++;
  open();
  return () => {
    listeners.get(kind)?.delete(fn);
    users = Math.max(0, users - 1);
    if (users === 0) close();
  };
}

export function onRealtimeStatus(fn: (s: RealtimeStatus) => void): () => void {
  statusListeners.add(fn);
  fn(status);
  return () => statusListeners.delete(fn);
}
