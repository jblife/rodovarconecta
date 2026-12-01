import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock3, Inbox, Loader2, RefreshCw, Search, UserCheck, Users } from 'lucide-react';
import type { Employee, InternalRequest } from '../types';
import { getAuthHeaders } from '../lib/serverApi';
import { newRequestKey } from '../lib/requestKey';
import { ExternalRhView } from './ExternalRhView';
import './ExternalRh.css';

/**
 * Atendimento RH: mesa de trabalho exclusiva do RH com as solicitações dos funcionários
 * organizadas por etapa, prazo e responsável. O detalhe completo abre em Minhas Solicitações.
 */
const COLUMNS: { id: string; label: string; statuses: string[]; tone: string }[] = [
  { id: 'novas', label: 'Novas', statuses: ['Aberta'], tone: 'border-t-amber-400' },
  { id: 'atendimento', label: 'Em atendimento', statuses: ['Em análise', 'Em andamento'], tone: 'border-t-blue-500' },
  { id: 'aguardando', label: 'Aguardando funcionário', statuses: ['Aguardando funcionário'], tone: 'border-t-violet-500' },
  { id: 'concluidas', label: 'Concluídas', statuses: ['Concluída'], tone: 'border-t-emerald-500' },
];

const isClosed = (r: InternalRequest) => r.status === 'Concluída' || r.status === 'Cancelada';

function slaInfo(r: InternalRequest): { text: string; cls: string; late: boolean } {
  if (isClosed(r)) return { text: r.status, cls: 'bg-gray-100 text-gray-600', late: false };
  const hours = Math.ceil((Date.parse(r.currentDueAtIso) - Date.now()) / 3600000);
  if (hours < 0) return { text: `Vencido há ${Math.abs(hours)}h`, cls: 'bg-red-100 text-red-800', late: true };
  if (hours <= 8) return { text: `Vence em ${hours}h`, cls: 'bg-amber-100 text-amber-900', late: false };
  return { text: `${hours}h restantes`, cls: 'bg-emerald-50 text-emerald-800', late: false };
}

const PRIORITY_CLS: Record<string, string> = {
  Urgente: 'bg-red-600 text-white',
  Alta: 'bg-amber-400 text-[#15191D]',
  Média: 'bg-blue-100 text-blue-800',
  Baixa: 'bg-gray-100 text-gray-700',
};

export function RhServiceDesk({ currentUser }: { currentUser: Employee }) {
  const [tab, setTab] = useState<'interno' | 'externo'>('interno');
  const [rows, setRows] = useState<InternalRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const r = await fetch('/api/requests', { headers: getAuthHeaders(), credentials: 'include' });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Não foi possível carregar as solicitações.');
      setRows((data.requests as InternalRequest[]).filter((x) => x.targetDepartment === 'Recursos Humanos' || x.targetDepartment === 'Administrativo'));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => document.visibilityState === 'visible' && void load(), 20000);
    return () => window.clearInterval(t);
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    return rows.filter(
      (r) =>
        r.status !== 'Cancelada' &&
        (!onlyMine || r.assignedToId === currentUser.id) &&
        (!q || [r.protocol, r.subject, r.requesterName, r.assignedToName || ''].some((v) => String(v).toLocaleLowerCase('pt-BR').includes(q)))
    );
  }, [rows, search, onlyMine, currentUser.id]);

  const kpis = [
    { label: 'Novas', value: rows.filter((r) => r.status === 'Aberta').length, icon: Inbox, cls: 'text-amber-600' },
    { label: 'Em atendimento', value: rows.filter((r) => ['Em análise', 'Em andamento'].includes(r.status)).length, icon: Users, cls: 'text-blue-600' },
    { label: 'Prazo vencido', value: rows.filter((r) => !isClosed(r) && Date.parse(r.currentDueAtIso) < Date.now()).length, icon: AlertTriangle, cls: 'text-red-600' },
    { label: 'Comigo', value: rows.filter((r) => r.assignedToId === currentUser.id && !isClosed(r)).length, icon: UserCheck, cls: 'text-violet-600' },
    { label: 'Concluídas', value: rows.filter((r) => r.status === 'Concluída').length, icon: CheckCircle2, cls: 'text-emerald-600' },
  ];

  const claim = async (r: InternalRequest) => {
    setBusyId(r.id);
    try {
      const res = await fetch(`/api/requests/${r.id}/claim`, {
        method: 'POST',
        headers: getAuthHeaders({ 'X-Idempotency-Key': newRequestKey() }),
        body: '{}',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Não foi possível assumir a solicitação.');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const open = (r: InternalRequest) =>
    window.dispatchEvent(new CustomEvent('rodovar:workspace-navigate', { detail: { section: 'solicitacoes', recordId: r.id } }));

  return (
    <section className="space-y-5 text-[#15191D]">
      <div className="rounded-2xl bg-[#080B0D] text-white p-5 sm:p-6 border-l-4 border-[#FFD400]">
        <p className="text-[11px] font-bold uppercase tracking-widest text-[#FFD400]">Exclusivo do RH</p>
        <h1 className="text-2xl font-black mt-1">Atendimento RH</h1>
        <p className="text-sm text-slate-300 mt-1">Solicitações dos funcionários organizadas por etapa, prazo e responsável.</p>
        <div className="mt-4 inline-flex rounded-xl bg-white/10 p-1">
          <button
            type="button"
            onClick={() => setTab('interno')}
            className={`px-4 py-2 rounded-lg text-sm font-extrabold ${tab === 'interno' ? 'bg-[#FFD400] text-[#080B0D]' : 'text-white'}`}
          >
            Solicitações dos funcionários
          </button>
          <button
            type="button"
            onClick={() => setTab('externo')}
            className={`px-4 py-2 rounded-lg text-sm font-extrabold ${tab === 'externo' ? 'bg-[#FFD400] text-[#080B0D]' : 'text-white'}`}
          >
            Atendimento externo
          </button>
        </div>
      </div>

      {tab === 'externo' ? (
        <ExternalRhView />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {kpis.map(({ label, value, icon: Icon, cls }) => (
              <div key={label} className="rounded-xl border border-gray-200 bg-white p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-gray-500 font-semibold">{label}</p>
                  <p className="text-2xl font-black">{value}</p>
                </div>
                <Icon className={`h-6 w-6 ${cls}`} />
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white p-3">
            <label className="relative flex-1 min-w-56">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar protocolo, assunto ou funcionário"
                className="w-full rounded-lg border border-gray-300 pl-9 pr-3 py-2 text-sm"
              />
            </label>
            <label className="inline-flex items-center gap-2 text-sm font-bold text-gray-700 cursor-pointer">
              <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} className="w-4 h-4 accent-yellow-500" />
              Só as minhas
            </label>
            <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-xs font-bold">
              <RefreshCw className="h-4 w-4" /> Atualizar
            </button>
          </div>

          {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}

          {loading ? (
            <div className="flex items-center justify-center gap-2 p-12 text-gray-500">
              <Loader2 className="h-5 w-5 animate-spin" /> Carregando solicitações…
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {COLUMNS.map((col) => {
                const items = filtered
                  .filter((r) => col.statuses.includes(r.status))
                  .sort((a, b) => Date.parse(a.currentDueAtIso) - Date.parse(b.currentDueAtIso));
                return (
                  <div key={col.id} className={`rounded-xl border border-gray-200 border-t-4 ${col.tone} bg-gray-50 p-3 min-h-[200px]`}>
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="text-sm font-black">{col.label}</h2>
                      <span className="text-xs font-black rounded-full bg-white border border-gray-200 px-2 py-0.5">{items.length}</span>
                    </div>
                    <div className="space-y-2.5">
                      {items.length === 0 && <p className="text-xs text-gray-400 text-center py-6">Nada por aqui.</p>}
                      {items.map((r) => {
                        const sla = slaInfo(r);
                        return (
                          <article
                            key={r.id}
                            className={`rounded-xl bg-white border p-3 space-y-2 shadow-xs ${sla.late ? 'border-red-300' : 'border-gray-200'}`}
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-black px-2 py-0.5 rounded bg-[#080B0D] text-[#FFD400]">{r.protocol}</span>
                              <span className={`text-[10.5px] font-black px-2 py-0.5 rounded ${PRIORITY_CLS[r.priority] || PRIORITY_CLS.Média}`}>{r.priority}</span>
                              <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded inline-flex items-center gap-1 ${sla.cls}`}>
                                <Clock3 className="h-3 w-3" /> {sla.text}
                              </span>
                            </div>
                            <p className="text-[13.5px] font-extrabold leading-snug">{r.subject}</p>
                            <p className="text-[12px] text-gray-500">
                              {r.requesterName} · {r.targetDepartment}
                            </p>
                            <p className="text-[11.5px] text-gray-500">
                              Responsável: <strong className="text-gray-700">{r.assignedToName || 'ninguém ainda'}</strong>
                            </p>
                            <div className="flex gap-2 pt-1">
                              {!r.assignedToId && !isClosed(r) && (
                                <button
                                  type="button"
                                  disabled={busyId === r.id}
                                  onClick={() => void claim(r)}
                                  className="flex-1 rounded-lg bg-[#FFD400] px-2.5 py-1.5 text-xs font-extrabold disabled:opacity-60"
                                >
                                  {busyId === r.id ? 'Assumindo…' : 'Assumir'}
                                </button>
                              )}
                              <button type="button" onClick={() => open(r)} className="flex-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-bold">
                                Abrir
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
