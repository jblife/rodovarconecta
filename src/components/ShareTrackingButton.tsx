// Botão "Compartilhar rastreio": gera o link público do frete (sem senha) para enviar ao cliente.
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, ExternalLink, Link2, Loader2, MessageCircle, Share2, Unlink, X } from 'lucide-react';
import { fetchSecureOrigin } from '../lib/secureLink';
import { getAuthHeaders } from '../lib/serverApi';

interface Props {
  freightId: string;
  protocol: string;
  cliente?: string;
  destino?: string;
  className?: string;
  compact?: boolean;
}

export function ShareTrackingButton({ freightId, protocol, cliente, destino, className, compact }: Props) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [info, setInfo] = useState<{ criadoPor?: string; visualizacoes?: number }>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const generate = async () => {
    setOpen(true);
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/rastreio-publico/${encodeURIComponent(freightId)}`, { method: 'POST', credentials: 'include', headers: getAuthHeaders(true) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.path) throw new Error(json?.error || 'Não foi possível gerar o link.');
      setUrl(`${await fetchSecureOrigin() || window.location.origin}${json.path}`);
      setInfo({ criadoPor: json.criadoPor, visualizacoes: json.visualizacoes });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const revoke = async () => {
    if (!window.confirm('Desativar este link? Quem tiver o link perde o acesso. Você pode gerar um novo depois.')) return;
    setLoading(true);
    try {
      await fetch(`/api/rastreio-publico/${encodeURIComponent(freightId)}`, { method: 'DELETE', credentials: 'include', headers: getAuthHeaders() });
      setUrl('');
      setOpen(false);
    } finally {
      setLoading(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const message = `Olá${cliente ? `, ${cliente}` : ''}! Acompanhe o frete ${protocol}${destino ? ` para ${destino}` : ''} da RODOVAR em tempo real: ${url}`;
  const nativeShare = async () => {
    try {
      await (navigator as any).share({ title: `Rastreio do frete ${protocol}`, text: message, url });
    } catch {
      /* cancelado */
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          void generate();
        }}
        className={className || 'inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 text-[11px] font-extrabold cursor-pointer'}
        title="Compartilhar link de rastreio com o cliente (sem senha)"
        aria-label={`Compartilhar rastreio do frete ${protocol}`}
      >
        <Share2 size={13} />
        {!compact && 'Rastreio'}
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-[120] bg-black/45 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={`Link de rastreio do frete ${protocol}`} onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) setOpen(false); }}>
            <div className="bg-white rounded-2xl w-full max-w-md p-5 space-y-3 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-extrabold text-[#15191D] flex items-center gap-1.5"><Link2 size={16} /> Rastreio público · {protocol}</h3>
                  <p className="text-[11px] text-gray-500 mt-0.5">O cliente vê onde a carga está, as etapas e a previsão de entrega. Não mostra valores, documentos nem dados pessoais.</p>
                </div>
                <button type="button" onClick={() => setOpen(false)} aria-label="Fechar"><X className="w-5 h-5 text-gray-400" /></button>
              </div>
              {loading && !url && <p className="text-xs text-gray-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Gerando link…</p>}
              {error && <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
              {url && (
                <>
                  <div className="flex gap-2">
                    <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="flex-1 min-w-0 px-3 py-2 text-[11px] font-mono border border-gray-300 rounded-lg bg-gray-50" aria-label="Link de rastreio" />
                    <button type="button" onClick={copy} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#0B2A4A] text-white text-xs font-bold">
                      {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copiado' : 'Copiar'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold"><MessageCircle size={14} /> Enviar no WhatsApp</a>
                    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-xs font-bold text-[#15191D]"><ExternalLink size={14} /> Ver como o cliente</a>
                    {typeof (navigator as any).share === 'function' && (
                      <button type="button" onClick={nativeShare} className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-xs font-bold text-[#15191D]"><Share2 size={14} /> Outros apps</button>
                    )}
                    <button type="button" onClick={revoke} disabled={loading} className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 text-red-700 text-xs font-bold"><Unlink size={14} /> Desativar link</button>
                  </div>
                  <p className="text-[10px] text-gray-400">Link criado por {info.criadoPor || '—'} · {info.visualizacoes || 0} visualização(ões).</p>
                </>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
