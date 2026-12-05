// Centro Logístico RODOVAR — galpões de Salvador-BA e Guarulhos-SP.
// Mapa Vivo do galpão (endereçamento por rota + radar de permanência), estoque endereçado,
// entradas e saídas com fotos, transferências SP ⇄ BA com conferência e busca única.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpFromLine,
  Boxes,
  CheckCircle2,
  Clock,
  Gauge,
  Loader2,
  MapPin,
  PackageSearch,
  RefreshCw,
  Search,
  Truck,
  Warehouse,
  Weight,
} from 'lucide-react';
import type { Employee } from '../../types';
import { LC_STATUS_LABEL, LC_UNITS, lcUnit, otherUnit, type LcUnitId } from '../../lib/logisticsCenter';
import { emitPortalToast } from '../ui/GlobalToastViewport';
import { RADAR_STYLE, horas, kg, lcReq, type LcDashboard, type LcTransferRow, type LcVolumeRow } from './lcApi';
import { EntradaModal, LcPhoto, ReceberModal, SaidaModal, TransferModal, VolumeDrawer } from './LcModals';
import './CentroLogistico.css';

type Tab = 'mapa' | 'estoque' | 'movimentos' | 'transferencias' | 'alertas';

// Mapa estilizado do Brasil (lng, lat) para o painel de transferências
const BR: [number, number][] = [[-73, -7.5], [-70, -4], [-69.5, 1], [-64, 2], [-60, 5], [-52, 4], [-50, 1.8], [-48, -1], [-44, -2.5], [-40, -2.8], [-35.5, -5.2], [-34.8, -7.5], [-35.5, -9.5], [-37.5, -11.5], [-38.5, -13], [-39, -17.5], [-40.5, -20.5], [-41.5, -22.5], [-44.5, -23.3], [-47.5, -24.8], [-48.5, -26.5], [-48.6, -28.5], [-50, -30.5], [-52.5, -33.7], [-53.5, -33.5], [-57.5, -30.2], [-55.5, -28], [-54.5, -25.6], [-58, -22], [-57.5, -18], [-60, -16], [-65, -12.5], [-69.5, -11], [-72.5, -9.5]];
const px = (lng: number, lat: number): [number, number] => [(lng + 75) * 8, (6 - lat) * 8];

function TransferMap({ transfers, unit }: { transfers: LcTransferRow[]; unit: LcUnitId }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const ssa = px(LC_UNITS[0].lng, LC_UNITS[0].lat);
  const gru = px(LC_UNITS[1].lng, LC_UNITS[1].lat);
  const ctrl: [number, number] = [(ssa[0] + gru[0]) / 2 + 46, (ssa[1] + gru[1]) / 2 - 10];
  const at = (t: number, from: [number, number], to: [number, number]): [number, number] => [
    (1 - t) ** 2 * from[0] + 2 * (1 - t) * t * ctrl[0] + t ** 2 * to[0],
    (1 - t) ** 2 * from[1] + 2 * (1 - t) * t * ctrl[1] + t ** 2 * to[1],
  ];
  const moving = transfers.filter((t) => t.status === 'EM_TRANSITO');
  return (
    <svg viewBox="0 0 330 330" className="w-full h-auto" role="img" aria-label="Mapa das transferências entre Guarulhos e Salvador">
      <defs>
        <linearGradient id="lc-br" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#1e293b" /><stop offset="1" stopColor="#0f172a" /></linearGradient>
      </defs>
      <polygon points={BR.map(([lng, lat]) => px(lng, lat).join(',')).join(' ')} fill="url(#lc-br)" stroke="#334155" strokeWidth="1.2" />
      <path d={`M${gru[0]},${gru[1]} Q${ctrl[0]},${ctrl[1]} ${ssa[0]},${ssa[1]}`} fill="none" stroke="#FFD400" strokeWidth="2.2" className="lc-route" opacity=".85" />
      {[[gru, 'GRU-SP', LC_UNITS[1].id], [ssa, 'SSA-BA', LC_UNITS[0].id]].map(([p, label, id]: any) => (
        <g key={label}>
          <circle cx={p[0]} cy={p[1]} r="11" fill="#FFD400" opacity=".25" className="lc-pin-glow" />
          <circle cx={p[0]} cy={p[1]} r="5.5" fill={id === unit ? '#FFD400' : '#e2e8f0'} stroke="#0f172a" strokeWidth="2" />
          <text x={label === 'SSA-BA' ? p[0] - 10 : p[0] + 9} y={label === 'SSA-BA' ? p[1] - 9 : p[1] + 4} textAnchor={label === 'SSA-BA' ? 'end' : 'start'} fill="#f8fafc" fontSize="11" fontWeight="900">{label}</text>
        </g>
      ))}
      {moving.map((t) => {
        const total = Math.max(1, Date.parse(t.previsaoChegadaIso) - Date.parse(t.saidaEmIso));
        const prog = Math.min(0.97, Math.max(0.03, (now - Date.parse(t.saidaEmIso)) / total));
        const from = t.origem === 'GRU-SP' ? gru : ssa;
        const to = t.origem === 'GRU-SP' ? ssa : gru;
        const [x, y] = at(prog, from, to);
        return (
          <g key={t.id} transform={`translate(${x},${y})`}>
            <rect x="-16" y="-9" width="32" height="18" rx="5" fill="#FFD400" stroke="#0f172a" strokeWidth="1.5" />
            <text x="0" y="4" textAnchor="middle" fontSize="8" fontWeight="900" fill="#0f172a">{t.codigo}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function CentroLogisticoView({ currentUser }: { currentUser: Employee }) {
  const initialUnit: LcUnitId = /guarulhos|sp/i.test(String((currentUser as any).location || '')) ? 'GRU-SP' : 'SSA-BA';
  const [unit, setUnit] = useState<LcUnitId>(initialUnit);
  const [dash, setDash] = useState<LcDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('mapa');
  const [selPos, setSelPos] = useState('');
  const [volumeId, setVolumeId] = useState('');
  const [modal, setModal] = useState<'' | 'entrada' | 'saida' | 'transferencia'>('');
  const [receber, setReceber] = useState<LcTransferRow | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<LcVolumeRow[] | null>(null);
  const [statusFilter, setStatusFilter] = useState('');

  const load = useCallback(async () => {
    try {
      setDash(await lcReq<LcDashboard>(`/api/centro-logistico?unidade=${unit}`));
    } catch (e) {
      emitPortalToast({ type: 'error', message: e instanceof Error ? e.message : 'Falha ao carregar o Centro Logístico.' });
    } finally {
      setLoading(false);
    }
  }, [unit]);
  useEffect(() => {
    setLoading(true);
    setSelPos('');
    setSel([]);
    void load();
    const t = window.setInterval(() => document.visibilityState === 'visible' && void load(), 20_000);
    return () => window.clearInterval(t);
  }, [load]);

  // Busca única em todas as unidades
  useEffect(() => {
    if (q.trim().length < 2) {
      setResults(null);
      return;
    }
    const t = window.setTimeout(() => {
      lcReq<{ rows: LcVolumeRow[] }>(`/api/centro-logistico/busca?q=${encodeURIComponent(q.trim())}`).then((j) => setResults(j.rows)).catch(() => setResults([]));
    }, 300);
    return () => window.clearTimeout(t);
  }, [q]);

  const done = (msg: string) => {
    setModal('');
    setReceber(null);
    setSel([]);
    emitPortalToast({ type: 'success', title: 'Centro Logístico', message: msg });
    void load();
  };

  const posVolumes = useMemo(() => (dash && selPos ? dash.volumes.filter((v) => v.endereco === selPos) : []), [dash, selPos]);
  const stock = useMemo(() => (dash ? dash.volumes.filter((v) => !statusFilter || v.status === statusFilter || v.radar === statusFilter) : []), [dash, statusFilter]);

  if (loading && !dash) return <div className="p-10 text-center text-slate-500"><Loader2 className="inline animate-spin" /> Abrindo o Centro Logístico…</div>;
  if (!dash) return null;
  const k = dash.kpis;
  const u = lcUnit(unit);
  const chegando = dash.transferencias.filter((t) => t.destino === unit && t.status === 'EM_TRANSITO');
  const storage = dash.layout.filter((z) => z.tipo === 'ARMAZENAGEM');
  const side = (tipo: string) => dash.layout.find((z) => z.tipo === tipo)!;

  const Cell = ({ p }: { p: LcDashboard['layout'][number]['posicoes'][number] }) => (
    <button
      type="button"
      onClick={() => setSelPos(p.id === selPos ? '' : p.id)}
      title={`${p.id} · ${p.volumes} volume(s)${p.destinos.length ? ` · ${p.destinos.join(', ')}` : ''}`}
      className={`lc-cell relative h-10 sm:h-11 rounded-lg border text-[10px] font-black flex flex-col items-center justify-center ${p.radar ? `${RADAR_STYLE[p.radar].cell} text-slate-950` : 'bg-slate-800/70 border-slate-700 text-slate-500'} ${selPos === p.id ? 'is-selected' : ''}`}
    >
      <span className="leading-none">{p.id.replace(/^[A-Z]+-/, '')}</span>
      {p.volumes > 0 && <span className="leading-none mt-0.5 text-[11px]">{p.volumes}</span>}
      {p.volumes > 0 && <span className="absolute bottom-0 left-0 h-1 bg-slate-950/40 rounded-b-lg" style={{ width: `${Math.min(100, p.volumes * 25)}%` }} />}
    </button>
  );

  return (
    <div className="space-y-4">
      {/* Cabeçalho */}
      <header className="lc-hero relative overflow-hidden rounded-3xl text-white shadow-[0_24px_50px_-24px_rgba(5,10,20,.85)]">
        <div className="absolute -right-12 -top-16 w-28 h-80 bg-[#FFD400] rotate-[24deg] opacity-90" aria-hidden="true" />
        {/* Espaço à direita para os botões das unidades não ficarem em cima da faixa amarela */}
        <div className="relative p-5 sm:p-7 pr-16 sm:pr-40 xl:pr-52">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FFD400]/15 text-[#FFD400] text-[11px] font-black uppercase tracking-wider"><Warehouse size={13} /> Centro Logístico RODOVAR</span>
              <h1 className="text-3xl sm:text-4xl font-black tracking-tight mt-2">{u.nome}</h1>
              <p className="text-sm text-slate-300 mt-1">Tudo que entra, fica e sai do galpão · Mapa Vivo com endereçamento por rota</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {dash.unidades.map((x) => (
                <button key={x.id} type="button" onClick={() => setUnit(x.id)} className={`rounded-2xl px-4 py-2.5 text-left border transition ${x.id === unit ? 'bg-[#FFD400] text-slate-950 border-[#FFD400] shadow-lg' : 'bg-white/5 border-white/15 hover:bg-white/10'}`}>
                  <span className="block text-[11px] font-black uppercase tracking-wide opacity-80">{x.id}</span>
                  <span className="block text-sm font-black">{x.volumes} vol · {x.ocupacao}%</span>
                </button>
              ))}
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" onClick={() => setModal('entrada')} className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-black inline-flex items-center gap-1.5"><ArrowDownToLine className="w-4 h-4" /> Registrar entrada</button>
            <button type="button" onClick={() => setModal('saida')} className="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-sm font-black inline-flex items-center gap-1.5"><ArrowUpFromLine className="w-4 h-4" /> Registrar saída</button>
            <button type="button" onClick={() => setModal('transferencia')} className="px-4 py-2.5 rounded-xl bg-violet-500 hover:bg-violet-400 text-white text-sm font-black inline-flex items-center gap-1.5"><ArrowRightLeft className="w-4 h-4" /> Transferir para {otherUnit(unit).cidadeUf}</button>
            <button type="button" onClick={() => void load()} className="px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold inline-flex items-center gap-1"><RefreshCw className="w-3.5 h-3.5" /> Atualizar</button>
          </div>
          <div className="mt-4 relative max-w-2xl">
            <Search className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Encontre qualquer mercadoria: etiqueta, CT-e, NF-e, cliente, protocolo, placa, destino…" className="w-full pl-10 pr-3 py-3 rounded-2xl bg-white text-slate-900 text-sm font-semibold shadow-lg focus:outline-none focus:ring-4 focus:ring-[#FFD400]/50" />
          </div>
        </div>
        <div className="lc-belt" aria-hidden="true" />
      </header>

      {/* Resultado da busca */}
      {results && (
        <section className="rounded-3xl bg-white border border-slate-200 p-4 lc-rise">
          <h2 className="text-sm font-black text-slate-900 flex items-center gap-2 mb-2"><PackageSearch className="w-4 h-4 text-[#c49a00]" /> {results.length} resultado(s) para “{q}”</h2>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {results.map((v) => (
              <button key={v.id} type="button" onClick={() => setVolumeId(v.id)} className="text-left rounded-2xl border border-slate-200 p-3 hover:border-[#e9be00] hover:bg-[#fffbea] transition">
                <div className="flex items-center gap-2"><b className="font-mono text-sm">{v.codigo}</b><span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-slate-900 text-[#FFD400]">{v.unidade}</span>{v.endereco && <span className="font-mono text-xs font-black border border-slate-900 rounded px-1">{v.endereco}</span>}</div>
                <p className="text-xs text-slate-700 mt-1"><b>{v.cliente}</b> → {v.destino}</p>
                <p className="text-[11px] text-slate-500">{LC_STATUS_LABEL[v.status]}{v.cte ? ` · CT-e ${v.cte}` : ''}{v.protocolo ? ` · ${v.protocolo}` : ''}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Indicadores */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2.5 lc-stagger">
        {[
          ['No galpão', `${k.volumes}`, Boxes, 'text-slate-900', 'estoque'],
          ['Peso estocado', kg(k.pesoKg), Weight, 'text-slate-900', 'estoque'],
          ['Ocupação', `${k.ocupacao}%`, Gauge, k.ocupacao > 85 ? 'text-red-600' : 'text-slate-900', 'mapa'],
          ['Entradas hoje', `${k.entradasHoje}`, ArrowDownToLine, 'text-emerald-600', 'movimentos'],
          ['Saídas hoje', `${k.saidasHoje}`, ArrowUpFromLine, 'text-sky-600', 'movimentos'],
          ['Chegando', `${k.chegando}`, Truck, 'text-violet-600', 'transferencias'],
          ['Permanência média', horas(k.permanenciaMediaHoras), Clock, 'text-slate-900', 'estoque'],
          ['Parados +72h', `${k.parados72h}`, AlertTriangle, k.parados72h ? 'text-red-600' : 'text-slate-900', 'alertas'],
        ].map(([label, value, Icon, cls, target]: any) => (
          <button key={label} type="button" onClick={() => setTab(target)} className="rounded-2xl bg-white border border-slate-200 p-3 text-left hover:border-[#e9be00] hover:shadow-md transition">
            <Icon size={16} className="text-slate-400" />
            <strong className={`block text-2xl font-black mt-1 tabular-nums lc-num ${cls}`}>{value}</strong>
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</span>
          </button>
        ))}
      </div>

      {/* Abas */}
      <nav className="flex flex-wrap gap-1.5" aria-label="Seções do Centro Logístico">
        {([
          ['mapa', 'Mapa Vivo'],
          ['estoque', `Estoque (${dash.volumes.length})`],
          ['movimentos', 'Entradas e saídas'],
          ['transferencias', `Transferências (${dash.transferencias.filter((t) => t.status === 'EM_TRANSITO').length})`],
          ['alertas', `Alertas (${dash.alertas.length})`],
        ] as [Tab, string][]).map(([id, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)} className={`px-4 py-2 rounded-xl text-xs font-black border transition ${tab === id ? 'bg-slate-900 text-[#FFD400] border-slate-900' : id === 'alertas' && dash.alertas.length ? 'bg-red-50 text-red-700 border-red-200' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'}`}>{label}</button>
        ))}
      </nav>

      {/* MAPA VIVO */}
      {tab === 'mapa' && (
        <div className="grid gap-4 xl:grid-cols-[1.7fr_1fr] lc-rise">
          <section className="rounded-3xl lc-floor border border-slate-800 p-4 text-white">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="text-base font-black flex items-center gap-2"><MapPin className="w-4 h-4 text-[#FFD400]" /> Mapa Vivo do galpão · {u.cidadeUf}</h2>
              <div className="flex flex-wrap gap-2 text-[10px] font-bold">
                {(['ok', 'atencao', 'critico'] as const).map((r) => <span key={r} className="inline-flex items-center gap-1"><i className={`w-3 h-3 rounded ${RADAR_STYLE[r].cell}`} /> {RADAR_STYLE[r].label}</span>)}
                <span className="inline-flex items-center gap-1"><i className="w-3 h-3 rounded bg-slate-800 border border-slate-700" /> livre</span>
              </div>
            </div>
            <div className="grid gap-3 lg:grid-cols-[120px_1fr_120px]">
              <div className="space-y-3">
                {[side('RECEBIMENTO'), side('AVARIAS')].map((z) => (
                  <div key={z.id} className="rounded-2xl border border-slate-700 bg-slate-900/60 p-2">
                    <p className="text-[10px] font-black uppercase tracking-wide text-[#FFD400]">{z.nome}</p>
                    <p className="text-[10px] text-slate-400 mb-1.5">{z.descricao}</p>
                    <div className="grid grid-cols-2 gap-1.5">{z.posicoes.map((p) => <Cell key={p.id} p={p} />)}</div>
                  </div>
                ))}
              </div>
              <div className="space-y-2.5">
                {storage.map((z) => (
                  <div key={z.id} className="rounded-2xl border border-slate-700 bg-slate-900/40 p-2">
                    <div className="flex items-center justify-between mb-1.5">
                      <p className="text-[11px] font-black text-white">{z.nome} <span className="text-[#FFD400]">· rota {z.descricao}</span></p>
                      <p className="text-[10px] text-slate-400">{z.posicoes.reduce((n, p) => n + p.volumes, 0)} vol</p>
                    </div>
                    <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">{z.posicoes.map((p) => <Cell key={p.id} p={p} />)}</div>
                  </div>
                ))}
                <div className="flex items-center gap-2 text-[10px] text-slate-400"><Truck className="w-3.5 h-3.5 text-[#FFD400]" /> Corredor de empilhadeiras · as ruas seguem a rota do destino: o que vai para o mesmo lugar fica junto</div>
              </div>
              <div className="space-y-3">
                {[side('EXPEDICAO'), side('TRANSFERENCIA')].map((z) => (
                  <div key={z.id} className="rounded-2xl border border-slate-700 bg-slate-900/60 p-2">
                    <p className="text-[10px] font-black uppercase tracking-wide text-[#FFD400]">{z.nome}</p>
                    <p className="text-[10px] text-slate-400 mb-1.5">{z.descricao}</p>
                    <div className="grid grid-cols-2 gap-1.5">{z.posicoes.map((p) => <Cell key={p.id} p={p} />)}</div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <aside className="space-y-4">
            <section className="rounded-3xl bg-white border border-slate-200 p-4">
              {selPos ? (
                <>
                  <h3 className="text-sm font-black text-slate-900 mb-2">Posição <span className="font-mono">{selPos}</span> · {posVolumes.length} volume(s)</h3>
                  {posVolumes.length === 0 && <p className="text-xs text-slate-500">Posição livre.</p>}
                  <ul className="space-y-1.5 max-h-80 overflow-y-auto">
                    {posVolumes.map((v) => (
                      <li key={v.id}>
                        <button type="button" onClick={() => setVolumeId(v.id)} className="w-full text-left rounded-xl border border-slate-200 px-2.5 py-2 hover:bg-[#fffbea]">
                          <p className="text-xs"><b className="font-mono">{v.codigo}</b> · {v.cliente}</p>
                          <p className="text-[11px] text-slate-500">→ {v.destino} · {kg(v.pesoKg)} · {v.radar && <span className={`px-1 rounded ${RADAR_STYLE[v.radar].chip}`}>{horas(v.permanenciaHoras)}</span>}</p>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <>
                  <h3 className="text-sm font-black text-slate-900 mb-1">Como ler o Mapa Vivo</h3>
                  <ul className="text-xs text-slate-600 space-y-1 list-disc pl-4">
                    <li>Cada quadrado é uma posição (até 4 volumes). Toque para ver o que tem nela.</li>
                    <li>A cor mostra há quanto tempo a mercadoria mais antiga está parada.</li>
                    <li>Na entrada, o sistema sugere a rua pela rota do destino.</li>
                    <li>A zona TRF guarda o que vai para {otherUnit(unit).nome}.</li>
                  </ul>
                </>
              )}
            </section>
            <section className="rounded-3xl bg-slate-950 border border-slate-800 p-4 text-white">
              <h3 className="text-sm font-black mb-1 flex items-center gap-2"><ArrowRightLeft className="w-4 h-4 text-[#FFD400]" /> Transferências SP ⇄ BA</h3>
              <TransferMap transfers={dash.transferencias} unit={unit} />
              {chegando.length > 0 && <p className="text-xs text-[#FFD400] font-bold">{chegando.length} transferência(s) chegando em {u.cidadeUf}.</p>}
            </section>
          </aside>
        </div>
      )}

      {/* ESTOQUE */}
      {tab === 'estoque' && (
        <section className="rounded-3xl bg-white border border-slate-200 p-4 lc-rise">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <h2 className="text-base font-black text-slate-900 mr-auto">Estoque · {u.nome}</h2>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-2 py-1.5 rounded-xl border border-slate-300 text-xs font-bold">
              <option value="">Todos</option>
              <option value="ARMAZENADO">Armazenados</option>
              <option value="RECEBIDO">Sem endereço</option>
              <option value="SEPARADO">Separados para carregar</option>
              <option value="AVARIADO">Avariados</option>
              <option value="critico">Parados +72h</option>
            </select>
            {sel.length > 0 && (
              <>
                <button type="button" onClick={() => setModal('saida')} className="px-3 py-1.5 rounded-xl bg-sky-600 text-white text-xs font-black">Saída ({sel.length})</button>
                <button type="button" onClick={() => setModal('transferencia')} className="px-3 py-1.5 rounded-xl bg-violet-600 text-white text-xs font-black">Transferir ({sel.length})</button>
              </>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-[10px] uppercase text-slate-500 bg-slate-50">
                <tr>
                  <th className="p-2 w-8" />
                  <th className="p-2 text-left">Etiqueta</th>
                  <th className="p-2 text-left">Cliente</th>
                  <th className="p-2 text-left">Destino</th>
                  <th className="p-2 text-left">CT-e / NF-e</th>
                  <th className="p-2 text-left">Endereço</th>
                  <th className="p-2 text-right">Peso</th>
                  <th className="p-2 text-left">No galpão há</th>
                  <th className="p-2 text-left">Situação</th>
                </tr>
              </thead>
              <tbody>
                {stock.length === 0 && <tr><td colSpan={9} className="p-6 text-center text-slate-500">Nenhuma mercadoria com este filtro.</td></tr>}
                {stock.map((v) => (
                  <tr key={v.id} className="border-t border-slate-100 hover:bg-[#fffbea] cursor-pointer" onClick={() => setVolumeId(v.id)}>
                    <td className="p-2" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={sel.includes(v.id)} onChange={() => setSel((s) => (s.includes(v.id) ? s.filter((x) => x !== v.id) : [...s, v.id]))} className="accent-[#c49a00]" /></td>
                    <td className="p-2 font-mono font-black">{v.codigo}{v.protocolo && <span className="block text-[10px] text-[#B8860B]">{v.protocolo}</span>}</td>
                    <td className="p-2"><b>{v.cliente}</b><span className="block text-[10px] text-slate-500">{v.descricao} · {v.quantidade} vol</span></td>
                    <td className="p-2">{v.destino}</td>
                    <td className="p-2">{v.cte || '—'}<span className="block text-[10px] text-slate-500 truncate max-w-[140px]">{v.nfe || ''}</span></td>
                    <td className="p-2 font-mono font-black">{v.endereco || '—'}<span className="block text-[10px] font-sans font-normal text-slate-500">{v.zona}</span></td>
                    <td className="p-2 text-right tabular-nums">{kg(v.pesoKg)}</td>
                    <td className="p-2">{v.radar && <span className={`px-1.5 py-0.5 rounded font-black ${RADAR_STYLE[v.radar].chip}`}>{horas(v.permanenciaHoras)}</span>}</td>
                    <td className="p-2">{LC_STATUS_LABEL[v.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ENTRADAS E SAÍDAS */}
      {tab === 'movimentos' && (
        <section className="rounded-3xl bg-white border border-slate-200 p-4 lc-rise">
          <h2 className="text-base font-black text-slate-900 mb-3">Entradas e saídas · {u.nome}</h2>
          {dash.movimentos.length === 0 && <p className="text-sm text-slate-500">Nenhuma movimentação ainda.</p>}
          <ol className="relative border-l-2 border-slate-200 ml-3 space-y-3">
            {dash.movimentos.map((m) => (
              <li key={m.id} className="ml-5">
                <span className={`absolute -left-[13px] w-6 h-6 rounded-full grid place-items-center ${m.tipo === 'ENTRADA' ? 'bg-emerald-500' : 'bg-sky-500'} text-white`}>{m.tipo === 'ENTRADA' ? <ArrowDownToLine className="w-3.5 h-3.5" /> : <ArrowUpFromLine className="w-3.5 h-3.5" />}</span>
                <div className="rounded-2xl border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className={`text-xs font-black ${m.tipo === 'ENTRADA' ? 'text-emerald-700' : 'text-sky-700'}`}>{m.tipo === 'ENTRADA' ? 'ENTRADA' : 'SAÍDA'}</b>
                    <span className="text-xs text-slate-500">{m.emFormatado} · {m.porNome}</span>
                    <span className="ml-auto text-xs font-black">{m.volumeIds.length} volume(s)</span>
                  </div>
                  <p className="text-xs text-slate-800 mt-1"><Truck className="inline w-3.5 h-3.5" /> <b>{m.placa}</b> · {m.motorista}{m.veiculo ? ` · ${m.veiculo}` : ''}{m.transportadora ? ` · ${m.transportadora}` : ''}{m.doca ? ` · ${m.doca}` : ''}</p>
                  <p className="text-xs text-slate-600">{m.tipo === 'ENTRADA' ? 'Veio de' : 'Destino'}: {m.origemDestino || '—'}</p>
                  {m.observacao && <p className="text-xs text-slate-600 italic">{m.observacao}</p>}
                  {m.fotos.length > 0 && <div className="flex flex-wrap gap-1.5 mt-2">{m.fotos.map((f) => <LcPhoto key={f} id={f} className="w-16 h-16" />)}</div>}
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* TRANSFERÊNCIAS */}
      {tab === 'transferencias' && (
        <div className="grid gap-4 xl:grid-cols-[1fr_380px] lc-rise">
          <section className="space-y-3">
            {dash.transferencias.length === 0 && <p className="rounded-3xl bg-white border border-slate-200 p-6 text-sm text-slate-500">Nenhuma transferência entre as unidades ainda.</p>}
            {dash.transferencias.map((t) => {
              const total = Math.max(1, Date.parse(t.previsaoChegadaIso) - Date.parse(t.saidaEmIso));
              const pct = t.status === 'EM_TRANSITO' ? Math.min(99, Math.round(((Date.now() - Date.parse(t.saidaEmIso)) / total) * 100)) : 100;
              const late = t.status === 'EM_TRANSITO' && Date.parse(t.previsaoChegadaIso) < Date.now();
              return (
                <article key={t.id} className="rounded-3xl bg-white border border-slate-200 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="font-mono text-sm text-[#B8860B]">{t.codigo}</b>
                    <span className="text-xs font-black">{lcUnit(t.origem).cidadeUf} → {lcUnit(t.destino).cidadeUf}</span>
                    <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${t.status === 'EM_TRANSITO' ? (late ? 'bg-red-100 text-red-700' : 'bg-violet-100 text-violet-800') : t.status === 'RECEBIDA' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>
                      {t.status === 'EM_TRANSITO' ? (late ? 'Atrasada' : 'Em trânsito') : t.status === 'RECEBIDA' ? 'Recebida' : 'Recebida com divergência'}
                    </span>
                    {t.status === 'EM_TRANSITO' && t.destino === unit && <button type="button" onClick={() => setReceber(t)} className="ml-auto px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-black inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Conferir chegada</button>}
                  </div>
                  <p className="text-xs text-slate-600 mt-1"><Truck className="inline w-3.5 h-3.5" /> {t.placa} · {t.motorista} · saiu {t.saidaEmFormatado} · previsão {new Date(t.previsaoChegadaIso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}{t.chegadaEmFormatado ? ` · chegou ${t.chegadaEmFormatado} (${t.recebidaPor})` : ''}</p>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden my-2"><div className={`h-full ${late ? 'bg-red-500' : 'bg-violet-500'} transition-all`} style={{ width: `${pct}%` }} /></div>
                  <div className="flex flex-wrap gap-1.5">
                    {t.volumes.map((v) => (
                      <button key={v.id} type="button" onClick={() => setVolumeId(v.id)} className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${t.faltas.includes(v.id) ? 'bg-red-50 border-red-200 text-red-700' : t.avariados.includes(v.id) ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-slate-50 border-slate-200 text-slate-700'}`}>{v.codigo} · {v.cliente}</button>
                    ))}
                  </div>
                  {(t.fotosSaida.length > 0 || t.fotosChegada.length > 0) && <div className="flex flex-wrap gap-1.5 mt-2">{[...t.fotosSaida, ...t.fotosChegada].map((f) => <LcPhoto key={f} id={f} className="w-14 h-14" />)}</div>}
                </article>
              );
            })}
          </section>
          <section className="rounded-3xl bg-slate-950 border border-slate-800 p-4 text-white h-fit">
            <h3 className="text-sm font-black mb-1">Rota GRU-SP ⇄ SSA-BA</h3>
            <TransferMap transfers={dash.transferencias} unit={unit} />
          </section>
        </div>
      )}

      {/* ALERTAS */}
      {tab === 'alertas' && (
        <section className="rounded-3xl bg-white border border-slate-200 p-4 lc-rise">
          <h2 className="text-base font-black text-slate-900 mb-3">Alertas · {u.nome}</h2>
          {dash.alertas.length === 0 ? (
            <p className="text-sm text-emerald-700 flex items-center gap-2"><CheckCircle2 className="w-5 h-5" /> Nenhum alerta. Galpão em dia.</p>
          ) : (
            <ul className="space-y-2">
              {dash.alertas.map((a, i) => (
                <li key={i}>
                  <button type="button" onClick={() => (a.volumeId ? setVolumeId(a.volumeId) : setTab('transferencias'))} className="w-full text-left rounded-2xl border border-red-200 bg-red-50/60 px-3 py-2.5 text-xs text-red-800 flex items-center gap-2 hover:bg-red-50">
                    <AlertTriangle className="w-4 h-4 shrink-0" /> <b className="uppercase text-[10px]">{a.tipo.replace(/_/g, ' ')}</b> {a.texto}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {modal === 'entrada' && <EntradaModal unit={unit} dash={dash} onClose={() => setModal('')} onDone={done} />}
      {modal === 'saida' && <SaidaModal unit={unit} dash={dash} preselected={sel} onClose={() => setModal('')} onDone={done} />}
      {modal === 'transferencia' && <TransferModal unit={unit} dash={dash} preselected={sel} onClose={() => setModal('')} onDone={done} />}
      {receber && <ReceberModal t={receber} onClose={() => setReceber(null)} onDone={done} />}
      {volumeId && <VolumeDrawer id={volumeId} onClose={() => setVolumeId('')} onChanged={() => void load()} />}
    </div>
  );
}
