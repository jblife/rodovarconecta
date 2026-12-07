// Links para motorista e cliente sempre com cadeado (https): o GPS do celular não funciona em http.
import { useEffect, useState } from 'react';

let cache: Promise<string> | null = null;

/** Endereço público https do portal (túnel). Se já estamos em https, usa o próprio endereço. */
export function fetchSecureOrigin(): Promise<string> {
  if (typeof window !== 'undefined' && window.location.protocol === 'https:') return Promise.resolve(window.location.origin);
  if (!cache) {
    cache = fetch('/api/publico/endereco-seguro', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (typeof j?.url === 'string' && j.url.startsWith('https://') ? j.url : ''))
      .catch(() => '');
    void cache.then((v) => { if (!v) cache = null; });
  }
  return cache;
}

/** Origem para montar links públicos: https quando houver; senão o endereço atual. */
export function useShareOrigin(): { origin: string; secure: boolean } {
  const [secureOrigin, setSecureOrigin] = useState(() => (typeof window !== 'undefined' && window.location.protocol === 'https:' ? window.location.origin : ''));
  useEffect(() => {
    let alive = true;
    void fetchSecureOrigin().then((o) => alive && o && setSecureOrigin(o));
    return () => { alive = false; };
  }, []);
  return { origin: secureOrigin || window.location.origin, secure: Boolean(secureOrigin) };
}
