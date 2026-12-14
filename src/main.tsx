import './lib/cryptoPolyfill';
import { QueryClientProvider } from '@tanstack/react-query';
import { appQueryClient } from './lib/freightQueryCache';
import { GlobalLoading } from './components/GlobalLoading';
import { PortalErrorBoundary, reloadIfStaleBuild } from './components/PortalErrorBoundary';
import { createRoot } from 'react-dom/client';
import { lazy, Suspense } from 'react';
import App from './App.tsx';
import { installGlobalEscapeClose } from './lib/globalEscape';
installGlobalEscapeClose();
import './index.css';
import { installOfflineMode } from './lib/offlineSync';
import { installClientErrorReporter } from './lib/clientErrorReporter';
import { getAuthHeaders, setAuthTokens } from './lib/serverApi';

// Modo offline (cache das consultas + fila das ações) e envio dos erros de tela para a Auditoria
installOfflineMode(() => getAuthHeaders(), (csrf) => setAuthTokens(csrf));
installClientErrorReporter(() => { const h = getAuthHeaders(); delete h['Content-Type']; return h; });
window.addEventListener('vite:preloadError', (event: any) => {
  if (reloadIfStaleBuild(String(event?.payload?.message || 'Failed to fetch dynamically imported module'))) {
    event.preventDefault();
  }
});

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.PROD && window.isSecureContext) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .catch((err) => {
          console.debug('Service Worker registration info:', err);
        });
    });
  } else if (!import.meta.env.PROD) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  }
}

// Rastreio público do frete (/rastreio/<token>): página própria, sem login e sem carregar o portal
const publicTrackingMatch = typeof window !== 'undefined' ? /^\/rastreio\/([A-Za-z0-9_-]{24,64})\/?$/.exec(window.location.pathname) : null;
// Link do motorista (/motorista/<token>): autoriza o GPS e envia a localização do frete
const driverGpsMatch = typeof window !== 'undefined' ? /^\/motorista\/([A-Za-z0-9_-]{24,64})\/?$/.exec(window.location.pathname) : null;

if (driverGpsMatch) {
  document.documentElement.dataset.portalLoading = 'false';
  document.getElementById('portal-loading')?.setAttribute('aria-hidden', 'true');
  const DriverGpsPage = lazy(() => import('./components/tracking/DriverGpsPage'));
  createRoot(document.getElementById('root')!).render(
    <Suspense fallback={null}>
      <DriverGpsPage token={driverGpsMatch[1]} />
    </Suspense>
  );
} else if (publicTrackingMatch) {
  // Página pública não passa pelo carregamento do portal: libera a tela imediatamente
  document.documentElement.dataset.portalLoading = 'false';
  document.getElementById('portal-loading')?.setAttribute('aria-hidden', 'true');
  const PublicTrackingPage = lazy(() => import('./components/PublicTrackingPage'));
  createRoot(document.getElementById('root')!).render(
    <Suspense fallback={null}>
      <PublicTrackingPage token={publicTrackingMatch[1]} />
    </Suspense>
  );
} else createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={appQueryClient}>
    <GlobalLoading />
    <PortalErrorBoundary>
      <App />
    </PortalErrorBoundary>
  </QueryClientProvider>
);

import './typography.css';
