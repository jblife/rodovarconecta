// Janela de comunicado aberta pela página inicial: mostra tudo do comunicado (vídeo ou imagem,
// resumo, texto completo, anexos), confirma a leitura no servidor e permite compartilhar.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Download, ExternalLink, Loader2, Paperclip, X } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';
import { optimizedAsset } from '../../lib/optimizedAsset';
import { MuralVideoPlayer } from './OpeningAnnouncementGate';
import { ShareToPeopleButton, announcementShareText } from '../ShareToPeople';
import { emitPortalToast } from '../ui/GlobalToastViewport';

const PLACEHOLDER_COVERS = ['/assets/banner-rodovar-conecta-highway.png', '/assets/login-rodovar-sunset-v2.png'];

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name || 'anexo';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function AnnouncementQuickView({
  announcement,
  currentUserId,
  onClose,
  onConfirmed,
  onOpenMural,
}: {
  announcement: any;
  currentUserId: string;
  onClose: () => void;
  onConfirmed: (id: string) => void;
  onOpenMural: (id: string) => void;
}) {
  const a = announcement;
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState('');
  const alreadyRead = Array.isArray(a.readReceipts) && a.readReceipts.some((r: any) => r.userId === currentUserId);
  const cover = a.coverImage && !PLACEHOLDER_COVERS.includes(a.coverImage) ? a.coverImage : a.bannerImage && !PLACEHOLDER_COVERS.includes(a.bannerImage) ? a.bannerImage : '';
  const priorityTone = a.priority === 'Urgente' ? 'bg-red-600 text-white' : a.priority === 'Importante' ? 'bg-amber-400 text-slate-950' : 'bg-blue-600 text-white';

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const confirmRead = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/mural/${encodeURIComponent(a.id)}/action`, {
        method: 'POST',
        headers: getAuthHeaders({ 'x-idempotency-key': `home-read-${a.id}-${currentUserId}` }),
        body: JSON.stringify({ action: 'READ' }),
      });
      if (!res.ok && res.status !== 409) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Não foi possível confirmar a leitura.');
      }
      onConfirmed(a.id);
      emitPortalToast({ type: 'success', title: 'Leitura confirmada', message: a.title });
    } catch (e) {
      emitPortalToast({ type: 'error', title: 'Comunicado', message: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const download = async (file: any) => {
    setDownloading(file.id || file.name);
    try {
      const url = file.id ? `/api/mural/${encodeURIComponent(a.id)}/attachments/${encodeURIComponent(file.id)}` : file.url;
      if (!url) throw new Error('Arquivo indisponível.');
      const res = await fetch(url, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error('Download não autorizado ou indisponível.');
      saveBlob(await res.blob(), file.name);
    } catch (e) {
      emitPortalToast({ type: 'error', title: 'Anexo', message: (e as Error).message });
    } finally {
      setDownloading('');
    }
  };

  const summary = String(a.summary || '').trim();
  const content = String(a.content || '').trim();

  return createPortal(
    <div className="fixed inset-0 z-[70] bg-slate-950/70 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <article
        role="dialog"
        aria-modal="true"
        aria-label={a.title}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[96dvh] sm:max-h-[92dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl"
      >
        <div className="relative shrink-0">
          {a.video ? (
            <div className="bg-black">
              <MuralVideoPlayer video={a.video} autoPlay className="w-full aspect-video" />
            </div>
          ) : cover ? (
            <img src={optimizedAsset(cover, 'banner')} alt="" className="w-full aspect-[16/7] object-cover" decoding="async" />
          ) : (
            <div className="h-3 bg-[linear-gradient(90deg,#FFD400,#E9BE00)]" />
          )}
          <button type="button" onClick={onClose} aria-label="Fechar comunicado" className="absolute right-3 top-3 w-10 h-10 grid place-items-center rounded-full bg-black/55 text-white backdrop-blur hover:bg-black/75">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 sm:px-7 py-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-black ${priorityTone}`}>{a.category || 'Comunicado'}</span>
            {a.priority && a.priority !== 'Normal' && <span className="rounded-full border border-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">{a.priority}</span>}
            <span className="text-xs text-slate-500">{[a.dateFormatted, a.authorName, a.department].filter(Boolean).join(' · ')}</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black leading-tight text-slate-950 [overflow-wrap:anywhere]">{a.title}</h2>
          {summary && summary !== content && <p className="text-sm font-semibold text-slate-700 [overflow-wrap:anywhere]">{summary}</p>}
          {content && <div className="whitespace-pre-line text-[15px] leading-relaxed text-slate-800 [overflow-wrap:anywhere]">{content}</div>}

          {Array.isArray(a.attachments) && a.attachments.length > 0 && (
            <div>
              <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-slate-500">Anexos ({a.attachments.length})</p>
              <div className="space-y-2">
                {a.attachments.map((f: any, i: number) => (
                  <button key={f.id || i} type="button" onClick={() => void download(f)} className="flex w-full items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-left hover:bg-slate-50">
                    <Paperclip className="w-4 h-4 shrink-0 text-slate-500" />
                    <span className="min-w-0 flex-1"><b className="block truncate text-sm text-slate-900">{f.name}</b>{f.size && <small className="text-slate-500">{f.size}</small>}</span>
                    {downloading === (f.id || f.name) ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4 text-slate-500" />}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="shrink-0 flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50 px-5 sm:px-7 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {a.requireReadConfirmation ? (
            alreadyRead ? (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-black text-emerald-700"><CheckCircle2 className="w-4 h-4" /> Leitura confirmada</span>
            ) : (
              <button type="button" disabled={busy} onClick={() => void confirmRead()} className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFD400] px-4 py-2.5 text-sm font-black text-slate-950 shadow-sm hover:brightness-95 disabled:opacity-60">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Confirmar leitura
              </button>
            )
          ) : (
            <span className="text-xs text-slate-500">Comunicado informativo</span>
          )}
          <ShareToPeopleButton currentUserId={currentUserId} payload={{ label: `Comunicado: ${a.title}`, buildText: (note) => announcementShareText(a, note) }} />
          <button type="button" onClick={() => onOpenMural(a.id)} className="ml-auto inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200/60">
            Abrir no Mural <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </article>
    </div>,
    document.body
  );
}
