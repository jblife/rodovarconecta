// Faixa do modo offline: avisa quando o servidor cai, mostra a fila guardada e o resultado da sincronização.
import React, { useEffect, useState } from 'react';
import { CheckCircle2, CloudOff, Loader2, LogIn, RefreshCw, Trash2, X } from 'lucide-react';
import { discardFailure, subscribeOffline, syncOutbox, type OfflineState } from '../lib/offlineSync';

export function OfflineStatusBar() {
  const [s, setS] = useState<OfflineState | null>(null);
  const [done, setDone] = useState('');
  const [showFailed, setShowFailed] = useState(false);
  useEffect(() => subscribeOffline(setS), []);
  useEffect(() => {
    if (!s?.lastSyncIso || !s.lastSyncSent) return;
    setDone(`${s.lastSyncSent} ${s.lastSyncSent === 1 ? 'ação guardada foi enviada' : 'ações guardadas foram enviadas'} ao servidor.`);
    const t = window.setTimeout(() => setDone(''), 7000);
    return () => window.clearTimeout(t);
  }, [s?.lastSyncIso]);
  if (!s) return null;

  return (
    <div className="fixed bottom-4 left-4 right-4 sm:right-auto sm:max-w-md z-[60] space-y-2" aria-live="polite">
      {!s.online && (
        <div role="status" className="rounded-2xl bg-[#080B0D] border-2 border-[#FFD400] px-4 py-3 text-white shadow-2xl">
          <p className="flex items-center gap-2 text-sm font-black text-[#FFD400]"><CloudOff className="w-4 h-4 text-red-400 animate-pulse" /> Modo offline</p>
          <p className="mt-0.5 text-xs text-slate-300">Sem contato com o servidor. Você continua vendo os dados salvos neste aparelho; o que salvar fica guardado e é enviado sozinho quando voltar.</p>
          {s.queued > 0 && <p className="mt-1.5 text-xs font-bold text-white">{s.queued} {s.queued === 1 ? 'ação aguardando envio' : 'ações aguardando envio'}</p>}
        </div>
      )}
      {s.online && s.syncing && (
        <div role="status" className="rounded-2xl bg-white border border-slate-200 px-4 py-3 shadow-xl text-sm font-bold text-slate-800 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin text-[#c49a00]" /> Servidor de volta. Enviando {s.queued} {s.queued === 1 ? 'ação guardada' : 'ações guardadas'}…</div>
      )}
      {s.online && !s.syncing && s.queued > 0 && (
        <div className="rounded-2xl bg-white border border-amber-300 px-4 py-3 shadow-xl text-xs text-slate-700 flex items-center gap-2">
          {s.needsLogin ? <LogIn className="w-4 h-4 text-amber-600" /> : <RefreshCw className="w-4 h-4 text-amber-600" />}
          <span className="flex-1">{s.needsLogin ? `Entre de novo para enviar ${s.queued} ação(ões) guardada(s).` : `${s.queued} ação(ões) guardada(s) aguardando envio.`}</span>
          {!s.needsLogin && <button type="button" onClick={() => void syncOutbox()} className="rounded-lg bg-slate-900 px-2.5 py-1 font-black text-[#FFD400]">Enviar agora</button>}
        </div>
      )}
      {done && (
        <div role="status" className="rounded-2xl bg-emerald-600 px-4 py-3 shadow-xl text-sm font-bold text-white flex items-center gap-2"><CheckCircle2 className="w-4 h-4" /> {done}<button type="button" onClick={() => setDone('')} className="ml-auto" aria-label="Fechar"><X className="w-4 h-4" /></button></div>
      )}
      {s.failed.length > 0 && (
        <div className="rounded-2xl bg-white border border-red-200 px-4 py-3 shadow-xl text-xs">
          <button type="button" onClick={() => setShowFailed((v) => !v)} className="w-full text-left font-black text-red-700">{s.failed.length} ação(ões) guardada(s) o servidor recusou — {showFailed ? 'ocultar' : 'ver detalhes'}</button>
          {showFailed && (
            <ul className="mt-2 space-y-1.5 max-h-48 overflow-y-auto">
              {s.failed.map((f) => (
                <li key={f.id} className="flex items-start gap-2 rounded-lg bg-red-50 p-2">
                  <span className="flex-1 min-w-0"><b className="block truncate">{f.method} {f.url.split('?')[0]}</b><span className="text-red-800">{f.error}</span></span>
                  <button type="button" onClick={() => void discardFailure(f.id)} aria-label="Descartar" className="text-red-700"><Trash2 className="w-3.5 h-3.5" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
