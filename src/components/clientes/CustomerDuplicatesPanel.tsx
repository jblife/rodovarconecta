// Página Clientes: cadastros que parecem o mesmo cliente. Unir junta os fretes num cadastro só
// (nenhum frete é alterado e a união pode ser desfeita); "São diferentes" tira o par da lista.
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, ChevronDown, GitMerge, Loader2, Undo2, X } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';

interface Ident {
  key: string;
  nome: string;
  cnpj: string;
  doc: string;
  totalFretes: number;
}
interface Pair {
  a: Ident;
  b: Ident;
  semelhanca: number;
  motivo: string;
}
interface Merge {
  de: string;
  para: string;
  por: string;
  em: string;
  nomeDe?: string;
  nomePara?: string;
}

/** O cadastro "principal" é o que tem CNPJ; empate: o que tem mais fretes. */
const principalOf = (p: Pair) => {
  if (!!p.a.doc !== !!p.b.doc) return p.a.doc ? p.a : p.b;
  return p.a.totalFretes >= p.b.totalFretes ? p.a : p.b;
};

export function CustomerDuplicatesPanel({ version, onChanged }: { version: string; onChanged: () => void }) {
  const [pares, setPares] = useState<Pair[]>([]);
  const [unioes, setUnioes] = useState<Merge[]>([]);
  const [podeUnir, setPodeUnir] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/clientes-cadastro/duplicados', { headers: getAuthHeaders(), credentials: 'include' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return;
      setPares(Array.isArray(j.pares) ? j.pares : []);
      setUnioes(Array.isArray(j.unioes) ? j.unioes : []);
      setPodeUnir(Boolean(j.podeUnir));
    } catch {
      /* tenta de novo na próxima atualização */
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, version]);

  const act = async (id: string, url: string, body: object, ok: string) => {
    setBusy(id);
    setMsg('');
    try {
      const r = await fetch(url, { method: 'POST', headers: getAuthHeaders(), credentials: 'include', body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Não foi possível concluir.');
      setMsg(ok);
      await load();
      onChanged();
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setBusy('');
    }
  };

  if (!pares.length && !unioes.length) return null;
  const nomeDe = (key: string) => key.replace(/^nm-/, '').replace(/^doc-/, 'CNPJ ').replace(/-/g, ' ');

  return (
    <section className="mb-4 rounded-2xl border border-amber-300 bg-amber-50/90 text-amber-950 overflow-hidden">
      <button type="button" onClick={() => setOpen((o) => !o)} className="w-full flex items-center gap-3 px-4 py-3 text-left cursor-pointer">
        <span className="w-9 h-9 rounded-xl bg-amber-400/30 flex items-center justify-center shrink-0">
          <AlertTriangle size={18} />
        </span>
        <span className="flex-1 min-w-0">
          <b className="block text-sm">
            {pares.length ? `${pares.length} possível(is) cadastro(s) repetido(s)` : 'Cadastros unidos'}
          </b>
          <span className="text-xs opacity-80">
            {pares.length ? 'O sistema achou clientes com o mesmo nome, nome parecido ou da mesma empresa. Revise e una para não duplicar.' : `${unioes.length} união(ões) feita(s). Você pode desfazer.`}
          </span>
        </span>
        <ChevronDown size={18} className={`transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="px-4 pb-4 grid gap-2">
          {msg && <div className="text-xs font-bold flex items-center gap-1.5"><CheckCircle2 size={14} /> {msg}</div>}
          {pares.map((p) => {
            const id = `${p.a.key}|${p.b.key}`;
            const principal = principalOf(p);
            const outro = principal.key === p.a.key ? p.b : p.a;
            return (
              <div key={id} className="rounded-xl bg-white border border-amber-200 p-3 grid gap-2">
                <div className="text-[11px] font-black uppercase tracking-wide text-amber-700">
                  {p.motivo} · {Math.round(p.semelhanca * 100)}% parecido
                </div>
                <div className="grid sm:grid-cols-[1fr_auto_1fr] items-center gap-2 text-sm">
                  {[outro, principal].map((c, i) => (
                    <React.Fragment key={c.key}>
                      {i === 1 && <ArrowRight size={16} className="hidden sm:block justify-self-center text-amber-600" />}
                      <div className={`rounded-lg px-3 py-2 ${i === 1 ? 'bg-emerald-50 border border-emerald-200' : 'bg-gray-50 border border-gray-200'}`}>
                        <b className="block truncate">{c.nome}</b>
                        <span className="text-xs text-gray-600">{c.cnpj || 'sem CNPJ'} · {c.totalFretes} frete(s){i === 1 ? ' · fica este' : ''}</span>
                      </div>
                    </React.Fragment>
                  ))}
                </div>
                {podeUnir ? (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => void act(id, '/api/clientes-cadastro/unir', { de: outro.key, para: principal.key }, `"${outro.nome}" unido a "${principal.nome}".`)}
                      className="px-3 py-1.5 rounded-lg bg-[#080B0D] text-[#FFD400] text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      {busy === id ? <Loader2 size={13} className="animate-spin" /> : <GitMerge size={13} />} Unir em "{principal.nome}"
                    </button>
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => void act(id, '/api/clientes-cadastro/unir', { de: principal.key, para: outro.key }, `"${principal.nome}" unido a "${outro.nome}".`)}
                      className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      Unir em "{outro.nome}"
                    </button>
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => void act(id, '/api/clientes-cadastro/distintos', { a: p.a.key, b: p.b.key }, 'Marcados como clientes diferentes.')}
                      className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                    >
                      <X size={13} /> São clientes diferentes
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-gray-600">Peça ao Comercial, à Diretoria ou à Administração para unir.</p>
                )}
              </div>
            );
          })}
          {unioes.length > 0 && (
            <div className="rounded-xl bg-white/70 border border-amber-200 p-3">
              <b className="text-xs uppercase tracking-wide">Uniões feitas</b>
              <ul className="mt-1 grid gap-1 text-xs">
                {unioes.map((m) => (
                  <li key={m.de} className="flex items-center gap-2">
                    <span className="flex-1 min-w-0 truncate">
                      {m.nomeDe || nomeDe(m.de)} → {m.nomePara || nomeDe(m.para)} · por {m.por} em {new Date(m.em).toLocaleString('pt-BR', { timeZone: 'America/Bahia', dateStyle: 'short', timeStyle: 'short' })}
                    </span>
                    {podeUnir && (
                      <button type="button" disabled={!!busy} onClick={() => void act(m.de, '/api/clientes-cadastro/separar', { de: m.de }, 'União desfeita.')} className="px-2 py-1 rounded-md border border-gray-300 bg-white font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60">
                        <Undo2 size={12} /> Desfazer
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
