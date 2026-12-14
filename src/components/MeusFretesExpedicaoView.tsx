import { CnpjLookupHint, DocHint } from './ui/SmartFields';
import { RouteStopsSummary } from './comercial/RouteStopsEditor';
import { PixPendenciaAlert } from './financeiro/PixPendencia';
import { UnitUnavailableBadge } from './UnitUnavailableBadge';
import { formatCPF, formatCpfOrCnpj, formatPhoneBR } from '../lib/brDocs';
import { DivergenciaMercadoriaAlert } from './ui/DivergenciaMercadoriaAlert';
import { ViagemBadge } from './viagens/ViagemBadge';
import { ViagensPainel } from './viagens/ViagensPainel';
import { canDeleteFreight, isManagerRole } from '../lib/permissions';
import { subscribeRealtime } from '../lib/realtimeEvents';
import { computeExpedicaoStats, expedicaoColumnOf } from '../lib/freightBoardStages';
import {
  buildAndValidatePaymentConfig,
  computeMandatoryDocumentsStatus,
  effectiveExpeditionChecklist,
  expeditionChecklistCount,
  expeditionPaymentMode,
  expeditionVerificationIssue,
  formatBRLFromCentavos,
  getMissingMandatoryDocumentsErrors,
  getVideochamadaVerificationStatus,
  hasDriverDocumentAttachment,
  hasVideochamadaProofOrDispensation,
  MANDATORY_FREIGHT_DOC_LABELS,
  MANDATORY_FREIGHT_DOC_TYPES,
  parsePercentagesFromPaymentString,
} from '../lib/expeditionValidation';
import {DriverLookupButton} from './DriverCenter';
import {useGlobalLoading} from './GlobalLoading';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { OperatorPicker } from './OperatorPicker';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Eye,
  FileText,
  LayoutGrid,
  List,
  Lock,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  Truck,
  Upload,
  User,
  Video,
  X,
} from 'lucide-react';
import {
  Employee,
  FreightAttachmentCategory,
  FreightExecutionModality,
  FreightPaymentConditionsConfig,
  OperationalFreightStatus,
  PaymentCalculationMode,
  RodovarFleetVehicle,
  UnifiedFreightAttachment,
  UnifiedFreightHistoryEntry,
  UnifiedFreightOccurrence,
  UnifiedFreightRecord,
} from '../types';
import {
  getAuthHeaders,
  apiClaimFreightFromQueue,
  apiDeleteFreight,
  apiDeleteFreightAttachment,
  apiDownloadFreightAttachment,
  apiExpedicaoAction,
  apiFetchFreightDetails,
  apiFetchFreightOperators,
  apiFetchFreightsList,
  apiFetchRodovarFleet,
  apiReactivateFreight,
  apiRegisterFreightOccurrence,
  apiResolveFreightOccurrence,
  apiTransferFreightResponsibility,
  apiUpdateOperationalData,
  apiUploadFreightAttachment,
  apiVerifyFreightAttachment,
  formatCentavosToBrl,
  FreightOperatorOption,
  parseBrlInputToCentavos,
} from '../lib/serverApi';
import { prepareMobileUploadFile } from '../lib/mobileFileHelper';
import {
  canAccessComercialFreights,
  canTransferFreightResponsibility,
  canViewFreightTeam,
} from '../lib/permissions';
import {
  formatSituacaoMonitoramentoLabel,
  formatSituacaoOperacionalLabel,
} from './MeusFretesComercialView';
import { FreightDocumentsManager } from './FreightDocumentsManager';
import { FreightCteAndFleetPanel } from './FreightCteAndFleetPanel';
import { CorporateModal } from './ui/CorporateModal';
import { emitPortalToast, PortalToastType } from './ui/GlobalToastViewport';
import { filterVisibleFreightOperators } from '../lib/serverApi';
import { OrdemColetaModal, printCollectionOrderViaIframe } from './OrdemColetaDocument';
import { RpaModal } from './RpaModal';
import { CarrierBrandLogo } from '../lib/carrierLogos';
import {
  COMPANY_LEGAL_PROFILES,
  extractOrderDisplayNumber,
} from '../lib/freightOrderPdfGenerator';
import { FREIGHTS_UPDATED_EVENT, invalidateFreightQueriesAfterMutation } from '../lib/freightQueryCache';
import {
  COMMERCIAL_ORIGIN_LABELS,
  EXECUTION_MODALITY_LABELS,
  FLEET_STATUS_META,
} from '../lib/freightClassificationLabels';

interface MeusFretesExpedicaoViewProps {
  currentUser: Employee;
  selectedFreightIdFromNotification?: string | null;
  onClearSelectedNotificationFreight?: () => void;
  onSwitchToComercial?: () => void;
}

const EXPEDICAO_BOARD_COLUMNS: {
  id: OperationalFreightStatus;
  title: string;
  subtitle: string;
  headerBg: string;
  badgeBg: string;
}[] = [
  {
    id: 'RECEBIDO',
    title: 'Recebidos',
    subtitle: 'Encaminhados pelo Comercial',
    headerBg: 'bg-amber-50 border-amber-200',
    badgeBg: 'bg-amber-100 text-amber-900',
  },
  {
    id: 'EM_PREPARACAO',
    title: 'Em preparação',
    subtitle: 'Dados, videochamada e ordem',
    headerBg: 'bg-blue-50 border-blue-200',
    badgeBg: 'bg-blue-100 text-blue-900',
  },
  {
    id: 'LIBERADO_MONITORAMENTO',
    title: 'Liberados ao Monitoramento',
    subtitle: 'Em acompanhamento pelo Operador',
    headerBg: 'bg-emerald-50 border-emerald-200',
    badgeBg: 'bg-emerald-100 text-emerald-900',
  },
];

function formatIsoDateBr(iso?: string): string {
  if (!iso) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('pt-BR');
}

function getOperationalBadgeStyle(status: OperationalFreightStatus): string {
  switch (status) {
    case 'DISPONIVEL_FILA':
      return 'bg-purple-100 text-purple-900 border-purple-200';
    case 'RECEBIDO':
      return 'bg-amber-100 text-amber-900 border-amber-200';
    case 'EM_PREPARACAO':
    case 'AGUARDANDO_FECHAMENTO':
      return 'bg-blue-100 text-blue-900 border-blue-200';
    case 'LIBERADO_MONITORAMENTO':
    case 'FECHADO':
    case 'AGUARDANDO_COLETA':
    case 'EM_TRANSPORTE':
    case 'CONCLUIDO':
      return 'bg-emerald-100 text-emerald-900 border-emerald-200';
    case 'DEVOLVIDO_CORRECAO':
      return 'bg-red-100 text-red-900 border-red-200';
    case 'CANCELADO':
      return 'bg-gray-200 text-gray-700 border-gray-300';
    default:
      return 'bg-gray-100 text-gray-700 border-gray-200';
  }
}

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'EX';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function countCompletedVerifications(f:UnifiedFreightRecord):number {return expeditionChecklistCount(f);}

/**
 * Isolated print generator for the official "Ordem de Coleta" (RODOVAR or VL TRANSPORTES, 2 vias A4).
 * Never includes client sale value, margin, or internal commercial/operational notes.
 */
export function printIsolatedOrdemColeta(freight: UnifiedFreightRecord): void {
  if (freight.empresaMarca === 'AXD') return;
  if (freight.ordemColetaPendente && !freight.ordemCarregamentoNumero) return;
  printCollectionOrderViaIframe(freight);
}

export const MeusFretesExpedicaoView: React.FC<MeusFretesExpedicaoViewProps> = ({
  currentUser,
  selectedFreightIdFromNotification,
  onClearSelectedNotificationFreight,
  onSwitchToComercial,
}) => {
  const [freights, setFreights] = useState<UnifiedFreightRecord[]>([]);
  const [serverExpCounters, setServerExpCounters] = useState<
    Awaited<ReturnType<typeof apiFetchFreightsList>>['expedicaoCounters'] | null
  >(null);
  const [loading, setLoading] = useState<boolean>(true);
  useGlobalLoading(loading && freights.length === 0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const latestDataVersionRef = useRef<number | undefined>(undefined);
  const lastLocalSyncAtRef = useRef<number>(0);

  const notifyOtherModulesOfMutation = useCallback(
    (updatedFreight?: UnifiedFreightRecord | null) => {
      lastLocalSyncAtRef.current = Date.now();
      void invalidateFreightQueriesAfterMutation(currentUser.id, updatedFreight);
    },
    [currentUser.id]
  );

  // Open in board mode; canceled freights are reviewed in the list.
  const [displayMode, setDisplayMode] = useState<'LISTA' | 'QUADRO'>('QUADRO');
  const previousDisplayModeRef = useRef<'LISTA' | 'QUADRO'>('QUADRO');
  const [includeCanceled, setIncludeCanceled] = useState<boolean>(false);

  // Reactivate Freight State
  const [showReactivateModal, setShowReactivateModal] = useState(false);
  const [targetReactivateFreight, setTargetReactivateFreight] =
    useState<UnifiedFreightRecord | null>(null);
  const [reactivateMotivo, setReactivateMotivo] = useState('');
  const [reactivateBusy, setReactivateBusy] = useState(false);
  const [confirmDeleteFreight, setConfirmDeleteFreight] = useState<UnifiedFreightRecord | null>(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [deletePasswordError, setDeletePasswordError] = useState<string | null>(null);
  const [deletingFreight, setDeletingFreight] = useState(false);

  useEffect(() => {
    setDeletePassword('');
    setDeletePasswordError(null);
  }, [confirmDeleteFreight?.id]);

  // A Expedição não exclui fretes: devolve ao Comercial (o dono do frete). Só gerentes e o Administrador excluem.
  const canDeleteFreights = canDeleteFreight(currentUser, null);

  const canReactivate = useMemo(() => {
    return (
      currentUser.accessLevel === 'ADMINISTRADOR' ||
      currentUser.accessLevel === 'DIRETORIA' ||
      currentUser.role === 'ADMIN' ||
      currentUser.role === 'DIRETORIA' ||
      currentUser.role === 'GERENCIA_LOGISTICA' ||
      currentUser.role === 'SUPERVISAO_EXPEDICAO'
    );
  }, [currentUser]);

  const handleToggleIncludeCanceled = (checked: boolean) => {
    if (checked) {
      if (!includeCanceled) previousDisplayModeRef.current = displayMode;
      setDisplayMode('LISTA');
      setIncludeCanceled(true);
      setStatusFilter('CANCELADO');
      setSelectedFreight(null);
    } else {
      setIncludeCanceled(false);
      setStatusFilter('TODOS');
      setDisplayMode(previousDisplayModeRef.current);
    }
  };

  const handleConfirmReactivate = async () => {
    if (!targetReactivateFreight) return;
    if (!reactivateMotivo.trim()) {
      reportError('Informe o motivo corporativo da reativação.');
      return;
    }
    setReactivateBusy(true);
    try {
      const res = await apiReactivateFreight(targetReactivateFreight.id, {
        reason: reactivateMotivo.trim(),
        targetStage: targetReactivateFreight.preCancelOperacional || 'RECEBIDO',
      });
      if (!res.ok || !res.freight) {
        reportError(res.error || 'Erro ao reativar frete.');
        return;
      }
      const updated = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      if (selectedFreight?.id === updated.id) {
        setSelectedFreight(updated);
        syncOperationalFormFromRecord(updated);
      }
      setShowReactivateModal(false);
      setTargetReactivateFreight(null);
      setReactivateMotivo('');
      showToast(`Frete ${updated.protocol} reativado com sucesso.`, {
        type: 'success',
        title: 'Concluído',
      });
      await loadFreights();
      notifyOtherModulesOfMutation(updated);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Erro ao reativar frete.');
    } finally {
      setReactivateBusy(false);
    }
  };

  // Scope & Filters
  const [viewScope, setViewScope] = useState<'MINE' | 'TEAM' | 'QUEUE'>('MINE');
  const [responsibleFilterId, setResponsibleFilterId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('TODOS');
  const [periodFilter, setPeriodFilter] = useState<'HOJE' | 'SEMANA' | 'MES' | 'TODOS'>('TODOS');

  // Operators list
  const [expedicaoOperators, setExpedicaoOperators] = useState<FreightOperatorOption[]>([]);
  const [monitoramentoOperators, setMonitoramentoOperators] = useState<FreightOperatorOption[]>([]);
  const [canViewTeam, setCanViewTeam] = useState<boolean>(() => canViewFreightTeam(currentUser));

  // Selected Freight & Detail Sub-collections
  const [selectedFreight, setSelectedFreight] = useState<UnifiedFreightRecord | null>(null);
  const [detailAnexos, setDetailAnexos] = useState<UnifiedFreightAttachment[]>([]);
  const [detailOcorrencias, setDetailOcorrencias] = useState<UnifiedFreightOccurrence[]>([]);
  const [detailHistorico, setDetailHistorico] = useState<UnifiedFreightHistoryEntry[]>([]);
  const [activeDetailTab, setActiveDetailTab] = useState<
    'PREPARACAO' | 'CLIENTE' | 'VERIFICACOES' | 'OCORRENCIAS' | 'ANEXOS' | 'HISTORICO'
  >('PREPARACAO');

  // Customer Tab Form Fields (Aba Cliente)
  const [cliRazaoSocial, setCliRazaoSocial] = useState('');
  const [cliNomeFantasia, setCliNomeFantasia] = useState('');
  const [cliCnpjCpf, setCliCnpjCpf] = useState('');
  const [cliInscricaoEstadual, setCliInscricaoEstadual] = useState('');
  const [cliResponsavel, setCliResponsavel] = useState('');
  const [cliTelefone, setCliTelefone] = useState('');
  const [cliEmail, setCliEmail] = useState('');
  const [cliEndereco, setCliEndereco] = useState('');
  const [cliObservacoes, setCliObservacoes] = useState('');
  const [savingCustomer, setSavingCustomer] = useState(false);

  // Operational Form Fields inside Drawer
  const [opEnderecoColeta, setOpEnderecoColeta] = useState('');
  const [opClienteContato, setOpClienteContato] = useState('');
  const [opInstrucoesColetaEntrega, setOpInstrucoesColetaEntrega] = useState('');
  const [opTipoCarga, setOpTipoCarga] = useState('');
  const [opPesoKg, setOpPesoKg] = useState('');
  const [opVolumes, setOpVolumes] = useState('');
  const [opVeiculoNecessario, setOpVeiculoNecessario] = useState('');
  const [opJanelaColetaInicio, setOpJanelaColetaInicio] = useState('');
  const [opJanelaColetaFim, setOpJanelaColetaFim] = useState('');
  const [opDataEntregaPrevistaIso, setOpDataEntregaPrevistaIso] = useState('');

  const [opMotoristaNome, setOpMotoristaNome] = useState('');
  const [opMotoristaCpf, setOpMotoristaCpf] = useState('');
  const [opMotoristaTelefone, setOpMotoristaTelefone] = useState('');
  const [opTransportadorNome, setOpTransportadorNome] = useState('');
  const [opTransportadorDoc, setOpTransportadorDoc] = useState('');
  const [opPlacaVeiculo, setOpPlacaVeiculo] = useState('');
  // Consulta automática de motorista bloqueado (CPF ou placa) enquanto a Expedição preenche
  const [blockedDriverAlert, setBlockedDriverAlert] = useState<{ name: string; categoria: string; reason: string } | null>(null);
  useEffect(() => {
    const cpf = opMotoristaCpf.replace(/\D/g, '');
    const placa = opPlacaVeiculo.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cpf.length !== 11 && placa.length < 7) {
      setBlockedDriverAlert(null);
      return;
    }
    const t = window.setTimeout(() => {
      fetch('/api/drivers/verificar?' + new URLSearchParams({ cpf, placa }).toString(), { headers: getAuthHeaders() })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => setBlockedDriverAlert(j?.blocked ? j.driver : null))
        .catch(() => {});
    }, 450);
    return () => window.clearTimeout(t);
  }, [opMotoristaCpf, opPlacaVeiculo]);
  const [opPlacaCarreta, setOpPlacaCarreta] = useState('');
  const [opModalidadeExecucao, setOpModalidadeExecucao] =
    useState<FreightExecutionModality>('TRANSPORTADOR_TERCEIRIZADO');
  const [opVeiculoFrotaId, setOpVeiculoFrotaId] = useState<string>('');
  const [rodovarFleet, setRodovarFleet] = useState<RodovarFleetVehicle[]>([]);
  const [origemFilter, setOrigemFilter] = useState<string>('TODAS');
  const [modalidadeFilter, setModalidadeFilter] = useState<string>('TODAS');
  const [cteFilter, setCteFilter] = useState<string>('');
  const [opValorContratadoReais, setOpValorContratadoReais] = useState('');
  const [opCondicoesPagamento, setOpCondicoesPagamento] = useState(
    '70% Adiantamento / 30% Saldo na Entrega'
  );
  // Free Payment Conditions State (Percentual % or Valor R$ + Due Dates)
  const [payModoCalculo, setPayModoCalculo] = useState<PaymentCalculationMode>('PERCENTUAL');
  const [payAdiantPct, setPayAdiantPct] = useState<string>('70');
  const [paySaldoPct, setPaySaldoPct] = useState<string>('30');
  const [payAdiantReais, setPayAdiantReais] = useState<string>('');
  const [paySaldoReais, setPaySaldoReais] = useState<string>('');
  const [payVencAdiantIso, setPayVencAdiantIso] = useState<string>('');
  const [payVencSaldoIso, setPayVencSaldoIso] = useState<string>('');
  const [payCondicaoAdiant, setPayCondicaoAdiant] = useState<string>('Na Coleta / Liberação');
  const [payCondicaoSaldo, setPayCondicaoSaldo] = useState<string>('Após Comprovante de Entrega');

  const [opFavorecidoPagamento, setOpFavorecidoPagamento] = useState('');
  const [opBancoPagamento, setOpBancoPagamento] = useState('');
  const [opTipoChavePix, setOpTipoChavePix] = useState<string>('CPF/CNPJ');
  const [opChavePix, setOpChavePix] = useState('');
  const [opChapaPixChave, setOpChapaPixChave] = useState('');
  const [opChapaFavorecido, setOpChapaFavorecido] = useState('');
  const [opCondicoesOperacionais, setOpCondicoesOperacionais] = useState('');
  const [opObservacoes, setOpObservacoes] = useState('');
  const [opMonitoramentoResponsavelId, setOpMonitoramentoResponsavelId] = useState('');

  // Extended Ordem de Coleta Optional Fields
  const [showComplementosOrdem, setShowComplementosOrdem] = useState(false);
  const [opMotoristaRg, setOpMotoristaRg] = useState('');
  const [opMotoristaCnh, setOpMotoristaCnh] = useState('');
  const [opPlacaBitrem, setOpPlacaBitrem] = useState('');
  const [opNumeroPedido, setOpNumeroPedido] = useState('');
  const [opNumeroOrcamento, setOpNumeroOrcamento] = useState('');
  const [opPontoReferencia, setOpPontoReferencia] = useState('');
  const [opEspecieCarga, setOpEspecieCarga] = useState('');
  const [opEmbalagemCarga, setOpEmbalagemCarga] = useState('');
  const [opValorMercadoriaReais, setOpValorMercadoriaReais] = useState('');
  // Celular: filtros secundários ficam atrás de "Mais filtros" (a fila aparece antes)
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const moreFilterCls = showMoreFilters ? '' : 'hidden sm:inline-flex';
  const [opQuantidadeEntregas, setOpQuantidadeEntregas] = useState('1');
  const [opRemetenteNome, setOpRemetenteNome] = useState('');
  const [opRemetenteCnpjCpf, setOpRemetenteCnpjCpf] = useState('');
  const [opRemetenteIe, setOpRemetenteIe] = useState('');
  const [opRemetenteTelefone, setOpRemetenteTelefone] = useState('');
  const [opRemetenteEndereco, setOpRemetenteEndereco] = useState('');
  const [opRemetenteBairro, setOpRemetenteBairro] = useState('');
  const [opRemetenteMunicipio, setOpRemetenteMunicipio] = useState('');
  const [opRemetenteCep, setOpRemetenteCep] = useState('');
  const [opDestinatarioNome, setOpDestinatarioNome] = useState('');
  const [opDestinatarioCnpjCpf, setOpDestinatarioCnpjCpf] = useState('');
  const [opDestinatarioIe, setOpDestinatarioIe] = useState('');
  const [opDestinatarioTelefone, setOpDestinatarioTelefone] = useState('');
  const [opDestinatarioEndereco, setOpDestinatarioEndereco] = useState('');
  const [opDestinatarioBairro, setOpDestinatarioBairro] = useState('');
  const [opDestinatarioMunicipio, setOpDestinatarioMunicipio] = useState('');
  const [opDestinatarioCep, setOpDestinatarioCep] = useState('');

  // 5 Functional Verifications State
  const [chkMotorista, setChkMotorista] = useState(false);
  const [chkVeiculo, setChkVeiculo] = useState(false);
  const [chkCondicoesEDocs, setChkCondicoesEDocs] = useState(false);
  const [chkVideochamada, setChkVideochamada] = useState(false);
  const [chkVideochamadaObs, setChkVideochamadaObs] = useState('');
  const [chkOrdemEnviada, setChkOrdemEnviada] = useState(false);

  // Videochamada Photo Proof & Audited Dispensation State
  const [videoProofUploading, setVideoProofUploading] = useState(false);
  const videoProofFileRef = useRef<HTMLInputElement | null>(null);
  const [showVideoProofPreviewModal, setShowVideoProofPreviewModal] = useState(false);
  const [showSkipVideochamadaModal, setShowSkipVideochamadaModal] = useState(false);
  const [skipVideochamadaReason, setSkipVideochamadaReason] = useState('');
  const [skipVideochamadaConfirmed, setSkipVideochamadaConfirmed] = useState(false);

  const [savingOp, setSavingOp] = useState(false);
  const verificationLock = useRef(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [validationMissingItems, setValidationMissingItems] = useState<string[]>([]);

  // Return to Comercial Modal
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnObservation, setReturnObservation] = useState('');

  // Printable Order Modal & "Ignorar por enquanto" Modal & Script Import Modal
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [rpaFreight, setRpaFreight] = useState<UnifiedFreightRecord | null>(null);
  const [showSkipOrderModal, setShowSkipOrderModal] = useState(false);
  const [skipOrderReason, setSkipOrderReason] = useState('');
  // Alerta: valor contratado com o motorista acima do valor do frete fechado com o cliente
  const driverValueCentavos = parseBrlInputToCentavos(opValorContratadoReais);
  const driverValueExceedsFreight = Boolean(
    selectedFreight &&
      typeof selectedFreight.valorCobradoClienteCentavos === 'number' &&
      selectedFreight.valorCobradoClienteCentavos > 0 &&
      driverValueCentavos > selectedFreight.valorCobradoClienteCentavos
  );

  // Occurrence creation state
  const [occTitulo, setOccTitulo] = useState('');
  const [occDescricao, setOccDescricao] = useState('');
  const [occSeveridade, setOccSeveridade] = useState<'BAIXA' | 'MEDIA' | 'IMPEDITIVA'>('MEDIA');
  const [occAttachment, setOccAttachment] = useState<{
    fileName: string;
    dataUrl: string;
  } | null>(null);
  const [occBusy, setOccBusy] = useState(false);

  // Attachment upload state
  const [attCategory, setAttCategory] = useState<FreightAttachmentCategory>('CTE');
  const [attBusy, setAttBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Transfer responsibility state
  const [transferTargetId, setTransferTargetId] = useState('');
  const [transferMotivo, setTransferMotivo] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);

  const hasDualProfile = useMemo(() => canAccessComercialFreights(currentUser), [currentUser]);
  const isSupervisor = useMemo(() => canTransferFreightResponsibility(currentUser), [currentUser]);

  // Real-time calculation and validation of free payment conditions
  const livePaymentBuild = useMemo(() => {
    const totalCentavos = parseBrlInputToCentavos(opValorContratadoReais);
    const adiantPctNum = Number(String(payAdiantPct || '0').replace(',', '.'));
    const saldoPctNum = Number(String(paySaldoPct || '0').replace(',', '.'));
    const adiantCentavos = parseBrlInputToCentavos(payAdiantReais);
    const saldoCentavos = parseBrlInputToCentavos(paySaldoReais);
    return buildAndValidatePaymentConfig({
      valorTotalCentavos: totalCentavos,
      modoCalculo: payModoCalculo,
      condicoesPagamentoTexto: opCondicoesPagamento,
      defaultVencimentoAdiantamentoIso: selectedFreight?.dataColetaIso,
      defaultVencimentoSaldoIso:
        opDataEntregaPrevistaIso || selectedFreight?.dataEntregaPrevistaIso,
      configInput: {
        modoCalculo: payModoCalculo,
        adiantamentoPercentual: Number.isFinite(adiantPctNum) ? adiantPctNum : 0,
        saldoPercentual: Number.isFinite(saldoPctNum) ? saldoPctNum : 0,
        adiantamentoCentavos: adiantCentavos,
        saldoCentavos: saldoCentavos,
        vencimentoAdiantamentoIso: payVencAdiantIso || selectedFreight?.dataColetaIso,
        vencimentoSaldoIso:
          payVencSaldoIso || opDataEntregaPrevistaIso || selectedFreight?.dataEntregaPrevistaIso,
      },
    });
  }, [
    opValorContratadoReais,
    payModoCalculo,
    payAdiantPct,
    paySaldoPct,
    payAdiantReais,
    paySaldoReais,
    payVencAdiantIso,
    payVencSaldoIso,
    opCondicoesPagamento,
    opDataEntregaPrevistaIso,
    selectedFreight?.dataColetaIso,
    selectedFreight?.dataEntregaPrevistaIso,
  ]);

  // Keep opCondicoesPagamento synchronized with the calculated summary text
  useEffect(() => {
    if (livePaymentBuild.valid && livePaymentBuild.config.resumoTexto) {
      setOpCondicoesPagamento(livePaymentBuild.config.resumoTexto);
    }
  }, [livePaymentBuild.valid, livePaymentBuild.config.resumoTexto]);

  const handleApplyPaymentPreset = (adiantPctVal: number, saldoPctVal: number) => {
    setPayModoCalculo('PERCENTUAL');
    setPayAdiantPct(String(adiantPctVal));
    setPaySaldoPct(String(saldoPctVal));
    const totalCentavos = parseBrlInputToCentavos(opValorContratadoReais);
    const adiantCents = Math.round((totalCentavos * adiantPctVal) / 100);
    const saldoCents = Math.max(0, totalCentavos - adiantCents);
    setPayAdiantReais(totalCentavos > 0 ? (adiantCents / 100).toFixed(2).replace('.', ',') : '0,00');
    setPaySaldoReais(totalCentavos > 0 ? (saldoCents / 100).toFixed(2).replace('.', ',') : '0,00');
  };

  const handleAdiantPctInput = (raw: string) => {
    setPayModoCalculo('PERCENTUAL');
    setPayAdiantPct(raw);
    const num = Number(raw.replace(',', '.'));
    if (Number.isFinite(num) && num >= 0 && num <= 100) {
      const comp = Math.round((100 - num) * 100) / 100;
      setPaySaldoPct(String(comp));
      const totalCentavos = parseBrlInputToCentavos(opValorContratadoReais);
      const adiantCents = Math.round((totalCentavos * num) / 100);
      const saldoCents = Math.max(0, totalCentavos - adiantCents);
      setPayAdiantReais(totalCentavos > 0 ? (adiantCents / 100).toFixed(2).replace('.', ',') : '0,00');
      setPaySaldoReais(totalCentavos > 0 ? (saldoCents / 100).toFixed(2).replace('.', ',') : '0,00');
    }
  };

  const handleSaldoPctInput = (raw: string) => {
    setPayModoCalculo('PERCENTUAL');
    setPaySaldoPct(raw);
    const num = Number(raw.replace(',', '.'));
    if (Number.isFinite(num) && num >= 0 && num <= 100) {
      const comp = Math.round((100 - num) * 100) / 100;
      setPayAdiantPct(String(comp));
      const totalCentavos = parseBrlInputToCentavos(opValorContratadoReais);
      const adiantCents = Math.round((totalCentavos * comp) / 100);
      const saldoCents = Math.max(0, totalCentavos - adiantCents);
      setPayAdiantReais(totalCentavos > 0 ? (adiantCents / 100).toFixed(2).replace('.', ',') : '0,00');
      setPaySaldoReais(totalCentavos > 0 ? (saldoCents / 100).toFixed(2).replace('.', ',') : '0,00');
    }
  };


  const showToast = (
    msg: string,
    options?: { type?: PortalToastType; title?: string; durationMs?: number }
  ) => {
    emitPortalToast({
      type: options?.type,
      title: options?.title,
      message: msg,
      durationMs: options?.durationMs,
    });
  };

  const reportError = (msg: string, toastOverride?: string) => {
    setErrorMsg(msg);
    emitPortalToast({
      type: 'error',
      title: 'Erro / Pendência',
      message: toastOverride || msg,
    });
  };

  const syncOperationalFormFromRecord = useCallback((f: UnifiedFreightRecord) => {
    setCliRazaoSocial(f.cliente || '');
    setCliNomeFantasia(f.clienteNomeFantasia || '');
    setCliCnpjCpf(f.clienteCnpj || f.remetenteCnpjCpf || '');
    setCliInscricaoEstadual(f.clienteInscricaoEstadual || f.remetenteIe || '');
    setCliResponsavel(f.clienteResponsavel || f.clienteContato || '');
    setCliTelefone(f.clienteTelefone || f.remetenteTelefone || '');
    setCliEmail(f.clienteEmail || '');
    setCliEndereco(
      f.clienteEndereco ||
        f.remetenteEndereco ||
        (f.enderecoColeta
          ? `${f.enderecoColeta}${f.origemCidadeUf ? ` — ${f.origemCidadeUf}` : ''}`
          : '')
    );
    setCliObservacoes(f.clienteObservacoes || f.condicoesComerciais || '');

    setOpEnderecoColeta(f.enderecoColeta || '');
    setOpClienteContato(f.clienteContato || f.clienteResponsavel || '');
    setOpInstrucoesColetaEntrega(f.instrucoesColetaEntrega || f.condicoesOperacionais || '');
    setOpTipoCarga(f.tipoCarga || '');
    setOpPesoKg(f.pesoKg ? String(f.pesoKg) : '');
    setOpVolumes(f.volumes ? String(f.volumes) : '');
    setOpVeiculoNecessario(f.veiculoNecessario || '');
    setOpJanelaColetaInicio(f.janelaColetaInicio || '08:00');
    setOpJanelaColetaFim(f.janelaColetaFim || '18:00');
    setOpDataEntregaPrevistaIso(f.dataEntregaPrevistaIso || '');

    setOpMotoristaNome(f.motoristaNome || '');
    setOpMotoristaCpf(f.motoristaCpf || '');
    setOpMotoristaTelefone(f.motoristaTelefone || '');
    setOpTransportadorNome(f.transportadorNome || '');
    setOpTransportadorDoc(f.transportadorDocumento || '');
    setOpPlacaVeiculo(f.placaVeiculo || '');
    setOpPlacaCarreta(f.placaCarreta || '');
    setOpModalidadeExecucao(f.modalidadeExecucao || 'TRANSPORTADOR_TERCEIRIZADO');
    setOpVeiculoFrotaId(f.veiculoFrotaId || '');
    const totalCentavos =
      typeof f.valorContratadoCentavos === 'number' && f.valorContratadoCentavos > 0
        ? f.valorContratadoCentavos
        : 0;
    setOpValorContratadoReais(
      totalCentavos > 0 ? (totalCentavos / 100).toFixed(2).replace('.', ',') : ''
    );
    const cfg = f.configuracaoPagamento;
    if (cfg) {
      // A Expedição trabalha só por percentual (o modo "Por R$" foi removido).
      setPayModoCalculo('PERCENTUAL');
      setPayAdiantPct(String(cfg.adiantamentoPercentual ?? 70));
      setPaySaldoPct(String(cfg.saldoPercentual ?? 30));
      const adCents =
        typeof cfg.adiantamentoCentavos === 'number'
          ? cfg.adiantamentoCentavos
          : Math.round((totalCentavos * (cfg.adiantamentoPercentual ?? 70)) / 100);
      const salCents =
        typeof cfg.saldoCentavos === 'number'
          ? cfg.saldoCentavos
          : Math.max(0, totalCentavos - adCents);
      setPayAdiantReais(totalCentavos > 0 ? (adCents / 100).toFixed(2).replace('.', ',') : '0,00');
      setPaySaldoReais(totalCentavos > 0 ? (salCents / 100).toFixed(2).replace('.', ',') : '0,00');
      setPayVencAdiantIso(cfg.vencimentoAdiantamentoIso || f.dataColetaIso || '');
      setPayVencSaldoIso(cfg.vencimentoSaldoIso || f.dataEntregaPrevistaIso || f.dataColetaIso || '');
      const adInst = cfg.parcelas?.find((p) => p.tipo === 'ADIANTAMENTO');
      const salInst = cfg.parcelas?.find((p) => p.tipo === 'SALDO');
      setPayCondicaoAdiant(adInst?.condicaoVencimento || 'Na Coleta / Liberação');
      setPayCondicaoSaldo(salInst?.condicaoVencimento || 'Após Comprovante de Entrega');
      setOpCondicoesPagamento(
        cfg.resumoTexto || expeditionPaymentMode(f.condicoesPagamento) || '70% Adiantamento / 30% Saldo na Entrega'
      );
    } else {
      const parsedPcts = parsePercentagesFromPaymentString(f.condicoesPagamento);
      const adPct = parsedPcts?.[0] ?? 70;
      const salPct = parsedPcts && parsedPcts.length > 1 ? parsedPcts[1] : Math.max(0, 100 - adPct);
      setPayModoCalculo('PERCENTUAL');
      setPayAdiantPct(String(adPct));
      setPaySaldoPct(String(salPct));
      const adCents = Math.round((totalCentavos * adPct) / 100);
      const salCents = Math.max(0, totalCentavos - adCents);
      setPayAdiantReais(totalCentavos > 0 ? (adCents / 100).toFixed(2).replace('.', ',') : '0,00');
      setPaySaldoReais(totalCentavos > 0 ? (salCents / 100).toFixed(2).replace('.', ',') : '0,00');
      setPayVencAdiantIso(f.dataColetaIso || '');
      setPayVencSaldoIso(f.dataEntregaPrevistaIso || f.dataColetaIso || '');
      setPayCondicaoAdiant('Na Coleta / Liberação');
      setPayCondicaoSaldo('Após Comprovante de Entrega');
      setOpCondicoesPagamento(
        expeditionPaymentMode(f.condicoesPagamento) || '70% Adiantamento / 30% Saldo na Entrega'
      );
    }
    setOpFavorecidoPagamento(
      f.favorecidoPagamento || f.transportadorNome || f.motoristaNome || ''
    );
    setOpBancoPagamento(f.bancoPagamento || '');
    setOpTipoChavePix(f.tipoChavePix || 'CPF/CNPJ');
    setOpChavePix(f.chavePix || f.motoristaCpf || '');
    setOpChapaPixChave(f.equipeApoio?.chapaPixChave || '');
    setOpChapaFavorecido(f.equipeApoio?.chapaNomeFavorecido || '');
    setOpCondicoesOperacionais(f.condicoesOperacionais || f.instrucoesColetaEntrega || '');
    setOpObservacoes(f.observacoes || '');
    setOpMonitoramentoResponsavelId(f.monitoramentoResponsavelId || '');

    setOpMotoristaRg(f.motoristaRg || '');
    setOpMotoristaCnh(f.motoristaCnh || '');
    setOpPlacaBitrem(f.placaBitrem || '');
    setOpNumeroPedido(f.numeroPedido || '');
    setOpNumeroOrcamento(f.numeroOrcamento || '');
    setOpPontoReferencia(f.pontoReferencia || '');
    setOpEspecieCarga(f.especieCarga || '');
    setOpEmbalagemCarga(f.embalagemCarga || '');
    setOpValorMercadoriaReais(
      typeof f.valorMercadoriaCentavos === 'number' && f.valorMercadoriaCentavos > 0
        ? (f.valorMercadoriaCentavos / 100).toFixed(2).replace('.', ',')
        : ''
    );
    setOpQuantidadeEntregas(f.quantidadeEntregas ? String(f.quantidadeEntregas) : '1');
    setOpRemetenteNome(f.remetenteNome || '');
    setOpRemetenteCnpjCpf(f.remetenteCnpjCpf || '');
    setOpRemetenteIe(f.remetenteIe || '');
    setOpRemetenteTelefone(f.remetenteTelefone || '');
    setOpRemetenteEndereco(f.remetenteEndereco || '');
    setOpRemetenteBairro(f.remetenteBairro || '');
    setOpRemetenteMunicipio(f.remetenteMunicipio || '');
    setOpRemetenteCep(f.remetenteCep || '');
    setOpDestinatarioNome(f.destinatarioNome || '');
    setOpDestinatarioCnpjCpf(f.destinatarioCnpjCpf || '');
    setOpDestinatarioIe(f.destinatarioIe || '');
    setOpDestinatarioTelefone(f.destinatarioTelefone || '');
    setOpDestinatarioEndereco(f.destinatarioEndereco || '');
    setOpDestinatarioBairro(f.destinatarioBairro || '');
    setOpDestinatarioMunicipio(f.destinatarioMunicipio || '');
    setOpDestinatarioCep(f.destinatarioCep || '');

    const c = effectiveExpeditionChecklist(f);
    setChkMotorista(Boolean(c?.motoristaConfirmado));
    setChkVeiculo(Boolean(c?.veiculoConfirmado));
    setChkCondicoesEDocs(Boolean(c?.condicoesConferidas && c?.documentosConferidos));
    setChkVideochamada(Boolean(c?.videochamadaRealizada));
    setChkVideochamadaObs(c?.videochamadaObservacoes || '');
    setChkOrdemEnviada(Boolean(c?.ordemColetaEnviadaMotorista));
    setValidationMissingItems([]);
  }, []);

  const loadFreightFullDetails = useCallback(
    async (freightId: string) => {
      try {
        const res = await apiFetchFreightDetails(freightId);
        if (res.ok && res.freight) {
          setSelectedFreight(res.freight);
          syncOperationalFormFromRecord(res.freight);
          setDetailAnexos(res.anexos || []);
          setDetailOcorrencias(res.ocorrencias || []);
          setDetailHistorico(res.historico || []);
        }
      } catch (err) {
        console.debug('Freight detail load info:', err);
      }
    },
    [syncOperationalFormFromRecord]
  );

  const loadOperators = useCallback(async () => {
    try {
      const res = await apiFetchFreightOperators();
      setExpedicaoOperators(filterVisibleFreightOperators(res.expedicaoOperators));
      setMonitoramentoOperators(filterVisibleFreightOperators(res.monitoramentoOperators));
      if (res.permissions) {
        setCanViewTeam(Boolean(res.permissions.canViewTeam));
      }
    } catch (err) {
      console.debug('Load operators info:', err);
    }
  }, []);

  const loadFreights = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const scopeParam =
        viewScope === 'QUEUE' ? 'DISPONIVEIS' : viewScope === 'TEAM' ? 'EQUIPE' : 'MEUS';
      const res = await apiFetchFreightsList({
        area: 'EXPEDICAO',
        scope: scopeParam,
        responsavelId: viewScope === 'TEAM' && responsibleFilterId ? responsibleFilterId : undefined,
        includeCanceled: includeCanceled || statusFilter === 'CANCELADO',
        limit: 100,
      });

      if (!res.ok) {
        setErrorMsg(res.error || 'Falha ao carregar fila da Expedição.');
        return;
      }

      setFreights(res.items || []);
      if (res.expedicaoCounters) setServerExpCounters(res.expedicaoCounters);
      if (typeof res.dataVersion === 'number') {
        latestDataVersionRef.current = res.dataVersion;
      }
      setSelectedFreight((prev) => {
        if (!prev) return null;
        const updated = (res.items || []).find((f) => f.id === prev.id);
        return updated || prev;
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Falha ao carregar fila operacional da Expedição.'
      );
    } finally {
      setLoading(false);
    }
  }, [viewScope, responsibleFilterId, statusFilter, includeCanceled]);

  useEffect(() => {
    void loadOperators();
    void apiFetchRodovarFleet().then((res) => {
      if (res.ok) setRodovarFleet(res.vehicles || []);
    });
  }, [loadOperators]);

  useEffect(() => {
    void loadFreights();
  }, [loadFreights]);

  useEffect(() => {
    const onFreightsUpdated = () => {
      if (Date.now() - lastLocalSyncAtRef.current < 800) return;
      void loadFreights();
    };
    const runVersionCheck = () => {
      if (document.visibilityState !== 'visible') return;
      const knownVersion = latestDataVersionRef.current;
      if (knownVersion === undefined) return;
      const scopeParam =
        viewScope === 'QUEUE' ? 'DISPONIVEIS' : viewScope === 'TEAM' ? 'EQUIPE' : 'MEUS';
      void apiFetchFreightsList({
        area: 'EXPEDICAO',
        scope: scopeParam,
        responsavelId: viewScope === 'TEAM' && responsibleFilterId ? responsibleFilterId : undefined,
        checkOnly: true,
        sinceVersion: knownVersion,
      }).then((check) => {
        if (check.ok && check.unchanged === false) {
          void loadFreights();
        }
      });
    };
    window.addEventListener(FREIGHTS_UPDATED_EVENT, onFreightsUpdated);
    window.addEventListener('focus', runVersionCheck);
    document.addEventListener('visibilitychange', runVersionCheck);
    // Tempo real: qualquer frete criado, alterado ou excluído (por qualquer pessoa) atualiza números e quadro na hora
    const offFlow = subscribeRealtime('fluxo', runVersionCheck);
    const offReady = subscribeRealtime('pronto', runVersionCheck);
    const interval = setInterval(runVersionCheck, 15_000);
    return () => {
      offFlow();
      offReady();
      window.removeEventListener(FREIGHTS_UPDATED_EVENT, onFreightsUpdated);
      window.removeEventListener('focus', runVersionCheck);
      document.removeEventListener('visibilitychange', runVersionCheck);
      clearInterval(interval);
    };
  }, [loadFreights, viewScope, responsibleFilterId]);

  // Handle opening specific freight from notification click
  useEffect(() => {
    if (!selectedFreightIdFromNotification) return;
    setDisplayMode('LISTA');
    void loadFreightFullDetails(selectedFreightIdFromNotification).finally(() => {
      if (onClearSelectedNotificationFreight) onClearSelectedNotificationFreight();
    });
  }, [
    selectedFreightIdFromNotification,
    loadFreightFullDetails,
    onClearSelectedNotificationFreight,
  ]);

  // Lista com todos os filtros MENOS a etapa: base única dos números e do quadro
  const boardBaseFreights = useMemo(() => {
    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);

    return freights.filter((f) => {
      if (periodFilter !== 'TODOS') {
        const refDate = f.dataColetaIso || f.createdAtIso.slice(0, 10);
        if (periodFilter === 'HOJE' && refDate !== todayIso) return false;
        if (periodFilter === 'SEMANA') {
          const diffDays =
            Math.abs(new Date(refDate).getTime() - now.getTime()) / (1000 * 3600 * 24);
          if (diffDays > 7) return false;
        }
        if (periodFilter === 'MES' && refDate.slice(0, 7) !== todayIso.slice(0, 7)) {
          return false;
        }
      }

      if (origemFilter !== 'TODAS' && (f.origemComercial || 'CLIENTE_DIRETO') !== origemFilter) {
        return false;
      }

      if (
        modalidadeFilter !== 'TODAS' &&
        (f.modalidadeExecucao || 'TRANSPORTADOR_TERCEIRIZADO') !== modalidadeFilter
      ) {
        return false;
      }

      if (cteFilter.trim()) {
        const qCte = cteFilter.trim().toLowerCase();
        const cteMatch =
          (f.cteControle?.numero || '').toLowerCase().includes(qCte) ||
          (f.cteControle?.chaveAcesso44 || '').toLowerCase().includes(qCte);
        if (!cteMatch) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const match =
          f.protocol.toLowerCase().includes(q) ||
          f.cliente.toLowerCase().includes(q) ||
          f.origemCidadeUf.toLowerCase().includes(q) ||
          f.destinoCidadeUf.toLowerCase().includes(q) ||
          (f.motoristaNome || '').toLowerCase().includes(q) ||
          (f.placaVeiculo || '').toLowerCase().includes(q) ||
          (f.cteControle?.numero || '').toLowerCase().includes(q) ||
          (f.comercialResponsavelNome || '').toLowerCase().includes(q) ||
          (f.monitoramentoResponsavelNome || '').toLowerCase().includes(q);
        if (!match) return false;
      }

      return true;
    });
  }, [freights, periodFilter, searchQuery, origemFilter, modalidadeFilter, cteFilter]);

  // Filtered freights (etapa escolhida + cancelados só quando pedidos)
  const filteredFreights = useMemo(
    () =>
      boardBaseFreights.filter((f) => {
        if (f.situacaoOperacional === 'CANCELADO' && !includeCanceled && statusFilter !== 'CANCELADO') return false;
        if (statusFilter === 'TODOS') return true;
        // As etapas agrupadas seguem a mesma coluna do quadro (ex.: "Liberados" inclui em viagem e concluídos)
        if (statusFilter === 'RECEBIDO' || statusFilter === 'EM_PREPARACAO' || statusFilter === 'LIBERADO_MONITORAMENTO') return expedicaoColumnOf(f) === statusFilter;
        return f.situacaoOperacional === statusFilter;
      }),
    [boardBaseFreights, statusFilter, includeCanceled]
  );

  // Números do topo = contagem das MESMAS colunas do quadro, sobre a mesma lista (nunca divergem).
  // A fila geral (fretes sem dono) tem contador próprio e não entra na soma de "Minha fila".
  const summaryStats = useMemo(() => {
    const st = computeExpedicaoStats(boardBaseFreights);
    return {
      recebidos: st.RECEBIDO,
      emPreparacao: st.EM_PREPARACAO,
      liberadosMonitoramento: st.LIBERADO_MONITORAMENTO,
      comPendencia: st.PENDENCIAS,
      cancelados: st.CANCELADO,
      filaGeral: serverExpCounters?.DISPONIVEIS_FILA ?? 0,
    };
  }, [boardBaseFreights, serverExpCounters]);

  const handleSelectFreight = (f: UnifiedFreightRecord) => {
    setSelectedFreight(f);
    syncOperationalFormFromRecord(f);
    void loadFreightFullDetails(f.id);
  };

  const handleClaimFreight = async (freight: UnifiedFreightRecord) => {
    setActionBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiClaimFreightFromQueue(freight.id);
      if (!res.ok || !res.freight) {
        reportError(res.error || 'Erro ao assumir frete.');
        return;
      }
      const claimed = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === claimed.id ? claimed : f)));
      setSelectedFreight(claimed);
      syncOperationalFormFromRecord(claimed);
      void loadFreightFullDetails(claimed.id);
      showToast(`Frete ${claimed.protocol} assumido em sua fila da Expedição.`, {
        type: 'transfer',
        title: 'Frete assumido',
      });
      await loadFreights();
      notifyOtherModulesOfMutation(claimed);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Erro ao assumir frete.');
    } finally {
      setActionBusy(false);
    }
  };

  const activeVideoProofAtt = useMemo(() => {
    const byCategory = detailAnexos.find((a) => a.category === 'COMPROVANTE_VIDEOCHAMADA');
    if (byCategory) return byCategory;
    const linkedId = selectedFreight?.checklistFechamento?.videochamadaComprovanteAnexoId;
    if (linkedId) return detailAnexos.find((a) => a.id === linkedId) || null;
    return null;
  }, [detailAnexos, selectedFreight?.checklistFechamento?.videochamadaComprovanteAnexoId]);

  const videochamadaStatus = useMemo(() => {
    return getVideochamadaVerificationStatus(selectedFreight, detailAnexos);
  }, [selectedFreight, detailAnexos]);

  const persistPreparationData = async (options?: {
    overrideChecklist?: Partial<{
      motoristaConfirmado: boolean;
      veiculoConfirmado: boolean;
      condicoesConferidas: boolean;
      documentosConferidos: boolean;
      videochamadaRealizada: boolean;
      videochamadaObservacoes: string;
      ordemColetaEnviadaMotorista: boolean;
    }>;
    silentToast?: boolean;
  }): Promise<UnifiedFreightRecord | null> => {
    if (!selectedFreight) return null;
    setSavingOp(true);
    setErrorMsg(null);
    setValidationMissingItems([]);

    try {
      const valorCentavos = opValorContratadoReais
        ? parseBrlInputToCentavos(opValorContratadoReais)
        : 0;
      if (valorCentavos > 0 && !livePaymentBuild.valid) {
        reportError(
          livePaymentBuild.errors[0] ||
            'Condições de pagamento inválidas. Verifique os percentuais ou valores das parcelas.'
        );
        return null;
      }

      const nextMotorista =
        options?.overrideChecklist?.motoristaConfirmado ?? selectedFreight.checklistFechamento?.motoristaConfirmado ?? false;
      const nextVeiculo =
        options?.overrideChecklist?.veiculoConfirmado ?? selectedFreight.checklistFechamento?.veiculoConfirmado ?? false;
      const nextCondicoesDocs =
        options?.overrideChecklist?.condicoesConferidas ?? selectedFreight.checklistFechamento?.condicoesConferidas ?? false;
      const nextVideochamada =
        options?.overrideChecklist?.videochamadaRealizada ??
        hasVideochamadaProofOrDispensation(selectedFreight, detailAnexos);
      const nextVideoObs =
        options?.overrideChecklist?.videochamadaObservacoes ?? chkVideochamadaObs;
      const nextOrdemEnviada =
        options?.overrideChecklist?.ordemColetaEnviadaMotorista ?? selectedFreight.checklistFechamento?.ordemColetaEnviadaMotorista ?? false;

      const enrichedConfig: FreightPaymentConditionsConfig = {
        ...livePaymentBuild.config,
        parcelas: (livePaymentBuild.config.parcelas || []).map((p) => ({
          ...p,
          condicaoVencimento:
            p.tipo === 'ADIANTAMENTO'
              ? payCondicaoAdiant || 'Na Coleta / Liberação'
              : p.tipo === 'SALDO'
              ? payCondicaoSaldo || 'Após Comprovante de Entrega'
              : p.condicaoVencimento,
        })),
      };

      const res = await apiUpdateOperationalData(selectedFreight.id, {
        baseRevision: selectedFreight.revision,
        enderecoColeta: opEnderecoColeta,
        clienteContato: opClienteContato,
        instrucoesColetaEntrega: opInstrucoesColetaEntrega,
        tipoCarga: opTipoCarga,
        pesoKg: opPesoKg ? Number(opPesoKg) : undefined,
        volumes: opVolumes ? Number(opVolumes) : undefined,
        veiculoNecessario: opVeiculoNecessario,
        janelaColetaInicio: opJanelaColetaInicio,
        janelaColetaFim: opJanelaColetaFim,
        dataEntregaPrevistaIso: opDataEntregaPrevistaIso || undefined,
        motoristaNome: opMotoristaNome,
        motoristaCpf: opMotoristaCpf,
        motoristaTelefone: opMotoristaTelefone,
        transportadorNome: opTransportadorNome,
        transportadorDocumento: opTransportadorDoc,
        placaVeiculo: opPlacaVeiculo.toUpperCase(),
        placaCarreta: opPlacaCarreta.toUpperCase(),
        modalidadeExecucao: opModalidadeExecucao,
        veiculoFrotaId:
          opModalidadeExecucao === 'FROTA_PROPRIA' ? opVeiculoFrotaId || null : null,
        valorContratadoCentavos: valorCentavos > 0 ? valorCentavos : undefined,
        condicoesOperacionais: opCondicoesOperacionais || opInstrucoesColetaEntrega,
        condicoesPagamento: enrichedConfig.resumoTexto || opCondicoesPagamento,
        configuracaoPagamento: enrichedConfig,
        favorecidoPagamento: opFavorecidoPagamento,
        bancoPagamento: opBancoPagamento,
        tipoChavePix: opTipoChavePix,
        chavePix: opChavePix,
        equipeApoioChapaPixChave: opChapaPixChave,
        equipeApoioChapaFavorecido: opChapaFavorecido,
        observacoes: opObservacoes,
        motoristaRg: opMotoristaRg,
        motoristaCnh: opMotoristaCnh,
        placaBitrem: opPlacaBitrem.toUpperCase(),
        numeroPedido: opNumeroPedido,
        numeroOrcamento: opNumeroOrcamento,
        pontoReferencia: opPontoReferencia,
        especieCarga: opEspecieCarga,
        embalagemCarga: opEmbalagemCarga,
        valorMercadoriaCentavos: opValorMercadoriaReais
          ? parseBrlInputToCentavos(opValorMercadoriaReais)
          : undefined,
        quantidadeEntregas: opQuantidadeEntregas ? Number(opQuantidadeEntregas) : undefined,
        remetenteNome: opRemetenteNome,
        remetenteCnpjCpf: opRemetenteCnpjCpf,
        remetenteIe: opRemetenteIe,
        remetenteTelefone: opRemetenteTelefone,
        remetenteEndereco: opRemetenteEndereco,
        remetenteBairro: opRemetenteBairro,
        remetenteMunicipio: opRemetenteMunicipio,
        remetenteCep: opRemetenteCep,
        destinatarioNome: opDestinatarioNome,
        destinatarioCnpjCpf: opDestinatarioCnpjCpf,
        destinatarioIe: opDestinatarioIe,
        destinatarioTelefone: opDestinatarioTelefone,
        destinatarioEndereco: opDestinatarioEndereco,
        destinatarioBairro: opDestinatarioBairro,
        destinatarioMunicipio: opDestinatarioMunicipio,
        destinatarioCep: opDestinatarioCep,
        cliente: cliRazaoSocial.trim() || selectedFreight.cliente,
        clienteNomeFantasia: cliNomeFantasia.trim() || undefined,
        clienteCnpj: cliCnpjCpf.trim() || undefined,
        clienteInscricaoEstadual: cliInscricaoEstadual.trim() || undefined,
        clienteResponsavel: (cliResponsavel.trim() || opClienteContato.trim()) || undefined,
        clienteTelefone: cliTelefone.trim() || undefined,
        clienteEmail: cliEmail.trim() || undefined,
        clienteEndereco: cliEndereco.trim() || undefined,
        clienteObservacoes: cliObservacoes.trim() || undefined,
        monitoramentoResponsavelId: opMonitoramentoResponsavelId || null,
        checklistFechamento: {
          motoristaConfirmado: nextMotorista,
          veiculoConfirmado: nextVeiculo,
          condicoesConferidas: nextCondicoesDocs,
          documentosConferidos: nextCondicoesDocs,
          videochamadaRealizada: nextVideochamada,
          videochamadaObservacoes: nextVideoObs,
          ordemColetaEnviadaMotorista: nextOrdemEnviada,
        },
      });

      if (!res.ok || !res.freight) {
        reportError(res.error || 'Erro ao salvar dados da Expedição.');
        return null;
      }

      const saved = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === saved.id ? saved : f)));
      setSelectedFreight(saved);
      syncOperationalFormFromRecord(saved);
      if (res.historico) setDetailHistorico(res.historico);
      if (!options?.silentToast) {
        showToast(`Dados de preparação salvos no frete ${saved.protocol}.`, {
          type: 'success',
          title: 'Concluído',
        });
      }
      await loadFreights();
      notifyOtherModulesOfMutation(saved);
      return saved;
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Erro ao salvar dados da Expedição.');
      return null;
    } finally {
      setSavingOp(false);
    }
  };

  const handleToggleVerification = async (
    key: 'MOTORISTA' | 'VEICULO' | 'CONDICOES_DOCS' | 'VIDEOCHAMADA' | 'ORDEM_ENVIADA',
    nextVal: boolean
  ) => {
    if (!selectedFreight || verificationLock.current || savingOp || actionBusy) return;
    if (key === 'VIDEOCHAMADA') {
      if (!hasVideochamadaProofOrDispensation(selectedFreight, detailAnexos)) {
        reportError(
          'A comprovação da videochamada não pode ser concluída apenas com a seleção visual. Anexe a Foto de Comprovação da Videochamada ou utilize "Ignorar Etapa" com justificativa obrigatória.'
        );
        return;
      }
    }
    const draft = {
      ...selectedFreight,
      motoristaNome: opMotoristaNome,
      motoristaCpf: opMotoristaCpf,
      motoristaTelefone: opMotoristaTelefone,
      placaVeiculo: opPlacaVeiculo,
      veiculoNecessario: opVeiculoNecessario,
      condicoesOperacionais: opCondicoesOperacionais || opInstrucoesColetaEntrega,
      condicoesPagamento: livePaymentBuild.config.resumoTexto || opCondicoesPagamento,
      configuracaoPagamento: livePaymentBuild.config,
      valorContratadoCentavos: parseBrlInputToCentavos(opValorContratadoReais),
    };
    const issue = nextVal ? expeditionVerificationIssue(draft, key, detailAnexos) : null;
    if (issue) {
      reportError(issue.message);
      if (issue.field === 'exp-driver-docs') {
        setActiveDetailTab('ANEXOS');
      } else if (issue.field && issue.field !== 'exp-videochamada-proof') {
        setActiveDetailTab('PREPARACAO');
        requestAnimationFrame(() => document.getElementById(issue.field)?.focus());
      }
      return;
    }
    verificationLock.current = true;
    try {
      const saved = await persistPreparationData({
        overrideChecklist: {
          ...(key === 'MOTORISTA' ? { motoristaConfirmado: nextVal } : {}),
          ...(key === 'VEICULO' ? { veiculoConfirmado: nextVal } : {}),
          ...(key === 'CONDICOES_DOCS'
            ? { condicoesConferidas: nextVal, documentosConferidos: nextVal }
            : {}),
          ...(key === 'VIDEOCHAMADA' ? { videochamadaRealizada: nextVal } : {}),
          ...(key === 'ORDEM_ENVIADA' ? { ordemColetaEnviadaMotorista: nextVal } : {}),
        },
        silentToast: true,
      });
      if (!saved) syncOperationalFormFromRecord(selectedFreight);
    } finally {
      verificationLock.current = false;
    }
  };

  const handleUploadVideochamadaProof = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (videoProofFileRef.current) videoProofFileRef.current.value = '';
    if (!file || !selectedFreight) return;

    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|heic)$/i.test(file.name)) {
      reportError('A comprovação da videochamada exige um arquivo de imagem (PNG, JPG ou WebP).');
      return;
    }

    setVideoProofUploading(true);
    setErrorMsg(null);
    try {
      const prepared = await prepareMobileUploadFile(file, { maxBytes: 10 * 1024 * 1024 });
      const res = await apiUploadFreightAttachment(selectedFreight.id, {
        category: 'COMPROVANTE_VIDEOCHAMADA',
        fileName: prepared.fileName,
        label: `Foto de Comprovação da Videochamada — ${selectedFreight.protocol}`,
        dataUrl: prepared.dataUrl,
        conferido: true,
        autoClassify: false,
      });

      if (!res.ok || !res.freight) {
        reportError(
          res.error || 'Falha ao confirmar armazenamento da foto da videochamada no servidor.'
        );
        return;
      }

      const updated = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFreight(updated);
      syncOperationalFormFromRecord(updated);
      if (res.anexos) setDetailAnexos(res.anexos);
      if (res.historico) setDetailHistorico(res.historico);
      showToast(
        `Foto de comprovação da videochamada salva e vinculada ao protocolo ${updated.protocol}.`,
        { type: 'success', title: 'Videochamada Comprovada' }
      );
      await loadFreights();
      notifyOtherModulesOfMutation(updated);
    } catch (err) {
      reportError(
        err instanceof Error ? err.message : 'Erro ao enviar foto de comprovação da videochamada.'
      );
    } finally {
      setVideoProofUploading(false);
    }
  };

  const handleRemoveVideochamadaProof = async (attId: string) => {
    if (!selectedFreight) return;
    setVideoProofUploading(true);
    setErrorMsg(null);
    try {
      const res = await apiDeleteFreightAttachment(selectedFreight.id, attId);
      if (!res.ok || !res.freight) {
        reportError(res.error || 'Não foi possível remover a foto da videochamada.');
        return;
      }
      const updated = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFreight(updated);
      syncOperationalFormFromRecord(updated);
      if (res.anexos) setDetailAnexos(res.anexos);
      if (res.historico) setDetailHistorico(res.historico);
      showToast(`Foto da videochamada removida do protocolo ${updated.protocol}.`, {
        type: 'info',
        title: 'Foto Removida',
      });
      await loadFreights();
      notifyOtherModulesOfMutation(updated);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Erro ao remover foto da videochamada.');
    } finally {
      setVideoProofUploading(false);
    }
  };

  const handleConfirmSkipVideochamada = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFreight) return;
    const cleanReason = skipVideochamadaReason.trim();
    if (cleanReason.length < 5) {
      reportError('Informe uma justificativa obrigatória detalhada (mínimo de 5 caracteres).');
      return;
    }
    if (!skipVideochamadaConfirmed) {
      reportError('Marque a caixa de confirmação para registrar a dispensa na auditoria.');
      return;
    }

    setActionBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiExpedicaoAction(selectedFreight.id, {
        baseRevision: selectedFreight.revision,
        action: 'IGNORAR_VIDEOCHAMADA',
        motivo: cleanReason,
        reason: cleanReason,
        confirmed: true,
      });
      if (!res.ok || !res.freight) {
        reportError(res.error || 'Não foi possível dispensar a comprovação da videochamada.');
        return;
      }
      const updated = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFreight(updated);
      syncOperationalFormFromRecord(updated);
      if (res.historico) setDetailHistorico(res.historico);
      setShowSkipVideochamadaModal(false);
      setSkipVideochamadaReason('');
      setSkipVideochamadaConfirmed(false);
      showToast(
        `Comprovação da videochamada marcada como "Ignorado com Justificativa" no frete ${updated.protocol}.`,
        { type: 'info', title: 'Ignorado com Justificativa' }
      );
      await loadFreights();
      notifyOtherModulesOfMutation(updated);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Erro ao registrar dispensa da videochamada.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleUndoSkipVideochamada = async () => {
    if (!selectedFreight) return;
    setActionBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiExpedicaoAction(selectedFreight.id, {
        baseRevision: selectedFreight.revision,
        action: 'DESFAZER_DISPENSA_VIDEOCHAMADA',
        motivo: 'Dispensa revogada manualmente para anexação da foto de comprovação.',
      });
      if (!res.ok || !res.freight) {
        reportError(res.error || 'Não foi possível desfazer a dispensa da videochamada.');
        return;
      }
      const updated = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFreight(updated);
      syncOperationalFormFromRecord(updated);
      if (res.historico) setDetailHistorico(res.historico);
      showToast(
        `Dispensa revogada no frete ${updated.protocol}. O histórico da dispensa foi preservado na auditoria.`,
        { type: 'info', title: 'Dispensa Revogada' }
      );
      await loadFreights();
      notifyOtherModulesOfMutation(updated);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Erro ao desfazer dispensa da videochamada.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleEmitirOrdemColeta = async () => {
    if (!selectedFreight) return;
    setActionBusy(true);
    setErrorMsg(null);
    try {
      const saved = await persistPreparationData({ silentToast: true });
      if (!saved) return;
      const target = saved;
      const res = await apiExpedicaoAction(target.id, {
        action: 'EMITIR_ORDEM',
        baseRevision: target.revision,
      });
      if (!res.ok || !res.freight) {
        reportError(res.error || 'Erro ao gerar Ordem de Coleta.');
        return;
      }
      const updated = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFreight(updated);
      syncOperationalFormFromRecord(updated);
      if (res.historico) setDetailHistorico(res.historico);
      setShowOrderModal(true);
      showToast(`Ordem de Coleta gerada para o frete ${updated.protocol}.`, {
        type: 'success',
        title: 'Concluído',
      });
      await loadFreights();
      notifyOtherModulesOfMutation(updated);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Erro ao gerar Ordem de Coleta.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmarEnvioOrdemAoMotorista = async () => {
    if (!selectedFreight) return;
    setActionBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiExpedicaoAction(selectedFreight.id, {
        action: 'CONFIRMAR_ENVIO_ORDEM_MOTORISTA',
        baseRevision: selectedFreight.revision,
      });
      if (!res.ok || !res.freight) {
        reportError(res.error || 'Erro ao confirmar envio da Ordem de Coleta.');
        return;
      }
      const updated = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFreight(updated);
      syncOperationalFormFromRecord(updated);
      if (res.historico) setDetailHistorico(res.historico);
      showToast(`Envio da Ordem de Coleta ao motorista confirmado (${updated.protocol}).`, {
        type: 'success',
        title: 'Concluído',
      });
      await loadFreights();
      notifyOtherModulesOfMutation(updated);
    } catch (err) {
      reportError(
        err instanceof Error ? err.message : 'Erro ao confirmar envio da Ordem de Coleta.'
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleIgnorarOrdemColeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFreight) return;
    setActionBusy(true);
    setErrorMsg(null);
    try {
      const saved = await persistPreparationData({ silentToast: true });
      const target = saved || selectedFreight;
      const res = await apiExpedicaoAction(target.id, {
        action: 'IGNORAR_ORDEM_COLETA',
        motivo: skipOrderReason.trim() || undefined,
        baseRevision: target.revision,
      });
      if (!res.ok || !res.freight) {
        reportError(res.error || 'Não foi possível adiar a Ordem de Coleta.');
        return;
      }
      const updated = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFreight(updated);
      syncOperationalFormFromRecord(updated);
      if (res.historico) setDetailHistorico(res.historico);
      setShowSkipOrderModal(false);
      setSkipOrderReason('');
      showToast(
        `Ordem de coleta marcada como pendente no frete ${updated.protocol}. Você já pode liberar para Monitoramento ou emitir depois.`,
        { type: 'info', title: 'Ordem pendente' }
      );
      await loadFreights();
      notifyOtherModulesOfMutation(updated);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Erro ao adiar Ordem de Coleta.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleShareOrdemColeta = async (freight: UnifiedFreightRecord) => {
    const activeBrand = freight.empresaMarca === 'VL TRANSPORTES' ? 'VL TRANSPORTES' : 'RODOVAR';
    const company = COMPANY_LEGAL_PROFILES[activeBrand];
    const orderDisplay = extractOrderDisplayNumber(freight);
    const shareText = [
      `*ORDEM DE COLETA ${activeBrand} Nº ${orderDisplay.seqFormatted} — FRETE ${freight.protocol}*`,
      `CNPJ: ${company.cnpj}`,
      `Origem: ${freight.origemCidadeUf} (${freight.enderecoColeta || '—'})`,
      `Destino: ${freight.destinoCidadeUf} (${freight.enderecoEntrega || '—'})`,
      `Coleta: ${formatIsoDateBr(freight.dataColetaIso)} ${freight.janelaColetaInicio || ''}`,
      `Carga: ${freight.tipoCarga || '—'} ${freight.pesoKg ? `(${freight.pesoKg} kg)` : ''}`,
      `Motorista: ${freight.motoristaNome || '—'} (CPF: ${freight.motoristaCpf || '—'})`,
      `Placas: ${freight.placaVeiculo || '—'} ${freight.placaCarreta ? `/ ${freight.placaCarreta}` : ''}`,
      `Instruções: ${freight.instrucoesColetaEntrega || freight.condicoesOperacionais || 'Apresentar documentos e EPIs no local.'}`,
    ].join('\n');

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `Ordem de Coleta ${orderDisplay.seqFormatted} — ${activeBrand}`,
          text: shareText,
        });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(shareText);
      showToast('Resumo da Ordem de Coleta copiado para envio ao motorista.');
    } catch {
      showToast('Use "Baixar PDF (2 vias A4)" ou "Imprimir" para enviar a Ordem ao motorista.');
    }
  };

  const handleLiberarParaMonitoramento = async () => {
    if (!selectedFreight || actionBusy || savingOp || verificationLock.current) return;
    setErrorMsg(null);
    setValidationMissingItems([]);

    const missing: string[] = [];
    if (!opEnderecoColeta.trim()) missing.push('Endereço de coleta');
    if (!opTipoCarga.trim()) missing.push('Material / tipo de carga');
    if (!opVeiculoNecessario.trim()) missing.push('Tipo de veículo');
    if (!(Number(opPesoKg) > 0)) missing.push('Peso da carga maior que zero (Dados Operacionais)');
    if (!opMotoristaNome.trim()) missing.push('Nome completo do motorista');
    const cleanCpf = opMotoristaCpf.replace(/\D/g, '');
    if (cleanCpf.length !== 11) missing.push('CPF válido do motorista (11 dígitos)');
    const cleanPhone = opMotoristaTelefone.replace(/\D/g, '');
    if (cleanPhone.length < 10) missing.push('Telefone válido do motorista');
    if (!opPlacaVeiculo.trim()) missing.push('Placa do veículo');
    const missingConditions = (opCondicoesOperacionais || opInstrucoesColetaEntrega).trim().length < 3;
    const valorCentavos = parseBrlInputToCentavos(opValorContratadoReais);
    if (valorCentavos <= 0) missing.push('Valor contratado do motorista maior que zero');
    const missingPayment = !livePaymentBuild.valid;
    if (missingPayment) {
      for (const err of livePaymentBuild.errors) {
        missing.push(err);
      }
    }
    if (missingConditions)
      missing.push('Condições operacionais: preencha na aba Dados Operacionais (mínimo 3 caracteres)');
    if (!chkMotorista) missing.push('Verificação: Dados do motorista conferidos');
    if (!chkVeiculo) missing.push('Verificação: Veículo conferido');
    if (!chkCondicoesEDocs) missing.push('Verificação: Condições e documentos conferidos');
    const hasVideoProofOrDispensation = hasVideochamadaProofOrDispensation(
      selectedFreight,
      detailAnexos
    );
    if (!hasVideoProofOrDispensation) {
      missing.push(
        'Verificação 4: Comprovação da videochamada pendente — anexe a Foto de Comprovação da Videochamada ou utilize "Ignorar Etapa" com justificativa obrigatória'
      );
    }
    if (!chkOrdemEnviada && !selectedFreight.ordemColetaPendente) {
      missing.push(
        'Verificação: Ordem de coleta enviada ao motorista (ou clique em "Ignorar por enquanto")'
      );
    }
    if (!opMonitoramentoResponsavelId) {
      missing.push('Seleção do Operador de Monitoramento responsável');
    }

    // CT-e, MDF-e e RPA ficam com o Monitoramento e não bloqueiam a liberação pela Expedição.

    if (missing.length > 0) {
      if (missingConditions || missingPayment) {
        setActiveDetailTab('PREPARACAO');
        requestAnimationFrame(() =>
          document
            .getElementById(missingConditions ? 'exp-operational-conditions' : 'exp-payment-mode')
            ?.focus()
        );
      } else if (!hasVideoProofOrDispensation) {
        setActiveDetailTab('VERIFICACOES');
      }
      setValidationMissingItems(missing);
      const summaryErr = `Para liberar ao Monitoramento, conclua os ${missing.length} item(ns) pendente(s): ${missing.slice(0, 3).join('; ')}${missing.length > 3 ? ` (+${missing.length - 3})` : ''}.`;
      reportError(
        `Para liberar ao Monitoramento, conclua os ${missing.length} item(ns) pendente(s) abaixo.`,
        summaryErr
      );
      return;
    }

    setActionBusy(true);
    try {
      const saved = await persistPreparationData({ silentToast: true });
      if (!saved) return;

      const res = await apiExpedicaoAction(saved.id, {
        action: 'LIBERAR_PARA_MONITORAMENTO',
        monitoramentoResponsavelId: opMonitoramentoResponsavelId,
        baseRevision: saved.revision,
      });

      if (!res.ok || !res.freight) {
        if (res.missingFields && res.missingFields.length > 0) {
          setValidationMissingItems(res.missingFields);
        }
        reportError(res.error || 'Erro ao liberar frete para o Monitoramento.');
        return;
      }

      const updated = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFreight(updated);
      syncOperationalFormFromRecord(updated);
      if (res.historico) setDetailHistorico(res.historico);
      showToast(
        `Frete ${updated.protocol} liberado para Monitoramento (${updated.monitoramentoResponsavelNome || 'Operador'})!`,
        { type: 'transfer', title: 'Liberado ao Monitoramento' }
      );
      await loadFreights();
      notifyOtherModulesOfMutation(updated);
    } catch (err) {
      reportError(
        err instanceof Error ? err.message : 'Erro ao liberar frete para o Monitoramento.'
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleReturnToComercial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFreight) return;
    if (!returnObservation.trim()) {
      reportError('Informe o motivo da devolução para o Comercial.');
      return;
    }
    setActionBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiExpedicaoAction(selectedFreight.id, {
        action: 'DEVOLVER_COMERCIAL',
        motivo: returnObservation.trim(),
        baseRevision: selectedFreight.revision,
      });
      if (!res.ok || !res.freight) {
        reportError(res.error || 'Erro ao devolver ao Comercial.');
        return;
      }
      const updated = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFreight(updated);
      setShowReturnModal(false);
      setReturnObservation('');
      showToast(`Frete ${updated.protocol} devolvido ao Comercial com justificativa.`, {
        type: 'transfer',
        title: 'Devolvido ao Comercial',
      });
      await loadFreights();
      notifyOtherModulesOfMutation(updated);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Erro ao devolver ao Comercial.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteFreight = async () => {
    if (!confirmDeleteFreight || deletingFreight) return;
    if (!deletePassword.trim()) {
      setDeletePasswordError('Informe sua senha de acesso para confirmar a exclusão.');
      return;
    }
    setDeletingFreight(true);
    setErrorMsg(null);
    setDeletePasswordError(null);
    try {
      const target = confirmDeleteFreight;
      const res = await apiDeleteFreight(target.id, deletePassword);
      if (!res.ok) {
        const msg = res.error || 'Não foi possível excluir o frete.';
        setDeletePasswordError(msg);
        reportError(msg);
        return;
      }
      setConfirmDeleteFreight(null);
      setDeletePassword('');
      setDeletePasswordError(null);
      setFreights((prev) => prev.filter((item) => item.id !== target.id));
      if (selectedFreight?.id === target.id) {
        setSelectedFreight(null);
      }
      showToast(`Frete ${target.protocol} excluído permanentemente.`, {
        type: 'success',
        title: 'Frete Excluído',
      });
      await loadFreights();
      notifyOtherModulesOfMutation(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao excluir frete.';
      setDeletePasswordError(msg);
      reportError(msg);
    } finally {
      setDeletingFreight(false);
    }
  };

  const handleOccAttachmentChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const prepared = await prepareMobileUploadFile(file, { maxBytes: 10 * 1024 * 1024 });
      setOccAttachment({ fileName: prepared.fileName, dataUrl: prepared.dataUrl });
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Erro ao preparar anexo da ocorrência.');
    }
  };

  const handleCreateOccurrence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFreight || !occTitulo.trim()) return;
    setOccBusy(true);
    try {
      const res = await apiRegisterFreightOccurrence(selectedFreight.id, {
        title: occTitulo.trim(),
        description: occDescricao.trim(),
        severity: occSeveridade,
        attachment: occAttachment || undefined,
      });
      if (!res.ok || !res.freight) {
        reportError(res.error || 'Erro ao registrar ocorrência.');
        return;
      }
      const updated = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFreight(updated);
      if (res.ocorrencias) setDetailOcorrencias(res.ocorrencias);
      if (res.historico) setDetailHistorico(res.historico);
      if (res.anexos) setDetailAnexos(res.anexos);
      setOccTitulo('');
      setOccDescricao('');
      setOccAttachment(null);
      showToast(
        occAttachment
          ? 'Ocorrência operacional e anexo registrados.'
          : 'Ocorrência operacional registrada.',
        { type: 'success', title: 'Concluído' }
      );
      await loadFreights();
      notifyOtherModulesOfMutation(updated);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Erro ao registrar ocorrência.');
    } finally {
      setOccBusy(false);
    }
  };

  const handleResolveOccurrence = async (occId: string) => {
    if (!selectedFreight) return;
    setOccBusy(true);
    try {
      const res = await apiResolveFreightOccurrence(selectedFreight.id, occId);
      if (!res.ok || !res.freight) {
        reportError(res.error || 'Erro ao resolver ocorrência.');
        return;
      }
      const updated = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFreight(updated);
      if (res.ocorrencias) setDetailOcorrencias(res.ocorrencias);
      if (res.historico) setDetailHistorico(res.historico);
      showToast('Ocorrência marcada como resolvida.', { type: 'success', title: 'Concluído' });
      await loadFreights();
      notifyOtherModulesOfMutation(updated);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Erro ao resolver ocorrência.');
    } finally {
      setOccBusy(false);
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedFreight) return;

    setAttBusy(true);
    setErrorMsg(null);
    try {
      const prepared = await prepareMobileUploadFile(file, { maxBytes: 10 * 1024 * 1024 });

      const res = await apiUploadFreightAttachment(selectedFreight.id, {
        category: attCategory,
        fileName: prepared.fileName,
        label: prepared.fileName,
        dataUrl: prepared.dataUrl,
      });

      if (!res.ok || !res.freight) {
        reportError(res.error || 'Erro ao enviar anexo.');
        return;
      }

      const updated = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFreight(updated);
      if (res.anexos) setDetailAnexos(res.anexos);
      if (res.historico) setDetailHistorico(res.historico);
      showToast(`Anexo "${prepared.fileName}" vinculado ao frete.`, {
        type: 'success',
        title: 'Concluído',
      });
      await loadFreights();
      notifyOtherModulesOfMutation(updated);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Erro ao enviar anexo.');
    } finally {
      setAttBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleVerifyAttachment = async (attId: string) => {
    if (!selectedFreight) return;
    setAttBusy(true);
    try {
      const res = await apiVerifyFreightAttachment(selectedFreight.id, attId, true);
      if (!res.ok || !res.freight) {
        reportError(res.error || 'Erro ao conferir anexo.');
        return;
      }
      const updated = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFreight(updated);
      if (res.anexos) setDetailAnexos(res.anexos);
      if (res.historico) setDetailHistorico(res.historico);
      showToast('Documento/comprovante conferido.', { type: 'success', title: 'Concluído' });
      await loadFreights();
      notifyOtherModulesOfMutation(updated);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Erro ao conferir anexo.');
    } finally {
      setAttBusy(false);
    }
  };

  const handleTransferExpedicao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFreight || !transferTargetId || !transferMotivo.trim()) return;
    setTransferBusy(true);
    try {
      const res = await apiTransferFreightResponsibility(selectedFreight.id, {
        sector: 'EXPEDICAO',
        newResponsibleId: transferTargetId,
        reason: transferMotivo.trim(),
        baseRevision: selectedFreight.revision,
      });
      if (!res.ok || !res.freight) {
        reportError(res.error || 'Erro ao transferir responsabilidade.');
        return;
      }
      const updated = res.freight;
      setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFreight(updated);
      if (res.historico) setDetailHistorico(res.historico);
      setTransferTargetId('');
      setTransferMotivo('');
      showToast('Responsabilidade operacional transferida.', {
        type: 'transfer',
        title: 'Transferido',
      });
      await loadFreights();
      notifyOtherModulesOfMutation(updated);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Erro ao transferir responsabilidade.');
    } finally {
      setTransferBusy(false);
    }
  };

  return (
    <div className="space-y-4">

      {/* 1. HEADER BANNER */}
      <div
        className="rv-hero relative overflow-hidden rounded-2xl p-5 mb-5 text-white shadow-md border border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
        style={{
          background: "linear-gradient(90deg, #061019 0%, rgba(6,16,25,0.92) 38%, rgba(6,16,25,0.48) 72%, rgba(6,16,25,0.12) 100%), url('/assets/banner-rodovar-conecta-highway.png') center right / cover no-repeat #101a24"
        }}
      >
        <div className="relative z-10">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
              Meus Fretes — Expedição
            </h1><DriverLookupButton/>
            {hasDualProfile && onSwitchToComercial && (
              <button
                type="button"
                onClick={onSwitchToComercial}
                className="inline-flex items-center gap-1.5 text-[11px] font-extrabold bg-[#FFD400] text-slate-950 px-3 py-1 rounded-lg hover:bg-[#ffe033] transition cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>Ir para Comercial</span>
              </button>
            )}
          </div>
          <p className="rv-hero-desc text-xs text-gray-200 font-medium mt-1">
            Preparação operacional, conferência dos 5 itens, videochamada com motorista, emissão da Ordem de Coleta e liberação para o Monitoramento
          </p>
        </div>

        <div className="rv-hero-user relative z-10 flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-2 bg-black/40 backdrop-blur-sm border border-white/15 rounded-full pl-1.5 pr-3.5 py-1 shadow-2xs">
            <div className="w-7 h-7 rounded-full bg-[#FFD400] text-[#080B0D] font-black text-xs flex items-center justify-center">
              {getInitials(currentUser.name)}
            </div>
            <span className="text-xs font-extrabold text-white">
              {currentUser.name.split(' ').slice(0, 2).join(' ')}
            </span>
            <span className="text-xs text-gray-300">•</span>
            <span className="text-xs font-semibold text-[#FFD400]">Expedição</span>
          </div>
        </div>
      </div>

      {/* Viagens consolidadas: um motorista com fretes de vários vendedores */}
      <ViagensPainel currentUser={currentUser} modo="EXPEDICAO" />

      {/* Error Banner */}
      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-900 rounded-xl p-3 text-xs font-bold flex items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-[#E5252A] shrink-0 mt-0.5" />
            <div>
              <span>{errorMsg}</span>
              {validationMissingItems.length > 0 && (
                <ul className="mt-1.5 list-disc list-inside space-y-0.5 text-[11px] font-semibold text-red-800">
                  {validationMissingItems.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setValidationMissingItems([]);
            }}
            className="text-red-700 hover:text-red-950 font-black cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 2. TOP SUMMARY CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl p-3.5 border border-gray-200/80 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/60 flex items-center justify-center text-amber-700 shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-gray-500">{viewScope === 'QUEUE' ? 'Na fila geral' : 'Recebidos'}</p>
            <p className="text-xl font-black text-amber-800 tabular-nums leading-tight">
              {summaryStats.recebidos}
            </p>
            {viewScope !== 'QUEUE' && summaryStats.filaGeral > 0 && (
              <button
                type="button"
                onClick={() => setViewScope('QUEUE')}
                className="text-[10px] font-bold text-amber-700 hover:text-amber-900 underline underline-offset-2"
              >
                +{summaryStats.filaGeral} na fila geral · ver
              </button>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl p-3.5 border border-gray-200/80 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200/60 flex items-center justify-center text-blue-700 shrink-0">
            <Video className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-gray-500">Em preparação</p>
            <p className="text-xl font-black text-blue-800 tabular-nums leading-tight">
              {summaryStats.emPreparacao}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-3.5 border border-gray-200/80 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200/60 flex items-center justify-center text-emerald-700 shrink-0">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-gray-500">Liberados ao Monitoramento</p>
            <p className="text-xl font-black text-emerald-700 tabular-nums leading-tight">
              {summaryStats.liberadosMonitoramento}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-3.5 border border-gray-200/80 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200/60 flex items-center justify-center text-[#E5252A] shrink-0">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-gray-500">Com pendências</p>
            <p className="text-xl font-black text-[#E5252A] tabular-nums leading-tight">
              {summaryStats.comPendencia}
            </p>
          </div>
        </div>
      </div>

      {/* 3. FILTER & VIEW MODE BAR */}
      <div className="bg-white rounded-2xl p-3 border border-gray-200/80 shadow-2xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar frete, cliente, placa ou motorista..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#F3F5F7] border border-gray-200 text-xs text-[#15191D] placeholder-gray-400 focus:outline-none focus:border-[#FFD400]"
            />
          </div>

          <div className="inline-flex items-center gap-1.5 bg-[#F3F5F7] border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs">
            <Calendar className="w-3.5 h-3.5 text-gray-500" />
            <select
              value={periodFilter}
              onChange={(e) =>
                setPeriodFilter(e.target.value as 'HOJE' | 'SEMANA' | 'MES' | 'TODOS')
              }
              className="bg-transparent font-semibold text-[#15191D] focus:outline-none cursor-pointer"
            >
              <option value="TODOS">Todos os dias</option>
              <option value="HOJE">Coletas de hoje</option>
              <option value="SEMANA">Esta semana</option>
              <option value="MES">Este mês</option>
            </select>
          </div>

          <div className="inline-flex items-center gap-1.5 bg-[#F3F5F7] border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs">
            <User className="w-3.5 h-3.5 text-gray-500" />
            <select
              value={
                viewScope === 'MINE'
                  ? 'MINE'
                  : viewScope === 'QUEUE'
                  ? 'QUEUE'
                  : responsibleFilterId || 'TEAM'
              }
              onChange={(e) => {
                const val = e.target.value;
                if (val === 'MINE') {
                  setViewScope('MINE');
                  setResponsibleFilterId('');
                } else if (val === 'QUEUE') {
                  setViewScope('QUEUE');
                  setResponsibleFilterId('');
                } else if (val === 'TEAM') {
                  setViewScope('TEAM');
                  setResponsibleFilterId('');
                } else {
                  setViewScope('TEAM');
                  setResponsibleFilterId(val);
                }
              }}
              className="bg-transparent font-semibold text-[#15191D] focus:outline-none cursor-pointer"
            >
              <option value="MINE">
                {currentUser.accessLevel === 'ADMINISTRADOR'
                  ? 'Minha fila'
                  : `Minha fila (${currentUser.name.split(' ')[0]})`}
              </option>
              <option value="QUEUE">
                Disponíveis na fila ({summaryStats.filaGeral})
              </option>
              {canViewTeam && <option value="TEAM">Equipe: Todos da Expedição</option>}
              {canViewTeam &&
                expedicaoOperators.map((op) => (
                  <option key={op.id} value={op.id}>
                    Expedição: {op.name}
                  </option>
                ))}
            </select>
          </div>

          <div className="inline-flex items-center gap-1.5 bg-[#F3F5F7] border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs">
            <select
              value={includeCanceled ? 'CANCELADO' : statusFilter}
              onChange={(e) => {
                const val = e.target.value;
                if (val === 'CANCELADO') {
                  handleToggleIncludeCanceled(true);
                } else {
                  if (includeCanceled) {
                    handleToggleIncludeCanceled(false);
                  }
                  setStatusFilter(val);
                }
              }}
              className="bg-transparent font-semibold text-[#15191D] focus:outline-none cursor-pointer"
            >
              <option value="TODOS">Etapa: Todas</option>
              <option value="DISPONIVEL_FILA">Disponível na fila</option>
              <option value="RECEBIDO">Recebidos</option>
              <option value="EM_PREPARACAO">Em preparação</option>
              <option value="LIBERADO_MONITORAMENTO">Liberados ao Monitoramento</option>
              <option value="DEVOLVIDO_CORRECAO">Devolvidos para correção</option>
              <option value="CANCELADO">Cancelados</option>
            </select>
          </div>

          <div className={`${moreFilterCls} inline-flex items-center gap-1.5 bg-[#F3F5F7] border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs`}>
            <select
              value={origemFilter}
              onChange={(e) => setOrigemFilter(e.target.value)}
              className="bg-transparent font-semibold text-[#15191D] focus:outline-none cursor-pointer"
            >
              <option value="TODAS">Origem: Todas</option>
              <option value="FRETEBRAS">FreteBras</option>
              <option value="CLIENTE_DIRETO">Cliente Direto</option>
              <option value="CONTRATO">Contrato</option>
              <option value="OUTRAS_ORIGENS">Outras</option>
            </select>
          </div>

          <div className={`${moreFilterCls} inline-flex items-center gap-1.5 bg-[#F3F5F7] border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs`}>
            <select
              value={modalidadeFilter}
              onChange={(e) => setModalidadeFilter(e.target.value)}
              className="bg-transparent font-semibold text-[#15191D] focus:outline-none cursor-pointer"
            >
              <option value="TODAS">Execução: Todas</option>
              <option value="FROTA_PROPRIA">Frota Própria</option>
              <option value="TRANSPORTADOR_TERCEIRIZADO">Terceirizado</option>
              <option value="MOTORISTA_AUTONOMO">Autônomo</option>
              <option value="VEICULO_CONTRATADO">Veículo Contratado</option>
            </select>
          </div>

          <input
            type="text"
            value={cteFilter}
            onChange={(e) => setCteFilter(e.target.value)}
            placeholder="CT-e / Chave"
            className={`${showMoreFilters ? '' : 'hidden sm:block'} w-28 bg-[#F3F5F7] border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs font-medium text-[#15191D] focus:outline-none focus:border-[#FFD400]`}
          />

          <button
            type="button"
            onClick={() => setShowMoreFilters((v) => !v)}
            className="sm:hidden inline-flex items-center gap-1 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-bold text-gray-700"
            aria-expanded={showMoreFilters}
          >
            {showMoreFilters ? 'Menos filtros' : 'Mais filtros'}
          </button>
          <label className={`${moreFilterCls} inline-flex items-center gap-1.5 text-xs font-semibold text-gray-700 cursor-pointer select-none`}>
            <input
              type="checkbox"
              checked={includeCanceled}
              onChange={(e) => handleToggleIncludeCanceled(e.target.checked)}
              className="rounded border-gray-300 text-[#080B0D] focus:ring-[#FFD400]"
            />
            <span>Mostrar cancelados ({summaryStats.cancelados})</span>
          </label>
        </div>

        {/* Display Mode Toggle */}
        <div className="inline-flex items-center bg-[#F3F5F7] p-1 rounded-xl border border-gray-200">
          <button
            type="button"
            onClick={() => setDisplayMode('LISTA')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer ${
              displayMode === 'LISTA'
                ? 'bg-[#FFD400] text-[#080B0D] shadow-2xs'
                : 'text-gray-600 hover:text-[#15191D]'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>Lista</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (includeCanceled) {
                setIncludeCanceled(false);
                setStatusFilter('TODOS');
              }
              setDisplayMode('QUADRO');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer ${
              displayMode === 'QUADRO'
                ? 'bg-[#FFD400] text-[#080B0D] shadow-2xs'
                : 'text-gray-600 hover:text-[#15191D]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Quadro</span>
          </button>
        </div>
      </div>

      {/* 4. MAIN WORKSPACE: OPERATIONAL LIST OR KANBAN BOARD */}
      {displayMode === 'LISTA' ? (
        <div className="bg-white rounded-2xl border border-gray-200/80 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F3F5F7] border-b border-gray-200 text-[11px] font-extrabold text-gray-500 uppercase tracking-wider">
                    <th className="py-3 px-3.5">Frete</th>
                    <th className="py-3 px-3">Cliente e rota</th>
                    <th className="py-3 px-3">Coleta</th>
                    <th className="py-3 px-3">Motorista / Placa</th>
                    <th className="py-3 px-3">Verificações</th>
                    <th className="py-3 px-3.5 text-right">Etapa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {loading && filteredFreights.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-gray-400">
                        <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-1.5 text-gray-400" />
                        Carregando fila da Expedição...
                      </td>
                    </tr>
                  ) : filteredFreights.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-gray-400 font-medium">
                        {includeCanceled || statusFilter === 'CANCELADO'
                          ? 'Nenhum frete cancelado encontrado na fila selecionada.'
                          : 'Nenhum frete encontrado na fila selecionada.'}
                      </td>
                    </tr>
                  ) : (
                    filteredFreights.map((f) => {
                      const isSelected = selectedFreight?.id === f.id;
                      const verifCount = countCompletedVerifications(f);
                      return (
                        <tr
                          key={f.id}
                          onClick={() => handleSelectFreight(f)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-[#FFFDF0]' : 'hover:bg-gray-50/90'
                          }`}
                        >
                          <td className="py-3 px-3.5 align-top">
                            <div
                              className={`pl-2 border-l-4 ${
                                isSelected ? 'border-[#FFD400]' : 'border-transparent'
                              }`}
                            >
                              <p className="font-black text-[#15191D] text-xs">{f.protocol}<ViagemBadge protocolo={f.viagemProtocolo} ordem={f.viagemOrdem} /><UnitUnavailableBadge unit={f.unidadeOperacional} compact className="ml-1" /></p>
                              <p className="text-[10px] text-gray-400">
                                Com.: {f.comercialResponsavelNome.split(' ')[0]}
                              </p>
                            </div>
                          </td>

                          <td className="py-3 px-3 align-top">
                            <p className="font-extrabold text-[#15191D]">{f.cliente}</p>
                            <p className="text-[11px] text-gray-600 mt-0.5">
                              {f.origemCidadeUf} → {f.destinoCidadeUf}
                            </p>
                            <div className="flex flex-wrap items-center gap-1 mt-1">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${
                                  COMMERCIAL_ORIGIN_LABELS[f.origemComercial || 'CLIENTE_DIRETO'].badgeClass
                                }`}
                              >
                                {COMMERCIAL_ORIGIN_LABELS[f.origemComercial || 'CLIENTE_DIRETO'].short}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${
                                  EXECUTION_MODALITY_LABELS[
                                    f.modalidadeExecucao || 'TRANSPORTADOR_TERCEIRIZADO'
                                  ].badgeClass
                                }`}
                              >
                                {
                                  EXECUTION_MODALITY_LABELS[
                                    f.modalidadeExecucao || 'TRANSPORTADOR_TERCEIRIZADO'
                                  ].short
                                }
                              </span>
                              {f.cteControle?.numero && (
                                <span className="px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                  CT-e {f.cteControle.numero}
                                </span>
                              )}
                            </div>
                            {f.camposPendentesExpedicao &&
                              f.camposPendentesExpedicao.length > 0 &&
                              f.situacaoOperacional !== 'LIBERADO_MONITORAMENTO' && (
                                <span className="inline-block mt-1 text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                  Completar: {f.camposPendentesExpedicao.slice(0, 2).join(', ')}
                                  {f.camposPendentesExpedicao.length > 2
                                    ? ` +${f.camposPendentesExpedicao.length - 2}`
                                    : ''}
                                </span>
                              )}
                          </td>

                          <td className="py-3 px-3 align-top whitespace-nowrap">
                            <p className="font-bold text-[#15191D]">
                              {formatIsoDateBr(f.dataColetaIso)}
                            </p>
                            <p className="text-[11px] text-gray-500">
                              {f.janelaColetaInicio || '08:00'}
                              {f.janelaColetaFim ? ` - ${f.janelaColetaFim}` : ''}
                            </p>
                          </td>

                          <td className="py-3 px-3 align-top">
                            {f.motoristaNome ? (
                              <>
                                <p className="font-bold text-[#15191D]">{f.motoristaNome}</p>
                                <p className="text-[11px] text-gray-500 font-mono">
                                  {f.placaVeiculo || 'Sem placa'}
                                </p>
                              </>
                            ) : (
                              <span className="inline-block bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-extrabold px-2 py-0.5 rounded-md">
                                Definir motorista
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-3 align-top whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                                verifCount === 5
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-gray-100 text-gray-700 border border-gray-200'
                              }`}
                            >
                              <ShieldCheck className="w-3 h-3" />
                              {verifCount}/5 itens
                            </span>
                            {f.checklistFechamento?.videochamadaRealizada && (
                              <span className="block text-[10px] font-bold text-blue-700 mt-0.5">
                                ✓ Videochamada OK
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-3.5 align-top text-right">
                            <div className="flex flex-col items-end gap-1">
                              <span
                                className={`inline-block text-[10px] font-extrabold px-2.5 py-1 rounded-md border whitespace-normal text-right leading-tight ${getOperationalBadgeStyle(
                                  f.situacaoOperacional
                                )}`}
                              >
                                {formatSituacaoOperacionalLabel(f.situacaoOperacional)}
                              </span>
                              {(f.situacaoOperacional === 'LIBERADO_MONITORAMENTO' ||
                                f.situacaoOperacional === 'EM_TRANSPORTE' ||
                                f.situacaoOperacional === 'CONCLUIDO') && (
                                <span className="text-[10px] font-bold text-emerald-700">
                                  Monit.: {formatSituacaoMonitoramentoLabel(f.situacaoMonitoramento)}
                                </span>
                              )}
                              {f.ordemColetaPendente && !f.ordemCarregamentoNumero && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                                  <Clock className="w-2.5 h-2.5" />
                                  Ordem de coleta pendente
                                </span>
                              )}
                              {f.situacaoOperacional === 'DISPONIVEL_FILA' && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleClaimFreight(f);
                                  }}
                                  className="text-[10px] font-extrabold bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] px-2.5 py-1 rounded-md shadow-2xs cursor-pointer"
                                >
                                  Assumir frete
                                </button>
                              )}
                              {f.situacaoOperacional === 'CANCELADO' && canReactivate && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setTargetReactivateFreight(f);
                                    setReactivateMotivo('');
                                    setShowReactivateModal(true);
                                  }}
                                  className="inline-flex items-center gap-1 text-[10px] font-extrabold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 px-2 py-0.5 rounded cursor-pointer mt-1"
                                >
                                  <RotateCcw className="w-2.5 h-2.5" />
                                  <span>Reativar</span>
                                </button>
                              )}
                              {canDeleteFreights && <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDeleteFreight(f);
                                }}
                                className="inline-flex items-center gap-1 text-[10px] font-extrabold bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 px-2 py-0.5 rounded cursor-pointer mt-1"
                                title="Excluir frete permanentemente"
                                aria-label={`Excluir frete ${f.protocol}`}
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                                <span>Excluir</span>
                              </button>}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
        </div>
      ) : (
        /* 4B. KANBAN BOARD VIEW FOR EXPEDIÇÃO (Recebidos → Em preparação → Liberados ao Monitoramento) */
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 items-start">
          {EXPEDICAO_BOARD_COLUMNS.map((col) => {
            // Mesma regra dos números do topo (src/lib/freightBoardStages.ts)
            const items = filteredFreights.filter((f) => expedicaoColumnOf(f) === col.id);

            return (
              <div
                key={col.id}
                className="bg-[#EBEEF2] rounded-2xl p-3 border border-gray-200/90 flex flex-col min-h-[420px]"
              >
                <div
                  className={`rounded-xl px-3 py-2.5 mb-3 border flex items-center justify-between ${col.headerBg}`}
                >
                  <div>
                    <h3 className="text-xs font-black text-[#15191D] uppercase tracking-wide">
                      {col.title}
                    </h3>
                    <p className="text-[10px] text-gray-500 font-medium">{col.subtitle}</p>
                  </div>
                  <span
                    className={`text-xs font-black px-2.5 py-0.5 rounded-full tabular-nums ${col.badgeBg}`}
                  >
                    {items.length}
                  </span>
                </div>

                <div className="space-y-2.5 flex-1">
                  {items.length === 0 ? (
                    <div className="text-center py-10 px-3 text-xs text-gray-400 border border-dashed border-gray-300 rounded-xl">
                      Nenhum frete nesta etapa
                    </div>
                  ) : (
                    items.map((f) => {
                      const verifCount = countCompletedVerifications(f);
                      return (
                        <div
                          key={f.id}
                          onClick={() => handleSelectFreight(f)}
                          className="bg-white rounded-xl p-3.5 border border-gray-200/90 shadow-2xs hover:shadow-md hover:border-[#FFD400] transition cursor-pointer space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="bg-[#080B0D] text-[#FFD400] text-[11px] font-black px-2 py-0.5 rounded">
                              {f.protocol}
                            </span><ViagemBadge protocolo={f.viagemProtocolo} ordem={f.viagemOrdem} /><UnitUnavailableBadge unit={f.unidadeOperacional} compact className="ml-1" />
                            <span className="text-[10px] font-extrabold text-gray-600">
                              {verifCount}/5 verificações
                            </span>
                          </div>
                          <div>
                            <p className="text-xs font-extrabold text-[#15191D]">{f.cliente}</p>
                            <p className="text-[11px] text-gray-600">
                              {f.origemCidadeUf} → {f.destinoCidadeUf}
                            </p>
                            <div className="flex flex-wrap items-center gap-1 mt-1.5">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${
                                  COMMERCIAL_ORIGIN_LABELS[f.origemComercial || 'CLIENTE_DIRETO'].badgeClass
                                }`}
                              >
                                {COMMERCIAL_ORIGIN_LABELS[f.origemComercial || 'CLIENTE_DIRETO'].short}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${
                                  EXECUTION_MODALITY_LABELS[
                                    f.modalidadeExecucao || 'TRANSPORTADOR_TERCEIRIZADO'
                                  ].badgeClass
                                }`}
                              >
                                {
                                  EXECUTION_MODALITY_LABELS[
                                    f.modalidadeExecucao || 'TRANSPORTADOR_TERCEIRIZADO'
                                  ].short
                                }
                              </span>
                              {f.cteControle?.numero && (
                                <span className="px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                  CT-e {f.cteControle.numero}
                                </span>
                              )}
                            </div>
                          </div>
                          {(f.chegadaExpedicaoEm || f.liberadoMonitoramentoEm) && (
                            <div className="text-[10px] text-gray-500 flex flex-wrap gap-x-3">
                              {f.chegadaExpedicaoEm && <span>Chegou na Expedição: <b className="text-[#15191D]">{f.chegadaExpedicaoEm}</b></span>}
                              {f.liberadoMonitoramentoEm && <span>No Monitoramento: <b className="text-[#15191D]">{f.liberadoMonitoramentoEm}</b></span>}
                            </div>
                          )}
                          <div className="pt-1 border-t border-gray-100 flex items-center justify-between gap-2 text-[10px] text-gray-500">
                            <span>Coleta: {formatIsoDateBr(f.dataColetaIso)}</span>
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-bold text-[#15191D] truncate">
                                {f.motoristaNome || 'Definir motorista'}
                              </span>
                              {canDeleteFreights && <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDeleteFreight(f);
                                }}
                                className="p-1 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer shrink-0"
                                title="Excluir frete permanentemente"
                                aria-label={`Excluir frete ${f.protocol}`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* =====================================================================
          MODAL: PREPARAÇÃO OPERACIONAL DO FRETE — EXPEDIÇÃO (CORPORATEMODAL)
      ===================================================================== */}
      {selectedFreight && (
        <CorporateModal
          isOpen={Boolean(selectedFreight)}
          onClose={() => setSelectedFreight(null)}
          title={`Frete ${selectedFreight.protocol} — ${selectedFreight.cliente}`}
          subtitle={`Rota: ${selectedFreight.origemCidadeUf} → ${selectedFreight.destinoCidadeUf}`}
          maxWidth="5xl"
          badge={
            <div className="flex flex-wrap items-center gap-1.5">
              <CarrierBrandLogo brand={selectedFreight.empresaMarca || 'RODOVAR'} size="md" />
              <UnitUnavailableBadge unit={selectedFreight.unidadeOperacional} />
              <span
                className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-md border ${getOperationalBadgeStyle(
                  selectedFreight.situacaoOperacional
                )}`}
              >
                {formatSituacaoOperacionalLabel(selectedFreight.situacaoOperacional)}
              </span>
              {selectedFreight.situacaoOperacional === 'LIBERADO_MONITORAMENTO' && (
                <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200">
                  {formatSituacaoMonitoramentoLabel(selectedFreight.situacaoMonitoramento)}
                </span>
              )}
              {selectedFreight.situacaoOperacional === 'CANCELADO' && canReactivate && (
                <button
                  type="button"
                  onClick={() => {
                    setTargetReactivateFreight(selectedFreight);
                    setReactivateMotivo('');
                    setShowReactivateModal(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] font-extrabold text-[11px] rounded-md cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reativar Frete</span>
                </button>
              )}
            </div>
          }
          footer={
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between w-full min-w-0 gap-2.5 sm:gap-3">
              <div className="text-[11px] text-gray-500">
                Campos marcados com <span className="text-[#E5252A] font-bold">*</span> são obrigatórios para liberação ao Monitoramento.
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 w-full sm:w-auto min-w-0">
                {canDeleteFreights ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteFreight(selectedFreight)}
                    className="px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Excluir Frete</span>
                  </button>
                ) : null}
                {/* A Expedição não exclui: devolve o frete ao Comercial, que é o responsável por ele */}
                {selectedFreight.situacaoOperacional !== 'LIBERADO_MONITORAMENTO' &&
                  selectedFreight.situacaoOperacional !== 'CONCLUIDO' &&
                  selectedFreight.situacaoOperacional !== 'CANCELADO' &&
                  selectedFreight.situacaoOperacional !== 'DEVOLVIDO_CORRECAO' && (
                    <button
                      type="button"
                      onClick={() => setShowReturnModal(true)}
                      className="min-h-[44px] whitespace-nowrap px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-[#E5252A] font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      <span>Devolver ao Comercial</span>
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => setSelectedFreight(null)}
                  className="flex-1 sm:flex-none min-h-[44px] whitespace-nowrap px-3.5 py-2 rounded-xl border border-gray-300 text-gray-700 font-bold text-xs hover:bg-gray-100 cursor-pointer text-center"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={savingOp}
                  onClick={() => void persistPreparationData()}
                  className="flex-1 sm:flex-none min-h-[44px] min-w-[170px] whitespace-nowrap px-3.5 py-2 rounded-xl border border-gray-900 bg-white hover:bg-gray-100 text-[#080B0D] font-extrabold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 shrink-0" />
                  <span>{savingOp ? 'Salvando...' : 'Salvar Dados de Preparação'}</span>
                </button>
                <button
                  type="button"
                  disabled={actionBusy || savingOp}
                  onClick={handleLiberarParaMonitoramento}
                  className="w-full sm:w-auto max-w-full px-4 py-2.5 sm:py-2 rounded-xl bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] font-black text-xs shadow-xs inline-flex items-center justify-center gap-1.5 text-center whitespace-normal leading-tight disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {selectedFreight.situacaoOperacional === 'LIBERADO_MONITORAMENTO'
                      ? 'Atualizar Liberação no Monitoramento'
                      : 'Confirmar e Liberar p/ Monitoramento'}
                  </span>
                </button>
              </div>
            </div>
          }
        >
          <div className="space-y-5 text-xs">
            {/* Error & Missing Items Banner inside Modal */}
            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs flex items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-[#E5252A] shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                  {validationMissingItems.length > 0 && (
                    <ul className="list-disc list-inside text-[11px] text-red-800 space-y-0.5 pl-1">
                      {validationMissingItems.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setValidationMissingItems([]);
                  }}
                  className="text-red-700 hover:text-red-950 font-black cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Claim banner if in shared queue */}
            {selectedFreight.situacaoOperacional === 'DISPONIVEL_FILA' && (
              <div className="bg-purple-50 border border-purple-200 rounded-2xl p-4 flex items-center justify-between gap-3">
                <div className="text-xs text-purple-950">
                  <p className="font-extrabold">Frete disponível na fila compartilhada</p>
                  <p className="text-[11px]">
                    Assuma este frete para vincular à sua responsabilidade na Expedição.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleClaimFreight(selectedFreight)}
                  className="bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] text-xs font-extrabold px-4 py-2 rounded-xl shadow-xs shrink-0 cursor-pointer"
                >
                  Assumir agora
                </button>
              </div>
            )}

            {/* IDENTIFICAÇÃO DO FUNCIONÁRIO DA EXPEDIÇÃO */}
            {(() => {
              const responsavelNome = selectedFreight.expedicaoResponsavelNome || currentUser.name;
              const isSelf =
                !selectedFreight.expedicaoResponsavelId ||
                selectedFreight.expedicaoResponsavelId === currentUser.id;
              const avatarSrc =
                isSelf && currentUser.avatar && /^(https?:|data:|\/)/.test(currentUser.avatar)
                  ? currentUser.avatar
                  : '';
              const initials = responsavelNome
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((p) => p[0]?.toUpperCase())
                .join('');
              return (
                <div className="rounded-2xl bg-[#080B0D] text-white p-4 flex flex-wrap items-center gap-4 border-l-4 border-[#FFD400]">
                  {avatarSrc ? (
                    <img
                      src={avatarSrc}
                      alt=""
                      className="w-12 h-12 rounded-full object-cover border-2 border-[#FFD400] shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-[#FFD400] text-[#080B0D] font-black text-base flex items-center justify-center shrink-0">
                      {initials || 'EX'}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-[#FFD400]">
                      Responsável pela Expedição
                    </p>
                    <p className="text-base font-black leading-tight truncate">{responsavelNome}</p>
                    {isSelf && (
                      <p className="text-[11px] text-slate-300 truncate mt-0.5">
                        {[currentUser.roleTitle, currentUser.department, currentUser.location]
                          .filter(Boolean)
                          .join(' • ')}
                        {currentUser.email ? ` • ${currentUser.email}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-x-6 gap-y-1 text-[11px] shrink-0">
                    <span className="text-slate-400">Protocolo</span>
                    <span className="text-slate-400">Comercial</span>
                    <span className="text-slate-400">Coleta</span>
                    <strong className="font-extrabold tabular-nums">{selectedFreight.protocol}</strong><ViagemBadge protocolo={selectedFreight.viagemProtocolo} ordem={selectedFreight.viagemOrdem} />
                    <strong className="font-extrabold truncate max-w-[160px]">
                      {selectedFreight.comercialResponsavelNome || '—'}
                    </strong>
                    <strong className="font-extrabold tabular-nums text-[#FFD400]">
                      {selectedFreight.dataColetaIso
                        ? selectedFreight.dataColetaIso.split('-').reverse().join('/')
                        : '—'}
                    </strong>
                  </div>
                </div>
              );
            })()}

            <DivergenciaMercadoriaAlert divergencia={selectedFreight.divergenciaMercadoria} />
            {selectedFreight.situacaoMonitoramento === 'DEVOLVIDO_EXPEDICAO' && (
              <div className="mx-4 mt-3 rounded-xl border-2 border-red-300 bg-red-50 p-3 text-xs text-red-900" role="alert">
                <p className="font-black uppercase tracking-wide">Devolvido pelo Monitoramento para correção</p>
                {selectedFreight.motivoDevolucao && <p className="mt-1"><strong>Motivo:</strong> {selectedFreight.motivoDevolucao}</p>}
                <p className="mt-1 text-red-800">Corrija o cadastro e clique em "Liberar para Monitoramento": o frete volta para a etapa em que estava, e o Monitoramento confere e anexa os documentos.</p>
              </div>
            )}
            <PixPendenciaAlert pendencia={selectedFreight.pixPendencia} freightId={selectedFreight.id} protocol={selectedFreight.protocol} userId={currentUser.id} mode="operacao" motoristaNome={selectedFreight.motoristaNome} motoristaTelefone={selectedFreight.motoristaTelefone} />

            {/* Modal Sub-navigation Tabs */}
            <div className="flex flex-wrap gap-1.5 bg-[#F3F5F7] p-1.5 rounded-xl border border-gray-200">
              {[
                { id: 'PREPARACAO', label: '1. Dados Operacionais' },
                { id: 'CLIENTE', label: 'Cliente' },
                {
                  id: 'VERIFICACOES',
                  label: `2. Verificações (${countCompletedVerifications(selectedFreight)}/5)`,
                },
                {
                  id: 'ANEXOS',
                  label: `Anexos (${detailAnexos.length})`,
                },
                {
                  id: 'OCORRENCIAS',
                  label: `Ocorrências (${selectedFreight.ocorrenciasAbertasCount})`,
                },
                {
                  id: 'HISTORICO',
                  label: 'Histórico',
                },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveDetailTab(tab.id as typeof activeDetailTab)}
                  className={`px-3.5 py-2 text-xs font-extrabold rounded-lg transition cursor-pointer whitespace-nowrap ${
                    activeDetailTab === tab.id
                      ? 'bg-[#080B0D] text-[#FFD400] shadow-xs'
                      : 'text-gray-600 hover:text-[#15191D] hover:bg-white/60'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* TAB CLIENTE: DADOS DO CLIENTE VINCULADO AO FRETE */}
            {activeDetailTab === 'CLIENTE' && (() => {
              const canEditCustomer =
                currentUser.accessLevel === 'ADMINISTRADOR' ||
                currentUser.accessLevel === 'DIRETORIA' ||
                selectedFreight.expedicaoResponsavelId === currentUser.id ||
                selectedFreight.comercialResponsavelId === currentUser.id ||
                canViewFreightTeam(currentUser);

              const handleSaveCustomerTab = async () => {
                if (!selectedFreight || !canEditCustomer || savingCustomer) return;
                if (!cliRazaoSocial.trim() || cliRazaoSocial.trim().length < 2) {
                  reportError('Informe a Razão Social / Nome Fantasia do cliente.');
                  return;
                }
                setSavingCustomer(true);
                setErrorMsg(null);
                try {
                  const res = await apiExpedicaoAction(selectedFreight.id, {
                    baseRevision: selectedFreight.revision,
                    action: 'ATUALIZAR_CLIENTE',
                    cliente: cliRazaoSocial.trim(),
                    clienteNomeFantasia: cliNomeFantasia.trim() || undefined,
                    clienteCnpj: cliCnpjCpf.trim() || undefined,
                    clienteInscricaoEstadual: cliInscricaoEstadual.trim() || undefined,
                    clienteResponsavel: cliResponsavel.trim() || undefined,
                    clienteContato: cliResponsavel.trim() || undefined,
                    clienteTelefone: cliTelefone.trim() || undefined,
                    clienteEmail: cliEmail.trim() || undefined,
                    clienteEndereco: cliEndereco.trim() || undefined,
                    clienteObservacoes: cliObservacoes.trim() || undefined,
                  });
                  if (!res.ok || !res.freight) {
                    reportError(res.error || 'Não foi possível salvar os dados do cliente.');
                    return;
                  }
                  const updated = res.freight;
                  setSelectedFreight(updated);
                  setFreights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
                  syncOperationalFormFromRecord(updated);
                  if (res.historico) setDetailHistorico(res.historico);
                  showToast(`Dados do cliente (${updated.cliente}) atualizados sem duplicar cadastro.`, {
                    type: 'success',
                    title: 'Cliente atualizado',
                  });
                  notifyOtherModulesOfMutation(updated);
                } catch (err) {
                  reportError(
                    err instanceof Error ? err.message : 'Erro ao atualizar dados do cliente.'
                  );
                } finally {
                  setSavingCustomer(false);
                }
              };

              return (
                <div className="bg-[#F8FAFC] border border-gray-200/90 rounded-2xl p-4 space-y-4 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-gray-200">
                    <div>
                      <h3 className="font-black text-sm text-[#080B0D] uppercase tracking-wide">
                        Dados Cadastrais e Comerciais do Cliente
                      </h3>
                      <p className="text-[11px] text-gray-500">
                        Recuperado automaticamente do vínculo do frete no banco atual (sincronizado sem duplicar cadastros).
                      </p>
                    </div>
                    {canEditCustomer ? (
                      <button
                        type="button"
                        disabled={savingCustomer}
                        onClick={() => void handleSaveCustomerTab()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#080B0D] hover:bg-slate-800 text-[#FFD400] font-extrabold text-xs cursor-pointer disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{savingCustomer ? 'Salvando...' : 'Salvar Dados do Cliente'}</span>
                      </button>
                    ) : (
                      <span className="text-[11px] font-bold text-gray-500 bg-gray-100 px-2.5 py-1 rounded-lg">
                        Somente leitura para seu perfil
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        Razão Social / Nome Fantasia *
                      </label>
                      <input
                        type="text"
                        disabled={!canEditCustomer}
                        value={cliRazaoSocial}
                        onChange={(e) => setCliRazaoSocial(e.target.value)}
                        placeholder="Razão Social ou Nome Fantasia do cliente"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs font-semibold text-[#15191D] disabled:bg-gray-100"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        Nome Fantasia / Identificação Comercial
                      </label>
                      <input
                        type="text"
                        disabled={!canEditCustomer}
                        value={cliNomeFantasia}
                        onChange={(e) => setCliNomeFantasia(e.target.value)}
                        placeholder="Nome fantasia (opcional)"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs text-[#15191D] disabled:bg-gray-100"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        CNPJ / CPF
                      </label>
                      <input
                        type="text"
                        disabled={!canEditCustomer}
                        value={cliCnpjCpf}
                        onChange={(e) => setCliCnpjCpf(e.target.value)}
                        placeholder="00.000.000/0000-00 ou 000.000.000-00"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs font-mono text-[#15191D] disabled:bg-gray-100"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        Inscrição Estadual
                      </label>
                      <input
                        type="text"
                        disabled={!canEditCustomer}
                        value={cliInscricaoEstadual}
                        onChange={(e) => setCliInscricaoEstadual(e.target.value)}
                        placeholder="Inscrição Estadual ou ISENTO"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs text-[#15191D] disabled:bg-gray-100"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        Responsável
                      </label>
                      <input
                        type="text"
                        disabled={!canEditCustomer}
                        value={cliResponsavel}
                        onChange={(e) => {
                          setCliResponsavel(e.target.value);
                          setOpClienteContato(e.target.value);
                        }}
                        placeholder="Nome do responsável no cliente"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs text-[#15191D] disabled:bg-gray-100"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        Telefone / WhatsApp
                      </label>
                      <input
                        type="text"
                        disabled={!canEditCustomer}
                        value={cliTelefone}
                        onChange={(e) => setCliTelefone(e.target.value)}
                        placeholder="(00) 00000-0000"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs text-[#15191D] disabled:bg-gray-100"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        E-mail
                      </label>
                      <input
                        type="email"
                        disabled={!canEditCustomer}
                        value={cliEmail}
                        onChange={(e) => setCliEmail(e.target.value)}
                        placeholder="contato@empresa.com.br"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs text-[#15191D] disabled:bg-gray-100"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        Endereço Completo
                      </label>
                      <input
                        type="text"
                        disabled={!canEditCustomer}
                        value={cliEndereco}
                        onChange={(e) => setCliEndereco(e.target.value)}
                        placeholder="Logradouro, número, bairro, cidade/UF e CEP"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs text-[#15191D] disabled:bg-gray-100"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        Observações Comerciais
                      </label>
                      <textarea
                        rows={3}
                        disabled={!canEditCustomer}
                        value={cliObservacoes}
                        onChange={(e) => setCliObservacoes(e.target.value)}
                        placeholder="Acordos comerciais, exigências do cliente, horários específicos ou observações..."
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs text-[#15191D] disabled:bg-gray-100"
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* TAB 1: PREPARAÇÃO OPERACIONAL (CARDS 1 A 4 IGUAIS AO COMERCIAL) */}
            {activeDetailTab === 'PREPARACAO' && (
              <div className="space-y-4">
                {/* CARD 1: ROTA, COLETA, ENTREGA E CARGA */}
                <div className="bg-[#F8FAFC] border border-gray-200/90 rounded-2xl p-4 space-y-3.5 shadow-2xs">
                  <div className="flex items-center justify-between pb-2 border-b border-gray-200">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-lg bg-[#FFD400] text-[#080B0D] font-black flex items-center justify-center text-xs">
                        1
                      </div>
                      <h3 className="font-black text-sm text-[#080B0D] uppercase tracking-wide">
                        Coleta, Entrega, Carga e Veículo
                      </h3>
                    </div>
                    <span className="text-[11px] font-bold text-gray-500">
                      {selectedFreight.origemCidadeUf} → {selectedFreight.destinoCidadeUf}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Endereço de Coleta ({selectedFreight.origemCidadeUf}){' '}
                        <span className="text-[#E5252A]">*</span>
                      </label>
                      <input
                        type="text"
                        value={opEnderecoColeta}
                        onChange={(e) => setOpEnderecoColeta(e.target.value)}
                        placeholder="Rua, número, galpão, doca..."
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                    </div>

                    <div className="sm:col-span-2 rounded-xl border border-gray-200 bg-white p-3 text-xs text-gray-600">
                      <strong className="text-[#080B0D]">Endereço de entrega — Monitoramento:</strong>{' '}
                      <span>
                        {selectedFreight.enderecoEntrega ||
                          'A confirmar e registrar pelo operador de Monitoramento.'}
                      </span>
                    </div>

                    <RouteStopsSummary f={selectedFreight} />

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Contato Local Coleta/Entrega
                      </label>
                      <input
                        type="text"
                        value={opClienteContato}
                        onChange={(e) => setOpClienteContato(e.target.value)}
                        placeholder="Nome e telefone"
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">
                          Janela Início
                        </label>
                        <input
                          type="text"
                          value={opJanelaColetaInicio}
                          onChange={(e) => setOpJanelaColetaInicio(e.target.value)}
                          placeholder="08:00"
                          className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-semibold focus:outline-none focus:border-[#FFD400]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">
                          Janela Fim
                        </label>
                        <input
                          type="text"
                          value={opJanelaColetaFim}
                          onChange={(e) => setOpJanelaColetaFim(e.target.value)}
                          placeholder="18:00"
                          className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-semibold focus:outline-none focus:border-[#FFD400]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Previsão de Entrega
                      </label>
                      <input
                        type="date"
                        value={opDataEntregaPrevistaIso}
                        onChange={(e) => setOpDataEntregaPrevistaIso(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-semibold focus:outline-none focus:border-[#FFD400]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Material / Descrição da Carga <span className="text-[#E5252A]">*</span>
                      </label>
                      <input
                        type="text"
                        value={opTipoCarga}
                        onChange={(e) => setOpTipoCarga(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Peso Estimado (kg) <span className="text-[#E5252A]">*</span>
                      </label>
                      <input
                        type="number"
                        value={opPesoKg}
                        onChange={(e) => setOpPesoKg(e.target.value)}
                        placeholder="Ex.: 28000"
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Volumes / Paletes
                      </label>
                      <input
                        type="number"
                        value={opVolumes}
                        onChange={(e) => setOpVolumes(e.target.value)}
                        placeholder="Ex.: 24"
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Tipo de Veículo Exigido <span className="text-[#E5252A]">*</span>
                      </label>
                      <input
                        type="text"
                        value={opVeiculoNecessario}
                        onChange={(e) => setOpVeiculoNecessario(e.target.value)}
                        placeholder="Ex.: Carreta Sider, Bitrem, Truck Baú..."
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Instruções de Coleta e Entrega (impressas na Ordem de Coleta)
                      </label>
                      <textarea
                        rows={2}
                        value={opInstrucoesColetaEntrega}
                        onChange={(e) => setOpInstrucoesColetaEntrega(e.target.value)}
                        placeholder="EPIs obrigatórios, doca de apresentação, contato na portaria..."
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                    </div>
                  </div>
                </div>

                {/* CARD 2: MOTORISTA, TRANSPORTADORA E PLACAS */}
                <div className="bg-[#F8FAFC] border border-gray-200/90 rounded-2xl p-4 space-y-3.5 shadow-2xs">
                  <div className="flex items-center gap-2 pb-2 border-b border-gray-200">
                    <div className="w-6 h-6 rounded-lg bg-[#FFD400] text-[#080B0D] font-black flex items-center justify-center text-xs">
                      2
                    </div>
                    <h3 className="font-black text-sm text-[#080B0D] uppercase tracking-wide">
                      Motorista, Transportadora e Placas
                    </h3>
                  </div>

                  {/* 2027: Modalidade de Execução & Frota Própria Rodovar */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-white border border-slate-200">
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Modalidade de Execução do Frete
                      </label>
                      <select
                        value={opModalidadeExecucao}
                        onChange={(e) => {
                          const next = e.target.value as FreightExecutionModality;
                          setOpModalidadeExecucao(next);
                          if (next !== 'FROTA_PROPRIA') {
                            setOpVeiculoFrotaId('');
                          }
                        }}
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl font-bold text-xs focus:outline-none focus:border-[#FFD400]"
                      >
                        <option value="TRANSPORTADOR_TERCEIRIZADO">Transportador Terceirizado</option>
                        <option value="FROTA_PROPRIA">Frota Própria Rodovar (Carro da Casa)</option>
                        <option value="MOTORISTA_AUTONOMO">Motorista Autônomo</option>
                        <option value="VEICULO_CONTRATADO">Veículo Contratado</option>
                      </select>
                      {opModalidadeExecucao === 'FROTA_PROPRIA' && (
                        <p className="text-[10px] text-emerald-700 font-semibold mt-1">
                          Frota própria selecionada: RPA é automaticamente dispensado pela regra operacional.
                        </p>
                      )}
                    </div>

                    {opModalidadeExecucao === 'FROTA_PROPRIA' && (
                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">
                          Veículo da Frota Rodovar
                        </label>
                        <select
                          value={opVeiculoFrotaId}
                          onChange={(e) => {
                            const vid = e.target.value;
                            setOpVeiculoFrotaId(vid);
                            const v = rodovarFleet.find((item) => item.id === vid);
                            if (v) {
                              setOpPlacaVeiculo(v.placa);
                              setOpVeiculoNecessario(`${v.tipoVeiculo} — ${v.modelo}`);
                              setOpTransportadorNome('RODOVAR LOGÍSTICA — FROTA PRÓPRIA');
                              if (v.motoristaResponsavelNome) {
                                setOpMotoristaNome(v.motoristaResponsavelNome);
                              }
                              if (v.motoristaResponsavelCpf) {
                                setOpMotoristaCpf(v.motoristaResponsavelCpf);
                              }
                              if (v.motoristaResponsavelTelefone) {
                                setOpMotoristaTelefone(v.motoristaResponsavelTelefone);
                              }
                            }
                          }}
                          className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl font-bold text-xs focus:outline-none focus:border-[#FFD400]"
                        >
                          <option value="">Selecionar veículo da Frota Rodovar...</option>
                          {rodovarFleet.map((v) => {
                            const blocked =
                              v.statusOperacional === 'MANUTENCAO' ||
                              v.statusOperacional === 'QUEBRADO' ||
                              v.statusOperacional === 'INDISPONIVEL';
                            return (
                              <option key={v.id} value={v.id} disabled={blocked}>
                                {v.placa} • {v.modelo} ({FLEET_STATUS_META[v.statusOperacional].label})
                                {v.ultimoFreteDataIso
                                  ? ` — Últ. frete: ${formatIsoDateBr(v.ultimoFreteDataIso)}`
                                  : ' — Sem frete concluído'}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    )}
                  </div>

                  {blockedDriverAlert && (
                    <div role="alert" className="rounded-xl border-2 border-red-500 bg-red-50 px-3.5 py-3 text-red-900 flex items-start gap-2.5">
                      <span className="w-8 h-8 rounded-lg bg-red-600 text-white grid place-items-center shrink-0 font-black">!</span>
                      <div className="text-xs">
                        <p className="font-black text-[13px] uppercase tracking-wide">Motorista bloqueado: {blockedDriverAlert.name}</p>
                        <p className="font-bold">{blockedDriverAlert.categoria}</p>
                        {blockedDriverAlert.reason && <p className="mt-0.5">{blockedDriverAlert.reason}</p>}
                        <p className="mt-1 font-semibold">Este CPF/placa não pode ser usado no frete. Fale com a Gerência ou o Monitoramento.</p>
                      </div>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-1">
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Nome Completo do Motorista <span className="text-[#E5252A]">*</span>
                      </label>
                      <input
                        type="text"
                        id="exp-driver-name"
                        value={opMotoristaNome}
                        onChange={(e) => setOpMotoristaNome(e.target.value)}
                        placeholder="Ex.: José Carlos Pereira"
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl font-bold text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        CPF do Motorista <span className="text-[#E5252A]">*</span>
                      </label>
                      <input
                        type="text"
                        id="exp-driver-cpf"
                        value={opMotoristaCpf}
                        onChange={(e) => setOpMotoristaCpf(formatCPF(e.target.value))}
                        placeholder="000.000.000-00"
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl font-mono text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                      <DocHint kind="cpf" value={opMotoristaCpf} />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Telefone / WhatsApp <span className="text-[#E5252A]">*</span>
                      </label>
                      <input
                        type="text"
                        id="exp-driver-phone"
                        value={opMotoristaTelefone}
                        onChange={(e) => setOpMotoristaTelefone(formatPhoneBR(e.target.value))}
                        placeholder="(71) 9 8845-1290"
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                      <DocHint kind="phone" value={opMotoristaTelefone} />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Transportadora / Proprietário
                      </label>
                      <input
                        type="text"
                        value={opTransportadorNome}
                        onChange={(e) => setOpTransportadorNome(e.target.value)}
                        placeholder="Razão social ou nome"
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        CNPJ / CPF Proprietário
                      </label>
                      <input
                        type="text"
                        value={opTransportadorDoc}
                        onChange={(e) => setOpTransportadorDoc(formatCpfOrCnpj(e.target.value))}
                        placeholder="00.000.000/0001-00"
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl font-mono text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                      <DocHint kind="cpfCnpj" value={opTransportadorDoc} />
                      <CnpjLookupHint value={opTransportadorDoc} onFound={(r) => { if (!opTransportadorNome.trim()) setOpTransportadorNome(r.razaoSocial); }} />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">
                          Placa Veículo <span className="text-[#E5252A]">*</span>
                        </label>
                        <input
                          type="text"
                          id="exp-vehicle-plate"
                          value={opPlacaVeiculo}
                          onChange={(e) => setOpPlacaVeiculo(e.target.value.toUpperCase())}
                          placeholder="ABC-1D23"
                          className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-mono uppercase font-bold focus:outline-none focus:border-[#FFD400]"
                        />
                        <DocHint kind="placa" value={opPlacaVeiculo} />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">
                          Placa Carreta
                        </label>
                        <input
                          type="text"
                          value={opPlacaCarreta}
                          onChange={(e) => setOpPlacaCarreta(e.target.value.toUpperCase())}
                          placeholder="XYZ-9E87"
                          className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-mono uppercase focus:outline-none focus:border-[#FFD400]"
                        />
                        <DocHint kind="placa" value={opPlacaCarreta} />
                      </div>
                    </div>
                  </div>

                  {/* DADOS COMPLEMENTARES PARA ORDEM DE COLETA (RG/CNH/BITREM/REMETENTE/DESTINATÁRIO/CARGA) */}
                  <div className="pt-2 border-t border-gray-200/80">
                    <button
                      type="button"
                      onClick={() => setShowComplementosOrdem((prev) => !prev)}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-white border border-gray-200 hover:border-[#FFD400] text-xs font-extrabold text-[#15191D] cursor-pointer transition"
                    >
                      <span>
                        Dados complementares da Ordem de Coleta (RG/CNH, Bitrem, Remetente/Destinatário, Pedido/Orçamento)
                      </span>
                      {showComplementosOrdem ? (
                        <ChevronUp className="w-4 h-4 text-gray-500" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-gray-500" />
                      )}
                    </button>

                    {showComplementosOrdem && (
                      <div className="mt-3 p-3.5 bg-white rounded-xl border border-gray-200 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">RG do Motorista</label>
                            <input
                              type="text"
                              value={opMotoristaRg}
                              onChange={(e) => setOpMotoristaRg(e.target.value)}
                              placeholder="Número do RG"
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">CNH do Motorista</label>
                            <input
                              type="text"
                              value={opMotoristaCnh}
                              onChange={(e) => setOpMotoristaCnh(e.target.value)}
                              placeholder="Registro CNH"
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">Placa Bitrem / Dolly</label>
                            <input
                              type="text"
                              value={opPlacaBitrem}
                              onChange={(e) => setOpPlacaBitrem(e.target.value.toUpperCase())}
                              placeholder="Opcional"
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-mono uppercase"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">Pedido Nº</label>
                            <input
                              type="text"
                              value={opNumeroPedido}
                              onChange={(e) => setOpNumeroPedido(e.target.value)}
                              placeholder="Opcional"
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">Orçamento Nº</label>
                            <input
                              type="text"
                              value={opNumeroOrcamento}
                              onChange={(e) => setOpNumeroOrcamento(e.target.value)}
                              placeholder="Opcional"
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">Qtd. Entregas</label>
                            <input
                              type="number"
                              min={1}
                              value={opQuantidadeEntregas}
                              onChange={(e) => setOpQuantidadeEntregas(e.target.value)}
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">Espécie da Carga</label>
                            <input
                              type="text"
                              value={opEspecieCarga}
                              onChange={(e) => setOpEspecieCarga(e.target.value)}
                              placeholder="Ex.: Carga Geral, Granel"
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">Embalagem</label>
                            <input
                              type="text"
                              value={opEmbalagemCarga}
                              onChange={(e) => setOpEmbalagemCarga(e.target.value)}
                              placeholder="Ex.: Paletizada, Big Bag"
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">
                              Valor da Mercadoria (R$)
                              {selectedFreight?.propostaValorMercadoriaCentavos ? (
                                <span className="ml-1 font-semibold text-gray-500">
                                  · proposta {selectedFreight.propostaNumero}: {(selectedFreight.propostaValorMercadoriaCentavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                                </span>
                              ) : null}
                            </label>
                            <input
                              type="text"
                              value={opValorMercadoriaReais}
                              onChange={(e) => setOpValorMercadoriaReais(e.target.value)}
                              placeholder="Ex.: 85.000,00"
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">Ponto de Referência</label>
                            <input
                              type="text"
                              value={opPontoReferencia}
                              onChange={(e) => setOpPontoReferencia(e.target.value)}
                              placeholder="Referência para chegada do motorista no local de coleta/entrega"
                              className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-gray-100">
                          <div className="space-y-2">
                            <p className="text-[11px] font-black text-gray-700 uppercase">Remetente (Coleta)</p>
                            <input type="text" value={opRemetenteNome} onChange={(e) => setOpRemetenteNome(e.target.value)} placeholder="Razão Social / Nome (padrão: Cliente)" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                            <input type="text" value={opRemetenteEndereco} onChange={(e) => setOpRemetenteEndereco(e.target.value)} placeholder="Endereço completo do remetente" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                            <div className="grid grid-cols-2 gap-2">
                              <input type="text" value={opRemetenteBairro} onChange={(e) => setOpRemetenteBairro(e.target.value)} placeholder="Bairro" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                              <input type="text" value={opRemetenteTelefone} onChange={(e) => setOpRemetenteTelefone(e.target.value)} placeholder="Telefone" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                              <input type="text" value={opRemetenteMunicipio} onChange={(e) => setOpRemetenteMunicipio(e.target.value)} placeholder="Município/UF" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                              <input type="text" value={opRemetenteCep} onChange={(e) => setOpRemetenteCep(e.target.value)} placeholder="CEP" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                              <input type="text" value={opRemetenteCnpjCpf} onChange={(e) => setOpRemetenteCnpjCpf(e.target.value)} placeholder="CNPJ / CPF" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                              <input type="text" value={opRemetenteIe} onChange={(e) => setOpRemetenteIe(e.target.value)} placeholder="IE" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                            </div>
                          </div>

                          <div className="space-y-2">
                            <p className="text-[11px] font-black text-gray-700 uppercase">Destinatário (Entrega)</p>
                            <input type="text" value={opDestinatarioNome} onChange={(e) => setOpDestinatarioNome(e.target.value)} placeholder="Razão Social / Nome do destinatário" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                            <input type="text" value={opDestinatarioEndereco} onChange={(e) => setOpDestinatarioEndereco(e.target.value)} placeholder="Endereço completo do destinatário" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                            <div className="grid grid-cols-2 gap-2">
                              <input type="text" value={opDestinatarioBairro} onChange={(e) => setOpDestinatarioBairro(e.target.value)} placeholder="Bairro" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                              <input type="text" value={opDestinatarioTelefone} onChange={(e) => setOpDestinatarioTelefone(e.target.value)} placeholder="Telefone" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                              <input type="text" value={opDestinatarioMunicipio} onChange={(e) => setOpDestinatarioMunicipio(e.target.value)} placeholder="Município/UF" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                              <input type="text" value={opDestinatarioCep} onChange={(e) => setOpDestinatarioCep(e.target.value)} placeholder="CEP" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                              <input type="text" value={opDestinatarioCnpjCpf} onChange={(e) => setOpDestinatarioCnpjCpf(e.target.value)} placeholder="CNPJ / CPF" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                              <input type="text" value={opDestinatarioIe} onChange={(e) => setOpDestinatarioIe(e.target.value)} placeholder="IE" className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs" />
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* CARD 3: VALORES DO MOTORISTA, DADOS P/ FINANCEIRO E CONDIÇÕES */}
                <div className="bg-[#F8FAFC] border border-gray-200/90 rounded-2xl p-4 space-y-3.5 shadow-2xs">
                  <div className="flex items-center justify-between pb-2 border-b border-gray-200">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-lg bg-[#FFD400] text-[#080B0D] font-black flex items-center justify-center text-xs">
                        3
                      </div>
                      <h3 className="font-black text-sm text-[#080B0D] uppercase tracking-wide">
                        Valor do Motorista, Condições e Dados p/ Financeiro
                      </h3>
                    </div>
                    {typeof selectedFreight.valorCobradoClienteCentavos === 'number' && (
                      <span className="text-[11px] font-bold text-gray-600 bg-white px-2.5 py-1 rounded-lg border border-gray-200">
                        Cliente:{' '}
                        <strong className="text-[#080B0D]">
                          {formatCentavosToBrl(selectedFreight.valorCobradoClienteCentavos)}
                        </strong>
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Valor Contratado Motorista (R$) <span className="text-[#E5252A]">*</span>
                      </label>
                      <div className="relative">
                        <span className="absolute left-3 top-2.5 text-xs font-bold text-gray-400">
                          R$
                        </span>
                        <input
                          type="text"
                          id="exp-driver-value"
                          value={opValorContratadoReais}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setOpValorContratadoReais(nextVal);
                            const nextTotalCents = parseBrlInputToCentavos(nextVal);
                            if (payModoCalculo === 'PERCENTUAL' && nextTotalCents > 0) {
                              const pctA = Number(String(payAdiantPct || '70').replace(',', '.'));
                              const validPctA = Number.isFinite(pctA) ? Math.max(0, Math.min(100, pctA)) : 70;
                              const adCents = Math.round((nextTotalCents * validPctA) / 100);
                              const salCents = Math.max(0, nextTotalCents - adCents);
                              setPayAdiantReais((adCents / 100).toFixed(2).replace('.', ','));
                              setPaySaldoReais((salCents / 100).toFixed(2).replace('.', ','));
                            }
                          }}
                          onBlur={() => {
                            const cents = parseBrlInputToCentavos(opValorContratadoReais);
                            if (cents > 0) {
                              setOpValorContratadoReais(
                                (cents / 100).toLocaleString('pt-BR', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })
                              );
                            }
                          }}
                          placeholder="6.000,00"
                          aria-invalid={driverValueExceedsFreight}
                          className={`w-full pl-9 pr-3 py-2 bg-white border rounded-xl font-black text-sm focus:outline-none ${
                            driverValueExceedsFreight
                              ? 'border-[#DC2626] ring-2 ring-red-200 text-[#B91C1C]'
                              : 'border-gray-300 text-[#080B0D] focus:border-[#FFD400]'
                          }`}
                        />
                      </div>
                    </div>

                    {!driverValueExceedsFreight &&
                      driverValueCentavos > 0 &&
                      (selectedFreight.valorCobradoClienteCentavos || 0) > 0 && (
                        <div className="sm:col-span-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 px-3.5 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
                          <span>
                            Frete empresa (cliente):{' '}
                            <strong>{formatCentavosToBrl(selectedFreight.valorCobradoClienteCentavos || 0)}</strong>
                          </span>
                          <span>
                            Motorista: <strong>{formatCentavosToBrl(driverValueCentavos)}</strong>
                          </span>
                          <span>
                            Margem:{' '}
                            <strong>
                              {formatCentavosToBrl(
                                (selectedFreight.valorCobradoClienteCentavos || 0) - driverValueCentavos
                              )}{' '}
                              (
                              {(
                                (((selectedFreight.valorCobradoClienteCentavos || 0) - driverValueCentavos) /
                                  (selectedFreight.valorCobradoClienteCentavos || 1)) *
                                100
                              ).toFixed(1).replace('.', ',')}
                              %)
                            </strong>
                          </span>
                        </div>
                      )}

                    {driverValueExceedsFreight && (
                      <div
                        role="alert"
                        className="sm:col-span-2 rounded-xl bg-[#DC2626] text-white p-3.5 flex items-start gap-3 shadow-sm"
                      >
                        <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                        <div className="text-xs leading-relaxed">
                          <p className="font-black text-sm uppercase tracking-wide">
                            Alerta: valor do motorista maior que o valor do frete
                          </p>
                          <p>
                            Motorista: <strong>{formatCentavosToBrl(driverValueCentavos)}</strong> • Frete
                            empresa (cliente):{' '}
                            <strong>{formatCentavosToBrl(selectedFreight.valorCobradoClienteCentavos || 0)}</strong> •
                            Prejuízo:{' '}
                            <strong>
                              {formatCentavosToBrl(
                                driverValueCentavos - (selectedFreight.valorCobradoClienteCentavos || 0)
                              )}
                            </strong>
                          </p>
                          <p className="text-red-100 mt-0.5">
                            Revise o valor contratado ou alinhe com o Comercial antes de liberar.
                          </p>
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Divisão do pagamento (por %) <span className="text-[#E5252A]">*</span>
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[
                          { label: '70/30', a: 70, s: 30 },
                          { label: '80/20', a: 80, s: 20 },
                          { label: '50/50', a: 50, s: 50 },
                          { label: '100%', a: 100, s: 0 },
                        ].map((preset) => {
                          const isCurrent =
                            payModoCalculo === 'PERCENTUAL' &&
                            Number(String(payAdiantPct).replace(',', '.')) === preset.a &&
                            Number(String(paySaldoPct).replace(',', '.')) === preset.s;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => handleApplyPaymentPreset(preset.a, preset.s)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition cursor-pointer ${
                                isCurrent
                                  ? 'bg-[#FFD400] text-[#080B0D] border-[#080B0D]'
                                  : 'bg-white text-gray-700 border-gray-300 hover:border-[#FFD400]'
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                        {(() => {
                          const a = Number(String(payAdiantPct).replace(',', '.'));
                          const s = Number(String(paySaldoPct).replace(',', '.'));
                          const isCustom = ![
                            [70, 30],
                            [80, 20],
                            [50, 50],
                            [100, 0],
                          ].some(([pa, ps]) => pa === a && ps === s);
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                const input = document.getElementById('exp-adiant-pct') as HTMLInputElement | null;
                                input?.focus();
                                input?.select();
                              }}
                              title="Digite o percentual do adiantamento que quiser; o saldo é ajustado automaticamente"
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition cursor-pointer ${
                                isCustom
                                  ? 'bg-[#FFD400] text-[#080B0D] border-[#080B0D]'
                                  : 'bg-white text-gray-700 border-gray-300 hover:border-[#FFD400]'
                              }`}
                            >
                              Personalizado
                              {isCustom && Number.isFinite(a) && Number.isFinite(s) ? ` ${a}/${s}` : ''}
                            </button>
                          );
                        })()}
                      </div>
                      <p className="text-[10px] text-gray-500 mt-1">
                        Use um atalho ou “Personalizado” para digitar qualquer divisão (ex.: 60/40, 65/35).
                      </p>
                    </div>

                    {/* CONFIGURAÇÃO LIVRE DE PARCELAS (ADIANTAMENTO E SALDO + VENCIMENTOS) */}
                    <div
                      id="exp-payment-mode"
                      tabIndex={-1}
                      className="sm:col-span-2 bg-white border border-gray-200 rounded-xl p-3.5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-100">
                        <div>
                          <p className="text-xs font-black text-[#080B0D]">
                            Condições de Pagamento Livres & Cálculo Automático
                          </p>
                          <p className="text-[11px] text-gray-500">
                            Informe o percentual de cada parcela; o valor em reais é calculado automaticamente. Defina os vencimentos para o Financeiro.
                          </p>
                        </div>
                        <span
                          className={`text-[11px] font-extrabold px-2.5 py-1 rounded-lg border ${
                            livePaymentBuild.valid
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-red-50 text-red-800 border-red-200'
                          }`}
                        >
                          {livePaymentBuild.config.resumoTexto}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {/* PARCELA 1: ADIANTAMENTO */}
                        <div className="p-3 rounded-xl bg-[#F8FAFC] border border-gray-200 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-black text-[#080B0D] uppercase">
                              1. Adiantamento
                            </span>
                            <span className="text-xs font-black text-emerald-700">
                              {formatCentavosToBrl(livePaymentBuild.config.adiantamentoCentavos)} (
                              {livePaymentBuild.config.adiantamentoPercentual}%)
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-gray-600 mb-0.5">
                                Percentual (%)
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min={0}
                                max={100}
                                id="exp-adiant-pct"
                                value={payAdiantPct}
                                onChange={(e) => handleAdiantPctInput(e.target.value)}
                                className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-extrabold text-[#080B0D] focus:outline-none focus:border-[#FFD400]"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-gray-600 mb-0.5">
                                Valor (R$)
                              </label>
                              <input
                                type="text"
                                readOnly
                                tabIndex={-1}
                                title="Calculado pelo percentual"
                                value={formatCentavosToBrl(livePaymentBuild.config.adiantamentoCentavos)}
                                className="w-full px-2.5 py-1.5 bg-gray-100 border border-gray-200 rounded-lg text-xs font-extrabold text-gray-700 cursor-default"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-gray-600 mb-0.5">
                                Vencimento Adiantamento
                              </label>
                              <input
                                type="date"
                                value={payVencAdiantIso}
                                onChange={(e) => setPayVencAdiantIso(e.target.value)}
                                className="w-full px-2 py-1.5 bg-white border border-gray-300 rounded-lg text-[11px] font-semibold text-[#080B0D] focus:outline-none focus:border-[#FFD400]"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-gray-600 mb-0.5">
                                Condição
                              </label>
                              <input
                                type="text"
                                value={payCondicaoAdiant}
                                onChange={(e) => setPayCondicaoAdiant(e.target.value)}
                                placeholder="Na Coleta / Liberação"
                                className="w-full px-2 py-1.5 bg-white border border-gray-300 rounded-lg text-[11px] text-[#080B0D] focus:outline-none focus:border-[#FFD400]"
                              />
                            </div>
                          </div>
                        </div>

                        {/* PARCELA 2: SALDO */}
                        <div className="p-3 rounded-xl bg-[#F8FAFC] border border-gray-200 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-black text-[#080B0D] uppercase">
                              2. Saldo do Frete
                            </span>
                            <span className="text-xs font-black text-blue-700">
                              {formatCentavosToBrl(livePaymentBuild.config.saldoCentavos)} (
                              {livePaymentBuild.config.saldoPercentual}%)
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-gray-600 mb-0.5">
                                Percentual (%)
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min={0}
                                max={100}
                                value={paySaldoPct}
                                onChange={(e) => handleSaldoPctInput(e.target.value)}
                                className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-extrabold text-[#080B0D] focus:outline-none focus:border-[#FFD400]"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-gray-600 mb-0.5">
                                Valor (R$)
                              </label>
                              <input
                                type="text"
                                readOnly
                                tabIndex={-1}
                                title="Calculado pelo percentual"
                                value={formatCentavosToBrl(livePaymentBuild.config.saldoCentavos)}
                                className="w-full px-2.5 py-1.5 bg-gray-100 border border-gray-200 rounded-lg text-xs font-extrabold text-gray-700 cursor-default"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-gray-600 mb-0.5">
                                Vencimento Saldo
                              </label>
                              <input
                                type="date"
                                value={payVencSaldoIso}
                                onChange={(e) => setPayVencSaldoIso(e.target.value)}
                                className="w-full px-2 py-1.5 bg-white border border-gray-300 rounded-lg text-[11px] font-semibold text-[#080B0D] focus:outline-none focus:border-[#FFD400]"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-gray-600 mb-0.5">
                                Condição
                              </label>
                              <input
                                type="text"
                                value={payCondicaoSaldo}
                                onChange={(e) => setPayCondicaoSaldo(e.target.value)}
                                placeholder="Após Comprovante de Entrega"
                                className="w-full px-2 py-1.5 bg-white border border-gray-300 rounded-lg text-[11px] text-[#080B0D] focus:outline-none focus:border-[#FFD400]"
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Resumo Financeiro em Tempo Real & Validação de Soma Exata */}
                      <div
                        className={`p-2.5 rounded-xl border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                          livePaymentBuild.valid
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                            : 'bg-red-50 border-red-200 text-red-900'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-3">
                          <span>
                            <strong>Total Contratado:</strong>{' '}
                            {formatBRLFromCentavos(livePaymentBuild.config.valorTotalCentavos)}
                          </span>
                          <span>•</span>
                          <span>
                            <strong>Adiantamento:</strong>{' '}
                            {formatBRLFromCentavos(livePaymentBuild.config.adiantamentoCentavos)} (
                            {livePaymentBuild.config.adiantamentoPercentual}%)
                          </span>
                          <span>•</span>
                          <span>
                            <strong>Saldo:</strong>{' '}
                            {formatBRLFromCentavos(livePaymentBuild.config.saldoCentavos)} (
                            {livePaymentBuild.config.saldoPercentual}%)
                          </span>
                        </div>
                        {livePaymentBuild.valid ? (
                          <span className="font-extrabold text-emerald-700 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Soma 100% reconciliada
                          </span>
                        ) : (
                          <span className="font-extrabold text-red-700 inline-flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            {livePaymentBuild.errors[0]}
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Favorecido Pagamento
                      </label>
                      <input
                        type="text"
                        value={opFavorecidoPagamento}
                        onChange={(e) => setOpFavorecidoPagamento(e.target.value)}
                        placeholder="Nome do favorecido"
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Banco
                      </label>
                      <input
                        type="text"
                        value={opBancoPagamento}
                        onChange={(e) => setOpBancoPagamento(e.target.value)}
                        placeholder="Ex.: 260 - Nu Pagamentos"
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Tipo Chave Pix
                      </label>
                      <select
                        value={opTipoChavePix}
                        onChange={(e) => setOpTipoChavePix(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-bold text-[#080B0D] focus:outline-none focus:border-[#FFD400]"
                      >
                        <option value="CPF/CNPJ">CPF/CNPJ</option>
                        <option value="Celular">Celular</option>
                        <option value="E-mail">E-mail</option>
                        <option value="Chave Aleatória">Chave Aleatória</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Chave Pix
                      </label>
                      <input
                        type="text"
                        value={opChavePix}
                        onChange={(e) => setOpChavePix(e.target.value)}
                        placeholder="Chave Pix do favorecido"
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                    </div>

                    {Boolean(selectedFreight?.equipeApoio?.chapas || selectedFreight?.equipeApoio?.ajudantes) && (
                      <div className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                        <p className="text-[11px] font-black text-amber-900 mb-2">
                          PIX do chapa/ajudante combinado no frete (opcional, confirme quando souber o dado)
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">Nome do chapa/ajudante</label>
                            <input
                              type="text"
                              value={opChapaFavorecido}
                              onChange={(e) => setOpChapaFavorecido(e.target.value)}
                              placeholder="Quem vai receber"
                              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">Chave PIX do chapa/ajudante</label>
                            <input
                              type="text"
                              value={opChapaPixChave}
                              onChange={(e) => setOpChapaPixChave(e.target.value)}
                              placeholder="Ainda não sei: deixe em branco"
                              className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                            />
                          </div>
                        </div>
                        <p className="text-[10.5px] text-amber-800 mt-1.5">
                          Chapa de última hora, arrumado na obra e fora do contrato? Registre uma Ocorrência (aba Ocorrências) para avisar o Monitoramento e a Gerência, e peça o pagamento em Minhas Solicitações.
                        </p>
                      </div>
                    )}

                    <div className="sm:col-span-2">
                      <label
                        htmlFor="exp-operational-conditions"
                        className="block text-[11px] font-bold text-gray-700 mb-1"
                      >
                        Condições Operacionais <span className="text-[#E5252A]">*</span>
                      </label>
                      <textarea
                        id="exp-operational-conditions"
                        rows={2}
                        minLength={3}
                        maxLength={1000}
                        value={opCondicoesOperacionais}
                        onChange={(e) => setOpCondicoesOperacionais(e.target.value)}
                        aria-describedby="exp-operational-conditions-help"
                        placeholder="Informe as condições acordadas para a operação, exigências de coleta e orientações ao motorista."
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                      <p
                        id="exp-operational-conditions-help"
                        className="text-[11px] text-gray-500 mt-1"
                      >
                        Obrigatório para liberar ao Monitoramento. As condições de pagamento são informadas no quadro específico acima.
                      </p>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Observações Internas da Expedição (não saem na Ordem de Coleta)
                      </label>
                      <textarea
                        rows={2}
                        value={opObservacoes}
                        onChange={(e) => setOpObservacoes(e.target.value)}
                        placeholder="Anotações internas operacionais..."
                        className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
                      />
                    </div>
                  </div>
                </div>

                {/* CARD 4: ENCAMINHAMENTO AO MONITORAMENTO E CONFERÊNCIA */}
                <div className="bg-[#F8FAFC] border border-gray-200/90 rounded-2xl p-4 space-y-3.5 shadow-2xs">
                  <div className="flex items-center gap-2 pb-2 border-b border-gray-200">
                    <div className="w-6 h-6 rounded-lg bg-[#FFD400] text-[#080B0D] font-black flex items-center justify-center text-xs">
                      4
                    </div>
                    <h3 className="font-black text-sm text-[#080B0D] uppercase tracking-wide">
                      Encaminhamento ao Monitoramento & Verificações
                    </h3>
                  </div>

                  <div className="p-3.5 bg-white border border-gray-200 rounded-xl space-y-3">
                    <OperatorPicker
                      label="Operador de Monitoramento Responsável"
                      required
                      people={monitoramentoOperators}
                      value={opMonitoramentoResponsavelId}
                      onChange={setOpMonitoramentoResponsavelId}
                      emptyText="Nenhuma pessoa do Monitoramento / Operacional logístico cadastrada e ativa."
                    />
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-gray-100">
                      <p className="text-[11px] font-extrabold text-[#080B0D]">
                        Status das 5 Verificações Obrigatórias: ({countCompletedVerifications(selectedFreight)}/5)
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveDetailTab('VERIFICACOES')}
                        className="sm:ml-auto min-h-[44px] bg-[#080B0D] hover:bg-gray-800 text-[#FFD400] font-extrabold py-2 px-3 rounded-xl transition cursor-pointer text-xs text-center"
                      >
                        Abrir Aba 2: Verificações e Ordem de Coleta →
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: AS 5 VERIFICAÇÕES FUNCIONAIS, ORDEM DE COLETA E LIBERAÇÃO */}
            {activeDetailTab === 'VERIFICACOES' && (
              <div className="space-y-3.5">
                <div className="bg-[#F8FAFC] rounded-2xl p-4 border border-gray-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-black text-[#15191D] uppercase tracking-wider">
                        5 Verificações Obrigatórias da Expedição
                      </p>
                      <p className="text-[11px] text-gray-500">
                        Cada marcação é persistida imediatamente no servidor.
                      </p>
                    </div>
                    <span
                      className={`text-xs font-black px-2.5 py-0.5 rounded-md ${
                        countCompletedVerifications(selectedFreight) === 5
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {countCompletedVerifications(selectedFreight)}/5 concluídas
                    </span>
                  </div>

                  {/* 1. Dados do motorista conferidos */}
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-gray-200 cursor-pointer hover:border-[#FFD400]">
                    <input
                      type="checkbox"
                      checked={chkMotorista}
                      disabled={savingOp || actionBusy}
                      onChange={(e) => void handleToggleVerification('MOTORISTA', e.target.checked)}
                      className="mt-0.5 rounded text-[#080B0D] focus:ring-[#FFD400]"
                    />
                    <div className="flex-1">
                      <span className="font-extrabold text-[#15191D] block">
                        1. Dados do motorista conferidos
                      </span>
                      <span className="text-[11px] text-gray-500">
                        Nome ({opMotoristaNome || 'pendente'}), CPF ({opMotoristaCpf || 'pendente'}) e telefone validados.
                      </span>
                    </div>
                  </label>

                  {/* 2. Veículo conferido */}
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-gray-200 cursor-pointer hover:border-[#FFD400]">
                    <input
                      type="checkbox"
                      checked={chkVeiculo}
                      disabled={savingOp || actionBusy}
                      onChange={(e) => void handleToggleVerification('VEICULO', e.target.checked)}
                      className="mt-0.5 rounded text-[#080B0D] focus:ring-[#FFD400]"
                    />
                    <div className="flex-1">
                      <span className="font-extrabold text-[#15191D] block">
                        2. Veículo conferido
                      </span>
                      <span className="text-[11px] text-gray-500">
                        Placa ({opPlacaVeiculo || 'pendente'}), implemento e tipo de veículo ({opVeiculoNecessario || 'pendente'}) compatíveis.
                      </span>
                    </div>
                  </label>

                  {/* 3. Condições e documentos conferidos */}
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-gray-200 cursor-pointer hover:border-[#FFD400]">
                    <input
                      type="checkbox"
                      checked={chkCondicoesEDocs && hasDriverDocumentAttachment(detailAnexos)}
                      disabled={savingOp || actionBusy}
                      onChange={(e) =>
                        void handleToggleVerification('CONDICOES_DOCS', e.target.checked)
                      }
                      className="mt-0.5 rounded text-[#080B0D] focus:ring-[#FFD400]"
                    />
                    <div className="flex-1">
                      <span className="font-extrabold text-[#15191D] block">
                        3. Condições e documentos conferidos
                      </span>
                      <span className="text-[11px] text-gray-500">
                        CNH, CRLV, ANTT e condições de pagamento conferidos pela Expedição.
                        {!hasDriverDocumentAttachment(detailAnexos) && (
                          <span id="exp-driver-docs" className="mt-1 inline-flex items-center gap-1 rounded-md bg-red-50 border border-red-200 px-1.5 py-0.5 text-[10.5px] font-bold text-red-700">Anexe CNH, CRLV ou ANTT na aba Anexos para concluir</span>
                        )}
                      </span>
                    </div>
                  </label>

                  {/* 4. Videochamada realizada com o motorista + Foto de Comprovação da Videochamada */}
                  <div
                    id="exp-videochamada-proof"
                    className="p-3.5 rounded-xl bg-white border border-gray-200 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-[220px]">
                        <input
                          type="checkbox"
                          checked={hasVideochamadaProofOrDispensation(selectedFreight, detailAnexos)}
                          disabled={savingOp || actionBusy || videoProofUploading}
                          onChange={(e) =>
                            void handleToggleVerification('VIDEOCHAMADA', e.target.checked)
                          }
                          className="mt-0.5 rounded text-[#080B0D] focus:ring-[#FFD400]"
                        />
                        <div className="flex-1">
                          <span className="font-extrabold text-[#15191D] flex flex-wrap items-center gap-1.5">
                            <Video className="w-3.5 h-3.5 text-blue-600" />
                            <span>4. Videochamada realizada com o motorista</span>
                          </span>
                          <span className="text-[11px] text-gray-500 block">
                            Exige anexar a <strong>Foto de Comprovação da Videochamada</strong> ou dispensa justificada autorizada. A seleção visual isolada não conclui a etapa.
                          </span>
                          {selectedFreight.checklistFechamento?.videochamadaRealizadaPorNome && (
                            <span className="block text-[10px] text-emerald-700 font-semibold mt-0.5">
                              Registrada por{' '}
                              {selectedFreight.checklistFechamento.videochamadaRealizadaPorNome} em{' '}
                              {selectedFreight.checklistFechamento.videochamadaRealizadaEm}
                            </span>
                          )}
                        </div>
                      </label>

                      {/* Status Badge da Comprovação */}
                      <div>
                        {videochamadaStatus === 'COMPROVADA' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-extrabold">
                            <CheckCircle2 className="w-3 h-3" />
                            Foto Anexada e Validada
                          </span>
                        )}
                        {videochamadaStatus === 'IGNORADO' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold">
                            <AlertTriangle className="w-3 h-3" />
                            Ignorado com Justificativa
                          </span>
                        )}
                        {videochamadaStatus === 'LEGADO_CONCLUIDO' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-100 text-blue-800 border border-blue-300 text-[10px] font-extrabold">
                            <Check className="w-3 h-3" />
                            Concluída (Frete Anterior)
                          </span>
                        )}
                        {videochamadaStatus === 'PENDENTE' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-100 text-red-800 border border-red-300 text-[10px] font-extrabold">
                            <AlertCircle className="w-3 h-3" />
                            Pendente de Foto
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Bloco: Foto de Comprovação da Videochamada */}
                    <div className="pl-6 space-y-2.5">
                      <div className="p-3 rounded-xl bg-[#F8FAFC] border border-gray-200 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-extrabold text-[#080B0D] flex items-center gap-1.5">
                              <Camera className="w-3.5 h-3.5 text-[#080B0D]" />
                              <span>Foto de Comprovação da Videochamada</span>
                            </p>
                            <p className="text-[11px] text-gray-500">
                              Anexe a captura de tela/foto da videochamada realizada com o motorista (vinculada ao protocolo {selectedFreight.protocol}).
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              ref={videoProofFileRef}
                              type="file"
                              accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                              onChange={(e) => void handleUploadVideochamadaProof(e)}
                              className="sr-only"
                              id="exp-video-proof-input"
                            />
                            <label
                              htmlFor="exp-video-proof-input"
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#080B0D] hover:bg-slate-800 text-[#FFD400] font-extrabold text-[11px] cursor-pointer transition ${
                                videoProofUploading ? 'opacity-60 pointer-events-none' : ''
                              }`}
                            >
                              <Camera className="w-3.5 h-3.5" />
                              <span>
                                {videoProofUploading
                                  ? 'Enviando foto...'
                                  : activeVideoProofAtt
                                  ? 'Substituir Foto'
                                  : 'Anexar Foto da Videochamada'}
                              </span>
                            </label>

                            {videochamadaStatus !== 'COMPROVADA' &&
                              videochamadaStatus !== 'IGNORADO' && (
                                <button
                                  type="button"
                                  disabled={actionBusy || videoProofUploading}
                                  onClick={() => {
                                    setSkipVideochamadaReason('');
                                    setSkipVideochamadaConfirmed(false);
                                    setShowSkipVideochamadaModal(true);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-extrabold text-[11px] cursor-pointer"
                                >
                                  <AlertTriangle className="w-3 h-3 text-amber-700" />
                                  <span>Ignorar Etapa</span>
                                </button>
                              )}
                          </div>
                        </div>

                        {/* Miniatura e Ações quando a Foto está anexada */}
                        {activeVideoProofAtt && (
                          <div className="p-2.5 rounded-xl bg-white border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <button
                                type="button"
                                onClick={() => setShowVideoProofPreviewModal(true)}
                                className="w-16 h-16 rounded-lg overflow-hidden border border-gray-300 bg-gray-100 shrink-0 relative group cursor-pointer"
                                title="Clique para ampliar a foto da videochamada"
                              >
                                <img
                                  src={`/api/meus-fretes/${encodeURIComponent(selectedFreight.id)}/attachments/${encodeURIComponent(activeVideoProofAtt.id)}/download`}
                                  alt="Comprovação da Videochamada"
                                  className="w-full h-full object-cover"
                                />
                                <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition">
                                  <Eye className="w-4 h-4" />
                                </span>
                              </button>
                              <div className="min-w-0">
                                <p className="text-xs font-extrabold text-[#15191D] truncate max-w-[260px]">
                                  {activeVideoProofAtt.fileName}
                                </p>
                                <p className="text-[10px] text-emerald-700 font-bold">
                                  Confirmado no servidor • Protocolo {selectedFreight.protocol}
                                </p>
                                <p className="text-[10px] text-gray-500">
                                  Enviada por {activeVideoProofAtt.uploadedByName} em{' '}
                                  {activeVideoProofAtt.uploadedAtFormatted} ({activeVideoProofAtt.sizeLabel})
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setShowVideoProofPreviewModal(true)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#080B0D] font-extrabold text-[11px] cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Visualizar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void apiDownloadFreightAttachment(
                                    selectedFreight.id,
                                    activeVideoProofAtt.id,
                                    activeVideoProofAtt.fileName
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#080B0D] font-bold text-[11px] cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Baixar</span>
                              </button>
                              <button
                                type="button"
                                disabled={videoProofUploading}
                                onClick={() => void handleRemoveVideochamadaProof(activeVideoProofAtt.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-bold text-[11px] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Remover</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Alerta de Dispensa Auditada quando a etapa foi ignorada com justificativa */}
                        {selectedFreight.videochamadaDispensa?.ignored &&
                          !selectedFreight.videochamadaDispensa.undoneAtIso && (
                            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-[11px] text-amber-950 flex flex-wrap items-center justify-between gap-2">
                              <div className="space-y-0.5">
                                <p className="font-extrabold flex items-center gap-1.5 text-amber-900">
                                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                                  <span>Situação: Ignorado com Justificativa (Dispensa Interna Auditada)</span>
                                </p>
                                <p className="text-[11px] text-amber-900">
                                  <strong>Justificativa:</strong>{' '}
                                  {selectedFreight.videochamadaDispensa.reason}
                                </p>
                                <p className="text-[10px] text-amber-800">
                                  Registrado por {selectedFreight.videochamadaDispensa.ignoredByName} em{' '}
                                  {selectedFreight.videochamadaDispensa.ignoredAtFormatted}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => void handleUndoSkipVideochamada()}
                                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-100 text-amber-900 border border-amber-400 font-extrabold text-[11px] cursor-pointer shrink-0"
                              >
                                Desfazer Dispensa
                              </button>
                            </div>
                          )}
                      </div>

                      {/* Campo de observações da videochamada */}
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={chkVideochamadaObs}
                          onChange={(e) => setChkVideochamadaObs(e.target.value)}
                          placeholder="Observações da videochamada (identidade, caminhão no pátio, EPIs)..."
                          className="flex-1 px-3 py-1.5 rounded-lg border border-gray-300 text-xs bg-white"
                        />
                        <button
                          type="button"
                          disabled={savingOp}
                          onClick={() =>
                            void persistPreparationData({
                              overrideChecklist: {
                                videochamadaRealizada: hasVideochamadaProofOrDispensation(
                                  selectedFreight,
                                  detailAnexos
                                ),
                                videochamadaObservacoes: chkVideochamadaObs,
                              },
                            })
                          }
                          className="bg-[#080B0D] text-[#FFD400] font-extrabold px-3 py-1.5 rounded-lg text-[11px] cursor-pointer shrink-0"
                        >
                          Salvar Obs.
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* 5. Ordem de coleta enviada ao motorista */}
                  <div className="p-3 rounded-xl bg-white border border-gray-200 space-y-2">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={chkOrdemEnviada}
                        disabled={savingOp || actionBusy}
                        onChange={(e) =>
                          void handleToggleVerification('ORDEM_ENVIADA', e.target.checked)
                        }
                        className="mt-0.5 rounded text-[#080B0D] focus:ring-[#FFD400]"
                      />
                      <div className="flex-1">
                        <span className="font-extrabold text-[#15191D] block">
                          5. Ordem de coleta enviada ao motorista
                        </span>
                        <span className="text-[11px] text-gray-500 block">
                          Gere o PDF oficial da Ordem de Coleta abaixo, envie ao motorista e confirme o envio.
                        </span>
                        {selectedFreight.checklistFechamento?.ordemColetaEnviadaPorNome && (
                          <span className="block text-[10px] text-emerald-700 font-semibold mt-0.5">
                            Confirmado por{' '}
                            {selectedFreight.checklistFechamento.ordemColetaEnviadaPorNome} em{' '}
                            {selectedFreight.checklistFechamento.ordemColetaEnviadaEm}
                          </span>
                        )}
                      </div>
                    </label>

                    <div className="pl-6 space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={handleEmitirOrdemColeta}
                          className="inline-flex items-center gap-1.5 bg-[#080B0D] hover:bg-gray-800 text-[#FFD400] font-extrabold px-3 py-1.5 rounded-lg text-[11px] cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>
                            {selectedFreight.ordemCarregamentoEmitidaEm
                              ? `Visualizar / Baixar Ordem (${selectedFreight.empresaMarca === 'VL TRANSPORTES' ? 'VL' : 'RODOVAR'})`
                              : 'Gerar Ordem de Coleta'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setRpaFreight(selectedFreight)}
                          className="inline-flex items-center gap-1.5 bg-[#FFD400] hover:brightness-105 text-[#080B0D] font-extrabold px-3 py-1.5 rounded-lg text-[11px] cursor-pointer"
                          title="Recibo de Pagamento a Autônomo do motorista"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>RPA do motorista</span>
                        </button>

                        {!selectedFreight.ordemCarregamentoNumero && !chkOrdemEnviada && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => {
                              setSkipOrderReason(selectedFreight.ordemColetaIgnoradaMotivo || '');
                              setShowSkipOrderModal(true);
                            }}
                            className="inline-flex items-center gap-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold px-3 py-1.5 rounded-lg text-[11px] cursor-pointer"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            <span>
                              {selectedFreight.ordemColetaPendente
                                ? 'Ordem pendente (Editar motivo)'
                                : 'Ignorar por enquanto'}
                            </span>
                          </button>
                        )}

                        {selectedFreight.ordemCarregamentoNumero && (
                          <button
                            type="button"
                            onClick={() => void handleShareOrdemColeta(selectedFreight)}
                            className="inline-flex items-center gap-1.5 bg-gray-100 hover:bg-gray-200 text-[#15191D] font-bold px-3 py-1.5 rounded-lg text-[11px] cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>Compartilhar</span>
                          </button>
                        )}

                        {!chkOrdemEnviada && selectedFreight.ordemCarregamentoNumero && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleConfirmarEnvioOrdemAoMotorista}
                            className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-3 py-1.5 rounded-lg text-[11px] cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Confirmar envio ao motorista</span>
                          </button>
                        )}
                      </div>

                      {selectedFreight.ordemColetaPendente && !selectedFreight.ordemCarregamentoNumero && (
                        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-extrabold flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 text-amber-700" />
                              Ordem de coleta pendente
                            </p>
                            <p className="text-[10px] text-amber-800">
                              Adiada por {selectedFreight.ordemColetaIgnoradaPorNome || 'Expedição'} em{' '}
                              {selectedFreight.ordemColetaIgnoradaEm || 'agora'}
                              {selectedFreight.ordemColetaIgnoradaMotivo
                                ? ` • Obs.: ${selectedFreight.ordemColetaIgnoradaMotivo}`
                                : ''}
                              . Você pode liberar para o Monitoramento e emitir a Ordem oficial a qualquer momento.
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* AÇÃO PRINCIPAL: SELECIONAR OPERADOR E LIBERAR PARA MONITORAMENTO */}
                <div className="bg-[#FFFDF0] border-2 border-[#FFD400] rounded-2xl p-4 space-y-3">
                  <div>
                    <p className="text-xs font-black text-[#080B0D] uppercase">
                      Liberação para Operador de Monitoramento
                    </p>
                    <p className="text-[11px] text-gray-600">
                      Ao liberar, o mesmo registro ({selectedFreight.protocol}) entra automaticamente em{' '}
                      <strong>Fretes Ativos</strong> na fila do Operador escolhido, que recebe a notificação imediata.
                    </p>
                  </div>

                  <OperatorPicker
                    label="Operador de Monitoramento Responsável"
                    required
                    people={monitoramentoOperators}
                    value={opMonitoramentoResponsavelId}
                    onChange={setOpMonitoramentoResponsavelId}
                    emptyText="Nenhuma pessoa do Monitoramento / Operacional logístico cadastrada e ativa."
                  />

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleLiberarParaMonitoramento}
                      className="flex-1 inline-flex items-center justify-center gap-2 bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] font-black py-3 px-4 rounded-xl shadow-md transition cursor-pointer text-xs"
                    >
                      <Send className="w-4 h-4" />
                      <span>
                        {selectedFreight.situacaoOperacional === 'LIBERADO_MONITORAMENTO'
                          ? 'Atualizar Liberação no Monitoramento'
                          : 'Liberar para Monitoramento'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowReturnModal(true)}
                      className="inline-flex items-center justify-center gap-1.5 bg-red-50 hover:bg-red-100 text-[#E5252A] font-extrabold py-2.5 px-3 rounded-xl border border-red-200 transition cursor-pointer text-xs"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Devolver ao Comercial</span>
                    </button>
                  </div>
                </div>

                {/* Transferência de Responsabilidade (Supervisor/Admin) */}
                {isSupervisor && (
                  <form
                    onSubmit={handleTransferExpedicao}
                    className="bg-[#F8FAFC] rounded-xl p-3 border border-gray-200 space-y-2"
                  >
                    <p className="text-[11px] font-extrabold text-[#15191D] uppercase">
                      Transferir Responsabilidade na Expedição
                    </p>
                    <select
                      value={transferTargetId}
                      onChange={(e) => setTransferTargetId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs bg-white"
                    >
                      <option value="">Selecione o novo responsável da Expedição...</option>
                      {expedicaoOperators.map((op) => (
                        <option key={op.id} value={op.id}>
                          {op.name} ({op.roleTitle})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={transferMotivo}
                      onChange={(e) => setTransferMotivo(e.target.value)}
                      placeholder="Motivo da transferência..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={transferBusy || !transferTargetId || !transferMotivo.trim()}
                      className="bg-[#080B0D] text-[#FFD400] font-extrabold px-3 py-1.5 rounded-lg text-xs cursor-pointer disabled:opacity-50"
                    >
                      Confirmar transferência
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* TAB 3: ANEXOS + CONTROLE CT-e & CUSTOS FROTA PRÓPRIA */}
            {activeDetailTab === 'ANEXOS' && (
              <div className="space-y-5">
                <FreightCteAndFleetPanel
                  freight={selectedFreight}
                  cteMode="aguardando"
                  onFreightUpdated={(updated) => {
                    setSelectedFreight(updated);
                    setFreights((prev) =>
                      prev.map((f) => (f.id === updated.id ? updated : f))
                    );
                    notifyOtherModulesOfMutation(updated);
                  }}
                />
                <FreightDocumentsManager
                  freight={selectedFreight}
                  currentUser={currentUser}
                  savedAttachments={detailAnexos}
                  canVerify={true}
                  mode="motorista"
                  onAttachmentsUpdated={(attachments, updatedFreight, updatedHistorico) => {
                    setDetailAnexos(attachments);
                    if (updatedHistorico) {
                      setDetailHistorico(updatedHistorico);
                    }
                    if (updatedFreight) {
                      setSelectedFreight(updatedFreight);
                      setFreights((prev) =>
                        prev.map((f) => (f.id === updatedFreight.id ? updatedFreight : f))
                      );
                      notifyOtherModulesOfMutation(updatedFreight);
                    }
                  }}
                />
              </div>
            )}

            {/* TAB 4: OCORRÊNCIAS */}
            {activeDetailTab === 'OCORRENCIAS' && (
              <div className="space-y-3">
                <form
                  onSubmit={handleCreateOccurrence}
                  className="bg-[#F8FAFC] p-4 rounded-2xl border border-gray-200 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-extrabold text-[#15191D]">Registrar Ocorrência</p>
                    <button
                      type="button"
                      onClick={() => {
                        setOccTitulo('Chapa de última hora — confirmar com Monitoramento');
                        setOccSeveridade('MEDIA');
                        setOccDescricao(
                          `Chegou na obra e precisou arrumar chapa na hora, fora do que estava combinado no frete ${selectedFreight?.protocol || ''}. Avisar a Gerência (Genivaldo/Luciano) e o Monitoramento para confirmar o valor combinado com o chapa. Depois de confirmado, peça o pagamento em Minhas Solicitações (tipo Chapa), com o PIX dele.`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold text-[11px]"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" /> Chapa de última hora
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      value={occTitulo}
                      onChange={(e) => setOccTitulo(e.target.value)}
                      placeholder="Título da ocorrência *"
                      className="sm:col-span-2 px-3 py-2 rounded-xl border border-gray-300 text-xs bg-white"
                    />
                    <select
                      value={occSeveridade}
                      onChange={(e) =>
                        setOccSeveridade(e.target.value as 'BAIXA' | 'MEDIA' | 'IMPEDITIVA')
                      }
                      className="px-3 py-2 rounded-xl border border-gray-300 text-xs bg-white font-bold"
                    >
                      <option value="BAIXA">Informativa / Baixa</option>
                      <option value="MEDIA">Atenção / Média</option>
                      <option value="IMPEDITIVA">Impeditiva (Bloqueia)</option>
                    </select>
                  </div>
                  <textarea
                    rows={2}
                    value={occDescricao}
                    onChange={(e) => setOccDescricao(e.target.value)}
                    placeholder="Detalhes da ocorrência..."
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 text-xs bg-white"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <input
                        id="expedicao-occ-att"
                        type="file"
                        accept="application/pdf,image/*,.pdf,.jpg,.jpeg,.png,.webp,.heic"
                        onChange={(e) => void handleOccAttachmentChange(e)}
                        className="sr-only"
                      />
                      <label
                        htmlFor="expedicao-occ-att"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-300 bg-white hover:bg-gray-100 text-[#15191D] font-bold text-xs cursor-pointer min-h-[38px]"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{occAttachment ? 'Trocar anexo' : 'Anexar foto ou PDF (opcional)'}</span>
                      </label>
                      {occAttachment && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold max-w-full">
                          <span className="truncate max-w-[180px]">{occAttachment.fileName}</span>
                          <button
                            type="button"
                            onClick={() => setOccAttachment(null)}
                            className="text-emerald-700 hover:text-red-600 cursor-pointer"
                            title="Remover anexo"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </span>
                      )}
                    </div>
                    <button
                      type="submit"
                      disabled={occBusy || !occTitulo.trim()}
                      className="bg-[#080B0D] text-[#FFD400] font-extrabold px-4 py-2 rounded-xl text-xs cursor-pointer disabled:opacity-50 min-h-[38px]"
                    >
                      {occBusy ? 'Registrando...' : 'Registrar Ocorrência'}
                    </button>
                  </div>
                </form>

                {detailOcorrencias.length === 0 ? (
                  <p className="text-center text-gray-400 py-6">
                    Nenhuma ocorrência registrada neste frete.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {detailOcorrencias.map((occ) => (
                      <div
                        key={occ.id}
                        className={`p-3 rounded-xl border ${
                          !occ.resolved
                            ? occ.severity === 'IMPEDITIVA'
                              ? 'bg-red-50 border-red-200'
                              : 'bg-amber-50 border-amber-200'
                            : 'bg-gray-50 border-gray-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-white border">
                                {occ.severity}
                              </span>
                              <span className="text-[10px] font-bold text-gray-500">
                                {occ.resolved ? 'RESOLVIDA' : 'ABERTA'}
                              </span>
                            </div>
                            <p className="font-extrabold text-[#15191D] mt-1 break-words">{occ.title}</p>
                            {occ.description && (
                              <p className="text-gray-600 mt-0.5 break-words">{occ.description}</p>
                            )}
                            {occ.attachmentId && (
                              <div className="mt-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    selectedFreight &&
                                    void apiDownloadFreightAttachment(
                                      selectedFreight.id,
                                      occ.attachmentId!,
                                      occ.attachmentName || 'anexo-ocorrencia'
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-gray-300 hover:bg-gray-100 text-[#15191D] text-[11px] font-bold cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5 text-emerald-700" />
                                  <span className="truncate max-w-[200px]">
                                    {occ.attachmentName || 'Baixar anexo da ocorrência'}
                                  </span>
                                </button>
                              </div>
                            )}
                            <p className="text-[10px] text-gray-400 mt-1">
                              Por {occ.createdByName} em {occ.createdAtFormatted}
                            </p>
                          </div>
                          {!occ.resolved && (
                            <button
                              type="button"
                              disabled={occBusy}
                              onClick={() => void handleResolveOccurrence(occ.id)}
                              className="bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-extrabold px-2.5 py-1 rounded-lg cursor-pointer shrink-0"
                            >
                              Resolver
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 5: HISTÓRICO */}
            {activeDetailTab === 'HISTORICO' && (
              <div className="space-y-2">
                {detailHistorico.map((h) => (
                  <div
                    key={h.id}
                    className="p-3 rounded-xl bg-[#F8FAFC] border border-gray-200"
                  >
                    <div className="flex items-center justify-between text-[10px] text-gray-400">
                      <span className="font-bold text-gray-600">
                        {h.actorName} ({h.actorSector})
                      </span>
                      <span>{h.timestampFormatted}</span>
                    </div>
                    <p className="font-bold text-[#15191D] mt-0.5">{h.summary}</p>
                    {h.horarioRealEvento && (
                      <p className="text-[11px] font-semibold text-blue-800 mt-0.5">
                        Horário real do evento: {h.horarioRealEvento}
                      </p>
                    )}
                    {h.reason && <p className="text-[11px] text-gray-600">{h.reason}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </CorporateModal>
      )}

      {/* =====================================================================
          MODAL: DEVOLVER AO COMERCIAL
      ===================================================================== */}
      {showReturnModal && selectedFreight && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleReturnToComercial}
            className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-gray-100">
              <h3 className="text-sm font-black text-[#15191D]">
                Devolver Frete {selectedFreight.protocol} ao Comercial
              </h3>
              <button
                type="button"
                onClick={() => setShowReturnModal(false)}
                className="text-gray-400 hover:text-gray-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-gray-600">
              Informe o motivo da devolução para que o responsável comercial ({selectedFreight.comercialResponsavelNome}) possa revisar os dados.
            </p>
            <textarea
              rows={3}
              required
              value={returnObservation}
              onChange={(e) => setReturnObservation(e.target.value)}
              placeholder="Descreva a divergência ou informação comercial pendente..."
              className="w-full px-3 py-2 rounded-xl border border-gray-300 text-xs"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowReturnModal(false)}
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={actionBusy}
                className="bg-[#E5252A] hover:bg-red-700 text-white text-xs font-extrabold px-4 py-2 rounded-xl cursor-pointer"
              >
                Confirmar Devolução
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =====================================================================
          MODAL: CONFIRMAR "IGNORAR POR ENQUANTO" DA ORDEM DE COLETA
      ===================================================================== */}
      {showSkipOrderModal && selectedFreight && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleIgnorarOrdemColeta}
            className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-gray-100">
              <h3 className="text-sm font-black text-[#15191D]">
                Adiar Ordem de Coleta — Frete {selectedFreight.protocol}
              </h3>
              <button
                type="button"
                onClick={() => setShowSkipOrderModal(false)}
                className="text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-gray-600">
              O frete será marcado como <strong>Ordem de coleta pendente</strong> sem gerar um PDF falso, permitindo liberar para o Monitoramento e emitir a Ordem oficial posteriormente.
            </p>
            <div>
              <label className="block text-[11px] font-bold text-gray-700 mb-1">
                Motivo / Observação (opcional)
              </label>
              <textarea
                rows={3}
                maxLength={300}
                value={skipOrderReason}
                onChange={(e) => setSkipOrderReason(e.target.value)}
                placeholder="Ex.: Aguardando dados complementares do remetente/destinatário..."
                className="w-full px-3 py-2 rounded-xl border border-gray-300 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSkipOrderModal(false)}
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={actionBusy}
                className="bg-[#080B0D] hover:bg-gray-800 text-[#FFD400] text-xs font-extrabold px-4 py-2 rounded-xl cursor-pointer disabled:opacity-60"
              >
                {actionBusy ? 'Registrando...' : 'Confirmar "Ignorar por enquanto"'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =====================================================================
          MODAL: ORDEM DE COLETA OFICIAL (RODOVAR / VL TRANSPORTES — 2 VIAS A4)
      ===================================================================== */}
      {rpaFreight && <RpaModal freight={rpaFreight} issuedBy={currentUser.name} onClose={() => setRpaFreight(null)} />}
      {showOrderModal && selectedFreight && (
        <OrdemColetaModal
          freight={selectedFreight}
          issuedByName={currentUser.name}
          onClose={() => setShowOrderModal(false)}
          onShare={(f) => void handleShareOrdemColeta(f)}
          canConfirmDriverSend={true}
          actionBusy={actionBusy}
          onConfirmDriverSend={() => void handleConfirmarEnvioOrdemAoMotorista()}
        />
      )}

      {/* =====================================================================
          MODAL: REATIVAR FRETE OPERACIONAL (ADMIN / SUPERVISÃO)
      ===================================================================== */}
      {showReactivateModal && targetReactivateFreight && (
        <CorporateModal
          isOpen={showReactivateModal}
          onClose={() => {
            setShowReactivateModal(false);
            setTargetReactivateFreight(null);
          }}
          title={`Reativar Frete ${targetReactivateFreight.protocol}`}
          subtitle={`Cliente: ${targetReactivateFreight.cliente} • Rota: ${targetReactivateFreight.origemCidadeUf} → ${targetReactivateFreight.destinoCidadeUf}`}
          maxWidth="md"
          footer={
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowReactivateModal(false);
                  setTargetReactivateFreight(null);
                }}
                className="px-3.5 py-2 text-xs font-bold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={reactivateBusy || !reactivateMotivo.trim()}
                onClick={handleConfirmReactivate}
                className="px-4 py-2 text-xs font-extrabold text-[#080B0D] bg-[#FFD400] hover:bg-[#ffdf33] rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{reactivateBusy ? 'Reativando...' : 'Confirmar Reativação'}</span>
              </button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900">
              A reativação restaurará o frete para a etapa operacional anterior (
              <strong>{targetReactivateFreight.preCancelOperacional || 'RECEBIDO'}</strong>),
              preservando seu código único ({targetReactivateFreight.protocol}), documentos,
              responsáveis e histórico integral de auditoria.
            </div>
            <div>
              <label className="block text-xs font-bold text-[#15191D] mb-1">
                Motivo da Reativação *
              </label>
              <textarea
                rows={3}
                value={reactivateMotivo}
                onChange={(e) => setReactivateMotivo(e.target.value)}
                placeholder="Informe a justificativa corporativa para reativar este frete..."
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
              />
            </div>
          </div>
        </CorporateModal>
      )}

      {/* =====================================================================
          MODAL: VISUALIZAR FOTO DE COMPROVAÇÃO DA VIDEOCHAMADA
      ===================================================================== */}
      {showVideoProofPreviewModal && selectedFreight && activeVideoProofAtt && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-gray-200">
              <div>
                <h3 className="text-sm font-black text-[#15191D]">
                  Foto de Comprovação da Videochamada — Frete {selectedFreight.protocol}
                </h3>
                <p className="text-[11px] text-gray-500">
                  Arquivo: {activeVideoProofAtt.fileName} • Enviado por{' '}
                  {activeVideoProofAtt.uploadedByName} em {activeVideoProofAtt.uploadedAtFormatted}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowVideoProofPreviewModal(false)}
                className="text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-slate-950 rounded-xl overflow-hidden flex items-center justify-center max-h-[65dvh]">
              <img
                src={`/api/meus-fretes/${encodeURIComponent(selectedFreight.id)}/attachments/${encodeURIComponent(activeVideoProofAtt.id)}/download`}
                alt="Foto de Comprovação da Videochamada"
                className="max-w-full max-h-[65dvh] object-contain"
              />
            </div>
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() =>
                  void apiDownloadFreightAttachment(
                    selectedFreight.id,
                    activeVideoProofAtt.id,
                    activeVideoProofAtt.fileName
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-[#080B0D] text-xs font-extrabold cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Baixar Imagem</span>
              </button>
              <button
                type="button"
                onClick={() => setShowVideoProofPreviewModal(false)}
                className="px-4 py-2 rounded-xl bg-[#080B0D] text-[#FFD400] text-xs font-extrabold cursor-pointer"
              >
                Fechar Visualização
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL: IGNORAR ETAPA — COMPROVAÇÃO DA VIDEOCHAMADA (COM AUDITORIA)
      ===================================================================== */}
      {showSkipVideochamadaModal && selectedFreight && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmSkipVideochamada}
            className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-3.5"
          >
            <div className="flex items-center justify-between pb-2 border-b border-gray-100">
              <h3 className="text-sm font-black text-[#15191D]">
                Ignorar Etapa de Comprovação da Videochamada — {selectedFreight.protocol}
              </h3>
              <button
                type="button"
                onClick={() => setShowSkipVideochamadaModal(false)}
                className="text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-950 space-y-1">
              <p className="font-extrabold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>Dispensa Interna com Registro em Auditoria</span>
              </p>
              <p>
                Esta ação registrará seu usuário (<strong>{currentUser.name}</strong>), data/hora,
                protocolo do frete e a justificativa obrigatória. A etapa ficará identificada como{' '}
                <strong>Ignorado com Justificativa</strong> e o histórico será preservado mesmo se revogada posteriormente.
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                Justificativa Obrigatória *
              </label>
              <textarea
                rows={3}
                required
                minLength={5}
                maxLength={500}
                value={skipVideochamadaReason}
                onChange={(e) => setSkipVideochamadaReason(e.target.value)}
                placeholder="Informe o motivo operacional para dispensar a foto de comprovação da videochamada..."
                className="w-full px-3 py-2 rounded-xl border border-gray-300 text-xs focus:outline-none focus:border-[#FFD400]"
              />
            </div>

            <label className="flex items-start gap-2 text-[11px] text-gray-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={skipVideochamadaConfirmed}
                onChange={(e) => setSkipVideochamadaConfirmed(e.target.checked)}
                className="mt-0.5 rounded text-[#080B0D] focus:ring-[#FFD400]"
              />
              <span>
                Confirmo a dispensa interna desta etapa sob minha responsabilidade e estou ciente de
                que este evento ficará gravado na auditoria do frete {selectedFreight.protocol}.
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSkipVideochamadaModal(false)}
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={
                  actionBusy ||
                  skipVideochamadaReason.trim().length < 5 ||
                  !skipVideochamadaConfirmed
                }
                className="bg-[#080B0D] hover:bg-gray-800 text-[#FFD400] text-xs font-extrabold px-4 py-2 rounded-xl cursor-pointer disabled:opacity-50"
              >
                {actionBusy ? 'Registrando...' : 'Confirmar Dispensa Auditada'}
              </button>
            </div>
          </form>
        </div>
      )}

      {confirmDeleteFreight && (
        <CorporateModal
          isOpen={Boolean(confirmDeleteFreight)}
          onClose={() => {
            if (deletingFreight) return;
            setConfirmDeleteFreight(null);
            setDeletePassword('');
            setDeletePasswordError(null);
          }}
          title={`Excluir Frete ${confirmDeleteFreight.protocol}`}
          subtitle={`${confirmDeleteFreight.cliente} • ${confirmDeleteFreight.origemCidadeUf} → ${confirmDeleteFreight.destinoCidadeUf}`}
          icon={<Trash2 className="w-5 h-5 text-red-600" />}
          maxWidth="md"
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <button
                type="button"
                disabled={deletingFreight}
                onClick={() => {
                  setConfirmDeleteFreight(null);
                  setDeletePassword('');
                  setDeletePasswordError(null);
                }}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingFreight || !deletePassword.trim()}
                onClick={() => void handleDeleteFreight()}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingFreight ? 'Excluindo...' : 'Confirmar Exclusão'}</span>
              </button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900 space-y-2">
              <p className="font-bold">
                Tem certeza que deseja excluir permanentemente o frete {confirmDeleteFreight.protocol}?
              </p>
              <p className="text-red-800 leading-relaxed">
                Esta ação remove a preparação operacional, documentos anexados, histórico, vínculos de roteirização e projeção financeira no servidor, ficando registrada na auditoria do sistema.
              </p>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-red-600" />
                <span>Senha de autorização da exclusão *</span>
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
                  if (e.key === 'Enter' && deletePassword.trim() && !deletingFreight) {
                    e.preventDefault();
                    void handleDeleteFreight();
                  }
                }}
                placeholder="Senha padrão de exclusão (ou sua senha de login, se não houver)"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-200"
              />
              {deletePasswordError && (
                <p className="text-xs font-bold text-red-600">{deletePasswordError}</p>
              )}
            </div>
          </div>
        </CorporateModal>
      )}
    </div>
  );
};
