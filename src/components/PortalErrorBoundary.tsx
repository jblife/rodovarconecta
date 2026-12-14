import { reportClientError } from '../lib/clientErrorReporter';
import React from 'react';
import { portalLoading } from '../lib/portalLoading';

const CHUNK_ERROR_RE =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;
const RELOAD_FLAG = 'rodovar_chunk_reload_at';

/** Sistema foi atualizado e o navegador ainda tem a versão antiga: recarrega uma vez sozinho. */
export function reloadIfStaleBuild(message: string): boolean {
  if (!CHUNK_ERROR_RE.test(message)) return false;
  try {
    const last = Number(sessionStorage.getItem(RELOAD_FLAG) || 0);
    if (Date.now() - last < 30_000) return false;
    sessionStorage.setItem(RELOAD_FLAG, String(Date.now()));
  } catch {
    // sem sessionStorage: recarrega mesmo assim
  }
  window.location.reload();
  return true;
}

interface PortalErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class PortalErrorBoundary extends React.Component<
  { children: React.ReactNode },
  PortalErrorBoundaryState
> {
  state: PortalErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: unknown): PortalErrorBoundaryState {
    portalLoading.finishInitialization();
    const message = error instanceof Error ? error.message : String(error || 'Erro inesperado');
    return {
      hasError: true,
      errorMessage: message,
    };
  }

  componentDidCatch(error: unknown): void {
    portalLoading.finishInitialization();
    if (reloadIfStaleBuild((error as any)?.message || String(error))) return;
    console.error('RODOVAR Portal initialization error:', error);
    reportClientError(`Tela quebrou: ${(error as any)?.message || String(error)}`);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetLocalCacheAndReload = async () => {
    try {
      const preservedTokens = sessionStorage.getItem('rodovar_csrf_v3');
      localStorage.removeItem('rodovar_conecta_announcements_v1');
      localStorage.removeItem('rodovar_conecta_notifications_v1');
      localStorage.removeItem('rodovar_conecta_events_v1');
      localStorage.removeItem('rodovar_conecta_documents_v1');
      localStorage.removeItem('rodovar_conecta_chats_v1');
      localStorage.removeItem('rodovar_conecta_invites_v1');
      localStorage.removeItem('rodovar_conecta_audit_logs_v1');
      localStorage.removeItem('rodovar_conecta_employees_v1');
      localStorage.removeItem('rodovar_conecta_fretes_financeiro_v1');
      if (preservedTokens) {
        sessionStorage.setItem('rodovar_csrf_v3', preservedTokens);
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
    } catch {
      // ignore storage/cache cleanup failure
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#080B0D] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#12161B] border border-[#FFD400]/40 rounded-2xl p-6 shadow-2xl space-y-4">
          <div className="inline-flex items-center px-3 py-1 rounded-lg bg-[#FFD400] text-[#080B0D] text-xs font-extrabold uppercase tracking-wider">
            RODOVAR CONECTA
          </div>
          <h1 className="text-lg font-extrabold text-white">
            Não foi possível inicializar o portal
          </h1>
          <p className="text-sm text-gray-300 leading-relaxed">
            Ocorreu uma falha ao carregar a interface no navegador. Recarregue a página ou limpe o
            cache local para restaurar a inicialização.
          </p>
          {this.state.errorMessage && (
            <p className="text-xs font-mono text-amber-300 bg-black/50 border border-white/10 rounded-xl p-3 break-words">
              {this.state.errorMessage}
            </p>
          )}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <button
              type="button"
              onClick={this.handleReload}
              className="flex-1 px-4 py-2.5 rounded-xl bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] text-xs font-extrabold uppercase tracking-wider cursor-pointer transition"
            >
              Recarregar Portal
            </button>
            <button
              type="button"
              onClick={() => void this.handleResetLocalCacheAndReload()}
              className="flex-1 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold cursor-pointer transition"
            >
              Limpar cache e tentar
            </button>
          </div>
        </div>
      </div>
    );
  }
}
