/** Link do mapa: usa o link colado (http/https) ou pesquisa o texto/coordenadas no Google Maps. */
export function buildLocationMapUrl(raw?: string | null): string | null {
  const text = String(raw || '').trim();
  if (!text) return null;
  const urlMatch = text.match(/https?:\/\/[^\s<>"']+/i);
  if (urlMatch) {
    try {
      const url = new URL(urlMatch[0]);
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.toString();
    } catch {
      /* segue para a busca */
    }
  }
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(text.slice(0, 300));
}
