// Presença real dos colegas: online = está com o portal aberto agora (conexão de tempo real ativa).
import { useEffect, useState } from 'react';
import { getAuthHeaders } from './serverApi';

type Snapshot = { online: Set<string>; vistoEm: Record<string, string> };
let cache: Snapshot = { online: new Set(), vistoEm: {} };
const subs = new Set<(s: Snapshot) => void>();
let timer: number | null = null;

async function refresh() {
  try {
    const r = await fetch('/api/presenca', { headers: getAuthHeaders(), credentials: 'include' });
    if (!r.ok) return;
    const d = await r.json();
    cache = { online: new Set(Array.isArray(d.online) ? d.online : []), vistoEm: d.vistoEm || {} };
    subs.forEach((f) => f(cache));
  } catch {
    /* sem rede: mantém o último estado */
  }
}

export function usePresence(): Snapshot {
  const [snap, setSnap] = useState(cache);
  useEffect(() => {
    subs.add(setSnap);
    if (subs.size === 1) {
      void refresh();
      timer = window.setInterval(() => document.visibilityState === 'visible' && void refresh(), 30_000);
    }
    return () => {
      subs.delete(setSnap);
      if (!subs.size && timer) {
        window.clearInterval(timer);
        timer = null;
      }
    };
  }, []);
  return snap;
}

export function lastSeenLabel(iso?: string): string {
  if (!iso) return 'Desconectado';
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (!Number.isFinite(min)) return 'Desconectado';
  if (min < 1) return 'Visto agora há pouco';
  if (min < 60) return `Visto há ${min} min`;
  if (min < 1440) return `Visto há ${Math.floor(min / 60)} h`;
  return `Visto há ${Math.floor(min / 1440)} dia(s)`;
}
