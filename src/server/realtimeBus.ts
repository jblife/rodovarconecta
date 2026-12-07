// Tempo real: avisa o navegador na hora em que nasce uma notificação ou um frete muda de etapa.
// Usa Server-Sent Events (uma conexão leve por aba). O navegador só busca os dados quando recebe o aviso.
import { EventEmitter } from 'node:events';
import type { Express, Request, Response, RequestHandler } from 'express';

export type RealtimeEvent = { type: 'notificacao'; recipientId: string } | { type: 'fluxo' };

const bus = new EventEmitter();
bus.setMaxListeners(0);

let flowTimer: NodeJS.Timeout | null = null;

/** Nova notificação para uma pessoa (vai só para as abas dela). */
export function publishNotification(recipientId: string): void {
  if (!recipientId) return;
  bus.emit('event', { type: 'notificacao', recipientId } satisfies RealtimeEvent);
}

/** Algum frete mudou de etapa: agrupa mudanças em rajada (no máximo 1 aviso a cada 800 ms). */
export function publishFlowChange(): void {
  if (flowTimer) return;
  flowTimer = setTimeout(() => {
    flowTimer = null;
    bus.emit('event', { type: 'fluxo' } satisfies RealtimeEvent);
  }, 800);
  flowTimer.unref?.();
}

/** Assina os eventos (usado pela rota e pelos testes). Devolve a função para cancelar. */
export function subscribeRealtime(listener: (e: RealtimeEvent) => void): () => void {
  bus.on('event', listener);
  return () => bus.off('event', listener);
}

const MAX_PER_USER = 8;
const openByUser = new Map<string, number>();
export const realtimeStats = () => ({ conexoes: [...openByUser.values()].reduce((a, b) => a + b, 0) });
/** Presença real: quem tem o portal aberto agora (conexão de tempo real ativa) e quando saiu por último. */
const lastSeenByUser = new Map<string, string>();
export function presenceSnapshot(): { online: string[]; vistoEm: Record<string, string> } {
  return { online: [...openByUser.keys()], vistoEm: Object.fromEntries(lastSeenByUser) };
}

export function registerRealtimeRoutes(app: Express, requireApprovedSession: RequestHandler, heartbeatMs = 25_000): void {
  app.get('/api/presenca', requireApprovedSession, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(presenceSnapshot());
  });
  app.get('/api/tempo-real/eventos', requireApprovedSession, (req: Request, res: Response) => {
    const userId = String((req as any).sessionUser?.id || '');
    if (!userId) {
      res.status(401).json({ error: 'Sessão inválida.' });
      return;
    }
    const open = openByUser.get(userId) || 0;
    if (open >= MAX_PER_USER) {
      res.status(429).json({ error: 'Muitas abas abertas em tempo real.' });
      return;
    }
    openByUser.set(userId, open + 1);
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    res.write('retry: 5000\n\n');
    send('pronto', { em: new Date().toISOString() });

    const off = subscribeRealtime((e) => {
      if (e.type === 'notificacao') {
        if (e.recipientId === userId) send('notificacao', { em: new Date().toISOString() });
      } else send('fluxo', { em: new Date().toISOString() });
    });
    const hb = setInterval(() => res.write(': ping\n\n'), heartbeatMs);
    hb.unref?.();
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      off();
      clearInterval(hb);
      const n = (openByUser.get(userId) || 1) - 1;
      lastSeenByUser.set(userId, new Date().toISOString());
      if (n <= 0) openByUser.delete(userId);
      else openByUser.set(userId, n);
    };
    req.on('close', close);
    res.on('close', close);
  });
}
