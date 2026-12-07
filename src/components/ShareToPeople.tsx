// Compartilhar com colegas do sistema: escolhe pessoas (fotos das conversas recentes + "+" para buscar
// pelo nome), escreve um recado opcional e envia. Chega na caixa de Mensagens de cada pessoa.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Loader2, Plus, Search, Send, Share2, X } from 'lucide-react';
import type { Employee } from '../types';
import { apiDmConversations, apiDmSend } from '../lib/serverApi';
import { searchEmployees } from '../lib/employeeDirectory';
import { emitPortalToast } from './ui/GlobalToastViewport';

const DEFAULT_AVATAR = '/assets/default-avatar.png';

interface Person {
  id: string;
  name: string;
  avatar?: string;
  sub?: string;
}

function PersonAvatar({ p, size = 48 }: { p: Person; size?: number }) {
  const [failed, setFailed] = useState(false);
  const initials = p.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
  const hasPhoto = !!p.avatar && !p.avatar.includes('default-avatar') && !failed;
  return hasPhoto ? (
    <img src={p.avatar} alt="" onError={() => setFailed(true)} className="rounded-full object-cover ring-2 ring-white shadow" style={{ width: size, height: size }} />
  ) : (
    <span className="rounded-full grid place-items-center bg-gradient-to-br from-slate-800 to-slate-950 text-[#FFD400] font-black ring-2 ring-white shadow" style={{ width: size, height: size, fontSize: size * 0.34 }}>
      {initials || '?'}
    </span>
  );
}

export interface SharePayload {
  /** Título curto mostrado na janela (ex.: "Comunicado: Campanha de saúde"). */
  label: string;
  /** Texto enviado; recebe o recado opcional digitado pela pessoa. */
  buildText: (note: string) => string;
}

export function ShareToPeopleDialog({ currentUserId, payload, onClose }: { currentUserId: string; payload: SharePayload; onClose: () => void }) {
  const [recent, setRecent] = useState<Person[]>([]);
  const [picked, setPicked] = useState<Person[]>([]);
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Person[]>([]);
  const [loadingResults, setLoadingResults] = useState(false);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void apiDmConversations().then((list) =>
      setRecent(
        list
          .map((c) => ({ id: c.other.id, name: c.other.name, avatar: c.other.avatar, sub: c.other.roleTitle || c.other.department }))
          .filter((p) => p.id !== currentUserId)
          .slice(0, 8)
      )
    );
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [currentUserId, onClose]);

  useEffect(() => {
    if (!searching) return;
    searchRef.current?.focus();
    const ctrl = new AbortController();
    setLoadingResults(true);
    const t = window.setTimeout(() => {
      searchEmployees({ q: q.trim(), limit: 30, signal: ctrl.signal })
        .then((r) =>
          setResults(
            r.employees
              .filter((e: Employee) => e.id !== currentUserId && e.active !== false && e.accessProfile !== 'PAINEL_TV')
              .map((e: Employee) => ({ id: e.id, name: e.name, avatar: e.avatar, sub: e.roleTitle || e.department }))
          )
        )
        .catch(() => undefined)
        .finally(() => setLoadingResults(false));
    }, 220);
    return () => {
      ctrl.abort();
      window.clearTimeout(t);
    };
  }, [searching, q, currentUserId]);

  const isPicked = (id: string) => picked.some((p) => p.id === id);
  const toggle = (p: Person) => setPicked((list) => (list.some((x) => x.id === p.id) ? list.filter((x) => x.id !== p.id) : [...list, p]));

  const shown = useMemo(() => {
    // Pessoas escolhidas pela busca também aparecem na fileira de fotos
    const extra = picked.filter((p) => !recent.some((r) => r.id === p.id));
    return [...extra, ...recent];
  }, [picked, recent]);

  const send = async () => {
    if (!picked.length || sending) return;
    setSending(true);
    const text = payload.buildText(note.trim());
    const key = `share-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const results = await Promise.all(picked.map((p) => apiDmSend(p.id, text, `${key}-${p.id}`).catch(() => ({ ok: false, error: 'Falha de rede.' }))));
    setSending(false);
    const failed = picked.filter((_, i) => !results[i].ok);
    if (failed.length === 0) {
      emitPortalToast({ type: 'success', title: 'Compartilhado', message: `Enviado para ${picked.length === 1 ? picked[0].name : `${picked.length} pessoas`} na caixa de Mensagens.` });
      onClose();
    } else {
      emitPortalToast({ type: 'error', title: 'Compartilhar', message: `Não foi possível enviar para ${failed.map((f) => f.name).join(', ')}.` });
      setPicked(failed);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[95] bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Compartilhar com colegas"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl pb-[env(safe-area-inset-bottom)]"
      >
        <div className="flex items-center gap-3 px-5 py-4 bg-[linear-gradient(120deg,#07090c,#1b2430)] text-white">
          <span className="w-10 h-10 rounded-xl bg-[#FFD400] text-slate-950 grid place-items-center shrink-0"><Share2 className="w-5 h-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-base font-black">Compartilhar</p>
            <p className="text-[11px] text-slate-400 truncate">{payload.label}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="rounded-lg p-2 hover:bg-white/10"><X className="w-5 h-5" /></button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div>
            <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-slate-500">Para quem?</p>
            <div className="flex gap-3 overflow-x-auto pb-1 [scrollbar-width:thin]">
              <button type="button" onClick={() => setSearching(true)} className="flex w-16 shrink-0 flex-col items-center gap-1 text-center" aria-label="Buscar pessoa pelo nome">
                <span className="w-12 h-12 rounded-full grid place-items-center border-2 border-dashed border-slate-300 bg-slate-50 text-slate-700 hover:border-slate-900"><Plus className="w-5 h-5" /></span>
                <span className="text-[10px] font-bold text-slate-600">Buscar</span>
              </button>
              {shown.map((p) => (
                <button key={p.id} type="button" onClick={() => toggle(p)} aria-pressed={isPicked(p.id)} className="relative flex w-16 shrink-0 flex-col items-center gap-1 text-center">
                  <span className={`rounded-full ${isPicked(p.id) ? 'ring-[3px] ring-[#FFD400]' : ''}`}><PersonAvatar p={p} /></span>
                  {isPicked(p.id) && <span className="absolute right-1 top-0 w-5 h-5 rounded-full bg-[#FFD400] grid place-items-center border-2 border-white"><Check className="w-3 h-3" /></span>}
                  <span className="w-full truncate text-[10px] font-bold text-slate-700">{p.name.split(' ')[0]}</span>
                </button>
              ))}
            </div>
            {shown.length === 0 && !searching && <p className="mt-1 text-xs text-slate-500">Toque em <b>+</b> e digite o nome da pessoa.</p>}
          </div>

          {searching && (
            <div className="rounded-2xl border border-slate-200 p-3">
              <label className="relative block">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Digite o nome do colaborador" className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-base sm:text-sm" />
              </label>
              <ul className="mt-2 max-h-56 overflow-y-auto divide-y divide-slate-100">
                {loadingResults && <li className="py-3 text-center text-xs text-slate-500"><Loader2 className="inline w-4 h-4 animate-spin" /> Buscando…</li>}
                {!loadingResults && results.length === 0 && <li className="py-3 text-center text-xs text-slate-500">Ninguém encontrado.</li>}
                {!loadingResults &&
                  results.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => toggle(p)} className="flex w-full items-center gap-3 py-2 text-left">
                        <PersonAvatar p={p} size={36} />
                        <span className="min-w-0 flex-1"><b className="block truncate text-sm text-slate-900">{p.name}</b><span className="block truncate text-[11px] text-slate-500">{p.sub}</span></span>
                        <span className={`w-6 h-6 rounded-full grid place-items-center border ${isPicked(p.id) ? 'bg-[#FFD400] border-[#E9BE00]' : 'border-slate-300'}`}>{isPicked(p.id) && <Check className="w-3.5 h-3.5" />}</span>
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          )}

          {picked.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {picked.map((p) => (
                <span key={p.id} className="inline-flex items-center gap-1 rounded-full bg-slate-900 pl-1 pr-2 py-0.5 text-[11px] font-bold text-white">
                  <PersonAvatar p={p} size={20} /> {p.name.split(' ').slice(0, 2).join(' ')}
                  <button type="button" onClick={() => toggle(p)} aria-label={`Tirar ${p.name}`} className="ml-0.5 text-slate-400 hover:text-white"><X className="w-3 h-3" /></button>
                </span>
              ))}
            </div>
          )}

          <label className="block">
            <span className="mb-1 block text-[11px] font-black uppercase tracking-wider text-slate-500">Recado (opcional)</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))} rows={2} placeholder="Ex.: Dá uma olhada nisso, por favor." className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base sm:text-sm" />
          </label>
        </div>

        <div className="flex items-center gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
          <span className="mr-auto text-xs text-slate-500">{picked.length ? `${picked.length} pessoa(s)` : 'Escolha ao menos uma pessoa'}</span>
          <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm font-bold text-slate-600">Cancelar</button>
          <button type="button" disabled={!picked.length || sending} onClick={() => void send()} className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-sm font-black text-[#FFD400] disabled:opacity-50">
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Enviar
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/** Botão pronto "Compartilhar" que abre a janela de pessoas. */
export function ShareToPeopleButton({ currentUserId, payload, className = '', compact = false }: { currentUserId: string; payload: SharePayload; className?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className || 'inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50'}>
        <Share2 className="w-4 h-4" /> {!compact && 'Compartilhar'}
      </button>
      {open && <ShareToPeopleDialog currentUserId={currentUserId} payload={payload} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Texto padrão para compartilhar um comunicado (o chat mostra como cartão com botão de abrir). */
export function announcementShareText(a: { id: string; title: string; summary?: string }, note: string): string {
  const link = `${window.location.origin}/comunicados?registro=${encodeURIComponent(a.id)}`;
  return [note, `📢 Comunicado: ${a.title}`, a.summary ? a.summary.slice(0, 220) : '', link].filter(Boolean).join('\n');
}
