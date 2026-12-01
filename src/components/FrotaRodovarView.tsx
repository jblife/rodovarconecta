import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { canManageFleet } from '../lib/permissions';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardList,
  FileText,
  Gauge,
  History,
  Lock,
  LogOut,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Truck,
  Camera,
  User,
  Wrench,
  X,
} from 'lucide-react';
import type {
  Employee,
  FleetVehicleStatus,
  OperationalUnit,
  RodovarFleetVehicle,
} from '../types';
import {
  apiCreateRodovarFleetVehicle,
  apiDeleteRodovarFleetVehicle,
  apiFetchRodovarFleet,
  apiUpdateRodovarFleetVehicle,
  apiUploadFleetVehiclePhoto,
  apiDeleteFleetVehiclePhoto,
} from '../lib/serverApi';
import { prepareMobileUploadFile } from '../lib/mobileFileHelper';

export { FleetVehicleThumb } from './FleetVehicleThumb';
import { FleetVehicleThumb } from './FleetVehicleThumb';

async function readVehiclePhoto(file: File): Promise<string> {
  const prepared = await prepareMobileUploadFile(file, { maxBytes: 3 * 1024 * 1024, maxImageBytes: 600 * 1024 });
  if (!prepared.mimeType.startsWith('image/')) throw new Error('Escolha uma foto (JPEG, PNG ou WebP).');
  return prepared.dataUrl;
}
import { FLEET_STATUS_META, formatIsoDateBr } from '../lib/freightClassificationLabels';
import { formatBRLFromCentavos } from '../lib/expeditionValidation';
import { useNotificationRecord } from '../hooks/useNotificationRecord';

interface FrotaRodovarViewProps {
  currentUser: Employee;
  onNavigate?: (section: any) => void;
}

export const FrotaRodovarView: React.FC<FrotaRodovarViewProps> = ({
  currentUser,
  onNavigate,
}) => {
  // Cadastro/edição da frota: somente Diretoria e Gerentes
  const canManage = canManageFleet(currentUser);
  const [vehicles, setVehicles] = useState<RodovarFleetVehicle[]>([]);
  const [failedCardPhotos, setFailedCardPhotos] = useState<Record<string, boolean>>({});
  const [kpis, setKpis] = useState({
    totalVeiculos: 0,
    disponiveis: 0,
    emOperacao: 0,
    emManutencao: 0,
    ociosos: 0,
    viagensConcluidasTotal: 0,
    taxaUtilizacaoPercentual: 0,
  });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<FleetVehicleStatus | 'TODOS'>('TODOS');
  const [unitFilter, setUnitFilter] = useState<OperationalUnit | 'TODAS'>('TODAS');

  const [selectedVehicle, setSelectedVehicle] = useState<RodovarFleetVehicle | null>(null);
  const [detailTab, setDetailTab] = useState<'resumo' | 'viagens' | 'documentos' | 'manutencao'>('resumo');
  const [confirmDeleteVehicle, setConfirmDeleteVehicle] = useState<RodovarFleetVehicle | null>(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [deletePasswordError, setDeletePasswordError] = useState<string | null>(null);

  useEffect(() => {
    setDeletePassword('');
    setDeletePasswordError(null);
  }, [confirmDeleteVehicle?.id]);

  // Novo Veículo Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newPhoto, setNewPhoto] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [newForm, setNewForm] = useState({
    placa: '',
    placaCarreta: '',
    modelo: '',
    tipoVeiculo: 'Truck Baú',
    tipoCarroceria: 'Baú Seco',
    capacidadeKg: '14500',
    capacidadeVolumeM3: '60',
    alturaMetros: '3.85',
    eixos: '3',
    motoristaResponsavelNome: '',
    motoristaResponsavelCpf: '',
    motoristaResponsavelTelefone: '',
    quilometragemAtualKm: '0',
    unidadeBase: 'BA - Salvador' as OperationalUnit,
    observacoes: '',
  });

  // Nova Manutenção Form
  const [maintForm, setMaintForm] = useState({
    tipo: 'PREVENTIVA' as 'PREVENTIVA' | 'CORRETIVA' | 'PNEUS' | 'REVISAO',
    descricao: '',
    kmNoMomento: '',
    custoReais: '',
    oficina: '',
    status: 'CONCLUIDA' as 'CONCLUIDA' | 'EM_ANDAMENTO' | 'AGENDADA',
  });

  const loadFleet = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const res = await apiFetchRodovarFleet();
    setLoading(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Não foi possível carregar os veículos da Frota Rodovar.');
      return;
    }
    setVehicles(res.vehicles);
    if (res.kpis) setKpis(res.kpis);
    setSelectedVehicle((prev) =>
      prev ? res.vehicles.find((v) => v.id === prev.id) || null : null
    );
  }, []);

  useEffect(() => {
    loadFleet();
  }, [loadFleet]);

  const notificationRecord = useNotificationRecord();
  useEffect(() => {
    if (!notificationRecord.id || vehicles.length === 0) return;
    const found = vehicles.find((v) => v.id === notificationRecord.id);
    if (found) {
      setSelectedVehicle(found);
      setDetailTab('resumo');
    }
  }, [notificationRecord.id, notificationRecord.revision, vehicles]);

  useEffect(() => {
    if (!selectedVehicle && !createOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (createOpen) {
          setCreateOpen(false);
        } else if (selectedVehicle) {
          setSelectedVehicle(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedVehicle, createOpen]);

  const filteredVehicles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vehicles.filter((v) => {
      if (statusFilter !== 'TODOS' && v.statusOperacional !== statusFilter) return false;
      if (unitFilter !== 'TODAS' && v.unidadeBase !== unitFilter) return false;
      if (q) {
        const hay = `${v.codigoInterno} ${v.placa} ${v.placaCarreta || ''} ${v.modelo} ${v.tipoVeiculo} ${v.motoristaResponsavelNome}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [vehicles, search, statusFilter, unitFilter]);

  const handleCreateVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    const res = await apiCreateRodovarFleetVehicle({
      placa: newForm.placa,
      placaCarreta: newForm.placaCarreta || undefined,
      modelo: newForm.modelo,
      tipoVeiculo: newForm.tipoVeiculo,
      tipoCarroceria: newForm.tipoCarroceria,
      capacidadeKg: Number(newForm.capacidadeKg) || 14000,
      capacidadeVolumeM3: Number(newForm.capacidadeVolumeM3) || 55,
      alturaMetros: Number(newForm.alturaMetros) || 3.85,
      eixos: Number(newForm.eixos) || 3,
      motoristaResponsavelNome: newForm.motoristaResponsavelNome || 'A definir',
      motoristaResponsavelCpf: newForm.motoristaResponsavelCpf || undefined,
      motoristaResponsavelTelefone: newForm.motoristaResponsavelTelefone || undefined,
      quilometragemAtualKm: Number(newForm.quilometragemAtualKm) || 0,
      unidadeBase: newForm.unidadeBase,
      observacoes: newForm.observacoes || undefined,
    });
    if (res.ok && res.vehicle?.id && newPhoto) {
      const up = await apiUploadFleetVehiclePhoto(res.vehicle.id, newPhoto);
      if (!up.ok) setErrorMsg(`Veículo cadastrado, mas a foto não foi salva: ${up.error || 'tente novamente pelo detalhe do veículo.'}`);
    }
    setSaving(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Erro ao cadastrar veículo.');
      return;
    }
    setCreateOpen(false);
    setNewPhoto(null);
    setNewForm({
      placa: '',
      placaCarreta: '',
      modelo: '',
      tipoVeiculo: 'Truck Baú',
      tipoCarroceria: 'Baú Seco',
      capacidadeKg: '14500',
      capacidadeVolumeM3: '60',
      alturaMetros: '3.85',
      eixos: '3',
      motoristaResponsavelNome: '',
      motoristaResponsavelCpf: '',
      motoristaResponsavelTelefone: '',
      quilometragemAtualKm: '0',
      unidadeBase: 'BA - Salvador',
      observacoes: '',
    });
    setFeedbackMsg(`Veículo ${res.vehicle?.placa} cadastrado na Frota Rodovar.`);
    await loadFleet();
  };

  const handleVehiclePhotoChange = async (vehicle: RodovarFleetVehicle, file?: File | null) => {
    if (!file) return;
    setPhotoBusy(true);
    setErrorMsg(null);
    try {
      const dataUrl = await readVehiclePhoto(file);
      const up = await apiUploadFleetVehiclePhoto(vehicle.id, dataUrl);
      if (!up.ok || !up.vehicle) throw new Error(up.error || 'Não foi possível salvar a foto.');
      setSelectedVehicle((prev) => (prev && prev.id === vehicle.id ? { ...prev, fotoUrl: up.vehicle!.fotoUrl } : prev));
      setVehicles((prev) => prev.map((v) => (v.id === vehicle.id ? { ...v, fotoUrl: up.vehicle!.fotoUrl } : v)));
      setFeedbackMsg(`Foto do veículo ${vehicle.placa} atualizada.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao enviar a foto.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleVehiclePhotoRemove = async (vehicle: RodovarFleetVehicle) => {
    setPhotoBusy(true);
    const res = await apiDeleteFleetVehiclePhoto(vehicle.id);
    setPhotoBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Não foi possível remover a foto.');
      return;
    }
    setSelectedVehicle((prev) => (prev && prev.id === vehicle.id ? { ...prev, fotoUrl: undefined } : prev));
    setVehicles((prev) => prev.map((v) => (v.id === vehicle.id ? { ...v, fotoUrl: undefined } : v)));
    setFeedbackMsg(`Foto do veículo ${vehicle.placa} removida.`);
  };

  const handleStatusChange = async (vehicle: RodovarFleetVehicle, nextStatus: FleetVehicleStatus) => {
    setSaving(true);
    setErrorMsg(null);
    const res = await apiUpdateRodovarFleetVehicle(vehicle.id, { statusOperacional: nextStatus });
    setSaving(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Não foi possível atualizar a situação operacional do veículo.');
      return;
    }
    setFeedbackMsg(`Situação do veículo ${vehicle.placa} alterada para ${FLEET_STATUS_META[nextStatus].label}.`);
    await loadFleet();
  };

  const handleDeleteVehicle = async () => {
    if (!confirmDeleteVehicle) return;
    if (!deletePassword.trim()) {
      setDeletePasswordError('Informe sua senha de acesso para confirmar a exclusão.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    setDeletePasswordError(null);
    const res = await apiDeleteRodovarFleetVehicle(confirmDeleteVehicle.id, deletePassword);
    setSaving(false);
    if (!res.ok) {
      const msg = res.error || 'Não foi possível excluir o veículo da Frota Rodovar.';
      setDeletePasswordError(msg);
      setErrorMsg(msg);
      return;
    }
    const label = `${confirmDeleteVehicle.codigoInterno} (${confirmDeleteVehicle.placa})`;
    if (selectedVehicle?.id === confirmDeleteVehicle.id) {
      setSelectedVehicle(null);
    }
    setConfirmDeleteVehicle(null);
    setDeletePassword('');
    setDeletePasswordError(null);
    setFeedbackMsg(`Veículo ${label} excluído da Frota Rodovar.`);
    await loadFleet();
  };

  const handleAddMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVehicle || !maintForm.descricao.trim()) return;
    setSaving(true);
    setErrorMsg(null);
    const custoNum = Number(String(maintForm.custoReais || '0').replace(/\./g, '').replace(',', '.')) || 0;
    const res = await apiUpdateRodovarFleetVehicle(selectedVehicle.id, {
      novaManutencao: {
        tipo: maintForm.tipo,
        descricao: maintForm.descricao.trim(),
        kmNoMomento: Number(maintForm.kmNoMomento) || selectedVehicle.quilometragemAtualKm,
        custoCentavos: Math.round(custoNum * 100),
        oficina: maintForm.oficina.trim() || undefined,
        status: maintForm.status,
      },
    });
    setSaving(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Falha ao registrar manutenção.');
      return;
    }
    setMaintForm({
      tipo: 'PREVENTIVA',
      descricao: '',
      kmNoMomento: '',
      custoReais: '',
      oficina: '',
      status: 'CONCLUIDA',
    });
    setFeedbackMsg(`Manutenção registrada no prontuário do veículo ${selectedVehicle.placa}.`);
    await loadFleet();
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho Institucional */}
      <div className="relative overflow-hidden rounded-2xl bg-[#080B0D] text-white p-6 border border-slate-800 shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-[#FFD400] text-xs font-bold tracking-wide mb-1">
              <Truck className="w-4 h-4" />
              <span>Frota Própria · Controle Patrimonial e Operacional</span>
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white">Frota Rodovar</h1>
            <p className="text-sm text-slate-300 mt-1 max-w-2xl">
              Gestão de veículos próprios da empresa, disponibilidade operacional sem conflitos, vencimentos documentais, manutenções e histórico real de viagens calculado dos fretes executados.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {onNavigate && (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('autorizacoes_coleta')}
                  className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold border border-slate-700 flex items-center gap-2 transition whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ClipboardList className="w-4 h-4 text-[#FFD400]" />
                  Autorizações de Coleta
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('roteirizacao')}
                  className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold border border-slate-700 flex items-center gap-2 transition whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MapPin className="w-4 h-4 text-[#FFD400]" />
                  Abrir Roteirização
                </button>
              </>
            )}
            {canManage && <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="px-4 py-2.5 rounded-xl bg-[#FFD400] hover:bg-[#ffe033] text-[#080B0D] text-xs font-bold flex items-center gap-2 shadow-sm transition whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Cadastrar Veículo Próprio
            </button>}
          </div>
        </div>
      </div>

      {/* KPIs de Utilização da Frota */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">Taxa de Utilização</div>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-extrabold text-slate-900">{kpis.taxaUtilizacaoPercentual}%</span>
            <span className="text-xs text-slate-500">{kpis.emOperacao}/{kpis.totalVeiculos} ativos</span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-gray-100 overflow-hidden">
            <div
              className="h-full bg-[#FFD400] rounded-full transition-all"
              style={{ width: `${Math.min(100, kpis.taxaUtilizacaoPercentual)}%` }}
            />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">Disponíveis (Ociosos)</div>
          <div className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">{kpis.disponiveis}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Prontos para coleta ou frete</div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">Reservados / Em Rota</div>
          <div className="mt-1 text-2xl font-extrabold text-indigo-700 tabular-nums">{kpis.emOperacao}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Bloqueados contra dupla escala</div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">Em Manutenção / Parados</div>
          <div className="mt-1 text-2xl font-extrabold text-rose-700 tabular-nums">{kpis.emManutencao}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Indisponíveis para escalação</div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-xs col-span-2 lg:col-span-1">
          <div className="text-xs font-semibold text-slate-500">Viagens Concluídas</div>
          <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">{kpis.viagensConcluidasTotal}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Base real de fretes do sistema</div>
        </div>
      </div>

      {/* Feedback / Erros */}
      {feedbackMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-900">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            {feedbackMsg}
          </div>
          <button type="button" onClick={() => setFeedbackMsg(null)} className="text-emerald-700 hover:text-emerald-950 cursor-pointer">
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
          <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-700 hover:text-rose-950 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Barra de Filtros */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-xs flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por placa, código interno, modelo ou motorista..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-gray-300 bg-[#F8FAFC] text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-3 py-2 text-xs font-semibold rounded-lg border border-gray-300 bg-white text-slate-700"
          >
            <option value="TODOS">Situação: Todas</option>
            <option value="DISPONIVEL">Disponível</option>
            <option value="RESERVADO">Reservado</option>
            <option value="EM_COLETA">Em Coleta</option>
            <option value="EM_TRANSITO">Em Trânsito</option>
            <option value="MANUTENCAO">Manutenção</option>
            <option value="QUEBRADO">Veículo quebrado</option>
            <option value="INDISPONIVEL">Indisponível</option>
          </select>
          <select
            value={unitFilter}
            onChange={(e) => setUnitFilter(e.target.value as any)}
            className="px-3 py-2 text-xs font-semibold rounded-lg border border-gray-300 bg-white text-slate-700"
          >
            <option value="TODAS">Unidade Base: Todas</option>
            <option value="BA - Salvador">BA - Salvador</option>
            <option value="SP - Guarulhos">SP - Guarulhos</option>
          </select>
          <button
            type="button"
            onClick={loadFleet}
            className="px-3 py-2 rounded-lg border border-gray-300 bg-[#F3F5F7] hover:bg-gray-200/70 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </div>

      {/* Grid de Cards dos Veículos */}
      {loading && vehicles.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center text-sm text-slate-500">
          Carregando frota própria Rodovar...
        </div>
      ) : filteredVehicles.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center text-sm text-slate-500">
          Nenhum veículo encontrado com os filtros selecionados.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredVehicles.map((v) => {
            const st = FLEET_STATUS_META[v.statusOperacional];
            return (
              <div
                key={v.id}
                className="bg-white rounded-2xl border border-gray-200 shadow-xs hover:shadow-md transition flex flex-col justify-between overflow-hidden"
              >
                {/* Capa com a foto do veículo */}
                <div className="relative h-44 bg-gradient-to-br from-[#080B0D] to-[#1f2833] overflow-hidden">
                  {v.fotoUrl && !failedCardPhotos[v.id] ? (
                    <img
                      src={v.fotoUrl}
                      alt={`Foto do veículo ${v.placa}`}
                      loading="lazy"
                      decoding="async"
                      onError={() => setFailedCardPhotos((prev) => ({ ...prev, [v.id]: true }))}
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  ) : (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-[#FFD400]">
                      <Truck className="w-12 h-12 opacity-80" />
                      <span className="text-[11px] font-semibold text-slate-300">Sem foto do veículo</span>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/30" />
                  <div className="absolute left-3 top-3 flex flex-wrap items-center gap-1.5 max-w-[60%]">
                    <span className="text-xs font-bold px-2 py-0.5 rounded bg-[#080B0D] text-[#FFD400] font-mono shadow">
                      {v.codigoInterno}
                    </span>
                    {v.exemplo && (
                      <span
                        className="text-[9px] font-black px-1.5 py-0.5 rounded bg-white/90 text-zinc-700"
                        title="Veículo de exemplo criado automaticamente — não é frota real"
                      >
                        EXEMPLO
                      </span>
                    )}
                  </div>
                  <span
                    className={`absolute right-3 top-3 inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-lg border whitespace-nowrap shadow ${st.badgeClass}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${st.dotClass}`} />
                    {st.label}
                  </span>
                  {canManage && <label
                    className={`absolute right-3 bottom-3 inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-white/90 hover:bg-white text-slate-900 shadow cursor-pointer ${
                      photoBusy ? 'opacity-60 pointer-events-none' : ''
                    }`}
                    title={v.fotoUrl ? 'Trocar a foto do veículo' : 'Adicionar foto do veículo'}
                  >
                    <Camera className="w-3.5 h-3.5" />
                    {v.fotoUrl ? 'Trocar foto' : 'Adicionar foto'}
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => {
                        void handleVehiclePhotoChange(v, e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>}
                </div>

                <div className="p-5 space-y-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-lg font-extrabold tracking-wide text-slate-900 font-mono tabular-nums">
                        {v.placa}
                      </span>
                      {v.placaCarreta && (
                        <span className="text-xs font-semibold text-slate-500 font-mono">+ {v.placaCarreta}</span>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-slate-800 mt-0.5">{v.modelo}</h3>
                    <p className="text-xs text-slate-500">
                      {v.tipoVeiculo} · {v.tipoCarroceria} · {v.unidadeBase}
                    </p>
                  </div>

                  {/* Capacidade e Dimensões */}
                  <div className="grid grid-cols-3 gap-2 bg-[#F8FAFC] rounded-xl p-2.5 border border-gray-200/80 text-center tabular-nums">
                    <div>
                      <div className="text-[11px] font-medium text-slate-500">Capacidade</div>
                      <div className="text-xs font-extrabold text-slate-900">
                        {(v.capacidadeKg / 1000).toFixed(1)} t
                      </div>
                    </div>
                    <div className="border-x border-gray-200">
                      <div className="text-[11px] font-medium text-slate-500">Volume</div>
                      <div className="text-xs font-extrabold text-slate-900">{v.capacidadeVolumeM3} m³</div>
                    </div>
                    <div>
                      <div className="text-[11px] font-medium text-slate-500">Altura / Eixos</div>
                      <div className="text-xs font-extrabold text-slate-900">
                        {v.alturaMetros.toFixed(2)}m · {v.eixos}e
                      </div>
                    </div>
                  </div>

                  {/* Motorista & KM */}
                  <div className="space-y-1.5 text-xs text-slate-700">
                    <div className="flex items-center gap-2">
                      <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="font-semibold">{v.motoristaResponsavelNome}</span>
                      {v.motoristaResponsavelTelefone && (
                        <span className="text-slate-500">· {v.motoristaResponsavelTelefone}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Gauge className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="tabular-nums">Hodômetro: <strong>{v.quilometragemAtualKm.toLocaleString('pt-BR')} km</strong></span>
                    </div>
                  </div>

                  {/* ÚLTIMA DATA DO FRETE (Real, calculada do banco) */}
                  <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-3 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-amber-900 flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        Último Frete Concluído:
                      </span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        {v.ultimoFreteDataIso ? formatIsoDateBr(v.ultimoFreteDataIso) : 'Sem registro'}
                        {v.ultimoFreteProtocol ? ` (${v.ultimoFreteProtocol})` : ''}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-700">
                      <span>Última Coleta:</span>
                      <span className="font-semibold tabular-nums">
                        {v.ultimaColetaDataIso ? formatIsoDateBr(v.ultimaColetaDataIso) : 'Sem registro'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-700">
                      <span>Próxima Operação:</span>
                      <span className="font-semibold tabular-nums">
                        {v.proximaColetaDataIso
                          ? `${formatIsoDateBr(v.proximaColetaDataIso)}${v.proximaColetaProtocol ? ` (${v.proximaColetaProtocol})` : ''}`
                          : 'Livre na agenda'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Rodapé de Ações */}
                <div className="px-5 py-3 bg-[#F3F5F7] border-t border-gray-200 flex items-center justify-between gap-2">
                  <select
                    value={v.statusOperacional}
                    disabled={saving || !canManage}
                    onChange={(e) => handleStatusChange(v, e.target.value as FleetVehicleStatus)}
                    className="text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white text-slate-800"
                    title="Alterar situação operacional do veículo"
                  >
                    <option value="DISPONIVEL">Disponível</option>
                    <option value="RESERVADO">Reservado</option>
                    <option value="EM_COLETA">Em Coleta</option>
                    <option value="EM_TRANSITO">Em Trânsito</option>
                    <option value="MANUTENCAO">Manutenção</option>
                    <option value="QUEBRADO">Veículo quebrado</option>
                    <option value="INDISPONIVEL">Indisponível</option>
                  </select>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {canManage && <button
                      type="button"
                      onClick={() => setConfirmDeleteVehicle(v)}
                      title="Excluir veículo da frota"
                      className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1 transition whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Excluir
                    </button>}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedVehicle(v);
                        setDetailTab('resumo');
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-[#080B0D] hover:bg-slate-800 text-[#FFD400] text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Prontuário & Histórico
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal de Prontuário Completo do Veículo */}
      {selectedVehicle && (() => {
        const selectedStatus = FLEET_STATUS_META[selectedVehicle.statusOperacional];
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="vehicle-modal-title"
            onClick={() => setSelectedVehicle(null)}
            className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl border border-gray-200 max-w-4xl w-full max-h-[90dvh] overflow-hidden shadow-2xl flex flex-col"
            >
              {/* Cabeçalho Executivo */}
              <div className="px-6 py-5 bg-[#080B0D] text-white border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="shrink-0 flex flex-col items-center gap-1">
                    <label
                      className={`relative cursor-pointer group ${photoBusy || !canManage ? 'pointer-events-none' : ''} ${photoBusy ? 'opacity-60' : ''}`}
                      title={selectedVehicle.fotoUrl ? 'Trocar foto do veículo' : 'Adicionar foto do veículo'}
                    >
                      <FleetVehicleThumb vehicle={selectedVehicle} size={72} className="ring-2 ring-[#FFD400]" />
                      <span className="absolute inset-x-0 bottom-0 text-[9px] font-black text-center bg-black/70 text-[#FFD400] rounded-b-xl py-0.5">
                        {photoBusy ? 'Enviando…' : selectedVehicle.fotoUrl ? 'Trocar' : '+ Foto'}
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/*"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          void handleVehiclePhotoChange(selectedVehicle, file);
                        }}
                      />
                    </label>
                    {selectedVehicle.fotoUrl && !photoBusy && (
                      <button type="button" onClick={() => void handleVehiclePhotoRemove(selectedVehicle)} className="text-[10px] text-slate-400 hover:text-red-400 underline">
                        remover
                      </button>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-extrabold px-2 py-0.5 rounded bg-[#FFD400] text-[#080B0D] font-mono tracking-wide shrink-0">
                        {selectedVehicle.codigoInterno}
                      </span>
                      <h2
                        id="vehicle-modal-title"
                        className="text-lg sm:text-xl font-extrabold tracking-tight text-white truncate"
                      >
                        <span className="font-mono tabular-nums">{selectedVehicle.placa}</span>
                        {selectedVehicle.placaCarreta ? ` / ${selectedVehicle.placaCarreta}` : ''} — {selectedVehicle.modelo}
                      </h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300 mt-1">
                      <span>{selectedVehicle.tipoVeiculo}</span>
                      <span aria-hidden="true" className="text-slate-500">·</span>
                      <span>{selectedVehicle.tipoCarroceria}</span>
                      <span aria-hidden="true" className="text-slate-500">·</span>
                      <span>{selectedVehicle.unidadeBase}</span>
                      <span aria-hidden="true" className="text-slate-500">·</span>
                      <span className="font-semibold text-white">{selectedStatus.label}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  {canManage && <button
                    type="button"
                    onClick={() => setConfirmDeleteVehicle(selectedVehicle)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/30 text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    Excluir
                  </button>}
                  <button
                    type="button"
                    onClick={() => setSelectedVehicle(null)}
                    aria-label="Sair do prontuário do veículo"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400]"
                  >
                    <X className="w-4 h-4" />
                    Sair
                  </button>
                </div>
              </div>

              {/* Abas do Prontuário */}
              <div className="px-6 py-3 border-b border-gray-200 bg-[#F3F5F7] flex items-center gap-1.5 overflow-x-auto shrink-0">
                {[
                  { id: 'resumo', label: 'Especificações & Datas', icon: Truck },
                  { id: 'viagens', label: `Histórico de Viagens (${selectedVehicle.historicoViagens?.length || 0})`, icon: History },
                  { id: 'documentos', label: `Documentos (${selectedVehicle.documentos.length})`, icon: FileText },
                  { id: 'manutencao', label: `Manutenção (${selectedVehicle.historicoManutencao.length})`, icon: Wrench },
                ].map((t) => {
                  const Icon = t.icon;
                  const active = detailTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id as any)}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[#080B0D] text-[#FFD400] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {/* Corpo Rolável */}
              <div className="p-6 overflow-y-auto space-y-6 bg-white flex-1">
                {detailTab === 'resumo' && (
                  <div className="space-y-6">
                    {/* Faixa Única de Indicadores Operacionais (Sem Caixas Aninhadas) */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-gray-200 rounded-xl border border-gray-200 bg-[#F8FAFC] overflow-hidden">
                      <div className="p-4">
                        <div className="text-xs font-medium text-slate-500">Último frete</div>
                        <div className="text-base font-bold text-slate-900 mt-1 tabular-nums">
                          {selectedVehicle.ultimoFreteDataIso
                            ? formatIsoDateBr(selectedVehicle.ultimoFreteDataIso)
                            : 'Sem registro'}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {selectedVehicle.ultimoFreteProtocol || 'Sem conclusão'}
                        </div>
                      </div>
                      <div className="p-4">
                        <div className="text-xs font-medium text-slate-500">Última coleta</div>
                        <div className="text-base font-bold text-slate-900 mt-1 tabular-nums">
                          {selectedVehicle.ultimaColetaDataIso
                            ? formatIsoDateBr(selectedVehicle.ultimaColetaDataIso)
                            : 'Sem registro'}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">Registro operacional</div>
                      </div>
                      <div className="p-4">
                        <div className="text-xs font-medium text-slate-500">Próxima operação</div>
                        <div className="text-base font-bold text-slate-900 mt-1 tabular-nums">
                          {selectedVehicle.proximaColetaDataIso
                            ? formatIsoDateBr(selectedVehicle.proximaColetaDataIso)
                            : 'Sem registro'}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {selectedVehicle.proximaColetaProtocol || 'Agenda livre'}
                        </div>
                      </div>
                      <div className="p-4">
                        <div className="text-xs font-medium text-slate-500">Viagens concluídas</div>
                        <div className="text-base font-bold text-emerald-700 mt-1 tabular-nums">
                          {selectedVehicle.totalViagensRealizadas || 0}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">Histórico consolidado</div>
                      </div>
                    </div>

                    {/* Especificações Técnicas & Motorista Titular */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
                        <div className="px-5 py-3.5 bg-[#F8FAFC] border-b border-gray-200 flex items-center justify-between">
                          <h3 className="text-sm font-bold text-slate-900">Dimensões e Capacidade</h3>
                          <span className="text-xs text-slate-500">{selectedVehicle.tipoCarroceria}</span>
                        </div>
                        <dl className="divide-y divide-gray-100 px-5 text-sm">
                          <div className="py-3 flex items-center justify-between gap-4">
                            <dt className="text-slate-500">Capacidade de carga</dt>
                            <dd className="font-semibold text-slate-900 tabular-nums">
                              {selectedVehicle.capacidadeKg.toLocaleString('pt-BR')} kg
                            </dd>
                          </div>
                          <div className="py-3 flex items-center justify-between gap-4">
                            <dt className="text-slate-500">Volume útil</dt>
                            <dd className="font-semibold text-slate-900 tabular-nums">
                              {selectedVehicle.capacidadeVolumeM3} m³
                            </dd>
                          </div>
                          <div className="py-3 flex items-center justify-between gap-4">
                            <dt className="text-slate-500">Dimensões (A × L × C)</dt>
                            <dd className="font-semibold text-slate-900 tabular-nums">
                              {selectedVehicle.alturaMetros}m × {selectedVehicle.larguraMetros}m × {selectedVehicle.comprimentoMetros}m
                            </dd>
                          </div>
                          <div className="py-3 flex items-center justify-between gap-4">
                            <dt className="text-slate-500">Configuração de eixos</dt>
                            <dd className="font-semibold text-slate-900 tabular-nums">
                              {selectedVehicle.eixos} eixos
                            </dd>
                          </div>
                          <div className="py-3 flex items-center justify-between gap-4">
                            <dt className="text-slate-500">Hodômetro atual</dt>
                            <dd className="font-semibold text-slate-900 tabular-nums">
                              {selectedVehicle.quilometragemAtualKm.toLocaleString('pt-BR')} km
                            </dd>
                          </div>
                        </dl>
                      </div>

                      <div className="rounded-xl border border-gray-200 bg-white overflow-hidden flex flex-col">
                        <div className="px-5 py-3.5 bg-[#F8FAFC] border-b border-gray-200 flex items-center justify-between">
                          <h3 className="text-sm font-bold text-slate-900">Motorista Titular</h3>
                          <span className="text-xs text-slate-500">{selectedVehicle.unidadeBase}</span>
                        </div>
                        <dl className="divide-y divide-gray-100 px-5 text-sm">
                          <div className="py-3 flex items-center justify-between gap-4">
                            <dt className="text-slate-500">Nome completo</dt>
                            <dd className="font-semibold text-slate-900 text-right">
                              {selectedVehicle.motoristaResponsavelNome}
                            </dd>
                          </div>
                          <div className="py-3 flex items-center justify-between gap-4">
                            <dt className="text-slate-500">CPF</dt>
                            <dd className="font-semibold text-slate-900 font-mono tabular-nums">
                              {selectedVehicle.motoristaResponsavelCpf || 'Não informado'}
                            </dd>
                          </div>
                          <div className="py-3 flex items-center justify-between gap-4">
                            <dt className="text-slate-500">Telefone</dt>
                            <dd className="font-semibold text-slate-900 tabular-nums">
                              {selectedVehicle.motoristaResponsavelTelefone || 'Não informado'}
                            </dd>
                          </div>
                        </dl>
                        <div className="px-5 py-3.5 mt-auto border-t border-gray-100 bg-[#F8FAFC]">
                          <div className="text-xs font-semibold text-slate-700 mb-1">Observações operacionais</div>
                          <p className="text-xs leading-relaxed text-slate-600">
                            {selectedVehicle.observacoes || 'Nenhuma observação cadastrada para este veículo.'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {detailTab === 'viagens' && (
                  <div className="space-y-3">
                    {(!selectedVehicle.historicoViagens || selectedVehicle.historicoViagens.length === 0) ? (
                      <div className="text-center py-10 px-6 text-sm text-slate-500 border border-dashed border-gray-300 bg-[#F8FAFC] rounded-xl">
                        Nenhuma viagem vinculada à placa <strong className="text-slate-800 font-mono">{selectedVehicle.placa}</strong> registrada nos fretes até o momento.
                      </div>
                    ) : (
                      <div className="rounded-xl border border-gray-200 divide-y divide-gray-200 overflow-hidden">
                        {selectedVehicle.historicoViagens.map((h) => (
                          <div
                            key={h.freightId}
                            className="p-4 bg-white hover:bg-[#F8FAFC] transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                          >
                            <div>
                              <div className="font-bold text-slate-900 text-sm">
                                {h.protocol} — {h.cliente}
                              </div>
                              <div className="text-slate-600 mt-0.5">
                                {h.origemCidadeUf} → {h.destinoCidadeUf}
                              </div>
                            </div>
                            <div className="sm:text-right shrink-0">
                              <div className="font-semibold text-slate-800 tabular-nums">
                                Coleta: {formatIsoDateBr(h.dataColetaIso)} · Prev.: {formatIsoDateBr(h.dataEntregaIso)}
                              </div>
                              <div className="text-slate-500 mt-1 font-semibold">
                                Situação: <span className="text-slate-800">{h.situacaoOperacional}</span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {detailTab === 'documentos' && (
                  <div className="space-y-3">
                    {selectedVehicle.documentos.length === 0 ? (
                      <div className="text-center py-10 px-6 text-sm text-slate-500 border border-dashed border-gray-300 bg-[#F8FAFC] rounded-xl">
                        Nenhum documento cadastrado para este veículo.
                      </div>
                    ) : (
                      <div className="rounded-xl border border-gray-200 divide-y divide-gray-200 overflow-hidden">
                        {selectedVehicle.documentos.map((doc) => (
                          <div
                            key={doc.id}
                            className="p-4 bg-white flex items-center justify-between gap-4 text-xs"
                          >
                            <div className="flex items-start gap-3">
                              <ShieldCheck className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                              <div>
                                <div className="font-bold text-slate-900 text-sm">
                                  {doc.tipo} — Nº <span className="font-mono tabular-nums">{doc.numero}</span>
                                </div>
                                <div className="text-slate-500 mt-0.5 tabular-nums">
                                  Vencimento: <strong className="text-slate-800">{formatIsoDateBr(doc.vencimentoIso)}</strong>
                                </div>
                              </div>
                            </div>
                            <span className="text-xs font-bold text-emerald-700 whitespace-nowrap shrink-0">
                              {doc.situacao}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {detailTab === 'manutencao' && (
                  <div className="space-y-5">
                    <form onSubmit={handleAddMaintenance} className="p-5 rounded-xl bg-[#F8FAFC] border border-gray-200 space-y-3.5">
                      <div className="text-sm font-bold text-slate-900">Registrar Nova Manutenção</div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <select
                          value={maintForm.tipo}
                          onChange={(e) => setMaintForm({ ...maintForm, tipo: e.target.value as any })}
                          className="px-3 py-2 text-xs rounded-lg border border-gray-300 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                        >
                          <option value="PREVENTIVA">Preventiva</option>
                          <option value="CORRETIVA">Corretiva</option>
                          <option value="PNEUS">Pneus</option>
                          <option value="REVISAO">Revisão Geral</option>
                        </select>
                        <select
                          value={maintForm.status}
                          onChange={(e) => setMaintForm({ ...maintForm, status: e.target.value as any })}
                          className="px-3 py-2 text-xs rounded-lg border border-gray-300 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                        >
                          <option value="CONCLUIDA">Concluída</option>
                          <option value="EM_ANDAMENTO">Em Andamento (bloqueia veículo)</option>
                          <option value="AGENDADA">Agendada</option>
                        </select>
                        <input
                          type="text"
                          value={maintForm.custoReais}
                          onChange={(e) => setMaintForm({ ...maintForm, custoReais: e.target.value })}
                          placeholder="Custo R$ (ex: 1250,00)"
                          className="px-3 py-2 text-xs rounded-lg border border-gray-300 bg-white text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          required
                          value={maintForm.descricao}
                          onChange={(e) => setMaintForm({ ...maintForm, descricao: e.target.value })}
                          placeholder="Descrição do serviço realizado ou agendado *"
                          className="px-3 py-2 text-xs rounded-lg border border-gray-300 bg-white text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                        />
                        <input
                          type="text"
                          value={maintForm.oficina}
                          onChange={(e) => setMaintForm({ ...maintForm, oficina: e.target.value })}
                          placeholder="Oficina / Concessionária"
                          className="px-3 py-2 text-xs rounded-lg border border-gray-300 bg-white text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                        />
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={saving}
                          className="px-4 py-2 rounded-lg bg-[#080B0D] hover:bg-slate-800 text-[#FFD400] text-xs font-bold transition cursor-pointer disabled:opacity-50"
                        >
                          {saving ? 'Salvando...' : 'Salvar Manutenção'}
                        </button>
                      </div>
                    </form>

                    <div>
                      {selectedVehicle.historicoManutencao.length === 0 ? (
                        <div className="text-center py-8 text-xs text-slate-500 border border-dashed border-gray-300 bg-[#F8FAFC] rounded-xl">
                          Nenhuma manutenção registrada.
                        </div>
                      ) : (
                        <div className="rounded-xl border border-gray-200 divide-y divide-gray-200 overflow-hidden">
                          {selectedVehicle.historicoManutencao.map((m) => (
                            <div key={m.id} className="p-4 bg-white text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div>
                                <div className="font-bold text-slate-900 tabular-nums">
                                  {m.tipo} · {formatIsoDateBr(m.dataIso)} · {m.kmNoMomento.toLocaleString('pt-BR')} km
                                </div>
                                <div className="text-slate-700 mt-1">{m.descricao}</div>
                                {m.oficina && <div className="text-slate-500 mt-0.5">Oficina: {m.oficina}</div>}
                              </div>
                              <div className="sm:text-right shrink-0 tabular-nums">
                                <div className="font-bold text-slate-900 text-sm">{formatBRLFromCentavos(m.custoCentavos)}</div>
                                <div className="text-slate-500 mt-0.5 font-semibold">{m.status}</div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Rodapé Fixo com Opção Clara de Sair */}
              <div className="px-6 py-4 bg-[#F8FAFC] border-t border-gray-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                  <label className="flex items-center gap-2 font-medium text-slate-600">
                    <span>Situação:</span>
                    <select
                      value={selectedVehicle.statusOperacional}
                      disabled={saving}
                      onChange={(e) => handleStatusChange(selectedVehicle, e.target.value as FleetVehicleStatus)}
                      className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-gray-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                    >
                      <option value="DISPONIVEL">Disponível</option>
                      <option value="RESERVADO">Reservado</option>
                      <option value="EM_COLETA">Em Coleta</option>
                      <option value="EM_TRANSITO">Em Trânsito</option>
                      <option value="MANUTENCAO">Manutenção</option>
                      <option value="QUEBRADO">Veículo quebrado</option>
                      <option value="INDISPONIVEL">Indisponível</option>
                    </select>
                  </label>
                  {selectedVehicle.updatedAtFormatted && (
                    <span className="hidden sm:inline text-slate-400 tabular-nums">
                      Atualizado em {selectedVehicle.updatedAtFormatted}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2.5 ml-auto">
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedVehicle(null);
                        onNavigate('roteirizacao');
                      }}
                      className="px-4 py-2 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <MapPin className="w-3.5 h-3.5 text-slate-600" />
                      Roteirizar Veículo
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedVehicle(null)}
                    className="px-5 py-2 rounded-xl bg-[#080B0D] hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-2 shadow-xs transition whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400]"
                  >
                    <LogOut className="w-3.5 h-3.5 text-[#FFD400]" />
                    Sair
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal Cadastrar Novo Veículo Próprio */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-vehicle-modal-title"
          onClick={() => setCreateOpen(false)}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-gray-200 max-w-2xl w-full max-h-[90dvh] overflow-hidden shadow-2xl flex flex-col"
          >
            <div className="px-6 py-4 bg-[#080B0D] text-white border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#FFD400] text-[#080B0D] flex items-center justify-center shrink-0">
                  <Plus className="w-4 h-4" />
                </div>
                <div>
                  <h2 id="create-vehicle-modal-title" className="text-base font-extrabold text-white">
                    Cadastrar Veículo — Frota Rodovar
                  </h2>
                  <p className="text-xs text-slate-400">Responsável pelo registro: {currentUser.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 text-xs font-semibold transition cursor-pointer"
              >
                <X className="w-4 h-4" />
                Sair
              </button>
            </div>
            <form onSubmit={handleCreateVehicle} className="p-6 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Placa *</label>
                  <input
                    required
                    value={newForm.placa}
                    onChange={(e) => setNewForm({ ...newForm, placa: e.target.value.toUpperCase() })}
                    placeholder="Ex: RDV5E12"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Placa Carreta (opcional)</label>
                  <input
                    value={newForm.placaCarreta}
                    onChange={(e) => setNewForm({ ...newForm, placaCarreta: e.target.value.toUpperCase() })}
                    placeholder="Ex: RDV9X00"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Unidade Base</label>
                  <select
                    value={newForm.unidadeBase}
                    onChange={(e) => setNewForm({ ...newForm, unidadeBase: e.target.value as OperationalUnit })}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                  >
                    <option value="BA - Salvador">BA - Salvador</option>
                    <option value="SP - Guarulhos">SP - Guarulhos</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <label className="font-bold text-slate-700 block mb-1">Modelo *</label>
                  <input
                    required
                    value={newForm.modelo}
                    onChange={(e) => setNewForm({ ...newForm, modelo: e.target.value })}
                    placeholder="Ex: Volvo VM 270"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Tipo de Veículo</label>
                  <input
                    value={newForm.tipoVeiculo}
                    onChange={(e) => setNewForm({ ...newForm, tipoVeiculo: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Carroceria</label>
                  <input
                    value={newForm.tipoCarroceria}
                    onChange={(e) => setNewForm({ ...newForm, tipoCarroceria: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Capacidade (kg)</label>
                  <input
                    type="number"
                    value={newForm.capacidadeKg}
                    onChange={(e) => setNewForm({ ...newForm, capacidadeKg: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Volume (m³)</label>
                  <input
                    type="number"
                    value={newForm.capacidadeVolumeM3}
                    onChange={(e) => setNewForm({ ...newForm, capacidadeVolumeM3: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Altura (m)</label>
                  <input
                    type="number"
                    step="0.05"
                    value={newForm.alturaMetros}
                    onChange={(e) => setNewForm({ ...newForm, alturaMetros: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Eixos</label>
                  <input
                    type="number"
                    value={newForm.eixos}
                    onChange={(e) => setNewForm({ ...newForm, eixos: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Motorista Responsável</label>
                  <input
                    value={newForm.motoristaResponsavelNome}
                    onChange={(e) => setNewForm({ ...newForm, motoristaResponsavelNome: e.target.value })}
                    placeholder="Nome do motorista"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Telefone</label>
                  <input
                    value={newForm.motoristaResponsavelTelefone}
                    onChange={(e) => setNewForm({ ...newForm, motoristaResponsavelTelefone: e.target.value })}
                    placeholder="(71) 99999-0000"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">KM Atual</label>
                  <input
                    type="number"
                    value={newForm.quilometragemAtualKm}
                    onChange={(e) => setNewForm({ ...newForm, quilometragemAtualKm: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                  />
                </div>
              </div>

              <div>
                <span className="font-bold text-slate-700 block mb-1">Foto do Veículo (opcional)</span>
                <div className="flex items-center gap-3">
                  {newPhoto ? (
                    <img src={newPhoto} alt="Prévia da foto do veículo" className="w-20 h-20 rounded-xl object-cover border border-gray-200" />
                  ) : (
                    <div className="w-20 h-20 rounded-xl border-2 border-dashed border-gray-300 bg-gray-50 flex items-center justify-center text-gray-400">
                      <Truck className="w-7 h-7" />
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <label className="px-3 py-2 rounded-lg bg-[#080B0D] text-[#FFD400] font-bold text-xs cursor-pointer hover:bg-slate-800">
                      {newPhoto ? 'Trocar foto' : 'Escolher foto'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/*"
                        className="sr-only"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          try {
                            setNewPhoto(await readVehiclePhoto(file));
                          } catch (err) {
                            setErrorMsg(err instanceof Error ? err.message : 'Foto inválida.');
                          }
                        }}
                      />
                    </label>
                    {newPhoto && (
                      <button type="button" onClick={() => setNewPhoto(null)} className="px-3 py-2 rounded-lg border border-gray-300 text-slate-700 font-semibold text-xs">
                        Remover
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">JPEG, PNG ou WebP. A foto é reduzida automaticamente no envio.</p>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Observações Operacionais</label>
                <textarea
                  rows={2}
                  value={newForm.observacoes}
                  onChange={(e) => setNewForm({ ...newForm, observacoes: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-gray-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-slate-700 font-semibold cursor-pointer"
                >
                  Sair / Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-[#FFD400] hover:bg-[#ffe033] text-[#080B0D] font-bold shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Cadastrando...' : 'Salvar Veículo na Frota'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDeleteVehicle && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !saving && setConfirmDeleteVehicle(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-gray-200 max-w-md w-full p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Excluir veículo {confirmDeleteVehicle.codigoInterno}?
                  </h3>
                  <p className="text-xs text-slate-600 mt-1">
                    O cadastro de <strong>{confirmDeleteVehicle.placa} — {confirmDeleteVehicle.modelo}</strong> será removido permanentemente da Frota Rodovar e registrado na auditoria.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmDeleteVehicle(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-800 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                title="Fechar diálogo"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-rose-600" />
                <span>Senha do seu login para confirmar a exclusão *</span>
              </label>
              <input
                type="password"
                autoComplete="current-password"
                value={deletePassword}
                onChange={(e) => {
                  setDeletePassword(e.target.value);
                  if (deletePasswordError) setDeletePasswordError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && deletePassword.trim() && !saving) {
                    e.preventDefault();
                    void handleDeleteVehicle();
                  }
                }}
                placeholder="Digite sua senha de acesso..."
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-200"
              />
              {deletePasswordError && (
                <p className="text-xs font-bold text-rose-600">{deletePasswordError}</p>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmDeleteVehicle(null)}
                className="px-4 py-2 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving || !deletePassword.trim()}
                onClick={handleDeleteVehicle}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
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
