import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Loader2, ShieldCheck, Trash2 } from 'lucide-react';
import { getAuthHeaders } from '../lib/serverApi';

interface Status {
  configured: boolean;
  updatedAtIso: string | null;
  updatedByName: string | null;
}

/** Administração › senha padrão para autorizar a exclusão de fretes. */
export function FreightDeletePasswordCard() {
  const [status, setStatus] = useState<Status | null>(null);
  const [nova, setNova] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [senhaAdmin, setSenhaAdmin] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/seguranca/senha-exclusao-fretes', { headers: getAuthHeaders() });
      if (res.ok) setStatus(await res.json());
    } catch {
      /* ignora */
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const send = async (method: 'PUT' | 'DELETE') => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/seguranca/senha-exclusao-fretes', {
        method,
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(method === 'PUT' ? { novaSenha: nova, confirmacao, senhaAdmin } : { senhaAdmin }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Não foi possível salvar.');
      setMsg({ ok: true, text: method === 'PUT' ? 'Senha padrão de exclusão salva. Repasse só a quem pode excluir fretes.' : 'Senha padrão removida: a exclusão volta a pedir a senha de login.' });
      setNova('');
      setConfirmacao('');
      setSenhaAdmin('');
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Falha ao salvar.' });
    } finally {
      setBusy(false);
    }
  };

  const input = 'w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white';
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#0f172a] text-[#FFD400] grid place-items-center shrink-0"><KeyRound size={18} /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-extrabold text-slate-900">Senha padrão para excluir fretes</h3>
          <p className="text-xs text-slate-500">
            Quando definida, toda exclusão de frete pede esta senha (no lugar da senha de login de cada pessoa). Fica guardada de forma protegida e nem o Administrador consegue lê-la depois.
          </p>
        </div>
        <span className={`text-[11px] font-bold rounded-full px-2.5 py-1 ${status?.configured ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'}`}>
          {status ? (status.configured ? 'Definida' : 'Não definida') : '…'}
        </span>
      </div>
      {status?.configured && status.updatedAtIso && (
        <p className="text-[11px] text-slate-500 flex items-center gap-1">
          <ShieldCheck size={12} /> Alterada em {new Date(status.updatedAtIso).toLocaleString('pt-BR')} por {status.updatedByName}
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-xs font-bold text-slate-600 space-y-1">
          <span>{status?.configured ? 'Nova senha padrão' : 'Senha padrão'}</span>
          <input type="password" autoComplete="new-password" value={nova} onChange={(e) => setNova(e.target.value)} className={input} />
        </label>
        <label className="text-xs font-bold text-slate-600 space-y-1">
          <span>Repetir a senha</span>
          <input type="password" autoComplete="new-password" value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} className={input} />
        </label>
        <label className="text-xs font-bold text-slate-600 space-y-1">
          <span>Sua senha de administrador</span>
          <input type="password" autoComplete="current-password" value={senhaAdmin} onChange={(e) => setSenhaAdmin(e.target.value)} className={input} />
        </label>
      </div>
      {msg && <p className={`text-xs font-semibold ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}>{msg.text}</p>}
      <div className="flex flex-wrap gap-2 justify-end">
        {status?.configured && (
          <button type="button" disabled={busy || !senhaAdmin} onClick={() => void send('DELETE')} className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50">
            <Trash2 size={14} /> Remover senha padrão
          </button>
        )}
        <button type="button" disabled={busy || nova.length < 6 || !senhaAdmin} onClick={() => void send('PUT')} className="px-4 py-2 rounded-xl bg-[#FFD400] border border-[#E9BE00] text-slate-950 text-xs font-black inline-flex items-center gap-1.5 disabled:opacity-50">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />} Salvar senha padrão
        </button>
      </div>
    </section>
  );
}
