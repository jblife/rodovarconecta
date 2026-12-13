// Janela de comunicado aberta pela página inicial: mostra tudo do comunicado (vídeo ou imagem,
// resumo, texto completo, anexos), confirma a leitura no servidor e permite compartilhar.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Copy, Download, ExternalLink, Loader2, Newspaper, Paperclip, X } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';
import { optimizedAsset } from '../../lib/optimizedAsset';
import { MuralVideoPlayer } from './OpeningAnnouncementGate';
import { ShareToPeopleButton, announcementShareText } from '../ShareToPeople';
import { emitPortalToast } from '../ui/GlobalToastViewport';

const PLACEHOLDER_COVERS = ['/assets/banner-rodovar-conecta-highway.png', '/assets/login-rodovar-sunset-v2.png'];

/** Notícia do Radar RODOVAR: texto da matéria sem as linhas técnicas antigas (fonte/link/rodapé). */
function newsBody(content: string, summary: string): string {
  const lines = String(content || '')
    .split('\n')
    .filter((l) => !/^(Fonte:|Leia a matéria completa:|Publicado automaticamente pelo Radar RODOVAR)/i.test(l.trim()) && !/^https?:\/\//i.test(l.trim()));
  const text = lines.join('\n').trim();
  if (!text || /^Notícia de .+ sobre transporte e estradas\.?$/i.test(text)) return /^Notícia de .+ sobre transporte e estradas\.?$/i.test(summary) ? '' : summary;
  return text;
}
const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
const fmtPublished = (iso?: string) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t)
    ? new Date(t).toLocaleString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', ' às')
    : '';
};
const WaIcon = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true"><path fill="currentColor" d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.3-1.4-.9-.8-1.4-1.7-1.6-2-.2-.3 0-.4.1-.6l.4-.5c.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5.7.3 1.3.5 1.7.6.7.2 1.4.2 1.9.1.6-.1 1.7-.7 2-1.4.2-.7.2-1.2.2-1.4-.1-.1-.3-.2-.6-.3zM12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2z"/></svg>
);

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
  const isNews = !!a.autoNews;
  const src = (a.source || {}) as { name?: string; url?: string; publishedAt?: string; site?: string; viaGoogle?: boolean };
  const originalUrl = /^https?:\/\//i.test(String(src.url || '')) ? String(src.url) : '';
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
          ) : cover || isNews ? (
            <figure className="relative m-0">
              <img src={optimizedAsset(cover || a.coverImage || a.bannerImage || PLACEHOLDER_COVERS[0], 'banner')} alt="" className={`w-full object-cover ${isNews ? 'aspect-[16/9] sm:aspect-[16/8]' : 'aspect-[16/7]'}`} decoding="async" />
              {isNews && (
                <>
                  <div className="absolute inset-0 bg-[linear-gradient(180deg,transparent_45%,rgba(2,6,23,.75))]" />
                  <figcaption className="absolute left-4 bottom-3 right-16 flex items-center gap-2 text-white">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFD400] px-2.5 py-1 text-[11px] font-black text-slate-950"><Newspaper className="w-3.5 h-3.5" /> {a.category || 'Notícias da Estrada'}</span>
                    {!cover && <span className="text-[11px] font-semibold text-white/80">Imagem ilustrativa</span>}
                  </figcaption>
                </>
              )}
            </figure>
          ) : (
            <div className="h-3 bg-[linear-gradient(90deg,#FFD400,#E9BE00)]" />
          )}
          <button type="button" onClick={onClose} aria-label="Fechar comunicado" className="absolute right-3 top-3 w-10 h-10 grid place-items-center rounded-full bg-black/55 text-white backdrop-blur hover:bg-black/75">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 sm:px-7 py-5 space-y-4">
          {isNews ? (
            <>
              <p className="text-[12px] font-bold uppercase tracking-wider text-[#B58A00]">{src.name || 'Radar RODOVAR'}{hostOf(src.site || originalUrl) && !src.viaGoogle ? ` · ${hostOf(src.site || originalUrl)}` : src.site ? ` · ${hostOf(src.site)}` : ''}</p>
              <h2 className="text-[22px] sm:text-[28px] font-black leading-[1.15] tracking-tight text-slate-950 [overflow-wrap:anywhere]">{a.title}</h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-200 pb-3 text-[12.5px] text-slate-500">
                {fmtPublished(src.publishedAt) && <span>Publicado em <b className="text-slate-700">{fmtPublished(src.publishedAt)}</b></span>}
                <span>Selecionada pelo <b className="text-slate-700">Radar RODOVAR</b></span>
              </div>
              {newsBody(content, summary) ? (
                <p className="text-[16px] sm:text-[17px] leading-[1.7] text-slate-800 [overflow-wrap:anywhere] first-letter:float-left first-letter:mr-2 first-letter:text-[3.1em] first-letter:leading-[.85] first-letter:font-black first-letter:text-slate-950">{newsBody(content, summary)}</p>
              ) : (
                <p className="text-[15px] leading-relaxed text-slate-600">O texto completo desta notícia está no site do veículo que a publicou.</p>
              )}
              {originalUrl && (
                <a href={originalUrl} target="_blank" rel="noopener noreferrer" className="group flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 hover:border-[#FFD400] hover:bg-amber-50/60 transition">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-slate-950 text-[#FFD400]"><Newspaper className="w-5 h-5" /></span>
                  <span className="min-w-0 flex-1">
                    <b className="block text-[14px] text-slate-950">Ler a matéria completa</b>
                    <small className="block truncate text-[12px] text-slate-500">no site {src.name || hostOf(originalUrl)}</small>
                  </span>
                  <ExternalLink className="w-4 h-4 shrink-0 text-slate-500 group-hover:text-slate-900" />
                </a>
              )}
            </>
          ) : (
          <>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-black ${priorityTone}`}>{a.category || 'Comunicado'}</span>
            {a.priority && a.priority !== 'Normal' && <span className="rounded-full border border-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">{a.priority}</span>}
            <span className="text-xs text-slate-500">{[a.dateFormatted, a.authorName, a.department].filter(Boolean).join(' · ')}</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black leading-tight text-slate-950 [overflow-wrap:anywhere]">{a.title}</h2>
          {summary && summary !== content && <p className="text-sm font-semibold text-slate-700 [overflow-wrap:anywhere]">{summary}</p>}
          {content && <div className="whitespace-pre-line text-[15px] leading-relaxed text-slate-800 [overflow-wrap:anywhere]">{content}</div>}
          </>
          )}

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
            <span className="text-xs text-slate-500">{isNews ? 'Compartilhar notícia' : 'Comunicado informativo'}</span>
          )}
          {isNews && originalUrl ? (
            <>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`${a.title}\n\n${originalUrl}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#25D366] px-3.5 py-2 text-[13px] font-black text-white shadow-sm hover:brightness-95"
              >
                <WaIcon /> WhatsApp
              </a>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(originalUrl).then(
                    () => emitPortalToast({ type: 'success', title: 'Link copiado', message: 'Link original da matéria.' }),
                    () => emitPortalToast({ type: 'error', title: 'Notícia', message: 'Não foi possível copiar o link.' })
                  );
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-100"
              >
                <Copy className="w-4 h-4" /> Copiar link
              </button>
            </>
          ) : (
            <ShareToPeopleButton currentUserId={currentUserId} payload={{ label: `Comunicado: ${a.title}`, buildText: (note) => announcementShareText(a, note) }} />
          )}
          <button type="button" onClick={() => onOpenMural(a.id)} className="ml-auto inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200/60">
            Abrir no Mural <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </article>
    </div>,
    document.body
  );
}
