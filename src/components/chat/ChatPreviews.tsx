// Pré-visualizações do chat: foto em tela cheia, vídeo no balão, links do YouTube/imagens/vídeos
// e cartão de comunicado compartilhado (abre direto no Mural).
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, ExternalLink, Megaphone, Play, X } from 'lucide-react';
import { parseYouTubeId } from '../../lib/muralOpening';

const URL_RE = /https?:\/\/[^\s<>"']+/gi;

export function extractUrls(text: string): string[] {
  return Array.from(new Set((text.match(URL_RE) || []).map((u) => u.replace(/[),.;!?]+$/, '')))).slice(0, 3);
}

/** Quebra o texto em pedaços de texto e links clicáveis. */
export function splitLinks(text: string): { type: 'text' | 'link'; value: string }[] {
  const out: { type: 'text' | 'link'; value: string }[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const raw = m[0].replace(/[),.;!?]+$/, '');
    const idx = m.index ?? 0;
    if (idx > last) out.push({ type: 'text', value: text.slice(last, idx) });
    out.push({ type: 'link', value: raw });
    last = idx + raw.length;
  }
  if (last < text.length) out.push({ type: 'text', value: text.slice(last) });
  return out;
}

const isImageUrl = (u: string) => /\.(png|jpe?g|webp|gif|avif)(\?|#|$)/i.test(u);
const isVideoUrl = (u: string) => /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(u);

function internalAnnouncementId(u: string): string | null {
  try {
    const url = new URL(u);
    if (url.origin !== window.location.origin) return null;
    if (!/^\/(comunicados|mural)/.test(url.pathname)) return null;
    return url.searchParams.get('registro');
  } catch {
    return null;
  }
}

export const isInternalAnnouncementLink = (u: string) => !!internalAnnouncementId(u);

/** Foto em tela cheia (toque fora ou ESC fecha; dá para baixar). */
export function ImageLightbox({ src, name, onClose }: { src: string; name?: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return createPortal(
    <div className="chat-lightbox" role="dialog" aria-modal="true" aria-label="Foto" onClick={onClose}>
      <div className="chat-lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <span>{name || 'Foto'}</span>
        <a href={src} download={name || 'foto'} aria-label="Baixar foto"><Download size={20} /></a>
        <button type="button" onClick={onClose} aria-label="Fechar"><X size={22} /></button>
      </div>
      <img src={src} alt={name || ''} onClick={(e) => e.stopPropagation()} />
    </div>,
    document.body
  );
}

function YouTubePreview({ id }: { id: string }) {
  const [playing, setPlaying] = useState(false);
  return playing ? (
    <div className="chat-link-video">
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0`}
        title="Vídeo do YouTube"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  ) : (
    <button type="button" className="chat-link-video chat-link-video--thumb" onClick={() => setPlaying(true)} aria-label="Assistir vídeo">
      <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" loading="lazy" />
      <span className="chat-play"><Play size={22} fill="currentColor" /></span>
      <span className="chat-link-badge">YouTube</span>
    </button>
  );
}

function AnnouncementCard({ id, text }: { id: string; text: string }) {
  const title = (text.split('\n').find((l) => l.includes('Comunicado:')) || '').replace(/^.*Comunicado:\s*/, '') || 'Comunicado do Mural';
  return (
    <div className="chat-ann-card">
      <span className="chat-ann-icon"><Megaphone size={16} /></span>
      <span className="chat-ann-main">
        <small>Comunicado compartilhado</small>
        <strong>{title}</strong>
      </span>
      <button
        type="button"
        onClick={() => window.dispatchEvent(new CustomEvent('rodovar:workspace-navigate', { detail: { section: 'comunicados', recordId: id } }))}
      >
        Abrir <ExternalLink size={13} />
      </button>
    </div>
  );
}

/** Mostra até 2 pré-visualizações dos links da mensagem. */
export function LinkPreviews({ text }: { text: string }) {
  const [lightbox, setLightbox] = useState<string | null>(null);
  const urls = extractUrls(text);
  if (!urls.length) return null;
  const items: React.ReactNode[] = [];
  for (const u of urls) {
    if (items.length >= 2) break;
    const ann = internalAnnouncementId(u);
    if (ann) {
      items.push(<AnnouncementCard key={u} id={ann} text={text} />);
      continue;
    }
    const yt = parseYouTubeId(u);
    if (yt) {
      items.push(<YouTubePreview key={u} id={yt} />);
      continue;
    }
    if (isImageUrl(u)) {
      items.push(
        <button key={u} type="button" className="chat-att-image" onClick={() => setLightbox(u)}>
          <img src={u} alt="" loading="lazy" referrerPolicy="no-referrer" />
        </button>
      );
      continue;
    }
    if (isVideoUrl(u)) {
      items.push(
        <div key={u} className="chat-link-video chat-link-video--native">
          <video src={u} controls playsInline preload="metadata" />
        </div>
      );
    }
  }
  if (!items.length) return null;
  return (
    <div className="chat-previews">
      {items}
      {lightbox && <ImageLightbox src={lightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}
