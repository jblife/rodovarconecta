// Abre sozinho os comunicados de abertura quando o colaborador entra no sistema.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, CheckCircle2, Megaphone, Volume2, X } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';
import { youTubeEmbedUrl, type MuralVideo } from '../../lib/muralOpening';

interface OpeningItem {
  id: string;
  title: string;
  summary: string;
  content: string;
  category: string;
  priority: 'Normal' | 'Importante' | 'Urgente';
  authorName: string;
  department: string;
  dateFormatted: string;
  bannerImage?: string;
  coverImage?: string;
  video: MuralVideo | null;
  requireReadConfirmation: boolean;
  lido: boolean;
}

/** Player do vídeo do comunicado: tenta tocar com som; se o navegador bloquear, toca mudo e oferece "Ativar som". */
export function MuralVideoPlayer({ video, autoPlay = true, className = '' }: { video: MuralVideo; autoPlay?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(false);
  const activated = typeof navigator !== 'undefined' && (navigator as any).userActivation?.hasBeenActive;
  const [ytMuted, setYtMuted] = useState(!activated);

  useEffect(() => {
    const el = ref.current;
    if (!el || !autoPlay) return;
    el.muted = false;
    el.play().catch(() => {
      el.muted = true;
      setMuted(true);
      void el.play().catch(() => undefined);
    });
  }, [autoPlay, video.tipo === 'MP4' ? video.videoId : '']);

  if (video.tipo === 'YOUTUBE') {
    return (
      <div className={`relative w-full aspect-video bg-black ${className}`}>
        <iframe key={String(ytMuted)} src={youTubeEmbedUrl(video.youtubeId, { muted: autoPlay ? ytMuted : true }).replace('autoplay=1', `autoplay=${autoPlay ? 1 : 0}`)} title="Vídeo do comunicado" className="absolute inset-0 w-full h-full" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        {autoPlay && ytMuted && (
          <button type="button" onClick={() => setYtMuted(false)} className="absolute left-3 bottom-3 inline-flex items-center gap-1.5 rounded-full bg-[#FFD400] px-3 py-1.5 text-xs font-black text-[#080B0D] shadow-lg"><Volume2 className="w-4 h-4" /> Ativar som</button>
        )}
      </div>
    );
  }
  return (
    <div className={`relative w-full bg-black ${className}`}>
      <video ref={ref} src={`/api/mural/videos/${video.videoId}`} controls playsInline preload="metadata" autoPlay={autoPlay} className="w-full max-h-[52vh] bg-black" />
      {muted && (
        <button type="button" onClick={() => { if (ref.current) { ref.current.muted = false; void ref.current.play().catch(() => undefined); } setMuted(false); }} className="absolute left-3 bottom-14 inline-flex items-center gap-1.5 rounded-full bg-[#FFD400] px-3 py-1.5 text-xs font-black text-[#080B0D] shadow-lg"><Volume2 className="w-4 h-4" /> Ativar som</button>
      )}
    </div>
  );
}

export function OpeningAnnouncementGate({ userId, onOpenMural }: { userId: string; onOpenMural: (id: string) => void }) {
  const [items, setItems] = useState<OpeningItem[]>([]);
  const [idx, setIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const checked = useRef('');

  useEffect(() => {
    if (!userId || checked.current === userId) return;
    checked.current = userId;
    const t = window.setTimeout(() => {
      fetch('/api/mural/abertura', { headers: getAuthHeaders() })
        .then((r) => (r.ok ? r.json() : { announcements: [] }))
        .then((d) => setItems(Array.isArray(d.announcements) ? d.announcements : []))
        .catch(() => undefined);
    }, 900);
    return () => window.clearTimeout(t);
  }, [userId]);

  const a = items[idx];
  useEffect(() => {
    if (!a) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [a?.id]);

  if (!a) return null;

  const markSeen = async (confirmRead: boolean) => {
    setBusy(true);
    try {
      await fetch(`/api/mural/${a.id}/abertura/visto`, { method: 'POST', headers: getAuthHeaders(), body: '{}' });
      if (confirmRead && a.requireReadConfirmation && !a.lido) {
        await fetch(`/api/mural/${a.id}/action`, { method: 'POST', headers: getAuthHeaders({ 'x-idempotency-key': `abertura-${a.id}-${Date.now()}` }), body: JSON.stringify({ action: 'READ' }) });
      }
    } catch {
      /* se cair, a janela volta na próxima entrada */
    } finally {
      setBusy(false);
    }
  };
  const next = async (confirmRead: boolean) => {
    await markSeen(confirmRead);
    setIdx((i) => i + 1);
  };
  const tone = a.priority === 'Urgente' ? 'bg-red-600 text-white' : a.priority === 'Importante' ? 'bg-amber-400 text-[#080B0D]' : 'bg-[#FFD400] text-[#080B0D]';
  const needsConfirm = a.requireReadConfirmation && !a.lido;

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#05070a]/85 backdrop-blur-sm p-2 sm:p-6" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="opening-title" className="w-full max-w-4xl max-h-[96dvh] flex flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <header className="relative shrink-0 flex items-center gap-3 px-5 py-3.5 text-white bg-[radial-gradient(circle_at_100%_0%,rgba(255,212,0,.2),transparent_45%),linear-gradient(120deg,#07090c,#151b24)]">
          <span className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#FFD400] via-[#FFD400]/50 to-transparent" aria-hidden="true" />
          <span className="w-10 h-10 rounded-2xl bg-[#FFD400] text-[#080B0D] flex items-center justify-center"><Megaphone className="w-5 h-5" /></span>
          <div className="flex-1 min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#FFD400]">Comunicado oficial{items.length > 1 ? ` · ${idx + 1} de ${items.length}` : ''}</p>
            <p className="text-xs text-slate-400 truncate">{a.authorName} · {a.department} · {a.dateFormatted}</p>
          </div>
          <span className={`hidden sm:inline-flex rounded-full px-3 py-1 text-[11px] font-black ${tone}`}>{a.priority === 'Normal' ? a.category : a.priority}</span>
          {!needsConfirm && <button type="button" onClick={() => void next(false)} aria-label="Fechar" className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10"><X className="w-5 h-5" /></button>}
        </header>
        <div className="flex-1 min-h-0 overflow-y-auto">
          {a.video ? <MuralVideoPlayer video={a.video} /> : a.bannerImage ? <img src={a.bannerImage} alt="" className="w-full max-h-[38vh] object-cover" /> : null}
          <div className="px-5 sm:px-8 py-5 space-y-3">
            <h2 id="opening-title" className="text-2xl sm:text-3xl font-black text-[#080B0D] leading-tight">{a.title}</h2>
            {a.summary && <p className="text-base font-semibold text-slate-600">{a.summary}</p>}
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">{a.content}</p>
          </div>
        </div>
        <footer className="shrink-0 border-t border-slate-200 bg-slate-50 px-5 py-3 flex flex-wrap items-center justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => { void markSeen(false); onOpenMural(a.id); setIdx(items.length); }} className="mr-auto px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-700 inline-flex items-center gap-1.5">Ver no Mural <ArrowRight className="w-4 h-4" /></button>
          <button type="button" disabled={busy} onClick={() => void next(true)} className="px-6 py-2.5 rounded-xl bg-[#FFD400] text-[#080B0D] text-sm font-black inline-flex items-center gap-2 hover:brightness-105 disabled:opacity-60">
            <CheckCircle2 className="w-4 h-4" /> {needsConfirm ? 'Li e estou ciente' : idx + 1 < items.length ? 'Próximo comunicado' : 'Entendi'}
          </button>
        </footer>
      </section>
    </div>,
    document.body
  );
}
