// Campos inteligentes: selo de validade na hora (CPF, CNPJ, telefone, CEP, placa, e-mail),
// consulta do CNPJ na Receita e endereço completo pelo CEP. Encaixam embaixo de qualquer campo.
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, MapPin, XCircle } from 'lucide-react';
import { checkDoc, isValidCNPJ, isValidPixKey, lookupCEP, lookupCNPJ, onlyDigits, type CnpjResult, type DocKind } from '../../lib/brDocs';

/** Selo verde/vermelho embaixo do campo (só aparece depois que algo foi digitado). */
export function DocHint({ kind, value, required }: { kind: DocKind; value: string | undefined | null; required?: boolean }) {
  const v = String(value ?? '').trim();
  if (!v) return required ? <p className="mt-1 text-[10px] font-bold text-slate-400">Obrigatório</p> : null;
  const r = checkDoc(kind, v);
  return (
    <p className={`mt-1 text-[10px] font-bold flex items-center gap-1 ${r.ok ? 'text-emerald-700' : 'text-red-600'}`} role="status">
      {r.ok ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />} {r.message}
    </p>
  );
}

/** Chave PIX coerente com o tipo escolhido. */
export function PixHint({ type, value }: { type: string; value: string }) {
  const v = String(value ?? '').trim();
  if (!v) return null;
  const ok = isValidPixKey(type, v);
  return (
    <p className={`mt-1 text-[10px] font-bold flex items-center gap-1 ${ok ? 'text-emerald-700' : 'text-red-600'}`} role="status">
      {ok ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />} {ok ? 'Chave PIX válida' : `Chave PIX não confere com o tipo "${type}"`}
    </p>
  );
}

/** CNPJ válido → consulta a Receita (razão social e situação). Avisa quando a empresa não está ativa. */
export function CnpjLookupHint({ value, onFound }: { value: string; onFound?: (r: CnpjResult) => void }) {
  const [res, setRes] = useState<CnpjResult | null | 'loading' | 'notfound'>(null);
  const digits = onlyDigits(value);
  useEffect(() => {
    if (digits.length !== 14 || !isValidCNPJ(digits)) {
      setRes(null);
      return;
    }
    let alive = true;
    setRes('loading');
    const t = window.setTimeout(() => {
      lookupCNPJ(digits).then((r) => {
        if (!alive) return;
        setRes(r || 'notfound');
        if (r) onFound?.(r);
      });
    }, 400);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [digits]);
  if (!res) return null;
  if (res === 'loading') return <p className="mt-1 text-[10px] text-slate-500 flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" /> Consultando a Receita Federal…</p>;
  if (res === 'notfound') return <p className="mt-1 text-[10px] text-amber-700 font-bold">Não foi possível consultar este CNPJ agora (sem internet ou não encontrado).</p>;
  return (
    <p className={`mt-1 text-[10px] font-bold ${res.ativa ? 'text-emerald-800' : 'text-red-700'}`}>
      {res.ativa ? '✓ Receita: ' : '⚠ Receita: '}
      {res.razaoSocial}
      {res.cidade ? ` · ${res.cidade}/${res.uf}` : ''} · situação <b>{res.situacao || '—'}</b>
    </p>
  );
}

/** CEP → endereço completo. Preenche logradouro, bairro e cidade/UF; a pessoa só põe o número. */
export function CepAddressHelper({ onAddress, compact, escuro }: { onAddress: (endereco: string, parts: { cep: string; logradouro: string; numero: string; bairro: string; cidade: string; uf: string }) => void; compact?: boolean; escuro?: boolean }) {
  const [cep, setCep] = useState('');
  const [numero, setNumero] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const buscar = async (alvo = cep) => {
    setBusy(true);
    setMsg('');
    const r = await lookupCEP(alvo);
    setBusy(false);
    if (!r) {
      setMsg('CEP não encontrado.');
      return;
    }
    const endereco = [r.logradouro && `${r.logradouro}${numero ? `, ${numero}` : ''}`, r.bairro, r.cidade && `${r.cidade}/${r.uf}`, `CEP ${r.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2')}`].filter(Boolean).join(' · ');
    onAddress(endereco, { ...r, numero });
    setMsg(`✓ ${r.cidade}/${r.uf}`);
  };
  if (escuro)
    return (
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-white/[0.04] border border-white/10 p-1.5">
        <MapPin className="w-3.5 h-3.5 text-[#FFD400]" />
        <input
          value={cep}
          onChange={(e) => {
            const v = onlyDigits(e.target.value).slice(0, 8);
            setCep(v.replace(/^(\d{5})(\d)/, '$1-$2'));
            if (v.length === 8) void buscar(v); // busca sozinho ao completar o CEP
          }}
          placeholder="CEP"
          inputMode="numeric"
          aria-label="CEP"
          className="w-28 px-2 py-1.5 rounded-lg bg-black/30 border border-white/10 text-base sm:text-xs font-mono text-white outline-none focus:border-[#FFD400]/60"
        />
        <input value={numero} onChange={(e) => setNumero(e.target.value.slice(0, 10))} placeholder="Nº" aria-label="Número" className="w-16 px-2 py-1.5 rounded-lg bg-black/30 border border-white/10 text-base sm:text-xs text-white outline-none focus:border-[#FFD400]/60" />
        <button type="button" disabled={busy || onlyDigits(cep).length !== 8} onClick={() => void buscar()} className="px-2.5 py-1.5 rounded-lg bg-[#FFD400] text-[#070B10] text-[10px] font-black disabled:opacity-40">
          {busy ? 'Buscando…' : 'Preencher pelo CEP'}
        </button>
        {msg && <span className={`text-[10px] font-bold ${msg.startsWith('✓') ? 'text-emerald-300' : 'text-red-300'}`}>{msg}</span>}
      </div>
    );
  return (
    <div className={`mt-1.5 flex flex-wrap items-center gap-1.5 ${compact ? '' : 'rounded-lg bg-slate-50 border border-slate-200 p-1.5'}`}>
      <MapPin className="w-3.5 h-3.5 text-slate-500" />
      <input value={cep} onChange={(e) => setCep(onlyDigits(e.target.value).slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2'))} placeholder="CEP" inputMode="numeric" aria-label="CEP" className="w-24 px-2 py-1 rounded-md border border-slate-300 text-[11px] font-mono bg-white" />
      <input value={numero} onChange={(e) => setNumero(e.target.value.slice(0, 10))} placeholder="Nº" aria-label="Número" className="w-14 px-2 py-1 rounded-md border border-slate-300 text-[11px] bg-white" />
      <button type="button" disabled={busy || onlyDigits(cep).length !== 8} onClick={() => void buscar()} className="px-2 py-1 rounded-md bg-slate-900 text-[#FFD400] text-[10px] font-black disabled:opacity-40">
        {busy ? '…' : 'Preencher pelo CEP'}
      </button>
      {msg && <span className={`text-[10px] font-bold ${msg.startsWith('✓') ? 'text-emerald-700' : 'text-red-600'}`}>{msg}</span>}
    </div>
  );
}
