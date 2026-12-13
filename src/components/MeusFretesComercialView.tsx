import { EMPTY_FREIGHT_EXTRAS, extrasFromFreight, extrasPayload, FreightExtrasSection, type FreightExtrasForm } from './comercial/FreightExtrasSection';
import CityAutocomplete from './comercial/CityAutocomplete';
import { RouteStopsEditor } from './comercial/RouteStopsEditor';
import { PixPendenciaAlert } from './financeiro/PixPendencia';
import { UnitUnavailableBadge } from './UnitUnavailableBadge';
import { CepAddressHelper, CnpjLookupHint, DocHint } from './ui/SmartFields';
import { CustomerCheckBanner, directoryToMemory, useCustomerCheck, useCustomerDirectory } from './comercial/CustomerIdentityGuard';
import { companyKey } from '../lib/customerIdentity';
import { monStageLabel } from '../lib/freightJourney';
import { FreightJourneyCard } from './FreightJourneyCard';
import { ViagemBadge } from './viagens/ViagemBadge';
import {DriverLookupButton} from './DriverCenter';
import { DriverPickerModal } from './comercial/DriverPickerModal';
import { UnitSelect } from './UnitSelect';
import { ShareTrackingButton } from './ShareTrackingButton';
import { DriverGpsButton } from './DriverGpsButton';
import {useGlobalLoading} from './GlobalLoading';
import { DivergenciaMercadoriaAlert } from './ui/DivergenciaMercadoriaAlert';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Plus,
  Search,
  Calendar,
  User as UserIcon,
  LayoutGrid,
  List as ListIcon,
  MapPin,
  FileText,
  CheckSquare,
  AlertTriangle,
  Send,
  X,
  Upload,
  Download,
  RefreshCw,
  CheckCircle2,
  ArrowLeftRight,
  Ban,
  Edit3,
  Save,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Lock,
  Trash2,
  Loader2,
} from 'lucide-react';
import { CorporateModal } from './ui/CorporateModal';
import { emitPortalToast, PortalToastType } from './ui/GlobalToastViewport';
import { FreightDocumentsManager } from './FreightDocumentsManager';
import { FreightCteAndFleetPanel } from './FreightCteAndFleetPanel';
import { CarrierBrandLogo } from '../lib/carrierLogos';
import { SendToExpedicaoModal } from './SendToExpedicaoModal';
import {
  loadClientMemory,
  loadFormDefaults,
  rememberDriver,
  normalizeClientKey,
  rememberClient,
  rememberFormDefaults,
  type CommercialClientMemory,
} from '../lib/commercialFormMemory';
import {
  computeFreightMargin,
  formatMargemIndice,
  MARGEM_INDICE_MINIMO,
  MARGEM_INDICE_CRITICO,
} from '../lib/freightMargin';

function MarginAlertBadge({ cobrado, contratado }: { cobrado?: number; contratado?: number }) {
  const margin = computeFreightMargin(cobrado, contratado);
  if (!margin || margin.nivel === 'VERDE') return null;
  const red = margin.nivel === 'VERMELHO';
  return (
    <span
      title={`Frete empresa ÷ frete motorista = ${formatMargemIndice(margin.indice)} (mínimo ${String(MARGEM_INDICE_MINIMO).replace('.', ',')}; crítico abaixo de ${String(MARGEM_INDICE_CRITICO).replace('.', ',')})`}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
        red ? 'bg-red-100 text-red-700 border border-red-200' : 'bg-amber-100 text-amber-800 border border-amber-200'
      }`}
    >
      Margem {formatMargemIndice(margin.indice)}
    </span>
  );
}
import {
  CarrierBrand,
  CommercialFreightStatus,
  Employee,
  FreightCommercialOrigin,
  FreightExecutionModality,
  OperationalUnit,
  UnifiedFreightAttachment,
  UnifiedFreightComment,
  UnifiedFreightHistoryEntry,
  UnifiedFreightOccurrence,
  UnifiedFreightRecord,
} from '../types';
import {
  apiAddFreightComment,
  apiCancelFreight,
  apiReactivateFreight,
  apiCommercialTransition,
  apiCreateCommercialFreight,
  apiDownloadFreightAttachment,
  apiFetchFreightDetails,
  apiFetchFreightOperators,
  apiFetchFreightsList,
  apiImportFreteBrasRows,
  apiTransferFreightResponsibility,
  apiUpdateCommercialFreight,
  apiUploadFreightAttachment,
  apiDeleteFreight,
  filterVisibleFreightOperators,
  formatCentavosToBrl,
  FreightOperatorOption,
  parseBrlInputToCentavos,
} from '../lib/serverApi';
import { getCachedCarrierGroups, useCarrierGroups } from '../lib/carrierGroups';
import { canAccessExpedicaoFreights, canDeleteFreight, canViewFreightTeam, hasPagePermission } from '../lib/permissions';
import { FREIGHTS_UPDATED_EVENT, invalidateFreightQueriesAfterMutation } from '../lib/freightQueryCache';
import { subscribeRealtime } from '../lib/realtimeEvents';
import {
  COMMERCIAL_ORIGIN_LABELS,
  EXECUTION_MODALITY_LABELS,
} from '../lib/freightClassificationLabels';

/** "Ricardo / (71) 98231-9773 / (71) 98235-0000" → nome e telefone(s) separados. */
export function splitClientContact(raw?: string): { nome: string; telefone: string } {
  const str = String(raw || '');
  // Gravado por esta tela: "nome / telefone" (com espaços). Antigo: qualquer "/".
  const parts = (str.includes(' / ') ? str.split(/\s\/\s/) : str.split('/')).filter((p) => p.trim());
  const phones: string[] = [];
  const names: string[] = [];
  const isPhone = (p: string) => /\d/.test(p) && !/[a-zà-ú]{2,}/i.test(p);
  for (const p of parts) (isPhone(p) ? phones : names).push(p);
  phones.forEach((p, i) => (phones[i] = p.trim()));
  names.forEach((p, i) => (names[i] = p.trimStart()));
  // Telefone digitado colado no nome ("Ricardo 71982319773")
  if (!phones.length && names.length === 1) {
    const m = /^(.*?)[\s,;-]*((?:\+?55\s*)?\(?\d{2}\)?[\s-]*9?\d{4}[\s-]*\d{4})\s*$/.exec(names[0]);
    if (m && m[1].trim()) return { nome: m[1].trim(), telefone: m[2].trim() };
  }
  return { nome: names.join(' '), telefone: phones.join(' / ') };
}
export function joinClientContact(nome: string, telefone: string): string {
  const n = nome.replace(/\s+/g, ' ').trimStart();
  const t = telefone.replace(/\s+/g, ' ').trimStart();
  return n && t ? `${n} / ${t}` : n || t;
}

export function normalizeCnpj(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '').slice(0, 14);
  if (digits.length <= 2) return digits;
  if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  if (digits.length <= 8) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
  if (digits.length <= 12)
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
}

interface MeusFretesComercialViewProps {
  currentUser: Employee;
  selectedFreightIdFromNotification?: string | null;
  onClearSelectedNotificationFreight?: () => void;
  onSwitchToExpedicao?: () => void;
  onToast?: (msg: string) => void;
}

const KANBAN_COLUMNS: Array<{
  key: CommercialFreightStatus;
  title: string;
  dotColor: string;
  topBarColor: string;
  badgeBg: string;
  badgeText: string;
}> = [
  {
    key: 'EM_NEGOCIACAO',
    title: 'Em negociação',
    dotColor: 'bg-slate-400',
    topBarColor: 'border-t-4 border-t-slate-400',
    badgeBg: 'bg-slate-100',
    badgeText: 'text-slate-700',
  },
  {
    key: 'AGUARDANDO_EXPEDICAO',
    title: 'Aguardando Expedição',
    dotColor: 'bg-sky-500',
    topBarColor: 'border-t-4 border-t-sky-500',
    badgeBg: 'bg-sky-50',
    badgeText: 'text-sky-800',
  },
  {
    key: 'EM_MONITORAMENTO',
    title: 'Em monitoramento',
    dotColor: 'bg-sky-500',
    topBarColor: 'border-t-4 border-t-sky-500',
    badgeBg: 'bg-sky-50',
    badgeText: 'text-sky-700',
  },
  {
    key: 'CONCLUIDO',
    title: 'Concluídos',
    dotColor: 'bg-emerald-600',
    topBarColor: 'border-t-4 border-t-emerald-600',
    badgeBg: 'bg-emerald-100/80',
    badgeText: 'text-emerald-800',
  },
];

function formatShortDate(isoDate: string): string {
  if (!isoDate) return '--/--';
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}`;
  }
  return isoDate;
}

function formatFullDatePtBr(isoDate: string): string {
  if (!isoDate) return '--/--/----';
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return isoDate;
}

function getInitials(name: string): string {
  const parts = String(name || 'R')
    .trim()
    .split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export function formatSituacaoComercialLabel(status?: string): string {
  switch (status) {
    case 'EM_NEGOCIACAO':
      return 'Em negociação';
    case 'CONTRATADO':
    case 'AGUARDANDO_EXPEDICAO':
    case 'NA_EXPEDICAO':
      return 'Aguardando Expedição';
    case 'EM_MONITORAMENTO':
    case 'EM_TRANSPORTE':
      return 'Em monitoramento';
    case 'CONCLUIDO':
    case 'FINALIZADO':
      return 'Concluído';
    case 'CANCELADO':
      return 'Cancelado';
    default:
      return status || '—';
  }
}

export function formatSituacaoOperacionalLabel(status?: string): string {
  switch (status) {
    case 'RECEBIDO':
      return 'Recebido na Expedição';
    case 'EM_PREPARACAO':
    case 'AGUARDANDO_FECHAMENTO':
      return 'Em preparação';
    case 'LIBERADO_MONITORAMENTO':
    case 'FECHADO':
    case 'AGUARDANDO_COLETA':
    case 'EM_TRANSPORTE':
      return 'Liberado ao Monitoramento';
    case 'CONCLUIDO':
      return 'Concluído';
    case 'DISPONIVEL_FILA':
      return 'Disponível na fila';
    case 'DEVOLVIDO_CORRECAO':
      return 'Devolvido para correção';
    case 'NAO_ENVIADO':
      return 'Não enviado';
    case 'CANCELADO':
      return 'Cancelado';
    default:
      return status || '—';
  }
}

export function formatSituacaoMonitoramentoLabel(status?: string): string {
  // Nomes claros e iguais em todas as telas (ex.: "Aguardando ida à coleta")
  return monStageLabel(status);
}

export function formatSituacaoFinanceiraLabel(status?: string): string {
  switch (status) {
    case 'NAO_INICIADO':
      return 'Não iniciado';
    case 'PENDENTE_ADIANTAMENTO':
      return 'Pendente adiantamento';
    case 'ADIANTAMENTO_PREPARADO':
      return 'Adiantamento preparado';
    case 'ADIANTAMENTO_PAGO':
      return 'Adiantamento pago';
    case 'PENDENTE_SALDO':
      return 'Pendente saldo';
    case 'SALDO_PREPARADO':
      return 'Saldo preparado';
    case 'QUITADO':
      return 'Quitado';
    case 'CANCELADO':
      return 'Cancelado';
    default:
      return status || '—';
  }
}

export const MeusFretesComercialView: React.FC<MeusFretesComercialViewProps> = ({
  currentUser,
  selectedFreightIdFromNotification,
  onClearSelectedNotificationFreight,
  onSwitchToExpedicao,
  onToast,
}) => {
  const canViewTeam = useMemo(() => canViewFreightTeam(currentUser), [currentUser]);
  const canAlsoAccessExpedicao = useMemo(
    () => canAccessExpedicaoFreights(currentUser),
    [currentUser]
  );
  const canTransfer = useMemo(
    () =>
      currentUser.accessLevel === 'ADMINISTRADOR' ||
      currentUser.accessLevel === 'DIRETORIA' ||
      hasPagePermission(currentUser, 'fretes_transferir'),
    [currentUser]
  );
  const canCancel = useMemo(
    () =>
      currentUser.accessLevel === 'ADMINISTRADOR' ||
      currentUser.accessLevel === 'DIRETORIA' ||
      hasPagePermission(currentUser, 'fretes_cancelar'),
    [currentUser]
  );

  // Filters & View State
  const [viewMode, setViewMode] = useState<'QUADRO' | 'LISTA'>('QUADRO');
  const previousViewModeRef = useRef<'QUADRO' | 'LISTA'>('QUADRO');
  const [searchRaw, setSearchRaw] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [scope, setScope] = useState<'MEUS' | 'EQUIPE'>('MEUS');
  const [periodo, setPeriodo] = useState<'TODOS' | 'HOJE' | 'ATRASADOS'>('TODOS');
  const [responsavelFilterId, setResponsavelFilterId] = useState<string>('TODOS');
  const [situacaoFilter, setSituacaoFilter] = useState<string>('TODAS');
  const [origemComercialFilter, setOrigemComercialFilter] = useState<
    'TODAS' | FreightCommercialOrigin
  >('TODAS');
  const [modalidadeExecucaoFilter, setModalidadeExecucaoFilter] = useState<
    'TODAS' | FreightExecutionModality
  >('TODAS');
  const [cteFilterRaw, setCteFilterRaw] = useState<string>('');
  const [includeCanceled, setIncludeCanceled] = useState(false);
  const [columnLimit, setColumnLimit] = useState(8);

  // Authorized FreteBras CSV/JSON Import Modal State
  const [isFreteBrasImportOpen, setIsFreteBrasImportOpen] = useState(false);
  const [freteBrasFileName, setFreteBrasFileName] = useState('');
  const [freteBrasPreviewRows, setFreteBrasPreviewRows] = useState<
    Array<{
      anuncioRef?: string;
      linkOrigem?: string;
      dataContratacaoIso?: string;
      cliente: string;
      clienteCnpj?: string;
      origemCidadeUf: string;
      destinoCidadeUf: string;
      tipoCarga?: string;
      pesoKg?: number;
      veiculoNecessario?: string;
      dataColetaIso?: string;
      valorCobradoReais?: number;
      modalidadeExecucao?: FreightExecutionModality;
      observacoes?: string;
    }>
  >([]);
  const [freteBrasImportError, setFreteBrasImportError] = useState<string | null>(null);
  const [freteBrasImporting, setFreteBrasImporting] = useState(false);

  // Reactivate Freight State (Requirement 5)
  const [reactivateFreight, setReactivateFreight] = useState<UnifiedFreightRecord | null>(null);
  const [reactivateReason, setReactivateReason] = useState('');
  const [reactivateStage, setReactivateStage] = useState<'RECEBIDO' | 'EM_PREPARACAO' | 'LIBERADO_MONITORAMENTO'>('EM_PREPARACAO');
  const [reactivating, setReactivating] = useState(false);

  const handleToggleIncludeCanceled = (checked: boolean) => {
    setIncludeCanceled(checked);
    if (checked) {
      if (viewMode !== 'LISTA') {
        previousViewModeRef.current = viewMode;
        setViewMode('LISTA');
      }
    } else {
      setViewMode(previousViewModeRef.current || 'QUADRO');
    }
  };

  // Server Data State
  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [items, setItems] = useState<UnifiedFreightRecord[]>([]);
  useGlobalLoading(loading && items.length === 0);
  const [hasMoreList, setHasMoreList] = useState(false);
  const [nextCursorList, setNextCursorList] = useState<string | null>(null);
  const [comercialCounters, setComercialCounters] = useState<Record<CommercialFreightStatus, number>>({
    EM_NEGOCIACAO: 0,
    AGUARDANDO_EXPEDICAO: 0,
    EM_MONITORAMENTO: 0,
    CONCLUIDO: 0,
    CONTRATADO: 0,
    NA_EXPEDICAO: 0,
    EM_TRANSPORTE: 0,
    FINALIZADO: 0,
    CANCELADO: 0,
  });
  const [kanbanColumns, setKanbanColumns] = useState<
    Record<
      string,
      {
        items: UnifiedFreightRecord[];
        total: number;
        hasMore: boolean;
        nextCursor: string | null;
      }
    >
  >({});

  // Operators list
  const [comercialOperators, setComercialOperators] = useState<FreightOperatorOption[]>([]);
  const [expedicaoOperators, setExpedicaoOperators] = useState<FreightOperatorOption[]>([]);

  // Active Freight Detail Drawer
  const [selectedFreightId, setSelectedFreightId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailFreight, setDetailFreight] = useState<UnifiedFreightRecord | null>(null);
  const [detailAnexos, setDetailAnexos] = useState<UnifiedFreightAttachment[]>([]);
  const [detailComentarios, setDetailComentarios] = useState<UnifiedFreightComment[]>([]);
  const [detailOcorrencias, setDetailOcorrencias] = useState<UnifiedFreightOccurrence[]>([]);
  const [detailHistorico, setDetailHistorico] = useState<UnifiedFreightHistoryEntry[]>([]);
  const [detailTab, setDetailTab] = useState<'RESUMO' | 'ANEXOS' | 'COMENTARIOS' | 'HISTORICO'>(
    'RESUMO'
  );

  // Create / Edit Modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [showImportedOpFields, setShowImportedOpFields] = useState(false);
  const [editingFreight, setEditingFreight] = useState<UnifiedFreightRecord | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formEditReason, setFormEditReason] = useState('');
  const [formExpedicaoAssignee, setFormExpedicaoAssignee] = useState<string>('FILA_DISPONIVEL');
  const [extras, setExtras] = useState<FreightExtrasForm>(EMPTY_FREIGHT_EXTRAS);
  const { groups: carrierGroups } = useCarrierGroups();
  const [formState, setFormState] = useState({
    empresaMarca: 'RODOVAR' as CarrierBrand,
    unidadeOperacional: (currentUser.location || 'BA - Salvador') as OperationalUnit,
    cliente: '',
    clienteCnpj: '',
    clienteContato: '',
    origemCidadeUf: '',
    enderecoColeta: '',
    multiStopColetas: [] as Array<{ id: string; cidadeUf: string; endereco: string; dataPrevistaIso?: string; observacao?: string; valorClienteCentavos?: number; valorMotoristaCentavos?: number; cliente?: string; comercialNome?: string }>,
    destinoCidadeUf: '',
    enderecoEntrega: '',
    multiStopEntregas: [] as Array<{ id: string; cidadeUf: string; endereco: string; dataPrevistaIso?: string; observacao?: string; valorClienteCentavos?: number; valorMotoristaCentavos?: number; cliente?: string; comercialNome?: string }>,
    instrucoesColetaEntrega: '',
    tipoCarga: '',
    pesoKg: '',
    volumes: '',
    veiculoNecessario: '',
    dataColetaIso: new Date().toISOString().slice(0, 10),
    janelaColetaInicio: '08:00',
    janelaColetaFim: '12:00',
    dataEntregaPrevistaIso: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    janelaEntregaInicio: '09:00',
    janelaEntregaFim: '17:00',
    valorCobradoReais: '',
    condicoesComerciais: '',
    condicoesOperacionais: '',
    observacoes: '',
    comercialScriptRef: '',
    motoristaNome: '',
    motoristaTelefone: '',
    motoristasSecundarios: [] as Array<{ id: string; nome: string; cpf: string; cnh?: string; telefone?: string }>,
    emergenciaNome: '',
    emergenciaTelefone: '',
    valorContratadoReais: '',
    favorecidoPagamento: '',
    tipoChavePix: '',
    chavePix: '',
    bancoPagamento: '',
    condicoesPagamento: '',
    origemComercial: 'CLIENTE_DIRETO' as FreightCommercialOrigin,
    modalidadeExecucao: 'TRANSPORTADOR_TERCEIRIZADO' as FreightExecutionModality,
    fretebrasAnuncioRef: '',
    fretebrasLinkOrigem: '',
    fretebrasDataContratacaoIso: new Date().toISOString().slice(0, 10),
  });

  // Client & CNPJ Autocomplete State (Requirement 1)
  const [showClientSuggestions, setShowClientSuggestions] = useState(false);
  // Cadastro único: carteira inteira da empresa + conferência de duplicidade enquanto digita
  const [notSameKeys, setNotSameKeys] = useState<string[]>([]);
  const clientInputRef = useRef<HTMLInputElement | null>(null);

  // Memória local do cadastro (clientes já atendidos e preferências do funcionário)
  const [clientMemory, setClientMemory] = useState<CommercialClientMemory[]>(() =>
    loadClientMemory(currentUser.id)
  );

  const existingClients = useMemo(() => {
    const map = new Map<string, CommercialClientMemory>();
    for (const c of clientMemory) {
      const key = normalizeClientKey(c.cliente);
      if (!map.has(key)) map.set(key, c);
    }
    const byRecent = [...items].sort((a, b) =>
      String(b.updatedAtIso || b.createdAtIso || '').localeCompare(String(a.updatedAtIso || a.createdAtIso || ''))
    );
    for (const f of byRecent) {
      if (!f.cliente) continue;
      const key = normalizeClientKey(f.cliente);
      if (!map.has(key)) {
        map.set(key, {
          cliente: f.cliente.trim(),
          cnpj: f.clienteCnpj ? normalizeCnpj(f.clienteCnpj) : '',
          contato: f.clienteContato ? f.clienteContato.trim() : '',
          origemCidadeUf: f.origemCidadeUf || '',
          enderecoColeta: f.enderecoColeta || '',
          destinoCidadeUf: f.destinoCidadeUf || '',
          enderecoEntrega: f.enderecoEntrega || '',
          tipoCarga: f.tipoCarga || '',
          veiculoNecessario: f.veiculoNecessario || '',
        });
      }
    }
    return Array.from(map.values());
  }, [items, clientMemory]);

  // Valores por parada: basta preencher o valor em alguma parada para o frete passar a "valor separado por parada".
  useEffect(() => {
    const stops = [...formState.multiStopColetas, ...formState.multiStopEntregas];
    const temValor =
      stops.length > 0 &&
      (extras.principalClienteCentavos > 0 ||
        extras.principalMotoristaCentavos > 0 ||
        stops.some((x) => (x.valorClienteCentavos || 0) > 0 || (x.valorMotoristaCentavos || 0) > 0));
    const modo = temValor || (stops.length > 0 && extras.rpaModo === 'SEPARADO') ? 'POR_ENTREGA' : 'UNICO';
    if (modo !== extras.valoresEntregaModo) setExtras((x) => ({ ...x, valoresEntregaModo: modo }));
  }, [formState.multiStopColetas, formState.multiStopEntregas, extras.principalClienteCentavos, extras.principalMotoristaCentavos, extras.rpaModo, extras.valoresEntregaModo]);

  // Sugestões (datalist) para cidades, carga e veículo a partir do histórico
  const fieldSuggestions = useMemo(() => {
    const uniq = (values: Array<string | undefined>) =>
      Array.from(new Set(values.map((v) => (v || '').trim()).filter(Boolean))).slice(0, 40);
    return {
      cidades: uniq(existingClients.flatMap((c) => [c.origemCidadeUf, c.destinoCidadeUf])),
      cargas: uniq(existingClients.map((c) => c.tipoCarga)),
      veiculos: uniq(existingClients.map((c) => c.veiculoNecessario)),
    };
  }, [existingClients]);

  // Escolher um cliente já atendido: preenche CNPJ e contato, e completa rota/carga vazias
  const applyClientMemory = (c: CommercialClientMemory) => {
    const extraFields = [
      'origemCidadeUf',
      'enderecoColeta',
      'destinoCidadeUf',
      'enderecoEntrega',
      'tipoCarga',
      'veiculoNecessario',
    ] as const;
    const toFill = extraFields.filter(
      (field) => !formState[field].trim() && (c[field] || '').trim()
    );
    setFormState((prev) => {
      const next = {
        ...prev,
        cliente: c.cliente,
        clienteCnpj: c.cnpj || prev.clienteCnpj,
        clienteContato: c.contato || prev.clienteContato,
      };
      for (const field of extraFields) {
        if (!prev[field].trim() && (c[field] || '').trim()) next[field] = c[field] as string;
      }
      return next;
    });
    setShowClientSuggestions(false);
    if (toFill.length > 0) {
      showToast(`Rota e carga do último frete de ${c.cliente} preenchidas. Confira antes de salvar.`);
    }
  };

  // Guarda cliente e preferências após um salvamento bem-sucedido
  const rememberCurrentForm = () => {
    rememberClient(currentUser.id, {
      cliente: formState.cliente,
      cnpj: formState.clienteCnpj.trim(),
      contato: formState.clienteContato.trim(),
      origemCidadeUf: formState.origemCidadeUf.trim(),
      enderecoColeta: formState.enderecoColeta.trim(),
      destinoCidadeUf: formState.destinoCidadeUf.trim(),
      enderecoEntrega: formState.enderecoEntrega.trim(),
      tipoCarga: formState.tipoCarga.trim(),
      veiculoNecessario: formState.veiculoNecessario.trim(),
    });
    rememberFormDefaults(currentUser.id, {
      empresaMarca: formState.empresaMarca,
      unidadeOperacional: formState.unidadeOperacional,
      origemComercial: formState.origemComercial,
      modalidadeExecucao: formState.modalidadeExecucao,
      condicoesComerciais: formState.condicoesComerciais.trim(),
    });
    if (formState.motoristaNome.trim()) {
      rememberDriver(currentUser.id, {
        nome: formState.motoristaNome.trim(),
        telefone: formState.motoristaTelefone.trim(),
        emergenciaNome: formState.emergenciaNome.trim(),
        emergenciaTelefone: formState.emergenciaTelefone.trim(),
        favorecidoPagamento: formState.favorecidoPagamento.trim(),
        tipoChavePix: formState.tipoChavePix.trim(),
        chavePix: formState.chavePix.trim(),
        bancoPagamento: formState.bancoPagamento.trim(),
        ultimaRota: [formState.origemCidadeUf.trim(), formState.destinoCidadeUf.trim()].filter(Boolean).join(' → '),
      });
    }
    setClientMemory(loadClientMemory(currentUser.id));
  };

  const directory = useCustomerDirectory(formState.cliente, isFormOpen && showClientSuggestions);
  const customerCheck = useCustomerCheck(formState.cliente, formState.clienteCnpj, notSameKeys, isFormOpen);
  useEffect(() => {
    if (isFormOpen) setNotSameKeys([]);
  }, [isFormOpen]);

  const filteredClientSuggestions = useMemo(() => {
    // Primeiro a carteira da empresa (todos os vendedores); depois a memória deste aparelho
    const q = formState.cliente.trim().toLowerCase();
    const seen = new Set<string>();
    const out: CommercialClientMemory[] = [];
    const push = (c: CommercialClientMemory) => {
      const k = c.cnpj.replace(/\D/g, '') || companyKey(c.cliente);
      if (!k || seen.has(k) || seen.has(companyKey(c.cliente))) return;
      seen.add(k);
      seen.add(companyKey(c.cliente));
      out.push(c);
    };
    directory.forEach((c) => push(directoryToMemory(c)));
    existingClients
      .filter((c) => !q || c.cliente.toLowerCase().includes(q) || (q.replace(/\D/g, '') && c.cnpj.replace(/\D/g, '').includes(q.replace(/\D/g, ''))))
      .forEach(push);
    return out.slice(0, 8);
  }, [directory, existingClients, formState.cliente]);

  // Send to Expedição Modal (for drafts already saved)
  const [sendModalFreight, setSendModalFreight] = useState<UnifiedFreightRecord | null>(null);
  const [selectedExpedicaoAssignee, setSelectedExpedicaoAssignee] = useState<string>('FILA_DISPONIVEL');
  // Papel duplo: quem tem a página da Expedição liberada também aparece para receber o próprio frete
  const selfIsExpedicao = expedicaoOperators.some((op) => op.id === currentUser.id);
  const defaultExpedicaoAssignee = selfIsExpedicao ? currentUser.id : 'FILA_DISPONIVEL';
  const continueInExpedicao = useCallback((freightId?: string) => {
    if (!freightId) return;
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('rodovar:workspace-navigate', { detail: { section: 'fretes_expedicao', recordId: freightId } }));
    }, 900);
  }, []);
  const [sendingToExpedicao, setSendingToExpedicao] = useState(false);

  // Drag & Drop State
  const [draggedFreight, setDraggedFreight] = useState<UnifiedFreightRecord | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<CommercialFreightStatus | null>(null);

  // Comment & Attachment upload states in Detail Drawer
  const [newCommentText, setNewCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [attachmentCategory, setAttachmentCategory] =
    useState<UnifiedFreightAttachment['category']>('COMERCIAL');
  const [attachmentLabel, setAttachmentLabel] = useState('');

  // Transfer & Cancel Modals
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [driverPickerOpen, setDriverPickerOpen] = useState(false);
  const [transferTargetUserId, setTransferTargetUserId] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [confirmDeleteFreight, setConfirmDeleteFreight] = useState<UnifiedFreightRecord | null>(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [deletePasswordError, setDeletePasswordError] = useState<string | null>(null);
  const [deletingFreight, setDeletingFreight] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  useEffect(() => {
    setDeletePassword('');
    setDeletePasswordError(null);
  }, [confirmDeleteFreight?.id]);

  const showToast = useCallback(
    (
      msg: string,
      options?: { type?: PortalToastType; title?: string; durationMs?: number }
    ) => {
      emitPortalToast({
        type: options?.type,
        title: options?.title,
        message: msg,
        durationMs: options?.durationMs,
      });
      if (onToast) onToast(msg);
    },
    [onToast]
  );

  const reportErrorBanner = useCallback((msg: string) => {
    setErrorBanner(msg);
    emitPortalToast({
      type: 'error',
      title: 'Erro / Atenção',
      message: msg,
    });
  }, []);

  const reportFormError = useCallback((msg: string) => {
    setFormError(msg);
    emitPortalToast({
      type: 'error',
      title: 'Atenção',
      message: msg,
    });
  }, []);

  // Debounce search input (300ms)
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchRaw.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [searchRaw]);

  // Load operators once
  useEffect(() => {
    apiFetchFreightOperators().then((res) => {
      if (res.ok) {
        setComercialOperators(filterVisibleFreightOperators(res.comercialOperators));
        setExpedicaoOperators(filterVisibleFreightOperators(res.expedicaoOperators));
      }
    });
  }, []);

  const latestDataVersionRef = useRef<number | undefined>(undefined);
  const lastLocalSyncAtRef = useRef<number>(0);

  const notifyOtherModulesOfMutation = useCallback(
    (updatedFreight?: UnifiedFreightRecord | null) => {
      lastLocalSyncAtRef.current = Date.now();
      void invalidateFreightQueriesAfterMutation(currentUser.id, updatedFreight);
    },
    [currentUser.id]
  );

  // Load freights list & Kanban columns
  const fetchFreights = useCallback(
    async (resetCursor = true) => {
      setLoading(true);
      setErrorBanner(null);
      try {
        const res = await apiFetchFreightsList({
          area: 'COMERCIAL',
          scope,
          responsavelId: scope === 'EQUIPE' ? responsavelFilterId : undefined,
          search: debouncedSearch,
          periodo,
          situacao: situacaoFilter,
          origemComercial: origemComercialFilter !== 'TODAS' ? origemComercialFilter : undefined,
          modalidadeExecucao:
            modalidadeExecucaoFilter !== 'TODAS' ? modalidadeExecucaoFilter : undefined,
          cte: cteFilterRaw.trim() || undefined,
          includeCanceled,
          limit: 25,
          columnLimit,
          cursor: resetCursor ? undefined : nextCursorList || undefined,
        });
        if (!res.ok) {
          setErrorBanner(res.error || 'Erro ao carregar fretes do Comercial.');
        } else {
          if (resetCursor) {
            setItems(res.items || []);
          } else {
            setItems((prev) => [...prev, ...(res.items || [])]);
          }
          setHasMoreList(Boolean(res.hasMore));
          setNextCursorList(res.nextCursor || null);
          if (typeof res.dataVersion === 'number') {
            latestDataVersionRef.current = res.dataVersion;
          }
          if (res.comercialCounters) setComercialCounters(res.comercialCounters);
          if (res.kanbanColumns) setKanbanColumns(res.kanbanColumns);
        }
      } catch {
        setErrorBanner('Falha de comunicação com o servidor ao consultar fretes.');
      } finally {
        setLoading(false);
      }
    },
    [
      scope,
      responsavelFilterId,
      debouncedSearch,
      periodo,
      situacaoFilter,
      origemComercialFilter,
      modalidadeExecucaoFilter,
      cteFilterRaw,
      includeCanceled,
      columnLimit,
      nextCursorList,
    ]
  );

  useEffect(() => {
    fetchFreights(true);
  }, [
    scope,
    responsavelFilterId,
    debouncedSearch,
    periodo,
    situacaoFilter,
    origemComercialFilter,
    modalidadeExecucaoFilter,
    cteFilterRaw,
    includeCanceled,
    columnLimit,
  ]);

  useEffect(() => {
    const onFreightsUpdated = () => {
      if (Date.now() - lastLocalSyncAtRef.current < 800) return;
      void fetchFreights(true);
    };
    const runVersionCheck = () => {
      if (document.visibilityState !== 'visible' || actionBusy || formSubmitting || sendingToExpedicao) return;
      const knownVersion = latestDataVersionRef.current;
      if (knownVersion === undefined) return;
      void apiFetchFreightsList({
        area: 'COMERCIAL',
        scope,
        responsavelId: scope === 'EQUIPE' ? responsavelFilterId : undefined,
        checkOnly: true,
        sinceVersion: knownVersion,
      }).then((check) => {
        if (check.ok && check.unchanged === false) {
          void fetchFreights(true);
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
  }, [fetchFreights, scope, responsavelFilterId, actionBusy, formSubmitting, sendingToExpedicao]);

  // Open detail drawer when triggered by notification
  const loadFreightDetails = useCallback(async (freightId: string) => {
    setSelectedFreightId(freightId);
    setDetailLoading(true);
    try {
      const res = await apiFetchFreightDetails(freightId);
      if (res.ok && res.freight) {
        setDetailFreight(res.freight);
        setDetailAnexos(res.anexos || []);
        setDetailComentarios(res.comentarios || []);
        setDetailOcorrencias(res.ocorrencias || []);
        setDetailHistorico(res.historico || []);
      } else {
        setErrorBanner(res.error || 'Não foi possível abrir os detalhes deste frete.');
        setSelectedFreightId(null);
      }
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedFreightIdFromNotification) {
      loadFreightDetails(selectedFreightIdFromNotification);
      if (onClearSelectedNotificationFreight) {
        onClearSelectedNotificationFreight();
      }
    }
  }, [selectedFreightIdFromNotification, loadFreightDetails, onClearSelectedNotificationFreight]);

  useEffect(() => {
    const checkNewTrigger = () => {
      const params = new URLSearchParams(window.location.search);
      if (params.get('acao') === 'novo') {
        openCreateModal();
        params.delete('acao');
        const nextQuery = params.toString();
        window.history.replaceState(
          {},
          '',
          window.location.pathname + (nextQuery ? `?${nextQuery}` : '')
        );
      }
    };
    checkNewTrigger();
    const onNewEvent = () => openCreateModal();
    window.addEventListener('rodovar:new-freight', onNewEvent);
    return () => window.removeEventListener('rodovar:new-freight', onNewEvent);
  }, []);

  // Compute live preview of what Expedição will need to complete based on current formState
  const formPendingForExpedicao = useMemo(() => {
    const pending: string[] = [];
    if (!Number(formState.pesoKg) || Number(formState.pesoKg) <= 0) {
      pending.push('Peso da carga (kg)');
    }
    if (!formState.veiculoNecessario.trim()) {
      pending.push('Tipo de veículo necessário');
    }
    pending.push('Motorista, CPF, telefone, placas e videochamada');
    pending.push('Ordem de coleta e definição do Operador de Monitoramento');
    return pending;
  }, [formState.pesoKg, formState.veiculoNecessario]);

  const openCreateModal = () => {
    setEditingFreight(null);
    setFormError(null);
    setFormEditReason('');
    setShowImportedOpFields(false);
    setFormExpedicaoAssignee(defaultExpedicaoAssignee);
    const saved = loadFormDefaults(currentUser.id);
    const brands = getCachedCarrierGroups().filter((g) => g.ativo && !g.removida).map((g) => g.nome) as CarrierBrand[];
    const units: OperationalUnit[] = ['BA - Salvador', 'SP - Guarulhos'] as OperationalUnit[];
    const origins: FreightCommercialOrigin[] = ['CLIENTE_DIRETO', 'FRETEBRAS', 'CONTRATO', 'OUTRAS_ORIGENS'];
    const modalities: FreightExecutionModality[] = [
      'TRANSPORTADOR_TERCEIRIZADO',
      'FROTA_PROPRIA',
      'MOTORISTA_AUTONOMO',
      'VEICULO_CONTRATADO',
    ];
    const pick = <T extends string>(value: string | undefined, allowed: T[], fallback: T): T =>
      value && (allowed as string[]).includes(value) ? (value as T) : fallback;
    setFormState({
      empresaMarca: pick(saved.empresaMarca, brands, 'RODOVAR'),
      unidadeOperacional: pick(
        saved.unidadeOperacional,
        units,
        (currentUser.location || 'BA - Salvador') as OperationalUnit
      ),
      cliente: '',
      clienteCnpj: '',
      clienteContato: '',
      origemCidadeUf: '',
      enderecoColeta: '',
      multiStopColetas: [],
      destinoCidadeUf: '',
      enderecoEntrega: '',
      multiStopEntregas: [],
      instrucoesColetaEntrega: '',
      tipoCarga: '',
      pesoKg: '',
      volumes: '',
      veiculoNecessario: '',
      dataColetaIso: new Date().toISOString().slice(0, 10),
      janelaColetaInicio: '08:00',
      janelaColetaFim: '12:00',
      dataEntregaPrevistaIso: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      janelaEntregaInicio: '09:00',
      janelaEntregaFim: '17:00',
      valorCobradoReais: '',
      condicoesComerciais: saved.condicoesComerciais || 'Frete dedicado CIF. Seguro averbado.',
      condicoesOperacionais: '',
      observacoes: '',
      comercialScriptRef: '',
      motoristaNome: '',
      motoristaTelefone: '',
      motoristasSecundarios: [],
      emergenciaNome: '',
      emergenciaTelefone: '',
      valorContratadoReais: '',
      favorecidoPagamento: '',
      tipoChavePix: '',
      chavePix: '',
      bancoPagamento: '',
      condicoesPagamento: '',
      origemComercial: pick(saved.origemComercial, origins, 'CLIENTE_DIRETO'),
      modalidadeExecucao: pick(saved.modalidadeExecucao, modalities, 'TRANSPORTADOR_TERCEIRIZADO'),
      fretebrasAnuncioRef: '',
      fretebrasLinkOrigem: '',
      fretebrasDataContratacaoIso: new Date().toISOString().slice(0, 10),
    });
    setExtras(EMPTY_FREIGHT_EXTRAS);
    setIsFormOpen(true);
  };

  const openEditModal = (freight: UnifiedFreightRecord) => {
    setEditingFreight(freight);
    setFormError(null);
    setFormEditReason('');
    setFormExpedicaoAssignee(freight.expedicaoResponsavelId || 'FILA_DISPONIVEL');
    const hasOpFields = Boolean(
      freight.motoristaNome ||
        freight.motoristaTelefone ||
        freight.emergenciaNome ||
        freight.emergenciaTelefone ||
        freight.valorContratadoCentavos ||
        freight.favorecidoPagamento ||
        freight.chavePix ||
        freight.bancoPagamento ||
        freight.condicoesPagamento ||
        freight.comercialScriptRef
    );
    setShowImportedOpFields(hasOpFields);
    setFormState({
      empresaMarca: freight.empresaMarca,
      unidadeOperacional: freight.unidadeOperacional,
      cliente: freight.cliente,
      clienteCnpj: freight.clienteCnpj || '',
      clienteContato: freight.clienteContato || '',
      origemCidadeUf: freight.origemCidadeUf,
      enderecoColeta: freight.enderecoColeta,
      multiStopColetas: freight.multiStopColetas || [],
      destinoCidadeUf: freight.destinoCidadeUf,
      enderecoEntrega: freight.enderecoEntrega,
      multiStopEntregas: freight.multiStopEntregas || [],
      instrucoesColetaEntrega: freight.instrucoesColetaEntrega || '',
      tipoCarga: freight.tipoCarga,
      pesoKg: freight.pesoKg ? String(freight.pesoKg) : '',
      volumes: freight.volumes ? String(freight.volumes) : '',
      veiculoNecessario: freight.veiculoNecessario || '',
      dataColetaIso: freight.dataColetaIso,
      janelaColetaInicio: freight.janelaColetaInicio,
      janelaColetaFim: freight.janelaColetaFim,
      dataEntregaPrevistaIso: freight.dataEntregaPrevistaIso,
      janelaEntregaInicio: freight.janelaEntregaInicio,
      janelaEntregaFim: freight.janelaEntregaFim || '',
      valorCobradoReais: freight.valorCobradoClienteCentavos
        ? (freight.valorCobradoClienteCentavos / 100).toFixed(2).replace('.', ',')
        : '',
      condicoesComerciais: freight.condicoesComerciais,
      condicoesOperacionais: freight.condicoesOperacionais,
      observacoes: freight.observacoes || '',
      comercialScriptRef: freight.comercialScriptRef || '',
      motoristaNome: freight.motoristaNome || '',
      motoristaTelefone: freight.motoristaTelefone || '',
      motoristasSecundarios: freight.motoristasSecundarios || [],
      emergenciaNome: freight.emergenciaNome || '',
      emergenciaTelefone: freight.emergenciaTelefone || '',
      valorContratadoReais: freight.valorContratadoCentavos
        ? (freight.valorContratadoCentavos / 100).toFixed(2).replace('.', ',')
        : '',
      favorecidoPagamento: freight.favorecidoPagamento || '',
      tipoChavePix: freight.tipoChavePix || '',
      chavePix: freight.chavePix || '',
      bancoPagamento: freight.bancoPagamento || '',
      condicoesPagamento: freight.condicoesPagamento || '',
      origemComercial: freight.origemComercial || 'CLIENTE_DIRETO',
      modalidadeExecucao: freight.modalidadeExecucao || 'TRANSPORTADOR_TERCEIRIZADO',
      fretebrasAnuncioRef: freight.fretebrasInfo?.anuncioRef || '',
      fretebrasLinkOrigem: freight.fretebrasInfo?.linkOrigem || '',
      fretebrasDataContratacaoIso:
        freight.fretebrasInfo?.dataContratacaoIso || freight.dataColetaIso || new Date().toISOString().slice(0, 10),
    });
    setExtras(extrasFromFreight(freight));
    setIsFormOpen(true);
  };

  const handleSaveFreightForm = async (confirmAndSendToExpedicao: boolean) => {
    if (formSubmitting) return;
    setFormError(null);

    if (!formState.cliente.trim() || !formState.origemCidadeUf.trim() || !formState.destinoCidadeUf.trim()) {
      reportFormError('Preencha Cliente, Origem (Cidade/UF) e Destino (Cidade/UF).');
      return;
    }
    // Cadastro único: não deixa criar cliente repetido sem a pessoa escolher
    if (!editingFreight && customerCheck.result?.status === 'POSSIVEL_DUPLICADO') {
      reportFormError(`Este cliente parece já existir (${customerCheck.result.candidatos.map((c) => c.nome).join(', ')}). Toque em "É este" ou em "Não, é outro cliente" antes de salvar.`);
      return;
    }
    if (customerCheck.result?.status === 'DOC_INVALIDO') {
      reportFormError('O CPF/CNPJ do cliente está inválido. Corrija ou deixe em branco.');
      return;
    }

    const valorCobradoClienteCentavos = parseBrlInputToCentavos(formState.valorCobradoReais);

    if (confirmAndSendToExpedicao) {
      const missing: string[] = [];
      if (!formState.cliente.trim()) missing.push('Cliente');
      if (!formState.origemCidadeUf.trim() || !formState.destinoCidadeUf.trim())
        missing.push('Origem e Destino (Cidade/UF)');
      if (!formState.enderecoColeta.trim()) missing.push('Endereço de coleta');
      if (!formState.tipoCarga.trim()) missing.push('Material e informações da carga');
      if (!formState.dataColetaIso) missing.push('Data de coleta combinada');
      if (!valorCobradoClienteCentavos || valorCobradoClienteCentavos <= 0)
        missing.push('Valor fechado com o cliente');

      if (missing.length > 0) {
        reportFormError(
          `Para confirmar contratação e enviar à Expedição, informe os dados mínimos: ${missing.join(', ')}.`
        );
        return;
      }
    }

    setFormSubmitting(true);
    try {
      const expedicaoId =
        formExpedicaoAssignee === 'FILA_DISPONIVEL' ? null : formExpedicaoAssignee;

      if (editingFreight) {
        const res = await apiUpdateCommercialFreight(editingFreight.id, {
          baseRevision: editingFreight.revision,
          empresaMarca: formState.empresaMarca,
          unidadeOperacional: formState.unidadeOperacional,
          cliente: formState.cliente.trim(),
          clienteCnpj: formState.clienteCnpj.trim(),
          clienteContato: formState.clienteContato.trim(),
          origemCidadeUf: formState.origemCidadeUf.trim(),
          enderecoColeta: formState.enderecoColeta.trim(),
          multiStopColetas: formState.multiStopColetas,
          destinoCidadeUf: formState.destinoCidadeUf.trim(),
          enderecoEntrega: formState.enderecoEntrega.trim(),
          multiStopEntregas: formState.multiStopEntregas,
          ...extrasPayload(extras),
          instrucoesColetaEntrega: formState.instrucoesColetaEntrega.trim(),
          tipoCarga: formState.tipoCarga.trim(),
          pesoKg: Number(formState.pesoKg) || 0,
          volumes: Number(formState.volumes) || 0,
          veiculoNecessario: formState.veiculoNecessario.trim(),
          dataColetaIso: formState.dataColetaIso,
          janelaColetaInicio: formState.janelaColetaInicio,
          janelaColetaFim: formState.janelaColetaFim,
          // Na edição o Comercial não mexe na previsão de entrega (é da Expedição/Monitoramento)
          valorCobradoClienteCentavos,
          condicoesComerciais: formState.condicoesComerciais.trim(),
          condicoesOperacionais: formState.condicoesOperacionais.trim(),
          observacoes: formState.observacoes.trim(),
          comercialScriptRef: formState.comercialScriptRef.trim(),
          motoristaNome: formState.motoristaNome.trim(),
          motoristaTelefone: formState.motoristaTelefone.trim(),
          motoristasSecundarios: formState.motoristasSecundarios,
          emergenciaNome: formState.emergenciaNome.trim(),
          emergenciaTelefone: formState.emergenciaTelefone.trim(),
          valorContratadoCentavos: parseBrlInputToCentavos(formState.valorContratadoReais),
          favorecidoPagamento: formState.favorecidoPagamento.trim(),
          tipoChavePix: formState.tipoChavePix.trim(),
          chavePix: formState.chavePix.trim(),
          bancoPagamento: formState.bancoPagamento.trim(),
          condicoesPagamento: formState.condicoesPagamento.trim(),
          origemComercial: formState.origemComercial,
          modalidadeExecucao: formState.modalidadeExecucao,
          fretebrasInfo:
            formState.origemComercial === 'FRETEBRAS'
              ? {
                  anuncioRef: formState.fretebrasAnuncioRef.trim() || undefined,
                  linkOrigem: formState.fretebrasLinkOrigem.trim() || undefined,
                  dataContratacaoIso: formState.fretebrasDataContratacaoIso || undefined,
                  statusIntegracao: 'MANUAL',
                }
              : undefined,
          reason: formEditReason.trim() || undefined,
        });

        if (!res.ok || !res.freight) {
          reportFormError(res.error || 'Erro ao atualizar frete.');
          return;
        }
        rememberCurrentForm();

        if (confirmAndSendToExpedicao) {
          const transRes = await apiCommercialTransition(editingFreight.id, {
            baseRevision: res.freight.revision,
            targetStatus: 'AGUARDANDO_EXPEDICAO',
            expedicaoResponsavelId: expedicaoId,
            idempotencyKey: `send-${editingFreight.id}-${res.freight.revision}`,
          });
          if (!transRes.ok) {
            reportFormError(transRes.error || 'Frete salvo, mas houve erro ao enviar à Expedição.');
            return;
          }
          setIsFormOpen(false);
          showToast(
            `Contratação confirmada! Frete ${editingFreight.protocol} enviado à Expedição.`,
            { type: 'transfer', title: 'Enviado à Expedição' }
          );
        } else {
          setIsFormOpen(false);
          if (res.reconfirmationTriggered) {
            showToast(
              `Frete ${editingFreight.protocol} atualizado. O responsável atual foi notificado.`,
              { type: 'success', title: 'Concluído' }
            );
          } else {
            showToast(`Frete ${editingFreight.protocol} atualizado com sucesso.`, {
              type: 'success',
              title: 'Concluído',
            });
          }
        }

        await fetchFreights(true);
        notifyOtherModulesOfMutation(res.freight);
        if (selectedFreightId === editingFreight.id) {
          await loadFreightDetails(editingFreight.id);
        }
      } else {
        const idemKey = `create-${currentUser.id}-${Date.now()}`;
        const res = await apiCreateCommercialFreight({
          empresaMarca: formState.empresaMarca,
          unidadeOperacional: formState.unidadeOperacional,
          cliente: formState.cliente.trim(),
          clienteCnpj: formState.clienteCnpj.trim(),
          clienteContato: formState.clienteContato.trim(),
          origemCidadeUf: formState.origemCidadeUf.trim(),
          enderecoColeta: formState.enderecoColeta.trim(),
          multiStopColetas: formState.multiStopColetas,
          destinoCidadeUf: formState.destinoCidadeUf.trim(),
          enderecoEntrega: formState.enderecoEntrega.trim(),
          multiStopEntregas: formState.multiStopEntregas,
          ...extrasPayload(extras),
          instrucoesColetaEntrega: formState.instrucoesColetaEntrega.trim(),
          tipoCarga: formState.tipoCarga.trim(),
          pesoKg: Number(formState.pesoKg) || 0,
          volumes: Number(formState.volumes) || 0,
          veiculoNecessario: formState.veiculoNecessario.trim(),
          dataColetaIso: formState.dataColetaIso,
          janelaColetaInicio: formState.janelaColetaInicio,
          janelaColetaFim: formState.janelaColetaFim,
          // Previsão de entrega é definida pela Expedição/Monitoramento (fica a data da coleta até lá)
          dataEntregaPrevistaIso: formState.dataColetaIso,
          janelaEntregaInicio: formState.janelaEntregaInicio,
          janelaEntregaFim: formState.janelaEntregaFim,
          valorCobradoClienteCentavos,
          valorContratadoCentavos: parseBrlInputToCentavos(formState.valorContratadoReais),
          condicoesComerciais: formState.condicoesComerciais.trim(),
          condicoesOperacionais: formState.condicoesOperacionais.trim(),
          observacoes: formState.observacoes.trim(),
          comercialScriptRef: formState.comercialScriptRef.trim(),
          motoristaNome: formState.motoristaNome.trim(),
          motoristaTelefone: formState.motoristaTelefone.trim(),
          motoristasSecundarios: formState.motoristasSecundarios,
          emergenciaNome: formState.emergenciaNome.trim(),
          emergenciaTelefone: formState.emergenciaTelefone.trim(),
          favorecidoPagamento: formState.favorecidoPagamento.trim(),
          tipoChavePix: formState.tipoChavePix.trim(),
          chavePix: formState.chavePix.trim(),
          bancoPagamento: formState.bancoPagamento.trim(),
          condicoesPagamento: formState.condicoesPagamento.trim(),
          origemComercial: formState.origemComercial,
          modalidadeExecucao: formState.modalidadeExecucao,
          fretebrasInfo:
            formState.origemComercial === 'FRETEBRAS'
              ? {
                  anuncioRef: formState.fretebrasAnuncioRef.trim() || undefined,
                  linkOrigem: formState.fretebrasLinkOrigem.trim() || undefined,
                  dataContratacaoIso: formState.fretebrasDataContratacaoIso || undefined,
                  statusIntegracao: 'MANUAL',
                }
              : undefined,
          confirmAndSendToExpedicao,
          expedicaoResponsavelId: confirmAndSendToExpedicao ? expedicaoId : null,
          idempotencyKey: idemKey,
        });

        if (!res.ok) {
          reportFormError(res.error || 'Erro ao registrar novo frete.');
          return;
        }
        rememberCurrentForm();
        setIsFormOpen(false);
        const sentToSelf = confirmAndSendToExpedicao && expedicaoId === currentUser.id;
        showToast(
          sentToSelf
            ? `Frete ${res.freight?.protocol || ''} contratado e atribuído a você na Expedição. Abrindo a Expedição para continuar…`
            : confirmAndSendToExpedicao
            ? `Frete ${res.freight?.protocol || ''} contratado e enviado à Expedição!`
            : `Rascunho do frete ${res.freight?.protocol || ''} salvo em "Em negociação".`,
          {
            type: confirmAndSendToExpedicao ? 'transfer' : 'success',
            title: confirmAndSendToExpedicao ? 'Enviado à Expedição' : 'Concluído',
          }
        );
        await fetchFreights(true);
        notifyOtherModulesOfMutation(res.freight);
        if (sentToSelf) continueInExpedicao(res.freight?.id);
      }
    } finally {
      setFormSubmitting(false);
    }
  };

  // Handle Commercial stage transitions (Button or Drag-and-Drop)
  const handleCommercialStageChange = async (
    freight: UnifiedFreightRecord,
    targetStatus: CommercialFreightStatus
  ) => {
    if (freight.situacaoComercial === targetStatus) return;

    // Commercial tracks progress of its freights, but does not execute monitoring stages
    if (
      targetStatus === 'EM_MONITORAMENTO' ||
      targetStatus === 'EM_TRANSPORTE' ||
      targetStatus === 'CONCLUIDO' ||
      targetStatus === 'FINALIZADO'
    ) {
      reportErrorBanner(
        'O Comercial acompanha o progresso dos seus fretes, mas as etapas "Em monitoramento" e "Concluídos" são atualizadas exclusivamente pela Expedição e pelo Operador de Monitoramento.'
      );
      return;
    }

    if (
      targetStatus === 'AGUARDANDO_EXPEDICAO' ||
      targetStatus === 'NA_EXPEDICAO' ||
      targetStatus === 'CONTRATADO'
    ) {
      setSendModalFreight(freight);
      setSelectedExpedicaoAssignee(freight.expedicaoResponsavelId || defaultExpedicaoAssignee);
      return;
    }

    setActionBusy(true);
    setErrorBanner(null);
    try {
      const res = await apiCommercialTransition(freight.id, {
        baseRevision: freight.revision,
        targetStatus,
        idempotencyKey: `trans-${freight.id}-${freight.revision}-${targetStatus}`,
      });
      if (!res.ok) {
        reportErrorBanner(res.error || 'Não foi possível alterar a etapa comercial.');
      } else {
        showToast(`Frete ${freight.protocol} atualizado.`, {
          type: 'success',
          title: 'Concluído',
        });
        await fetchFreights(true);
        notifyOtherModulesOfMutation(res.freight);
        if (selectedFreightId === freight.id) {
          await loadFreightDetails(freight.id);
        }
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmSendToExpedicao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendModalFreight || sendingToExpedicao) return;
    setSendingToExpedicao(true);
    setErrorBanner(null);
    try {
      const expedicaoId =
        selectedExpedicaoAssignee === 'FILA_DISPONIVEL' ? null : selectedExpedicaoAssignee;
      const res = await apiCommercialTransition(sendModalFreight.id, {
        baseRevision: sendModalFreight.revision,
        targetStatus: 'AGUARDANDO_EXPEDICAO',
        expedicaoResponsavelId: expedicaoId,
        idempotencyKey: `send-exp-${sendModalFreight.id}-${sendModalFreight.revision}`,
      });
      if (!res.ok) {
        reportErrorBanner(res.error || 'Erro ao enviar frete para a Expedição.');
      } else {
        const sentToSelf = expedicaoId === currentUser.id;
        showToast(
          sentToSelf
            ? `Contratação confirmada! Frete ${sendModalFreight.protocol} atribuído a você na Expedição. Abrindo a Expedição para continuar…`
            : `Contratação confirmada! Frete ${sendModalFreight.protocol} enviado à Expedição (${
                expedicaoId ? res.freight?.expedicaoResponsavelNome : 'Fila disponível do setor'
              }).`,
          { type: 'transfer', title: 'Enviado à Expedição' }
        );
        setSendModalFreight(null);
        if (sentToSelf) continueInExpedicao(sendModalFreight.id);
        await fetchFreights(true);
        notifyOtherModulesOfMutation(res.freight);
        if (selectedFreightId === sendModalFreight.id) {
          await loadFreightDetails(sendModalFreight.id);
        }
      }
    } finally {
      setSendingToExpedicao(false);
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailFreight || !newCommentText.trim() || postingComment) return;
    setPostingComment(true);
    try {
      const res = await apiAddFreightComment(
        detailFreight.id,
        newCommentText.trim(),
        `comment-${detailFreight.id}-${Date.now()}`
      );
      if (res.ok) {
        setNewCommentText('');
        await loadFreightDetails(detailFreight.id);
        await fetchFreights(true);
        notifyOtherModulesOfMutation(detailFreight);
      } else {
        reportErrorBanner(res.error || 'Erro ao publicar comentário.');
      }
    } finally {
      setPostingComment(false);
    }
  };

  const handleAttachmentFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !detailFreight) return;
    e.target.value = '';

    if (file.size > 5 * 1024 * 1024) {
      reportErrorBanner('O arquivo excede o tamanho máximo de 5 MB.');
      return;
    }

    setUploadingAttachment(true);
    setErrorBanner(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Falha ao ler arquivo'));
        reader.readAsDataURL(file);
      });

      const res = await apiUploadFreightAttachment(detailFreight.id, {
        fileName: file.name,
        label: attachmentLabel.trim() || file.name,
        category: attachmentCategory,
        dataUrl,
      });

      if (!res.ok) {
        reportErrorBanner(res.error || 'Falha ao enviar anexo.');
      } else {
        setAttachmentLabel('');
        showToast(`Documento "${file.name}" anexado ao frete ${detailFreight.protocol}.`, {
          type: 'success',
          title: 'Concluído',
        });
        await loadFreightDetails(detailFreight.id);
        await fetchFreights(true);
        notifyOtherModulesOfMutation(detailFreight);
      }
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailFreight || !transferTargetUserId || !transferReason.trim() || actionBusy) return;
    setActionBusy(true);
    try {
      const res = await apiTransferFreightResponsibility(detailFreight.id, {
        baseRevision: detailFreight.revision,
        sector: 'COMERCIAL',
        newResponsibleId: transferTargetUserId,
        reason: transferReason.trim(),
      });
      if (!res.ok) {
        reportErrorBanner(res.error || 'Erro ao transferir responsabilidade.');
      } else {
        showToast(`Responsabilidade comercial do frete ${detailFreight.protocol} transferida.`, {
          type: 'transfer',
          title: 'Transferido',
        });
        setTransferModalOpen(false);
        setTransferReason('');
        await fetchFreights(true);
        notifyOtherModulesOfMutation(res.freight);
        await loadFreightDetails(detailFreight.id);
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailFreight || !cancelReason.trim() || actionBusy) return;
    setActionBusy(true);
    try {
      const res = await apiCancelFreight(detailFreight.id, {
        baseRevision: detailFreight.revision,
        reason: cancelReason.trim(),
      });
      if (!res.ok) {
        reportErrorBanner(res.error || 'Erro ao cancelar frete.');
      } else {
        showToast(`Frete ${detailFreight.protocol} cancelado com registro no histórico.`, {
          type: 'success',
          title: 'Cancelado',
        });
        setCancelModalOpen(false);
        setCancelReason('');
        await fetchFreights(true);
        notifyOtherModulesOfMutation(res.freight);
        await loadFreightDetails(detailFreight.id);
      }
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
    setDeletePasswordError(null);
    try {
      const target = confirmDeleteFreight;
      const res = await apiDeleteFreight(target.id, deletePassword);
      if (!res.ok) {
        const msg = res.error || 'Não foi possível excluir o frete.';
        setDeletePasswordError(msg);
        reportErrorBanner(msg);
        return;
      }
      showToast(`Frete ${target.protocol} excluído permanentemente.`, {
        type: 'success',
        title: 'Frete Excluído',
      });
      setConfirmDeleteFreight(null);
      setDeletePassword('');
      setDeletePasswordError(null);
      if (selectedFreightId === target.id) {
        setSelectedFreightId(null);
        setDetailFreight(null);
      }
      await fetchFreights(true);
      notifyOtherModulesOfMutation(null);
    } finally {
      setDeletingFreight(false);
    }
  };

  const renderCardStatusPill = (f: UnifiedFreightRecord) => {
    if (f.situacaoComercial === 'CANCELADO') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-red-100 text-red-700">
          <span className="w-2 h-2 rounded-full bg-red-600" />
          Cancelado
        </span>
      );
    }
    if (f.devolvidoParaCorrecao) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-red-100 text-red-800">
          <span className="w-2 h-2 rounded-full bg-red-600" />
          Devolvido p/ correção
        </span>
      );
    }
    if (f.situacaoComercial === 'EM_NEGOCIACAO') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-100 text-slate-700">
          <span className="w-2 h-2 rounded-full bg-slate-400" />
          Em negociação (Rascunho)
        </span>
      );
    }
    if (
      f.situacaoComercial === 'AGUARDANDO_EXPEDICAO' ||
      f.situacaoComercial === 'NA_EXPEDICAO' ||
      f.situacaoComercial === 'CONTRATADO'
    ) {
      const subLabel =
        f.situacaoOperacional === 'DISPONIVEL_FILA'
          ? 'Fila da Expedição'
          : f.situacaoOperacional === 'RECEBIDO'
          ? 'Recebido na Expedição'
          : 'Em preparação na Expedição';
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-amber-100/90 text-amber-900">
          <span className="w-2 h-2 rounded-full bg-amber-500" />
          {subLabel}
        </span>
      );
    }
    if (f.situacaoComercial === 'EM_MONITORAMENTO' || f.situacaoComercial === 'EM_TRANSPORTE') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-sky-100/80 text-sky-800">
          <span className="w-2 h-2 rounded-full bg-sky-500" />
          {formatSituacaoMonitoramentoLabel(f.situacaoMonitoramento)}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-100 text-emerald-800">
        <span className="w-2 h-2 rounded-full bg-emerald-600" />
        Concluído
      </span>
    );
  };

  return (
    <div className="min-h-full bg-[#F3F5F7] text-slate-900 p-4 md:p-6 lg:p-8">
      {/* TOP HEADER BANNER */}
      <div
        className="rv-hero relative overflow-hidden rounded-2xl p-5 mb-6 text-white shadow-md border border-white/10 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
        style={{
          background: "linear-gradient(90deg, #061019 0%, rgba(6,16,25,0.92) 38%, rgba(6,16,25,0.48) 72%, rgba(6,16,25,0.12) 100%), url('/assets/banner-rodovar-conecta-highway.png') center right / cover no-repeat #101a24"
        }}
      >
        <div className="relative z-10">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white">
              Meus Fretes — Comercial
            </h1><DriverLookupButton onOpen={() => setDriverPickerOpen(true)} />
            <DriverPickerModal
              open={driverPickerOpen}
              userId={currentUser.id}
              freights={items}
              onClose={() => setDriverPickerOpen(false)}
              onPick={(d) => {
                setDriverPickerOpen(false);
                openCreateModal();
                setFormState((s) => ({
                  ...s,
                  motoristaNome: d.nome || '',
                  motoristaTelefone: d.telefone || '',
                  emergenciaNome: d.emergenciaNome || '',
                  emergenciaTelefone: d.emergenciaTelefone || '',
                  favorecidoPagamento: d.favorecidoPagamento || s.favorecidoPagamento,
                  tipoChavePix: d.tipoChavePix || s.tipoChavePix,
                  chavePix: d.chavePix || s.chavePix,
                  bancoPagamento: d.bancoPagamento || s.bancoPagamento,
                }));
                setShowImportedOpFields(true);
                if (d.nome) showToast(`Dados de ${d.nome.split(' ')[0]} preenchidos. Complete o restante do frete.`);
              }}
            />
            {canAlsoAccessExpedicao && onSwitchToExpedicao && (
              <button
                type="button"
                onClick={onSwitchToExpedicao}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold bg-[#FFD400] text-slate-950 hover:bg-[#ffe033] transition-colors cursor-pointer"
                title="Alternar para sua fila operacional na Expedição"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                Ir para Expedição
              </button>
            )}
          </div>
          <p className="rv-hero-desc text-sm text-gray-200 mt-1">
            Contratação com o cliente, encaminhamento à Expedição e acompanhamento da operação
          </p>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-3">
          {/* User Identity Pill */}
          <div className="rv-hero-user inline-flex items-center gap-2.5 bg-white border border-slate-200/80 rounded-full px-3.5 py-1.5 shadow-2xs">
            <div className="w-7 h-7 rounded-full bg-[#FFF3B0] text-slate-900 font-bold text-xs flex items-center justify-center">
              {getInitials(currentUser.name)}
            </div>
            <div className="text-xs">
              <span className="font-semibold text-slate-900">{currentUser.name.split(' ')[0]}</span>
              <span className="text-slate-400 mx-1">•</span>
              <span className="text-slate-600">Comercial</span>
            </div>
          </div>


          {/* Primary Action: + Novo frete */}
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#FFD400] hover:bg-[#F2C900] text-slate-950 font-semibold text-sm shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            Novo frete
          </button>
        </div>
      </div>

      {/* ERROR / FEEDBACK BANNER */}
      {errorBanner && (
        <div className="mb-5 p-4 rounded-xl bg-red-50 border border-red-200 flex items-start justify-between gap-3 text-red-900 text-sm">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <span>{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-red-500 hover:text-red-800 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 4 KPI SUMMARY CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        {KANBAN_COLUMNS.map((col) => {
          const isSelected = situacaoFilter === col.key;
          const count = comercialCounters[col.key] || 0;
          return (
            <button
              key={col.key}
              type="button"
              onClick={() =>
                setSituacaoFilter((prev) => (prev === col.key ? 'TODAS' : col.key))
              }
              className={`flex items-center gap-3 px-4 py-3.5 rounded-xl bg-white border text-left transition-all cursor-pointer ${
                isSelected
                  ? 'border-slate-900 ring-2 ring-slate-900/10 shadow-xs'
                  : 'border-slate-200/90 hover:border-slate-300'
              }`}
            >
              <span className="text-2xl font-bold text-slate-900 tabular-nums">{count}</span>
              <span className={`w-3 h-3 rounded-full shrink-0 ${col.dotColor}`} />
              <span className="text-xs sm:text-sm font-medium text-slate-700 leading-tight line-clamp-2 sm:truncate">{col.title}</span>
            </button>
          );
        })}
      </div>

      {/* FILTER & VIEW MODE TOOLBAR */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-6">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          {/* Search Input */}
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchRaw}
              onChange={(e) => setSearchRaw(e.target.value)}
              placeholder="Buscar cliente, rota ou protocolo (#0842)"
              className="w-full pl-10 pr-8 py-2.5 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
            />
            {searchRaw && (
              <button
                type="button"
                onClick={() => setSearchRaw('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Scope Dropdown: Meus fretes vs Equipe */}
          <select
            value={scope}
            onChange={(e) => {
              const val = e.target.value as 'MEUS' | 'EQUIPE';
              setScope(val);
              if (val === 'MEUS') setResponsavelFilterId('TODOS');
            }}
            className="px-3.5 py-2.5 bg-white border border-slate-200 rounded-lg text-sm font-medium text-slate-700 focus:outline-none focus:border-slate-900"
          >
            <option value="MEUS">Meus fretes</option>
            {canViewTeam && <option value="EQUIPE">Fretes da equipe</option>}
          </select>

          {/* Period Dropdown */}
          <div className="relative">
            <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={periodo}
              onChange={(e) => setPeriodo(e.target.value as 'TODOS' | 'HOJE' | 'ATRASADOS')}
              className="pl-9 pr-8 py-2.5 bg-white border border-slate-200 rounded-lg text-sm font-medium text-slate-700 focus:outline-none focus:border-slate-900"
            >
              <option value="TODOS">Período: Todos</option>
              <option value="HOJE">Coletas de hoje</option>
              <option value="ATRASADOS">Com pendência / alerta</option>
            </select>
          </div>

          {/* Responsible Dropdown */}
          <div className="relative">
            <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={scope === 'EQUIPE' && canViewTeam ? responsavelFilterId : currentUser.id}
              disabled={!canViewTeam || scope !== 'EQUIPE'}
              onChange={(e) => setResponsavelFilterId(e.target.value)}
              className="pl-9 pr-8 py-2.5 bg-white border border-slate-200 rounded-lg text-sm font-medium text-slate-700 disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:border-slate-900"
            >
              {canViewTeam && scope === 'EQUIPE' ? (
                <>
                  <option value="TODOS">Responsável: Todos</option>
                  {comercialOperators.map((op) => (
                    <option key={op.id} value={op.id}>
                      {op.name}
                    </option>
                  ))}
                </>
              ) : (
                <option value={currentUser.id}>
                  {currentUser.accessLevel === 'ADMINISTRADOR'
                    ? 'Responsável: Minha fila'
                    : `Responsável: ${currentUser.name.split(' ')[0]}`}
                </option>
              )}
            </select>
          </div>

          {/* Origem Comercial Filter */}
          <select
            value={origemComercialFilter}
            onChange={(e) =>
              setOrigemComercialFilter(e.target.value as 'TODAS' | FreightCommercialOrigin)
            }
            className="px-3 py-2.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 focus:outline-none focus:border-slate-900"
          >
            <option value="TODAS">Origem: Todas</option>
            <option value="FRETEBRAS">FreteBras</option>
            <option value="CLIENTE_DIRETO">Cliente Direto</option>
            <option value="CONTRATO">Contrato</option>
            <option value="OUTRAS_ORIGENS">Outras Origens</option>
          </select>

          {/* Modalidade de Execução Filter */}
          <select
            value={modalidadeExecucaoFilter}
            onChange={(e) =>
              setModalidadeExecucaoFilter(e.target.value as 'TODAS' | FreightExecutionModality)
            }
            className="px-3 py-2.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 focus:outline-none focus:border-slate-900"
          >
            <option value="TODAS">Execução: Todas</option>
            <option value="FROTA_PROPRIA">Frota Própria Rodovar</option>
            <option value="TRANSPORTADOR_TERCEIRIZADO">Transportador Terceirizado</option>
            <option value="MOTORISTA_AUTONOMO">Motorista Autônomo</option>
            <option value="VEICULO_CONTRATADO">Veículo Contratado</option>
          </select>

          {/* CT-e Number Filter */}
          <input
            type="search"
            name="filtro-cte"
            autoComplete="off"
            data-lpignore="true"
            data-1p-ignore
            value={cteFilterRaw}
            onChange={(e) => setCteFilterRaw(e.target.value)}
            placeholder="Filtrar CT-e / Chave"
            className="w-40 px-3 py-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
          />

          {/* Toggle canceled filter (Requirement 5: auto switches to LISTA and back) */}
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeCanceled}
              onChange={(e) => handleToggleIncludeCanceled(e.target.checked)}
              className="rounded border-slate-300 text-slate-900 focus:ring-0"
            />
            Mostrar cancelados ({comercialCounters.CANCELADO || 0})
          </label>
        </div>

        {/* Quadro | Lista Switcher */}
        <div className="inline-flex items-center bg-white border border-slate-200 rounded-lg p-1 self-start lg:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('QUADRO')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-sm font-semibold transition-colors cursor-pointer ${
              viewMode === 'QUADRO'
                ? 'bg-[#FFD400] text-slate-950 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
            Quadro
          </button>
          <button
            type="button"
            onClick={() => setViewMode('LISTA')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-sm font-semibold transition-colors cursor-pointer ${
              viewMode === 'LISTA'
                ? 'bg-[#FFD400] text-slate-950 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ListIcon className="w-4 h-4" />
            Lista
          </button>
        </div>
      </div>

      {/* KANBAN BOARD VIEW (4 COLUMNS: Em negociação -> Aguardando Expedição -> Em monitoramento -> Concluídos) */}
      {viewMode === 'QUADRO' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {KANBAN_COLUMNS.map((col) => {
            const colData = kanbanColumns[col.key] || {
              items: [],
              total: 0,
              hasMore: false,
              nextCursor: null,
            };
            const isDropTarget = dragOverColumn === col.key;

            return (
              <div
                key={col.key}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverColumn !== col.key) setDragOverColumn(col.key);
                }}
                onDragLeave={() => setDragOverColumn(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverColumn(null);
                  if (draggedFreight) {
                    handleCommercialStageChange(draggedFreight, col.key);
                    setDraggedFreight(null);
                  }
                }}
                className={`bg-[#EBEEF2]/80 rounded-xl ${col.topBarColor} p-3 flex flex-col gap-3 min-h-[540px] transition-colors ${
                  isDropTarget ? 'ring-2 ring-slate-900 bg-slate-200/70' : ''
                }`}
              >
                {/* Column Header */}
                <div className="flex items-center justify-between px-1 pt-0.5">
                  <div className="flex items-center gap-2">
                    <span className={`w-3 h-3 rounded-full ${col.dotColor}`} />
                    <h2 className="font-bold text-sm text-slate-900">{col.title}</h2>
                    <span className="text-sm font-medium text-slate-500 tabular-nums">
                      {colData.total}
                    </span>
                  </div>
                </div>

                {/* Cards Stack */}
                <div className="flex flex-col gap-3">
                  {colData.items.length === 0 ? (
                    <div className="bg-white/60 border border-dashed border-slate-300 rounded-xl p-6 text-center text-xs text-slate-400">
                      Nenhum frete nesta etapa
                    </div>
                  ) : (
                    colData.items.map((f) => {
                      const canDrag =
                        f.situacaoComercial === 'EM_NEGOCIACAO' ||
                        f.situacaoComercial === 'CONTRATADO';

                      return (
                        <div
                          key={f.id}
                          draggable={canDrag}
                          onDragStart={() => setDraggedFreight(f)}
                          onDragEnd={() => {
                            setDraggedFreight(null);
                            setDragOverColumn(null);
                          }}
                          onClick={() => loadFreightDetails(f.id)}
                          className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs hover:shadow-md hover:border-slate-300 transition-all cursor-pointer select-none flex flex-col gap-2.5"
                        >
                          {/* Top Row: Protocol & Pickup Date */}
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-base text-slate-900 tracking-tight">
                              {f.protocol}<ViagemBadge protocolo={f.viagemProtocolo} ordem={f.viagemOrdem} /><UnitUnavailableBadge unit={f.unidadeOperacional} compact className="ml-1" />
                            </span>
                            <span className="text-xs text-slate-400 tabular-nums">
                              {formatFullDatePtBr(f.dataColetaIso)}
                            </span>
                          </div>

                          {f.divergenciaMercadoria && <DivergenciaMercadoriaAlert divergencia={f.divergenciaMercadoria} compact />}
                          {/* Client Name */}
                          <div className="font-bold text-sm text-slate-900 leading-snug">
                            {f.cliente}
                          </div>

                          {/* 2027 Classification Badges: Origem Comercial + Modalidade + CT-e */}
                          <div className="flex flex-wrap items-center gap-1">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                COMMERCIAL_ORIGIN_LABELS[f.origemComercial || 'CLIENTE_DIRETO'].badgeClass
                              }`}
                            >
                              {COMMERCIAL_ORIGIN_LABELS[f.origemComercial || 'CLIENTE_DIRETO'].short}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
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
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                CT-e {f.cteControle.numero}
                              </span>
                            )}
                          </div>

                          {/* Route */}
                          <div className="flex items-center gap-1.5 text-xs text-slate-600">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">
                              {f.origemCidadeUf.replace(' - BA', '').replace(' - SP', '').replace(' - PE', '')}{' '}
                              <span className="text-slate-400">→</span>{' '}
                              {f.destinoCidadeUf.replace(' - BA', '').replace(' - SP', '').replace(' - PE', '')}
                            </span>
                          </div>

                          {/* Pickup Date & Window */}
                          <div className="flex items-center gap-1.5 text-xs text-slate-500">
                            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>
                              Coleta {formatShortDate(f.dataColetaIso)} • {f.janelaColetaInicio}
                            </span>
                          </div>

                          {/* Pending fields for Expedição indicator */}
                          {f.camposPendentesExpedicao &&
                            f.camposPendentesExpedicao.length > 0 &&
                            (f.situacaoComercial === 'EM_NEGOCIACAO' ||
                              f.situacaoComercial === 'AGUARDANDO_EXPEDICAO') && (
                              <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                                <span className="font-semibold text-slate-800">
                                  Para Expedição completar:
                                </span>{' '}
                                {f.camposPendentesExpedicao.slice(0, 2).join(', ')}
                                {f.camposPendentesExpedicao.length > 2
                                  ? ` (+${f.camposPendentesExpedicao.length - 2})`
                                  : ''}
                              </div>
                            )}

                          {/* Alert Banner if returned for correction or pending reconfirmation */}
                          {(f.devolvidoParaCorrecao ||
                            f.requerReconfirmacaoOperacional ||
                            f.ocorrenciasAbertasCount > 0) && (
                            <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-medium text-amber-900 flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span className="truncate">
                                {f.pendenciaPrincipal || 'Atenção operacional'}
                              </span>
                            </div>
                          )}

                          {/* Divider + Responsible Row */}
                          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-7 h-7 rounded-full bg-[#FFF3B0] text-slate-900 font-bold text-[11px] flex items-center justify-center shrink-0">
                                {getInitials(f.comercialResponsavelNome)}
                              </div>
                              <div className="leading-tight min-w-0">
                                <div className="text-[10px] text-slate-400">Comercial</div>
                                <div className="text-xs font-semibold text-slate-800 truncate">
                                  {f.comercialResponsavelNome.split(' ')[0]}
                                </div>
                              </div>
                            </div>

                            {f.valorCobradoClienteCentavos !== undefined && (
                              <div className="text-right">
                                <div className="text-[10px] text-slate-400">Valor Cliente</div>
                                <div className="text-xs font-bold text-slate-900 tabular-nums">
                                  {formatCentavosToBrl(f.valorCobradoClienteCentavos)}
                                </div>
                                <MarginAlertBadge
                                  cobrado={f.valorCobradoClienteCentavos}
                                  contratado={f.valorContratadoCentavos}
                                />
                              </div>
                            )}
                          </div>

                          {/* Bottom Status Pill + Counters */}
                          <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                            {renderCardStatusPill(f)}

                            <div className="flex items-center gap-2.5 text-xs text-slate-500 ml-auto">
                              <span
                                className="inline-flex items-center gap-1"
                                title="Documentos anexados"
                              >
                                <FileText className="w-3.5 h-3.5 text-slate-400" />
                                {f.anexosCount}
                              </span>
                              <span
                                className="inline-flex items-center gap-1"
                                title="Verificações da Expedição"
                              >
                                <CheckSquare className="w-3.5 h-3.5 text-slate-400" />
                                {f.checklistConcluidosCount}/5
                              </span>
                            </div>
                          </div>

                          {/* Action Buttons on Card */}
                          <div
                            className="pt-2 border-t border-slate-100 flex items-center gap-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {(f.situacaoComercial === 'EM_NEGOCIACAO' ||
                              f.situacaoComercial === 'CONTRATADO') && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleCommercialStageChange(f, 'AGUARDANDO_EXPEDICAO')
                                }
                                className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#FFD400] hover:bg-[#F2C900] text-slate-950 font-bold text-xs flex items-center justify-center gap-1 transition-colors cursor-pointer"
                              >
                                <Send className="w-3.5 h-3.5" />
                                {f.devolvidoParaCorrecao
                                  ? 'Reenviar à Expedição'
                                  : 'Confirmar e enviar à Expedição'}
                              </button>
                            )}
                            <ShareTrackingButton compact freightId={f.id} protocol={f.protocol} cliente={f.clienteNomeFantasia || f.cliente} destino={f.destinoCidadeUf} className="p-1.5 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 text-xs cursor-pointer" />
                            <DriverGpsButton compact freightId={f.id} protocol={f.protocol} className="p-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs cursor-pointer" />
                            <button
                              type="button"
                              onClick={() => openEditModal(f)}
                              className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 text-xs cursor-pointer"
                              title="Editar dados comerciais"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {canDeleteFreight(currentUser, f) && (<button
                              type="button"
                              onClick={() => setConfirmDeleteFreight(f)}
                              className="p-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs cursor-pointer"
                              title="Excluir frete permanentemente"
                              aria-label={`Excluir frete ${f.protocol}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>)}
                          </div>
                        </div>
                      );
                    })
                  )}

                  {colData.hasMore && (
                    <button
                      type="button"
                      onClick={() => setColumnLimit((prev) => prev + 8)}
                      className="w-full py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                    >
                      Carregar mais ({colData.total - colData.items.length} restantes)
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* LIST VIEW MODE */
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3.5 px-4">Frete</th>
                  <th className="py-3.5 px-4">Cliente e rota</th>
                  <th className="py-3.5 px-4">Coleta</th>
                  <th className="py-3.5 px-4">Valor Cliente</th>
                  <th className="py-3.5 px-4">Comercial</th>
                  <th className="py-3.5 px-4">Expedição / Monitoramento</th>
                  <th className="py-3.5 px-4">Situação</th>
                  <th className="py-3.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 text-sm">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-400">
                      Nenhum frete encontrado para os filtros selecionados.
                    </td>
                  </tr>
                ) : (
                  items.map((f) => (
                    <tr
                      key={f.id}
                      onClick={() => loadFreightDetails(f.id)}
                      className="hover:bg-slate-50/90 cursor-pointer transition-colors"
                    >
                      <td className="py-3.5 px-4 font-bold text-slate-900">{f.protocol}<ViagemBadge protocolo={f.viagemProtocolo} ordem={f.viagemOrdem} /><UnitUnavailableBadge unit={f.unidadeOperacional} compact className="ml-1" /></td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{f.cliente}</div>
                        <div className="text-xs text-slate-500">
                          {f.origemCidadeUf} → {f.destinoCidadeUf}
                        </div>
                        <div className="flex flex-wrap items-center gap-1 mt-1">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                              COMMERCIAL_ORIGIN_LABELS[f.origemComercial || 'CLIENTE_DIRETO'].badgeClass
                            }`}
                          >
                            {COMMERCIAL_ORIGIN_LABELS[f.origemComercial || 'CLIENTE_DIRETO'].short}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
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
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              CT-e {f.cteControle.numero}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-700">
                        <div className="font-semibold">{formatFullDatePtBr(f.dataColetaIso)}</div>
                        <div className="text-slate-400">{f.janelaColetaInicio}</div>
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-900 tabular-nums">
                        {f.valorCobradoClienteCentavos !== undefined
                          ? formatCentavosToBrl(f.valorCobradoClienteCentavos)
                          : '—'}
                        <div>
                          <MarginAlertBadge
                            cobrado={f.valorCobradoClienteCentavos}
                            contratado={f.valorContratadoCentavos}
                          />
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium text-slate-700">
                        {f.comercialResponsavelNome}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600">
                        <div>Exp: {f.expedicaoResponsavelNome || 'Fila disponível'}</div>
                        {f.monitoramentoResponsavelNome && (
                          <div className="text-slate-500">
                            Mon: {f.monitoramentoResponsavelNome}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">{renderCardStatusPill(f)}</td>
                      <td
                        className="py-3.5 px-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          {(f.situacaoComercial === 'EM_NEGOCIACAO' ||
                            f.situacaoComercial === 'CONTRATADO') && (
                            <button
                              type="button"
                              onClick={() =>
                                handleCommercialStageChange(f, 'AGUARDANDO_EXPEDICAO')
                              }
                              className="px-2.5 py-1 rounded bg-[#FFD400] text-slate-950 text-xs font-semibold hover:bg-[#F2C900]"
                            >
                              Enviar Expedição
                            </button>
                          )}
                          {f.situacaoComercial === 'CANCELADO' && canCancel && (
                            <button
                              type="button"
                              onClick={() => {
                                setReactivateFreight(f);
                                setReactivateReason('');
                                setReactivateStage(
                                  (f.preCancelComercial as any) || 'EM_NEGOCIACAO'
                                );
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold border border-blue-200 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reativar</span>
                            </button>
                          )}
                          <ShareTrackingButton compact freightId={f.id} protocol={f.protocol} cliente={f.clienteNomeFantasia || f.cliente} destino={f.destinoCidadeUf} className="p-1.5 rounded border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 cursor-pointer" />
                          <DriverGpsButton compact freightId={f.id} protocol={f.protocol} className="p-1.5 rounded border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 cursor-pointer" />
                          <button
                            type="button"
                            onClick={() => openEditModal(f)}
                            className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                            title="Editar dados comerciais"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteFreight(currentUser, f) && (<button
                            type="button"
                            onClick={() => setConfirmDeleteFreight(f)}
                            className="p-1.5 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer"
                            title="Excluir frete permanentemente"
                            aria-label={`Excluir frete ${f.protocol}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>)}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {hasMoreList && (
            <div className="p-4 border-t border-slate-200 text-center">
              <button
                type="button"
                onClick={() => fetchFreights(false)}
                className="px-5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
              >
                Carregar mais fretes
              </button>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: NOVO FRETE / EDITAR CONTRATAÇÃO COMERCIAL                      */}
      {/* ===================================================================== */}
      {/* ===================================================================== */}
      {/* MODAL: NOVO FRETE / EDITAR CONTRATAÇÃO COMERCIAL (CORPORATEMODAL)     */}
      {/* ===================================================================== */}
      {isFormOpen && (
        <CorporateModal
          isOpen={isFormOpen}
          onClose={() => setIsFormOpen(false)}
          title={
            editingFreight
              ? `Editar Frete ${editingFreight.protocol} — ${editingFreight.cliente}`
              : 'Registrar Contratação de Frete — Comercial'
          }
          subtitle="Cliente, rota, carga e valores. Motorista e placas são completados pela Expedição."
          maxWidth="5xl"
          footer={
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between w-full min-w-0 gap-2.5 sm:gap-3">
              <div className="text-[11px] text-gray-500">
                Campos marcados com <span className="text-[#E5252A] font-bold">*</span> são obrigatórios para contratação.
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 w-full sm:w-auto min-w-0">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl border border-gray-300 text-gray-700 font-bold text-xs hover:bg-gray-100 cursor-pointer text-center"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={formSubmitting}
                  onClick={() => handleSaveFreightForm(false)}
                  className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl border border-gray-900 bg-white hover:bg-gray-100 text-[#080B0D] font-extrabold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 shrink-0" />
                  <span>{editingFreight ? 'Salvar alterações' : 'Salvar rascunho'}</span>
                </button>
                {(!editingFreight ||
                  editingFreight.situacaoComercial === 'EM_NEGOCIACAO' ||
                  editingFreight.situacaoComercial === 'CONTRATADO' ||
                  editingFreight.devolvidoParaCorrecao) && (
                  <button
                    type="button"
                    disabled={formSubmitting}
                    onClick={() => handleSaveFreightForm(true)}
                    className="w-full sm:w-auto max-w-full px-4 py-2.5 sm:py-2 rounded-xl bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] font-black text-xs shadow-xs inline-flex items-center justify-center gap-1.5 text-center whitespace-normal leading-tight disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    <span>Confirmar contratação e enviar à Expedição</span>
                  </button>
                )}
              </div>
            </div>
          }
        >
          <div className="space-y-5 text-xs">
            {/* Sugestões a partir do histórico do funcionário */}
            <datalist id="rc-cidades">
              {fieldSuggestions.cidades.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
            <datalist id="rc-cargas">
              {fieldSuggestions.cargas.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
            <datalist id="rc-veiculos">
              {fieldSuggestions.veiculos.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>

            {/* IDENTIFICAÇÃO DO FUNCIONÁRIO RESPONSÁVEL */}
            {(() => {
              const responsavelNome = editingFreight?.comercialResponsavelNome || currentUser.name;
              const isSelf = !editingFreight || editingFreight.comercialResponsavelId === currentUser.id;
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
              const registroLabel = new Date().toLocaleString('pt-BR', {
                timeZone: 'America/Bahia',
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              });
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
                      {initials || 'RC'}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-[#FFD400]">
                      Responsável comercial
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
                  <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-[11px] shrink-0">
                    <span className="text-slate-400">{editingFreight ? 'Protocolo' : 'Registro'}</span>
                    <span className="text-slate-400">Situação</span>
                    <strong className="font-extrabold tabular-nums">
                      {editingFreight ? editingFreight.protocol : registroLabel}
                    </strong>
                    <strong className="font-extrabold text-[#FFD400]">
                      {editingFreight ? 'Editando cadastro' : 'Novo cadastro'}
                    </strong>
                  </div>
                </div>
              );
            })()}

            {formError && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs font-bold flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-[#E5252A] shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            {editingFreight && editingFreight.situacaoOperacional !== 'NAO_ENVIADO' && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <strong>Atenção (Frete em andamento operacional):</strong> Alterar valores,
                    endereço ou carga registrará o motivo no histórico de auditoria e notificará a equipe.
                  </div>
                </div>
                <input
                  type="text"
                  value={formEditReason}
                  onChange={(e) => setFormEditReason(e.target.value)}
                  placeholder="Informe a justificativa corporativa da alteração comercial..."
                  className="w-full px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-xs"
                />
              </div>
            )}

            {/* CARD 1: CLIENTE E IDENTIFICAÇÃO */}
            <div className="bg-[#F8FAFC] border border-gray-200/90 rounded-2xl p-4 space-y-3.5 shadow-2xs">
              <div className="flex items-center gap-2 pb-2 border-b border-gray-200">
                <div className="w-6 h-6 rounded-lg bg-[#FFD400] text-[#080B0D] font-black flex items-center justify-center text-xs">
                  1
                </div>
                <h3 className="font-black text-sm text-[#080B0D] uppercase tracking-wide">
                  Identificação do Cliente & Contato
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* Cliente with Autocomplete */}
                <div className="sm:col-span-1 relative">
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Cliente / Embarcador <span className="text-[#E5252A]">*</span>
                  </label>
                  <input
                    ref={clientInputRef}
                    type="text"
                    required
                    value={formState.cliente}
                    onFocus={() => setShowClientSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowClientSuggestions(false), 250)}
                    onChange={(e) => {
                      setFormState((s) => ({ ...s, cliente: e.target.value }));
                      setShowClientSuggestions(true);
                    }}
                    placeholder="Ex: AMBEV S.A."
                    className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl font-bold text-[#15191D] focus:outline-none focus:border-[#FFD400]"
                  />

                  {/* Autocomplete Dropdown */}
                  {showClientSuggestions && filteredClientSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-gray-200 rounded-xl shadow-xl z-30 max-h-52 overflow-y-auto divide-y divide-gray-100">
                      <div className="p-2 bg-gray-50 text-[10px] font-extrabold text-gray-500 uppercase tracking-wider">
                        Clientes já cadastrados (toque para preencher os dados):
                      </div>
                      {filteredClientSuggestions.map((c, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => applyClientMemory(c)}
                          className="w-full text-left p-2.5 hover:bg-amber-50/80 flex items-start justify-between gap-2 cursor-pointer transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="font-extrabold text-xs text-[#080B0D]">{c.cliente}</p>
                            {c.cnpj && (
                              <p className="text-[10px] font-mono text-gray-500">
                                CNPJ: {c.cnpj}
                              </p>
                            )}
                            {(c.origemCidadeUf || c.destinoCidadeUf) && (
                              <p className="text-[10px] text-gray-500 truncate">
                                Último frete: {c.origemCidadeUf || '—'} → {c.destinoCidadeUf || '—'}
                                {c.tipoCarga ? ` • ${c.tipoCarga}` : ''}
                              </p>
                            )}
                          </div>
                          <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded">
                            Usar cadastro
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* CNPJ with Normalization */}
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    CNPJ do Cliente (Normalizado)
                  </label>
                  <input
                    type="text"
                    value={formState.clienteCnpj}
                    onChange={(e) => {
                      const normalized = normalizeCnpj(e.target.value);
                      setFormState((s) => ({ ...s, clienteCnpj: normalized }));
                    }}
                    placeholder="00.000.000/0000-00"
                    maxLength={18}
                    className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl font-mono text-xs focus:outline-none focus:border-[#FFD400]"
                  />
                  <DocHint kind="cpfCnpj" value={formState.clienteCnpj} />
                  <CnpjLookupHint value={formState.clienteCnpj} />
                </div>

                {/* Contato do Cliente: nome e telefone em campos separados (salvos juntos em "clienteContato") */}
                {(() => {
                  const cc = splitClientContact(formState.clienteContato);
                  const setCc = (nome: string, tel: string) =>
                    setFormState((s) => ({ ...s, clienteContato: joinClientContact(nome, tel) }));
                  const firstPhone = cc.telefone.split('/')[0].replace(/[^\d+]/g, '');
                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:col-span-3">
                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">Contato do Cliente</label>
                        <span className="relative block">
                          <input
                            type="text"
                            value={cc.nome}
                            onChange={(e) => setCc(e.target.value.replace(/\//g, ' '), cc.telefone)}
                            placeholder="Nome de quem atende"
                            autoComplete="off"
                            className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400] pr-8"
                          />
                          {cc.nome && (<button type="button" tabIndex={-1} aria-label="Apagar nome do contato" title="Apagar" onClick={() => setCc('', cc.telefone)} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                        </span>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">Telefone / WhatsApp</label>
                        <span className="relative block">
                          <input
                            type="tel"
                            inputMode="tel"
                            value={cc.telefone}
                            onChange={(e) => setCc(cc.nome, e.target.value.replace(/[^\d()+\-\s/]/g, ''))}
                            placeholder="(71) 98231-9773"
                            autoComplete="off"
                            className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl font-mono text-xs focus:outline-none focus:border-[#FFD400] pr-8"
                          />
                          {cc.telefone && (<button type="button" tabIndex={-1} aria-label="Apagar telefone" title="Apagar" onClick={() => setCc(cc.nome, '')} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                        </span>
                        {firstPhone.replace(/\D/g, '').length >= 8 && <DocHint kind="phone" value={firstPhone} />}
                        {cc.telefone.includes('/') && <p className="mt-1 text-[10.5px] text-gray-500">Mais de um telefone: separe com “/”.</p>}
                      </div>
                    </div>
                  );
                })()}
              </div>
              <CustomerCheckBanner
                loading={customerCheck.loading}
                result={customerCheck.result}
                currentName={formState.cliente}
                currentCnpj={formState.clienteCnpj}
                onUse={(c) => {
                  applyClientMemory(directoryToMemory(c));
                  setFormState((s) => ({ ...s, cliente: c.nome, clienteCnpj: c.cnpj || s.clienteCnpj }));
                }}
                onNotSame={(keys) => setNotSameKeys((k) => [...new Set([...k, ...keys])])}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Transportadora do Grupo RODOVAR
                  </label>
                  <select
                    value={formState.empresaMarca}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        empresaMarca: e.target.value as CarrierBrand,
                      }))
                    }
                    className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-bold text-[#080B0D]"
                  >
                    {carrierGroups.map((g) => (
                      <option key={g.id} value={g.nome}>{g.rotulo || g.nome}</option>
                    ))}
                    {formState.empresaMarca && formState.empresaMarca !== 'AXD' && !carrierGroups.some((g) => g.nome === formState.empresaMarca) && (
                      <option value={formState.empresaMarca}>{formState.empresaMarca} (removida)</option>
                    )}
                    {formState.empresaMarca === 'AXD' && (
                      <option value="AXD" disabled>
                        AXD (Histórico — selecione RODOVAR ou VL TRANSPORTES para alterar)
                      </option>
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Unidade Operacional
                  </label>
                  <UnitSelect
                    value={formState.unidadeOperacional}
                    onChange={(v) =>
                      setFormState((s) => ({
                        ...s,
                        unidadeOperacional: v as OperationalUnit,
                      }))
                    }
                    className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-bold text-[#080B0D]"
                  />
                </div>
              </div>

              {/* 2027 Classification: Origem Comercial & Modalidade de Execução */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-gray-200">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Origem Comercial do Frete
                  </label>
                  <select
                    value={formState.origemComercial}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        origemComercial: e.target.value as FreightCommercialOrigin,
                      }))
                    }
                    className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-bold text-[#080B0D]"
                  >
                    <option value="CLIENTE_DIRETO">Cliente Direto</option>
                    <option value="FRETEBRAS">FreteBras (Bolsa / Anúncio)</option>
                    <option value="CONTRATO">Contrato Fixo</option>
                    <option value="OUTRAS_ORIGENS">Outras Origens</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Modalidade de Execução
                  </label>
                  <select
                    value={formState.modalidadeExecucao}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        modalidadeExecucao: e.target.value as FreightExecutionModality,
                      }))
                    }
                    className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-bold text-[#080B0D]"
                  >
                    <option value="TRANSPORTADOR_TERCEIRIZADO">Transportador Terceirizado</option>
                    <option value="FROTA_PROPRIA">Frota Própria Rodovar (Carro da Casa)</option>
                    <option value="MOTORISTA_AUTONOMO">Motorista Autônomo</option>
                    <option value="VEICULO_CONTRATADO">Veículo Contratado</option>
                  </select>
                </div>
              </div>

              {formState.origemComercial === 'FRETEBRAS' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-amber-50/70 border border-amber-200">
                  <div>
                    <label className="block text-[11px] font-bold text-amber-900 mb-1">
                      Referência / Código Anúncio FreteBras
                    </label>
                    <span className="relative block">
                    <input
                      type="text"
                      value={formState.fretebrasAnuncioRef}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, fretebrasAnuncioRef: e.target.value }))
                      }
                      placeholder="Ex: FB-948201"
                      className="w-full px-2.5 py-1.5 bg-white border border-amber-300 rounded-lg text-xs pr-8"
                    />
                    {formState.fretebrasAnuncioRef && (<button type="button" tabIndex={-1} aria-label="Apagar texto" title="Apagar" onClick={() => setFormState((s) => ({ ...s, fretebrasAnuncioRef: '' }))} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                    </span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-amber-900 mb-1">
                      Data de Contratação
                    </label>
                    <input
                      type="date"
                      value={formState.fretebrasDataContratacaoIso}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          fretebrasDataContratacaoIso: e.target.value,
                        }))
                      }
                      className="w-full px-2.5 py-1.5 bg-white border border-amber-300 rounded-lg text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* CARD 2: ROTA - COLETA E DESTINO */}
            <div className="bg-[#F8FAFC] border border-gray-200/90 rounded-2xl p-4 space-y-3.5 shadow-2xs">
              <div className="flex items-center gap-2 pb-2 border-b border-gray-200">
                <div className="w-6 h-6 rounded-lg bg-[#FFD400] text-[#080B0D] font-black flex items-center justify-center text-xs">
                  2
                </div>
                <h3 className="font-black text-sm text-[#080B0D] uppercase tracking-wide">
                  Rota: Coleta e Destino
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Cidade / UF de Origem <span className="text-[#E5252A]">*</span>
                  </label>
                  <CityAutocomplete
                    required
                    value={formState.origemCidadeUf}
                    onChange={(v) => setFormState((s) => ({ ...s, origemCidadeUf: v }))}
                    recentes={fieldSuggestions.cidades}
                    placeholder="Digite a cidade… ex.: Feira de Santana - BA"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Endereço de Coleta <span className="text-[#E5252A]">*</span>
                  </label>
                  <span className="relative block">
                  <input
                    type="text"
                    value={formState.enderecoColeta}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, enderecoColeta: e.target.value }))
                    }
                    placeholder="Rodovia, Km, Galpão / CD de coleta"
                    className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs pr-8"
                  />
                  {formState.enderecoColeta && (<button type="button" tabIndex={-1} aria-label="Apagar texto" title="Apagar" onClick={() => setFormState((s) => ({ ...s, enderecoColeta: '' }))} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                  </span>
                  <CepAddressHelper onAddress={(endereco) => setFormState((s) => ({ ...s, enderecoColeta: endereco }))} />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Cidade / UF de Destino <span className="text-[#E5252A]">*</span>
                  </label>
                  <CityAutocomplete
                    required
                    value={formState.destinoCidadeUf}
                    onChange={(v) => setFormState((s) => ({ ...s, destinoCidadeUf: v }))}
                    recentes={fieldSuggestions.cidades}
                    placeholder="Digite a cidade… ex.: Salvador - BA"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-bold text-gray-700">
                      Endereço Detalhado de Entrega (Opcional)
                    </label>
                    <span className="text-[10px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                      Opcional no Comercial
                    </span>
                  </div>
                  <span className="relative block">
                  <input
                    type="text"
                    value={formState.enderecoEntrega}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, enderecoEntrega: e.target.value }))
                    }
                    placeholder="Rua, número, galpão de descarga..."
                    className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs pr-8"
                  />
                  {formState.enderecoEntrega && (<button type="button" tabIndex={-1} aria-label="Apagar texto" title="Apagar" onClick={() => setFormState((s) => ({ ...s, enderecoEntrega: '' }))} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                  </span>
                  <p className="text-[10px] text-gray-500 mt-1 italic">
                    Se não informado, o Monitoramento solicitará e completará.
                  </p>
                </div>
              </div>

              {/* Datas e Janelas */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Data da Coleta <span className="text-[#E5252A]">*</span>
                  </label>
                  <input
                    type="date"
                    value={formState.dataColetaIso}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, dataColetaIso: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 bg-white border border-gray-300 rounded-xl text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Horário Coleta
                  </label>
                  <input
                    type="time"
                    value={formState.janelaColetaInicio}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, janelaColetaInicio: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 bg-white border border-gray-300 rounded-xl text-xs font-semibold"
                  />
                </div>
                <div className="col-span-2 flex items-center rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] font-semibold text-sky-900">
                  A previsão e o horário de entrega são definidos pela Expedição ou pelo Monitoramento.
                </div>
              </div>

              <RouteStopsEditor
                coletas={formState.multiStopColetas}
                entregas={formState.multiStopEntregas}
                onChange={(kind, list) =>
                  setFormState((st) => (kind === 'coleta' ? { ...st, multiStopColetas: list } : { ...st, multiStopEntregas: list }))
                }
                principal={{
                  origem: formState.origemCidadeUf,
                  destino: formState.destinoCidadeUf,
                  cliente: formState.cliente,
                  comercial: currentUser.name,
                }}
                principalClienteCentavos={extras.principalClienteCentavos}
                principalMotoristaCentavos={extras.principalMotoristaCentavos}
                setPrincipalValor={(field, c) =>
                  setExtras((x) => (field === 'cliente' ? { ...x, principalClienteCentavos: c } : { ...x, principalMotoristaCentavos: c }))
                }
                recentesCidades={fieldSuggestions.cidades}
                clientesSugestoes={existingClients.map((c) => c.cliente).filter(Boolean).slice(0, 60)}
                comerciaisSugestoes={Array.from(new Set([currentUser.name, ...items.map((f) => f.comercialResponsavelNome)].filter(Boolean))).slice(0, 40)}
                defaultComercial={currentUser.name}
                valorCobradoCentavos={parseBrlInputToCentavos(formState.valorCobradoReais) || 0}
                onUseSumAsTotal={(c) => setFormState((st) => ({ ...st, valorCobradoReais: (c / 100).toFixed(2).replace('.', ',') }))}
                rpaModo={extras.rpaModo}
                setRpaModo={(m) => setExtras((x) => ({ ...x, rpaModo: m }))}
              />
            </div>

            {/* CARD 3: CARGA E ESPECIFICAÇÕES */}
            <div className="bg-[#F8FAFC] border border-gray-200/90 rounded-2xl p-4 space-y-3.5 shadow-2xs">
              <div className="flex items-center gap-2 pb-2 border-b border-gray-200">
                <div className="w-6 h-6 rounded-lg bg-[#FFD400] text-[#080B0D] font-black flex items-center justify-center text-xs">
                  3
                </div>
                <h3 className="font-black text-sm text-[#080B0D] uppercase tracking-wide">
                  Carga e Especificações
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Material / Descrição da Carga <span className="text-[#E5252A]">*</span>
                  </label>
                  <input
                    type="text"
                    value={formState.tipoCarga}
                    onChange={(e) => setFormState((s) => ({ ...s, tipoCarga: e.target.value }))}
                    list="rc-cargas"
                    autoComplete="off"
                    placeholder="Ex: Bebidas Paletizadas / Alimentos / Bobinas"
                    className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Peso Estimado (kg)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formState.pesoKg}
                    onChange={(e) => setFormState((s) => ({ ...s, pesoKg: e.target.value }))}
                    placeholder="Ex: 27000"
                    className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Volumes / Paletes
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formState.volumes}
                    onChange={(e) => setFormState((s) => ({ ...s, volumes: e.target.value }))}
                    placeholder="Ex: 28"
                    className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Tipo de Veículo Sugerido (se já acordado)
                </label>
                <span className="relative block">
                <input
                  type="text"
                  value={formState.veiculoNecessario}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, veiculoNecessario: e.target.value }))
                  }
                  list="rc-veiculos"
                  autoComplete="off"
                  placeholder="Ex: Carreta Sider 3 Eixos / Grade Baixa"
                  className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs pr-8"
                />
                {formState.veiculoNecessario && (<button type="button" tabIndex={-1} aria-label="Apagar texto" title="Apagar" onClick={() => setFormState((s) => ({ ...s, veiculoNecessario: '' }))} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                </span>
              </div>
            </div>

            {/* Descarga, chapas/ajudantes, valores por entrega e RPA */}
            <FreightExtrasSection
              extras={extras}
              setExtras={setExtras}
              destinoCidadeUf={formState.destinoCidadeUf}
              entregas={formState.multiStopEntregas}
              setEntregaValor={(id, field, c) =>
                setFormState((st) => ({ ...st, multiStopEntregas: st.multiStopEntregas.map((x) => (x.id === id ? { ...x, [field]: c } : x)) }))
              }
              coletas={formState.multiStopColetas}
              setColetaValor={(id, field, c) =>
                setFormState((st) => ({ ...st, multiStopColetas: st.multiStopColetas.map((x) => (x.id === id ? { ...x, [field]: c } : x)) }))
              }
              valorCobradoCentavos={parseBrlInputToCentavos(formState.valorCobradoReais) || 0}
              onUseSumAsTotal={(c) => setFormState((st) => ({ ...st, valorCobradoReais: (c / 100).toFixed(2).replace('.', ',') }))}
              valoresNaRota
            />

            {/* CARD 4: VALORES COMERCIAIS E ENCAMINHAMENTO */}
            <div className="bg-[#F8FAFC] border border-gray-200/90 rounded-2xl p-4 space-y-3.5 shadow-2xs">
              <div className="flex items-center gap-2 pb-2 border-b border-gray-200">
                <div className="w-6 h-6 rounded-lg bg-[#FFD400] text-[#080B0D] font-black flex items-center justify-center text-xs">
                  4
                </div>
                <h3 className="font-black text-sm text-[#080B0D] uppercase tracking-wide">
                  Valores Comerciais, Condições e Encaminhamento
                </h3>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Valor Fechado com o Cliente (R$) <span className="text-[#E5252A]">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-bold text-gray-400">R$</span>
                  <span className="relative block">
                  <input
                    type="text"
                    value={formState.valorCobradoReais}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, valorCobradoReais: e.target.value }))
                    }
                    placeholder="8.500,00"
                    className="w-full pl-9 pr-3 py-2 bg-white border border-gray-300 rounded-xl font-black text-sm text-[#080B0D] focus:outline-none focus:border-[#FFD400] pr-8"
                  />
                  {formState.valorCobradoReais && (<button type="button" tabIndex={-1} aria-label="Apagar texto" title="Apagar" onClick={() => setFormState((s) => ({ ...s, valorCobradoReais: '' }))} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Condições Comerciais e Observações
                  </label>
                  <textarea
                    rows={2}
                    value={formState.condicoesComerciais}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, condicoesComerciais: e.target.value }))
                    }
                    placeholder="Ex: Pagamento 15 dias após entrega, seguro próprio..."
                    className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Instruções Operacionais para a Expedição
                  </label>
                  <textarea
                    rows={2}
                    value={formState.condicoesOperacionais}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, condicoesOperacionais: e.target.value }))
                    }
                    placeholder="Ex: Exigência de EPI, agendamento de doca, contato na portaria..."
                    className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs focus:outline-none"
                  />
                </div>
              </div>

              {/* Encaminhamento para a Expedição */}
              <div className="p-3.5 bg-white border border-gray-200 rounded-xl grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-[11px] font-extrabold text-[#080B0D] mb-1">
                    Encaminhar diretamente para na Expedição:
                  </label>
                  <select
                    value={formExpedicaoAssignee}
                    onChange={(e) => setFormExpedicaoAssignee(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-gray-300 rounded-lg text-xs font-bold text-[#080B0D]"
                  >
                    <option value="FILA_DISPONIVEL">
                      Fila Disponível da Expedição (Qualquer operador autorizado)
                    </option>
                    {selfIsExpedicao && (
                      <option value={currentUser.id}>
                        Eu mesmo(a) — {currentUser.name} (Comercial + Expedição)
                      </option>
                    )}
                    {expedicaoOperators.filter((op) => op.id !== currentUser.id).map((op) => (
                      <option key={op.id} value={op.id}>
                        Operador: {op.name} ({op.roleTitle})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <p className="text-[11px] font-extrabold text-[#080B0D] mb-1">
                    O que a Expedição completará:
                  </p>
                  <ul className="list-disc list-inside space-y-0.5 text-[11px] text-gray-600 font-medium">
                    {formPendingForExpedicao.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul><p className="mt-2 text-[11px] text-gray-600">Monitoramento: confirmar e registrar o endereço detalhado de entrega.</p>
                </div>
              </div>
            </div>

            {/* CARD 5: MOTORISTA, EMERGÊNCIA, PIX E OBSERVAÇÕES IMPORTADAS (OPCIONAL) */}
            <div className="bg-[#F8FAFC] border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
              <button
                type="button"
                onClick={() => setShowImportedOpFields((prev) => !prev)}
                className="w-full flex items-center justify-between text-left cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-lg bg-slate-900 text-[#FFD400] font-black flex items-center justify-center text-xs">
                    5
                  </div>
                  <div>
                    <h3 className="font-black text-sm text-[#080B0D] uppercase tracking-wide">
                      Motorista, PIX, Emergência e Observações (Opcional)
                    </h3>
                    <p className="text-[11px] text-gray-500">
                      Preenchido ao escolher um motorista em Consultar Motorista. O X apaga o texto de cada campo.
                    </p>
                  </div>
                </div>
                {showImportedOpFields ? (
                  <ChevronUp className="w-4 h-4 text-gray-600 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-gray-600 shrink-0" />
                )}
              </button>

              {showImportedOpFields && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3.5 mt-3 border-t border-gray-200">
                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Comercial (Script)
                    </label>
                    <span className="relative block">
                    <input
                      type="text"
                      value={formState.comercialScriptRef}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, comercialScriptRef: e.target.value }))
                      }
                      placeholder="Ex: MARIVAL/CÉSAR"
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs pr-8"
                    />
                    {formState.comercialScriptRef && (<button type="button" tabIndex={-1} aria-label="Apagar texto" title="Apagar" onClick={() => setFormState((s) => ({ ...s, comercialScriptRef: '' }))} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                    </span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Motorista
                    </label>
                    <span className="relative block">
                    <input
                      type="text"
                      value={formState.motoristaNome}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, motoristaNome: e.target.value }))
                      }
                      placeholder="Nome completo do motorista"
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs pr-8"
                    />
                    {formState.motoristaNome && (<button type="button" tabIndex={-1} aria-label="Apagar texto" title="Apagar" onClick={() => setFormState((s) => ({ ...s, motoristaNome: '' }))} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                    </span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Tel. Motorista
                    </label>
                    <span className="relative block">
                    <input
                      type="text"
                      value={formState.motoristaTelefone}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, motoristaTelefone: e.target.value }))
                      }
                      placeholder="(00) 00000-0000"
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs pr-8"
                    />
                    {formState.motoristaTelefone && (<button type="button" tabIndex={-1} aria-label="Apagar texto" title="Apagar" onClick={() => setFormState((s) => ({ ...s, motoristaTelefone: '' }))} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                    </span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Contato de Emergência
                    </label>
                    <span className="relative block">
                    <input
                      type="text"
                      value={formState.emergenciaNome}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, emergenciaNome: e.target.value }))
                      }
                      placeholder="Deixar em branco se não houver"
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs pr-8"
                    />
                    {formState.emergenciaNome && (<button type="button" tabIndex={-1} aria-label="Apagar texto" title="Apagar" onClick={() => setFormState((s) => ({ ...s, emergenciaNome: '' }))} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                    </span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Tel. Emergência
                    </label>
                    <span className="relative block">
                    <input
                      type="text"
                      value={formState.emergenciaTelefone}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, emergenciaTelefone: e.target.value }))
                      }
                      placeholder="Deixar em branco se não houver"
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs pr-8"
                    />
                    {formState.emergenciaTelefone && (<button type="button" tabIndex={-1} aria-label="Apagar texto" title="Apagar" onClick={() => setFormState((s) => ({ ...s, emergenciaTelefone: '' }))} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                    </span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Frete Motorista (R$)
                    </label>
                    <span className="relative block">
                    <input
                      type="text"
                      value={formState.valorContratadoReais}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, valorContratadoReais: e.target.value }))
                      }
                      placeholder="Ex: 900,00"
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs font-bold pr-8"
                    />
                    {formState.valorContratadoReais && (<button type="button" tabIndex={-1} aria-label="Apagar texto" title="Apagar" onClick={() => setFormState((s) => ({ ...s, valorContratadoReais: '' }))} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                    </span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Favorecido
                    </label>
                    <span className="relative block">
                    <input
                      type="text"
                      value={formState.favorecidoPagamento}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, favorecidoPagamento: e.target.value }))
                      }
                      placeholder="Nome do favorecido PIX"
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs pr-8"
                    />
                    {formState.favorecidoPagamento && (<button type="button" tabIndex={-1} aria-label="Apagar texto" title="Apagar" onClick={() => setFormState((s) => ({ ...s, favorecidoPagamento: '' }))} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                    </span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Chave PIX
                    </label>
                    <span className="relative block">
                    <input
                      type="text"
                      value={formState.chavePix}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, chavePix: e.target.value }))
                      }
                      placeholder="Chave PIX"
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs pr-8"
                    />
                    {formState.chavePix && (<button type="button" tabIndex={-1} aria-label="Apagar texto" title="Apagar" onClick={() => setFormState((s) => ({ ...s, chavePix: '' }))} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                    </span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Banco
                    </label>
                    <span className="relative block">
                    <input
                      type="text"
                      value={formState.bancoPagamento}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, bancoPagamento: e.target.value }))
                      }
                      placeholder="Ex: Nubank"
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs pr-8"
                    />
                    {formState.bancoPagamento && (<button type="button" tabIndex={-1} aria-label="Apagar texto" title="Apagar" onClick={() => setFormState((s) => ({ ...s, bancoPagamento: '' }))} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                    </span>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Observações Gerais (Obs.)
                    </label>
                    <span className="relative block">
                    <input
                      type="text"
                      value={formState.observacoes}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, observacoes: e.target.value }))
                      }
                      placeholder="Ex: PAGAMENTO INTEGRAL DO FRETE"
                      className="w-full px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs pr-8"
                    />
                    {formState.observacoes && (<button type="button" tabIndex={-1} aria-label="Apagar texto" title="Apagar" onClick={() => setFormState((s) => ({ ...s, observacoes: '' }))} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-6 h-6 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"><X className="w-3.5 h-3.5" /></button>)}
                    </span>
                  </div>

                  {/* Dois Motoristas / Motoristas Secundários */}
                  <div className="sm:col-span-3 pt-3 border-t border-gray-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="font-extrabold text-xs text-[#080B0D]">Dois Motoristas para um Frete Só (Motoristas Secundários / Apoio)</span>
                        <p className="text-[10px] text-gray-500">Adicione motoristas adicionais que revezarão ou apoiarão a viagem.</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFormState(s => ({
                          ...s,
                          motoristasSecundarios: [...s.motoristasSecundarios, { id: `mot-${Date.now()}`, nome: '', cpf: '', telefone: '' }]
                        }))}
                        className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-950 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" /> Adicionar 2º Motorista
                      </button>
                    </div>
                    {formState.motoristasSecundarios.map((drv, idx) => (
                      <div key={drv.id} className="p-3 bg-white border border-gray-200 rounded-xl space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[11px] text-gray-700">Segundo Motorista / Apoio #{idx + 1}</span>
                          <button
                            type="button"
                            onClick={() => setFormState(s => ({
                              ...s,
                              motoristasSecundarios: s.motoristasSecundarios.filter(x => x.id !== drv.id)
                            }))}
                            className="text-red-600 hover:text-red-800 text-[11px] font-bold cursor-pointer"
                          >
                            Remover
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={drv.nome}
                            onChange={(e) => {
                              const val = e.target.value;
                              setFormState(s => ({
                                ...s,
                                motoristasSecundarios: s.motoristasSecundarios.map(x => x.id === drv.id ? { ...x, nome: val } : x)
                              }));
                            }}
                            placeholder="Nome completo do motorista secundário"
                            className="px-2.5 py-1.5 bg-gray-50 border border-gray-300 rounded-lg text-xs"
                          />
                          <input
                            type="text"
                            value={drv.cpf}
                            onChange={(e) => {
                              const val = e.target.value;
                              setFormState(s => ({
                                ...s,
                                motoristasSecundarios: s.motoristasSecundarios.map(x => x.id === drv.id ? { ...x, cpf: val } : x)
                              }));
                            }}
                            placeholder="CPF do motorista secundário"
                            className="px-2.5 py-1.5 bg-gray-50 border border-gray-300 rounded-lg text-xs font-mono"
                          />
                          <input
                            type="text"
                            value={drv.telefone || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setFormState(s => ({
                                ...s,
                                motoristasSecundarios: s.motoristasSecundarios.map(x => x.id === drv.id ? { ...x, telefone: val } : x)
                              }));
                            }}
                            placeholder="Telefone / WhatsApp"
                            className="px-2.5 py-1.5 bg-gray-50 border border-gray-300 rounded-lg text-xs"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </CorporateModal>
      )}

      {/* ===================================================================== */}
      {/* MODAL: CONFIRMAR CONTRATAÇÃO E ENVIAR FRETE À EXPEDIÇÃO               */}
      {/* ===================================================================== */}
      {sendModalFreight && (
        <SendToExpedicaoModal
          freight={{
            protocol: sendModalFreight.protocol,
            cliente: sendModalFreight.cliente,
            empresaMarca: sendModalFreight.empresaMarca,
            origemCidadeUf: sendModalFreight.origemCidadeUf,
            destinoCidadeUf: sendModalFreight.destinoCidadeUf,
            enderecoColeta: sendModalFreight.enderecoColeta,
            tipoCarga: sendModalFreight.tipoCarga,
            dataColetaLabel: `${formatFullDatePtBr(sendModalFreight.dataColetaIso)} às ${sendModalFreight.janelaColetaInicio}`,
            valorLabel: formatCentavosToBrl(sendModalFreight.valorCobradoClienteCentavos),
            camposPendentesExpedicao: sendModalFreight.camposPendentesExpedicao,
            unidadeOperacional: sendModalFreight.unidadeOperacional,
          }}
          operators={expedicaoOperators}
          currentUserId={currentUser.id}
          selected={selectedExpedicaoAssignee}
          onSelect={setSelectedExpedicaoAssignee}
          sending={sendingToExpedicao}
          onClose={() => setSendModalFreight(null)}
          onSubmit={handleConfirmSendToExpedicao}
        />
      )}

      {/* ===================================================================== */}
      {/* SIDE DRAWER: DETALHES COMPLETOS DO FRETE (COMERCIAL)                  */}
      {/* ===================================================================== */}
      {selectedFreightId && (
        <div className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[1px] flex justify-end">
          <div className="bg-white w-full max-w-2xl h-full shadow-2xl border-l border-slate-200 flex flex-col">
            {/* Drawer Header */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
              {detailLoading || !detailFreight ? (
                <div className="text-sm text-slate-500">Carregando detalhes do frete...</div>
              ) : (
                <div>
                  <div className="mb-2">
                    <CarrierBrandLogo brand={detailFreight.empresaMarca || 'RODOVAR'} size="lg" />
                    <UnitUnavailableBadge unit={detailFreight.unidadeOperacional} className="ml-2 align-middle" />
                  </div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-xl font-bold text-slate-900">
                      Frete {detailFreight.protocol}<ViagemBadge protocolo={detailFreight.viagemProtocolo} ordem={detailFreight.viagemOrdem} />
                    </h2>
                    {renderCardStatusPill(detailFreight)}
                    {detailFreight.situacaoComercial === 'CANCELADO' && canCancel && (
                      <button
                        type="button"
                        onClick={() => {
                          setReactivateFreight(detailFreight);
                          setReactivateReason('');
                          setReactivateStage(
                            (detailFreight.preCancelComercial as any) || 'EM_NEGOCIACAO'
                          );
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] font-black text-xs rounded-lg cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reativar Frete</span>
                      </button>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-slate-800 mt-0.5">
                    {detailFreight.cliente}
                  </div>
                  <div className="text-xs text-slate-500">
                    {detailFreight.origemCidadeUf} → {detailFreight.destinoCidadeUf}
                  </div>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectedFreightId(null);
                  setDetailFreight(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailFreight && (
              <>
                {detailFreight.pixPendencia && detailFreight.pixPendencia.status !== 'RESOLVIDA' && (
                  <div className="px-6 pt-3">
                    <PixPendenciaAlert pendencia={detailFreight.pixPendencia} freightId={detailFreight.id} protocol={detailFreight.protocol} userId={currentUser.id} mode="operacao" motoristaNome={detailFreight.motoristaNome} motoristaTelefone={detailFreight.motoristaTelefone} />
                  </div>
                )}
                {detailFreight.divergenciaMercadoria && (
                  <div className="px-6 pt-3">
                    <DivergenciaMercadoriaAlert divergencia={detailFreight.divergenciaMercadoria} />
                  </div>
                )}
                {/* Sub-navigation Tabs */}
                <div className="px-6 border-b border-slate-200 flex items-center gap-5 text-xs font-semibold">
                  {(
                    [
                      { id: 'RESUMO', label: 'Visão Geral & Progresso' },
                      { id: 'ANEXOS', label: `Documentos (${detailAnexos.length})` },
                      { id: 'COMENTARIOS', label: `Comentários (${detailComentarios.length})` },
                      { id: 'HISTORICO', label: `Histórico (${detailHistorico.length})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`py-3 border-b-2 transition-colors cursor-pointer ${
                        detailTab === t.id
                          ? 'border-slate-900 text-slate-900'
                          : 'border-transparent text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {/* Drawer Body */}
                <div className="flex-1 overflow-y-auto p-6 space-y-5 text-sm">
                  {detailTab === 'RESUMO' && (
                    <>
                      {/* Alert Box if Returned for Correction */}
                      {detailFreight.devolvidoParaCorrecao && (
                        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs space-y-2">
                          <div className="font-bold flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4 text-red-600" />
                            Frete Devolvido para Correção
                          </div>
                          <p>
                            <strong>Motivo registrado:</strong> {detailFreight.motivoDevolucao}
                          </p>
                          <div className="pt-1 flex gap-2">
                            <button
                              type="button"
                              onClick={() => openEditModal(detailFreight)}
                              className="px-3 py-1.5 rounded-lg bg-white border border-red-300 font-semibold text-red-800 hover:bg-red-100"
                            >
                              Corrigir Dados Comerciais
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleCommercialStageChange(detailFreight, 'AGUARDANDO_EXPEDICAO')
                              }
                              className="px-3 py-1.5 rounded-lg bg-red-700 text-white font-semibold hover:bg-red-800"
                            >
                              Reenviar à Expedição
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Onde está o frete: linha do tempo, agora, próximo passo e quem cuida */}
                      <FreightJourneyCard freight={detailFreight} />

                      {/* Um Frete, Três Responsáveis */}
                      <div className="p-4 rounded-xl bg-slate-900 text-white grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div>
                          <span className="text-slate-400 block text-[11px]">
                            1. Comercial Responsável
                          </span>
                          <strong className="text-[#FFD400]">
                            {detailFreight.comercialResponsavelNome}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[11px]">
                            2. Expedição Responsável
                          </span>
                          <strong className="text-white">
                            {detailFreight.expedicaoResponsavelNome || 'Fila disponível'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[11px]">
                            3. Operador de Monitoramento
                          </span>
                          <strong className="text-white">
                            {detailFreight.monitoramentoResponsavelNome || 'A definir na Expedição'}
                          </strong>
                        </div>
                      </div>

                      {/* Values Box */}
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-2 sm:grid-cols-3 gap-4">
                        <div>
                          <div className="text-xs text-slate-500">Valor Fechado com Cliente</div>
                          <div className="text-base font-bold text-slate-900 tabular-nums">
                            {formatCentavosToBrl(detailFreight.valorCobradoClienteCentavos)}
                          </div>
                        </div>
                        <div>
                          <div className="text-xs text-slate-500">Frete Motorista (Expedição)</div>
                          <div className="text-base font-bold text-slate-900 tabular-nums">
                            {detailFreight.valorContratadoCentavos
                              ? formatCentavosToBrl(detailFreight.valorContratadoCentavos)
                              : 'A definir'}
                          </div>
                        </div>
                        <div>
                          <div className="text-xs text-slate-500">Margem Bruta</div>
                          {(() => {
                            const margin = computeFreightMargin(
                              detailFreight.valorCobradoClienteCentavos,
                              detailFreight.valorContratadoCentavos
                            );
                            const colorClass = !margin
                              ? 'text-slate-900'
                              : margin.nivel === 'VERMELHO'
                              ? 'text-red-700'
                              : margin.nivel === 'AMARELO'
                              ? 'text-amber-700'
                              : 'text-emerald-700';
                            return (
                              <>
                                <div className={`text-base font-bold tabular-nums ${colorClass}`}>
                                  {detailFreight.valorCobradoClienteCentavos !== undefined &&
                                  detailFreight.valorContratadoCentavos > 0
                                    ? formatCentavosToBrl(
                                        detailFreight.valorCobradoClienteCentavos -
                                          detailFreight.valorContratadoCentavos
                                      )
                                    : '—'}
                                </div>
                                {margin && (
                                  <div className={`text-[11px] font-semibold ${colorClass}`}>
                                    Índice {formatMargemIndice(margin.indice)}
                                    {margin.nivel === 'VERMELHO'
                                      ? ' • margem crítica'
                                      : margin.nivel === 'AMARELO'
                                      ? ` • abaixo de ${String(MARGEM_INDICE_MINIMO).replace('.', ',')}`
                                      : ''}
                                  </div>
                                )}
                              </>
                            );
                          })()}
                        </div>
                      </div>

                      {/* Pending items for Expedição */}
                      {detailFreight.camposPendentesExpedicao &&
                        detailFreight.camposPendentesExpedicao.length > 0 && (
                          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
                            <div className="font-bold mb-1">
                              Informações pendentes para a Expedição completar:
                            </div>
                            <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                              {detailFreight.camposPendentesExpedicao.map((item, idx) => (
                                <li key={idx}>{item}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                      {/* Dados Cadastrais do Cliente Vinculado ao Frete */}
                      <div className="p-4 rounded-xl border border-slate-200 space-y-2.5 text-xs">
                        <h4 className="font-bold text-slate-900 text-sm">
                          Dados do Cliente Vinculado
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <span className="text-slate-400 block">Razão Social / Nome Fantasia</span>
                            <strong className="text-slate-900">
                              {detailFreight.cliente}
                              {detailFreight.clienteNomeFantasia
                                ? ` (${detailFreight.clienteNomeFantasia})`
                                : ''}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-400 block">CNPJ / CPF e IE</span>
                            <strong className="text-slate-900 font-mono">
                              {detailFreight.clienteCnpj || detailFreight.remetenteCnpjCpf || '—'}
                              {detailFreight.clienteInscricaoEstadual || detailFreight.remetenteIe
                                ? ` • IE: ${detailFreight.clienteInscricaoEstadual || detailFreight.remetenteIe}`
                                : ''}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-400 block">Responsável e Telefone</span>
                            <strong className="text-slate-800">
                              {detailFreight.clienteResponsavel || detailFreight.clienteContato || '—'}
                              {detailFreight.clienteTelefone || detailFreight.remetenteTelefone
                                ? ` • ${detailFreight.clienteTelefone || detailFreight.remetenteTelefone}`
                                : ''}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-400 block">E-mail</span>
                            <strong className="text-slate-800 break-all">
                              {detailFreight.clienteEmail || '—'}
                            </strong>
                          </div>
                          <div className="sm:col-span-2">
                            <span className="text-slate-400 block">Endereço Completo</span>
                            <p className="text-slate-700 font-medium">
                              {detailFreight.clienteEndereco ||
                                detailFreight.remetenteEndereco ||
                                detailFreight.enderecoColeta ||
                                '—'}
                            </p>
                          </div>
                          {(detailFreight.clienteObservacoes || detailFreight.condicoesComerciais) && (
                            <div className="sm:col-span-2">
                              <span className="text-slate-400 block">Observações Comerciais</span>
                              <p className="text-slate-700">
                                {detailFreight.clienteObservacoes || detailFreight.condicoesComerciais}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Endereços e Carga */}
                      <div className="p-4 rounded-xl border border-slate-200 space-y-3 text-xs">
                        <h4 className="font-bold text-slate-900 text-sm">
                          Dados de Coleta, Entrega e Carga
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <span className="text-slate-400 block">Origem e Coleta</span>
                            <strong className="text-slate-900">
                              {detailFreight.origemCidadeUf}
                            </strong>
                            <p className="text-slate-600">
                              {detailFreight.enderecoColeta || 'A completar'}
                            </p>
                            <p className="text-slate-500 mt-0.5">
                              Data: {formatFullDatePtBr(detailFreight.dataColetaIso)} (
                              {detailFreight.janelaColetaInicio} - {detailFreight.janelaColetaFim})
                            </p>
                          </div>
                          <div>
                            <span className="text-slate-400 block">Destino e Entrega</span>
                            <strong className="text-slate-900">
                              {detailFreight.destinoCidadeUf}
                            </strong>
                            <p className="text-slate-600">
                              {detailFreight.enderecoEntrega || 'A completar na Expedição'}
                            </p>
                            <p className="text-slate-500 mt-0.5">
                              Previsão: {formatFullDatePtBr(detailFreight.dataEntregaPrevistaIso)}{' '}
                              às {detailFreight.janelaEntregaInicio}
                            </p>
                          </div>
                        </div>
                        <div className="pt-2 border-t border-slate-100 grid grid-cols-3 gap-2">
                          <div>
                            <span className="text-slate-400 block">Material / Carga</span>
                            <strong className="text-slate-800">
                              {detailFreight.tipoCarga || '—'}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-400 block">Peso / Volumes</span>
                            <strong className="text-slate-800">
                              {detailFreight.pesoKg
                                ? `${detailFreight.pesoKg.toLocaleString('pt-BR')} kg`
                                : 'A definir'}{' '}
                              • {detailFreight.volumes || '—'} vol.
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-400 block">Veículo</span>
                            <strong className="text-slate-800">
                              {detailFreight.veiculoNecessario || 'A definir'}
                            </strong>
                          </div>
                        </div>
                      </div>

                      {/* Dados Operacionais e Monitoramento (Somente leitura para acompanhamento do Comercial) */}
                      <div className="p-4 rounded-xl border border-slate-200 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <h4 className="font-bold text-slate-900 text-sm">
                            Progresso da Expedição e Monitoramento
                          </h4>
                          {detailFreight.ordemCarregamentoNumero && (
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                              Ordem: {detailFreight.ordemCarregamentoNumero}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                          <div>
                            <span className="text-slate-400 block">Motorista</span>
                            <strong className="text-slate-800">
                              {detailFreight.motoristaNome || 'Aguardando Expedição'}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-400 block">Placa Veículo</span>
                            <strong className="text-slate-800">
                              {detailFreight.placaVeiculo || '—'}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-400 block">Videochamada</span>
                            <strong className="text-slate-800">
                              {detailFreight.checklistFechamento?.videochamadaRealizada
                                ? 'Realizada'
                                : 'Pendente'}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-400 block">Verificações Exp.</span>
                            <strong className="text-slate-800">
                              {detailFreight.checklistConcluidosCount}/5 concluídas
                            </strong>
                          </div>
                        </div>
                        {detailFreight.ultimaLocalizacaoInformada && (
                          <div className="pt-2 border-t border-slate-100">
                            <span className="text-slate-400 block">
                              Última localização informada ao Monitoramento:
                            </span>
                            <strong className="text-slate-900">
                              {detailFreight.ultimaLocalizacaoInformada}
                            </strong>{' '}
                            <span className="text-slate-400">
                              ({detailFreight.ultimaLocalizacaoAtualizadaEm})
                            </span>
                          </div>
                        )}
                      </div>

                      {(detailFreight.comercialScriptRef ||
                        detailFreight.motoristaTelefone ||
                        detailFreight.emergenciaNome ||
                        detailFreight.emergenciaTelefone ||
                        detailFreight.favorecidoPagamento ||
                        detailFreight.chavePix ||
                        detailFreight.bancoPagamento ||
                        detailFreight.condicoesPagamento ||
                        detailFreight.observacoes) && (
                        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2 text-xs">
                          <h4 className="font-bold text-slate-900 text-sm">
                            Dados de Pagamento, Contato e Observações
                          </h4>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                            {detailFreight.comercialScriptRef && (
                              <div>
                                <span className="text-slate-400 block">Comercial (Script)</span>
                                <strong className="text-slate-800">{detailFreight.comercialScriptRef}</strong>
                              </div>
                            )}
                            {detailFreight.motoristaTelefone && (
                              <div>
                                <span className="text-slate-400 block">Tel. Motorista</span>
                                <strong className="text-slate-800">{detailFreight.motoristaTelefone}</strong>
                              </div>
                            )}
                            {(detailFreight.emergenciaNome || detailFreight.emergenciaTelefone) && (
                              <div>
                                <span className="text-slate-400 block">Emergência</span>
                                <strong className="text-slate-800">
                                  {[detailFreight.emergenciaNome, detailFreight.emergenciaTelefone]
                                    .filter(Boolean)
                                    .join(' • ')}
                                </strong>
                              </div>
                            )}
                            {detailFreight.favorecidoPagamento && (
                              <div>
                                <span className="text-slate-400 block">Favorecido</span>
                                <strong className="text-slate-800">{detailFreight.favorecidoPagamento}</strong>
                              </div>
                            )}
                            {detailFreight.chavePix && (
                              <div>
                                <span className="text-slate-400 block">
                                  Chave PIX{detailFreight.tipoChavePix ? ` (${detailFreight.tipoChavePix})` : ''}
                                </span>
                                <strong className="text-slate-800">{detailFreight.chavePix}</strong>
                              </div>
                            )}
                            {detailFreight.bancoPagamento && (
                              <div>
                                <span className="text-slate-400 block">Banco</span>
                                <strong className="text-slate-800">{detailFreight.bancoPagamento}</strong>
                              </div>
                            )}
                            {detailFreight.condicoesPagamento && (
                              <div>
                                <span className="text-slate-400 block">Pagamento</span>
                                <strong className="text-slate-800">{detailFreight.condicoesPagamento}</strong>
                              </div>
                            )}
                            {detailFreight.observacoes && (
                              <div className="col-span-2 sm:col-span-3">
                                <span className="text-slate-400 block">Observações</span>
                                <strong className="text-slate-800">{detailFreight.observacoes}</strong>
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* 2027 Panel: Classificação, CT-e com Numeração & XML, Última Data do Frete e Custos Frota Própria */}
                      <FreightCteAndFleetPanel
                        freight={detailFreight}
                        onFreightUpdated={(updated) => {
                          setDetailFreight(updated);
                          setItems((prev) =>
                            prev.map((f) => (f.id === updated.id ? updated : f))
                          );
                          notifyOtherModulesOfMutation(updated);
                        }}
                      />
                    </>
                  )}

                  {detailTab === 'ANEXOS' && (
                    <FreightDocumentsManager
                      freight={detailFreight}
                      currentUser={currentUser}
                      savedAttachments={detailAnexos}
                      canVerify={false}
                      onAttachmentsUpdated={(attachments, updatedFreight) => {
                        setDetailAnexos(attachments);
                        if (updatedFreight) {
                          setDetailFreight(updatedFreight);
                          setItems((prev) =>
                            prev.map((f) => (f.id === updatedFreight.id ? updatedFreight : f))
                          );
                          notifyOtherModulesOfMutation(updatedFreight);
                        }
                      }}
                    />
                  )}

                  {detailTab === 'COMENTARIOS' && (
                    <div className="space-y-4">
                      <form onSubmit={handlePostComment} className="flex gap-2">
                        <input
                          type="text"
                          value={newCommentText}
                          onChange={(e) => setNewCommentText(e.target.value)}
                          placeholder="Escrever observação ou alinhamento para a Expedição / Monitoramento..."
                          className="flex-1 px-3.5 py-2 border border-slate-300 rounded-lg text-xs"
                        />
                        <button
                          type="submit"
                          disabled={postingComment || !newCommentText.trim()}
                          className="px-4 py-2 rounded-lg bg-[#FFD400] hover:bg-[#F2C900] text-slate-950 font-bold text-xs disabled:opacity-50 cursor-pointer"
                        >
                          Enviar
                        </button>
                      </form>

                      {detailComentarios.length === 0 ? (
                        <div className="py-8 text-center text-xs text-slate-400">
                          Nenhum comentário registrado neste frete.
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {detailComentarios.map((c) => (
                            <div
                              key={c.id}
                              className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-slate-900">
                                  {c.authorName}{' '}
                                  <span className="font-normal text-slate-500">
                                    ({c.sector})
                                  </span>
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  {c.createdAtFormatted}
                                </span>
                              </div>
                              <p className="text-slate-700">{c.text}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {detailTab === 'HISTORICO' && (
                    <div className="space-y-3">
                      {detailHistorico.map((h) => (
                        <div
                          key={h.id}
                          className="flex items-start gap-3 p-3 rounded-xl border border-slate-200/80 text-xs"
                        >
                          <div className="w-2 h-2 rounded-full bg-slate-400 mt-1.5 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-slate-900">{h.summary}</span>
                              <span className="text-[11px] text-slate-400 shrink-0">
                                {h.timestampFormatted}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Autor: {h.actorName} ({h.actorSector})
                              {h.horarioRealEvento &&
                                h.horarioRealEvento !== h.timestampFormatted && (
                                  <span className="ml-2 text-slate-700 font-semibold">
                                    • Horário real: {h.horarioRealEvento}
                                  </span>
                                )}
                            </div>
                            {h.reason && (
                              <div className="mt-1 p-2 rounded bg-amber-50 text-amber-900 text-[11px]">
                                <strong>Observação / Motivo:</strong> {h.reason}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Drawer Footer Actions */}
                <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(detailFreight)}
                      className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Editar Comercial
                    </button>

                    {canTransfer && (
                      <button
                        type="button"
                        onClick={() => {
                          setTransferTargetUserId('');
                          setTransferModalOpen(true);
                        }}
                        className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 flex items-center gap-1.5 cursor-pointer"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        Transferir
                      </button>
                    )}

                    {canCancel && detailFreight.situacaoComercial !== 'CANCELADO' && (
                      <button
                        type="button"
                        onClick={() => setCancelModalOpen(true)}
                        className="px-3.5 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-700 flex items-center gap-1.5 cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        Cancelar Frete
                      </button>
                    )}

                    {canDeleteFreight(currentUser, detailFreight) && (<button
                      type="button"
                      onClick={() => setConfirmDeleteFreight(detailFreight)}
                      className="px-3.5 py-2 rounded-lg border border-red-300 bg-white hover:bg-red-50 text-xs font-semibold text-red-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Excluir
                    </button>)}
                  </div>

                  <div className="flex items-center gap-2">
                    {(detailFreight.situacaoComercial === 'EM_NEGOCIACAO' ||
                      detailFreight.situacaoComercial === 'CONTRATADO' ||
                      detailFreight.devolvidoParaCorrecao) && (
                      <button
                        type="button"
                        onClick={() =>
                          handleCommercialStageChange(detailFreight, 'AGUARDANDO_EXPEDICAO')
                        }
                        className="px-4 py-2 rounded-lg bg-[#FFD400] hover:bg-[#F2C900] text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Confirmar contratação e enviar à Expedição
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* MODAL DE TRANSFERÊNCIA DE RESPONSABILIDADE COMERCIAL */}
      {transferModalOpen && detailFreight && (() => {
        const df: any = detailFreight;
        const target = comercialOperators.find((op) => op.id === transferTargetUserId);
        const currentName = df.comercialResponsavelNome || df.comercialResponsavel || currentUser.name;
        const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
        const Face = ({ name, avatar, size = 44 }: { name: string; avatar?: string; size?: number }) =>
          avatar ? (
            <img src={avatar} alt="" className="rounded-full object-cover ring-2 ring-white shadow" style={{ width: size, height: size }} />
          ) : (
            <span className="grid place-items-center rounded-full bg-slate-900 text-[#FFD400] font-black ring-2 ring-white shadow" style={{ width: size, height: size, fontSize: size * 0.34 }}>{initials(name || '?')}</span>
          );
        return (
          <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4" onClick={() => !actionBusy && setTransferModalOpen(false)}>
            <div role="dialog" aria-modal="true" aria-label="Transferir responsabilidade comercial" onClick={(e) => e.stopPropagation()} className="bg-white w-full sm:max-w-xl max-h-[94dvh] flex flex-col rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden">
              <div className="relative bg-[radial-gradient(120%_160%_at_0%_0%,#1D2630_0%,#0B1015_60%,#05080B_100%)] px-5 sm:px-6 py-4 text-white">
                <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-transparent via-[#FFD400] to-transparent" />
                <button type="button" onClick={() => setTransferModalOpen(false)} aria-label="Fechar" className="absolute right-3 top-3 w-9 h-9 grid place-items-center rounded-full bg-white/10 hover:bg-white/20"><X className="w-4 h-4" /></button>
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#FFD400]">Transferir responsabilidade</p>
                <h3 className="mt-0.5 text-lg font-black">{detailFreight.protocol} · {df.clienteNomeFantasia || detailFreight.cliente}</h3>
                <p className="text-xs text-slate-300 truncate">{df.origemCidadeUf || '—'} → {df.destinoCidadeUf || '—'}{df.dataColetaIso ? ` · coleta ${String(df.dataColetaIso).slice(8, 10)}/${String(df.dataColetaIso).slice(5, 7)}` : ''}</p>
              </div>
              <form onSubmit={handleTransferSubmit} className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 space-y-4 text-sm">
                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-2"><span className="block text-slate-500 font-bold uppercase text-[9px]">Valor cliente</span><b className="text-slate-900">{df.valorCobradoClienteCentavos ? formatCentavosToBrl(df.valorCobradoClienteCentavos) : '—'}</b></div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-2 min-w-0"><span className="block text-slate-500 font-bold uppercase text-[9px]">Motorista</span><b className="block truncate text-slate-900">{df.motoristaNome || '—'}</b></div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-2 min-w-0"><span className="block text-slate-500 font-bold uppercase text-[9px]">Situação</span><b className="block truncate text-slate-900">{String(df.situacaoComercial || '—').replace(/_/g, ' ').toLowerCase()}</b></div>
                </div>

                <div className="flex items-center gap-3 rounded-2xl border border-slate-200 p-3">
                  <div className="flex flex-col items-center gap-1 w-20 text-center min-w-0">
                    <Face name={currentName} avatar={df.comercialResponsavelId === currentUser.id ? currentUser.avatar : undefined} />
                    <span className="text-[10px] font-bold text-slate-500 truncate w-full">{currentName.split(' ')[0]}</span>
                  </div>
                  <div className="flex-1 h-[2px] bg-gradient-to-r from-slate-200 via-[#FFD400] to-slate-200 relative"><span className="absolute left-1/2 -translate-x-1/2 -top-2.5 grid place-items-center w-5 h-5 rounded-full bg-[#FFD400] text-slate-950 text-xs font-black">→</span></div>
                  <div className="flex flex-col items-center gap-1 w-20 text-center min-w-0">
                    {target ? <Face name={target.name} avatar={target.avatar} /> : <span className="w-11 h-11 rounded-full border-2 border-dashed border-slate-300" />}
                    <span className="text-[10px] font-bold text-slate-700 truncate w-full">{target ? target.name.split(' ')[0] : 'Escolha'}</span>
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-slate-500">Novo responsável comercial *</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                    {comercialOperators.filter((op) => op.id !== df.comercialResponsavelId).map((op) => {
                      const on = op.id === transferTargetUserId;
                      return (
                        <button key={op.id} type="button" onClick={() => setTransferTargetUserId(op.id)} aria-pressed={on} className={`flex items-center gap-2.5 rounded-2xl border p-2.5 text-left transition ${on ? 'border-[#FFD400] bg-[#FFFBEA] ring-2 ring-[#FFD400]/40' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}>
                          <Face name={op.name} avatar={op.avatar} size={38} />
                          <span className="min-w-0 flex-1"><b className="block truncate text-[13px] text-slate-900">{op.name}</b><small className="block truncate text-[11px] text-slate-500">{op.roleTitle || op.department}</small></span>
                          {on && <CheckCircle2 className="w-5 h-5 shrink-0 text-amber-500" />}
                        </button>
                      );
                    })}
                    {!comercialOperators.length && <p className="text-xs text-slate-500">Nenhum colaborador do Comercial disponível.</p>}
                  </div>
                </div>

                <label className="block">
                  <span className="mb-1 block text-[11px] font-black uppercase tracking-wider text-slate-500">Motivo da transferência *</span>
                  <textarea rows={3} required maxLength={500} value={transferReason} onChange={(e) => setTransferReason(e.target.value)} placeholder="Ex.: cliente atendido pela carteira da Monica a partir de hoje." className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-base sm:text-sm focus:outline-none focus:border-[#FFD400] focus:ring-2 focus:ring-[#FFD400]/30" />
                  <span className="mt-1 block text-[11px] text-slate-500">Fica registrado no histórico do frete e na auditoria.</span>
                </label>

                <div className="sticky bottom-0 -mx-5 sm:-mx-6 px-5 sm:px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white border-t border-slate-100 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                  <button type="button" onClick={() => setTransferModalOpen(false)} className="px-4 py-2.5 rounded-xl border border-slate-300 font-bold text-slate-700 hover:bg-slate-50">Voltar</button>
                  <button type="submit" disabled={actionBusy || !transferTargetUserId || !transferReason.trim()} className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FFD400] text-slate-950 font-black shadow-sm hover:brightness-95 disabled:opacity-50">
                    {actionBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                    {target ? `Confirmar para ${target.name.split(' ')[0]}` : 'Confirmar transferência'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* MODAL DE CANCELAMENTO DE FRETE */}
      {cancelModalOpen && detailFreight && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-red-700">
              Cancelar Frete {detailFreight.protocol}
            </h3>
            <p className="text-xs text-slate-600">
              O registro será preservado para auditoria e poderá ser consultado usando o filtro
              &ldquo;Mostrar cancelados&rdquo;.
            </p>
            <form onSubmit={handleCancelSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Motivo Obrigatório do Cancelamento *
                </label>
                <textarea
                  rows={3}
                  required
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Descreva o motivo do cancelamento (mínimo 5 caracteres)..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCancelModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 font-semibold"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="px-4 py-2 rounded-lg bg-red-600 text-white font-bold"
                >
                  Confirmar Cancelamento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE REATIVAÇÃO DE FRETE COMERCIAL */}
      {reactivateFreight && (
        <CorporateModal
          isOpen={Boolean(reactivateFreight)}
          onClose={() => {
            setReactivateFreight(null);
            setReactivateReason('');
          }}
          title={`Reativar Frete ${reactivateFreight.protocol}`}
          subtitle={`Cliente: ${reactivateFreight.cliente} • Rota: ${reactivateFreight.origemCidadeUf} → ${reactivateFreight.destinoCidadeUf}`}
          maxWidth="md"
          footer={
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setReactivateFreight(null);
                  setReactivateReason('');
                }}
                className="px-3.5 py-2 text-xs font-bold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={reactivating || !reactivateReason.trim()}
                onClick={async () => {
                  if (!reactivateFreight || !reactivateReason.trim()) return;
                  setReactivating(true);
                  try {
                    const res = await apiReactivateFreight(reactivateFreight.id, {
                      reason: reactivateReason.trim(),
                      targetStage: reactivateFreight.preCancelOperacional || 'RECEBIDO',
                    });
                    if (!res.ok || !res.freight) {
                      reportErrorBanner(res.error || 'Erro ao reativar frete.');
                      return;
                    }
                    const updated = res.freight;
                    setItems((prev) =>
                      prev.map((item) => (item.id === updated.id ? updated : item))
                    );
                    if (detailFreight?.id === updated.id) {
                      setDetailFreight(updated);
                    }
                    setReactivateFreight(null);
                    setReactivateReason('');
                    showToast(`Frete ${updated.protocol} reativado com sucesso.`, {
                      type: 'success',
                      title: 'Concluído',
                    });
                    await fetchFreights(true);
                    notifyOtherModulesOfMutation(updated);
                  } catch (err) {
                    reportErrorBanner(
                      err instanceof Error ? err.message : 'Erro ao reativar frete.'
                    );
                  } finally {
                    setReactivating(false);
                  }
                }}
                className="px-4 py-2 text-xs font-extrabold text-[#080B0D] bg-[#FFD400] hover:bg-[#ffdf33] rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{reactivating ? 'Reativando...' : 'Confirmar Reativação'}</span>
              </button>
            </div>
          }
        >
          <div className="space-y-4 text-xs">
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-blue-900">
              A reativação restaurará o frete para a etapa comercial anterior (
              <strong>{reactivateFreight.preCancelComercial || 'EM_NEGOCIACAO'}</strong>),
              preservando seu código único ({reactivateFreight.protocol}), documentos,
              responsáveis e histórico integral de auditoria.
            </div>
            <div>
              <label className="block text-xs font-bold text-[#15191D] mb-1">
                Motivo da Reativação *
              </label>
              <textarea
                rows={3}
                value={reactivateReason}
                onChange={(e) => setReactivateReason(e.target.value)}
                placeholder="Informe a justificativa corporativa para reativar este frete..."
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs focus:outline-none focus:border-[#FFD400]"
              />
            </div>
          </div>
        </CorporateModal>
      )}

      {/* MODAL: IMPORTAÇÃO AUTORIZADA FRETEBRAS (CSV / JSON) */}
      {isFreteBrasImportOpen && (
        <CorporateModal
          isOpen={isFreteBrasImportOpen}
          onClose={() => setIsFreteBrasImportOpen(false)}
          title="Importar Fretes Externos — FreteBras (CSV / JSON)"
          subtitle="Importação autorizada via arquivo estruturado. Nenhum scraping ou acesso não autorizado é realizado."
          maxWidth="xl"
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <button
                type="button"
                onClick={() => setIsFreteBrasImportOpen(false)}
                className="px-4 py-2 rounded-xl border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={freteBrasImporting || freteBrasPreviewRows.length === 0}
                onClick={async () => {
                  setFreteBrasImporting(true);
                  setFreteBrasImportError(null);
                  try {
                    const res = await apiImportFreteBrasRows({
                      fileName: freteBrasFileName || 'importacao-fretebras',
                      rows: freteBrasPreviewRows.map((r) => ({
                        cliente: r.cliente,
                        clienteCnpj: r.clienteCnpj,
                        origemCidadeUf: r.origemCidadeUf,
                        destinoCidadeUf: r.destinoCidadeUf,
                        tipoCarga: r.tipoCarga,
                        pesoKg: r.pesoKg,
                        veiculoNecessario: r.veiculoNecessario,
                        valorCobradoClienteCentavos: r.valorCobradoReais
                          ? Math.round(r.valorCobradoReais * 100)
                          : undefined,
                        anuncioRef: r.anuncioRef,
                        linkOrigem: r.linkOrigem,
                        dataColetaIso: r.dataColetaIso,
                        dataContratacaoIso: r.dataContratacaoIso,
                        modalidadeExecucao: r.modalidadeExecucao,
                        observacoes: r.observacoes,
                      })),
                    });
                    if (!res.ok) {
                      setFreteBrasImportError(res.error || 'Erro ao importar registros.');
                      return;
                    }
                    setIsFreteBrasImportOpen(false);
                    showToast(
                      `${res.importedCount || 0} frete(s) FreteBras importado(s) com sucesso para a fila Comercial!`,
                      { type: 'success', title: 'Importação FreteBras' }
                    );
                    await fetchFreights(true);
                    notifyOtherModulesOfMutation(res.freights?.[0] || null);
                  } finally {
                    setFreteBrasImporting(false);
                  }
                }}
                className="px-5 py-2 rounded-xl bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] text-xs font-black disabled:opacity-50 cursor-pointer"
              >
                {freteBrasImporting
                  ? 'Importando...'
                  : `Confirmar Importação (${freteBrasPreviewRows.length})`}
              </button>
            </div>
          }
        >
          <div className="space-y-4 text-xs">
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950">
              Envie um arquivo <strong>.CSV</strong> ou <strong>.JSON</strong> exportado/preparado pela equipe com as colunas:{' '}
              <code className="bg-white/80 px-1 rounded">
                anuncioRef, cliente, origemCidadeUf, destinoCidadeUf, tipoCarga, pesoKg, veiculoNecessario, dataColetaIso, valorCobradoReais, modalidadeExecucao, linkOrigem
              </code>
              . Fretes originados na FreteBras podem ser executados por Frota Própria, Terceirizado, Autônomo ou Veículo Contratado.
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                Selecionar Arquivo (.csv ou .json)
              </label>
              <input
                type="file"
                accept=".csv,.json,text/csv,application/json"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setFreteBrasFileName(file.name);
                  setFreteBrasImportError(null);
                  try {
                    const text = await file.text();
                    let rows: typeof freteBrasPreviewRows = [];
                    if (file.name.toLowerCase().endsWith('.json')) {
                      const parsed = JSON.parse(text);
                      const list = Array.isArray(parsed) ? parsed : parsed.rows || parsed.fretes || [];
                      rows = list
                        .filter((r: any) => r && (r.cliente || r.origemCidadeUf))
                        .map((r: any) => ({
                          anuncioRef: r.anuncioRef || r.referencia || r.codigo || '',
                          linkOrigem: r.linkOrigem || r.link || '',
                          dataContratacaoIso: r.dataContratacaoIso || new Date().toISOString().slice(0, 10),
                          cliente: String(r.cliente || '').trim(),
                          clienteCnpj: r.clienteCnpj || r.cnpj || '',
                          origemCidadeUf: String(r.origemCidadeUf || r.origem || '').trim(),
                          destinoCidadeUf: String(r.destinoCidadeUf || r.destino || '').trim(),
                          tipoCarga: r.tipoCarga || r.carga || 'Carga Geral',
                          pesoKg: Number(r.pesoKg || r.peso || 0),
                          veiculoNecessario: r.veiculoNecessario || r.veiculo || '',
                          dataColetaIso: r.dataColetaIso || new Date().toISOString().slice(0, 10),
                          valorCobradoReais: Number(r.valorCobradoReais || r.valor || 0),
                          modalidadeExecucao: (r.modalidadeExecucao || 'TRANSPORTADOR_TERCEIRIZADO') as FreightExecutionModality,
                          observacoes: r.observacoes || '',
                        }));
                    } else {
                      const lines = text
                        .split(/\r?\n/)
                        .map((l) => l.trim())
                        .filter(Boolean);
                      if (lines.length < 2) {
                        setFreteBrasImportError('O arquivo CSV precisa conter cabeçalho e ao menos 1 linha.');
                        setFreteBrasPreviewRows([]);
                        return;
                      }
                      const sep = lines[0].includes(';') ? ';' : ',';
                      const headers = lines[0].split(sep).map((h) => h.trim().replace(/^"|"$/g, ''));
                      for (let i = 1; i < lines.length; i++) {
                        const cols = lines[i].split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
                        const obj: Record<string, string> = {};
                        headers.forEach((h, idx) => {
                          obj[h.toLowerCase()] = cols[idx] || '';
                        });
                        const cliente = obj.cliente || obj.embarcador || '';
                        const origem = obj.origemcidadeuf || obj.origem || '';
                        const destino = obj.destinocidadeuf || obj.destino || '';
                        if (!cliente && !origem) continue;
                        rows.push({
                          anuncioRef: obj.anuncioref || obj.referencia || obj.codigo || '',
                          linkOrigem: obj.linkorigem || obj.link || '',
                          dataContratacaoIso: obj.datacontratacaoiso || new Date().toISOString().slice(0, 10),
                          cliente: cliente || 'Cliente FreteBras',
                          clienteCnpj: obj.clientecnpj || obj.cnpj || '',
                          origemCidadeUf: origem,
                          destinoCidadeUf: destino,
                          tipoCarga: obj.tipocarga || obj.carga || 'Carga Geral',
                          pesoKg: Number(String(obj.pesokg || obj.peso || '0').replace(',', '.')) || 0,
                          veiculoNecessario: obj.veiculonecessario || obj.veiculo || '',
                          dataColetaIso: obj.datacoletaiso || new Date().toISOString().slice(0, 10),
                          valorCobradoReais:
                            Number(String(obj.valorcobradoreais || obj.valor || '0').replace(',', '.')) || 0,
                          modalidadeExecucao: (obj.modalidadeexecucao ||
                            'TRANSPORTADOR_TERCEIRIZADO') as FreightExecutionModality,
                          observacoes: obj.observacoes || '',
                        });
                      }
                    }
                    if (rows.length === 0) {
                      setFreteBrasImportError('Nenhum registro válido encontrado no arquivo.');
                    }
                    setFreteBrasPreviewRows(rows);
                  } catch {
                    setFreteBrasImportError('Não foi possível ler o arquivo selecionado. Verifique o formato CSV/JSON.');
                    setFreteBrasPreviewRows([]);
                  }
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white text-xs"
              />
            </div>

            {freteBrasImportError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 font-semibold">
                {freteBrasImportError}
              </div>
            )}

            {freteBrasPreviewRows.length > 0 && (
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-50 px-3 py-2 font-bold text-slate-800 border-b border-slate-200">
                  Pré-visualização ({freteBrasPreviewRows.length} frete(s) pronto(s) para importar)
                </div>
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                  {freteBrasPreviewRows.map((r, i) => (
                    <div key={i} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">
                          {r.anuncioRef ? `[${r.anuncioRef}] ` : ''}
                          {r.cliente}
                        </p>
                        <p className="text-[11px] text-slate-600">
                          {r.origemCidadeUf} → {r.destinoCidadeUf} • {r.tipoCarga}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[10px] shrink-0">
                        {r.modalidadeExecucao || 'TRANSPORTADOR_TERCEIRIZADO'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </CorporateModal>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE EXCLUSÃO DE FRETE */}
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
                Esta ação remove o cadastro comercial, histórico, anexos, projeção financeira e vínculos operacionais do servidor, ficando registrada na auditoria do sistema.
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
