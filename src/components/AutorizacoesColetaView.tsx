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
      setErrorMsg(res.error || 'Não foi possível atualizar o status da autorização.');
      return;
    }
    setDecisionTarget(null);
    setDecisionReason('');
    setFeedbackMsg(
      status === 'AUTORIZADA'
        ? `Coleta ${auth.protocol} AUTORIZADA! Veículo ${auth.veiculoPlaca} reservado automaticamente.`
        : `Status da solicitação ${auth.protocol} atualizado para ${COLLECTION_AUTH_STATUS_META[status].label}.`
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
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90dvh] overflow-y-auto shadow-2xl">
            <div className="px-6 py-4 bg-zinc-950 text-white flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold">Nova Solicitação — Carro da Casa</h2>
                <p className="text-xs text-zinc-400">
                  Solicitante: {currentUser.name} ({currentUser.department})
                </p>
              </div>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-zinc-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="font-bold text-zinc-700 block mb-1">Cliente *</label>
                  <input
                    required
                    value={form.cliente}
                    onChange={(e) => setForm({ ...form, cliente: e.target.value })}
                    placeholder="Razão Social / Nome do Cliente"
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                  />
                </div>
                <div>
                  <label className="font-bold text-zinc-700 block mb-1">Urgência</label>
                  <select
                    value={form.urgencia}
                    onChange={(e) => setForm({ ...form, urgencia: e.target.value as CollectionUrgencyLevel })}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300 bg-white"
                  >
                    <option value="NORMAL">Normal</option>
                    <option value="ALTA">Alta</option>
                    <option value="CRITICA">Crítica</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="font-bold text-zinc-700 block mb-1">Data Coleta *</label>
                  <input
                    type="date"
                    required
                    value={form.dataColetaIso}
                    onChange={(e) => setForm({ ...form, dataColetaIso: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                  />
                </div>
                <div>
                  <label className="font-bold text-zinc-700 block mb-1">Horário *</label>
                  <input
                    type="time"
                    required
                    value={form.horarioColeta}
                    onChange={(e) => setForm({ ...form, horarioColeta: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                  />
                </div>
                <div>
                  <label className="font-bold text-zinc-700 block mb-1">Peso (kg) *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={form.pesoKg}
                    onChange={(e) => setForm({ ...form, pesoKg: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                  />
                </div>
                <div>
                  <label className="font-bold text-zinc-700 block mb-1">Volumes *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={form.volumes}
                    onChange={(e) => setForm({ ...form, volumes: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-zinc-700 block mb-1">Cidade/UF Coleta *</label>
                  <input
                    required
                    value={form.origemCidadeUf}
                    onChange={(e) => setForm({ ...form, origemCidadeUf: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                  />
                </div>
                <div>
                  <label className="font-bold text-zinc-700 block mb-1">Endereço Completo da Coleta *</label>
                  <input
                    required
                    value={form.enderecoColeta}
                    onChange={(e) => setForm({ ...form, enderecoColeta: e.target.value })}
                    placeholder="Rua, nº, Bairro, Referência"
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-zinc-700 block mb-1">Cidade/UF Entrega *</label>
                  <input
                    required
                    value={form.destinoCidadeUf}
                    onChange={(e) => setForm({ ...form, destinoCidadeUf: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                  />
                </div>
                <div>
                  <label className="font-bold text-zinc-700 block mb-1">Endereço de Entrega *</label>
                  <input
                    required
                    value={form.enderecoEntrega}
                    onChange={(e) => setForm({ ...form, enderecoEntrega: e.target.value })}
                    placeholder="Galpão Rodovar ou Destinatário"
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-zinc-700 block mb-1">Material / Carga *</label>
                <input
                  required
                  value={form.material}
                  onChange={(e) => setForm({ ...form, material: e.target.value })}
                  placeholder="Ex: Bobinas de aço paletizadas / Peças industriais"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-zinc-700 block mb-1">Veículo Solicitado (Frota Rodovar) *</label>
                  <select
                    required
                    value={form.veiculoFrotaId}
                    onChange={(e) => handleSelectVehicleInForm(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300 bg-white"
                  >
                    <option value="">Selecione um veículo próprio...</option>
                    {vehicles.map((v) => {
                      const blocked = v.statusOperacional === 'MANUTENCAO' || v.statusOperacional === 'QUEBRADO' || v.statusOperacional === 'INDISPONIVEL';
                      return (
                        <option key={v.id} value={v.id} disabled={blocked}>
                          {v.codigoInterno} — {v.placa} ({v.modelo} • {(v.capacidadeKg / 1000).toFixed(1)}t) —{' '}
                          {FLEET_STATUS_META[v.statusOperacional].label}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-zinc-700 block mb-1">Motorista</label>
                  <input
                    value={form.motoristaNome}
                    onChange={(e) => setForm({ ...form, motoristaNome: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-zinc-700 block mb-1">Observações</label>
                <textarea
                  rows={2}
                  value={form.observacoes}
                  onChange={(e) => setForm({ ...form, observacoes: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg border border-zinc-300 text-zinc-700 font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold"
                >
                  {saving ? 'Enviando...' : 'Enviar Solicitação de Coleta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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
