// Paradas da viagem (Comercial): o mesmo caminhão faz mais de uma coleta ou entrega.
// Cada parada pode ser de outro cliente, vendida por outra pessoa do Comercial, e ter o próprio valor de frete.
import { Building2, Layers, PackagePlus, Receipt, Split, Trash2, Truck, UserRound, Wand2 } from 'lucide-react';
import CityAutocomplete from './CityAutocomplete';
import { MoneyInput } from './FreightExtrasSection';
import { brl } from '../../lib/freightExtras';

export interface RouteStop {
  id: string;
  cidadeUf: string;
  endereco: string;
  dataPrevistaIso?: string;
  observacao?: string;
  valorClienteCentavos?: number;
  valorMotoristaCentavos?: number;
  cliente?: string;
  comercialNome?: string;
}

type Kind = 'coleta' | 'entrega';

const THEME: Record<Kind, { badge: string; ring: string; btn: string; label: string; prefix: string }> = {
  coleta: { badge: 'bg-amber-400 text-[#080B0D]', ring: 'border-amber-200', btn: 'bg-amber-100 hover:bg-amber-200 text-amber-950', label: 'Coleta', prefix: 'C' },
  entrega: { badge: 'bg-sky-500 text-white', ring: 'border-sky-200', btn: 'bg-sky-100 hover:bg-sky-200 text-sky-950', label: 'Entrega', prefix: 'E' },
};

const inputCls =
  'w-full px-3 py-2 bg-white border border-gray-300 rounded-xl font-semibold text-base sm:text-xs focus:outline-none focus:border-[#FFD600] focus:ring-2 focus:ring-[#FFD600]/40';

function Badge({ kind, n }: { kind: Kind; n: number }) {
  return <span className={`inline-flex items-center justify-center min-w-8 h-7 px-1.5 rounded-lg text-[11px] font-black ${THEME[kind].badge}`}>{THEME[kind].prefix}{n}</span>;
}

export function RouteStopsEditor({
  coletas,
  entregas,
  onChange,
  principal,
  principalClienteCentavos,
  principalMotoristaCentavos,
  setPrincipalValor,
  recentesCidades,
  clientesSugestoes,
  comerciaisSugestoes,
  defaultComercial,
  valorCobradoCentavos,
  onUseSumAsTotal,
  rpaModo,
  setRpaModo,
}: {
  coletas: RouteStop[];
  entregas: RouteStop[];
  onChange: (kind: Kind, list: RouteStop[]) => void;
  principal: { origem: string; destino: string; cliente: string; comercial: string };
  principalClienteCentavos: number;
  principalMotoristaCentavos: number;
  setPrincipalValor: (field: 'cliente' | 'motorista', c: number) => void;
  recentesCidades: string[];
  clientesSugestoes: string[];
  comerciaisSugestoes: string[];
  defaultComercial: string;
  valorCobradoCentavos: number;
  onUseSumAsTotal: (c: number) => void;
  rpaModo: 'JUNTO' | 'SEPARADO';
  setRpaModo: (m: 'JUNTO' | 'SEPARADO') => void;
}) {
  const listOf = (k: Kind) => (k === 'coleta' ? coletas : entregas);
  const patch = (k: Kind, id: string, p: Partial<RouteStop>) => onChange(k, listOf(k).map((x) => (x.id === id ? { ...x, ...p } : x)));
  const add = (k: Kind) =>
    onChange(k, [...listOf(k), { id: `${k === 'coleta' ? 'col' : 'ent'}-${Date.now()}`, cidadeUf: '', endereco: '', observacao: '', comercialNome: defaultComercial }]);
  const remove = (k: Kind, id: string) => onChange(k, listOf(k).filter((x) => x.id !== id));

  const all = [...coletas, ...entregas];
  const multi = all.length > 0;
  const somaCliente = principalClienteCentavos + all.reduce((a, s) => a + (s.valorClienteCentavos || 0), 0);
  const somaMotorista = principalMotoristaCentavos + all.reduce((a, s) => a + (s.valorMotoristaCentavos || 0), 0);
  const clientes = new Set([principal.cliente, ...all.map((s) => s.cliente)].map((c) => (c || '').trim().toLowerCase()).filter(Boolean));

  const card = (k: Kind, s: RouteStop, idx: number) => (
    <div key={s.id} className={`rounded-2xl border ${THEME[k].ring} bg-white p-3 space-y-2.5 shadow-2xs`}>
      <div className="flex items-center gap-2">
        <Badge kind={k} n={idx + 2} />
        <b className="text-xs text-[#080B0D]">
          {THEME[k].label} {idx + 2}
          {s.cidadeUf ? <span className="font-semibold text-gray-500"> · {s.cidadeUf}</span> : null}
        </b>
        <button
          type="button"
          onClick={() => remove(k, s.id)}
          aria-label={`Remover ${THEME[k].label.toLowerCase()} ${idx + 2}`}
          className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-red-600 hover:bg-red-50"
        >
          <Trash2 className="w-3.5 h-3.5" /> Remover
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <CityAutocomplete value={s.cidadeUf} onChange={(v) => patch(k, s.id, { cidadeUf: v })} recentes={recentesCidades} placeholder={`Cidade / UF da ${THEME[k].label.toLowerCase()}`} />
        <input type="text" value={s.endereco} onChange={(e) => patch(k, s.id, { endereco: e.target.value })} placeholder={`Endereço da ${THEME[k].label.toLowerCase()}`} className={inputCls} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="block">
          <span className="flex items-center gap-1 text-[10.5px] font-bold text-gray-500 mb-0.5"><Building2 className="w-3 h-3" /> Cliente / empresa</span>
          <input type="text" list="rc-paradas-clientes" value={s.cliente || ''} onChange={(e) => patch(k, s.id, { cliente: e.target.value })} placeholder={principal.cliente ? `Mesmo cliente: ${principal.cliente}` : 'Empresa desta parada'} className={inputCls} />
        </label>
        <label className="block">
          <span className="flex items-center gap-1 text-[10.5px] font-bold text-gray-500 mb-0.5"><UserRound className="w-3 h-3" /> Comercial responsável</span>
          <input type="text" list="rc-paradas-comerciais" value={s.comercialNome || ''} onChange={(e) => patch(k, s.id, { comercialNome: e.target.value })} placeholder="Quem vendeu esta parada" className={inputCls} />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="block text-[10.5px] font-bold text-gray-500 mb-0.5">Valor do frete (cliente)</span>
          <MoneyInput ariaLabel={`Valor do cliente na ${THEME[k].label.toLowerCase()} ${idx + 2}`} value={s.valorClienteCentavos || 0} onChange={(c) => patch(k, s.id, { valorClienteCentavos: c })} />
        </label>
        <label className="block">
          <span className="block text-[10.5px] font-bold text-gray-500 mb-0.5">Valor do motorista</span>
          <MoneyInput ariaLabel={`Valor do motorista na ${THEME[k].label.toLowerCase()} ${idx + 2}`} value={s.valorMotoristaCentavos || 0} onChange={(c) => patch(k, s.id, { valorMotoristaCentavos: c })} />
        </label>
      </div>
    </div>
  );

  return (
    <div className="pt-3 border-t border-gray-200 space-y-3">
      <datalist id="rc-paradas-clientes">
        {clientesSugestoes.map((v) => <option key={v} value={v} />)}
      </datalist>
      <datalist id="rc-paradas-comerciais">
        {comerciaisSugestoes.map((v) => <option key={v} value={v} />)}
      </datalist>

      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <span className="flex items-center gap-1.5 font-extrabold text-xs text-[#080B0D]"><Truck className="w-4 h-4" /> Mais paradas no mesmo caminhão</span>
          <span className="block text-[11px] text-gray-500">Cada coleta ou entrega pode ser de outro cliente, de outro vendedor e ter o próprio valor.</span>
        </div>
        <button type="button" onClick={() => add('coleta')} className={`px-3 py-1.5 rounded-lg font-bold text-[11px] flex items-center gap-1 ${THEME.coleta.btn}`}>
          <PackagePlus className="w-3.5 h-3.5" /> Adicionar coleta
        </button>
        <button type="button" onClick={() => add('entrega')} className={`px-3 py-1.5 rounded-lg font-bold text-[11px] flex items-center gap-1 ${THEME.entrega.btn}`}>
          <PackagePlus className="w-3.5 h-3.5" /> Adicionar entrega
        </button>
      </div>

      {multi && (
        <div className="rounded-2xl border border-gray-300 bg-gray-50 p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge kind="coleta" n={1} />
            <span className="text-gray-400">→</span>
            <Badge kind="entrega" n={1} />
            <b className="text-xs text-[#080B0D]">Rota principal</b>
            <span className="text-[11px] text-gray-500 truncate">
              {principal.origem || 'origem'} → {principal.destino || 'destino'}
              {principal.cliente ? ` · ${principal.cliente}` : ''}
              {principal.comercial ? ` · ${principal.comercial}` : ''}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="block text-[10.5px] font-bold text-gray-500 mb-0.5">Valor do frete (cliente)</span>
              <MoneyInput ariaLabel="Valor do cliente na rota principal" value={principalClienteCentavos} onChange={(c) => setPrincipalValor('cliente', c)} />
            </label>
            <label className="block">
              <span className="block text-[10.5px] font-bold text-gray-500 mb-0.5">Valor do motorista</span>
              <MoneyInput ariaLabel="Valor do motorista na rota principal" value={principalMotoristaCentavos} onChange={(c) => setPrincipalValor('motorista', c)} />
            </label>
          </div>
        </div>
      )}

      {coletas.map((s, i) => card('coleta', s, i))}
      {entregas.map((s, i) => card('entrega', s, i))}

      {multi && (
        <div className="rounded-2xl bg-[#080B0D] text-white px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-2">
          <div>
            <span className="block text-[10px] uppercase tracking-wider text-white/60">Viagem</span>
            <b className="text-xs">
              {coletas.length + 1} coleta{coletas.length ? 's' : ''} · {entregas.length + 1} entrega{entregas.length ? 's' : ''}
              {clientes.size > 1 ? ` · ${clientes.size} clientes` : ''}
            </b>
          </div>
          <div>
            <span className="block text-[10px] uppercase tracking-wider text-white/60">Total cliente</span>
            <b className="text-sm text-[#FFD400] tabular-nums">{brl(somaCliente)}</b>
          </div>
          <div>
            <span className="block text-[10px] uppercase tracking-wider text-white/60">Total motorista</span>
            <b className="text-sm tabular-nums">{brl(somaMotorista)}</b>
          </div>
          {somaCliente > 0 && somaCliente !== valorCobradoCentavos && (
            <button type="button" onClick={() => onUseSumAsTotal(somaCliente)} className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFD400] text-[#080B0D] text-[11px] font-extrabold">
              <Wand2 className="w-3.5 h-3.5" /> Usar {brl(somaCliente)} como valor do frete
            </button>
          )}
        </div>
      )}

      {multi && (
        <div className="rounded-2xl border border-gray-200 bg-white p-3 space-y-2">
          <span className="flex items-center gap-1.5 text-[11px] font-black text-[#080B0D]"><Receipt className="w-3.5 h-3.5" /> Como enviar ao Financeiro?</span>
          <div role="radiogroup" aria-label="Valor junto ou separado" className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {([
              { v: 'JUNTO', icon: Layers, t: 'Valor total junto', d: 'Um frete, um pagamento do motorista e um RPA com todas as paradas.' },
              { v: 'SEPARADO', icon: Split, t: 'Valor separado por parada', d: 'O Financeiro recebe um pagamento para cada parada com valor (mesmo motorista, clientes e vendedores diferentes).' },
            ] as const).map((o) => {
              const Icon = o.icon;
              const on = rpaModo === o.v;
              return (
                <button
                  key={o.v}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setRpaModo(o.v)}
                  className={`text-left rounded-xl border px-3 py-2.5 transition ${on ? 'border-[#080B0D] bg-[#FFFBEA] ring-2 ring-[#FFD400]/50' : 'border-gray-200 hover:border-gray-400'}`}
                >
                  <b className="flex items-center gap-1.5 text-xs text-[#080B0D]"><Icon className="w-3.5 h-3.5" /> {o.t}</b>
                  <span className="block text-[10.5px] text-gray-500 leading-snug mt-0.5">{o.d}</span>
                </button>
              );
            })}
          </div>
          {rpaModo === 'SEPARADO' && (
            <p className="rounded-lg bg-sky-50 border border-sky-200 px-3 py-2 text-[11px] font-semibold text-sky-900">
              {somaMotorista > 0
                ? `O Financeiro vai receber ${1 + all.filter((x) => (x.valorMotoristaCentavos || 0) > 0).length} pagamento(s) separados para o mesmo motorista. Parada sem valor do motorista entra no pagamento da rota principal.`
                : 'Preencha o valor do motorista em cada parada para o Financeiro receber os pagamentos separados.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

const brlOrDash = (c?: number) => (c ? brl(c) : '—');

/** Resumo só de leitura das paradas (Expedição, Monitoramento, Emissão). */
export function RouteStopsSummary({
  f,
}: {
  f: {
    origemCidadeUf?: string;
    destinoCidadeUf?: string;
    cliente?: string;
    comercialResponsavelNome?: string;
    multiStopColetas?: RouteStop[];
    multiStopEntregas?: RouteStop[];
    valoresEntregaModo?: string;
    rpaModo?: string;
    valorEntregaPrincipalClienteCentavos?: number;
    valorEntregaPrincipalMotoristaCentavos?: number;
  };
}) {
  const coletas = f.multiStopColetas || [];
  const entregas = f.multiStopEntregas || [];
  if (!coletas.length && !entregas.length) return null;
  const porParada = f.valoresEntregaModo === 'POR_ENTREGA';
  const rows: Array<{ kind: Kind; n: number; s: Partial<RouteStop> }> = [
    { kind: 'coleta', n: 1, s: { cidadeUf: f.origemCidadeUf, cliente: f.cliente, comercialNome: f.comercialResponsavelNome, valorClienteCentavos: f.valorEntregaPrincipalClienteCentavos, valorMotoristaCentavos: f.valorEntregaPrincipalMotoristaCentavos } },
    ...coletas.map((s, i) => ({ kind: 'coleta' as Kind, n: i + 2, s })),
    { kind: 'entrega', n: 1, s: { cidadeUf: f.destinoCidadeUf, cliente: f.cliente } },
    ...entregas.map((s, i) => ({ kind: 'entrega' as Kind, n: i + 2, s })),
  ];
  return (
    <div className="sm:col-span-2 rounded-xl border border-sky-200 bg-sky-50/40 p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Truck className="w-4 h-4 text-sky-700" />
        <b className="text-xs text-[#080B0D]">Paradas da viagem ({coletas.length + 1} coletas · {entregas.length + 1} entregas)</b>
        <span className={`ml-auto text-[10.5px] font-black px-2 py-0.5 rounded-md ${f.rpaModo === 'SEPARADO' ? 'bg-sky-600 text-white' : 'bg-gray-200 text-gray-700'}`}>
          {f.rpaModo === 'SEPARADO' ? 'Financeiro: valor separado por parada' : 'Financeiro: valor total junto'}
        </span>
      </div>
      <ul className="space-y-1.5">
        {rows.map(({ kind, n, s }) => (
          <li key={`${kind}-${n}`} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg bg-white border border-gray-200 px-2.5 py-1.5 text-[11px]">
            <Badge kind={kind} n={n} />
            <b className="text-[#080B0D]">{s.cidadeUf || '—'}</b>
            {s.endereco ? <span className="text-gray-500 truncate max-w-[16rem]">{s.endereco}</span> : null}
            {s.cliente ? <span className="inline-flex items-center gap-1 text-gray-700"><Building2 className="w-3 h-3" />{s.cliente}</span> : null}
            {s.comercialNome ? <span className="inline-flex items-center gap-1 text-gray-500"><UserRound className="w-3 h-3" />{s.comercialNome}</span> : null}
            {porParada && (kind === 'coleta' || n > 1) ? (
              <span className="ml-auto tabular-nums text-gray-700">
                Cliente <b>{brlOrDash(s.valorClienteCentavos)}</b> · Motorista <b>{brlOrDash(s.valorMotoristaCentavos)}</b>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
