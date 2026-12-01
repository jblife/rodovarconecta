import React, { useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, Clock3, Plus, Trash2, Trophy, Users, Vote, X } from 'lucide-react';
import { getAuthHeaders } from '../lib/serverApi';

type Poll = {
  id: string;
  question: string;
  options: string[];
  deadline: string;
  results: 'after' | 'always';
  draft: boolean;
  closed: boolean;
  total: number;
  counts?: number[];
  own?: number;
};

const LETTERS = 'ABCDEF';

function timeLeft(deadline: string): string {
  const ms = Date.parse(deadline) - Date.now();
  if (Number.isNaN(ms)) return '';
  if (ms <= 0) return 'Prazo encerrado';
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return d > 0 ? `Encerra em ${d}d ${h}h` : h > 0 ? `Encerra em ${h}h ${m}min` : `Encerra em ${m}min`;
}

/** Enquetes corporativas do Mural: votação, resultados e gestão (Diretoria/Administração). */
export function CorporatePolls({ economicMode = true }: { economicMode?: boolean }) {
  const [rows, setRows] = useState<Poll[]>([]);
  const [manage, setManage] = useState(false);
  const [history, setHistory] = useState(false);
  const [form, setForm] = useState<any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState('');

  const request = async (path = '', body?: any) => {
    const r = await fetch('/api/mural-polls' + path, {
      method: body ? 'POST' : 'GET',
      headers: getAuthHeaders(),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const d = await r.json();
    if (!r.ok) throw Error(d.error || 'Falha ao carregar enquetes.');
    return d;
  };
  const deletePoll = async (id: string) => {
    const r = await fetch('/api/mural-polls/' + id, { method: 'DELETE', headers: getAuthHeaders() });
    const d = await r.json();
    if (!r.ok) throw Error(d.error || 'Falha ao excluir enquete.');
    setConfirmDeleteId('');
  };
  const load = async () => {
    const d = await request();
    setRows(d.polls);
    setManage(d.canManage);
  };
  useEffect(() => {
    void load().catch((e) => setError(e.message));
    if (economicMode) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void load().catch(() => {});
    }, 20000);
    return () => clearInterval(t);
  }, [economicMode]);
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const visible = rows.filter((p) => (history ? p.closed : !p.closed));
  const activeCount = rows.filter((p) => !p.closed && !p.draft).length;

  return (
    <section className="cp-polls rounded-2xl border border-gray-200 bg-white overflow-hidden text-[#15191D]">
      {/* Cabeçalho */}
      <div className="bg-gradient-to-br from-[#080B0D] to-[#1f2833] text-white p-4">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#FFD400] text-[#080B0D]">
            <Vote className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[17px] font-black leading-tight">Enquetes Corporativas</h2>
            <p className="text-[12px] text-slate-300">
              {activeCount > 0 ? `${activeCount} votação(ões) aberta(s)` : 'Nenhuma votação aberta no momento'}
            </p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-white/10 p-0.5">
            <button
              type="button"
              onClick={() => setHistory(false)}
              className={`px-3 py-1.5 rounded-md text-xs font-extrabold ${!history ? 'bg-[#FFD400] text-[#080B0D]' : 'text-white'}`}
            >
              Ativas
            </button>
            <button
              type="button"
              onClick={() => setHistory(true)}
              className={`px-3 py-1.5 rounded-md text-xs font-extrabold ${history ? 'bg-[#FFD400] text-[#080B0D]' : 'text-white'}`}
            >
              Encerradas
            </button>
          </div>
          {manage && (
            <button
              type="button"
              onClick={() => setForm({ question: '', options: ['', ''], deadline: '', results: 'after', draft: true })}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-[#FFD400] px-3 py-1.5 text-xs font-extrabold text-[#080B0D]"
            >
              <Plus className="h-3.5 w-3.5" /> Nova enquete
            </button>
          )}
        </div>
      </div>

      <div className="p-4 space-y-4">
        {error && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-800">
            {error}
          </p>
        )}

        {visible.map((p) => {
          const voted = p.own !== undefined;
          const canVote = !busy && !p.closed && !p.draft && !voted;
          const showResults = Boolean(p.counts);
          const max = p.counts ? Math.max(...p.counts) : 0;
          return (
            <article key={p.id} className="rounded-2xl border border-gray-200 p-4 space-y-3 shadow-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`text-[10.5px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full ${
                    p.draft ? 'bg-gray-100 text-gray-600' : p.closed ? 'bg-slate-200 text-slate-700' : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {p.draft ? 'Rascunho' : p.closed ? 'Encerrada' : 'Votação aberta'}
                </span>
                {!p.closed && !p.draft && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800">
                    <Clock3 className="h-3.5 w-3.5" /> {timeLeft(p.deadline)}
                  </span>
                )}
                <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-bold text-gray-500">
                  <Users className="h-3.5 w-3.5" /> {p.total} voto(s)
                </span>
              </div>

              <h3 className="text-[16px] font-black leading-snug">{p.question}</h3>

              {p.draft && <p className="text-[12px] text-gray-500">Publique a enquete para liberar a votação.</p>}
              {canVote && <p className="text-[12px] text-gray-500">Toque em uma alternativa para votar.</p>}
              {voted && (
                <p role="status" className="inline-flex items-center gap-1.5 text-[12px] font-bold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" /> Seu voto foi registrado.
                </p>
              )}

              <div className="space-y-2">
                {p.options.map((o, i) => {
                  const count = p.counts?.[i] ?? 0;
                  const pct = p.total ? Math.round((count / p.total) * 100) : 0;
                  const leader = showResults && p.total > 0 && count === max && max > 0;
                  const mine = p.own === i;
                  return (
                    <button
                      key={i}
                      type="button"
                      disabled={!canVote}
                      onClick={() => void run(async () => { await request('/' + p.id + '/vote', { option: i }); })}
                      className={`relative w-full overflow-hidden rounded-xl border-2 text-left transition ${
                        mine ? 'border-[#080B0D]' : leader ? 'border-amber-400' : 'border-gray-200'
                      } ${canVote ? 'hover:border-[#080B0D] hover:bg-[#FFFBEA] cursor-pointer' : 'cursor-default'}`}
                    >
                      {showResults && (
                        <span
                          aria-hidden="true"
                          className={`absolute inset-y-0 left-0 ${leader ? 'bg-[#FFD400]/45' : 'bg-gray-100'}`}
                          style={{ width: `${pct}%` }}
                        />
                      )}
                      <span className="relative flex items-center gap-3 px-3 py-2.5">
                        <span
                          className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[12px] font-black ${
                            mine ? 'bg-[#080B0D] text-[#FFD400]' : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {mine ? <CheckCircle2 className="h-4 w-4" /> : LETTERS[i]}
                        </span>
                        <span className="flex-1 text-[13.5px] font-bold">{o}</span>
                        {leader && <Trophy className="h-4 w-4 text-amber-600" aria-label="Mais votada" />}
                        {showResults && <span className="text-[13px] font-black tabular-nums">{pct}%</span>}
                      </span>
                    </button>
                  );
                })}
              </div>

              {!showResults && !p.draft && (
                <p className="inline-flex items-center gap-1.5 text-[11.5px] text-gray-500">
                  <BarChart3 className="h-3.5 w-3.5" />
                  {p.results === 'always' ? 'Resultados visíveis para todos.' : 'Resultados aparecem depois do seu voto ou do encerramento.'}
                </p>
              )}

              {manage && (
                <div className="flex flex-wrap gap-2 border-t border-gray-100 pt-3">
                  {!p.closed && p.draft && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run(async () => { await request('', { ...p, draft: false }); })}
                      className="rounded-lg bg-[#FFD400] px-3 py-1.5 text-xs font-extrabold"
                    >
                      Publicar
                    </button>
                  )}
                  {!p.closed && !p.total && (
                    <button type="button" onClick={() => setForm({ ...p })} className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-bold">
                      Editar
                    </button>
                  )}
                  {!p.closed && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run(async () => { await request('', { id: p.id, action: 'close' }); })}
                      className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-bold"
                    >
                      Encerrar
                    </button>
                  )}
                  {confirmDeleteId === p.id ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void run(() => deletePoll(p.id))}
                        className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-extrabold text-white"
                      >
                        Confirmar exclusão
                      </button>
                      <button type="button" disabled={busy} onClick={() => setConfirmDeleteId('')} className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-bold">
                        Cancelar
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDeleteId(p.id)}
                      className="ml-auto inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-bold text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Excluir
                    </button>
                  )}
                </div>
              )}
            </article>
          );
        })}

        {visible.length === 0 && (
          <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-6 text-center text-sm text-gray-500">
            Nenhuma enquete {history ? 'encerrada' : 'ativa'}.
          </div>
        )}

        {manage && form && (
          <form
            className="rounded-2xl border-2 border-[#080B0D] p-4 space-y-3 bg-[#FFFBEA]"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await request('', form);
                setForm(null);
              });
            }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-black">{form.id ? 'Editar enquete' : 'Nova enquete'}</h3>
              <button type="button" onClick={() => setForm(null)} aria-label="Fechar" className="grid h-7 w-7 place-items-center rounded-full bg-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="block text-xs font-bold text-gray-700">
              Pergunta
              <input
                required
                maxLength={240}
                value={form.question}
                onChange={(e) => setForm({ ...form, question: e.target.value })}
                className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
              />
            </label>
            <div className="space-y-2">
              {form.options.map((o: string, i: number) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#080B0D] text-[12px] font-black text-[#FFD400]">{LETTERS[i]}</span>
                  <input
                    required
                    maxLength={120}
                    value={o}
                    placeholder={`Alternativa ${i + 1}`}
                    onChange={(e) =>
                      setForm({ ...form, options: form.options.map((v: string, n: number) => (n === i ? e.target.value : v)) })
                    }
                    className="flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                  />
                  {form.options.length > 2 && (
                    <button
                      type="button"
                      aria-label={`Remover alternativa ${i + 1}`}
                      onClick={() => setForm({ ...form, options: form.options.filter((_: string, n: number) => n !== i) })}
                      className="grid h-8 w-8 place-items-center rounded-lg border border-gray-300 bg-white text-gray-500"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
              {form.options.length < 6 && (
                <button
                  type="button"
                  onClick={() => setForm({ ...form, options: [...form.options, ''] })}
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed border-gray-400 px-3 py-1.5 text-xs font-bold text-gray-700"
                >
                  <Plus className="h-3.5 w-3.5" /> Adicionar alternativa
                </button>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-gray-700">
                Prazo para votar
                <input
                  type="datetime-local"
                  required
                  value={form.deadline}
                  onChange={(e) => setForm({ ...form, deadline: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-bold text-gray-700">
                Resultados
                <select
                  value={form.results}
                  onChange={(e) => setForm({ ...form, results: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="after">Após votar ou encerrar</option>
                  <option value="always">Sempre visíveis</option>
                </select>
              </label>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-gray-700">
              <input type="checkbox" checked={form.draft} onChange={(e) => setForm({ ...form, draft: e.target.checked })} className="h-4 w-4 accent-yellow-500" />
              Salvar como rascunho (não aparece para votação)
            </label>
            <div className="flex gap-2">
              <button disabled={busy} type="submit" className="flex-1 rounded-lg bg-[#080B0D] px-4 py-2.5 text-sm font-extrabold text-[#FFD400] disabled:opacity-60">
                {form.draft ? 'Salvar rascunho' : 'Publicar enquete'}
              </button>
              <button type="button" onClick={() => setForm(null)} className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-bold">
                Cancelar
              </button>
            </div>
          </form>
        )}

        <p className="text-[11px] text-gray-400">Enquetes corporativas oficiais RODOVAR CONECTA.</p>
      </div>
    </section>
  );
}
