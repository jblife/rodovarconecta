import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  MapPin,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CollectionAuthorizationRecord,
  CollectionAuthorizationStatus,
  CollectionUrgencyLevel,
  Employee,
  RodovarFleetVehicle,
} from '../types';
import {
  apiCreateCollectionAuthorization,
  apiDeleteCollectionAuthorization,
  apiFetchCollectionAuthorizations,
  apiFetchRodovarFleet,
  apiUpdateCollectionAuthorizationStatus,
} from '../lib/serverApi';
import {
  COLLECTION_AUTH_STATUS_META,
  FLEET_STATUS_META,
  formatIsoDateBr,
} from '../lib/freightClassificationLabels';
import { generateCollectionAuthorizationPdf } from '../lib/collectionAuthPdfGenerator';
import { useNotificationRecord } from '../hooks/useNotificationRecord';

interface AutorizacoesColetaViewProps {
  currentUser: Employee;
  onNavigateToRoutingWithAuth?: (auth: CollectionAuthorizationRecord) => void;
}

export const AutorizacoesColetaView: React.FC<AutorizacoesColetaViewProps> = ({
  currentUser,
  onNavigateToRoutingWithAuth,
}) => {
  const [items, setItems] = useState<CollectionAuthorizationRecord[]>([]);
  const [vehicles, setVehicles] = useState<RodovarFleetVehicle[]>([]);
  const [canApprove, setCanApprove] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<CollectionAuthorizationStatus | 'TODAS'>('TODAS');

  // Nova solicitação modal
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    dataColetaIso: new Date().toISOString().slice(0, 10),
    horarioColeta: '08:30',
    cliente: '',
    clienteCnpj: '',
    origemCidadeUf: 'Salvador/BA',
    enderecoColeta: '',
    destinoCidadeUf: 'Simões Filho/BA',
    enderecoEntrega: '',
    material: '',
    pesoKg: '1500',
    volumes: '4',
    veiculoFrotaId: '',
    motoristaNome: '',
    urgencia: 'NORMAL' as CollectionUrgencyLevel,
    observacoes: '',
  });

  // Modal de rejeição / cancelamento com justificativa obrigatória
  const [decisionTarget, setDecisionTarget] = useState<{
    auth: CollectionAuthorizationRecord;
    targetStatus: 'REJEITADA' | 'CANCELADA';
  } | null>(null);
  const [decisionReason, setDecisionReason] = useState('');
  const [confirmDeleteAuth, setConfirmDeleteAuth] = useState<CollectionAuthorizationRecord | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const [authRes, fleetRes] = await Promise.all([
      apiFetchCollectionAuthorizations(),
      apiFetchRodovarFleet(),
    ]);
    setLoading(false);
    if (!authRes.ok) {
      setErrorMsg(authRes.error || 'Erro ao carregar autorizações de coleta.');
      return;
    }
    setItems(authRes.items);
    setCanApprove(authRes.canApprove);
    if (fleetRes.ok) {
      setVehicles(fleetRes.vehicles);
      setForm((prev) => {
        if (prev.veiculoFrotaId) return prev;
        const firstAvail = fleetRes.vehicles.find((v) => v.statusOperacional === 'DISPONIVEL');
        return firstAvail
          ? {
              ...prev,
              veiculoFrotaId: firstAvail.id,
              motoristaNome: firstAvail.motoristaResponsavelNome,
            }
          : prev;
      });
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const notificationRecord = useNotificationRecord();
  const [highlightedAuthId, setHighlightedAuthId] = useState<string | null>(null);
  useEffect(() => {
    if (!notificationRecord.id || items.length === 0) return;
    const found = items.find((i) => i.id === notificationRecord.id);
    if (found) {
      setStatusFilter('TODAS');
      setHighlightedAuthId(found.id);
      requestAnimationFrame(() => {
        document.getElementById(`auth-card-${found.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
  }, [notificationRecord.id, notificationRecord.revision, items]);

  const counters = useMemo(() => {
    return {
      SOLICITADA: items.filter((i) => i.status === 'SOLICITADA').length,
      EM_ANALISE: items.filter((i) => i.status === 'EM_ANALISE').length,
      AUTORIZADA: items.filter((i) => i.status === 'AUTORIZADA').length,
      EM_COLETA: items.filter((i) => i.status === 'EM_COLETA').length,
      CONCLUIDA: items.filter((i) => i.status === 'CONCLUIDA').length,
      REJEITADA: items.filter((i) => i.status === 'REJEITADA' || i.status === 'CANCELADA').length,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    if (statusFilter === 'TODAS') return items;
    return items.filter((i) => i.status === statusFilter);
  }, [items, statusFilter]);

  const handleSelectVehicleInForm = (vehicleId: string) => {
    const v = vehicles.find((item) => item.id === vehicleId);
    setForm((prev) => ({
      ...prev,
      veiculoFrotaId: vehicleId,
      motoristaNome: v?.motoristaResponsavelNome || prev.motoristaNome,
    }));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    const res = await apiCreateCollectionAuthorization({
      solicitanteSetor: currentUser.department,
      dataColetaIso: form.dataColetaIso,
      horarioColeta: form.horarioColeta,
      cliente: form.cliente,
      clienteCnpj: form.clienteCnpj || undefined,
      origemCidadeUf: form.origemCidadeUf,
      enderecoColeta: form.enderecoColeta,
      destinoCidadeUf: form.destinoCidadeUf,
      enderecoEntrega: form.enderecoEntrega,
      material: form.material,
      pesoKg: Number(form.pesoKg) || 100,
      volumes: Number(form.volumes) || 1,
      veiculoFrotaId: form.veiculoFrotaId,
      motoristaNome: form.motoristaNome || undefined,
      urgencia: form.urgencia,
      observacoes: form.observacoes || undefined,
    });
    setSaving(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Não foi possível criar a solicitação.');
      return;
    }
    setCreateOpen(false);
    setFeedbackMsg(
      `Solicitação ${res.authorization?.protocol} registrada e enviada para aprovação da Expedição/Gestão.`
    );
    await loadAll();
    window.dispatchEvent(new Event('rodovar:workspace-updated'));
  };

  const handleTransition = async (
    auth: CollectionAuthorizationRecord,
    status: CollectionAuthorizationStatus,
    reason?: string
  ) => {
    setSaving(true);
    setErrorMsg(null);
    const res = await apiUpdateCollectionAuthorizationStatus(auth.id, { status, reason });
    setSaving(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Não foi possível atualizar a situação da autorização.');
      return;
    }
    setDecisionTarget(null);
    setDecisionReason('');
    setFeedbackMsg(
      status === 'AUTORIZADA'
        ? `Coleta ${auth.protocol} AUTORIZADA! Veículo ${auth.veiculoPlaca} reservado automaticamente.`
        : `Situação da solicitação ${auth.protocol} atualizada para ${COLLECTION_AUTH_STATUS_META[status].label}.`
    );
    await loadAll();
    window.dispatchEvent(new Event('rodovar:workspace-updated'));
  };

  const handleDeleteAuth = async () => {
    if (!confirmDeleteAuth) return;
    setSaving(true);
    setErrorMsg(null);
    const res = await apiDeleteCollectionAuthorization(confirmDeleteAuth.id);
    setSaving(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Não foi possível excluir a autorização de coleta.');
      return;
    }
    const proto = confirmDeleteAuth.protocol;
    setConfirmDeleteAuth(null);
    setFeedbackMsg(`Autorização de coleta ${proto} excluída.`);
    await loadAll();
    window.dispatchEvent(new Event('rodovar:workspace-updated'));
  };

  return (
    <div className="space-y-6">
      {/* Banner Topo */}
      <div className="rounded-2xl bg-[#080B0D] text-white p-6 border border-[#FFD400]/35 shadow-lg flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[#FFD400] text-xs font-bold uppercase tracking-widest mb-1">
            <ClipboardCheck className="w-4 h-4" />
            Frota Própria • Controle Formal de Liberação Interna
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight">
            Autorizações de Coleta — Carro da Casa
          </h1>
          <p className="text-sm text-zinc-300 mt-1 max-w-2xl">
            Fluxo auditável de solicitação, análise e aprovação de coletas com veículos da Frota Rodovar. A aprovação reserva automaticamente o veículo e emite comprovante interno em PDF.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadAll}
            className="min-h-[42px] px-3.5 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-100 text-xs font-semibold border border-zinc-700 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="min-h-[42px] px-4 py-2.5 rounded-xl bg-[#FFD400] hover:bg-[#f2c900] text-[#080B0D] text-xs font-extrabold flex items-center gap-2 shadow-sm cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Solicitar Coleta — Carro da Casa
          </button>
        </div>
      </div>

      {/* Aviso de Permissão de Aprovação */}
      <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div>
          <strong>Regra de Governança & Fiscal:</strong>{' '}
          {canApprove
            ? 'Seu perfil possui autorização para analisar, aprovar (reservando o veículo) ou rejeitar solicitações de coleta.'
            : 'Você pode solicitar coletas com o Carro da Casa. A aprovação formal é restrita à Expedição, Gestor de Logística, Diretoria ou Administrador.'}{' '}
          A autorização interna não substitui documentos fiscais obrigatórios (CT-e, MDF-e, NF-e).
        </div>
      </div>

      {/* Contadores do Fluxo */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {(
          [
            ['SOLICITADA', 'Solicitadas', counters.SOLICITADA],
            ['EM_ANALISE', 'Em Análise', counters.EM_ANALISE],
            ['AUTORIZADA', 'Autorizadas', counters.AUTORIZADA],
            ['EM_COLETA', 'Em Coleta', counters.EM_COLETA],
            ['CONCLUIDA', 'Concluídas', counters.CONCLUIDA],
            ['REJEITADA', 'Rejeit./Canc.', counters.REJEITADA],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            onClick={() => setStatusFilter(statusFilter === key ? 'TODAS' : (key as any))}
            className={`p-3.5 rounded-xl border text-left transition ${
              statusFilter === key
                ? 'bg-zinc-900 text-white border-zinc-900 shadow-sm'
                : 'bg-white text-zinc-800 border-zinc-200 hover:border-amber-400'
            }`}
          >
            <div className={`text-[11px] font-semibold ${statusFilter === key ? 'text-amber-400' : 'text-zinc-500'}`}>
              {label}
            </div>
            <div className="text-xl font-extrabold mt-0.5">{count}</div>
          </button>
        ))}
      </div>

      {/* Feedback / Erros */}
      {feedbackMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-900">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            {feedbackMsg}
          </div>
          <button type="button" onClick={() => setFeedbackMsg(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-900">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            {errorMsg}
          </div>
          <button type="button" onClick={() => setErrorMsg(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Lista de Autorizações */}
      {loading && items.length === 0 ? (
        <div className="bg-white rounded-xl border border-zinc-200 p-10 text-center text-sm text-zinc-500">
          Carregando autorizações de coleta...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white rounded-xl border border-zinc-200 p-10 text-center space-y-2">
          <div className="text-sm font-bold text-zinc-800">Nenhuma autorização de coleta encontrada.</div>
          <p className="text-xs text-zinc-500">
            Clique em "Solicitar Coleta — Carro da Casa" para reservar um veículo da Frota Rodovar com aprovação formal.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((auth) => {
            const meta = COLLECTION_AUTH_STATUS_META[auth.status];
            return (
              <div
                key={auth.id}
                id={`auth-card-${auth.id}`}
                className={`bg-white rounded-2xl border shadow-sm p-5 space-y-4 ${
                  highlightedAuthId === auth.id ? 'border-[#FFD400] ring-2 ring-[#FFD400]/60' : 'border-zinc-200'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-extrabold px-2.5 py-0.5 rounded bg-zinc-900 text-amber-400">
                        {auth.protocol}
                      </span>
                      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-lg border ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                          auth.urgencia === 'CRITICA'
                            ? 'bg-rose-100 text-rose-800 border-rose-300'
                            : auth.urgencia === 'ALTA'
                            ? 'bg-amber-100 text-amber-900 border-amber-300'
                            : 'bg-zinc-100 text-zinc-700 border-zinc-200'
                        }`}
                      >
                        Urgência: {auth.urgencia}
                      </span>
                      {auth.freteVinculadoProtocol && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200">
                          Frete {auth.freteVinculadoProtocol}
                        </span>
                      )}
                      {auth.rotaVinculadaProtocol && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                          Rota {auth.rotaVinculadaProtocol}
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-extrabold text-zinc-900 mt-1.5">{auth.cliente}</h3>
                    <p className="text-xs text-zinc-600 mt-0.5">
                      Solicitante: <strong>{auth.solicitanteNome}</strong> ({auth.solicitanteSetor}) • Coleta agendada para{' '}
                      <strong>{formatIsoDateBr(auth.dataColetaIso)} às {auth.horarioColeta}</strong>
                    </p>
                  </div>

                  {/* Ações de Workflow e PDF */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void generateCollectionAuthorizationPdf(auth);
                      }}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-[#F8FAFC] hover:bg-slate-100 text-[#080B0D] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Comprovante PDF
                    </button>

                    {canApprove && (auth.status === 'SOLICITADA' || auth.status === 'EM_ANALISE') && (
                      <>
                        {auth.status === 'SOLICITADA' && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleTransition(auth, 'EM_ANALISE')}
                            className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
                          >
                            Colocar em Análise
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleTransition(auth, 'AUTORIZADA')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Autorizar e Reservar Veículo
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => setDecisionTarget({ auth, targetStatus: 'REJEITADA' })}
                          className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-xs font-bold flex items-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Rejeitar
                        </button>
                      </>
                    )}

                    {auth.status === 'AUTORIZADA' && (
                      <>
                        {onNavigateToRoutingWithAuth && (
                          <button
                            type="button"
                            onClick={() => onNavigateToRoutingWithAuth(auth)}
                            className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold flex items-center gap-1.5"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            Criar Rota na Roteirização
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleTransition(auth, 'EM_COLETA')}
                          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                        >
                          Iniciar Coleta
                        </button>
                      </>
                    )}

                    {auth.status === 'EM_COLETA' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleTransition(auth, 'CONCLUIDA')}
                        className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-400 text-xs font-bold"
                      >
                        Concluir Coleta e Liberar Veículo
                      </button>
                    )}

                    {(auth.solicitanteId === currentUser.id ||
                      canApprove ||
                      currentUser.accessLevel === 'ADMINISTRADOR' ||
                      currentUser.accessLevel === 'DIRETORIA') && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setConfirmDeleteAuth(auth)}
                        className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Excluir
                      </button>
                    )}
                  </div>
                </div>

                {/* Detalhes Operacionais */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs bg-zinc-50 rounded-xl p-3.5 border border-zinc-200/80">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-zinc-500">Coleta → Entrega</div>
                    <div className="font-bold text-zinc-900 mt-0.5">
                      {auth.origemCidadeUf} → {auth.destinoCidadeUf}
                    </div>
                    <div className="text-zinc-600 mt-0.5">Coleta: {auth.enderecoColeta}</div>
                    <div className="text-zinc-600">Entrega: {auth.enderecoEntrega}</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-zinc-500">Carga</div>
                    <div className="font-bold text-zinc-900 mt-0.5">{auth.material}</div>
                    <div className="text-zinc-600 mt-0.5">
                      Peso: <strong>{auth.pesoKg.toLocaleString('pt-BR')} kg</strong> • Volumes: <strong>{auth.volumes}</strong>
                    </div>
                    {auth.observacoes && <div className="text-zinc-500 mt-0.5 italic">{auth.observacoes}</div>}
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-zinc-500">Veículo & Aprovação</div>
                    <div className="font-bold text-zinc-900 mt-0.5 flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-amber-600" />
                      {auth.veiculoPlaca} — {auth.veiculoModelo}
                    </div>
                    <div className="text-zinc-600 mt-0.5">Motorista: {auth.motoristaNome}</div>
                    {auth.aprovadoPorNome && (
                      <div className="text-emerald-800 font-semibold mt-1 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        Decisão por {auth.aprovadoPorNome} em {auth.aprovadoEmFormatado}
                      </div>
                    )}
                    {auth.motivoDecisao && (
                      <div className="text-rose-700 font-medium mt-0.5">Motivo: {auth.motivoDecisao}</div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Nova Solicitação */}
      {createOpen && (() => {
        const veic = vehicles.find((v) => v.id === form.veiculoFrotaId);
        const peso = Number(form.pesoKg) || 0;
        const ocup = veic && veic.capacidadeKg ? Math.round((peso / veic.capacidadeKg) * 100) : 0;
        const urg = { NORMAL: 'bg-slate-100 text-slate-700', ALTA: 'bg-amber-100 text-amber-800', CRITICA: 'bg-red-100 text-red-700' }[form.urgencia];
        const inp = 'w-full px-3 py-2.5 rounded-xl border border-zinc-200 bg-white text-sm text-zinc-900 placeholder:text-zinc-400 outline-none focus:border-zinc-900 focus:ring-2 focus:ring-[#FFD400]/40 transition';
        const lab = 'text-[11.5px] font-semibold text-zinc-600 block mb-1';
        const Step = ({ n, title, hint }: { n: number; title: string; hint: string }) => (
          <div className="flex items-start gap-3 mb-3">
            <span className="w-7 h-7 rounded-full bg-zinc-950 text-[#FFD400] text-xs font-black flex items-center justify-center shrink-0">{n}</span>
            <div>
              <h3 className="text-sm font-bold text-zinc-900 leading-tight">{title}</h3>
              <p className="text-[11.5px] text-zinc-500">{hint}</p>
            </div>
          </div>
        );
        return (
          <div className="fixed inset-0 z-50 bg-zinc-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="nova-coleta-title">
            <div className="bg-[#F6F7F9] rounded-3xl w-full max-w-5xl max-h-[92dvh] flex flex-col overflow-hidden shadow-[0_40px_80px_-30px_rgba(0,0,0,.6)]">
              <div className="relative px-6 py-5 bg-[radial-gradient(circle_at_100%_0%,rgba(255,212,0,.18),transparent_45%),linear-gradient(120deg,#07090c,#141a22)] text-white flex items-start gap-4">
                <span className="w-11 h-11 rounded-2xl bg-[#FFD400] text-zinc-950 flex items-center justify-center shrink-0"><Truck className="w-6 h-6" /></span>
                <div className="flex-1 min-w-0">
                  <h2 id="nova-coleta-title" className="text-lg font-black tracking-tight">Nova solicitação de coleta</h2>
                  <p className="text-xs text-zinc-400 mt-0.5">Carro da Casa · veículo da frota RODOVAR · {currentUser.name} ({currentUser.department})</p>
                </div>
                <button type="button" onClick={() => setCreateOpen(false)} aria-label="Fechar" className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={(e) => { if (!form.veiculoFrotaId) { e.preventDefault(); setErrorMsg('Escolha o veículo da frota.'); return; } void handleCreate(e); }} className="flex-1 min-h-0 grid lg:grid-cols-[minmax(0,1fr)_320px]">
                <div className="overflow-y-auto p-5 sm:p-6 space-y-4">
                  <section className="rounded-2xl bg-white border border-zinc-200 p-4 sm:p-5">
                    <Step n={1} title="Cliente e carga" hint="Quem pediu e o que será coletado" />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className={lab}>Cliente *</label>
                        <input required value={form.cliente} onChange={(e) => setForm({ ...form, cliente: e.target.value })} placeholder="Razão social ou nome do cliente" className={inp} />
                      </div>
                      <div>
                        <label className={lab}>Urgência</label>
                        <select value={form.urgencia} onChange={(e) => setForm({ ...form, urgencia: e.target.value as CollectionUrgencyLevel })} className={inp}>
                          <option value="NORMAL">Normal</option>
                          <option value="ALTA">Alta</option>
                          <option value="CRITICA">Crítica</option>
                        </select>
                      </div>
                      <div className="sm:col-span-3">
                        <label className={lab}>Material / carga *</label>
                        <input required value={form.material} onChange={(e) => setForm({ ...form, material: e.target.value })} placeholder="Ex.: bobinas de aço paletizadas, peças industriais" className={inp} />
                      </div>
                      <div>
                        <label className={lab}>Peso (kg) *</label>
                        <input type="number" required min={1} value={form.pesoKg} onChange={(e) => setForm({ ...form, pesoKg: e.target.value })} className={inp} />
                      </div>
                      <div>
                        <label className={lab}>Volumes *</label>
                        <input type="number" required min={1} value={form.volumes} onChange={(e) => setForm({ ...form, volumes: e.target.value })} className={inp} />
                      </div>
                    </div>
                  </section>

                  <section className="rounded-2xl bg-white border border-zinc-200 p-4 sm:p-5">
                    <Step n={2} title="Coleta e entrega" hint="Quando e onde buscar, e para onde levar" />
                    <div className="grid grid-cols-2 gap-3 mb-3">
                      <div>
                        <label className={lab}>Data da coleta *</label>
                        <input type="date" required value={form.dataColetaIso} onChange={(e) => setForm({ ...form, dataColetaIso: e.target.value })} className={inp} />
                      </div>
                      <div>
                        <label className={lab}>Horário *</label>
                        <input type="time" required value={form.horarioColeta} onChange={(e) => setForm({ ...form, horarioColeta: e.target.value })} className={inp} />
                      </div>
                    </div>
                    <div className="relative grid gap-3 pl-6">
                      <span className="absolute left-[7px] top-3 bottom-3 w-px bg-zinc-200" aria-hidden="true" />
                      <div className="relative grid grid-cols-1 sm:grid-cols-[180px_minmax(0,1fr)] gap-3">
                        <span className="absolute -left-6 top-8 w-3.5 h-3.5 rounded-full border-2 border-zinc-900 bg-white" aria-hidden="true" />
                        <div>
                          <label className={lab}>Cidade/UF da coleta *</label>
                          <input required value={form.origemCidadeUf} onChange={(e) => setForm({ ...form, origemCidadeUf: e.target.value })} className={inp} />
                        </div>
                        <div>
                          <label className={lab}>Endereço da coleta *</label>
                          <input required value={form.enderecoColeta} onChange={(e) => setForm({ ...form, enderecoColeta: e.target.value })} placeholder="Rua, nº, bairro, referência" className={inp} />
                        </div>
                      </div>
                      <div className="relative grid grid-cols-1 sm:grid-cols-[180px_minmax(0,1fr)] gap-3">
                        <span className="absolute -left-6 top-8 w-3.5 h-3.5 rounded-full bg-[#FFD400] border-2 border-zinc-900" aria-hidden="true" />
                        <div>
                          <label className={lab}>Cidade/UF da entrega *</label>
                          <input required value={form.destinoCidadeUf} onChange={(e) => setForm({ ...form, destinoCidadeUf: e.target.value })} className={inp} />
                        </div>
                        <div>
                          <label className={lab}>Endereço da entrega *</label>
                          <input required value={form.enderecoEntrega} onChange={(e) => setForm({ ...form, enderecoEntrega: e.target.value })} placeholder="Galpão RODOVAR ou destinatário" className={inp} />
                        </div>
                      </div>
                    </div>
                  </section>

                  <section className="rounded-2xl bg-white border border-zinc-200 p-4 sm:p-5">
                    <Step n={3} title="Veículo e motorista" hint="Escolha um veículo livre da frota própria" />
                    {vehicles.length === 0 ? (
                      <p className="text-sm text-zinc-500 rounded-xl border border-dashed border-zinc-300 p-4 text-center">Nenhum veículo cadastrado na Frota RODOVAR.</p>
                    ) : (
                      <div className="grid sm:grid-cols-2 gap-2.5" role="radiogroup" aria-label="Veículo da frota">
                        {vehicles.map((v) => {
                          const blocked = v.statusOperacional === 'MANUTENCAO' || v.statusOperacional === 'QUEBRADO' || v.statusOperacional === 'INDISPONIVEL';
                          const on = form.veiculoFrotaId === v.id;
                          const meta = FLEET_STATUS_META[v.statusOperacional];
                          return (
                            <button
                              key={v.id}
                              type="button"
                              role="radio"
                              aria-checked={on}
                              disabled={blocked}
                              onClick={() => handleSelectVehicleInForm(v.id)}
                              className={`text-left rounded-xl border p-3 transition flex gap-3 items-start ${on ? 'border-zinc-900 ring-2 ring-[#FFD400]/60 bg-[#FFFBEA]' : 'border-zinc-200 hover:border-zinc-400 bg-white'} disabled:opacity-45 disabled:cursor-not-allowed`}
                            >
                              <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${on ? 'bg-zinc-950 text-[#FFD400]' : 'bg-zinc-100 text-zinc-600'}`}><Truck className="w-4.5 h-4.5" /></span>
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-2">
                                  <b className="text-sm text-zinc-900">{v.placa}</b>
                                  <span className="text-[11px] text-zinc-500">{v.codigoInterno}</span>
                                </span>
                                <span className="block text-xs text-zinc-600 truncate">{v.modelo} · {v.tipoVeiculo} · {(v.capacidadeKg / 1000).toFixed(1)} t</span>
                                <span className={`inline-flex mt-1 px-1.5 py-0.5 rounded-md border text-[10.5px] font-semibold ${meta.badgeClass}`}>{meta.label}</span>
                              </span>
                              {on && <CheckCircle2 className="w-5 h-5 text-zinc-900 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                      <div>
                        <label className={lab}>Motorista</label>
                        <input value={form.motoristaNome} onChange={(e) => setForm({ ...form, motoristaNome: e.target.value })} placeholder="Preenchido pelo veículo escolhido" className={inp} />
                      </div>
                      <div>
                        <label className={lab}>Observações</label>
                        <input value={form.observacoes} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} placeholder="Portaria, contato no local, EPI…" className={inp} />
                      </div>
                    </div>
                  </section>
                </div>

                {/* Resumo ao vivo */}
                <aside className="border-t lg:border-t-0 lg:border-l border-zinc-200 bg-white p-5 sm:p-6 flex flex-col gap-4 overflow-y-auto">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Resumo</span>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${urg}`}>Urgência {form.urgencia === 'CRITICA' ? 'crítica' : form.urgencia === 'ALTA' ? 'alta' : 'normal'}</span>
                  </div>
                  <div>
                    <b className="block text-base text-zinc-900 leading-snug">{form.cliente || 'Cliente não informado'}</b>
                    <span className="text-xs text-zinc-500">{form.material || 'Carga não informada'}</span>
                  </div>
                  <div className="rounded-2xl bg-zinc-950 text-white p-4">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <MapPin className="w-4 h-4 text-zinc-400 shrink-0" /><span className="truncate">{form.origemCidadeUf || '—'}</span>
                    </div>
                    <div className="ml-[7px] my-1 h-4 border-l border-dashed border-zinc-600" />
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <MapPin className="w-4 h-4 text-[#FFD400] shrink-0" /><span className="truncate">{form.destinoCidadeUf || '—'}</span>
                    </div>
                    <div className="mt-3 pt-3 border-t border-white/10 flex items-center gap-2 text-xs text-zinc-300">
                      <Clock className="w-3.5 h-3.5" />
                      {form.dataColetaIso ? form.dataColetaIso.split('-').reverse().join('/') : '—'} às {form.horarioColeta || '—'}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-3"><span className="text-[11px] text-zinc-500">Peso</span><b className="block text-lg text-zinc-900 tabular-nums">{peso.toLocaleString('pt-BR')} kg</b></div>
                    <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-3"><span className="text-[11px] text-zinc-500">Volumes</span><b className="block text-lg text-zinc-900 tabular-nums">{form.volumes || 0}</b></div>
                  </div>
                  <div className="rounded-xl border border-zinc-200 p-3">
                    <span className="text-[11px] text-zinc-500">Veículo</span>
                    {veic ? (
                      <>
                        <b className="block text-sm text-zinc-900">{veic.placa} · {veic.modelo}</b>
                        <div className="mt-2 flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-zinc-100 overflow-hidden"><div className={`h-full rounded-full ${ocup > 100 ? 'bg-red-500' : ocup > 85 ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, ocup)}%` }} /></div>
                          <span className={`text-[11px] font-bold tabular-nums ${ocup > 100 ? 'text-red-600' : 'text-zinc-600'}`}>{ocup}%</span>
                        </div>
                        <span className={`block text-[11px] mt-1 ${ocup > 100 ? 'text-red-600 font-semibold' : 'text-zinc-500'}`}>{ocup > 100 ? 'Peso acima da capacidade do veículo' : `da capacidade (${(veic.capacidadeKg / 1000).toFixed(1)} t)`}</span>
                      </>
                    ) : (
                      <b className="block text-sm text-zinc-400">Escolha um veículo</b>
                    )}
                  </div>
                  <p className="text-[11.5px] text-zinc-500 leading-relaxed">
                    Depois de enviar, a <b className="text-zinc-700">Expedição</b>, a Gestão de Logística ou a Diretoria aprova a coleta. Você recebe o aviso no sino.
                  </p>
                  {errorMsg && <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl p-2.5">{errorMsg}</p>}
                  <div className="mt-auto grid gap-2">
                    <button type="submit" disabled={saving} className="w-full px-5 py-3 rounded-xl bg-[#FFD400] hover:brightness-105 text-zinc-950 text-sm font-black disabled:opacity-60 inline-flex items-center justify-center gap-2">
                      {saving ? 'Enviando…' : <>Enviar solicitação <ClipboardCheck className="w-4 h-4" /></>}
                    </button>
                    <button type="button" onClick={() => setCreateOpen(false)} className="w-full px-4 py-2.5 rounded-xl border border-zinc-200 text-zinc-700 text-sm font-semibold hover:bg-zinc-50">Cancelar</button>
                  </div>
                </aside>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Modal Justificativa de Rejeição */}
      {decisionTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-extrabold text-zinc-900">
              Rejeitar Solicitação {decisionTarget.auth.protocol}
            </h3>
            <p className="text-xs text-zinc-600">
              Informe o motivo obrigatório da decisão. Este registro ficará salvo no histórico auditável da autorização.
            </p>
            <textarea
              rows={3}
              value={decisionReason}
              onChange={(e) => setDecisionReason(e.target.value)}
              placeholder="Descreva o motivo (ex.: veículo alocado em manutenção prioritária ou janela incompatível)..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDecisionTarget(null);
                  setDecisionReason('');
                }}
                className="px-4 py-2 rounded-lg border border-zinc-300 text-xs font-semibold text-zinc-700"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={saving || decisionReason.trim().length < 3}
                onClick={() =>
                  handleTransition(decisionTarget.auth, decisionTarget.targetStatus, decisionReason.trim())
                }
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold"
              >
                Confirmar Rejeição
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDeleteAuth && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-extrabold text-zinc-900">
              Excluir Autorização {confirmDeleteAuth.protocol}?
            </h3>
            <p className="text-xs text-zinc-600">
              O registro de coleta para <strong>{confirmDeleteAuth.cliente}</strong> (veículo{' '}
              <strong>{confirmDeleteAuth.veiculoPlaca}</strong>) será excluído permanentemente e o veículo liberado se estiver reservado.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmDeleteAuth(null)}
                className="px-4 py-2 rounded-lg border border-zinc-300 text-xs font-semibold text-zinc-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleDeleteAuth}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {saving ? 'Excluindo...' : 'Confirmar Exclusão'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
