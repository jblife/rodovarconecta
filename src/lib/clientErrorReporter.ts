// Envia para a Auditoria os erros que acontecem nas telas (com limite, sem repetir a mesma mensagem).
const seen = new Map<string, number>();
let sentThisMinute: number[] = [];

export function reportClientError(mensagem: string, tipo: 'tela' | 'rede' = 'tela', getHeaders?: () => Record<string, string>) {
  try {
    const msg = String(mensagem || '').slice(0, 400);
    if (!msg || /ResizeObserver loop|Script error\.?$/i.test(msg)) return;
    const now = Date.now();
    if ((seen.get(msg) || 0) > now - 60_000) return;
    sentThisMinute = sentThisMinute.filter((t) => t > now - 60_000);
    if (sentThisMinute.length >= 10) return;
    seen.set(msg, now);
    sentThisMinute.push(now);
    const tela = window.location.pathname.split('/').filter(Boolean)[0] || 'inicio';
    void fetch('/api/auditoria/erro-tela', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', ...(getHeaders?.() || headersProvider?.() || {}) }, body: JSON.stringify({ mensagem: msg, tela, tipo }) }).catch(() => undefined);
  } catch {
    /* nunca atrapalha a tela */
  }
}

let headersProvider: (() => Record<string, string>) | null = null;
let installed = false;
export function installClientErrorReporter(getHeaders: () => Record<string, string>) {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  headersProvider = getHeaders;
  window.addEventListener('error', (e) => reportClientError(e.message || String(e.error || '')));
  window.addEventListener('unhandledrejection', (e) => {
    const r: any = e.reason;
    reportClientError(r?.message ? String(r.message) : String(r || 'Promessa rejeitada'));
  });
}
