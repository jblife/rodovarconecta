// Cadastro do frete (Comercial): descarga, chapas e ajudantes com valor, valores por entrega e modo do RPA.
import React, { useEffect, useState } from 'react';
import { HandCoins, Layers, PackageOpen, Receipt, Users, Wand2 } from 'lucide-react';
import type { EquipeApoio, RpaModo, ValoresEntregaModo } from '../../types';
import { brl, totalAjudantes, totalChapas } from '../../lib/freightExtras';
import { parseBrlInputToCentavos } from '../../lib/serverApi';

export interface FreightExtrasForm {
  equipe: EquipeApoio;
  cargaLivreDescarga: '' | 'SIM' | 'NAO';
  valoresEntregaModo: ValoresEntregaModo;
  rpaModo: RpaModo;
  principalClienteCentavos: number;
  principalMotoristaCentavos: number;
}

export const EMPTY_FREIGHT_EXTRAS: FreightExtrasForm = {
  equipe: { chapas: 0, valorChapaCentavos: 0, ajudantes: 0, valorAjudanteCentavos: 0, pagoPor: 'TRANSPORTADORA' },
  cargaLivreDescarga: '',
  valoresEntregaModo: 'UNICO',
  rpaModo: 'JUNTO',
  principalClienteCentavos: 0,
  principalMotoristaCentavos: 0,
};

export interface ExtraStop {
  id: string;
  cidadeUf: string;
  endereco: string;
  valorClienteCentavos?: number;
  valorMotoristaCentavos?: number;
}

/** Monta o formulário a partir de um frete salvo. */
export function extrasFromFreight(f: {
  equipeApoio?: EquipeApoio;
  cargaLivreDescarga?: boolean;
  valoresEntregaModo?: ValoresEntregaModo;
  rpaModo?: RpaModo;
  valorEntregaPrincipalClienteCentavos?: number;
  valorEntregaPrincipalMotoristaCentavos?: number;
}): FreightExtrasForm {
  return {
    equipe: f.equipeApoio ? { ...EMPTY_FREIGHT_EXTRAS.equipe, ...f.equipeApoio } : { ...EMPTY_FREIGHT_EXTRAS.equipe },
    cargaLivreDescarga: f.cargaLivreDescarga === undefined ? '' : f.cargaLivreDescarga ? 'SIM' : 'NAO',
    valoresEntregaModo: f.valoresEntregaModo || 'UNICO',
    rpaModo: f.rpaModo || 'JUNTO',
    principalClienteCentavos: f.valorEntregaPrincipalClienteCentavos || 0,
    principalMotoristaCentavos: f.valorEntregaPrincipalMotoristaCentavos || 0,
  };
}

/** Campos que vão para o servidor. */
export function extrasPayload(x: FreightExtrasForm) {
  const temEquipe = x.equipe.chapas > 0 || x.equipe.ajudantes > 0;
  return {
    equipeApoio: temEquipe ? x.equipe : null,
    cargaLivreDescarga: x.cargaLivreDescarga === '' ? null : x.cargaLivreDescarga === 'SIM',
    valoresEntregaModo: x.valoresEntregaModo,
    rpaModo: x.rpaModo,
    valorEntregaPrincipalClienteCentavos: x.valoresEntregaModo === 'POR_ENTREGA' ? x.principalClienteCentavos : 0,
    valorEntregaPrincipalMotoristaCentavos: x.valoresEntregaModo === 'POR_ENTREGA' ? x.principalMotoristaCentavos : 0,
  } as any;
}

/** Campo de dinheiro (R$): guarda o texto enquanto a pessoa digita e devolve centavos. */
export function MoneyInput({ value, onChange, placeholder = '0,00', ariaLabel, className = '', disabled = false }: { value: number; onChange: (c: number) => void; placeholder?: string; ariaLabel: string; className?: string; disabled?: boolean }) {
  const fmt = (c: number) => (c ? (c / 100).toFixed(2).replace('.', ',') : '');
  const [text, setText] = useState(fmt(value));
  useEffect(() => {
    if (parseBrlInputToCentavos(text) !== value) setText(fmt(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div className={`relative ${className}`}>
      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-gray-400">R$</span>
      <input
        type="text"
        inputMode="decimal"
        aria-label={ariaLabel}
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => {
          setText(e.target.value);
          onChange(parseBrlInputToCentavos(e.target.value) || 0);
        }}
        onBlur={() => setText(fmt(value))}
        className={`w-full pl-8 pr-2.5 py-2 bg-white border border-gray-300 rounded-xl text-xs font-bold text-[#080B0D] focus:outline-none focus:border-[#080B0D] focus:ring-2 focus:ring-[#FFD400]/40 ${disabled ? 'opacity-50 cursor-not-allowed bg-gray-100' : ''}`}
      />
    </div>
  );
}

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; t: string; d?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0,1fr))` }}>
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          role="radio"
          aria-checked={value === o.v}
          onClick={() => onChange(o.v)}
          className={`text-left rounded-xl border px-3 py-2 transition ${value === o.v ? 'border-[#080B0D] bg-[#FFFBEA] ring-2 ring-[#FFD400]/40' : 'border-gray-200 bg-white hover:border-gray-400'}`}
        >
          <b className="block text-xs text-[#080B0D]">{o.t}</b>
          {o.d && <span className="block text-[10.5px] text-gray-500 leading-snug">{o.d}</span>}
        </button>
      ))}
    </div>
  );
}

function Qty({ value, onChange, label, disabled = false }: { value: number; onChange: (n: number) => void; label: string; disabled?: boolean }) {
  return (
    <div className={`inline-flex items-center rounded-xl border border-gray-300 bg-white overflow-hidden ${disabled ? 'opacity-50' : ''}`} aria-label={label}>
      <button type="button" disabled={disabled} aria-label={`Menos ${label}`} onClick={() => onChange(Math.max(0, value - 1))} className="w-8 h-9 font-black text-gray-600 hover:bg-gray-100 disabled:cursor-not-allowed">−</button>
      <span className="w-8 text-center text-sm font-black tabular-nums">{value}</span>
      <button type="button" disabled={disabled} aria-label={`Mais ${label}`} onClick={() => onChange(Math.min(50, value + 1))} className="w-8 h-9 font-black text-gray-600 hover:bg-gray-100 disabled:cursor-not-allowed">+</button>
    </div>
  );
}

export function FreightExtrasSection({
  extras,
  setExtras,
  destinoCidadeUf,
  entregas,
  setEntregaValor,
  coletas = [],
  setColetaValor,
  valorCobradoCentavos,
  onUseSumAsTotal,
  valoresNaRota = false,
}: {
  extras: FreightExtrasForm;
  setExtras: (fn: (x: FreightExtrasForm) => FreightExtrasForm) => void;
  destinoCidadeUf: string;
  entregas: ExtraStop[];
  setEntregaValor: (id: string, field: 'valorClienteCentavos' | 'valorMotoristaCentavos', c: number) => void;
  /** Coletas adicionais (também podem ter valor próprio e pagamento separado). */
  coletas?: ExtraStop[];
  setColetaValor?: (id: string, field: 'valorClienteCentavos' | 'valorMotoristaCentavos', c: number) => void;
  valorCobradoCentavos: number;
  onUseSumAsTotal: (centavos: number) => void;
  /** Os valores de cada parada já são preenchidos no bloco da rota: aqui fica só o resumo. */
  valoresNaRota?: boolean;
}) {
  const eq = extras.equipe;
  const setEq = (patch: Partial<EquipeApoio>) => setExtras((x) => ({ ...x, equipe: { ...x.equipe, ...patch } }));
  const totalEq = totalChapas(eq) + totalAjudantes(eq);

  // Chapa e ajudante só valem com "descarga por nossa conta". Mudou para outra opção: zera o que tinha.
  useEffect(() => {
    if (extras.cargaLivreDescarga === 'NAO') return;
    if (!eq.chapas && !eq.ajudantes && !eq.valorChapaCentavos && !eq.valorAjudanteCentavos) return;
    setExtras((x) => ({ ...x, equipe: { ...x.equipe, chapas: 0, ajudantes: 0, valorChapaCentavos: 0, valorAjudanteCentavos: 0 } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extras.cargaLivreDescarga]);
  const multi = entregas.length > 0 || coletas.length > 0;
  const paradas = entregas.length + coletas.length + 1;
  const porEntrega = multi && extras.valoresEntregaModo === 'POR_ENTREGA';
  const somaCliente = extras.principalClienteCentavos + [...entregas, ...coletas].reduce((a, e) => a + (e.valorClienteCentavos || 0), 0);
  const somaMotorista = extras.principalMotoristaCentavos + [...entregas, ...coletas].reduce((a, e) => a + (e.valorMotoristaCentavos || 0), 0);

  return (
    <div className="bg-[#F8FAFC] border border-gray-200/90 rounded-2xl p-4 space-y-4 shadow-2xs">
      <div className="flex items-center gap-2 pb-2 border-b border-gray-200">
        <div className="w-6 h-6 rounded-lg bg-[#FFD400] text-[#080B0D] font-black flex items-center justify-center text-xs">
          <PackageOpen className="w-3.5 h-3.5" />
        </div>
        <div>
          <h3 className="font-black text-sm text-[#080B0D] uppercase tracking-wide">Descarga, chapas e ajudantes</h3>
          <p className="text-[11px] text-gray-500">Quem descarrega e quanto custa a equipe de apoio.</p>
        </div>
      </div>

      <div>
        <span className="block text-[11px] font-bold text-gray-700 mb-1.5">A carga é livre de descarga?</span>
        <Seg
          label="Carga livre de descarga"
          value={extras.cargaLivreDescarga || ('' as any)}
          onChange={(v) => setExtras((x) => ({ ...x, cargaLivreDescarga: v }))}
          options={[
            { v: 'SIM', t: 'Sim, livre de descarga', d: 'O cliente descarrega. Sem custo de descarga.' },
            { v: 'NAO', t: 'Não, descarga por nossa conta', d: 'Precisa de chapa ou ajudante na entrega.' },
            { v: '' as any, t: 'Ainda não sei', d: 'A Expedição confirma com o cliente.' },
          ]}
        />
      </div>

      {/* Chapa e ajudante só fazem sentido quando a descarga é por nossa conta. */}
      {extras.cargaLivreDescarga !== 'NAO' && (
        <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-semibold text-amber-900">
          {extras.cargaLivreDescarga === 'SIM'
            ? 'Carga livre de descarga: o cliente descarrega, sem custo de chapa ou ajudante.'
            : 'Escolha acima se a descarga é por nossa conta para liberar chapa e ajudante.'}
        </p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {([
          { k: 'chapas', v: 'valorChapaCentavos', t: 'Chapas', icon: HandCoins, total: totalChapas(eq) },
          { k: 'ajudantes', v: 'valorAjudanteCentavos', t: 'Ajudantes', icon: Users, total: totalAjudantes(eq) },
        ] as const).map((row) => {
          const Icon = row.icon;
          const descargaPorConta = extras.cargaLivreDescarga === 'NAO';
          return (
            <div key={row.k} className={`rounded-xl border border-gray-200 bg-white p-3 ${descargaPorConta ? '' : 'opacity-60'}`}>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-black text-[#080B0D]"><Icon className="w-4 h-4 text-amber-600" /> {row.t}</span>
                <span className="text-[11px] font-bold text-gray-500">Total <b className="text-[#080B0D] tabular-nums">{brl(row.total)}</b></span>
              </div>
              <div className="flex items-center gap-2">
                <Qty label={row.t} value={eq[row.k]} onChange={(n) => setEq({ [row.k]: n } as any)} disabled={!descargaPorConta} />
                <span className="text-[11px] text-gray-500 shrink-0">× valor de cada</span>
                <MoneyInput className="flex-1" ariaLabel={`Valor de cada ${row.t.toLowerCase().slice(0, -1)}`} value={eq[row.v]} onChange={(c) => setEq({ [row.v]: c } as any)} disabled={!descargaPorConta} />
              </div>
            </div>
          );
        })}
      </div>
      {extras.cargaLivreDescarga === 'NAO' && (eq.chapas > 0 || eq.ajudantes > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-gray-200 px-3 py-2">
          <div className="flex items-center gap-2 text-[11px] font-bold text-gray-600">
            Quem paga a equipe?
            <Seg
              label="Quem paga a equipe"
              value={eq.pagoPor}
              onChange={(v) => setEq({ pagoPor: v })}
              options={[
                { v: 'TRANSPORTADORA', t: 'Transportadora' },
                { v: 'CLIENTE', t: 'Cliente' },
              ]}
            />
          </div>
          <span className="text-xs font-black text-[#080B0D]">Equipe de apoio: {brl(totalEq)}</span>
        </div>
      )}

      {multi && !valoresNaRota && (
        <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3 space-y-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-sky-700" />
            <b className="text-xs text-[#080B0D]">Valores com {paradas} paradas ({coletas.length ? `${coletas.length + 1} coletas` : '1 coleta'}, {entregas.length + 1} entregas)</b>
          </div>
          {valoresNaRota ? (
            <p className="rounded-lg bg-white border border-sky-200 px-3 py-2 text-[11px] font-semibold text-sky-900">
              {porEntrega
                ? `Valores por parada (preenchidos no bloco 2): cliente ${brl(somaCliente)} · motorista ${brl(somaMotorista)}.`
                : 'Um valor para o frete todo. Para dar um valor próprio a cada parada, preencha os valores no bloco 2.'}
            </p>
          ) : (
            <>
          <Seg
            label="Modelo de valores"
            value={extras.valoresEntregaModo}
            onChange={(v) => setExtras((x) => ({ ...x, valoresEntregaModo: v }))}
            options={[
              { v: 'UNICO', t: 'Um valor para o frete todo', d: 'O valor fechado vale para todas as entregas.' },
              { v: 'POR_ENTREGA', t: 'Valor separado por parada', d: 'Cada coleta e entrega tem seu valor (cliente e motorista).' },
            ]}
          />
          {porEntrega && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[10.5px] uppercase tracking-wider text-gray-500">
                    <th className="py-1 pr-2">Parada</th>
                    <th className="py-1 pr-2 w-36">Valor do cliente</th>
                    <th className="py-1 w-36">Valor do motorista</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t border-sky-100">
                    <td className="py-1.5 pr-2 font-bold text-[#080B0D]">1. Rota principal · {destinoCidadeUf || 'destino'}</td>
                    <td className="py-1.5 pr-2"><MoneyInput ariaLabel="Valor do cliente na entrega 1" value={extras.principalClienteCentavos} onChange={(c) => setExtras((x) => ({ ...x, principalClienteCentavos: c }))} /></td>
                    <td className="py-1.5"><MoneyInput ariaLabel="Valor do motorista na entrega 1" value={extras.principalMotoristaCentavos} onChange={(c) => setExtras((x) => ({ ...x, principalMotoristaCentavos: c }))} /></td>
                  </tr>
                  {entregas.map((e, i) => (
                    <tr key={e.id} className="border-t border-sky-100">
                      <td className="py-1.5 pr-2 font-bold text-[#080B0D]">{i + 2}. {e.cidadeUf || `Entrega adicional #${i + 1}`}</td>
                      <td className="py-1.5 pr-2"><MoneyInput ariaLabel={`Valor do cliente na entrega ${i + 2}`} value={e.valorClienteCentavos || 0} onChange={(c) => setEntregaValor(e.id, 'valorClienteCentavos', c)} /></td>
                      <td className="py-1.5"><MoneyInput ariaLabel={`Valor do motorista na entrega ${i + 2}`} value={e.valorMotoristaCentavos || 0} onChange={(c) => setEntregaValor(e.id, 'valorMotoristaCentavos', c)} /></td>
                    </tr>
                  ))}
                  {coletas.map((e, i) => (
                    <tr key={e.id} className="border-t border-sky-100">
                      <td className="py-1.5 pr-2 font-bold text-[#080B0D]">{entregas.length + i + 2}. Coleta · {e.cidadeUf || `Coleta adicional #${i + 1}`}</td>
                      <td className="py-1.5 pr-2"><MoneyInput ariaLabel={`Valor do cliente na coleta adicional ${i + 1}`} value={e.valorClienteCentavos || 0} onChange={(c) => setColetaValor?.(e.id, 'valorClienteCentavos', c)} /></td>
                      <td className="py-1.5"><MoneyInput ariaLabel={`Valor do motorista na coleta adicional ${i + 1}`} value={e.valorMotoristaCentavos || 0} onChange={(c) => setColetaValor?.(e.id, 'valorMotoristaCentavos', c)} /></td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-sky-200 font-black">
                    <td className="py-1.5 pr-2">Soma</td>
                    <td className="py-1.5 pr-2 tabular-nums">{brl(somaCliente)}</td>
                    <td className="py-1.5 tabular-nums">{brl(somaMotorista)}</td>
                  </tr>
                </tbody>
              </table>
              {somaCliente > 0 && somaCliente !== valorCobradoCentavos && (
                <button type="button" onClick={() => onUseSumAsTotal(somaCliente)} className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#080B0D] text-[#FFD400] text-[11px] font-extrabold">
                  <Wand2 className="w-3.5 h-3.5" /> Usar {brl(somaCliente)} como valor fechado com o cliente
                </button>
              )}
            </div>
          )}

            </>
          )}

          <div>
            <span className="flex items-center gap-1.5 text-[11px] font-bold text-gray-700 mb-1.5"><Receipt className="w-3.5 h-3.5" /> Pagamento do motorista</span>
            <Seg
              label="Como pagar o motorista"
              value={extras.rpaModo}
              onChange={(v) => setExtras((x) => ({ ...x, rpaModo: v, valoresEntregaModo: v === 'SEPARADO' ? 'POR_ENTREGA' : x.valoresEntregaModo }))}
              options={[
                { v: 'JUNTO', t: 'Pagar tudo junto', d: 'Um pagamento no Financeiro e um RPA com todas as paradas.' },
                { v: 'SEPARADO', t: 'Pagar separado', d: 'O Financeiro recebe +1 pagamento por parada com valor (mesmo motorista).' },
              ]}
            />
            {extras.rpaModo === 'SEPARADO' && (
              <p className="mt-2 rounded-lg bg-white border border-sky-200 px-3 py-2 text-[11px] font-semibold text-sky-900">
                {somaMotorista > 0
                  ? `Serão ${1 + [...entregas, ...coletas].filter((e) => (e.valorMotoristaCentavos || 0) > 0).length} pagamento(s) para o mesmo motorista. Paradas sem valor do motorista entram no pagamento da rota principal.`
                  : 'Preencha o valor do motorista em cada parada para o Financeiro gerar os pagamentos separados.'}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Chapas e ajudantes com valor (versão compacta, usada na Roteirização). */
export function EquipeApoioEditor({ value, onChange }: { value: EquipeApoio; onChange: (e: EquipeApoio) => void }) {
  const set = (patch: Partial<EquipeApoio>) => onChange({ ...value, ...patch });
  const total = totalChapas(value) + totalAjudantes(value);
  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-black text-zinc-900"><Users className="w-4 h-4 text-amber-600" /> Chapas e ajudantes</span>
        <span className="text-[11px] font-bold text-zinc-600">Total da equipe <b className="text-zinc-900 tabular-nums">{brl(total)}</b></span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {([
          { k: 'chapas', v: 'valorChapaCentavos', t: 'Chapas' },
          { k: 'ajudantes', v: 'valorAjudanteCentavos', t: 'Ajudantes' },
        ] as const).map((row) => (
          <div key={row.k} className="flex items-center gap-2">
            <span className="w-16 text-[11px] font-bold text-zinc-700">{row.t}</span>
            <Qty label={row.t} value={value[row.k]} onChange={(n) => set({ [row.k]: n } as any)} />
            <MoneyInput className="flex-1" ariaLabel={`Valor de cada ${row.t.toLowerCase()}`} value={value[row.v]} onChange={(c) => set({ [row.v]: c } as any)} />
          </div>
        ))}
      </div>
      {(value.chapas > 0 || value.ajudantes > 0) && (
        <div className="flex items-center gap-2 text-[11px] font-bold text-zinc-600">
          Quem paga:
          {(['TRANSPORTADORA', 'CLIENTE'] as const).map((p) => (
            <button key={p} type="button" aria-pressed={value.pagoPor === p} onClick={() => set({ pagoPor: p })} className={`px-2.5 py-1 rounded-lg border ${value.pagoPor === p ? 'bg-zinc-900 text-amber-400 border-zinc-900' : 'bg-white border-zinc-300 text-zinc-700'}`}>
              {p === 'TRANSPORTADORA' ? 'Transportadora' : 'Cliente'}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
