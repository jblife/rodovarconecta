// Painel de Viagens consolidadas (Expedição e Monitoramento).
// Uma viagem = um motorista/caminhão com vários fretes (de vários vendedores). Mostra a linha do tempo
// de paradas e permite ações em lote usando as rotas normais de cada frete (mesmas regras e avisos).
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, CheckCircle2, ChevronDown, ChevronUp, ClipboardCheck, FileCheck2, Link2, Loader2, MapPin, Plus, Truck, Undo2, User, X } from 'lucide-react';
import type { Employee } from '../../types';
import { apiFetchFreightOperators, filterVisibleFreightOperators } from '../../lib/serverApi';
import { TRIP_STATUS_LABEL, stageIndex } from '../../lib/freightTrip';
import { emitPortalToast } from '../ui/GlobalToastViewport';
import { ConsolidarViagemModal } from './ConsolidarViagemModal';
import { MON_LABEL, brl, navigateTo, vReq, type TripFreightRow, type TripRow } from './viagensApi';

const STATUS_TONE: Record<TripRow['status'], string> = {
  MONTAGEM: 'bg-sky-100 text-sky-800',
  COLETA: 'bg-amber-100 text-amber-900',
  EM_VIAGEM: 'bg-emerald-100 text-emerald-800',
  CONCLUIDA: 'bg-slate-200 text-slate-700',
  CANCELADA: 'bg-red-100 text-red-700',
};

const stopTone = (f: TripFreightRow) => {
  const i = stageIndex(f.monitoramento);
  if (i >= stageIndex('ENTREGUE')) return 'bg-emerald-500 border-emerald-500 text-white';
  if (i >= stageIndex('CARREGADO_EM_TRANSPORTE')) return 'bg-sky-500 border-sky-500 text-white';
  if (i >= stageIndex('NOVO_PARA_CARREGAR')) return 'bg-amber-400 border-amber-400 text-slate-900';
  return 'bg-white border-slate-300 text-slate-500';
};

export function ViagensPainel({ currentUser, modo }: { currentUser: Employee; modo: 'EXPEDICAO' | 'MONITORAMENTO' }) {
  const [rows, setRows] = useState<TripRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState('');
  // No celular começa fechado: a fila de trabalho aparece primeiro; um toque abre as viagens
  const [collapsed, setCollapsed] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 640px)').matches);
  const [operators, setOperators] = useState<{ id: string; name: string }[]>([]);
  const [operatorId, setOperatorId] = useState('');
  useEffect(() => {
    if (modo !== 'EXPEDICAO') return;
    apiFetchFreightOperators()
      .then((r) => setOperators(filterVisibleFreightOperators(r.monitoramentoOperators).map((o) => ({ id: o.id, name: o.name }))))
      .catch(() => undefined);
  }, [modo]);

  const load = useCallback(async () => {
    try {
      const j = await vReq<{ rows: TripRow[] }>('/api/viagens');
      setRows(j.rows || []);
    } catch {
      /* sem permissão ou fora do ar: o painel some */
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => document.visibilityState === 'visible' && void load(), 20_000);
    return () => window.clearInterval(t);
  }, [load]);

  const visible = rows.filter((r) => (modo === 'EXPEDICAO' ? r.status === 'MONTAGEM' || r.status === 'COLETA' : r.status !== 'MONTAGEM' && r.status !== 'CANCELADA'));
  if (!loaded) return null;
  if (modo === 'MONITORAMENTO' && visible.length === 0) return null;

  /** Executa uma ação em vários fretes da viagem e mostra o resultado de cada um. */
  const batch = async (trip: TripRow, label: string, targets: TripFreightRow[], run: (f: TripFreightRow) => Promise<unknown>) => {
    if (!targets.length) {
      emitPortalToast({ type: 'info', message: `Nenhum frete da ${trip.protocol} está na etapa certa para "${label}".` });
      return;
    }
    setBusy(trip.id);
    const fails: string[] = [];
    for (const f of targets) {
      try {
        await run(f);
      } catch (e) {
        fails.push(`${f.protocol}: ${e instanceof Error ? e.message : 'falhou'}`);
      }
    }
    setBusy('');
    await load();
    if (fails.length) emitPortalToast({ type: 'error', title: `${label} — ${targets.length - fails.length}/${targets.length} ok`, message: fails.join(' · ') });
    else emitPortalToast({ type: 'success', title: trip.protocol, message: `${label}: ${targets.length} frete(s).` });
  };

  const advance = (trip: TripRow, label: string, from: string[], targetStage: string) =>
    batch(trip, label, trip.fretes.filter((f) => from.includes(f.monitoramento) && (targetStage !== 'CARREGADO_EM_TRANSPORTE' || f.documentosPendentes.length === 0)), (f) =>
      vReq(`/api/meus-fretes/${encodeURIComponent(f.id)}/monitoramento-action`, { action: 'AVANCAR_ETAPA', targetStage })
    );

  const releaseAll = (trip: TripRow) => {
    if (!operatorId) {
      emitPortalToast({ type: 'error', message: 'Escolha o operador do Monitoramento que vai acompanhar a viagem.' });
      return;
    }
    return batch(trip, 'Liberar para o Monitoramento', trip.fretes.filter((f) => f.monitoramento === 'NAO_LIBERADO' || !f.monitoramento), async (f) => {
      for (const action of ['REGISTRAR_VIDEOCHAMADA', 'EMITIR_ORDEM', 'CONFIRMAR_ENVIO_ORDEM_MOTORISTA', 'LIBERAR_PARA_MONITORAMENTO']) {
        const cur = await vReq<{ freight: { revision: number; videochamadaMotoristaRealizada?: boolean } }>(`/api/meus-fretes/${encodeURIComponent(f.id)}`);
        try {
          await vReq(`/api/meus-fretes/${encodeURIComponent(f.id)}/expedicao-action`, { action, monitoramentoResponsavelId: operatorId, baseRevision: cur.freight.revision });
        } catch (e) {
          // Etapas já feitas antes não impedem as próximas; a liberação final precisa dar certo
          if (action === 'LIBERAR_PARA_MONITORAMENTO') throw e;
        }
      }
    });
  };

  const reapply = (trip: TripRow) =>
    batch(trip, 'Aplicar motorista', trip.fretes.filter((f) => !f.motoristaAplicado), (f) =>
      vReq(
        `/api/meus-fretes/${encodeURIComponent(f.id)}/operational`,
        {
          motoristaNome: trip.motoristaNome,
          motoristaCpf: trip.motoristaCpf || undefined,
          motoristaTelefone: trip.motoristaTelefone || undefined,
          transportadorNome: trip.transportadorNome || undefined,
          placaVeiculo: trip.placaVeiculo,
          placaCarreta: trip.placaCarreta || undefined,
          modalidadeExecucao: trip.modalidadeExecucao,
          ...(typeof f.parteMotoristaCentavos === 'number' ? { valorContratadoCentavos: f.parteMotoristaCentavos } : {}),
          condicoesPagamento: trip.condicoesPagamento,
        },
        'PUT'
      )
    );

  const move = async (trip: TripRow, idx: number, dir: -1 | 1) => {
    const ids = trip.fretes.map((f) => f.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    try {
      await vReq(`/api/viagens/${trip.id}/ordem`, { freightIds: ids });
      await load();
    } catch (e) {
      emitPortalToast({ type: 'error', message: e instanceof Error ? e.message : 'Falha ao reordenar.' });
    }
  };

  const removeFreight = async (trip: TripRow, f: TripFreightRow) => {
    const motivo = window.prompt(`Retirar ${f.protocol} da ${trip.protocol}? Informe o motivo:`);
    if (!motivo) return;
    try {
      const j = await vReq<{ desfeita?: boolean; rateio: Record<string, number> }>(`/api/viagens/${trip.id}/remover-frete`, { freightId: f.id, motivo });
      if (!j.desfeita) {
        // Aplica o novo rateio do motorista nos fretes que ficaram
        for (const [fid, cent] of Object.entries(j.rateio || {})) {
          await vReq(`/api/meus-fretes/${encodeURIComponent(fid)}/operational`, { valorContratadoCentavos: cent }, 'PUT').catch(() => undefined);
        }
      }
      emitPortalToast({ type: 'success', message: j.desfeita ? `${trip.protocol} desfeita (ficou 1 frete).` : `${f.protocol} retirado. Rateio refeito.` });
      await load();
    } catch (e) {
      emitPortalToast({ type: 'error', message: e instanceof Error ? e.message : 'Falha ao retirar.' });
    }
  };

  const undo = async (trip: TripRow) => {
    if (!window.confirm(`Desfazer a viagem ${trip.protocol}? Os fretes voltam a ser individuais (o motorista continua preenchido em cada um).`)) return;
    try {
      await vReq(`/api/viagens/${trip.id}/desfazer`, {});
      await load();
    } catch (e) {
      emitPortalToast({ type: 'error', message: e instanceof Error ? e.message : 'Falha ao desfazer.' });
    }
  };

  const section = modo === 'EXPEDICAO' ? 'fretes_expedicao' : 'fretes_ativos';
  // Vendedor acompanha a viagem, mas não opera (ações em lote ficam com o Monitoramento)
  const isSeller = String(currentUser.accessProfile || '').toUpperCase() === 'COMERCIAL';

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 mb-4" aria-label="Viagens consolidadas">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={() => setCollapsed((c) => !c)} className="flex items-center gap-2 text-left">
          <span className="w-8 h-8 rounded-xl bg-[#FFD400] grid place-items-center"><Link2 className="w-4 h-4 text-slate-900" /></span>
          <span>
            <strong className="block text-sm font-black text-slate-900">Viagens consolidadas ({visible.length})</strong>
            <span className="hidden sm:block text-[11px] text-slate-500">Um motorista levando fretes de vários vendedores · cada parada com sua situação e canhoto</span>
          </span>
          {collapsed ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronUp className="w-4 h-4 text-slate-400" />}
        </button>
        {modo === 'EXPEDICAO' && (
          <button type="button" onClick={() => setCreating(true)} className="px-3 py-2 rounded-xl bg-slate-900 text-[#FFD400] text-xs font-black inline-flex items-center gap-1.5">
            <Plus className="w-4 h-4" /> Consolidar em viagem
          </button>
        )}
      </div>

      {!collapsed && (
        <div className="mt-3 space-y-2.5">
          {visible.length === 0 && (
            <p className="text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-300 rounded-xl px-3 py-3">
              Nenhuma viagem em montagem. Use "Consolidar em viagem" para juntar fretes de vendedores diferentes num mesmo motorista.
            </p>
          )}
          {visible.map((t) => {
            const isOpen = open === t.id || visible.length === 1;
            const pct = t.progresso.total ? Math.round((t.progresso.done / t.progresso.total) * 100) : 0;
            const next = t.fretes.find((f) => stageIndex(f.monitoramento) < stageIndex('ENTREGUE'));
            return (
              <article key={t.id} className="rounded-2xl border border-slate-200 overflow-hidden">
                <button type="button" onClick={() => setOpen(isOpen && visible.length > 1 ? '' : t.id)} className="w-full text-left px-3 py-2.5 bg-slate-50 hover:bg-[#fffbea] flex flex-wrap items-center gap-x-3 gap-y-1">
                  <b className="font-mono text-sm text-[#B8860B]">{t.protocol}</b>
                  <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${STATUS_TONE[t.status]}`}>{TRIP_STATUS_LABEL[t.status]}</span>
                  <span className="text-xs text-slate-700 flex items-center gap-1"><User className="w-3.5 h-3.5" /> {t.motoristaNome}</span>
                  <span className="text-xs text-slate-700 flex items-center gap-1"><Truck className="w-3.5 h-3.5" /> {t.placaVeiculo}{t.placaCarreta ? ` / ${t.placaCarreta}` : ''}</span>
                  <span className="text-xs font-black text-slate-900">{t.progresso.done}/{t.progresso.total} entregas</span>
                  <span className="text-[11px] text-slate-500">{t.vendedores.length} vendedor(es) · {t.pesoTotalKg.toLocaleString('pt-BR')} kg</span>
                  {t.margemNegativa && <span className="text-[10px] font-black text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> margem negativa</span>}
                  <span className="ml-auto w-28 h-1.5 rounded-full bg-slate-200 overflow-hidden"><span className="block h-full bg-emerald-500" style={{ width: `${pct}%` }} /></span>
                </button>

                {isOpen && (
                  <div className="p-3 space-y-3">
                    {next && <p className="text-[11px] text-slate-700"><b>Próxima parada:</b> {next.ordem}. {next.cliente} — {next.destino} ({MON_LABEL[next.monitoramento] || next.monitoramento})</p>}
                    {typeof t.valorMotoristaCentavos === 'number' && (
                      <p className="text-[11px] text-slate-700">
                        Motorista: <b>{brl(t.valorMotoristaCentavos)}</b> ({t.condicoesPagamento})
                        {typeof t.valorClientesCentavos === 'number' && <> · Clientes: <b>{brl(t.valorClientesCentavos)}</b> · Margem da viagem: <b className={(t.margemCentavos || 0) < 0 ? 'text-red-600' : 'text-emerald-700'}>{brl(t.margemCentavos)}</b></>}
                      </p>
                    )}

                    <ol className="relative space-y-2">
                      {t.fretes.map((f, i) => (
                        <li key={f.id} className="flex items-start gap-2.5">
                          <span className={`mt-0.5 shrink-0 w-7 h-7 rounded-full border-2 grid place-items-center text-[11px] font-black ${stopTone(f)}`}>{f.ordem || i + 1}</span>
                          <div className="flex-1 min-w-0 rounded-xl border border-slate-200 px-2.5 py-2">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <b className="font-mono text-xs text-[#B8860B]">{f.protocol}</b>
                              <b className="text-xs text-slate-900">{f.cliente}</b>
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">Vendedor: {f.comercial || '—'}</span>
                              <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-slate-900 text-[#FFD400]">{MON_LABEL[f.monitoramento] || f.monitoramento}</span>
                            </div>
                            <p className="text-[11px] text-slate-600 flex items-center gap-1 mt-0.5"><MapPin className="w-3 h-3" /> {f.origem} → {f.destino}{f.enderecoEntrega ? ` · ${f.enderecoEntrega}` : ''} · {f.pesoKg.toLocaleString('pt-BR')} kg</p>
                            <div className="flex flex-wrap gap-1.5 mt-1 text-[10px] font-bold">
                              {modo === 'EXPEDICAO' && !f.motoristaAplicado && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">Motorista ainda não aplicado</span>}
                              {f.documentosPendentes.length > 0 && <span className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 inline-flex items-center gap-1"><FileCheck2 className="w-3 h-3" /> Falta {f.documentosPendentes.join(', ').replace('MDFE', 'MDF-e').replace('CTE', 'CT-e')}</span>}
                              {f.monitoramento === 'ENTREGUE' && !f.canhotoConferido && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 inline-flex items-center gap-1"><ClipboardCheck className="w-3 h-3" /> Canhoto a conferir</span>}
                              {f.canhotoConferido && <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Canhoto conferido</span>}
                              {f.ocorrenciasAbertas > 0 && <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700">{f.ocorrenciasAbertas} ocorrência(s)</span>}
                              {typeof f.parteMotoristaCentavos === 'number' && <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">Parte do motorista {brl(f.parteMotoristaCentavos)}</span>}
                              {typeof f.margemCentavos === 'number' && <span className={`px-1.5 py-0.5 rounded ${f.margemCentavos < 0 ? 'bg-red-100 text-red-700' : 'bg-emerald-50 text-emerald-800'}`}>Margem {brl(f.margemCentavos)}</span>}
                              {f.margemNegativa && typeof f.margemCentavos !== 'number' && <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700">⚠ motorista acima do valor do frete</span>}
                            </div>
                          </div>
                          <div className="flex flex-col gap-1 shrink-0">
                            {!f.outroVendedor && <button type="button" onClick={() => navigateTo(section, f.id)} className="text-[11px] font-bold px-2 py-1 rounded-lg border border-slate-300 inline-flex items-center gap-1">Abrir <ArrowRight className="w-3 h-3" /></button>}
                            {t.status !== 'CONCLUIDA' && !f.outroVendedor && !isSeller && (
                              <span className="flex gap-1">
                                <button type="button" aria-label="Subir parada" onClick={() => void move(t, i, -1)} className="p-1 rounded border border-slate-200"><ArrowUp className="w-3 h-3" /></button>
                                <button type="button" aria-label="Descer parada" onClick={() => void move(t, i, 1)} className="p-1 rounded border border-slate-200"><ArrowDown className="w-3 h-3" /></button>
                                {modo === 'EXPEDICAO' && f.monitoramento === 'NAO_LIBERADO' && (
                                  <button type="button" aria-label={`Retirar ${f.protocol}`} onClick={() => void removeFreight(t, f)} className="p-1 rounded border border-red-200 text-red-600"><X className="w-3 h-3" /></button>
                                )}
                              </span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ol>

                    <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                      {busy === t.id && <span className="text-xs text-slate-600 inline-flex items-center gap-1"><Loader2 className="w-4 h-4 animate-spin" /> Aplicando…</span>}
                      {modo === 'EXPEDICAO' && t.status === 'MONTAGEM' && (
                        <>
                          {t.fretes.some((f) => !f.motoristaAplicado) && <button type="button" disabled={!!busy} onClick={() => void reapply(t)} className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold">Aplicar motorista nos fretes</button>}
                          <select aria-label="Operador do Monitoramento" value={operatorId} onChange={(e) => setOperatorId(e.target.value)} className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white">
                            <option value="">Operador do Monitoramento…</option>
                            {operators.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                          </select>
                          <button type="button" disabled={!!busy} onClick={() => void releaseAll(t)} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-black">Liberar viagem para o Monitoramento</button>
                          <button type="button" disabled={!!busy} onClick={() => void undo(t)} className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs font-bold inline-flex items-center gap-1"><Undo2 className="w-3.5 h-3.5" /> Desfazer viagem</button>
                        </>
                      )}
                      {modo === 'MONITORAMENTO' && !isSeller && (
                        <>
                          <button type="button" disabled={!!busy} onClick={() => void advance(t, 'Saíram para as coletas', ['NOVO_PARA_CARREGAR'], 'EM_DESLOCAMENTO_COLETA')} className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold">Todos saíram para coleta</button>
                          <button type="button" disabled={!!busy} onClick={() => void advance(t, 'Viagem liberada (Em transporte)', ['AGUARDANDO_EMISSAO'], 'CARREGADO_EM_TRANSPORTE')} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-black">Liberar viagem · Em transporte</button>
                          <span className="text-[11px] text-slate-500 self-center">Coleta, carregamento (NF-e), entrega e canhoto são feitos em cada frete ("Abrir").</span>
                        </>
                      )}
                    </div>

                    {t.historico.length > 0 && (
                      <details className="text-[11px] text-slate-600">
                        <summary className="cursor-pointer font-bold">Histórico da viagem</summary>
                        <ul className="mt-1 space-y-0.5">
                          {[...t.historico].reverse().map((h, k) => <li key={k}>{h.emFormatado} · {h.porNome}: {h.texto}</li>)}
                        </ul>
                      </details>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      {creating && <ConsolidarViagemModal currentUser={currentUser} onClose={() => setCreating(false)} onDone={() => void load()} />}
    </section>
  );
}
