// MONITORA 2XR: central do Monitoramento. Fila ao vivo, detalhe completo do frete,
// programação de chapa, munk e guindaste, lembretes e agenda. Mudanças aparecem no Painel TV e no Fretes Ativos.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlarmClock, AlertTriangle, Bell, CalendarClock, Check, ChevronRight, Construction, ExternalLink, FileWarning, Flame, HardHat, Loader2, MapPin, MessageCircle, Package, Phone, Radar, Search, Trash2, Truck, User, X,
} from 'lucide-react';
import type { Employee, MenuSection } from '../../types';
import { apiDownloadFreightAttachment, apiMonitoramentoAction, apiUploadFreightAttachment, getAuthHeaders } from '../../lib/serverApi';
import { prepareMobileUploadFile } from '../../lib/mobileFileHelper';
import { monStageLabel, monStageShort } from '../../lib/freightJourney';
import { FILA_ETAPAS, PROG_STATUS, PROG_STATUS_LABEL, PROG_TIPO_LABEL, PROG_TIPOS, progBadge, type FreightMonitora, type MonitoraAlert, type ProgItem, type ProgTipo, type Prioridade } from '../../lib/monitora2xr';
import { MonitoraBadges } from './MonitoraBadges';
import { CepAddressHelper } from '../ui/SmartFields';
import { EquipeFotos, MapaInteligente, RastreioMotorista, gpsFase, useMonitoraTracking, type MonitoraTracking } from './MonitoraMapa';

interface Row {
  id: string;
  protocol: string;
  situacaoMonitoramento: string;
  cliente: string;
  clienteContato: string;
  clienteTelefone?: string;
  origem: string;
  destino: string;
  enderecoColeta: string;
  enderecoEntrega: string;
  dataColetaIso: string;
  janelaColeta: string;
  entregaPrevistaIso: string;
  janelaEntrega: string;
  entregaComprovadaEm: string;
  tipoCarga: string;
  pesoKg: number;
  volumes: number;
  veiculoNecessario: string;
  motorista: string;
  motoristaTelefone: string;
  placa: string;
  placaCarreta: string;
  transportador: string;
  responsavel: string;
  responsavelId: string;
  comercial: string;
  orientacoes: string;
  ultimaLocalizacao: string;
  ultimaLocalizacaoEm: string;
  ocorrenciasAbertas: number;
  veiculoSituacao: string;
  viagemProtocolo: string;
  documentosPendentes: string[];
  valorContratadoCentavos: number;
  chegadaMonitoramentoIso?: string;
  documentosViagem?: { id: string; category: string; fileName: string; em: string }[];
  emissaoConcluida?: boolean;
  chegadaMonitoramentoEm?: string;
  chegadaExpedicaoEm?: string;
  monitora: FreightMonitora;
  alertas: MonitoraAlert[];
  historico: { em: string; por: string; texto: string }[];
  atualizadoEm: string;
  revision?: number;
}

async function req<T = any>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method: body === undefined ? 'GET' : 'POST', credentials: 'include', headers: getAuthHeaders(), body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Não foi possível concluir.');
  return j as T;
}

const go = (section: string, recordId?: string) => window.dispatchEvent(new CustomEvent('rodovar:workspace-navigate', { detail: { section, ...(recordId ? { recordId } : {}) } }));
const brDay = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—');
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Bahia', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '') : '');
const digits = (s: string) => s.replace(/\D/g, '');
const brl = (centavos: number) => (centavos > 0 ? (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '—');
const wa = (tel: string) => `https://wa.me/55${digits(tel).replace(/^55/, '')}`;
const toLocalInput = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const STAGE_TONE: Record<string, string> = {
  NOVO_PARA_CARREGAR: 'from-slate-500 to-slate-700',
  EM_DESLOCAMENTO_COLETA: 'from-sky-500 to-sky-700',
  NO_LOCAL_COLETA: 'from-indigo-500 to-indigo-700',
  AGUARDANDO_EMISSAO: 'from-violet-500 to-violet-700',
  CARREGADO_EM_TRANSPORTE: 'from-amber-500 to-orange-600',
  NO_LOCAL_ENTREGA: 'from-teal-500 to-teal-700',
  ENTREGUE: 'from-emerald-500 to-emerald-700',
};

export function Monitora2xrView({ currentUser }: { currentUser: Employee; onNavigate?: (s: MenuSection) => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState('');
  const [lastSync, setLastSync] = useState<number>(0);
  const [tick, setTick] = useState(0);
  const [etapa, setEtapa] = useState<string>('');
  const [q, setQ] = useState('');
  const [meus, setMeus] = useState(false);
  const [soAlerta, setSoAlerta] = useState(false);
  const [sel, setSel] = useState<string>('');
  const [aba, setAba] = useState<'fila' | 'agenda'>('fila');
  const version = useRef('');
  const changed = useRef<Set<string>>(new Set());

  const load = async (force = false) => {
    try {
      const r = await req<{ unchanged?: boolean; version: string; fretes?: Row[] }>(`/api/monitora2xr${!force && version.current ? `?versao=${encodeURIComponent(version.current)}` : ''}`);
      setLastSync(Date.now());
      setErr('');
      if (r.unchanged || !r.fretes) return;
      setRows((prev) => {
        const old = new Map((prev || []).map((x) => [x.id, x.atualizadoEm]));
        changed.current = new Set(prev ? r.fretes!.filter((f) => old.get(f.id) !== f.atualizadoEm).map((f) => f.id) : []);
        return r.fretes!;
      });
      version.current = r.version;
    } catch (e: any) {
      setErr(e.message);
    }
  };
  useEffect(() => {
    void load(true);
    const poll = window.setInterval(() => document.visibilityState === 'visible' && void load(), 8000);
    const clock = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(clock);
    };
  }, []);

  const lista = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (rows || [])
      .filter((r) => (!etapa || r.situacaoMonitoramento === etapa) && (!meus || r.responsavelId === currentUser.id) && (!soAlerta || r.alertas.length))
      .filter((r) => !t || [r.protocol, r.cliente, r.motorista, r.placa, r.origem, r.destino, r.viagemProtocolo].some((v) => String(v || '').toLowerCase().includes(t)))
      .sort((a, b) => String(b.chegadaMonitoramentoIso || '').localeCompare(String(a.chegadaMonitoramentoIso || '')));
  }, [rows, etapa, q, meus, soAlerta, currentUser.id]);

  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of rows || []) m[r.situacaoMonitoramento] = (m[r.situacaoMonitoramento] || 0) + 1;
    return m;
  }, [rows]);

  const agenda = useMemo(() => {
    const now = Date.now();
    const items: { at: number; tipo: ProgTipo | 'lembrete'; row: Row; texto: string; status: string; late: boolean }[] = [];
    for (const r of rows || []) {
      for (const tipo of PROG_TIPOS) {
        const it = r.monitora[tipo];
        if (it && it.status !== 'CONCLUIDO' && it.status !== 'CANCELADO') {
          const at = it.quandoIso ? Date.parse(it.quandoIso) : now;
          items.push({ at, tipo, row: r, texto: `${PROG_TIPO_LABEL[tipo]} na ${it.local === 'COLETA' ? 'coleta' : 'entrega'}${it.quantidade ? ` · ${it.quantidade}x` : ''}${it.fornecedor ? ` · ${it.fornecedor}` : ''}`, status: PROG_STATUS_LABEL[it.status], late: at < now });
        }
      }
      for (const l of r.monitora.lembretes || []) if (!l.feito) items.push({ at: Date.parse(l.quandoIso), tipo: 'lembrete', row: r, texto: l.texto, status: 'Lembrete', late: Date.parse(l.quandoIso) < now });
    }
    return items.sort((a, b) => a.at - b.at);
  }, [rows, tick > -1 && Math.floor(tick / 30)]);

  const kpi = {
    total: (rows || []).filter((r) => r.situacaoMonitoramento !== 'ENTREGUE').length,
    alertas: (rows || []).filter((r) => r.alertas.some((a) => a.severity === 'alta')).length,
    chapa: (rows || []).filter((r) => r.monitora.chapa && !['CONCLUIDO', 'CANCELADO'].includes(r.monitora.chapa.status)).length,
    munk: (rows || []).filter((r) => (['munk', 'guindaste'] as const).some((t) => r.monitora[t] && !['CONCLUIDO', 'CANCELADO'].includes(r.monitora[t]!.status))).length,
    lembretes: agenda.filter((a) => a.tipo === 'lembrete' && a.late).length,
  };
  const selected = rows?.find((r) => r.id === sel) || null;
  // Mapa e GPS do frete selecionado (refaz o mapa quando muda a programação de chapa/munk ou a etapa)
  const track = useMonitoraTracking(selected?.id || null, selected ? JSON.stringify([selected.monitora.chapa?.status, selected.monitora.chapa?.local, selected.monitora.munk?.status, selected.monitora.munk?.local, selected.monitora.guindaste?.status, selected.monitora.guindaste?.local, selected.situacaoMonitoramento]) : '');
  const secs = lastSync ? Math.max(0, Math.round((Date.now() - lastSync) / 1000)) : 0;

  return (
    <div className="-m-2 sm:m-0 rounded-none sm:rounded-3xl bg-[#070B10] text-slate-100 min-h-[calc(100dvh-120px)] overflow-hidden shadow-2xl">
      {/* Cabeçalho */}
      <div style={{ ["--frame-glow" as string]: "rgba(56,189,248,.18)" }} className="rv-photo-frame rv-frame-truck relative px-4 sm:px-6 pt-5 pb-4 pr-16 sm:pr-40 xl:pr-52 bg-[radial-gradient(circle_at_12%_0%,rgba(255,212,0,0.16),transparent_40%),radial-gradient(circle_at_90%_120%,rgba(56,189,248,0.12),transparent_45%)] border-b border-white/10">
        <div className="flex flex-wrap items-center gap-4">
          <div className="relative w-12 h-12 rounded-2xl bg-[#FFD400] text-[#070B10] flex items-center justify-center shadow-[0_0_30px_rgba(255,212,0,0.35)]">
            <Radar className="w-7 h-7" />
            <span className="absolute inset-0 rounded-2xl animate-ping bg-[#FFD400]/30" />
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight leading-none">MONITORA <span className="text-[#FFD400]">2XR</span></h1>
            <p className="mt-1 text-[11px] text-slate-400 flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${err ? 'bg-red-500' : 'bg-emerald-400 animate-pulse'}`} />
              {err ? 'Sem conexão — tentando de novo' : `Ao vivo · atualizado há ${secs}s · Painel TV e Fretes Ativos sincronizados`}
            </p>
          </div>
          <div className="flex gap-1 ml-auto bg-white/5 rounded-xl p-1 border border-white/10">
            {(['fila', 'agenda'] as const).map((a) => (
              <button key={a} onClick={() => setAba(a)} className={`px-3 py-1.5 rounded-lg text-xs font-black ${aba === a ? 'bg-[#FFD400] text-[#070B10]' : 'text-slate-300 hover:bg-white/10'}`}>
                {a === 'fila' ? 'Fila ao vivo' : `Agenda (${agenda.length})`}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-5 gap-2">
          {[
            { l: 'Em operação', v: kpi.total, i: Truck, c: 'text-white', on: () => { setSoAlerta(false); setEtapa(''); } },
            { l: 'Com alerta grave', v: kpi.alertas, i: AlertTriangle, c: 'text-red-400', on: () => setSoAlerta((x) => !x) },
            { l: 'Chapa programado', v: kpi.chapa, i: HardHat, c: 'text-[#FFD400]', on: () => setAba('agenda') },
            { l: 'Munk / guindaste', v: kpi.munk, i: Construction, c: 'text-sky-300', on: () => setAba('agenda') },
            { l: 'Lembretes vencidos', v: kpi.lembretes, i: AlarmClock, c: 'text-orange-300', on: () => setAba('agenda') },
          ].map((k) => (
            <button key={k.l} onClick={k.on} className="text-left rounded-2xl bg-white/[0.04] border border-white/10 hover:border-white/25 p-3 transition">
              <k.i className={`w-4 h-4 ${k.c}`} />
              <div className={`mt-1 text-2xl font-black tabular-nums ${k.c}`}>{k.v}</div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{k.l}</div>
            </button>
          ))}
        </div>
      </div>

      {aba === 'fila' ? (
        <>
          {/* Etapas da fila */}
          <div className="px-4 sm:px-6 py-3 flex gap-2 overflow-x-auto border-b border-white/10">
            <button onClick={() => setEtapa('')} className={`shrink-0 px-3 py-2 rounded-xl text-xs font-black border ${!etapa ? 'bg-white text-[#070B10] border-white' : 'border-white/15 text-slate-300'}`}>Todos · {rows?.length || 0}</button>
            {FILA_ETAPAS.map((s, i) => (
              <button key={s} onClick={() => setEtapa((x) => (x === s ? '' : s))} className={`shrink-0 flex items-center gap-2 pl-1 pr-3 py-1 rounded-xl text-xs font-black border transition ${etapa === s ? 'border-[#FFD400] bg-[#FFD400]/10 text-[#FFD400]' : 'border-white/10 text-slate-300 hover:border-white/25'}`}>
                <span className={`w-7 h-7 rounded-lg bg-gradient-to-br ${STAGE_TONE[s]} text-white flex items-center justify-center tabular-nums`}>{counts[s] || 0}</span>
                {monStageShort(s)}
                {i < FILA_ETAPAS.length - 1 && <ChevronRight className="w-3 h-3 text-slate-600" />}
              </button>
            ))}
          </div>
          <div className="px-4 sm:px-6 py-3 flex flex-wrap gap-2 items-center">
            <div className="flex items-center gap-2 flex-1 min-w-[220px] bg-white/5 border border-white/10 rounded-xl px-3">
              <Search className="w-4 h-4 text-slate-500" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Protocolo, cliente, motorista, placa, cidade…" className="w-full bg-transparent py-2 text-sm outline-none placeholder:text-slate-500" />
            </div>
            <button onClick={() => setMeus((x) => !x)} className={`px-3 py-2 rounded-xl text-xs font-black border ${meus ? 'bg-[#FFD400] text-[#070B10] border-[#FFD400]' : 'border-white/15 text-slate-300'}`}>Só os meus</button>
            <button onClick={() => setSoAlerta((x) => !x)} className={`px-3 py-2 rounded-xl text-xs font-black border ${soAlerta ? 'bg-red-500 text-white border-red-500' : 'border-white/15 text-slate-300'}`}>Só com alerta</button>
          </div>

          <div className="px-4 sm:px-6 pb-6 grid xl:grid-cols-[minmax(0,1fr)_440px] gap-4">
            <div className="space-y-2 min-w-0">
              {selected && (
                <div className="hidden xl:block rounded-3xl border border-white/10 bg-white/[0.02] p-3 mb-2">
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-9 h-9 rounded-xl bg-[#FFD400] text-[#070B10] grid place-items-center"><MapPin className="w-5 h-5" /></div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-black uppercase tracking-widest text-slate-400">Mapa inteligente</div>
                      <div className="text-sm font-black text-white truncate">{selected.protocol} · {selected.origem} → {selected.destino}</div>
                    </div>
                  </div>
                  <MapaInteligente track={track} protocolo={selected.protocol} motorista={selected.motorista} />
                </div>
              )}
              {!rows ? (
                <div className="py-16 text-center text-slate-500"><Loader2 className="w-6 h-6 animate-spin mx-auto" /></div>
              ) : !lista.length ? (
                <div className="py-16 text-center text-slate-500 text-sm font-bold">Nenhum frete nesta visão.</div>
              ) : (
                lista.map((r) => <QueueCard key={r.id} r={r} active={sel === r.id} pulse={changed.current.has(r.id)} onClick={() => setSel(r.id)} />)
              )}
            </div>
            <div className="hidden xl:block">
              <div className="sticky top-3">{selected ? <Detail r={selected} track={track} onChanged={() => void load(true)} onClose={() => setSel('')} /> : <EmptyDetail />}</div>
            </div>
          </div>
          {selected && (
            <div className="xl:hidden fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-end overflow-hidden" onClick={() => setSel('')}>
              <div className="w-full max-h-[92dvh] overflow-y-auto overscroll-contain" onClick={(e) => e.stopPropagation()}>
                <Detail r={selected} track={track} mapaNoDetalhe onChanged={() => void load(true)} onClose={() => setSel('')} />
              </div>
            </div>
          )}
        </>
      ) : (
        <AgendaView items={agenda} onOpen={(id) => { setSel(id); setAba('fila'); }} />
      )}
    </div>
  );
}

function QueueCard({ r, active, pulse, onClick }: { r: Row; active: boolean; pulse: boolean; onClick: () => void }) {
  const grave = r.alertas.some((a) => a.severity === 'alta');
  return (
    <button onClick={onClick} className={`w-full text-left rounded-2xl border p-3 transition flex gap-3 items-stretch ${active ? 'border-[#FFD400] bg-[#FFD400]/[0.06]' : grave ? 'border-red-500/40 bg-red-500/[0.05] hover:border-red-400/70' : 'border-white/10 bg-white/[0.03] hover:border-white/25'} ${pulse ? 'ring-2 ring-[#FFD400]/60' : ''}`}>
      <span className={`w-1.5 rounded-full bg-gradient-to-b ${STAGE_TONE[r.situacaoMonitoramento] || 'from-slate-600 to-slate-800'}`} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-black text-white tracking-wide">{r.protocol}</span>
          {r.viagemProtocolo && <span className="text-[10px] font-black text-[#FFD400]">🔗 {r.viagemProtocolo}</span>}
          <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded-md bg-white/10 text-slate-200">{monStageShort(r.situacaoMonitoramento)}</span>
          <MonitoraBadges monitora={r.monitora} className="!ml-0" />
        </div>
        <div className="mt-1 text-sm font-bold text-slate-200 truncate">{r.cliente}</div>
        <div className="mt-0.5 text-[11px] text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5">
          <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{r.origem} → {r.destino}</span>
          <span className="flex items-center gap-1"><User className="w-3 h-3" />{r.motorista || 'sem motorista'}</span>
          {r.placa && <span className="font-mono font-bold text-slate-300">{r.placa}</span>}
          <span>Entrega {brDay(r.entregaPrevistaIso)}</span>
        </div>
        <div className="mt-0.5 text-[11px] text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5">
          <span className="font-bold text-emerald-300">{brl(r.valorContratadoCentavos)}</span>
          {r.chegadaExpedicaoEm && <span title="Chegou na Expedição">📥 Expedição {r.chegadaExpedicaoEm}</span>}
          {r.chegadaMonitoramentoEm && <span className="font-bold text-sky-300" title="Chegou no Monitoramento">🛰 Monitoramento {r.chegadaMonitoramentoEm}</span>}
          {(r.monitora.chapa?.fornecedor || r.monitora.munk?.fornecedor || r.monitora.guindaste?.fornecedor) && (
            <span className="flex items-center gap-1"><HardHat className="w-3 h-3" />{r.monitora.chapa?.fornecedor || r.monitora.munk?.fornecedor || r.monitora.guindaste?.fornecedor}</span>
          )}
        </div>
        {!!r.alertas.length && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {r.alertas.slice(0, 3).map((a, i) => (
              <span key={i} className={`text-[10px] font-black px-1.5 py-0.5 rounded-md ${a.severity === 'alta' ? 'bg-red-500/20 text-red-300' : 'bg-orange-500/15 text-orange-300'}`}>{a.label}</span>
            ))}
            {r.alertas.length > 3 && <span className="text-[10px] font-black text-slate-500">+{r.alertas.length - 3}</span>}
          </div>
        )}
      </div>
      <div className="hidden sm:flex flex-col items-end justify-between text-right shrink-0">
        {r.monitora.prioridade === 'URGENTE' && <Flame className="w-4 h-4 text-red-400" />}
        <span className="text-[10px] text-slate-500 max-w-[150px] truncate">{r.ultimaLocalizacao || 'sem posição'}</span>
        <span className="text-[10px] text-slate-600">{r.responsavel}</span>
      </div>
    </button>
  );
}

function EmptyDetail() {
  return (
    <div className="rounded-3xl border border-dashed border-white/15 p-10 text-center">
      <Radar className="w-10 h-10 mx-auto text-slate-600" />
      <p className="mt-3 text-sm font-bold text-slate-400">Escolha um frete na fila</p>
      <p className="text-xs text-slate-600">Tudo do frete, chapa, munk, guindaste e lembretes aparecem aqui.</p>
    </div>
  );
}

function Info({ icon: Icon, label, children }: { icon: any; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5">
      <Icon className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
      <div className="min-w-0">
        <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">{label}</div>
        <div className="text-sm text-slate-200 break-words">{children}</div>
      </div>
    </div>
  );
}

function Detail({ r, track, mapaNoDetalhe, onChanged, onClose }: { r: Row; track: MonitoraTracking; mapaNoDetalhe?: boolean; onChanged: () => void; onClose: () => void }) {
  const aoVivo = gpsFase(track.gps) === 'AO_VIVO';
  const setPrio = async (p: Prioridade) => {
    try {
      await req(`/api/monitora2xr/${r.id}/prioridade`, { prioridade: p });
      onChanged();
    } catch (e: any) {
      alert(e.message);
    }
  };
  return (
    <div className="rounded-t-3xl xl:rounded-3xl bg-[#0E141B] border border-white/10 overflow-hidden">
      {/* Capa do frete: preto e amarelo RODOVAR, com a etapa em destaque */}
      <div className="m2x-capa relative overflow-hidden">
        <img src="/assets/banner-rodovar-truck.jpg" alt="" aria-hidden="true" className="absolute inset-0 w-full h-full object-cover opacity-40" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#070B10] via-[#070B10]/90 to-[#070B10]/35" />
        <div className="m2x-capa-faixas" aria-hidden="true" />
        <div className="m2x-capa-estrada" aria-hidden="true" />
        <div className="relative p-4 pb-5">
          <button onClick={onClose} className="absolute top-3 right-3 p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white" aria-label="Fechar"><X className="w-4 h-4" /></button>
          <div className="flex items-center gap-2 pr-10">
            <span className="text-[11px] font-black tracking-[0.25em] text-[#FFD400]">RODOVAR</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wide text-white bg-gradient-to-r ${STAGE_TONE[r.situacaoMonitoramento] || 'from-slate-600 to-slate-800'} shadow`}>{monStageLabel(r.situacaoMonitoramento)}</span>
          </div>
          <div className="mt-1.5 text-2xl font-black text-white tracking-tight">{r.protocol}</div>
          <div className="text-sm font-bold text-white/90 truncate">{r.cliente}</div>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] font-bold text-slate-300 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-[#FFD400] shrink-0" />
            <span className="truncate">{r.origem} <span className="text-[#FFD400]">→</span> {r.destino}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {(['NORMAL', 'ALTA', 'URGENTE'] as Prioridade[]).map((p) => (
              <button key={p} onClick={() => void setPrio(p)} className={`px-2 py-1 rounded-lg text-[10px] font-black ${(r.monitora.prioridade || 'NORMAL') === p ? 'bg-[#FFD400] text-[#070B10]' : 'bg-white/10 text-white/80 hover:bg-white/20'}`}>
                {p === 'URGENTE' ? '🔥 Urgente' : p === 'ALTA' ? 'Alta' : 'Normal'}
              </button>
            ))}
            <button onClick={() => go('fretes_ativos', r.id)} className="ml-auto px-2 py-1 rounded-lg text-[10px] font-black bg-white/10 hover:bg-white/20 text-white flex items-center gap-1"><ExternalLink className="w-3 h-3" /> Abrir no Fretes Ativos</button>
          </div>
          {!!track.mapa?.equipe.length && (
            <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between gap-3">
              <div className="text-[10px] font-black uppercase tracking-widest text-[#FFD400]/80 leading-tight">Equipe<br />do frete</div>
              <EquipeFotos equipe={track.mapa.equipe} aoVivo={aoVivo} />
            </div>
          )}
        </div>
      </div>

      <div className="p-4 space-y-4">
        {!!r.alertas.length && (
          <div className="space-y-1">
            {r.alertas.map((a, i) => (
              <div key={i} className={`flex items-center gap-2 text-xs font-bold rounded-xl px-3 py-2 ${a.severity === 'alta' ? 'bg-red-500/15 text-red-300' : 'bg-orange-500/10 text-orange-300'}`}><AlertTriangle className="w-3.5 h-3.5" /> {a.label}</div>
            ))}
          </div>
        )}

        {(() => {
          const tel = r.clienteTelefone || '';
          const aguardando = r.situacaoMonitoramento === 'NOVO_PARA_CARREGAR';
          const ok = !!(r.clienteContato || tel);
          return (
            <div className={`rounded-2xl border p-3 ${ok ? (aguardando ? 'border-emerald-400/40 bg-emerald-500/10' : 'border-white/10 bg-white/[0.03]') : 'border-amber-400/40 bg-amber-500/10'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Contato do cliente</div>
                {aguardando && <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${ok ? 'bg-emerald-500 text-white' : 'bg-amber-400 text-slate-950'}`}>{ok ? 'Contato OK para a coleta' : 'Falta o contato do cliente'}</span>}
              </div>
              <div className="mt-1 text-sm font-bold text-white truncate">{r.clienteContato || (ok ? r.cliente : 'Não informado no frete')}</div>
              {tel && !digits(r.clienteContato || '').includes(digits(tel)) && <div className="text-xs text-slate-400">{tel}</div>}
              {tel && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <a href={`tel:${digits(tel)}`} className="flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-xs font-black hover:bg-white/10"><Phone className="w-3.5 h-3.5" /> Ligar cliente</a>
                  <a href={wa(tel)} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-black hover:bg-emerald-500/25"><MessageCircle className="w-3.5 h-3.5" /> WhatsApp</a>
                </div>
              )}
            </div>
          );
        })()}

        {mapaNoDetalhe && <div><MapaInteligente compacto track={track} protocolo={r.protocol} motorista={r.motorista} /></div>}
        <RastreioMotorista track={track} protocolo={r.protocol} motorista={r.motorista} telefone={r.motoristaTelefone} />

        <div className="rounded-2xl border border-sky-400/25 bg-sky-500/[0.06] p-3">
          <div className="text-[10px] font-black uppercase tracking-wider text-sky-300">Contato do motorista</div>
          <div className="mt-1 text-sm font-bold text-white truncate">{r.motorista || 'Motorista não informado'}</div>
          {r.motoristaTelefone && <div className="text-xs text-slate-400">{r.motoristaTelefone}</div>}
          {r.motoristaTelefone && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <a href={`tel:${digits(r.motoristaTelefone)}`} className="flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-xs font-black hover:bg-white/10"><Phone className="w-3.5 h-3.5" /> Ligar motorista</a>
              <a href={wa(r.motoristaTelefone)} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-black hover:bg-emerald-500/25"><MessageCircle className="w-3.5 h-3.5" /> WhatsApp</a>
            </div>
          )}
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <Info icon={User} label="Transportador">{r.transportador || '—'}</Info>
          <Info icon={Truck} label="Veículo">{[r.placa, r.placaCarreta].filter(Boolean).join(' + ') || '—'}<div className="text-xs text-slate-400">{[r.veiculoNecessario, r.transportador].filter(Boolean).join(' · ')}</div></Info>
          <Info icon={MapPin} label={`Coleta · ${brDay(r.dataColetaIso)} ${r.janelaColeta}`}>{r.origem}<div className="text-xs text-slate-400">{r.enderecoColeta}</div></Info>
          <Info icon={MapPin} label={`Entrega · ${brDay(r.entregaPrevistaIso)} ${r.janelaEntrega}`}>{r.destino}<div className="text-xs text-slate-400">{r.enderecoEntrega}</div></Info>
          <Info icon={Package} label="Carga">{r.tipoCarga || '—'}<div className="text-xs text-slate-400">{r.pesoKg ? `${r.pesoKg.toLocaleString('pt-BR')} kg` : ''}{r.volumes ? ` · ${r.volumes} vol.` : ''}</div></Info>
          <Info icon={Radar} label="Última posição">{r.ultimaLocalizacao || '—'}<div className="text-xs text-slate-400">{r.ultimaLocalizacaoEm}</div></Info>
        </div>
        {!!r.documentosPendentes.length && <div className="flex items-center gap-2 text-xs font-bold rounded-xl px-3 py-2 bg-violet-500/15 text-violet-300"><FileWarning className="w-4 h-4" /> Aguardando: {r.documentosPendentes.join(', ')}</div>}
        {r.orientacoes && <div className="text-xs text-slate-400 bg-white/[0.03] rounded-xl p-3 border border-white/5"><b className="text-slate-300">Orientações:</b> {r.orientacoes}</div>}

        {r.emissaoConcluida && <DocsViagem r={r} onChanged={onChanged} />}

        <StageChanger key={`s-${r.id}-${r.situacaoMonitoramento}`} r={r} onChanged={onChanged} gpsTexto={aoVivo && track.gps?.ultima ? [track.gps.ultima.endereco, [track.gps.ultima.cidade, track.gps.ultima.uf].filter(Boolean).join('/')].filter(Boolean).join(' · ') : ''} />

        <DevolverExpedicao key={`d-${r.id}`} r={r} onChanged={onChanged} />

        <ProgCard key={`c-${r.id}`} freightId={r.id} tipo="chapa" item={r.monitora.chapa} onChanged={onChanged} />
        <ProgCard key={`m-${r.id}`} freightId={r.id} tipo="munk" item={r.monitora.munk} onChanged={onChanged} />
        <ProgCard key={`g-${r.id}`} freightId={r.id} tipo="guindaste" item={r.monitora.guindaste} onChanged={onChanged} />
        <Lembretes key={`l-${r.id}`} r={r} onChanged={onChanged} />

        {!!r.historico.length && (
          <div>
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-2">Últimos registros</div>
            <ol className="space-y-2 border-l border-white/10 ml-1">
              {r.historico.map((h, i) => (
                <li key={i} className="ml-3 relative">
                  <span className="absolute -left-[15px] top-1.5 w-1.5 h-1.5 rounded-full bg-[#FFD400]" />
                  <div className="text-xs text-slate-300">{h.texto}</div>
                  <div className="text-[10px] text-slate-600">{h.em} · {h.por}</div>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}

/** Documentos emitidos pela Emissão: baixar e confirmar que foram enviados ao motorista. */
function DocsViagem({ r, onChanged }: { r: Row; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const enviado = r.monitora.docsEnviadosMotoristaEm;
  const confirmar = async () => {
    setBusy(true);
    setErr('');
    try {
      await req(`/api/monitora2xr/${r.id}/docs-enviados`, {});
      onChanged();
    } catch (e: any) {
      setErr(e.message || 'Falha ao confirmar.');
    } finally {
      setBusy(false);
    }
  };
  const docs = r.documentosViagem || [];
  return (
    <div className={`rounded-2xl border p-3 space-y-2 ${enviado ? 'border-emerald-400/40 bg-emerald-500/10' : 'border-violet-400/40 bg-violet-500/10'}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] font-black uppercase tracking-wider text-violet-200">Documentos da viagem (Emissão concluída)</div>
        {enviado && <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500 text-white">Enviado ao motorista</span>}
      </div>
      {docs.length ? (
        <div className="flex flex-wrap gap-1.5">
          {docs.map((d) => (
            <button key={d.id} type="button" onClick={() => void apiDownloadFreightAttachment(r.id, d.id, d.fileName)} className="text-[11px] font-black px-2.5 py-1 rounded-lg bg-white/10 border border-white/15 text-white hover:bg-white/20">
              ⬇ {d.category === 'MDFE' ? 'MDF-e' : d.category === 'CTE' ? 'CT-e' : d.category === 'RPA' ? 'RPA' : 'CIOT'} · {d.fileName}
            </button>
          ))}
        </div>
      ) : (
        <div className="text-[11px] text-slate-300">A Emissão registrou os números, mas não anexou os arquivos.</div>
      )}
      {enviado ? (
        <div className="text-[11px] text-emerald-200">Enviado em {enviado} por {r.monitora.docsEnviadosMotoristaPor}.</div>
      ) : (
        <button type="button" disabled={busy} onClick={() => void confirmar()} className="w-full py-2 rounded-xl bg-violet-500 text-white text-xs font-black hover:brightness-110 disabled:opacity-50">
          {busy ? 'Salvando...' : 'Confirmar: documentos enviados ao motorista'}
        </button>
      )}
      {err && <div className="text-[11px] font-bold text-red-300">{err}</div>}
    </div>
  );
}

/** Mudar a etapa do frete direto daqui (mesma regra do Fretes Ativos, com registro no histórico). */
/** Cadastro errado (motorista, placa, PIX…): devolve à Expedição com o motivo. Ela corrige e o frete volta para esta mesma etapa. */
const DEVOLVE_ETAPAS = new Set(['NOVO_PARA_CARREGAR', 'EM_DESLOCAMENTO_COLETA', 'NO_LOCAL_COLETA', 'AGUARDANDO_EMISSAO']);
function DevolverExpedicao({ r, onChanged }: { r: Row; onChanged: () => void }) {
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState('');
  if (!DEVOLVE_ETAPAS.has(r.situacaoMonitoramento)) return null;
  const devolver = async () => {
    setBusy(true);
    setErro('');
    try {
      const res = await apiMonitoramentoAction(r.id, { action: 'DEVOLVER_EXPEDICAO', motivo: motivo.trim(), baseRevision: r.revision });
      if (!res.ok) throw new Error(res.error || 'Não foi possível devolver.');
      setAberto(false);
      setMotivo('');
      onChanged();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível devolver.');
    } finally {
      setBusy(false);
    }
  };
  if (!aberto)
    return (
      <button type="button" onClick={() => setAberto(true)} className="w-full rounded-2xl border border-red-500/30 bg-red-500/[0.07] hover:bg-red-500/15 px-3 py-2 text-left">
        <div className="text-[11px] font-black text-red-300">↩ Cadastro errado? Devolver à Expedição</div>
        <div className="text-[10.5px] text-slate-400">A Expedição corrige e o frete volta para esta etapa ({monStageShort(r.situacaoMonitoramento)}).</div>
      </button>
    );
  return (
    <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-3 space-y-2">
      <div className="text-[11px] font-black uppercase tracking-wide text-red-300">Devolver à Expedição para correção</div>
      <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} placeholder="O que está errado? Ex.: placa da carreta diferente do documento, PIX do motorista errado…" className="w-full px-2.5 py-2 rounded-lg bg-black/30 border border-white/10 text-xs text-white outline-none focus:border-red-400" />
      <p className="text-[10.5px] text-slate-400">Depois da correção você recebe aviso no sino, confere os dados e anexa os documentos.</p>
      {erro && <p className="text-[11px] font-bold text-red-300">{erro}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={() => setAberto(false)} className="ml-auto px-3 py-1.5 rounded-lg text-[11px] font-black text-slate-400">Cancelar</button>
        <button type="button" disabled={busy || motivo.trim().length < 5} onClick={() => void devolver()} className="px-4 py-1.5 rounded-lg bg-red-500 text-white text-[11px] font-black disabled:opacity-40">{busy ? 'Devolvendo…' : 'Devolver à Expedição'}</button>
      </div>
    </div>
  );
}

function StageChanger({ r, onChanged, gpsTexto }: { r: Row; onChanged: () => void; gpsTexto?: string }) {
  const idx = FILA_ETAPAS.indexOf(r.situacaoMonitoramento as any);
  const next = idx >= 0 && idx < FILA_ETAPAS.length - 1 ? FILA_ETAPAS[idx + 1] : '';
  const [target, setTarget] = useState<string>(next || r.situacaoMonitoramento);
  const [local, setLocal] = useState('');
  const [obs, setObs] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [endereco, setEndereco] = useState('');
  const [nfs, setNfs] = useState('');
  const [nfFiles, setNfFiles] = useState<File[]>([]);
  // Notas já anexadas numa tentativa anterior e a versão do frete depois delas
  const [nfJaAnexada, setNfJaAnexada] = useState<{ revision: number } | null>(null);
  const precisaEndereco = FILA_ETAPAS.indexOf(target as any) >= 3 && String(r.enderecoEntrega || '').trim().length < 10;
  const vaiParaEmissao = target === 'AGUARDANDO_EMISSAO';
  const submit = async () => {
    if (!target || target === r.situacaoMonitoramento) return setMsg({ ok: false, text: 'Escolha uma etapa diferente da atual.' });
    if (precisaEndereco && endereco.trim().length < 10) return setMsg({ ok: false, text: 'Informe o endereço detalhado de entrega (rua, número, bairro, cidade).' });
    if (vaiParaEmissao && !nfFiles.length && !nfJaAnexada) return setMsg({ ok: false, text: 'Anexe a nota fiscal recebida do motorista (foto ou PDF) para a Emissão fazer os documentos.' });
    setBusy(true);
    setMsg(null);
    try {
      // Cada anexo aumenta a versão do frete no servidor: a mudança de etapa
      // precisa ir com a versão devolvida pelo último anexo, não a da lista.
      let revision = Math.max(Number(r.revision) || 0, nfJaAnexada?.revision ?? 0);
      for (const file of nfFiles) {
        const prepared = await prepareMobileUploadFile(file, { maxBytes: 10 * 1024 * 1024 });
        const up = await apiUploadFreightAttachment(r.id, { category: 'NOTA_FISCAL', fileName: prepared.fileName, label: `Nota fiscal — ${prepared.fileName}`, dataUrl: prepared.dataUrl, conferido: true });
        if (!up.ok) throw new Error(up.error || `Não foi possível anexar ${file.name}.`);
        if (typeof up.freight?.revision === 'number') revision = up.freight.revision;
      }
      // Já anexadas: se a mudança de etapa falhar, a nova tentativa não anexa de novo.
      if (nfFiles.length) setNfJaAnexada({ revision });
      setNfFiles([]);
      const res = await apiMonitoramentoAction(r.id, {
        action: 'AVANCAR_ETAPA',
        targetStage: target as any,
        ultimaLocalizacaoInformada: local.trim() || gpsTexto || undefined,
        enderecoEntrega: endereco.trim() || undefined,
        notasFiscais: vaiParaEmissao ? nfs.trim() || undefined : undefined,
        observacoes: obs.trim() || undefined,
        baseRevision: revision,
        idempotencyKey: `m2xr-${r.id}-${target}-${Date.now()}`,
      });
      if (!res.ok) throw new Error(res.error || 'Não foi possível mudar a etapa.');
      setMsg({ ok: true, text: vaiParaEmissao ? 'Enviado para a Emissão de Documentos. A Emissão já foi avisada.' : `Etapa alterada para "${monStageLabel(target)}".` });
      setLocal('');
      setObs('');
      setNfJaAnexada(null);
      onChanged();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-2xl border border-[#FFD400]/30 bg-[#FFD400]/[0.06] p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] font-black uppercase tracking-wider text-[#FFD400]">Mudar etapa do frete</div>
        <span className="text-[10px] text-slate-400">Atual: {monStageShort(r.situacaoMonitoramento)}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {FILA_ETAPAS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setTarget(s)}
            disabled={s !== next}
            title={s === next ? 'Próxima etapa' : s === r.situacaoMonitoramento ? 'Etapa atual' : 'Não é permitido pular etapa'}
            className={`px-2 py-1 rounded-lg text-[10px] font-black border transition ${
              s !== next
                ? 'border-white/10 text-slate-500 cursor-not-allowed opacity-60'
                : target === s
                ? 'bg-[#FFD400] text-slate-950 border-[#FFD400]'
                : 'border-white/15 text-slate-200 hover:bg-white/10'
            }`}
          >
            {monStageShort(s)}
          </button>
        ))}
      </div>
      {precisaEndereco && (
        <input value={endereco} onChange={(e) => setEndereco(e.target.value)} maxLength={240} placeholder="Endereço detalhado de entrega (obrigatório para seguir)" className="w-full rounded-xl bg-amber-500/10 border border-amber-400/40 px-3 py-2 text-base sm:text-xs text-white placeholder:text-amber-200/70 outline-none focus:border-[#FFD400]/60" />
      )}
      {precisaEndereco && <CepAddressHelper escuro onAddress={(e) => setEndereco(e)} />}
      {vaiParaEmissao && (
        <div className="rounded-xl border border-violet-400/40 bg-violet-500/10 p-2.5 space-y-2">
          <div className="text-[10px] font-black uppercase tracking-wider text-violet-200">Nota fiscal para a Emissão (obrigatório)</div>
          <label className="flex items-center justify-center gap-1.5 w-full rounded-lg border border-dashed border-violet-300/60 px-2 py-2 text-xs font-black text-white cursor-pointer hover:bg-white/5">
            📎 {nfFiles.length ? `${nfFiles.length} arquivo(s) — trocar` : 'Anexar nota fiscal (foto ou PDF)'}
            <input type="file" multiple accept="application/pdf,image/*" className="hidden" onChange={(e) => { setNfFiles(Array.from(e.target.files || []).slice(0, 10)); e.target.value = ''; }} />
          </label>
          {nfFiles.length > 0 && <div className="text-[11px] text-violet-100">{nfFiles.map((f) => f.name).join(', ')}</div>}
          {nfJaAnexada && !nfFiles.length && <div className="text-[11px] text-emerald-200">Nota fiscal já anexada ao frete. É só aplicar de novo.</div>}
          <input value={nfs} onChange={(e) => setNfs(e.target.value)} maxLength={300} placeholder="Números das notas (opcional)" className="w-full rounded-xl bg-white/5 border border-white/10 px-3 py-2 text-base sm:text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#FFD400]/60" />
        </div>
      )}
      {gpsTexto && !local && <div className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5">📡 Localização automática pelo GPS: <span className="text-white truncate">{gpsTexto}</span></div>}
      <input value={local} onChange={(e) => setLocal(e.target.value)} maxLength={200} placeholder={gpsTexto ? 'Localização (já vem do GPS; escreva só se quiser corrigir)' : 'Localização informada (opcional)'} className="w-full rounded-xl bg-white/5 border border-white/10 px-3 py-2 text-base sm:text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#FFD400]/60" />
      <CepAddressHelper escuro onAddress={(e) => setLocal(e)} />
      <input value={obs} onChange={(e) => setObs(e.target.value)} maxLength={400} placeholder="Observação (opcional)" className="w-full rounded-xl bg-white/5 border border-white/10 px-3 py-2 text-base sm:text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#FFD400]/60" />
      <button type="button" disabled={busy || target === r.situacaoMonitoramento} onClick={() => void submit()} className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[#FFD400] text-slate-950 text-xs font-black hover:brightness-95 disabled:opacity-50">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Aplicar: {monStageLabel(target)}
      </button>
      {msg && <div className={`text-xs font-bold ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`}>{msg.text}</div>}
    </div>
  );
}

const toBRL = (c?: number) => (c ? (c / 100).toFixed(2).replace('.', ',') : '');
const toCents = (v: string) => (v ? Math.round(Number(v.replace(/\./g, '').replace(',', '.')) * 100) || 0 : 0);
const brlFmt = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
type RecRow = { id: string; nome: string; funcao: 'CHAPA' | 'AJUDANTE'; valor: string; pix: string };
let recSeq = 0;
const newRec = (funcao: 'CHAPA' | 'AJUDANTE', valor = ''): RecRow => ({ id: `r${Date.now().toString(36)}${++recSeq}`, nome: '', funcao, valor, pix: '' });

function ProgCard({ freightId, tipo, item, onChanged }: { freightId: string; tipo: ProgTipo; item?: ProgItem; onChanged: () => void }) {
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState(() => ({
    status: item?.status || 'AGENDADO',
    local: item?.local || 'ENTREGA',
    quando: toLocalInput(item?.quandoIso),
    quantidade: String(item?.quantidade || ''),
    fornecedor: item?.fornecedor || '',
    contato: item?.contato || '',
    valor: toBRL(item?.valorCentavos),
    obs: item?.obs || '',
    ajudantes: String(item?.ajudantes || ''),
    valorChapa: toBRL(item?.valorChapaCentavos),
    valorAjudante: toBRL(item?.valorAjudanteCentavos),
    modo: (item?.pagamentoModo || 'UM_RECEBE') as 'UM_RECEBE' | 'CADA_UM',
    recebedorNome: item?.recebedorNome || '',
    recebedorPix: item?.recebedorPix || '',
  }));
  const [recs, setRecs] = useState<RecRow[]>(() => (item?.recebedores || []).map((r) => ({ id: r.id, nome: r.nome, funcao: r.funcao, valor: toBRL(r.valorCentavos), pix: r.pix || '' })));
  const Icon = tipo === 'chapa' ? HardHat : Construction;
  const badge = progBadge(tipo, item);
  const isChapa = tipo === 'chapa';
  const calcTotal = (Number(f.quantidade) || 0) * toCents(f.valorChapa) + (Number(f.ajudantes) || 0) * toCents(f.valorAjudante);
  const recsTotal = recs.reduce((a, r) => a + toCents(r.valor), 0);
  const send = async (body: any) => {
    setBusy(true);
    try {
      await req(`/api/monitora2xr/${freightId}/programacao/${tipo}`, body);
      setEdit(false);
      onChanged();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  };
  const gerarLista = () => {
    const nc = Number(f.quantidade) || 0;
    const na = Number(f.ajudantes) || 0;
    if (!nc && !na) return;
    setRecs([...Array.from({ length: nc }, () => newRec('CHAPA', f.valorChapa)), ...Array.from({ length: na }, () => newRec('AJUDANTE', f.valorAjudante))]);
  };
  const salvar = () => {
    const modo = isChapa ? f.modo : 'UM_RECEBE';
    void send({
      status: f.status,
      local: f.local,
      quandoIso: f.quando ? new Date(f.quando).toISOString() : '',
      quantidade: f.quantidade,
      fornecedor: f.fornecedor,
      contato: f.contato,
      valorCentavos: toCents(f.valor),
      obs: f.obs,
      ajudantes: isChapa ? f.ajudantes : 0,
      valorChapaCentavos: isChapa ? toCents(f.valorChapa) : 0,
      valorAjudanteCentavos: isChapa ? toCents(f.valorAjudante) : 0,
      pagamentoModo: modo,
      recebedorNome: f.recebedorNome,
      recebedorPix: f.recebedorPix,
      recebedores: modo === 'CADA_UM' ? recs.map((r) => ({ id: r.id, nome: r.nome, funcao: r.funcao, valorCentavos: toCents(r.valor), pix: r.pix })) : undefined,
    });
  };
  const inp = 'w-full px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/10 text-xs text-white outline-none focus:border-[#FFD400]';
  const lbl = 'text-[10px] font-black uppercase tracking-wide text-slate-500';
  const money = (v: string) => v.replace(/[^\d.,]/g, '');
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 2);
  const pagoPor = item ? (item.pagamentoModo === 'CADA_UM' && item.recebedores?.length ? `${item.recebedores.length} pagamento(s) separado(s)` : item.recebedorNome || item.fornecedor || '') : '';
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
      <div className="flex items-center gap-2">
        <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${isChapa ? 'bg-[#FFD400]/15 text-[#FFD400]' : tipo === 'guindaste' ? 'bg-orange-500/15 text-orange-300' : 'bg-sky-500/15 text-sky-300'}`}><Icon className="w-4 h-4" /></div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-black">{isChapa ? 'Chapa e ajudantes' : PROG_TIPO_LABEL[tipo]}</div>
          <div className="text-[11px] text-slate-400 truncate">
            {item ? `${PROG_STATUS_LABEL[item.status]} · ${item.local === 'COLETA' ? 'coleta' : 'entrega'}${item.quandoIso ? ` · ${when(item.quandoIso)}` : ''}` : 'Não precisa (ou ainda não programado)'}
          </div>
        </div>
        {badge && <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-white/10">{badge.label}</span>}
        <button onClick={() => setEdit((x) => !x)} className="px-2.5 py-1.5 rounded-lg bg-white/10 text-[11px] font-black hover:bg-white/15">{item ? 'Editar' : 'Programar'}</button>
      </div>
      {item && !edit && (item.fornecedor || item.contato || item.quantidade || item.ajudantes || item.obs || item.valorCentavos) && (
        <div className="mt-2 text-[11px] text-slate-400 space-y-0.5">
          {(item.quantidade || item.ajudantes || item.fornecedor) && (
            <div>
              {item.quantidade ? `${item.quantidade} ${isChapa ? 'chapa(s)' : tipo === 'guindaste' ? 'guindaste(s)' : 'munk(s)'}` : ''}
              {item.ajudantes ? ` + ${item.ajudantes} ajudante(s)` : ''}
              {item.fornecedor ? `${item.quantidade || item.ajudantes ? ' · ' : ''}${item.fornecedor}` : ''}
            </div>
          )}
          {!!item.valorCentavos && (
            <div className="text-slate-300 font-bold">
              {brlFmt(item.valorCentavos)}{pagoPor ? ` · ${item.pagamentoModo === 'CADA_UM' ? pagoPor : `recebe: ${pagoPor}`}` : ''}
            </div>
          )}
          {item.pagamentoModo === 'CADA_UM' && item.recebedores?.map((r) => (
            <div key={r.id} className="pl-2">• {r.funcao === 'AJUDANTE' ? 'Ajudante' : 'Chapa'} {r.nome}: {brlFmt(r.valorCentavos)}</div>
          ))}
          {item.contato && <div>Contato: <a className="text-emerald-300 font-bold" href={wa(item.contato)} target="_blank" rel="noreferrer">{item.contato}</a></div>}
          {item.obs && <div>{item.obs}</div>}
          {!!item.valorCentavos && item.status !== 'CANCELADO' && <div className="text-amber-300/90">O pagamento vai para o Financeiro quando o frete ficar Entregue.</div>}
          <div className="text-slate-600">{item.atualizadoEm} · {item.atualizadoPor}</div>
        </div>
      )}
      {item && !edit && item.status !== 'CONCLUIDO' && item.status !== 'CANCELADO' && (
        <div className="mt-2 flex gap-1.5">
          {item.status !== 'CONFIRMADO' && item.quandoIso && <button disabled={busy} onClick={() => void send({ ...item, status: 'CONFIRMADO' })} className="flex-1 py-1.5 rounded-lg bg-sky-500/20 text-sky-200 text-[11px] font-black">Confirmar</button>}
          <button disabled={busy} onClick={() => void send({ ...item, status: 'CONCLUIDO' })} className="flex-1 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-200 text-[11px] font-black flex items-center justify-center gap-1"><Check className="w-3.5 h-3.5" /> Feito</button>
        </div>
      )}
      {edit && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <select className={inp} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as any })}>{PROG_STATUS.map((s) => <option key={s} value={s}>{PROG_STATUS_LABEL[s]}</option>)}</select>
          <select className={inp} value={f.local} onChange={(e) => setF({ ...f, local: e.target.value as any })}><option value="COLETA">Na coleta</option><option value="ENTREGA">Na entrega</option></select>
          <input type="datetime-local" className={`${inp} col-span-2`} value={f.quando} onChange={(e) => setF({ ...f, quando: e.target.value })} />
          {isChapa ? (
            <>
              <input className={inp} aria-label="Quantidade de chapas" placeholder="Qtd. de chapas" inputMode="numeric" value={f.quantidade} onChange={(e) => setF({ ...f, quantidade: digits(e.target.value) })} />
              <input className={inp} aria-label="Valor por chapa" placeholder="Valor por chapa (R$)" inputMode="decimal" value={f.valorChapa} onChange={(e) => setF({ ...f, valorChapa: money(e.target.value) })} />
              <input className={inp} aria-label="Quantidade de ajudantes" placeholder="Qtd. de ajudantes" inputMode="numeric" value={f.ajudantes} onChange={(e) => setF({ ...f, ajudantes: digits(e.target.value) })} />
              <input className={inp} aria-label="Valor por ajudante" placeholder="Valor por ajudante (R$)" inputMode="decimal" value={f.valorAjudante} onChange={(e) => setF({ ...f, valorAjudante: money(e.target.value) })} />
              <div className="col-span-2 mt-1">
                <div className={lbl}>Quem recebe o pagamento</div>
                <div className="mt-1 grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Quem recebe o pagamento">
                  {([['UM_RECEBE', 'Uma pessoa recebe por todos'], ['CADA_UM', 'Cada um recebe o seu']] as const).map(([v, t]) => (
                    <button key={v} type="button" role="radio" aria-checked={f.modo === v} onClick={() => { setF({ ...f, modo: v }); if (v === 'CADA_UM' && !recs.length) gerarLista(); }} className={`px-2 py-1.5 rounded-lg text-[11px] font-black border ${f.modo === v ? 'bg-[#FFD400] text-[#070B10] border-[#FFD400]' : 'bg-black/20 text-slate-300 border-white/10'}`}>{t}</button>
                  ))}
                </div>
              </div>
              {f.modo === 'UM_RECEBE' ? (
                <>
                  <input className={inp} placeholder="Nome de quem recebe" value={f.recebedorNome} onChange={(e) => setF({ ...f, recebedorNome: e.target.value })} />
                  <input className={inp} placeholder="Chave PIX (opcional)" value={f.recebedorPix} onChange={(e) => setF({ ...f, recebedorPix: e.target.value })} />
                  <input className={`${inp} col-span-2`} aria-label="Valor total" placeholder={calcTotal ? `Total: ${brlFmt(calcTotal)} (ou digite outro valor)` : 'Valor total combinado (R$)'} inputMode="decimal" value={f.valor} onChange={(e) => setF({ ...f, valor: money(e.target.value) })} />
                </>
              ) : (
                <div className="col-span-2 space-y-1.5">
                  {recs.map((r, i) => (
                    <div key={r.id} className="grid grid-cols-[96px_1fr_84px_24px] gap-1.5 items-center">
                      <select className={inp} aria-label={`Função da pessoa ${i + 1}`} value={r.funcao} onChange={(e) => setRecs(recs.map((x) => (x.id === r.id ? { ...x, funcao: e.target.value as any } : x)))}><option value="CHAPA">Chapa</option><option value="AJUDANTE">Ajudante</option></select>
                      <input className={inp} aria-label={`Nome da pessoa ${i + 1}`} placeholder="Nome" value={r.nome} onChange={(e) => setRecs(recs.map((x) => (x.id === r.id ? { ...x, nome: e.target.value } : x)))} />
                      <input className={inp} aria-label={`Valor da pessoa ${i + 1}`} placeholder="R$" inputMode="decimal" value={r.valor} onChange={(e) => setRecs(recs.map((x) => (x.id === r.id ? { ...x, valor: money(e.target.value) } : x)))} />
                      <button type="button" aria-label={`Remover pessoa ${i + 1}`} onClick={() => setRecs(recs.filter((x) => x.id !== r.id))} className="text-red-300 hover:text-red-200"><Trash2 className="w-3.5 h-3.5" /></button>
                      <input className={`${inp} col-span-3 col-start-2`} aria-label={`PIX da pessoa ${i + 1}`} placeholder="Chave PIX (opcional)" value={r.pix} onChange={(e) => setRecs(recs.map((x) => (x.id === r.id ? { ...x, pix: e.target.value } : x)))} />
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-1.5 items-center">
                    <button type="button" onClick={() => setRecs([...recs, newRec('CHAPA', f.valorChapa)])} className="px-2 py-1 rounded-lg bg-white/10 text-[11px] font-black">+ Chapa</button>
                    <button type="button" onClick={() => setRecs([...recs, newRec('AJUDANTE', f.valorAjudante)])} className="px-2 py-1 rounded-lg bg-white/10 text-[11px] font-black">+ Ajudante</button>
                    {(Number(f.quantidade) > 0 || Number(f.ajudantes) > 0) && <button type="button" onClick={gerarLista} className="px-2 py-1 rounded-lg text-[11px] font-black text-[#FFD400]">Montar pelas quantidades</button>}
                    <span className="ml-auto text-[11px] font-black text-slate-300">Total {brlFmt(recsTotal)}</span>
                  </div>
                </div>
              )}
              <input className={inp} placeholder="Quem fornece (equipe/empresa)" value={f.fornecedor} onChange={(e) => setF({ ...f, fornecedor: e.target.value })} />
            </>
          ) : (
            <>
              <input className={inp} placeholder={tipo === 'guindaste' ? 'Qtd. de guindastes' : 'Qtd. de munks'} inputMode="numeric" value={f.quantidade} onChange={(e) => setF({ ...f, quantidade: digits(e.target.value) })} />
              <input className={inp} placeholder={tipo === 'guindaste' ? 'Valor do guindaste (R$)' : 'Valor do munk (R$)'} inputMode="decimal" value={f.valor} onChange={(e) => setF({ ...f, valor: money(e.target.value) })} />
              <input className={inp} placeholder={tipo === 'guindaste' ? 'Empresa do guindaste' : 'Empresa do munk'} value={f.fornecedor} onChange={(e) => setF({ ...f, fornecedor: e.target.value })} />
              <input className={inp} placeholder="Chave PIX (opcional)" value={f.recebedorPix} onChange={(e) => setF({ ...f, recebedorPix: e.target.value })} />
            </>
          )}
          <input className={inp} placeholder="Telefone de contato" value={f.contato} onChange={(e) => setF({ ...f, contato: e.target.value })} />
          <input className={`${inp} col-span-2`} placeholder="Observação" value={f.obs} onChange={(e) => setF({ ...f, obs: e.target.value })} />
          <div className="col-span-2 text-[10.5px] text-amber-300/90">Cada pagamento vai separado para o Financeiro quando o frete ficar Entregue.</div>
          <div className="col-span-2 flex gap-2">
            {item && <button disabled={busy} onClick={() => confirm(`Remover ${PROG_TIPO_LABEL[tipo]} da programação?`) && void send({ remover: true })} className="px-3 py-1.5 rounded-lg text-[11px] font-black text-red-300 hover:bg-red-500/10"><Trash2 className="w-3.5 h-3.5" /></button>}
            <button onClick={() => setEdit(false)} className="ml-auto px-3 py-1.5 rounded-lg text-[11px] font-black text-slate-400">Cancelar</button>
            <button disabled={busy} onClick={salvar} className="px-4 py-1.5 rounded-lg bg-[#FFD400] text-[#070B10] text-[11px] font-black flex items-center gap-1">{busy && <Loader2 className="w-3 h-3 animate-spin" />} Salvar</button>
          </div>
        </div>
      )}
    </div>
  );
}

const QUICK = [
  { l: '+30 min', m: 30 },
  { l: '+1 h', m: 60 },
  { l: '+2 h', m: 120 },
  { l: 'Amanhã 8h', m: -1 },
];

function Lembretes({ r, onChanged }: { r: Row; onChanged: () => void }) {
  const [texto, setTexto] = useState('');
  const [quando, setQuando] = useState(() => toLocalInput(new Date(Date.now() + 3600_000).toISOString()));
  const [busy, setBusy] = useState(false);
  const list = r.monitora.lembretes || [];
  const add = async () => {
    setBusy(true);
    try {
      await req(`/api/monitora2xr/${r.id}/lembretes`, { texto, quandoIso: new Date(quando).toISOString() });
      setTexto('');
      onChanged();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  };
  const act = async (lid: string, body: any) => {
    try {
      await req(`/api/monitora2xr/${r.id}/lembretes/${lid}`, body);
      onChanged();
    } catch (e: any) {
      alert(e.message);
    }
  };
  const quick = (m: number) => {
    const d = new Date();
    if (m < 0) {
      d.setDate(d.getDate() + 1);
      d.setHours(8, 0, 0, 0);
    } else d.setMinutes(d.getMinutes() + m);
    setQuando(toLocalInput(d.toISOString()));
  };
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
      <div className="flex items-center gap-2 mb-2">
        <div className="w-8 h-8 rounded-xl bg-orange-500/15 text-orange-300 flex items-center justify-center"><Bell className="w-4 h-4" /></div>
        <div className="text-sm font-black flex-1">Lembretes</div>
        <span className="text-[10px] text-slate-500">{list.filter((l) => !l.feito).length} pendente(s)</span>
      </div>
      <div className="space-y-1.5">
        {list.map((l) => {
          const late = !l.feito && Date.parse(l.quandoIso) < Date.now();
          return (
            <div key={l.id} className={`flex items-center gap-2 rounded-xl px-2.5 py-1.5 ${l.feito ? 'opacity-50' : late ? 'bg-orange-500/15' : 'bg-black/20'}`}>
              <button onClick={() => void act(l.id, { feito: !l.feito })} className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${l.feito ? 'bg-emerald-500 border-emerald-500' : 'border-white/30'}`}>{l.feito && <Check className="w-3 h-3 text-white" />}</button>
              <div className="min-w-0 flex-1">
                <div className={`text-xs ${l.feito ? 'line-through text-slate-500' : 'text-slate-200'}`}>{l.texto}</div>
                <div className={`text-[10px] ${late ? 'text-orange-300 font-bold' : 'text-slate-500'}`}>{when(l.quandoIso)} · {l.criadoPor}</div>
              </div>
              <button onClick={() => void act(l.id, { remover: true })} className="p-1 text-slate-600 hover:text-red-300"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          );
        })}
      </div>
      <div className="mt-2 space-y-1.5">
        <input value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && texto.trim().length > 1 && void add()} placeholder="Ex.: Ligar para o motorista confirmar a chegada" className="w-full px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/10 text-xs text-white outline-none focus:border-[#FFD400]" />
        <div className="flex flex-wrap gap-1.5 items-center">
          {QUICK.map((x) => <button key={x.l} onClick={() => quick(x.m)} className="px-2 py-1 rounded-md bg-white/5 text-[10px] font-black text-slate-300 hover:bg-white/10">{x.l}</button>)}
          <input type="datetime-local" value={quando} onChange={(e) => setQuando(e.target.value)} className="px-2 py-1 rounded-md bg-black/30 border border-white/10 text-[10px] text-white" />
          <button disabled={busy || texto.trim().length < 2} onClick={() => void add()} className="ml-auto px-3 py-1 rounded-md bg-[#FFD400] text-[#070B10] text-[10px] font-black disabled:opacity-40">Adicionar</button>
        </div>
      </div>
    </div>
  );
}

function AgendaView({ items, onOpen }: { items: { at: number; tipo: ProgTipo | 'lembrete'; row: Row; texto: string; status: string; late: boolean }[]; onOpen: (id: string) => void }) {
  const groups = useMemo(() => {
    const m = new Map<string, typeof items>();
    for (const it of items) {
      const k = it.late ? 'Atrasados' : new Date(it.at).toLocaleDateString('pt-BR', { timeZone: 'America/Bahia', weekday: 'long', day: '2-digit', month: '2-digit' });
      m.set(k, [...(m.get(k) || []), it]);
    }
    return [...m.entries()];
  }, [items]);
  const ICON = { chapa: HardHat, munk: Construction, guindaste: Construction, lembrete: Bell };
  const TONE = { chapa: 'bg-[#FFD400]/15 text-[#FFD400]', munk: 'bg-sky-500/15 text-sky-300', guindaste: 'bg-orange-500/15 text-orange-300', lembrete: 'bg-orange-500/15 text-orange-300' };
  if (!items.length)
    return (
      <div className="py-20 text-center">
        <CalendarClock className="w-10 h-10 mx-auto text-slate-600" />
        <p className="mt-3 text-sm font-bold text-slate-400">Nada programado.</p>
        <p className="text-xs text-slate-600">Programe chapa, munk, guindaste ou lembretes no detalhe de cada frete.</p>
      </div>
    );
  return (
    <div className="px-4 sm:px-6 py-5 space-y-5 max-w-4xl">
      {groups.map(([k, list]) => (
        <div key={k}>
          <div className={`text-xs font-black uppercase tracking-wider mb-2 ${k === 'Atrasados' ? 'text-red-400' : 'text-slate-400'}`}>{k}</div>
          <div className="space-y-2">
            {list.map((it, i) => {
              const Icon = ICON[it.tipo];
              return (
                <button key={i} onClick={() => onOpen(it.row.id)} className={`w-full flex items-center gap-3 rounded-2xl border p-3 text-left transition ${it.late ? 'border-red-500/40 bg-red-500/[0.06]' : 'border-white/10 bg-white/[0.03] hover:border-white/25'}`}>
                  <div className="w-14 text-center shrink-0">
                    <div className="text-lg font-black tabular-nums">{new Date(it.at).toLocaleTimeString('pt-BR', { timeZone: 'America/Bahia', hour: '2-digit', minute: '2-digit' })}</div>
                  </div>
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${TONE[it.tipo]}`}><Icon className="w-4 h-4" /></div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-slate-100 truncate">{it.texto}</div>
                    <div className="text-[11px] text-slate-400 truncate">{it.row.protocol} · {it.row.cliente} · {it.row.motorista || 'sem motorista'}</div>
                  </div>
                  <span className="text-[10px] font-black px-2 py-1 rounded-lg bg-white/10 shrink-0">{it.status}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
