// Acompanhamento de CT-e e pagamentos — página própria, só consulta. Mostra, frete a frete, se já tem
// CT-e e se o motorista já recebeu o adiantamento e o saldo. Sem nenhum botão de liberar, pagar ou alterar,
// e sem valores em reais: feita para o supervisor da Expedição acompanhar sem poder de liberação.
import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock3, FileCheck2, FileX2, Loader2, RefreshCw, Search, Truck, Wallet } from 'lucide-react';
import { vReq } from '../viagens/viagensApi';

type Sit = 'PAGO' | 'PENDENTE' | 'NAO_SE_APLICA';
type Row = {
  id: string;
  protocol: string;
  cliente: string;
  rota: string;
  comercial: string;
  expedicao: string;
  motorista: string;
  placa: string;
  etapa: string;
  etapaKey: string;
  cte: { situacao: 'SEM_CTE' | 'COM_CTE' | 'DISPENSADO'; numero?: string; emitidoEm?: string };
  adiantamento: { situacao: Sit; em?: string };
  saldo: { situacao: Sit; em?: string };
};

type Filtro = 'TODOS' | 'SEM_CTE' | 'PAG_PENDENTE' | 'OK';

const PAY: Record<Sit, { t: string; cls: string }> = {
  PAGO: { t: 'Pago', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  PENDENTE: { t: 'Pendente', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  NAO_SE_APLICA: { t: 'Ainda não', cls: 'bg-slate-50 text-slate-500 border-slate-200' },
};

const pendPay = (r: Row) => r.adiantamento.situacao === 'PENDENTE' || r.saldo.situacao === 'PENDENTE';
const tudoOk = (r: Row) => r.cte.situacao !== 'SEM_CTE' && r.adiantamento.situacao === 'PAGO' && r.saldo.situacao === 'PAGO';

function Pill({ s, em, label }: { s: Sit; em?: string; label: string }) {
  return (
    <span
      title={em ? `${label} pago em ${em}` : undefined}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-bold whitespace-nowrap ${PAY[s].cls}`}
    >
      {label}: {PAY[s].t}
      {s === 'PAGO' && em ? <span className="font-semibold opacity-75">· {em.slice(0, 10)}</span> : null}
    </span>
  );
}

function StatTile({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: number; tone: 'slate' | 'red' | 'amber' | 'emerald' }) {
  const toneCls: Record<string, string> = {
    slate: 'bg-slate-900 text-white',
    red: 'bg-red-50 text-red-700 border border-red-100',
    amber: 'bg-amber-50 text-amber-800 border border-amber-100',
    emerald: 'bg-emerald-50 text-emerald-700 border border-emerald-100',
  };
  return (
    <div className={`rounded-2xl p-4 flex items-center gap-3 ${toneCls[tone]}`}>
      <span className="w-10 h-10 rounded-xl bg-white/15 grid place-items-center shrink-0">{icon}</span>
      <div className="min-w-0">
        <strong className="block text-2xl font-black leading-none">{value}</strong>
        <span className="block text-[11px] font-semibold opacity-80 mt-1">{label}</span>
      </div>
    </div>
  );
}

function FreightCard({ r }: { r: Row }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col gap-3 hover:shadow-md hover:border-slate-300 transition-shadow">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <b className="text-sm font-black text-slate-900">{r.protocol}</b>
            <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{r.etapa}</span>
          </div>
          <p className="text-xs font-semibold text-slate-700 truncate mt-1">{r.cliente}</p>
          <p className="text-[11px] text-slate-500 truncate">{r.rota}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 text-[11px] text-slate-500 border-t border-slate-100 pt-2">
        <Truck className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">
          {r.motorista ? `${r.motorista}${r.placa ? ` · ${r.placa}` : ''}` : 'Motorista ainda não informado'}
        </span>
      </div>
      {r.comercial && <p className="text-[10.5px] text-slate-400 -mt-1.5">Comercial: {r.comercial}</p>}

      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-bold whitespace-nowrap ${
            r.cte.situacao === 'COM_CTE'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : r.cte.situacao === 'DISPENSADO'
                ? 'bg-slate-50 text-slate-600 border-slate-200'
                : 'bg-red-50 text-red-700 border-red-200'
          }`}
        >
          {r.cte.situacao === 'SEM_CTE' ? <FileX2 className="w-3 h-3" /> : <FileCheck2 className="w-3 h-3" />}
          {r.cte.situacao === 'COM_CTE' ? `CT-e ${r.cte.numero || 'emitido'}` : r.cte.situacao === 'DISPENSADO' ? 'CT-e dispensado' : 'Sem CT-e'}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Wallet className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <Pill s={r.adiantamento.situacao} em={r.adiantamento.em} label="Adiantamento" />
        <Pill s={r.saldo.situacao} em={r.saldo.em} label="Saldo" />
      </div>
    </div>
  );
}

export function CteTrackingView() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('TODOS');
  const [q, setQ] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const r = await vReq<{ rows: Row[] }>('/api/expedicao/acompanhamento-cte');
      setRows(r.rows || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const counts = useMemo(
    () => ({
      TODOS: rows.length,
      SEM_CTE: rows.filter((r) => r.cte.situacao === 'SEM_CTE').length,
      PAG_PENDENTE: rows.filter(pendPay).length,
      OK: rows.filter(tudoOk).length,
    }),
    [rows],
  );

  const visible = useMemo(() => {
    const n = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (filtro === 'SEM_CTE' && r.cte.situacao !== 'SEM_CTE') return false;
      if (filtro === 'PAG_PENDENTE' && !pendPay(r)) return false;
      if (filtro === 'OK' && !tudoOk(r)) return false;
      if (!n) return true;
      return [r.protocol, r.cliente, r.motorista, r.placa, r.cte.numero, r.comercial].some((v) => (v || '').toLowerCase().includes(n));
    });
  }, [rows, filtro, q]);

  const chips: Array<{ k: Filtro; t: string }> = [
    { k: 'TODOS', t: 'Todos' },
    { k: 'SEM_CTE', t: 'Sem CT-e' },
    { k: 'PAG_PENDENTE', t: 'Pagamento pendente' },
    { k: 'OK', t: 'CT-e e pagamento ok' },
  ];

  return (
    <div className="space-y-5 pb-8" data-testid="cte-tracking-view">
      {/* Cabeçalho */}
      <div className="rounded-3xl bg-gradient-to-br from-slate-900 to-slate-800 text-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4">
        <span className="w-12 h-12 rounded-2xl bg-white/10 grid place-items-center shrink-0">
          <FileCheck2 className="w-6 h-6 text-[#FFD400]" />
        </span>
        <div className="flex-1 min-w-0">
          <h1 className="text-lg font-black">Acompanhamento de CT-e e pagamentos</h1>
          <p className="text-[12.5px] text-slate-300 mt-0.5">
            Só consulta: veja se o CT-e já foi emitido e se o motorista já recebeu o adiantamento e o saldo, frete a frete.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold border border-white/10"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          Atualizar
        </button>
      </div>

      {/* Cards de resumo */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile icon={<Truck className="w-5 h-5" />} label="Fretes no período" value={counts.TODOS} tone="slate" />
        <StatTile icon={<FileX2 className="w-5 h-5" />} label="Sem CT-e" value={counts.SEM_CTE} tone="red" />
        <StatTile icon={<Clock3 className="w-5 h-5" />} label="Pagamento pendente" value={counts.PAG_PENDENTE} tone="amber" />
        <StatTile icon={<CheckCircle2 className="w-5 h-5" />} label="CT-e e pagamento ok" value={counts.OK} tone="emerald" />
      </div>

      {/* Filtros e busca */}
      <div className="flex flex-wrap items-center gap-2">
        {chips.map((c) => (
          <button
            key={c.k}
            type="button"
            onClick={() => setFiltro(c.k)}
            className={`px-3.5 py-2 rounded-full text-[12px] font-bold border transition-colors ${
              filtro === c.k ? 'bg-slate-900 text-[#FFD400] border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
            }`}
          >
            {c.t} <span className="opacity-70">({counts[c.k]})</span>
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Protocolo, cliente, motorista, placa, CT-e…"
            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-base sm:text-xs focus:outline-none focus:border-[#FFD400] focus:ring-2 focus:ring-[#FFD400]/30"
          />
        </div>
      </div>

      {error && <p className="text-xs font-semibold text-red-700">{error}</p>}
      {!error && !loading && visible.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 py-14 text-center text-sm text-slate-500">
          Nenhum frete neste filtro.
        </div>
      )}
      {loading && rows.length === 0 && (
        <div className="rounded-2xl border border-slate-200 py-14 text-center text-sm text-slate-400 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Carregando…
        </div>
      )}

      {/* Grade de cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {visible.map((r) => (
          <FreightCard key={r.id} r={r} />
        ))}
      </div>

      <p className="text-[10.5px] text-slate-400 text-center">Atualiza sozinho a cada minuto. Valores em reais não aparecem aqui.</p>
    </div>
  );
}
