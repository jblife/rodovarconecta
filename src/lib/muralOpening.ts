// Comunicado de abertura: janela que abre sozinha quando o colaborador entra no sistema.
// Regras compartilhadas entre servidor e tela (período, frequência e vídeo).

export type AberturaModo = 'UMA_VEZ' | 'DIARIO';

export interface MuralAbertura {
  ativo: boolean;
  /** UMA_VEZ: aparece uma única vez para cada colaborador. DIARIO: uma vez por dia enquanto durar o período. */
  modo: AberturaModo;
  inicioIso: string;
  fimIso: string;
}

export type MuralVideo = { tipo: 'YOUTUBE'; youtubeId: string } | { tipo: 'MP4'; videoId: string; nome?: string };

const MAX_DIAS = 365;

/** Extrai o ID de 11 caracteres de qualquer link do YouTube (watch, youtu.be, shorts, embed, live). */
export function parseYouTubeId(input: string): string | null {
  const raw = String(input || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\.|^m\.|^music\./, '').toLowerCase();
  let id: string | null = null;
  if (host === 'youtu.be') id = url.pathname.split('/')[1] || null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else {
      const m = /^\/(?:shorts|embed|live|v)\/([^/?#]+)/.exec(url.pathname);
      id = m ? m[1] : null;
    }
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

/** Link de incorporação sem cookies de rastreamento, já tocando. */
export function youTubeEmbedUrl(id: string, opts: { muted: boolean }): string {
  const p = new URLSearchParams({ autoplay: '1', mute: opts.muted ? '1' : '0', playsinline: '1', rel: '0', modestbranding: '1' });
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?${p.toString()}`;
}

export function sanitizeVideo(raw: any): MuralVideo | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  if (raw.tipo === 'YOUTUBE') {
    const id = parseYouTubeId(String(raw.youtubeId || raw.url || ''));
    return id ? { tipo: 'YOUTUBE', youtubeId: id } : undefined;
  }
  if (raw.tipo === 'MP4') {
    const id = String(raw.videoId || '');
    return /^[a-f0-9-]{36}$/i.test(id) ? { tipo: 'MP4', videoId: id, nome: String(raw.nome || '').replace(/[\r\n<>"]/g, '').slice(0, 120) || undefined } : undefined;
  }
  return undefined;
}

export function sanitizeAbertura(raw: any, now = new Date()): MuralAbertura | undefined {
  if (!raw || typeof raw !== 'object' || !raw.ativo) return undefined;
  const ini = Date.parse(String(raw.inicioIso || ''));
  const inicio = Number.isFinite(ini) ? new Date(ini) : now;
  let fim = Date.parse(String(raw.fimIso || ''));
  if (!Number.isFinite(fim) || fim <= inicio.getTime()) fim = inicio.getTime() + 7 * 86_400_000;
  fim = Math.min(fim, inicio.getTime() + MAX_DIAS * 86_400_000);
  return { ativo: true, modo: raw.modo === 'DIARIO' ? 'DIARIO' : 'UMA_VEZ', inicioIso: inicio.toISOString(), fimIso: new Date(fim).toISOString() };
}

/** Dia no horário de Brasília (AAAA-MM-DD) — "uma vez por dia" vira à meia-noite de Brasília. */
export function brasiliaDay(d: Date): string {
  return new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
}

/** Deve abrir agora para esta pessoa? lastSeenIso = última vez que ela fechou a janela deste comunicado. */
export function shouldShowOpening(ab: MuralAbertura | undefined, lastSeenIso: string | undefined, now = new Date()): boolean {
  if (!ab?.ativo) return false;
  const t = now.getTime();
  if (t < Date.parse(ab.inicioIso) || t > Date.parse(ab.fimIso)) return false;
  if (!lastSeenIso) return true;
  if (ab.modo === 'UMA_VEZ') return false;
  return brasiliaDay(new Date(lastSeenIso)) !== brasiliaDay(now);
}

/** Quantos dias (arredondado para cima) o período cobre — para mostrar na tela. */
export function aberturaDias(ab: Pick<MuralAbertura, 'inicioIso' | 'fimIso'>): number {
  return Math.max(1, Math.ceil((Date.parse(ab.fimIso) - Date.parse(ab.inicioIso)) / 86_400_000));
}
