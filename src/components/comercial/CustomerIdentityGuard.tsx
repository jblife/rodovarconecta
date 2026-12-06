// Cadastro único de clientes no formulário de frete: busca na carteira inteira (todos os vendedores),
// confere enquanto a pessoa digita e avisa antes de criar um cliente repetido.
import React, { useEffect, useState } from 'react';
import { AlertTriangle, BadgeCheck, Building2, Loader2, ShieldAlert, UserPlus } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';
import type { CommercialClientMemory } from '../../lib/commercialFormMemory';

export interface DirectoryCustomer {
  key: string;
  nome: string;
  doc: string;
  cnpj: string;
  contato: string;
  telefone: string;
  totalFretes: number;
  ultimaRota: { origem: string; destino: string; tipoCarga: string; enderecoColeta: string; enderecoEntrega: string; veiculo: string } | null;
}

export interface CustomerCheckResult {
  status: 'NOVO' | 'EXISTENTE' | 'FILIAL' | 'POSSIVEL_DUPLICADO' | 'DOC_INVALIDO';
  mensagem: string;
  cliente?: DirectoryCustomer;
  candidatos: (DirectoryCustomer & { semelhanca: number; motivo: string })[];
}

/** Cliente da carteira no formato que o formulário já sabe preencher. */
export const directoryToMemory = (c: DirectoryCustomer): CommercialClientMemory => ({
  cliente: c.nome,
  cnpj: c.cnpj,
  contato: [c.contato, c.telefone].filter(Boolean).join(' / '),
  origemCidadeUf: c.ultimaRota?.origem || '',
  enderecoColeta: c.ultimaRota?.enderecoColeta || '',
  destinoCidadeUf: c.ultimaRota?.destino || '',
  enderecoEntrega: c.ultimaRota?.enderecoEntrega || '',
  tipoCarga: c.ultimaRota?.tipoCarga || '',
  veiculoNecessario: c.ultimaRota?.veiculo || '',
});

/** Busca clientes na carteira da empresa (não só nos fretes de quem está digitando). */
export function useCustomerDirectory(query: string, enabled: boolean): DirectoryCustomer[] {
  const [list, setList] = useState<DirectoryCustomer[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const t = window.setTimeout(async () => {
      try {
        const r = await fetch(`/api/clientes-cadastro/busca?q=${encodeURIComponent(query.trim())}`, { credentials: 'include', headers: getAuthHeaders() });
        const j = await r.json().catch(() => ({}));
        if (alive && r.ok) setList(Array.isArray(j.clientes) ? j.clientes : []);
      } catch {
        /* sem rede: o formulário segue com a memória local */
      }
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [query, enabled]);
  return list;
}

/** Confere nome + CNPJ contra a carteira enquanto a pessoa digita. */
export function useCustomerCheck(nome: string, cnpj: string, ignorar: string[], enabled: boolean) {
  const [state, setState] = useState<{ loading: boolean; result: CustomerCheckResult | null }>({ loading: false, result: null });
  const sig = `${nome.trim()}|${cnpj.replace(/\D/g, '')}|${ignorar.join(',')}`;
  useEffect(() => {
    if (!enabled || (!nome.trim() && !cnpj.replace(/\D/g, ''))) {
      setState({ loading: false, result: null });
      return;
    }
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    const t = window.setTimeout(async () => {
      try {
        const r = await fetch('/api/clientes-cadastro/verificar', {
          method: 'POST',
          credentials: 'include',
          headers: getAuthHeaders(),
          body: JSON.stringify({ nome, cnpj, ignorar }),
        });
        const j = await r.json().catch(() => null);
        if (alive) setState({ loading: false, result: r.ok && j ? (j as CustomerCheckResult) : null });
      } catch {
        if (alive) setState({ loading: false, result: null });
      }
    }, 450);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, enabled]);
  return state;
}

const docLabel = (c: DirectoryCustomer) => c.cnpj || 'sem CNPJ';

/** Aviso abaixo do cliente: já cadastrado, filial, parecido com outro ou documento inválido. */
export function CustomerCheckBanner({
  loading,
  result,
  currentName,
  currentCnpj,
  onUse,
  onNotSame,
}: {
  loading: boolean;
  result: CustomerCheckResult | null;
  currentName: string;
  currentCnpj: string;
  onUse: (c: DirectoryCustomer) => void;
  onNotSame: (keys: string[]) => void;
}) {
  if (loading && !result) {
    return (
      <div className="mt-2 flex items-center gap-2 text-[11px] text-gray-500">
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Conferindo na carteira de clientes…
      </div>
    );
  }
  if (!result || !result.status) return null;
  const box = 'mt-2 rounded-xl border px-3 py-2 text-[11px] flex flex-wrap items-center gap-2';
  const btn = 'px-2.5 py-1 rounded-lg font-black text-[10px] uppercase tracking-wide cursor-pointer';

  if (result.status === 'DOC_INVALIDO') {
    return (
      <div className={`${box} border-red-200 bg-red-50 text-red-800`}>
        <ShieldAlert className="w-4 h-4 shrink-0" /> <b>{result.mensagem}</b>
      </div>
    );
  }

  if ((result.status === 'EXISTENTE' || result.status === 'FILIAL') && result.cliente) {
    const c = result.cliente;
    const sameName = c.nome.trim().toUpperCase() === currentName.trim().toUpperCase();
    const sameDoc = c.cnpj.replace(/\D/g, '') === currentCnpj.replace(/\D/g, '');
    const applied = sameName && (result.status === 'FILIAL' || sameDoc || !c.cnpj);
    return (
      <div className={`${box} ${result.status === 'FILIAL' ? 'border-blue-200 bg-blue-50 text-blue-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
        {result.status === 'FILIAL' ? <Building2 className="w-4 h-4 shrink-0" /> : <BadgeCheck className="w-4 h-4 shrink-0" />}
        <span className="min-w-0">
          <b>{result.status === 'FILIAL' ? 'Mesma empresa, outra filial:' : 'Cliente já cadastrado:'}</b> {c.nome} · {docLabel(c)} · {c.totalFretes} frete(s)
          {result.status === 'EXISTENTE' && <span className="block text-[10px] opacity-80">O frete entra no cadastro que já existe. Nenhum cliente novo será criado.</span>}
        </span>
        {!applied && result.status === 'EXISTENTE' && (
          <button type="button" onClick={() => onUse(c)} className={`${btn} ml-auto bg-emerald-600 text-white`}>
            Usar cadastro
          </button>
        )}
      </div>
    );
  }

  if (result.status === 'POSSIVEL_DUPLICADO' && result.candidatos.length) {
    return (
      <div className={`${box} border-amber-300 bg-amber-50 text-amber-900`}>
        <AlertTriangle className="w-4 h-4 shrink-0" />
        <b className="w-[calc(100%-2rem)]">Atenção: este cliente parece já existir. Escolha o certo para não duplicar.</b>
        <div className="w-full grid gap-1.5">
          {result.candidatos.map((c) => (
            <div key={c.key} className="flex items-center gap-2 bg-white/70 rounded-lg px-2 py-1.5">
              <span className="min-w-0 flex-1">
                <b>{c.nome}</b> · {docLabel(c)} · {c.totalFretes} frete(s)
                <span className="ml-1 text-[10px] opacity-70">({c.motivo}, {Math.round(c.semelhanca * 100)}% parecido)</span>
              </span>
              <button type="button" onClick={() => onUse(c)} className={`${btn} bg-[#080B0D] text-[#FFD400]`}>
                É este
              </button>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => onNotSame(result.candidatos.map((c) => c.key))} className={`${btn} border border-amber-400 text-amber-900`}>
          <UserPlus className="inline w-3 h-3 mr-1" />
          Não, é outro cliente
        </button>
      </div>
    );
  }

  if (result.status === 'NOVO' && result.mensagem) {
    return (
      <div className={`${box} border-gray-200 bg-gray-50 text-gray-600`}>
        <UserPlus className="w-4 h-4 shrink-0" /> {result.mensagem}
        {!currentCnpj.replace(/\D/g, '') && <span className="text-[10px]">Informe o CNPJ/CPF para garantir que ele não se repita.</span>}
      </div>
    );
  }
  return null;
}
