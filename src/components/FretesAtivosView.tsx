import { MonitoraBadges } from './monitora/MonitoraBadges';
import { RouteStopsSummary } from './comercial/RouteStopsEditor';
import { UnitUnavailableBadge } from './UnitUnavailableBadge';
import { MON_STAGE_INFO } from '../lib/freightJourney';
import { ViagemBadge } from './viagens/ViagemBadge';
import { ViagensPainel } from './viagens/ViagensPainel';
import {CustomerCover} from './CustomerCover';
import { EmissionStatusBox } from './EmissionStatusBox';
import { isEmissionComplete } from '../lib/documentEmission';
import { ShareTrackingButton } from './ShareTrackingButton';
import { DriverGpsButton } from './DriverGpsButton';
import { PixPendenciaAlert } from './financeiro/PixPendencia';
import { buildLocationMapUrl } from '../lib/locationMap';
import {CarrierBrandLogo,CARRIER_BRANDS} from '../lib/carrierLogos';
import {useGlobalLoading} from './GlobalLoading';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Building2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  Flag,
  MapPin,
  Navigation,
  Phone,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Truck,
  Upload,
  User,
  X,
  Mail,
  FileText,
  Trash2,
  MessageCircle,
  IdCard,
  Receipt,
} from 'lucide-react';
import { DriverPhoto } from './drivers/DriverPhoto';
import {
  CarrierBrand,
  Employee,
  FreightAttachmentCategory,
  FreightCommercialOrigin,
  FreightExecutionModality,
  FreightRecord,
  MonitoringFreightStatus,
  OperationalUnit,
  UnifiedFreightAttachment,
  UnifiedFreightHistoryEntry,
  UnifiedFreightOccurrence,
  UnifiedFreightRecord,
} from '../types';
import {
  apiCreateCommercialFreight,
  apiDeleteFreight,
  apiDownloadFreightAttachment,
  apiExpedicaoAction,
  apiFetchFreightsList,
  apiMonitoramentoAction,
  apiRegisterFreightOccurrence,
  apiReopenFreight,
  apiResolveFreightOccurrence,
  apiTransferFreightResponsibility,
  apiUploadFreightAttachment,
  apiVerifyFreightAttachment,
  filterVisibleFreightOperators,
  formatCentavosToBrl,
  sanitizeApiErrorMessage,
} from '../lib/serverApi';
import { prepareMobileUploadFile } from '../lib/mobileFileHelper';
import { canDeleteFreight, canViewFinancialValuesAndStats } from '../lib/permissions';
import { emitPortalToast, PortalToastType } from './ui/GlobalToastViewport';
import {
  appQueryClient,
  FREIGHT_CACHE_TIMES,
  FREIGHT_PAGE_SIZE,
  fetchActiveFreightsQuery,
  fetchFinalizedFreightsQuery,
  fetchFreightDetailsQuery,
  fetchFreightOperatorsQuery,
  freightQueryKeys,
  invalidateFreightDetailCache,
  invalidateFreightQueriesAfterMutation,
} from '../lib/freightQueryCache';
import {
  canAccessComercialFreights,
  canAccessExpedicaoFreights,
  canOperateMonitoring,
  canTransferFreightResponsibility,
  canViewFreightTeam,
  hasFreightAlertAudience,
  hasPagePermission,
} from '../lib/permissions';
import {
  evaluateFreightAdiantamentoAlert,
  evaluateFreightSaldoAlert,
  type FreightAdiantamentoAlertResult,
  type FreightSaldoAlertResult,
} from '../lib/expeditionValidation';
import {
  formatSituacaoFinanceiraLabel,
  formatSituacaoMonitoramentoLabel,
} from './MeusFretesComercialView';
import { OrdemColetaModal } from './OrdemColetaDocument';
import { RpaModal } from './RpaModal';
import { ExportFreightScriptModal } from './ExportFreightScriptModal';
import { FreightCteAndFleetPanel } from './FreightCteAndFleetPanel';
import { CorporateModal } from './ui/CorporateModal';
import {
  COMMERCIAL_ORIGIN_LABELS,
  EXECUTION_MODALITY_LABELS,
  formatTextEmbeddedIsoDatesBr,
} from '../lib/freightClassificationLabels';
import './FretesAtivosView.css';

export type ActiveFreightStage =
  | 'Aguardando Liberação'
  | 'Em Trânsito (Adiant. Pago)'
  | 'Veículo Quebrado'
  | 'Entrega Concluída';

export interface ActiveFreightCardItem {
  id: string;
  code: string;
  empresaMarca: CarrierBrand;
  dataCarregamento: string;
  unidadeOperacional: OperationalUnit;
  comercialResponsavel: string;
  expedicaoResponsavel: string;
  cliente: string;
  telefoneCliente: string;
  motoristaNome: string;
  motoristaTelefone: string;
  emergenciaNome: string;
  emergenciaTelefone: string;
  createdAtDate: string;
  origem: string;
  destino: string;
  dataColeta: string;
  dataPrevisaoOuEntrega: string;
  stage: ActiveFreightStage;
  docsOk: ('CT-e OK' | 'MDF-e OK' | 'RPA OK')[];
  operador: string;
  valorFreteEmpresa: number;
  valorFreteMotorista: number;
  favorecido: string;
  tipoChavePix: 'CPF/CNPJ' | 'Celular' | 'E-mail' | 'Chave Aleatória';
  chavePix: string;
  banco: string;
}

export const INITIAL_ACTIVE_FREIGHTS: ActiveFreightCardItem[] = [];

const MONITORING_STAGES_ORDER: {
  id: MonitoringFreightStatus;
  label: string;
  shortLabel: string;
  badgeStyle: string;
}[] = [
  {
    id: 'NOVO_PARA_CARREGAR',
    label: MON_STAGE_INFO.NOVO_PARA_CARREGAR.label,
    shortLabel: MON_STAGE_INFO.NOVO_PARA_CARREGAR.curto,
    badgeStyle: 'bg-blue-100 text-blue-900 border-blue-300',
  },
  {
    id: 'EM_DESLOCAMENTO_COLETA',
    label: MON_STAGE_INFO.EM_DESLOCAMENTO_COLETA.label,
    shortLabel: MON_STAGE_INFO.EM_DESLOCAMENTO_COLETA.curto,
    badgeStyle: 'bg-sky-100 text-sky-900 border-sky-300',
  },
  {
    id: 'NO_LOCAL_COLETA',
    label: MON_STAGE_INFO.NO_LOCAL_COLETA.label,
    shortLabel: MON_STAGE_INFO.NO_LOCAL_COLETA.curto,
    badgeStyle: 'bg-indigo-100 text-indigo-900 border-indigo-300',
  },
  {
    id: 'AGUARDANDO_EMISSAO',
    label: MON_STAGE_INFO.AGUARDANDO_EMISSAO.label,
    shortLabel: MON_STAGE_INFO.AGUARDANDO_EMISSAO.curto,
    badgeStyle: 'bg-orange-100 text-orange-900 border-orange-300',
  },
  {
    id: 'CARREGADO_EM_TRANSPORTE',
    label: MON_STAGE_INFO.CARREGADO_EM_TRANSPORTE.label,
    shortLabel: MON_STAGE_INFO.CARREGADO_EM_TRANSPORTE.curto,
    badgeStyle: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  {
    id: 'NO_LOCAL_ENTREGA',
    label: MON_STAGE_INFO.NO_LOCAL_ENTREGA.label,
    shortLabel: MON_STAGE_INFO.NO_LOCAL_ENTREGA.curto,
    badgeStyle: 'bg-purple-100 text-purple-900 border-purple-300',
  },
  {
    id: 'ENTREGUE',
    label: MON_STAGE_INFO.ENTREGUE.label,
    shortLabel: MON_STAGE_INFO.ENTREGUE.curto,
    badgeStyle: 'bg-teal-100 text-teal-900 border-teal-300',
  },
  {
    id: 'FINALIZADO',
    label: MON_STAGE_INFO.FINALIZADO.label,
    shortLabel: MON_STAGE_INFO.FINALIZADO.curto,
    badgeStyle: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  },
];

function getMonitoringBadgeStyle(status?: MonitoringFreightStatus): string {
  const found = MONITORING_STAGES_ORDER.find((s) => s.id === status);
  return found ? found.badgeStyle : 'bg-gray-100 text-gray-700 border-gray-300';
}

/** Tipo de pagamento do frete: "Integral (100%)" ou "70% adiantamento / 30% saldo", conforme o escolhido. */
function describePaymentType(f: { configuracaoPagamento?: { adiantamentoPercentual?: number; saldoPercentual?: number; preset?: string } | null; condicoesPagamento?: string }): string {
  const c = f.configuracaoPagamento;
  if (c && (Number(c.adiantamentoPercentual) > 0 || Number(c.saldoPercentual) > 0)) {
    const a = Math.round(Number(c.adiantamentoPercentual) || 0);
    const sp = Math.round(Number(c.saldoPercentual) || 0);
    if (a >= 100 || sp <= 0) return 'Integral (100%)';
    if (a <= 0) return 'Integral na entrega (100%)';
    return `${a}% adiantamento / ${sp}% saldo`;
  }
  const txt = String(f.condicoesPagamento || '').trim();
  return txt ? txt.slice(0, 60) : 'A definir';
}

function getNextMonitoringStage(
  current?: MonitoringFreightStatus
): MonitoringFreightStatus | null {
  switch (current) {
    case 'NAO_LIBERADO':
      return 'NOVO_PARA_CARREGAR';
    case 'NOVO_PARA_CARREGAR':
      return 'EM_DESLOCAMENTO_COLETA';
    case 'EM_DESLOCAMENTO_COLETA':
      return 'NO_LOCAL_COLETA';
    case 'NO_LOCAL_COLETA':
      return 'AGUARDANDO_EMISSAO';
    case 'AGUARDANDO_EMISSAO':
      return 'CARREGADO_EM_TRANSPORTE';
    case 'CARREGADO_EM_TRANSPORTE':
      return 'NO_LOCAL_ENTREGA';
    case 'NO_LOCAL_ENTREGA':
      return 'ENTREGUE';
    case 'ENTREGUE':
      return 'FINALIZADO';
    default:
      return null;
  }
}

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

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'OP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getFreightTone(status?: MonitoringFreightStatus): string {
  switch (status) {
    case 'NOVO_PARA_CARREGAR': return 'blue';
    case 'EM_DESLOCAMENTO_COLETA': return 'sky';
    case 'NO_LOCAL_COLETA': return 'indigo';
    case 'AGUARDANDO_EMISSAO': return 'yellow';
    case 'CARREGADO_EM_TRANSPORTE': return 'yellow';
    case 'NO_LOCAL_ENTREGA':
    case 'ENTREGUE': return 'teal';
    case 'FINALIZADO': return 'green';
    default: return 'gray';
  }
}

const CARD_STAGES = ['NOVO_PARA_CARREGAR', 'EM_DESLOCAMENTO_COLETA', 'NO_LOCAL_COLETA', 'AGUARDANDO_EMISSAO', 'CARREGADO_EM_TRANSPORTE', 'NO_LOCAL_ENTREGA', 'ENTREGUE', 'FINALIZADO'] as const;

function FreightCard({
  freight: f,
  userId,
  selected,
  showPendingOrderBadge,
  saldoAlert,
  adiantAlert,
  onOpen,
  onViewScript,
  onDelete,
}: {
  freight: UnifiedFreightRecord;
  userId: string;
  selected: boolean;
  showPendingOrderBadge?: boolean;
  saldoAlert?: FreightSaldoAlertResult;
  adiantAlert?: FreightAdiantamentoAlertResult;
  onOpen: (event: React.SyntheticEvent<HTMLElement>) => void;
  onViewScript?: () => void;
  onDelete?: () => void;
}) {
  const stageIdx = Math.max(0, CARD_STAGES.indexOf(f.situacaoMonitoramento as (typeof CARD_STAGES)[number]));
  const StatusIcon = f.situacaoMonitoramento === 'FINALIZADO' ? CheckCircle2 : f.situacaoMonitoramento === 'EM_DESLOCAMENTO_COLETA' ? Navigation : Truck;
  const activePaymentAlert =
    adiantAlert?.level === 'ADIANTAMENTO_ATRASADO_6H'
      ? 'ADIANTAMENTO_ATRASADO_6H'
      : saldoAlert && saldoAlert.level !== 'NONE'
      ? saldoAlert.level
      : undefined;
  return <article tabIndex={0} onClick={event=>{if(!(event.target as HTMLElement).closest('button,a,input,select,textarea'))onOpen(event);}} onKeyDown={event=>{if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();onOpen(event);}}} className="fa-freight-card" data-tone={getFreightTone(f.situacaoMonitoramento)} data-saldo-alert={activePaymentAlert} data-selected={selected} aria-label={`Frete ${f.protocol}`}>
    <CustomerCover customer={f.cliente} userId={userId}/>
    <PixPendenciaAlert pendencia={f.pixPendencia} freightId={f.id} protocol={f.protocol} userId={userId} mode="operacao" compact motoristaNome={f.motoristaNome} motoristaTelefone={f.motoristaTelefone} />
    {activePaymentAlert === 'ADIANTAMENTO_ATRASADO_6H' && (
      <div className="mx-3.5 mt-3 px-2.5 py-1.5 rounded-lg bg-[#C81E1E] text-white text-[11px] font-black flex items-center gap-1.5 shadow-2xs">
        <AlertTriangle size={13} className="shrink-0" />
        <span className="truncate">
          Adiantamento atrasado (&gt; 6h){adiantAlert?.delayLabel ? ` • ${adiantAlert.delayLabel}` : ''}
        </span>
      </div>
    )}
    {activePaymentAlert === 'SALDO_ATRASADO_24H' && (
      <div className="mx-3.5 mt-3 px-2.5 py-1.5 rounded-lg bg-[#C81E1E] text-white text-[11px] font-black flex items-center gap-1.5 shadow-2xs">
        <AlertTriangle size={13} className="shrink-0" />
        <span className="truncate">
          Saldo atrasado (&gt; 24h){saldoAlert?.delayLabel ? ` • ${saldoAlert.delayLabel}` : ''}
        </span>
      </div>
    )}
    {activePaymentAlert === 'PENDENTE_SALDO' && (
      <div className="mx-3.5 mt-3 px-2.5 py-1.5 rounded-lg bg-[#FFD400] text-[#080B0D] border border-amber-500 text-[11px] font-black flex items-center gap-1.5 shadow-2xs">
        <Clock size={13} className="shrink-0" />
        <span className="truncate">
          Pendência de Saldo
          {saldoAlert?.vencimentoFormatted && saldoAlert.vencimentoFormatted !== 'Não definido'
            ? ` • Venc.: ${saldoAlert.vencimentoFormatted}`
            : ''}
        </span>
      </div>
    )}
    <div className="fa-card-top"><div className="fa-protocol"><span className="fa-protocol-icon"><Truck size={15} /></span>{f.protocol}<ViagemBadge protocolo={f.viagemProtocolo} ordem={f.viagemOrdem} /><MonitoraBadges monitora={f.monitora} /><UnitUnavailableBadge unit={f.unidadeOperacional} compact className="ml-1" /></div></div>
    <div className="fa-stage" role="status" aria-label={`Situação: ${formatSituacaoMonitoramentoLabel(f.situacaoMonitoramento)}`}><span className="fa-stage-icon"><StatusIcon size={18} /></span><div className="fa-stage-text"><small>Situação agora</small><strong>{formatSituacaoMonitoramentoLabel(f.situacaoMonitoramento)}</strong></div><span className="fa-stage-step">{stageIdx + 1}/{CARD_STAGES.length}</span><span className="fa-stage-bar" aria-hidden="true">{CARD_STAGES.map((st, i) => <i key={st} data-on={i <= stageIdx} />)}</span></div>
    <div className="flex flex-wrap items-center gap-1 px-0.5">
      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${COMMERCIAL_ORIGIN_LABELS[f.origemComercial || 'CLIENTE_DIRETO'].badgeClass}`}>
        {COMMERCIAL_ORIGIN_LABELS[f.origemComercial || 'CLIENTE_DIRETO'].short}
      </span>
      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${EXECUTION_MODALITY_LABELS[f.modalidadeExecucao || 'TRANSPORTADOR_TERCEIRIZADO'].badgeClass}`}>
        {EXECUTION_MODALITY_LABELS[f.modalidadeExecucao || 'TRANSPORTADOR_TERCEIRIZADO'].short}
      </span>
      {f.cteControle?.numero && (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
          CT-e {f.cteControle.numero}
        </span>
      )}
    </div>
    <div className="fa-card-customer"><span className="fa-icon-tile"><Building2 size={17} /></span><div className="min-w-0 flex-1"><span className="fa-label">Cliente</span><h2 className="fa-customer-name">{f.cliente}</h2></div></div>
    <div className="fa-card-route"><div><span className="fa-route-point" aria-hidden="true"/><div><span className="fa-label">Origem</span><strong>{f.origemCidadeUf}</strong></div></div><div><span className="fa-route-point fa-route-point--destination" aria-hidden="true"/><div><span className="fa-label">Destino</span><strong>{f.destinoCidadeUf}</strong></div></div></div>
    <div className="fa-data-grid">
      <div className="fa-data-item"><span className="fa-icon-tile"><Calendar size={15} /></span><div className="min-w-0"><span className="fa-label">Coleta</span><strong>{formatIsoDateBr(f.dataColetaIso)}</strong></div></div>
      <div className="fa-data-item"><span className="fa-icon-tile" style={{color:'#e11d48',background:'#fff1f2'}}><Flag size={15} /></span><div className="min-w-0"><span className="fa-label">Previsão de entrega</span><strong>{formatIsoDateBr(f.dataEntregaPrevistaIso)}</strong></div></div>
      <div className="fa-data-item"><span className="fa-driver-avatar"><User size={16} /></span><div className="min-w-0"><span className="fa-label">Motorista</span><strong>{f.motoristaNome || 'Não informado'}</strong>{f.motoristaTelefone ? <a className="fa-card-phone" href={`tel:${f.motoristaTelefone.replace(/\D/g,'')}`}><Phone size={10} />{f.motoristaTelefone}</a> : <span className="fa-card-phone">Telefone não informado</span>}</div></div>
      <div className="fa-data-item"><span className="fa-icon-tile"><Truck size={16} /></span><div className="min-w-0"><span className="fa-label">Veículo / Placas</span><strong className="font-mono">{f.placaVeiculo || 'Não informada'}{f.placaCarreta && <><br />{f.placaCarreta}</>}</strong></div></div>
    </div>
    <div className="fa-card-location"><MapPin size={18} /><div className="min-w-0"><span className="fa-label">Última localização informada</span><p>{f.ultimaLocalizacaoInformada || 'Localização ainda não informada'}</p>{f.ultimaLocalizacaoAtualizadaEm && <time>{f.ultimaLocalizacaoAtualizadaEm}</time>}</div></div>
    {showPendingOrderBadge && f.ordemColetaPendente && !f.ordemCarregamentoNumero && <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1"><Clock size={12} />Ordem de coleta pendente</p>}
    {f.ocorrenciasAbertasCount > 0 && <p className="fa-card-warning"><AlertCircle size={12} />{f.ocorrenciasAbertasCount} ocorrência(s) em aberto</p>}
    <div className="fa-card-footer"><div className="fa-card-operator"><span className="fa-label">Operador responsável</span><strong title={f.monitoramentoResponsavelNome || undefined}>{f.monitoramentoResponsavelNome || 'Não atribuído'}</strong></div><div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0">{onDelete && <button type="button" onClick={(e) => { e.stopPropagation(); onDelete(); }} className="p-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer" title="Excluir frete permanentemente" aria-label={`Excluir frete ${f.protocol}`}><Trash2 size={14} /></button>}{onViewScript && <button type="button" onClick={(e) => { e.stopPropagation(); onViewScript(); }} className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[#080B0D] text-[11px] font-extrabold cursor-pointer" title="Gerar script para Rodovar Monitora" aria-label={`Ver script do frete ${f.protocol}`}><FileText size={13} />Ver Script</button>}<ShareTrackingButton freightId={f.id} protocol={f.protocol} cliente={f.clienteNomeFantasia || f.cliente} destino={f.destinoCidadeUf} /><DriverGpsButton freightId={f.id} protocol={f.protocol} compact /><button type="button" className="fa-details-button" onClick={onOpen} aria-label={`Ver detalhes do frete ${f.protocol}`} aria-expanded={selected} aria-controls="active-freight-detail"><Eye size={14} />Ver detalhes</button></div></div>
  </article>;
}

const onlyDigits = (v?: string) => String(v || '').replace(/\D/g, '');
const fmtCpf = (v?: string) => {
  const d = onlyDigits(v);
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : v || '';
};
const waLink = (tel?: string) => {
  const d = onlyDigits(tel);
  return d.length >= 10 ? `https://wa.me/${d.startsWith('55') ? d : `55${d}`}` : '';
};

/** Lateral da janela do frete: ficha do motorista, rota e datas em formato compacto (cabe sem rolar). */
function FreightHero({ freight: f, canEditPhoto }: { freight: UnifiedFreightRecord; canEditPhoto?: boolean }) {
  const wa = waLink(f.motoristaTelefone);
  const cell = (label: string, value: React.ReactNode, icon: React.ReactNode) => (
    <div className="flex items-center gap-2.5 min-w-0">
      <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">{icon}</span>
      <div className="min-w-0 flex-1">
        <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 truncate">{label}</span>
        <strong className="block text-[13.5px] font-extrabold text-[#0F1419] truncate" title={typeof value === 'string' ? value : undefined}>{value}</strong>
      </div>
    </div>
  );
  return (
    <div className="flex flex-col gap-2.5 min-w-0">
      {/* Ficha do motorista */}
      <section className="relative overflow-hidden rounded-2xl bg-[radial-gradient(130%_160%_at_0%_0%,#1E2833_0%,#0B1015_60%,#05080B_100%)] text-white p-3.5 shadow-lg min-w-0">
        <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full bg-[#FFD400]/10 blur-2xl" aria-hidden="true" />
        <span className="relative inline-flex items-center gap-1.5 text-[10.5px] font-black uppercase tracking-[0.18em] text-[#FFD400]">
          <IdCard className="w-3.5 h-3.5" /> Ficha do motorista
        </span>
        <div className="relative mt-2.5 flex gap-3.5 items-center">
          <DriverPhoto cpf={f.motoristaCpf} nome={f.motoristaNome} size={64} editable={canEditPhoto} />
          <div className="min-w-0 flex-1">
            <h3 className="text-[17px] leading-tight font-black tracking-tight break-words line-clamp-2">
              {f.motoristaNome || 'Motorista não informado'}
            </h3>
            <div className="mt-1 grid gap-0.5 text-[12px] text-slate-300">
              {f.motoristaCpf && <span className="truncate">CPF <strong className="text-white font-mono">{fmtCpf(f.motoristaCpf)}</strong></span>}
              {f.motoristaCnh && <span className="truncate">CNH <strong className="text-white font-mono">{f.motoristaCnh}</strong></span>}
              {f.transportadorNome && <span className="truncate" title={f.transportadorNome}>Transp. <strong className="text-white">{f.transportadorNome}</strong></span>}
            </div>
          </div>
        </div>
        {!f.motoristaNome && <p className="relative mt-2 text-xs text-slate-300">A Expedição ainda não informou o motorista.</p>}
        <div className="relative mt-3 flex flex-wrap gap-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFD400] text-[#080B0D] px-2.5 py-1.5 text-[12.5px] font-black font-mono">
            <Truck className="w-3.5 h-3.5" /> {f.placaVeiculo || 'Sem placa'}
            {f.placaCarreta ? ` · ${f.placaCarreta}` : ''}
          </span>
          {f.motoristaTelefone && (
            <a href={`tel:${onlyDigits(f.motoristaTelefone)}`} className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 px-2.5 py-1.5 text-[12.5px] font-extrabold transition" title="Ligar">
              <Phone className="w-3.5 h-3.5 text-[#FFD400]" /> {f.motoristaTelefone}
            </a>
          )}
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-white px-2.5 py-1.5 text-[12.5px] font-extrabold transition">
              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
            </a>
          )}
        </div>
      </section>

      {/* Rota e datas */}
      <section className="rounded-2xl bg-white border border-slate-200 p-3.5 shadow-sm flex flex-col gap-3 min-w-0">
        <div className="flex items-stretch gap-3">
          <div className="flex flex-col items-center pt-1" aria-hidden="true">
            <span className="w-3 h-3 rounded-full border-[3px] border-[#080B0D] bg-white" />
            <span className="flex-1 w-0.5 my-1 bg-gradient-to-b from-[#080B0D] to-[#FFD400]" />
            <MapPin className="w-4 h-4 text-[#E5A800]" />
          </div>
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="min-w-0">
              <span className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Coleta</span>
              <strong className="block text-[16px] font-black text-[#0F1419] truncate" title={f.origemCidadeUf}>{f.origemCidadeUf || '—'}</strong>
              {f.enderecoColeta && <span className="block text-[12px] text-slate-500 truncate" title={f.enderecoColeta}>{f.enderecoColeta}</span>}
            </div>
            <div className="min-w-0">
              <span className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Entrega</span>
              <strong className="block text-[16px] font-black text-[#0F1419] truncate" title={f.destinoCidadeUf}>{f.destinoCidadeUf || '—'}</strong>
              {f.enderecoEntrega && <span className="block text-[12px] text-slate-500 truncate" title={f.enderecoEntrega}>{f.enderecoEntrega}</span>}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-2 gap-y-2.5 border-t border-slate-100 pt-3 min-w-0">
          {cell('Coleta', formatIsoDateBr(f.dataColetaIso), <Calendar size={15} />)}
          {cell('Entrega prev.', formatIsoDateBr(f.dataEntregaPrevistaIso), <Flag size={15} className="text-rose-600" />)}
          {/* Monitoramento fica só no bloco da equipe (Comercial / Expedição / Monitoramento), sem repetir aqui */}
          <div className="col-span-2 min-w-0">{cell('Cliente', f.clienteNomeFantasia || f.cliente || '—', <Building2 size={15} />)}</div>
        </div>
      </section>
    </div>
  );
}

function FreightOverview({
  freight: f,
  canSeeSaldoAlerts,
  onOpenClientTab,
  onSaveManualLocation,
}: {
  freight: UnifiedFreightRecord;
  canSeeSaldoAlerts?: boolean;
  onOpenClientTab?: () => void;
  /** Monitoramento: grava a localização do motorista à mão (quando ele informa por telefone/WhatsApp) */
  onSaveManualLocation?: (texto: string) => Promise<boolean>;
}) {
  const [manualOpen, setManualOpen] = useState(false);
  const [manualText, setManualText] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const viaGps = /GPS do motorista/i.test(f.ultimaLocalizacaoAtualizadaPor || '');
  const saldoAlert = canSeeSaldoAlerts ? evaluateFreightSaldoAlert(f) : null;
  const adiantAlert = canSeeSaldoAlerts ? evaluateFreightAdiantamentoAlert(f) : null;
  const cliCnpj = f.clienteCnpj || f.remetenteCnpjCpf || '—';
  const cliIe = f.clienteInscricaoEstadual || f.remetenteIe || '—';
  const cliResp = f.clienteResponsavel || f.clienteContato || '—';
  const cliTel = f.clienteTelefone || f.remetenteTelefone || '—';
  const cliEmail = f.clienteEmail || '—';
  const cliEnd =
    f.clienteEndereco ||
    f.remetenteEndereco ||
    (f.enderecoColeta
      ? `${f.enderecoColeta}${f.origemCidadeUf ? ` — ${f.origemCidadeUf}` : ''}`
      : '—');
  const cliObs = f.clienteObservacoes || f.condicoesComerciais || '—';

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-3.5">
        <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-100 pb-2.5">
          <h3 className="text-sm font-extrabold text-[#15191D]">Informações principais</h3>
          {adiantAlert?.level === 'ADIANTAMENTO_ATRASADO_6H' ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#C81E1E] text-white text-[11px] font-black">
              <AlertTriangle size={12} />
              Adiantamento Atrasado (&gt; 6h) • {adiantAlert.delayLabel}
            </span>
          ) : saldoAlert?.level === 'SALDO_ATRASADO_24H' ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#C81E1E] text-white text-[11px] font-black">
              <AlertTriangle size={12} />
              Saldo Atrasado (&gt; 24h) • {saldoAlert.delayLabel}
            </span>
          ) : saldoAlert?.level === 'PENDENTE_SALDO' ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FFD400] text-[#080B0D] border border-amber-500 text-[11px] font-black">
              <Clock size={12} />
              Pendência de Saldo
            </span>
          ) : (
            <span className="text-xs font-bold text-slate-500">
              Financeiro: {formatSituacaoFinanceiraLabel(f.situacaoFinanceira)}
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="flex items-start gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <Truck size={16} />
            </span>
            <div className="min-w-0">
              <span className="block text-xs text-slate-500 font-medium">Protocolo</span>
              <strong className="text-sm font-bold text-[#15191D]">{f.protocol}<ViagemBadge protocolo={f.viagemProtocolo} ordem={f.viagemOrdem} /><MonitoraBadges monitora={f.monitora} /><UnitUnavailableBadge unit={f.unidadeOperacional} compact className="ml-1" /></strong>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <Building2 size={16} />
            </span>
            <div className="min-w-0">
              <span className="block text-xs text-slate-500 font-medium">Cliente</span>
              <strong className="text-sm font-bold text-[#15191D] break-words">{f.cliente}</strong>
              {f.clienteNomeFantasia && (
                <span className="block text-[11px] font-semibold text-slate-500">
                  Fantasia: {f.clienteNomeFantasia}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-start gap-2.5 sm:col-span-2">
            <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 border border-amber-200/60 flex items-center justify-center shrink-0">
              <MapPin size={16} />
            </span>
            <div className="min-w-0">
              <span className="block text-xs text-slate-500 font-medium">Rota da Operação</span>
              <strong className="text-sm font-bold text-[#15191D] break-words">
                {f.origemCidadeUf} → {f.destinoCidadeUf}
              </strong>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <Calendar size={16} />
            </span>
            <div>
              <span className="block text-xs text-slate-500 font-medium">Data da Coleta</span>
              <strong className="text-sm font-bold text-[#15191D]">
                {formatIsoDateBr(f.dataColetaIso)}
              </strong>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <Flag size={16} />
            </span>
            <div>
              <span className="block text-xs text-slate-500 font-medium">Previsão de Entrega</span>
              <strong className="text-sm font-bold text-[#15191D]">
                {formatIsoDateBr(f.dataEntregaPrevistaIso)}
              </strong>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-3.5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <h3 className="text-sm font-extrabold text-[#15191D]">Motorista, veículo e responsáveis</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="flex items-start gap-2.5">
            <DriverPhoto cpf={f.motoristaCpf} nome={f.motoristaNome} size={44} />
            <div className="min-w-0 pl-1">
              <span className="block text-xs text-slate-500 font-medium">Motorista</span>
              <strong className="text-sm font-bold text-[#15191D] block break-words">
                {f.motoristaNome || 'Não informado'}
              </strong>
              {f.motoristaTelefone && (
                <a
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline mt-0.5"
                  href={`tel:${f.motoristaTelefone.replace(/\D/g, '')}`}
                >
                  <Phone size={11} />
                  {f.motoristaTelefone}
                </a>
              )}
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <Truck size={16} />
            </span>
            <div className="min-w-0">
              <span className="block text-xs text-slate-500 font-medium">Veículo / Placas</span>
              <strong className="text-sm font-bold text-[#15191D] font-mono block">
                {f.placaVeiculo || 'Não informada'}
                {f.placaCarreta ? ` / ${f.placaCarreta}` : ''}
              </strong>
              {f.veiculoNecessario && (
                <span className="text-xs text-slate-500">{f.veiculoNecessario}</span>
              )}
            </div>
          </div>
        </div>
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2 border-t border-slate-100 pt-3">
          {[
            ['Comercial', f.comercialResponsavelNome],
            ['Expedição', f.expedicaoResponsavelNome],
            ['Monitoramento', f.monitoramentoResponsavelNome],
          ].map(([label, name]) => (
            <div key={label} className="bg-slate-50 rounded-xl px-3 py-2 border border-slate-200/70">
              <dt className="text-[11px] text-slate-500 font-medium">{label}</dt>
              <dd className="text-xs font-bold text-slate-800 truncate mt-0.5">
                {name || 'Não atribuído'}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Cliente do frete em uma linha (a ficha completa fica na aba Cliente) */}
      <section className="bg-white rounded-2xl border border-slate-200 px-4 py-3 shadow-2xs md:col-span-2 flex flex-wrap items-center gap-x-6 gap-y-2" title={`Endereço: ${cliEnd}${cliObs !== '—' ? ` · Obs.: ${cliObs}` : ''}`}>
        <span className="w-8 h-8 rounded-lg bg-[#FFD400] text-[#080B0D] flex items-center justify-center shrink-0"><Building2 size={15} /></span>
        <div className="min-w-0 flex-1">
          <span className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Cliente</span>
          <strong className="block text-[13.5px] font-extrabold text-[#15191D] truncate">{f.cliente}{f.clienteNomeFantasia && f.clienteNomeFantasia !== f.cliente ? ` (${f.clienteNomeFantasia})` : ''}</strong>
        </div>
        <div className="min-w-0"><span className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500">CNPJ / CPF</span><strong className="block text-[13px] font-mono font-bold text-[#15191D]">{cliCnpj}</strong></div>
        <div className="min-w-0"><span className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Contato</span><strong className="block text-[13px] font-bold text-[#15191D] truncate max-w-[180px]">{cliTel !== '—' ? cliTel : cliEmail !== '—' ? cliEmail : cliResp}</strong></div>
        {cliIe !== '—' && <div className="min-w-0 hidden xl:block"><span className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Insc. estadual</span><strong className="block text-[13px] font-mono font-bold text-[#15191D]">{cliIe}</strong></div>}
        {onOpenClientTab && (
          <button type="button" onClick={onOpenClientTab} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#080B0D] hover:bg-gray-800 text-[#FFD400] text-xs font-extrabold cursor-pointer transition">
            <Building2 size={13} /> Ficha do cliente
          </button>
        )}
      </section>

      {((f.multiStopColetas?.length || 0) > 0 || (f.multiStopEntregas?.length || 0) > 0) && (
        <section className="md:col-span-2">
          <RouteStopsSummary f={f} />
        </section>
      )}

      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs md:col-span-2">
        <h3 className="text-sm font-extrabold text-[#15191D] mb-2.5">
          Localização e acompanhamento
        </h3>
        <div className="flex items-start gap-3 bg-slate-50 rounded-xl p-3.5 border border-slate-200/80">
          <MapPin size={18} className="shrink-0 text-red-500 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-800 break-words">
              {f.ultimaLocalizacaoInformada || 'Localização ainda não informada'}
            </p>
            {f.ultimaLocalizacaoAtualizadaEm && (
              <p className="mt-1 text-xs text-slate-500">
                Atualizado em: {f.ultimaLocalizacaoAtualizadaEm}
                {f.ultimaLocalizacaoAtualizadaPor && (
                  <span className={`ml-1.5 inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-extrabold ${viaGps ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                    {viaGps ? 'GPS do motorista (automático)' : `Manual · ${f.ultimaLocalizacaoAtualizadaPor}`}
                  </span>
                )}
              </p>
            )}
          </div>
          {(() => {
            const mapUrl = buildLocationMapUrl(f.ultimaLocalizacaoInformada);
            if (!mapUrl) return null;
            return (
              <a
                href={mapUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#15191D] px-3 py-2 text-xs font-extrabold text-[#FFD400] hover:bg-black transition"
                title="Abrir a localização informada no mapa"
              >
                <MapPin size={14} />
                Abrir no mapa
              </a>
            );
          })()}
        </div>
        {onSaveManualLocation && !manualOpen && (
          <button
            type="button"
            onClick={() => {
              setManualText(viaGps ? '' : f.ultimaLocalizacaoInformada || '');
              setManualOpen(true);
            }}
            className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-extrabold text-[#15191D] hover:bg-slate-100 cursor-pointer"
          >
            <MapPin size={14} /> Registrar localização manual
          </button>
        )}
        {onSaveManualLocation && manualOpen && (
          <form
            className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/60 p-3 space-y-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (manualText.trim().length < 3) return;
              setManualBusy(true);
              const ok = await onSaveManualLocation(manualText.trim());
              setManualBusy(false);
              if (ok) setManualOpen(false);
            }}
          >
            <label htmlFor="fa-manual-location" className="block text-[11px] font-extrabold text-[#15191D]">
              Onde o motorista está agora? (informado por telefone, WhatsApp ou foto)
            </label>
            <input
              id="fa-manual-location"
              autoFocus
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              maxLength={200}
              placeholder="Ex.: BR-116 km 420 — Feira de Santana/BA (Posto São Gonçalo)"
              className="w-full px-2.5 py-2 rounded-xl border border-gray-300 bg-white text-xs"
            />
            <p className="text-[11px] text-slate-500">Vai para o frete e para a página do cliente, marcada como registro manual.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setManualOpen(false)} className="px-3 py-1.5 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 cursor-pointer">Cancelar</button>
              <button type="submit" disabled={manualBusy || manualText.trim().length < 3} className="px-3.5 py-1.5 rounded-xl bg-[#FFD400] hover:brightness-105 text-[#080B0D] text-xs font-extrabold cursor-pointer disabled:opacity-50">
                {manualBusy ? 'Salvando…' : 'Salvar localização'}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

interface FretesAtivosViewProps {
  currentUser: Employee;
  financialFreights?: FreightRecord[];
  selectedFreightIdFromNotification?: string | null;
  onClearSelectedNotificationFreight?: () => void;
  onSwitchToExpedicao?: () => void;
  onSwitchToComercial?: () => void;
  onSyncNewFreightToFinanceiro?: (item: ActiveFreightCardItem) => void;
  onSyncStageToFinanceiro?: (code: string, stage: ActiveFreightStage) => void;
}

export const FretesAtivosView: React.FC<FretesAtivosViewProps> = ({
  currentUser,
  selectedFreightIdFromNotification,
  onClearSelectedNotificationFreight,
  onSwitchToExpedicao,
  onSwitchToComercial,
}) => {
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [orderModalFreight, setOrderModalFreight] = useState<UnifiedFreightRecord | null>(null);
  const [rpaFreight, setRpaFreight] = useState<UnifiedFreightRecord | null>(null);
  const [scriptExportFreight, setScriptExportFreight] = useState<UnifiedFreightRecord | null>(null);
  const [confirmDeleteFreight, setConfirmDeleteFreight] = useState<UnifiedFreightRecord | null>(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingFreight, setDeletingFreight] = useState(false);
  const alertDismissStorageKey = `rodovar_dismissed_alerts_mon_${currentUser.id}`;
  const [dismissedAlertSigs, setDismissedAlertSigs] = useState<{
    adiant?: string;
    saldo24?: string;
    pending?: string;
  }>(() => {
    try {
      const raw = localStorage.getItem(`rodovar_dismissed_alerts_mon_${currentUser.id}`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const isOperationalProfile = useMemo(
    () =>
      canAccessExpedicaoFreights(currentUser) ||
      canOperateMonitoring(currentUser) ||
      currentUser.accessLevel === 'ADMINISTRADOR' ||
      currentUser.accessLevel === 'DIRETORIA',
    [currentUser]
  );

  // Panel Mode: 'ATIVOS' (cards, paginated 12/page) | 'FINALIZADOS' (compact table loaded on demand)
  const [panelMode, setPanelMode] = useState<'ATIVOS' | 'FINALIZADOS'>('ATIVOS');

  // Synchronous Scope Initialization prevents duplicate mount fetch (MINE -> TEAM)
  const [viewScope, setViewScope] = useState<'MINE' | 'TEAM'>(() =>
    canViewFreightTeam(currentUser) ? 'TEAM' : 'MINE'
  );
  const [responsibleFilterId, setResponsibleFilterId] = useState<string>('');

  // Active Panel Filters & Pagination
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [stageFilter, setStageFilter] = useState<string>('TODOS');
  const [periodFilter, setPeriodFilter] = useState<'HOJE' | 'SEMANA' | 'MES' | 'TODOS'>('TODOS');
  const [origemFilter, setOrigemFilter] = useState<'TODAS' | FreightCommercialOrigin>('TODAS');
  const [modalidadeFilter, setModalidadeFilter] = useState<'TODAS' | FreightExecutionModality>(
    'TODAS'
  );
  const [cteFilter, setCteFilter] = useState<string>('');
  const [activePage, setActivePage] = useState<number>(1);

  // Finalizados Panel Filters & Pagination (independent, only queried when requested)
  const [finSearchInput, setFinSearchInput] = useState<string>('');
  const [debouncedFinSearch, setDebouncedFinSearch] = useState<string>('');
  const [finStatusFilter, setFinStatusFilter] = useState<'TODAS' | 'FINALIZADO' | 'ENTREGUE'>('TODAS');
  const [finPeriodFilter, setFinPeriodFilter] = useState<'HOJE' | 'SEMANA' | 'MES' | 'TODOS'>('TODOS');
  const [finPage, setFinPage] = useState<number>(1);

  // Debounce search inputs cleanly
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setActivePage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedFinSearch(finSearchInput.trim());
      setFinPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [finSearchInput]);

  // Reset pagination when scope or filter dropdowns change
  const changeScopeFilter = (val: string) => {
    if (val === 'MINE') {
      setViewScope('MINE');
      setResponsibleFilterId('');
    } else if (val === 'TEAM') {
      setViewScope('TEAM');
      setResponsibleFilterId('');
    } else {
      setViewScope('TEAM');
      setResponsibleFilterId(val);
    }
    setActivePage(1);
    setFinPage(1);
  };

  // Operators query (cached 1h per user)
  const operatorsQuery = useQuery({
    queryKey: freightQueryKeys.operators(currentUser.id),
    queryFn: fetchFreightOperatorsQuery,
    staleTime: FREIGHT_CACHE_TIMES.STATIC_DATA_STALE_MS,
    gcTime: FREIGHT_CACHE_TIMES.STATIC_DATA_STALE_MS,
    refetchOnWindowFocus: false,
  });

  const monitoramentoOperators = useMemo(
    () => filterVisibleFreightOperators(operatorsQuery.data?.monitoramentoOperators),
    [operatorsQuery.data?.monitoramentoOperators]
  );
  const canViewTeam = operatorsQuery.data?.permissions
    ? Boolean(operatorsQuery.data.permissions.canViewTeam)
    : canViewFreightTeam(currentUser);

  const activeFilters = useMemo(
    () => ({
      scope: viewScope,
      responsibleFilterId,
      stageFilter,
      periodFilter,
      searchQuery: debouncedSearch,
      origemComercial: origemFilter,
      modalidadeExecucao: modalidadeFilter,
      cte: cteFilter.trim(),
      page: activePage,
      limit: FREIGHT_PAGE_SIZE,
    }),
    [
      viewScope,
      responsibleFilterId,
      stageFilter,
      periodFilter,
      debouncedSearch,
      origemFilter,
      modalidadeFilter,
      cteFilter,
      activePage,
    ]
  );

  const finalizedFilters = useMemo(
    () => ({
      scope: viewScope,
      responsibleFilterId,
      stageFilter: finStatusFilter,
      periodFilter: finPeriodFilter,
      searchQuery: debouncedFinSearch,
      page: finPage,
      limit: FREIGHT_PAGE_SIZE,
    }),
    [viewScope, responsibleFilterId, finStatusFilter, finPeriodFilter, debouncedFinSearch, finPage]
  );

  // Active Freights Query (staleTime 2m, server pagination 12/page, omitKanban=true)
  const activeQuery = useQuery({
    queryKey: freightQueryKeys.activeList(currentUser.id, activeFilters),
    queryFn: () => fetchActiveFreightsQuery(activeFilters),
    enabled: panelMode === 'ATIVOS',
    staleTime: FREIGHT_CACHE_TIMES.ACTIVE_LIST_STALE_MS,
    gcTime: FREIGHT_CACHE_TIMES.GC_TIME_MS,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  // Finalized Freights Query (ONLY fetched when user clicks "Ver Finalizados", staleTime 15m)
  const finalizedQuery = useQuery({
    queryKey: freightQueryKeys.finalizedList(currentUser.id, finalizedFilters),
    queryFn: () => fetchFinalizedFreightsQuery(finalizedFilters),
    enabled: panelMode === 'FINALIZADOS',
    staleTime: FREIGHT_CACHE_TIMES.FINALIZADOS_LIST_STALE_MS,
    gcTime: FREIGHT_CACHE_TIMES.GC_TIME_MS,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  const currentListQuery = panelMode === 'FINALIZADOS' ? finalizedQuery : activeQuery;
  const freights = activeQuery.data?.items || [];
  const finalizedRows = finalizedQuery.data?.items || [];
  const loading = currentListQuery.isFetching;
  const initialActiveLoading = panelMode === 'ATIVOS' && activeQuery.isLoading && freights.length === 0;
  useGlobalLoading(initialActiveLoading);

  // Destaque de pendência de saldo (amarelo) e atraso >24h (vermelho) restrito a Monitoramento, Gerência, Diretoria e Financeiro
  const canSeeSaldoAlerts = useMemo(
    () => hasFreightAlertAudience(currentUser),
    [currentUser]
  );

  const saldoAlertSummary = useMemo(() => {
    if (!canSeeSaldoAlerts) {
      return {
        adiantamentoOverdue6h: [] as Array<{
          freight: UnifiedFreightRecord;
          alert: FreightAdiantamentoAlertResult;
        }>,
        overdue24h: [] as Array<{ freight: UnifiedFreightRecord; alert: FreightSaldoAlertResult }>,
        pendingSaldo: [] as Array<{ freight: UnifiedFreightRecord; alert: FreightSaldoAlertResult }>,
      };
    }
    const seen = new Set<string>();
    const combined: UnifiedFreightRecord[] = [];
    for (const item of [...freights, ...finalizedRows]) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        combined.push(item);
      }
    }
    const adiantamentoOverdue6h: Array<{
      freight: UnifiedFreightRecord;
      alert: FreightAdiantamentoAlertResult;
    }> = [];
    const overdue24h: Array<{ freight: UnifiedFreightRecord; alert: FreightSaldoAlertResult }> = [];
    const pendingSaldo: Array<{ freight: UnifiedFreightRecord; alert: FreightSaldoAlertResult }> = [];
    for (const f of combined) {
      const adiantAlert = evaluateFreightAdiantamentoAlert(f);
      if (adiantAlert.level === 'ADIANTAMENTO_ATRASADO_6H') {
        adiantamentoOverdue6h.push({ freight: f, alert: adiantAlert });
      }
      const alert = evaluateFreightSaldoAlert(f);
      if (alert.level === 'SALDO_ATRASADO_24H') {
        overdue24h.push({ freight: f, alert });
      } else if (alert.level === 'PENDENTE_SALDO') {
        pendingSaldo.push({ freight: f, alert });
      }
    }
    return { adiantamentoOverdue6h, overdue24h, pendingSaldo };
  }, [canSeeSaldoAlerts, freights, finalizedRows]);

  useEffect(() => {
    if (currentListQuery.error) {
      setErrorMsg(
        sanitizeApiErrorMessage(
          currentListQuery.error,
          'Falha ao carregar fila de Fretes Ativos (Monitoramento).'
        )
      );
    }
  }, [currentListQuery.error]);

  // Selected Freight ID & lazy-loaded full detail query (never preloaded!)
  const [selectedFreightId, setSelectedFreightId] = useState<string | null>(null);
  const [selectedPreview, setSelectedPreview] = useState<UnifiedFreightRecord | null>(null);
  const [activeTab, setActiveTab] = useState<
    'RESUMO' | 'CLIENTE' | 'ACOMPANHAMENTO' | 'DADOS_ORDEM' | 'ANEXOS' | 'OCORRENCIAS' | 'HISTORICO'
  >('RESUMO');

  // Customer data form state (Aba Cliente)
  const [cliRazaoSocial, setCliRazaoSocial] = useState('');
  const [cliNomeFantasia, setCliNomeFantasia] = useState('');
  const [cliCnpjCpf, setCliCnpjCpf] = useState('');
  const [cliInscricaoEstadual, setCliInscricaoEstadual] = useState('');
  const [cliResponsavel, setCliResponsavel] = useState('');
  const [cliTelefone, setCliTelefone] = useState('');
  const [cliEmail, setCliEmail] = useState('');
  const [cliEndereco, setCliEndereco] = useState('');
  const [cliObservacoes, setCliObservacoes] = useState('');
  const [savingCliente, setSavingCliente] = useState(false);

  const isSelectedHistorical = Boolean(
    selectedPreview?.situacaoMonitoramento === 'FINALIZADO' ||
      selectedPreview?.situacaoMonitoramento === 'ENTREGUE'
  );

  const detailQuery = useQuery({
    queryKey: freightQueryKeys.detail(currentUser.id, selectedFreightId || ''),
    queryFn: () => fetchFreightDetailsQuery(selectedFreightId!),
    enabled: Boolean(selectedFreightId),
    staleTime: isSelectedHistorical
      ? FREIGHT_CACHE_TIMES.HISTORICAL_DETAIL_STALE_MS
      : FREIGHT_CACHE_TIMES.ACTIVE_DETAIL_STALE_MS,
    gcTime: FREIGHT_CACHE_TIMES.GC_TIME_MS,
    refetchOnWindowFocus: false,
  });

  const selectedFreight = detailQuery.data?.freight || selectedPreview;
  const detailAnexos: UnifiedFreightAttachment[] = detailQuery.data?.anexos || [];
  const detailOcorrencias: UnifiedFreightOccurrence[] = detailQuery.data?.ocorrencias || [];
  const detailHistorico: UnifiedFreightHistoryEntry[] = detailQuery.data?.historico || [];

  // Monitoring Stage Advance Form
  const [targetNextStage, setTargetNextStage] =
    useState<MonitoringFreightStatus>('NOVO_PARA_CARREGAR');
  const [realEventTimeInput, setRealEventTimeInput] = useState<string>('');
  const [stageObservationInput, setStageObservationInput] = useState<string>('');
  const [notasFiscaisInput, setNotasFiscaisInput] = useState<string>('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [informedLocationInput, setInformedLocationInput] = useState<string>('');
  // Valor da localização quando o formulário foi carregado: só reenviamos se o operador mudar
  // (assim um salvamento não apaga a posição que o GPS do motorista gravou nesse meio-tempo)
  const loadedLocationRef = useRef<string>('');
  const editedLocation = () => (informedLocationInput.trim() !== loadedLocationRef.current.trim() ? informedLocationInput.trim() : undefined);
  const [driverInstructionsInput, setDriverInstructionsInput] = useState<string>('');
  const [previsaoEntregaInput, setPrevisaoEntregaInput] = useState<string>('');
  const [actionBusy, setActionBusy] = useState<boolean>(false);

  // Return to Expedição Modal
  const [showReturnExpedicaoModal, setShowReturnExpedicaoModal] = useState<boolean>(false);
  // Para quem o Monitoramento devolve: Expedição (correção operacional) ou Comercial (dono do frete)
  const [returnTarget, setReturnTarget] = useState<'EXPEDICAO' | 'COMERCIAL'>('EXPEDICAO');
  const [returnExpedicaoReason, setReturnExpedicaoReason] = useState<string>('');

  // Reopen Freight Modal
  const [showReopenModal, setShowReopenModal] = useState<boolean>(false);
  const [reopenReason, setReopenReason] = useState<string>('');
  const [reopenTargetStage, setReopenTargetStage] =
    useState<MonitoringFreightStatus>('NO_LOCAL_ENTREGA');

  // Occurrence creation state
  const [occTitulo, setOccTitulo] = useState<string>('');
  const [occDescricao, setOccDescricao] = useState<string>('');
  const [occSeveridade, setOccSeveridade] = useState<'BAIXA' | 'MEDIA' | 'IMPEDITIVA'>('MEDIA');
  const [occAttachment, setOccAttachment] = useState<{
    fileName: string;
    dataUrl: string;
  } | null>(null);
  const [occBusy, setOccBusy] = useState<boolean>(false);

  // Attachment upload state
  const [attCategory, setAttCategory] = useState<FreightAttachmentCategory>('COMPROVANTE_ENTREGA');
  const [attBusy, setAttBusy] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const detailPanelRef = useRef<HTMLElement | null>(null);
  const detailTriggerRef = useRef<HTMLElement | null>(null);
  const isDetailDocked = false;

  // Transfer responsibility state
  const [transferTargetId, setTransferTargetId] = useState<string>('');
  const [transferMotivo, setTransferMotivo] = useState<string>('');
  const [transferBusy, setTransferBusy] = useState<boolean>(false);

  const hasExpedicaoAccess = useMemo(() => canAccessExpedicaoFreights(currentUser), [currentUser]);
  const isSupervisor = useMemo(() => canTransferFreightResponsibility(currentUser), [currentUser]);

  const canReopenSelected = useMemo(() => {
    if (!selectedFreight) return false;
    const st = selectedFreight.situacaoMonitoramento;
    if (st !== 'FINALIZADO' && st !== 'ENTREGUE') return false;
    return (
      currentUser.accessLevel === 'ADMINISTRADOR' ||
      currentUser.accessLevel === 'DIRETORIA' ||
      hasPagePermission(currentUser, 'fretes_cancelar') ||
      (canOperateMonitoring(currentUser) &&
        selectedFreight.monitoramentoResponsavelId === currentUser.id)
    );
  }, [selectedFreight, currentUser]);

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

  const reportError = (msg: string) => {
    setErrorMsg(msg);
    emitPortalToast({
      type: 'error',
      title: 'Erro / Pendência',
      message: msg,
    });
  };

  const syncMonitoringFormFromRecord = useCallback((f: UnifiedFreightRecord) => {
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

    const next = getNextMonitoringStage(f.situacaoMonitoramento);
    setTargetNextStage(next || f.situacaoMonitoramento || 'NOVO_PARA_CARREGAR');
    setDeliveryAddress(f.enderecoEntrega || '');
    setInformedLocationInput(f.ultimaLocalizacaoInformada || '');
    loadedLocationRef.current = f.ultimaLocalizacaoInformada || '';
    setDriverInstructionsInput(f.orientacoesMotorista || '');
    setPrevisaoEntregaInput(f.dataEntregaPrevistaIso || '');
    const nowLocal = new Date();
    const hh = String(nowLocal.getHours()).padStart(2, '0');
    const mm = String(nowLocal.getMinutes()).padStart(2, '0');
    const dd = String(nowLocal.getDate()).padStart(2, '0');
    const mo = String(nowLocal.getMonth() + 1).padStart(2, '0');
    setRealEventTimeInput(`${dd}/${mo}/${nowLocal.getFullYear()} ${hh}:${mm}`);
    setStageObservationInput('');
  }, []);

  const canEditSelectedClient = useMemo(() => {
    if (!selectedFreight) return false;
    return (
      currentUser.accessLevel === 'ADMINISTRADOR' ||
      currentUser.accessLevel === 'DIRETORIA' ||
      canViewFreightTeam(currentUser) ||
      (canAccessExpedicaoFreights(currentUser) &&
        selectedFreight.expedicaoResponsavelId === currentUser.id) ||
      (canOperateMonitoring(currentUser) &&
        selectedFreight.monitoramentoResponsavelId === currentUser.id) ||
      (canAccessComercialFreights(currentUser) &&
        selectedFreight.comercialResponsavelId === currentUser.id)
    );
  }, [selectedFreight, currentUser]);

  const handleSaveCustomerData = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFreight) return;
    if (!cliRazaoSocial.trim() || cliRazaoSocial.trim().length < 2) {
      reportError('Informe a Razão Social / Nome Fantasia do cliente (mínimo 2 caracteres).');
      return;
    }
    setSavingCliente(true);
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
        reportError(
          sanitizeApiErrorMessage(res.error, 'Não foi possível salvar os dados do cliente.')
        );
        return;
      }
      await syncAfterFreightMutation(res.freight, { historico: res.historico });
      syncMonitoringFormFromRecord(res.freight);
      showToast(`Dados do cliente (${res.freight.cliente}) atualizados com sucesso.`, {
        type: 'success',
        title: 'Cliente Atualizado',
      });
    } catch (err) {
      reportError(sanitizeApiErrorMessage(err, 'Erro ao atualizar dados do cliente.'));
    } finally {
      setSavingCliente(false);
    }
  };

  useEffect(() => {
    if (detailQuery.data?.freight) {
      setSelectedPreview(detailQuery.data.freight);
      syncMonitoringFormFromRecord(detailQuery.data.freight);
    }
  }, [detailQuery.data, syncMonitoringFormFromRecord]);

  useEffect(() => {
    if (!selectedFreight || showReturnExpedicaoModal || showReopenModal) return;
    const panel = detailPanelRef.current;
    const previousOverflow = document.body.style.overflow;
    if (!isDetailDocked) document.body.style.overflow = 'hidden';
    panel?.querySelector<HTMLButtonElement>('[data-detail-close]')?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setSelectedFreightId(null);
        setSelectedPreview(null);
      }
      if (event.key !== 'Tab' || isDetailDocked || !panel) return;
      const controls = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled)'
        )
      ).filter((node) => node.getClientRects().length > 0);
      const first = controls[0],
        last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', keydown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', keydown);
      detailTriggerRef.current?.focus();
    };
  }, [selectedFreight?.id, isDetailDocked, showReturnExpedicaoModal, showReopenModal]);

  // Open specific freight when clicked from notification ("Novo frete para carregar — #0842...")
  useEffect(() => {
    if (!selectedFreightIdFromNotification) return;
    setActiveTab('RESUMO');
    setSelectedFreightId(selectedFreightIdFromNotification);
    if (onClearSelectedNotificationFreight) onClearSelectedNotificationFreight();
  }, [selectedFreightIdFromNotification, onClearSelectedNotificationFreight]);

  useEffect(() => {
    const applyCteFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const cteParam = params.get('cte');
      if (cteParam !== null) {
        setActiveTab('RESUMO');
        setCteFilter(cteParam === '1' ? '' : cteParam);
        params.delete('cte');
        const nextQuery = params.toString();
        window.history.replaceState(
          {},
          '',
          window.location.pathname + (nextQuery ? `?${nextQuery}` : '')
        );
      }
    };
    applyCteFromUrl();
    const onCteEvent = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      setActiveTab('RESUMO');
      setCteFilter(typeof detail === 'string' ? detail : 'pendente');
    };
    window.addEventListener('rodovar:cte-filter', onCteEvent);
    return () => window.removeEventListener('rodovar:cte-filter', onCteEvent);
  }, []);

  // Real-time visibility-gated sync check every 15s + on focus (zero DB work when unchanged)
  const latestDataVersionRef = useRef<number | undefined>(undefined);
  latestDataVersionRef.current =
    currentListQuery.data?.dataVersion ?? activeQuery.data?.dataVersion ?? finalizedQuery.data?.dataVersion;

  useEffect(() => {
    const runVersionCheck = () => {
      if (document.visibilityState !== 'visible' || actionBusy) return;
      const knownVersion = latestDataVersionRef.current;
      if (knownVersion === undefined) return;
      void apiFetchFreightsList({
        area: 'MONITORAMENTO',
        scope: viewScope === 'TEAM' ? 'EQUIPE' : 'MEUS',
        responsavelId: viewScope === 'TEAM' && responsibleFilterId ? responsibleFilterId : undefined,
        checkOnly: true,
        sinceVersion: knownVersion,
      }).then((check) => {
        if (check.ok && check.unchanged === false) {
          void appQueryClient.invalidateQueries({
            queryKey: freightQueryKeys.lists(currentUser.id),
          });
        }
      });
    };
    const interval = setInterval(runVersionCheck, 15_000);
    window.addEventListener('focus', runVersionCheck);
    document.addEventListener('visibilitychange', runVersionCheck);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', runVersionCheck);
      document.removeEventListener('visibilitychange', runVersionCheck);
    };
  }, [viewScope, responsibleFilterId, actionBusy, currentUser.id]);

  // Manual Refresh ("Atualizar") invalidates cache & refetches
  const handleManualRefresh = async () => {
    setErrorMsg(null);
    await appQueryClient.invalidateQueries({
      queryKey: freightQueryKeys.lists(currentUser.id),
    });
    if (selectedFreightId) {
      await invalidateFreightDetailCache(currentUser.id, selectedFreightId);
    }
    await currentListQuery.refetch();
  };

  // Summary counters directly from server operational counters (accurate across all pages)
  const mc = currentListQuery.data?.monitoramentoCounters || activeQuery.data?.monitoramentoCounters;
  const stats = useMemo(
    () => ({
      novosParaCarregar: mc?.NOVO_PARA_CARREGAR ?? 0,
      emColetaDeslocamento:
        (mc?.EM_DESLOCAMENTO_COLETA ?? 0) + (mc?.NO_LOCAL_COLETA ?? 0) + (mc?.AGUARDANDO_EMISSAO ?? 0),
      emTransporteEntrega:
        (mc?.CARREGADO_EM_TRANSPORTE ?? 0) + (mc?.NO_LOCAL_ENTREGA ?? 0),
      finalizados: mc?.completedCount ?? ((mc?.ENTREGUE ?? 0) + (mc?.FINALIZADO ?? 0)),
      pendencias: mc?.PENDENCIAS ?? 0,
    }),
    [mc]
  );

  const handleSelectFreight = (f: UnifiedFreightRecord) => {
    setActiveTab('RESUMO');
    setSelectedPreview(f);
    setSelectedFreightId(f.id);
    syncMonitoringFormFromRecord(f);
  };

  const closeDetailModal = () => {
    setSelectedFreightId(null);
    setSelectedPreview(null);
  };

  const syncAfterFreightMutation = async (
    updated: UnifiedFreightRecord,
    patch?: {
      anexos?: UnifiedFreightAttachment[];
      ocorrencias?: UnifiedFreightOccurrence[];
      historico?: UnifiedFreightHistoryEntry[];
    }
  ) => {
    setSelectedPreview(updated);
    appQueryClient.setQueryData(freightQueryKeys.detail(currentUser.id, updated.id), (prev: any) => {
      const base = prev && typeof prev === 'object' ? prev : {};
      return {
        ...base,
        ok: true,
        freight: updated,
        ...(patch?.anexos ? { anexos: patch.anexos } : {}),
        ...(patch?.ocorrencias ? { ocorrencias: patch.ocorrencias } : {}),
        ...(patch?.historico ? { historico: patch.historico } : {}),
      };
    });
    await invalidateFreightQueriesAfterMutation(currentUser.id, updated);
  };

  const handleAdvanceMonitoringStage = async (
    e: React.FormEvent,
    explicitStage?: MonitoringFreightStatus
  ) => {
    e.preventDefault();
    if (!selectedFreight) return;
    const stageToApply = explicitStage || targetNextStage;
    setActionBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiMonitoramentoAction(selectedFreight.id, {
        action: 'AVANCAR_ETAPA',
        targetStage: stageToApply,
        enderecoEntrega: deliveryAddress.trim() || undefined,
        horarioRealEvento: realEventTimeInput.trim() || undefined,
        ultimaLocalizacaoInformada: editedLocation() || undefined,
        orientacoesMotorista: driverInstructionsInput.trim() || undefined,
        dataEntregaPrevistaIso: previsaoEntregaInput || undefined,
        observacoes: stageObservationInput.trim() || undefined,
        notasFiscais: stageToApply === 'AGUARDANDO_EMISSAO' ? notasFiscaisInput.trim() || undefined : undefined,
        baseRevision: selectedFreight.revision,
      });

      if (!res.ok || !res.freight) {
        reportError(sanitizeApiErrorMessage(res.error, 'Erro ao avançar etapa do monitoramento.'));
        return;
      }

      const updated = res.freight;
      await syncAfterFreightMutation(updated, { historico: res.historico });
      syncMonitoringFormFromRecord(updated);
      showToast(
        `Frete ${updated.protocol} atualizado para "${formatSituacaoMonitoramentoLabel(
          updated.situacaoMonitoramento
        )}"!`,
        { type: 'success', title: 'Concluído' }
      );
      if (
        panelMode === 'ATIVOS' &&
        updated.situacaoMonitoramento === 'FINALIZADO'
      ) {
        closeDetailModal();
      }
    } catch (err) {
      reportError(sanitizeApiErrorMessage(err, 'Erro ao avançar etapa do monitoramento.'));
    } finally {
      setActionBusy(false);
    }
  };

  // Monitoramento registra a localização do motorista à mão (o servidor marca quem registrou)
  const canEditMonitoringLocation =
    !!selectedFreight &&
    (currentUser.accessLevel === 'ADMINISTRADOR' ||
      currentUser.accessLevel === 'DIRETORIA' ||
      canOperateMonitoring(currentUser));
  const handleSaveManualLocation = async (texto: string): Promise<boolean> => {
    if (!selectedFreight) return false;
    try {
      const res = await apiMonitoramentoAction(selectedFreight.id, {
        action: 'REGISTRAR_LOCALIZACAO_ORIENTACAO',
        ultimaLocalizacaoInformada: texto,
        baseRevision: selectedFreight.revision,
      });
      if (!res.ok || !res.freight) {
        reportError(sanitizeApiErrorMessage(res.error, 'Erro ao registrar a localização.'));
        return false;
      }
      await syncAfterFreightMutation(res.freight, { historico: res.historico });
      syncMonitoringFormFromRecord(res.freight);
      showToast(`Localização registrada no frete ${res.freight.protocol}.`, { type: 'success', title: 'Localização manual' });
      return true;
    } catch (err) {
      reportError(sanitizeApiErrorMessage(err, 'Erro ao registrar a localização.'));
      return false;
    }
  };

  const handleSaveLocationAndInstructions = async () => {
    if (!selectedFreight) return;
    setActionBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiMonitoramentoAction(selectedFreight.id, {
        action: 'REGISTRAR_LOCALIZACAO_ORIENTACAO',
        enderecoEntrega: deliveryAddress.trim() || undefined,
        horarioRealEvento: realEventTimeInput.trim() || undefined,
        ultimaLocalizacaoInformada: editedLocation(),
        orientacoesMotorista: driverInstructionsInput.trim(),
        dataEntregaPrevistaIso: previsaoEntregaInput || undefined,
        observacoes: stageObservationInput.trim() || undefined,
        baseRevision: selectedFreight.revision,
      });

      if (!res.ok || !res.freight) {
        reportError(sanitizeApiErrorMessage(res.error, 'Erro ao registrar localização/orientação.'));
        return;
      }

      const updated = res.freight;
      await syncAfterFreightMutation(updated, { historico: res.historico });
      syncMonitoringFormFromRecord(updated);
      showToast(`Localização informada e orientações salvas no frete ${updated.protocol}.`, {
        type: 'success',
        title: 'Concluído',
      });
    } catch (err) {
      reportError(sanitizeApiErrorMessage(err, 'Erro ao registrar localização/orientação.'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleReturnToExpedicao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFreight) return;
    const toComercial = returnTarget === 'COMERCIAL';
    const destino = toComercial ? 'ao Comercial' : 'à Expedição';
    if (!returnExpedicaoReason.trim()) {
      reportError(`Informe o motivo obrigatório para devolver o frete ${destino}.`);
      return;
    }
    setActionBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiMonitoramentoAction(selectedFreight.id, {
        action: toComercial ? 'DEVOLVER_COMERCIAL' : 'DEVOLVER_EXPEDICAO',
        motivo: returnExpedicaoReason.trim(),
        baseRevision: selectedFreight.revision,
      });
      if (!res.ok || !res.freight) {
        reportError(sanitizeApiErrorMessage(res.error, `Erro ao devolver ${destino}.`));
        return;
      }
      const updated = res.freight;
      await syncAfterFreightMutation(updated);
      closeDetailModal();
      setShowReturnExpedicaoModal(false);
      setReturnExpedicaoReason('');
      showToast(`Frete ${updated.protocol} devolvido ${destino} para correção.`, {
        type: 'transfer',
        title: toComercial ? 'Devolvido ao Comercial' : 'Devolvido à Expedição',
      });
    } catch (err) {
      reportError(sanitizeApiErrorMessage(err, 'Erro ao devolver à Expedição.'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleReopenFreight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFreight) return;
    if (reopenReason.trim().length < 5) {
      reportError('Informe o motivo obrigatório para reabrir o frete (mínimo 5 caracteres).');
      return;
    }
    setActionBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiReopenFreight(selectedFreight.id, {
        motivo: reopenReason.trim(),
        targetStage:
          selectedFreight.situacaoMonitoramento === 'FINALIZADO' && reopenTargetStage === 'ENTREGUE'
            ? 'ENTREGUE'
            : 'NO_LOCAL_ENTREGA',
        baseRevision: selectedFreight.revision,
      });
      if (!res.ok || !res.freight) {
        reportError(sanitizeApiErrorMessage(res.error, 'Erro ao reabrir frete.'));
        return;
      }
      const updated = res.freight;
      await syncAfterFreightMutation(updated, { historico: res.historico });
      syncMonitoringFormFromRecord(updated);
      setShowReopenModal(false);
      setReopenReason('');
      showToast(
        `Frete ${updated.protocol} reaberto para "${formatSituacaoMonitoramentoLabel(
          updated.situacaoMonitoramento
        )}".`,
        { type: 'success', title: 'Concluído' }
      );
      if (updated.situacaoMonitoramento !== 'ENTREGUE' && panelMode === 'FINALIZADOS') {
        setPanelMode('ATIVOS');
      }
    } catch (err) {
      reportError(sanitizeApiErrorMessage(err, 'Erro ao reabrir frete.'));
    } finally {
      setActionBusy(false);
    }
  };

  const openDeleteModal = (freight: UnifiedFreightRecord) => {
    setDeletePassword('');
    setDeleteError(null);
    setConfirmDeleteFreight(freight);
  };

  const handleDeleteFreight = async () => {
    if (!confirmDeleteFreight || deletingFreight) return;
    if (!deletePassword.trim()) {
      setDeleteError('Informe sua senha de acesso para confirmar a exclusão deste frete.');
      return;
    }
    setDeletingFreight(true);
    setDeleteError(null);
    setErrorMsg(null);
    try {
      const target = confirmDeleteFreight;
      const res = await apiDeleteFreight(target.id, deletePassword);
      if (!res.ok) {
        const msg = sanitizeApiErrorMessage(res.error, 'Não foi possível excluir o frete.');
        setDeleteError(msg);
        reportError(msg);
        return;
      }
      setConfirmDeleteFreight(null);
      setDeletePassword('');
      setDeleteError(null);
      if (selectedFreightId === target.id) {
        closeDetailModal();
      }
      await invalidateFreightQueriesAfterMutation(currentUser.id);
      showToast(`Frete ${target.protocol} excluído permanentemente.`, {
        type: 'success',
        title: 'Frete Excluído',
      });
    } catch (err) {
      const msg = sanitizeApiErrorMessage(err, 'Erro ao excluir frete.');
      setDeleteError(msg);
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
      reportError(
        sanitizeApiErrorMessage(err, 'Não foi possível preparar o anexo da ocorrência.')
      );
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
        reportError(sanitizeApiErrorMessage(res.error, 'Erro ao registrar ocorrência.'));
        return;
      }
      const updated = res.freight;
      await syncAfterFreightMutation(updated, {
        ocorrencias: res.ocorrencias,
        historico: res.historico,
        ...(res.anexos ? { anexos: res.anexos } : {}),
      });
      setOccTitulo('');
      setOccDescricao('');
      setOccAttachment(null);
      showToast(
        occAttachment
          ? 'Ocorrência e anexo registrados com sucesso.'
          : 'Ocorrência de monitoramento registrada.',
        {
          type: 'success',
          title: 'Concluído',
        }
      );
    } catch (err) {
      reportError(sanitizeApiErrorMessage(err, 'Erro ao registrar ocorrência.'));
    } finally {
      setOccBusy(false);
    }
  };

  const handleResolveOccurrence = async (occId: string, options?: { semSolucao?: boolean }) => {
    if (!selectedFreight) return;
    setOccBusy(true);
    try {
      const res = await apiResolveFreightOccurrence(selectedFreight.id, occId, options);
      if (!res.ok || !res.freight) {
        reportError(sanitizeApiErrorMessage(res.error, 'Erro ao resolver ocorrência.'));
        return;
      }
      const updated = res.freight;
      await syncAfterFreightMutation(updated, {
        ocorrencias: res.ocorrencias,
        historico: res.historico,
      });
      showToast(
        options?.semSolucao ? 'Ocorrência marcada como sem solução.' : 'Ocorrência marcada como resolvida.',
        { type: 'success', title: 'Concluído' }
      );
    } catch (err) {
      reportError(sanitizeApiErrorMessage(err, 'Erro ao resolver ocorrência.'));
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
        reportError(sanitizeApiErrorMessage(res.error, 'Erro ao enviar anexo.'));
        return;
      }

      const updated = res.freight;
      await syncAfterFreightMutation(updated, {
        anexos: res.anexos,
        historico: res.historico,
      });
      showToast(`Comprovante/anexo "${prepared.fileName}" enviado.`, {
        type: 'success',
        title: 'Concluído',
      });
    } catch (err) {
      reportError(sanitizeApiErrorMessage(err, 'Erro ao enviar anexo.'));
    } finally {
      setAttBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleVerifyAttachment = async (
    attId: string,
    nextVal = true,
    markAsDeliveryProof = false
  ) => {
    if (!selectedFreight) return;
    setAttBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiVerifyFreightAttachment(selectedFreight.id, attId, nextVal, {
        markAsDeliveryProof,
      });
      if (!res.ok || !res.freight) {
        reportError(sanitizeApiErrorMessage(res.error, 'Erro ao conferir comprovante.'));
        return;
      }
      const updated = res.freight;
      await syncAfterFreightMutation(updated, {
        anexos: res.anexos,
        historico: res.historico,
      });
      showToast(
        nextVal ? 'Comprovante conferido e validado!' : 'Conferência do comprovante desmarcada.',
        { type: 'success', title: 'Concluído' }
      );
    } catch (err) {
      reportError(sanitizeApiErrorMessage(err, 'Erro ao conferir comprovante.'));
    } finally {
      setAttBusy(false);
    }
  };

  const handleTransferMonitoramento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFreight || !transferTargetId || !transferMotivo.trim()) return;
    setTransferBusy(true);
    try {
      const res = await apiTransferFreightResponsibility(selectedFreight.id, {
        sector: 'MONITORAMENTO',
        newResponsibleId: transferTargetId,
        reason: transferMotivo.trim(),
        baseRevision: selectedFreight.revision,
      });
      if (!res.ok || !res.freight) {
        reportError(sanitizeApiErrorMessage(res.error, 'Erro ao transferir responsabilidade.'));
        return;
      }
      const updated = res.freight;
      await syncAfterFreightMutation(updated, { historico: res.historico });
      setTransferTargetId('');
      setTransferMotivo('');
      showToast('Responsabilidade de monitoramento transferida.', {
        type: 'transfer',
        title: 'Transferido',
      });
    } catch (err) {
      reportError(sanitizeApiErrorMessage(err, 'Erro ao transferir responsabilidade.'));
    } finally {
      setTransferBusy(false);
    }
  };

  const activeTotalMatched = activeQuery.data?.totalMatched ?? freights.length;
  const activeTotalPages = activeQuery.data?.totalPages ?? Math.max(1, Math.ceil(activeTotalMatched / FREIGHT_PAGE_SIZE));
  const finTotalMatched = finalizedQuery.data?.totalMatched ?? finalizedRows.length;
  const finTotalPages = finalizedQuery.data?.totalPages ?? Math.max(1, Math.ceil(finTotalMatched / FREIGHT_PAGE_SIZE));

  return (
    <div className="fa-surface space-y-4">

      {/* 1. HEADER */}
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
              Fretes Ativos — Monitoramento Operacional
            </h1>
            {hasExpedicaoAccess && onSwitchToExpedicao && (
              <button
                type="button"
                onClick={onSwitchToExpedicao}
                className="inline-flex items-center gap-1.5 text-[11px] font-extrabold bg-[#FFD400] text-slate-950 px-3 py-1 rounded-lg hover:bg-[#ffe033] transition cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>Ir para Expedição</span>
              </button>
            )}
          </div>
          <p className="rv-hero-desc text-xs text-gray-200 font-medium mt-1">
            Acompanhamento em tempo real da coleta à entrega dos fretes liberados pela Expedição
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
            <span className="text-xs font-semibold text-[#FFD400]">Monitoramento</span>
          </div>
        </div>
      </div>

      {/* Error Banner */}
      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-900 rounded-xl p-3 text-xs font-bold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#E5252A] shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-700 hover:text-red-950 font-black cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Viagens consolidadas: linha do tempo de paradas e ações em lote */}
      <ViagensPainel currentUser={currentUser} modo="MONITORAMENTO" />

      {/* 2. TOP SUMMARY CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-2xl p-3.5 border border-gray-200/80 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/60 flex items-center justify-center text-amber-700 shrink-0">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-gray-500">Novos p/ carregar</p>
            <p className="text-xl font-black text-amber-800 tabular-nums leading-tight">
              {stats.novosParaCarregar}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-3.5 border border-gray-200/80 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200/60 flex items-center justify-center text-blue-700 shrink-0">
            <Navigation className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-gray-500">Desloc. / Na coleta</p>
            <p className="text-xl font-black text-blue-800 tabular-nums leading-tight">
              {stats.emColetaDeslocamento}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-3.5 border border-gray-200/80 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-200/60 flex items-center justify-center text-sky-700 shrink-0">
            <MapPin className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-gray-500">Em trânsito / Entrega</p>
            <p className="text-xl font-black text-sky-800 tabular-nums leading-tight">
              {stats.emTransporteEntrega}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setPanelMode('FINALIZADOS')}
          className={`rounded-2xl p-3.5 border shadow-2xs flex items-center gap-3 text-left transition cursor-pointer ${
            panelMode === 'FINALIZADOS'
              ? 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-200'
              : 'bg-white border-gray-200/80 hover:border-emerald-300'
          }`}
          title="Abrir histórico compacto de fretes finalizados e entregues"
        >
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200/60 flex items-center justify-center text-emerald-700 shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-gray-500">Finalizados / Entregues</p>
            <p className="text-xl font-black text-emerald-700 tabular-nums leading-tight">
              {stats.finalizados}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setPanelMode('ATIVOS');
            setSearchQuery('');
            setStageFilter('PENDENCIAS');
            setActivePage(1);
          }}
          className="bg-white hover:bg-red-50/40 rounded-2xl p-3.5 border border-gray-200/80 hover:border-red-300 shadow-2xs flex items-center gap-3 col-span-2 lg:col-span-1 text-left transition cursor-pointer"
          title="Visualizar fretes com pendências e ocorrências"
        >
          <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200/60 flex items-center justify-center text-[#E5252A] shrink-0">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold text-gray-500">Fretes Pendentes</p>
            <p className="text-xl font-black text-[#E5252A] tabular-nums leading-tight">
              {stats.pendencias}
            </p>
          </div>
        </button>
      </div>

      {/* ALERTAS FINANCEIROS (ADIANTAMENTO > 6H VERMELHO | SALDO > 24H VERMELHO | SALDO PENDENTE AMARELO) */}
      {canSeeSaldoAlerts &&
        (() => {
          const adiantSig = saldoAlertSummary.adiantamentoOverdue6h.map((x) => x.freight.id).sort().join(',');
          const saldo24Sig = saldoAlertSummary.overdue24h.map((x) => x.freight.id).sort().join(',');
          const pendingSig = saldoAlertSummary.pendingSaldo.map((x) => x.freight.id).sort().join(',');
          const showAdiant = Boolean(adiantSig) && dismissedAlertSigs.adiant !== adiantSig;
          const showSaldo24 = Boolean(saldo24Sig) && dismissedAlertSigs.saldo24 !== saldo24Sig;
          const showPending = Boolean(pendingSig) && dismissedAlertSigs.pending !== pendingSig;
          if (!showAdiant && !showSaldo24 && !showPending) return null;

          const dismissBanner = (kind: 'adiant' | 'saldo24' | 'pending', sig: string) => {
            setDismissedAlertSigs((prev) => {
              const next = { ...prev, [kind]: sig };
              try {
                localStorage.setItem(alertDismissStorageKey, JSON.stringify(next));
              } catch {}
              return next;
            });
          };

          return (
            <div className="space-y-2">
              {showAdiant && (
                <div
                  role="alert"
                  className="rounded-2xl bg-[#FEF2F2] border-2 border-[#C81E1E] px-4 py-3 flex flex-wrap items-start justify-between gap-3 shadow-xs"
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <AlertTriangle className="w-5 h-5 text-[#C81E1E] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black text-[#7F1D1D]">
                        ALERTA VERMELHO (ADIANTAMENTO &gt; 6H): {saldoAlertSummary.adiantamentoOverdue6h.length} frete(s) com adiantamento atrasado há mais de 6 horas
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        {saldoAlertSummary.adiantamentoOverdue6h.slice(0, 8).map(({ freight, alert }) => (
                          <button
                            key={freight.id}
                            type="button"
                            onClick={() => handleSelectFreight(freight)}
                            className="px-2 py-0.5 rounded-lg bg-[#C81E1E] hover:bg-[#991B1B] text-white text-[11px] font-extrabold cursor-pointer transition"
                          >
                            {freight.protocol} • {alert.delayLabel}
                          </button>
                        ))}
                        {saldoAlertSummary.adiantamentoOverdue6h.length > 8 && (
                          <span className="text-[11px] font-bold text-[#991B1B]">
                            +{saldoAlertSummary.adiantamentoOverdue6h.length - 8} frete(s)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissBanner('adiant', adiantSig)}
                    className="p-1.5 rounded-lg text-[#991B1B] hover:bg-red-100 cursor-pointer shrink-0"
                    aria-label="Fechar alerta de adiantamento"
                    title="Fechar aviso (volta se surgir novo frete)"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {showSaldo24 && (
                <div
                  role="alert"
                  className="rounded-2xl bg-[#FEF2F2] border-2 border-[#C81E1E] px-4 py-3 flex flex-wrap items-start justify-between gap-3 shadow-xs"
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <AlertTriangle className="w-5 h-5 text-[#C81E1E] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black text-[#7F1D1D]">
                        ALERTA VERMELHO (SALDO &gt; 24H): {saldoAlertSummary.overdue24h.length} frete(s) ultrapassaram o prazo de saldo de 24 horas
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        {saldoAlertSummary.overdue24h.slice(0, 8).map(({ freight, alert }) => (
                          <button
                            key={freight.id}
                            type="button"
                            onClick={() => handleSelectFreight(freight)}
                            className="px-2 py-0.5 rounded-lg bg-[#C81E1E] hover:bg-[#991B1B] text-white text-[11px] font-extrabold cursor-pointer transition"
                          >
                            {freight.protocol} • {alert.delayLabel}
                          </button>
                        ))}
                        {saldoAlertSummary.overdue24h.length > 8 && (
                          <span className="text-[11px] font-bold text-[#991B1B]">
                            +{saldoAlertSummary.overdue24h.length - 8} frete(s)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissBanner('saldo24', saldo24Sig)}
                    className="p-1.5 rounded-lg text-[#991B1B] hover:bg-red-100 cursor-pointer shrink-0"
                    aria-label="Fechar alerta de saldo 24h"
                    title="Fechar aviso (volta se surgir novo frete)"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {showPending && (
                <div className="rounded-2xl bg-amber-50 border-2 border-[#FFD400] px-4 py-3 flex flex-wrap items-start justify-between gap-3 shadow-xs">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <Clock className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black text-[#78350F]">
                        PENDÊNCIA DE SALDO: {saldoAlertSummary.pendingSaldo.length} frete(s) com saldo pendente (destaque amarelo)
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        {saldoAlertSummary.pendingSaldo.slice(0, 8).map(({ freight }) => (
                          <button
                            key={freight.id}
                            type="button"
                            onClick={() => handleSelectFreight(freight)}
                            className="px-2 py-0.5 rounded-lg bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] border border-amber-500 text-[11px] font-black cursor-pointer transition"
                          >
                            {freight.protocol} • {freight.cliente}
                          </button>
                        ))}
                        {saldoAlertSummary.pendingSaldo.length > 8 && (
                          <span className="text-[11px] font-bold text-[#92400E]">
                            +{saldoAlertSummary.pendingSaldo.length - 8} frete(s)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissBanner('pending', pendingSig)}
                    className="p-1.5 rounded-lg text-[#92400E] hover:bg-amber-200/70 cursor-pointer shrink-0"
                    aria-label="Fechar aviso de pendência de saldo"
                    title="Fechar aviso (volta se surgir novo frete)"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          );
        })()}

      {/* 3. FILTER BAR (CONTEXTUAL: ATIVOS vs FINALIZADOS) */}
      {panelMode === 'ATIVOS' ? (
        <div className="bg-white rounded-2xl p-3 border border-gray-200/80 shadow-2xs flex flex-col lg:flex-row lg:flex-wrap lg:items-center justify-between gap-2.5">
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto lg:flex-1">
            <div className="relative col-span-2 sm:flex-1 sm:min-w-[200px] sm:max-w-xs">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar protocolo, motorista, placa, localização..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#F3F5F7] border border-gray-200 text-xs text-[#15191D] placeholder-gray-400 focus:outline-none focus:border-[#FFD400]"
              />
            </div>

            <div className="inline-flex min-w-0 items-center gap-1.5 bg-[#F3F5F7] border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs">
              <User className="w-3.5 h-3.5 text-gray-500" />
              <select
                value={viewScope === 'MINE' ? 'MINE' : responsibleFilterId || 'TEAM'}
                onChange={(e) => changeScopeFilter(e.target.value)}
                className="min-w-0 w-full sm:w-auto truncate bg-transparent font-semibold text-[#15191D] focus:outline-none cursor-pointer"
              >
                <option value="MINE">
                  Meus fretes em monitoramento ({currentUser.name.split(' ')[0]})
                </option>
                {canViewTeam && <option value="TEAM">Todos os Operadores (Equipe)</option>}
                {canViewTeam &&
                  monitoramentoOperators.map((op) => (
                    <option key={op.id} value={op.id}>
                      Operador: {op.name}
                    </option>
                  ))}
              </select>
            </div>

            <div className="inline-flex min-w-0 items-center gap-1.5 bg-[#F3F5F7] border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs">
              <select
                value={stageFilter}
                onChange={(e) => {
                  setStageFilter(e.target.value);
                  setActivePage(1);
                }}
                className="min-w-0 w-full sm:w-auto truncate bg-transparent font-semibold text-[#15191D] focus:outline-none cursor-pointer"
              >
                <option value="TODOS">Etapa ativa: Todas</option>
                {MONITORING_STAGES_ORDER.filter(
                  (s) => s.id !== 'ENTREGUE' && s.id !== 'FINALIZADO'
                ).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="inline-flex min-w-0 items-center gap-1.5 bg-[#F3F5F7] border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs">
              <Calendar className="w-3.5 h-3.5 text-gray-500" />
              <select
                value={periodFilter}
                onChange={(e) => {
                  setPeriodFilter(e.target.value as 'HOJE' | 'SEMANA' | 'MES' | 'TODOS');
                  setActivePage(1);
                }}
                className="min-w-0 w-full sm:w-auto truncate bg-transparent font-semibold text-[#15191D] focus:outline-none cursor-pointer"
              >
                <option value="TODOS">Todos os dias</option>
                <option value="HOJE">Coletas de hoje</option>
                <option value="SEMANA">Esta semana</option>
                <option value="MES">Este mês</option>
              </select>
            </div>

            <div className="inline-flex min-w-0 items-center gap-1.5 bg-[#F3F5F7] border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs">
              <select
                value={origemFilter}
                onChange={(e) => {
                  setOrigemFilter(e.target.value as 'TODAS' | FreightCommercialOrigin);
                  setActivePage(1);
                }}
                className="min-w-0 w-full sm:w-auto truncate bg-transparent font-semibold text-[#15191D] focus:outline-none cursor-pointer"
              >
                <option value="TODAS">Origem: Todas</option>
                <option value="FRETEBRAS">FreteBras</option>
                <option value="CLIENTE_DIRETO">Cliente Direto</option>
                <option value="CONTRATO">Contrato</option>
                <option value="OUTRAS_ORIGENS">Outras</option>
              </select>
            </div>

            <div className="inline-flex min-w-0 items-center gap-1.5 bg-[#F3F5F7] border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs">
              <select
                value={modalidadeFilter}
                onChange={(e) => {
                  setModalidadeFilter(e.target.value as 'TODAS' | FreightExecutionModality);
                  setActivePage(1);
                }}
                className="min-w-0 w-full sm:w-auto truncate bg-transparent font-semibold text-[#15191D] focus:outline-none cursor-pointer"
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
              onChange={(e) => {
                setCteFilter(e.target.value);
                setActivePage(1);
              }}
              placeholder="CT-e / Chave"
              className="min-w-0 w-full sm:w-28 px-2.5 py-1.5 rounded-xl bg-[#F3F5F7] border border-gray-200 text-xs text-[#15191D] placeholder-gray-400 focus:outline-none focus:border-[#FFD400]"
            />
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setFinPage(1);
                setPanelMode('FINALIZADOS');
              }}
              className="inline-flex items-center justify-center gap-1.5 bg-[#080B0D] hover:bg-gray-800 text-[#FFD400] text-xs font-extrabold px-3.5 py-2 rounded-xl shadow-xs cursor-pointer transition"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>Ver Finalizados</span>
              <span className="ml-0.5 px-1.5 py-0.5 rounded-md bg-[#FFD400] text-[#080B0D] text-[10px] font-black tabular-nums">
                {stats.finalizados}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleManualRefresh()}
              className="inline-flex items-center justify-center gap-1.5 bg-[#F3F5F7] hover:bg-gray-200 text-[#15191D] text-xs font-bold px-3 py-2 rounded-xl border border-gray-200 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-2xl p-3 border border-emerald-200 shadow-2xs flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <button
              type="button"
              onClick={() => setPanelMode('ATIVOS')}
              className="inline-flex items-center gap-1.5 bg-[#080B0D] hover:bg-gray-800 text-[#FFD400] text-xs font-extrabold px-3.5 py-2 rounded-xl cursor-pointer transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar aos Ativos</span>
            </button>

            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={finSearchInput}
                onChange={(e) => setFinSearchInput(e.target.value)}
                placeholder="Buscar protocolo, motorista, cliente, rota..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#F3F5F7] border border-gray-200 text-xs text-[#15191D] placeholder-gray-400 focus:outline-none focus:border-[#FFD400]"
              />
            </div>

            <div className="inline-flex items-center gap-1.5 bg-[#F3F5F7] border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs">
              <User className="w-3.5 h-3.5 text-gray-500" />
              <select
                value={viewScope === 'MINE' ? 'MINE' : responsibleFilterId || 'TEAM'}
                onChange={(e) => changeScopeFilter(e.target.value)}
                className="bg-transparent font-semibold text-[#15191D] focus:outline-none cursor-pointer"
              >
                <option value="MINE">
                  Meus finalizados ({currentUser.name.split(' ')[0]})
                </option>
                {canViewTeam && <option value="TEAM">Todos os Operadores (Equipe)</option>}
                {canViewTeam &&
                  monitoramentoOperators.map((op) => (
                    <option key={op.id} value={op.id}>
                      Operador: {op.name}
                    </option>
                  ))}
              </select>
            </div>

            <div className="inline-flex items-center gap-1.5 bg-[#F3F5F7] border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs">
              <select
                value={finStatusFilter}
                onChange={(e) => {
                  setFinStatusFilter(e.target.value as 'TODAS' | 'FINALIZADO' | 'ENTREGUE');
                  setFinPage(1);
                }}
                className="bg-transparent font-semibold text-[#15191D] focus:outline-none cursor-pointer"
              >
                <option value="TODAS">Situação: Finalizados e Entregues</option>
                <option value="FINALIZADO">Somente Finalizado</option>
                <option value="ENTREGUE">Somente Entregue</option>
              </select>
            </div>

            <div className="inline-flex items-center gap-1.5 bg-[#F3F5F7] border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs">
              <Calendar className="w-3.5 h-3.5 text-gray-500" />
              <select
                value={finPeriodFilter}
                onChange={(e) => {
                  setFinPeriodFilter(e.target.value as 'HOJE' | 'SEMANA' | 'MES' | 'TODOS');
                  setFinPage(1);
                }}
                className="bg-transparent font-semibold text-[#15191D] focus:outline-none cursor-pointer"
              >
                <option value="TODOS">Todo o período</option>
                <option value="HOJE">Hoje</option>
                <option value="SEMANA">Últimos 7 dias</option>
                <option value="MES">Este mês</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleManualRefresh()}
            className="inline-flex items-center gap-1.5 bg-[#F3F5F7] hover:bg-gray-200 text-[#15191D] text-xs font-bold px-3 py-2 rounded-xl border border-gray-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
        </div>
      )}

      {/* 4. CARDS ATIVOS OU TABELA COMPACTA DE FINALIZADOS */}
      <div className="fa-workspace">
        {panelMode === 'ATIVOS' ? (
          <div className="fa-card-region">
            <div className="fa-list-meta">
              <span>
                {activeTotalMatched} frete(s) ativo(s) encontrado(s) • Página {activePage} de{' '}
                {activeTotalPages}
              </span>
              <span>Monitoramento operacional ({FREIGHT_PAGE_SIZE} por página)</span>
            </div>
            {loading && freights.length === 0 ? (
              <div className="fa-empty" role="status">
                <RefreshCw className="h-7 w-7 animate-spin text-slate-300" />
                Carregando fretes ativos em monitoramento...
              </div>
            ) : freights.length === 0 ? (
              <div className="fa-empty">
                <Truck className="h-9 w-9 text-slate-300" />
                <strong className="text-sm text-slate-600">Nenhum frete ativo encontrado</strong>
                <p>
                  Fretes entregues ou finalizados ficam disponíveis em &quot;Ver Finalizados&quot;.
                </p>
              </div>
            ) : (
              <>
                <div className="fa-card-grid">
                  {freights.map((f) => (
                    <FreightCard
                      key={f.id}
                      freight={f}
                      userId={currentUser.id}
                      selected={selectedFreight?.id === f.id}
                      showPendingOrderBadge={isOperationalProfile}
                      saldoAlert={canSeeSaldoAlerts ? evaluateFreightSaldoAlert(f) : undefined}
                      adiantAlert={
                        canSeeSaldoAlerts ? evaluateFreightAdiantamentoAlert(f) : undefined
                      }
                      onOpen={(event) => {
                        detailTriggerRef.current = event.currentTarget;
                        handleSelectFreight(f);
                      }}
                      onViewScript={() => setScriptExportFreight(f)}
                      onDelete={canDeleteFreight(currentUser, f) ? () => openDeleteModal(f) : undefined}
                    />
                  ))}
                </div>
                {activeTotalPages > 1 && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-slate-200 px-4 py-3 shadow-2xs">
                    <span className="text-xs font-semibold text-slate-600">
                      Mostrando {(activePage - 1) * FREIGHT_PAGE_SIZE + 1}–
                      {Math.min(activePage * FREIGHT_PAGE_SIZE, activeTotalMatched)} de{' '}
                      {activeTotalMatched} ativos
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={activePage <= 1 || loading}
                        onClick={() => setActivePage((p) => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        Anterior
                      </button>
                      <span className="px-3 py-1.5 rounded-xl bg-[#080B0D] text-[#FFD400] text-xs font-black tabular-nums">
                        {activePage} / {activeTotalPages}
                      </span>
                      <button
                        type="button"
                        disabled={activePage >= activeTotalPages || loading}
                        onClick={() => setActivePage((p) => Math.min(activeTotalPages, p + 1))}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        Próxima
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-100 bg-slate-50/70">
              <div className="flex items-center gap-2">
                <Archive className="w-4 h-4 text-emerald-700" />
                <h2 className="text-sm font-black text-[#15191D]">
                  Histórico de Fretes Finalizados e Entregues
                </h2>
              </div>
              <span className="text-xs font-semibold text-slate-500">
                {finTotalMatched} registro(s) • Página {finPage} de {finTotalPages}
              </span>
            </div>

            {loading && finalizedRows.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs font-semibold text-slate-500">
                <RefreshCw className="w-6 h-6 animate-spin text-slate-400" />
                <span>Carregando fretes finalizados...</span>
              </div>
            ) : finalizedRows.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-center px-4">
                <CheckCircle2 className="w-8 h-8 text-slate-300" />
                <p className="text-sm font-bold text-slate-600">
                  Nenhum frete finalizado ou entregue encontrado
                </p>
                <p className="text-xs text-slate-400">
                  Ajuste os filtros de busca ou período para visualizar outros registros históricos.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-extrabold uppercase tracking-wide text-slate-500">
                      <th className="py-2.5 px-3.5">Protocolo</th>
                      <th className="py-2.5 px-3.5">Motorista</th>
                      <th className="py-2.5 px-3.5">Cliente</th>
                      <th className="py-2.5 px-3.5">Rota</th>
                      <th className="py-2.5 px-3.5">Data de Entrega</th>
                      <th className="py-2.5 px-3.5">Situação</th>
                      <th className="py-2.5 px-3.5 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {finalizedRows.map((f) => {
                      const adiantAlert = canSeeSaldoAlerts
                        ? evaluateFreightAdiantamentoAlert(f)
                        : null;
                      const saldoAlert = canSeeSaldoAlerts ? evaluateFreightSaldoAlert(f) : null;
                      const rowClass =
                        adiantAlert?.level === 'ADIANTAMENTO_ATRASADO_6H' ||
                        saldoAlert?.level === 'SALDO_ATRASADO_24H'
                          ? 'bg-red-50/90 hover:bg-red-100/75 border-l-4 border-l-[#C81E1E] transition-colors'
                          : saldoAlert?.level === 'PENDENTE_SALDO'
                          ? 'bg-amber-50/90 hover:bg-amber-100/70 border-l-4 border-l-[#FFD400] transition-colors'
                          : 'hover:bg-amber-50/40 transition-colors';
                      return (
                        <tr key={f.id} className={rowClass}>
                          <td className="py-2.5 px-3.5 font-mono font-black text-[#080B0D] whitespace-nowrap">
                            {f.protocol}<ViagemBadge protocolo={f.viagemProtocolo} ordem={f.viagemOrdem} /><MonitoraBadges monitora={f.monitora} /><UnitUnavailableBadge unit={f.unidadeOperacional} compact className="ml-1" />
                          </td>
                          <td className="py-2.5 px-3.5 font-semibold text-slate-800 whitespace-nowrap">
                            {f.motoristaNome || 'Não informado'}
                          </td>
                          <td className="py-2.5 px-3.5 font-bold text-[#15191D] max-w-[220px] truncate">
                            {f.cliente}
                          </td>
                          <td className="py-2.5 px-3.5 text-slate-700 whitespace-nowrap">
                            {f.origemCidadeUf} → {f.destinoCidadeUf}
                          </td>
                          <td className="py-2.5 px-3.5 text-slate-600 whitespace-nowrap tabular-nums">
                            {formatTextEmbeddedIsoDatesBr(f.entregaComprovadaEm) || formatIsoDateBr(f.dataEntregaPrevistaIso)}
                          </td>
                          <td className="py-2.5 px-3.5 whitespace-nowrap">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-extrabold ${getMonitoringBadgeStyle(
                                  f.situacaoMonitoramento
                                )}`}
                              >
                                {formatSituacaoMonitoramentoLabel(f.situacaoMonitoramento)}
                              </span>
                              {adiantAlert?.level === 'ADIANTAMENTO_ATRASADO_6H' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#C81E1E] text-white text-[10.5px] font-black">
                                  <AlertTriangle className="w-3 h-3" />
                                  Adiant. &gt; 6h
                                </span>
                              )}
                              {saldoAlert?.level === 'SALDO_ATRASADO_24H' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#C81E1E] text-white text-[10.5px] font-black">
                                  <AlertTriangle className="w-3 h-3" />
                                  Saldo &gt; 24h
                                </span>
                              )}
                              {saldoAlert?.level === 'PENDENTE_SALDO' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFD400] text-[#080B0D] border border-amber-500 text-[10.5px] font-black">
                                  <Clock className="w-3 h-3" />
                                  Pendência Saldo
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={(event) => {
                                  detailTriggerRef.current = event.currentTarget;
                                  handleSelectFreight(f);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#080B0D] hover:bg-gray-800 text-[#FFD400] text-[11px] font-extrabold cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Detalhes</span>
                              </button>
                              {canDeleteFreight(currentUser, f) && <button
                                type="button"
                                onClick={() => setConfirmDeleteFreight(f)}
                                className="inline-flex items-center justify-center p-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer"
                                title="Excluir frete permanentemente"
                                aria-label={`Excluir frete ${f.protocol}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {finTotalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-100 bg-slate-50/50">
                <span className="text-xs font-semibold text-slate-600">
                  Mostrando {(finPage - 1) * FREIGHT_PAGE_SIZE + 1}–
                  {Math.min(finPage * FREIGHT_PAGE_SIZE, finTotalMatched)} de {finTotalMatched}{' '}
                  registros
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={finPage <= 1 || loading}
                    onClick={() => setFinPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Anterior
                  </button>
                  <span className="px-3 py-1.5 rounded-xl bg-[#080B0D] text-[#FFD400] text-xs font-black tabular-nums">
                    {finPage} / {finTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={finPage >= finTotalPages || loading}
                    onClick={() => setFinPage((p) => Math.min(finTotalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    Próxima
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {selectedFreight && (
          <CorporateModal
            isOpen={Boolean(selectedFreight)}
            onClose={closeDetailModal}
            maxWidth="6xl"
            variant="plus"
            bodyClassName="p-3 sm:p-4 bg-[#F4F6F9] text-[15px] lg:overflow-hidden"
            icon={<Truck className="w-6 h-6" />}
            title={`Detalhes do Frete — ${selectedFreight.protocol}`}
            badge={
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-lg border px-2 sm:px-2.5 py-0.5 text-[10px] sm:text-xs font-extrabold ${getMonitoringBadgeStyle(
                    selectedFreight.situacaoMonitoramento
                  )}`}
                >
                  {formatSituacaoMonitoramentoLabel(selectedFreight.situacaoMonitoramento)}
                </span>
                {selectedFreight.empresaMarca &&
                  (CARRIER_BRANDS as readonly string[]).includes(selectedFreight.empresaMarca) && (
                    <span className="inline-flex items-center rounded-md sm:rounded-lg border border-slate-200 bg-white px-1 py-0 sm:px-2.5 sm:py-1 shadow-2xs">
                      <CarrierBrandLogo brand={selectedFreight.empresaMarca} size="md" className="max-sm:h-5 max-sm:px-1 max-sm:py-0 max-sm:border-0 max-sm:shadow-none" />
                    </span>
                  )}
                <UnitUnavailableBadge unit={selectedFreight.unidadeOperacional} />
                {isOperationalProfile &&
                  selectedFreight.ordemColetaPendente &&
                  !selectedFreight.ordemCarregamentoNumero && (
                    <span className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-extrabold text-amber-900">
                      <Clock className="w-3 h-3" />
                      Ordem de coleta pendente
                    </span>
                  )}
              </div>
            }
            subtitle={`${selectedFreight.cliente} • ${selectedFreight.origemCidadeUf} → ${selectedFreight.destinoCidadeUf} • Financeiro: ${formatSituacaoFinanceiraLabel(
              selectedFreight.situacaoFinanceira
            )}`}
            footer={
              <div className="flex flex-wrap max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[scrollbar-width:none] max-sm:[&_button]:whitespace-nowrap items-center justify-between gap-2 w-full">
                <div className="flex flex-wrap max-sm:flex-nowrap max-sm:shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setScriptExportFreight(selectedFreight)}
                    className="inline-flex items-center gap-1.5 bg-[#080B0D] hover:bg-zinc-800 text-[#FFD400] font-extrabold px-3.5 py-2 rounded-xl text-xs cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Ver Script</span>
                  </button>
                  {selectedFreight.empresaMarca !== 'AXD' && (
                    <button
                      type="button"
                      onClick={() => setOrderModalFreight(selectedFreight)}
                      className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-100 text-[#15191D] border border-slate-300 font-extrabold px-3.5 py-2 rounded-xl text-xs cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Ordem de Coleta (PDF)</span>
                    </button>
                  )}
                  {canViewFinancialValuesAndStats(currentUser) && (
                    <button
                      type="button"
                      onClick={() => setRpaFreight(selectedFreight)}
                      className="inline-flex items-center gap-1.5 bg-[#FFD400] hover:brightness-105 text-[#080B0D] font-extrabold px-3.5 py-2 rounded-xl text-xs cursor-pointer"
                      title="Recibo de Pagamento a Autônomo do motorista"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      <span>RPA</span>
                    </button>
                  )}
                  {selectedFreight.situacaoMonitoramento !== 'FINALIZADO' &&
                    selectedFreight.situacaoMonitoramento !== 'ENTREGUE' && (
                      <button
                        type="button"
                        onClick={() => {
                          setReturnTarget('EXPEDICAO');
                          setShowReturnExpedicaoModal(true);
                        }}
                        className="inline-flex items-center gap-1.5 bg-red-50 hover:bg-red-100 text-[#E5252A] border border-red-200 font-extrabold px-3.5 py-2 rounded-xl text-xs cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Devolver à Expedição</span>
                      </button>
                    )}
                  {/* O Comercial é o dono do frete: o Monitoramento devolve para ele (só antes de a carga sair) */}
                  {!['CARREGADO_EM_TRANSPORTE', 'NO_LOCAL_ENTREGA', 'ENTREGUE', 'FINALIZADO'].includes(String(selectedFreight.situacaoMonitoramento || '')) && (
                    <button
                      type="button"
                      onClick={() => {
                        setReturnTarget('COMERCIAL');
                        setShowReturnExpedicaoModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 bg-red-50 hover:bg-red-100 text-[#E5252A] border border-red-200 font-extrabold px-3.5 py-2 rounded-xl text-xs cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Devolver ao Comercial</span>
                    </button>
                  )}
                  {canReopenSelected && (
                    <button
                      type="button"
                      onClick={() => {
                        setReopenTargetStage('NO_LOCAL_ENTREGA');
                        setReopenReason('');
                        setShowReopenModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-extrabold px-3.5 py-2 rounded-xl text-xs cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reabrir frete</span>
                    </button>
                  )}
                  {canDeleteFreight(currentUser, selectedFreight) && (
                    <button
                      type="button"
                      onClick={() => openDeleteModal(selectedFreight)}
                      className="inline-flex items-center gap-1.5 bg-white hover:bg-red-50 text-red-700 border border-red-300 font-extrabold px-3.5 py-2 rounded-xl text-xs cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Excluir</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2 max-sm:shrink-0">
                  {activeTab !== 'ACOMPANHAMENTO' &&
                    selectedFreight.situacaoMonitoramento !== 'FINALIZADO' && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('ACOMPANHAMENTO')}
                        className="inline-flex items-center gap-1.5 bg-[#FFD400] hover:bg-[#ffe033] text-[#080B0D] font-extrabold px-4 py-2 rounded-xl text-xs cursor-pointer shadow-xs"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        <span>Atualizar Etapa / Monitorar</span>
                      </button>
                    )}
                  <button
                    type="button"
                    data-detail-close
                    onClick={closeDetailModal}
                    className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            }
          >
            <div id="active-freight-content" className="grid grid-cols-1 lg:grid-cols-[330px_minmax(0,1fr)] gap-4 lg:h-full lg:min-h-0 [&_input:not([type=checkbox]):not([type=radio]):not([type=file])]:min-h-[44px] [&_input]:text-[15px] [&_select]:min-h-[44px] [&_select]:text-[15px] [&_textarea]:text-[15px]">
              {/* Lateral fixa: motorista, rota e datas */}
              <aside className="min-w-0 lg:min-h-0 overflow-hidden">
                <FreightHero freight={selectedFreight} />
              </aside>

              <div className="flex flex-col gap-3 lg:min-h-0">
              {/* Abas */}
              <div
                className="flex items-center gap-1 overflow-x-auto bg-white rounded-2xl border border-slate-200 p-1.5 shadow-sm shrink-0 fa-thin-scroll"
                role="group"
                aria-label="Seções dos detalhes do frete"
              >
                {[
                  { id: 'RESUMO', label: 'Resumo' },
                  { id: 'CLIENTE', label: 'Cliente' },
                  { id: 'DADOS_ORDEM', label: 'Motorista e Veículo' },
                  { id: 'ACOMPANHAMENTO', label: 'Monitoramento' },
                  { id: 'ANEXOS', label: `Documentos (${detailAnexos.length})` },
                  { id: 'OCORRENCIAS', label: `Ocorrências (${detailOcorrencias.length})` },
                  { id: 'HISTORICO', label: 'Histórico' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={activeTab === tab.id}
                    aria-controls="active-freight-content"
                    onClick={() => setActiveTab(tab.id as typeof activeTab)}
                    className={`shrink-0 px-3.5 py-2 rounded-xl text-[13px] font-extrabold transition cursor-pointer whitespace-nowrap ${
                      activeTab === tab.id
                        ? 'bg-[#080B0D] text-[#FFD400] shadow'
                        : 'text-slate-600 hover:text-[#080B0D] hover:bg-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Etapas do monitoramento em linha */}
              <section className="bg-white rounded-2xl border border-slate-200 px-4 py-3 shadow-sm shrink-0" aria-label="Etapas do monitoramento">
                <ol className="grid grid-cols-4 xl:grid-cols-8 gap-x-1 gap-y-3">
                  {MONITORING_STAGES_ORDER.map((st, idx) => {
                    const currentIdx = MONITORING_STAGES_ORDER.findIndex((s) => s.id === selectedFreight.situacaoMonitoramento);
                    const isCurrent = st.id === selectedFreight.situacaoMonitoramento;
                    const isDone = currentIdx > idx;
                    return (
                      <li key={st.id} data-state={isCurrent ? 'current' : isDone ? 'done' : 'pending'} aria-current={isCurrent ? 'step' : undefined} className="relative flex flex-col items-center text-center gap-1.5 min-w-0">
                        {idx > 0 && <span className={`absolute top-[13px] right-1/2 w-full h-[3px] -z-0 ${isDone || isCurrent ? 'bg-emerald-500' : 'bg-slate-200'}`} aria-hidden="true" />}
                        <span className={`relative z-[1] w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold ${isCurrent ? 'bg-[#FFD400] text-[#080B0D] ring-4 ring-[#FFD400]/30' : isDone ? 'bg-emerald-600 text-white' : 'bg-white border-2 border-slate-300 text-slate-500'}`} aria-hidden="true">
                          {isDone ? <Check size={14} /> : idx + 1}
                        </span>
                        <span className={`text-[11.5px] leading-tight ${isCurrent ? 'font-black text-[#080B0D]' : isDone ? 'font-semibold text-emerald-800' : 'font-medium text-slate-500'}`}>{st.shortLabel}</span>
                      </li>
                    );
                  })}
                </ol>
              </section>

              {/* Conteúdo da aba */}
              <div className="space-y-4 lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:pr-1 fa-thin-scroll">
              <PixPendenciaAlert pendencia={selectedFreight.pixPendencia} freightId={selectedFreight.id} protocol={selectedFreight.protocol} userId={currentUser.id} mode="operacao" motoristaNome={selectedFreight.motoristaNome} motoristaTelefone={selectedFreight.motoristaTelefone} />
              {activeTab === 'RESUMO' && (
                <FreightOverview
                  freight={selectedFreight}
                  canSeeSaldoAlerts={canSeeSaldoAlerts}
                  onOpenClientTab={() => setActiveTab('CLIENTE')}
                  onSaveManualLocation={canEditMonitoringLocation ? handleSaveManualLocation : undefined}
                />
              )}

              {/* ABA CLIENTE: DADOS CADASTRAIS COMPLETOS VINCULADOS AO FRETE */}
              {activeTab === 'CLIENTE' && (
                <form
                  onSubmit={(e) => void handleSaveCustomerData(e)}
                  className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2.5">
                      <span className="w-8 h-8 rounded-xl bg-[#FFD400] text-[#080B0D] flex items-center justify-center shrink-0">
                        <Building2 size={17} />
                      </span>
                      <div>
                        <h3 className="text-sm font-extrabold text-[#15191D]">
                          Dados Cadastrais do Cliente Vinculado ao Frete
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          Recuperados automaticamente do banco atual. Edições autorizadas atualizam o cadastro sem duplicar registros.
                        </p>
                      </div>
                    </div>
                    {canEditSelectedClient ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
                        <CheckCircle2 size={12} />
                        Edição autorizada
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-bold">
                        Somente leitura
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        Razão Social *
                      </label>
                      <input
                        type="text"
                        value={cliRazaoSocial}
                        disabled={!canEditSelectedClient || savingCliente}
                        onChange={(e) => setCliRazaoSocial(e.target.value)}
                        placeholder="Razão Social do cliente"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs font-bold text-[#15191D] disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        Nome Fantasia
                      </label>
                      <input
                        type="text"
                        value={cliNomeFantasia}
                        disabled={!canEditSelectedClient || savingCliente}
                        onChange={(e) => setCliNomeFantasia(e.target.value)}
                        placeholder="Nome Fantasia"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs font-semibold text-[#15191D] disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        CNPJ / CPF
                      </label>
                      <input
                        type="text"
                        value={cliCnpjCpf}
                        disabled={!canEditSelectedClient || savingCliente}
                        onChange={(e) => setCliCnpjCpf(e.target.value)}
                        placeholder="00.000.000/0001-00"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs font-mono font-bold text-[#15191D] disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        Inscrição Estadual
                      </label>
                      <input
                        type="text"
                        value={cliInscricaoEstadual}
                        disabled={!canEditSelectedClient || savingCliente}
                        onChange={(e) => setCliInscricaoEstadual(e.target.value)}
                        placeholder="Inscrição Estadual ou ISENTO"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs font-mono text-[#15191D] disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        Responsável
                      </label>
                      <input
                        type="text"
                        value={cliResponsavel}
                        disabled={!canEditSelectedClient || savingCliente}
                        onChange={(e) => setCliResponsavel(e.target.value)}
                        placeholder="Nome e cargo do responsável"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs text-[#15191D] disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        Telefone / WhatsApp
                      </label>
                      <input
                        type="text"
                        value={cliTelefone}
                        disabled={!canEditSelectedClient || savingCliente}
                        onChange={(e) => setCliTelefone(e.target.value)}
                        placeholder="(00) 90000-0000"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs text-[#15191D] disabled:bg-slate-50"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        E-mail
                      </label>
                      <input
                        type="email"
                        value={cliEmail}
                        disabled={!canEditSelectedClient || savingCliente}
                        onChange={(e) => setCliEmail(e.target.value)}
                        placeholder="logistica@empresa.com.br"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs text-[#15191D] disabled:bg-slate-50"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        Endereço Completo
                      </label>
                      <input
                        type="text"
                        value={cliEndereco}
                        disabled={!canEditSelectedClient || savingCliente}
                        onChange={(e) => setCliEndereco(e.target.value)}
                        placeholder="Logradouro, número, bairro, cidade/UF e CEP"
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs text-[#15191D] disabled:bg-slate-50"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                        Observações Comerciais
                      </label>
                      <textarea
                        rows={3}
                        value={cliObservacoes}
                        disabled={!canEditSelectedClient || savingCliente}
                        onChange={(e) => setCliObservacoes(e.target.value)}
                        placeholder="Condições comerciais, exigências documentais e horários de recebimento..."
                        className="w-full px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs text-[#15191D] disabled:bg-slate-50"
                      />
                    </div>
                  </div>

                  {canEditSelectedClient && (
                    <div className="flex justify-end pt-2 border-t border-slate-100">
                      <button
                        type="submit"
                        disabled={savingCliente}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#080B0D] hover:bg-gray-800 text-[#FFD400] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                      >
                        <Save size={14} />
                        <span>{savingCliente ? 'Salvando...' : 'Salvar Dados do Cliente'}</span>
                      </button>
                    </div>
                  )}
                </form>
              )}

              {/* TAB 1: ACOMPANHAMENTO E AVANÇO DE ETAPA */}
              {activeTab === 'ACOMPANHAMENTO' && (
                <div className="space-y-3.5">
                  {/* Resumo Rápido dos Dados do Cliente na Aba Monitoramento */}
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-extrabold text-[#15191D]">
                          {selectedFreight.cliente}
                          {selectedFreight.clienteNomeFantasia
                            ? ` (${selectedFreight.clienteNomeFantasia})`
                            : ''}
                        </span>
                        {(selectedFreight.clienteCnpj || selectedFreight.remetenteCnpjCpf) && (
                          <span className="font-mono text-[11px] font-bold text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200">
                            CNPJ/CPF: {selectedFreight.clienteCnpj || selectedFreight.remetenteCnpjCpf}
                          </span>
                        )}
                        {(selectedFreight.clienteInscricaoEstadual || selectedFreight.remetenteIe) && (
                          <span className="font-mono text-[11px] text-slate-500">
                            IE: {selectedFreight.clienteInscricaoEstadual || selectedFreight.remetenteIe}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-600">
                        <strong>Resp.:</strong>{' '}
                        {selectedFreight.clienteResponsavel || selectedFreight.clienteContato || '—'} •{' '}
                        <strong>Tel.:</strong>{' '}
                        {selectedFreight.clienteTelefone || selectedFreight.remetenteTelefone || '—'} •{' '}
                        <strong>E-mail:</strong> {selectedFreight.clienteEmail || '—'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('CLIENTE')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-[11px] font-extrabold text-[#080B0D] cursor-pointer shrink-0"
                    >
                      <Building2 size={12} />
                      <span>Ver Dados do Cliente</span>
                    </button>
                  </div>

                  <h3 className="pt-1 text-xs font-black text-slate-700">Operação do monitoramento</h3>

                  {selectedFreight.situacaoMonitoramento === 'FINALIZADO' ? (
                    <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-2">
                      <div className="flex items-center gap-2 text-emerald-900 font-black text-xs">
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span>Frete Finalizado — Registro Histórico Protegido</span>
                      </div>
                      <p className="text-xs text-emerald-900/90 leading-relaxed">
                        Este frete foi concluído e permanece arquivado na lista de Finalizados. Caso seja necessária alguma correção ou reconferência, utilize a opção <strong>Reabrir frete</strong>.
                      </p>
                      {canReopenSelected && (
                        <button
                          type="button"
                          onClick={() => {
                            setReopenTargetStage('NO_LOCAL_ENTREGA');
                            setReopenReason('');
                            setShowReopenModal(true);
                          }}
                          className="inline-flex items-center gap-1.5 bg-[#080B0D] hover:bg-gray-800 text-[#FFD400] font-extrabold px-3.5 py-2 rounded-xl text-xs cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reabrir frete</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                  {/* Status do Monitoramento: só leitura. Mudança de etapa agora é no Monitora 2XR. */}
                  <div className="bg-[#FFFDF0] border-2 border-[#FFD400] rounded-2xl p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <p className="text-xs font-black text-[#080B0D] uppercase">
                        Status do Monitoramento
                      </p>
                      <span className="text-[10px] font-bold text-gray-600">
                        Atual: {formatSituacaoMonitoramentoLabel(selectedFreight.situacaoMonitoramento)}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-700">
                      A mudança de etapa (coleta, trânsito, entrega etc.) agora é feita no <strong>Monitora 2XR</strong>.
                    </p>
                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent('rodovar:workspace-navigate', { detail: { section: 'monitora_2xr', recordId: selectedFreight.id } }))}
                      className="inline-flex items-center gap-1.5 bg-[#080B0D] hover:bg-gray-800 text-[#FFD400] font-extrabold px-3.5 py-2 rounded-xl text-xs cursor-pointer"
                    >
                      Abrir no Monitora 2XR
                    </button>
                    <EmissionStatusBox
                      emissao={selectedFreight.emissaoDocumentos}
                      blocking={false}
                    />
                  </div>

                  {/* Localização e orientações ao motorista (não muda a etapa do frete) */}
                  <form
                    onSubmit={(e) => { e.preventDefault(); void handleSaveLocationAndInstructions(); }}
                    className="bg-white border border-gray-200 rounded-2xl p-3.5 space-y-3"
                  >
                    <p className="text-xs font-black text-[#080B0D] uppercase">
                      Localização e orientações
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="fa-real-event" className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                          Horário Real do Evento (informado)
                        </label>
                        <input id="fa-real-event"
                          type="text"
                          value={realEventTimeInput}
                          onChange={(e) => setRealEventTimeInput(e.target.value)}
                          placeholder="Ex.: 29/10/2026 14:30"
                          className="w-full px-2.5 py-2 rounded-xl border border-gray-300 bg-white text-xs"
                        />
                      </div>

                      <label className="block text-[11px] font-bold text-gray-700">Endereço detalhado de entrega<input className="mt-1 block w-full rounded-xl border border-gray-300 bg-white px-2.5 py-2 text-xs" value={deliveryAddress} onChange={e=>setDeliveryAddress(e.target.value)} maxLength={240}/></label>
<div className="sm:col-span-2">
                        <label htmlFor="fa-location" className="block text-[11px] font-extrabold text-[#15191D] mb-1">
                          Localização do motorista (registro manual)
                        </label>
                        <input id="fa-location"
                          type="text"
                          value={informedLocationInput}
                          onChange={(e) => setInformedLocationInput(e.target.value)}
                          placeholder="Ex.: BR-116 km 420 — Feira de Santana/BA (Posto São Gonçalo)"
                          className="w-full px-2.5 py-1.5 rounded-xl border border-gray-300 bg-white text-xs"
                        />
                      </div>

                      <div>
                        <label htmlFor="fa-expected-delivery" className="block text-[11px] font-bold text-gray-700 mb-1">
                          Previsão Atualizada de Entrega
                        </label>
                        <input id="fa-expected-delivery"
                          type="date"
                          value={previsaoEntregaInput}
                          onChange={(e) => setPrevisaoEntregaInput(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-xl border border-gray-300 bg-white text-xs"
                        />
                      </div>

                      <div>
                        <label htmlFor="fa-stage-note" className="block text-[11px] font-bold text-gray-700 mb-1">
                          Observação
                        </label>
                        <input id="fa-stage-note"
                          type="text"
                          value={stageObservationInput}
                          onChange={(e) => setStageObservationInput(e.target.value)}
                          placeholder="Ex.: Motorista iniciou carregamento na doca 4"
                          className="w-full px-2.5 py-1.5 rounded-xl border border-gray-300 bg-white text-xs"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label htmlFor="fa-driver-guidance" className="block text-[11px] font-bold text-gray-700 mb-1">
                          Contatos e Orientações Passadas ao Motorista
                        </label>
                        <textarea id="fa-driver-guidance"
                          rows={2}
                          value={driverInstructionsInput}
                          onChange={(e) => setDriverInstructionsInput(e.target.value)}
                          placeholder="Orientações de rota, parada autorizada, envio de canhoto..."
                          className="w-full px-2.5 py-1.5 rounded-xl border border-gray-300 bg-white text-xs"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={actionBusy}
                      className="bg-white hover:bg-gray-100 text-[#15191D] border border-gray-300 font-extrabold py-2.5 px-3 rounded-xl transition cursor-pointer text-xs"
                    >
                      Salvar Localização / Orientação
                    </button>
                  </form>

                  {/* Transferência de Responsabilidade no Monitoramento */}
                  {isSupervisor && (
                    <form
                      onSubmit={handleTransferMonitoramento}
                      className="bg-[#F8FAFC] rounded-xl p-3 border border-gray-200 space-y-2"
                    >
                      <p className="text-[11px] font-extrabold text-[#15191D] uppercase">
                        Transferir Operador de Monitoramento
                      </p>
                      <select
                        value={transferTargetId}
                        onChange={(e) => setTransferTargetId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs bg-white"
                      >
                        <option value="">Selecione o novo Operador...</option>
                        {monitoramentoOperators.map((op) => (
                          <option key={op.id} value={op.id}>
                            {op.name} ({op.roleTitle})
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={transferMotivo}
                        onChange={(e) => setTransferMotivo(e.target.value)}
                        placeholder="Motivo da transferência de plantão/operador..."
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
                    </>
                  )}
                </div>
              )}

              {/* TAB 2: DADOS OPERACIONAIS E ORDEM DE COLETA */}
              {activeTab === 'DADOS_ORDEM' && (
                <div className="space-y-3">
                  <div className="bg-[#F8FAFC] rounded-xl p-3.5 border border-gray-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="font-extrabold text-[#15191D] uppercase text-[11px]">
                        Dados Operacionais Recebidos da Expedição
                      </p>

                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase">
                          Endereço de Coleta
                        </p>
                        <p className="font-bold text-[#15191D]">
                          {selectedFreight.enderecoColeta || '—'} ({selectedFreight.origemCidadeUf})
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase">
                          Endereço de Entrega
                        </p>
                        <p className="font-bold text-[#15191D]">
                          {selectedFreight.enderecoEntrega || '—'} ({selectedFreight.destinoCidadeUf})
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase">
                          Contato Coleta / Entrega
                        </p>
                        <p className="font-bold text-[#15191D]">
                          {selectedFreight.clienteContato || '—'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase">
                          Carga / Peso / Veículo
                        </p>
                        <p className="font-bold text-[#15191D]">
                          {selectedFreight.tipoCarga || '—'}{' '}
                          {selectedFreight.pesoKg ? `• ${selectedFreight.pesoKg} kg` : ''} •{' '}
                          {selectedFreight.veiculoNecessario || '—'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase">
                          Motorista / CPF
                        </p>
                        <p className="font-bold text-[#15191D]">
                          {selectedFreight.motoristaNome || '—'} ({selectedFreight.motoristaCpf || '—'})
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase">
                          Transportadora / Placas
                        </p>
                        <p className="font-bold text-[#15191D]">
                          {selectedFreight.transportadorNome || '—'} •{' '}
                          {selectedFreight.placaVeiculo || '—'}{' '}
                          {selectedFreight.placaCarreta ? `/ ${selectedFreight.placaCarreta}` : ''}
                        </p>
                      </div>
{canViewFinancialValuesAndStats(currentUser) && (
                      <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase">
                          Valor Contratado Motorista
                        </p>
                        <p className="font-black text-[#15191D]">
                          {formatCentavosToBrl(selectedFreight.valorContratadoCentavos)}
                        </p>
                      </div>
)}
                      <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase">
                          Tipo de pagamento
                        </p>
                        <p className="mt-0.5">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#11151C] text-[#FFD400] text-[11px] font-black">
                            {describePaymentType(selectedFreight)}
                          </span>
                        </p>
                      </div>
                    </div>

                    {(selectedFreight.instrucoesColetaEntrega ||
                      selectedFreight.condicoesOperacionais) && (
                      <div className="pt-2 border-t border-gray-200">
                        <p className="text-[10px] font-bold text-gray-400 uppercase">
                          Instruções de Coleta e Entrega
                        </p>
                        <p className="text-gray-700 mt-0.5">
                          {selectedFreight.instrucoesColetaEntrega ||
                            selectedFreight.condicoesOperacionais}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: COMPROVANTES E ANEXOS + CONTROLE CT-e & FROTA */}
              {activeTab === 'ANEXOS' && (
                <div className="space-y-3">
                  <FreightCteAndFleetPanel
                    freight={selectedFreight}
                    cteMode={
                      (canOperateMonitoring(currentUser) ||
                        currentUser.accessLevel === 'ADMINISTRADOR' ||
                        currentUser.accessLevel === 'DIRETORIA') &&
                      selectedFreight.situacaoOperacional === 'LIBERADO_MONITORAMENTO' &&
                      !['FINALIZADO', 'CANCELADO', 'DEVOLVIDO_EXPEDICAO'].includes(
                        String(selectedFreight.situacaoMonitoramento)
                      )
                        ? 'editar'
                        : 'leitura'
                    }
                    onFreightUpdated={(updated) => {
                      setSelectedPreview(updated);
                      void invalidateFreightDetailCache(currentUser.id, updated.id);
                      void invalidateFreightQueriesAfterMutation(currentUser.id, updated);
                    }}
                  />
                  <div className="bg-[#F8FAFC] p-3 rounded-xl border border-gray-200 space-y-2">
                    <p className="font-extrabold text-[#15191D]">
                      Anexar Comprovante de Entrega ou Documento
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={attCategory}
                        onChange={(e) =>
                          setAttCategory(e.target.value as FreightAttachmentCategory)
                        }
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs bg-white"
                      >
                        <option value="COMPROVANTE_ENTREGA">
                          Comprovante de Entrega / Canhoto Assinado
                        </option>
                        <option value="CTE">CT-e / Nota Fiscal</option>
                        <option value="MDFE">MDF-e</option>
                        <option value="RPA">RPA</option>
                        <option value="ORDEM_CARREGAMENTO">Ordem de Coleta</option>
                        <option value="OUTRO">Outro Anexo</option>
                      </select>
                      <input
                        id="fretes-ativos-att-input"
                        ref={fileInputRef}
                        type="file"
                        accept="application/pdf,image/*,.pdf,.jpg,.jpeg,.png,.webp,.heic"
                        onChange={handleUploadFile}
                        className="sr-only"
                      />
                      <label
                        htmlFor="fretes-ativos-att-input"
                        className={`inline-flex items-center gap-1.5 bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] font-extrabold px-3.5 py-2 rounded-lg cursor-pointer min-h-[38px] ${
                          attBusy ? 'opacity-60 pointer-events-none' : ''
                        }`}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{attBusy ? 'Enviando...' : 'Anexar Arquivo'}</span>
                      </label>
                    </div>
                  </div>

                  {detailAnexos.length === 0 ? (
                    <p className="text-center text-gray-400 py-6">
                      Nenhum comprovante ou anexo vinculado a este frete.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {detailAnexos.map((att) => (
                        <div
                          key={att.id}
                          className="p-3 rounded-xl border border-gray-200 flex items-center justify-between gap-2 bg-white"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-extrabold bg-gray-100 text-gray-700 px-2 py-0.5 rounded">
                                {att.category}
                              </span>
                              {att.conferido ? (
                                <span className="text-[10px] font-extrabold bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded">
                                  ✓ Conferido ({att.conferidoPorNome})
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold bg-amber-50 text-amber-800 px-2 py-0.5 rounded">
                                  Aguardando conferência
                                </span>
                              )}
                            </div>
                            <p className="font-bold text-[#15191D] truncate mt-1">
                              {att.fileName}
                            </p>
                            <p className="text-[10px] text-gray-400">
                              Enviado por {att.uploadedByName} em {att.uploadedAtFormatted}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                void apiDownloadFreightAttachment(
                                  selectedFreight.id,
                                  att.id,
                                  att.fileName
                                )
                              }
                              className="inline-flex items-center gap-1 text-[11px] font-bold bg-gray-100 hover:bg-gray-200 text-[#15191D] px-2.5 py-1 rounded-lg cursor-pointer"
                            >
                              <Download className="w-3 h-3" />
                              <span>Baixar</span>
                            </button>
                            {att.conferido ? (
                              <button
                                type="button"
                                disabled={attBusy}
                                onClick={() => void handleVerifyAttachment(att.id, false)}
                                className="text-[11px] font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-1 rounded-lg cursor-pointer"
                                title="Clique para desmarcar conferência"
                              >
                                ✓ Conferido
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={attBusy}
                                onClick={() =>
                                  void handleVerifyAttachment(
                                    att.id,
                                    true,
                                    att.category === 'OUTRO'
                                  )
                                }
                                className="text-[11px] font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 rounded-lg cursor-pointer"
                              >
                                Conferir comprovante
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: OCORRÊNCIAS */}
              {(activeTab === 'OCORRENCIAS'||activeTab === 'ACOMPANHAMENTO') && (
                <div className="space-y-3">
                  <form
                    onSubmit={handleCreateOccurrence}
                    className="bg-[#F8FAFC] p-3 rounded-xl border border-gray-200 space-y-2"
                  >
                    <p className="font-extrabold text-[#15191D]">
                      Registrar Atraso, Ocorrência ou Pendência
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={occTitulo}
                        onChange={(e) => setOccTitulo(e.target.value)}
                        placeholder="Título da ocorrência *"
                        className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs bg-white"
                      />
                      <select
                        value={occSeveridade}
                        onChange={(e) =>
                          setOccSeveridade(
                            e.target.value as 'BAIXA' | 'MEDIA' | 'IMPEDITIVA'
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs bg-white font-bold"
                      >
                        <option value="BAIXA">Informativa / Baixa</option>
                        <option value="MEDIA">Atenção / Atraso</option>
                        <option value="IMPEDITIVA">Impeditiva (Bloqueia Finalização)</option>
                      </select>
                    </div>
                    <textarea
                      rows={2}
                      value={occDescricao}
                      onChange={(e) => setOccDescricao(e.target.value)}
                      placeholder="Descrição detalhada da ocorrência em rota/coleta/entrega..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs bg-white"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <input
                          id="fretes-ativos-occ-att"
                          type="file"
                          accept="application/pdf,image/*,.pdf,.jpg,.jpeg,.png,.webp,.heic"
                          onChange={(e) => void handleOccAttachmentChange(e)}
                          className="sr-only"
                        />
                        <label
                          htmlFor="fretes-ativos-occ-att"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 text-[#15191D] font-bold text-xs cursor-pointer min-h-[36px]"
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
                        className="bg-[#080B0D] text-[#FFD400] font-extrabold px-3.5 py-2 rounded-lg text-xs cursor-pointer disabled:opacity-50 min-h-[38px]"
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
                                  {occ.resolved
                                    ? occ.resolutionType === 'SEM_SOLUCAO'
                                      ? 'SEM SOLUÇÃO'
                                      : 'RESOLVIDA'
                                    : 'ABERTA'}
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
                              <div className="flex flex-col gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={occBusy}
                                  onClick={() => void handleResolveOccurrence(occ.id)}
                                  className="bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-extrabold px-2.5 py-1 rounded-lg cursor-pointer"
                                >
                                  Resolver
                                </button>
                                <button
                                  type="button"
                                  disabled={occBusy}
                                  onClick={() => void handleResolveOccurrence(occ.id, { semSolucao: true })}
                                  className="bg-gray-500 hover:bg-gray-600 text-white text-[10px] font-extrabold px-2.5 py-1 rounded-lg cursor-pointer"
                                >
                                  Sem solução
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 5: HISTÓRICO COMPLETO DO ACOMPANHAMENTO */}
              {activeTab === 'HISTORICO' && (
                <div className="space-y-2">
                  {detailHistorico.map((h) => (
                    <div
                      key={h.id}
                      className="p-2.5 rounded-xl bg-[#F8FAFC] border border-gray-200"
                    >
                      <div className="flex items-center justify-between text-[10px] text-gray-400">
                        <span className="font-bold text-gray-600">
                          {h.actorName} ({h.actorSector})
                        </span>
                        <span>Reg.: {h.timestampFormatted}</span>
                      </div>
                      <p className="font-bold text-[#15191D] mt-0.5">{h.summary}</p>
                      {h.horarioRealEvento && (
                        <p className="text-[11px] font-semibold text-blue-800 mt-0.5">
                          Horário real do evento: {h.horarioRealEvento}
                        </p>
                      )}
                      {h.reason && (
                        <p className="text-[11px] text-gray-600 mt-0.5">{h.reason}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
              </div>
              </div>
            </div>
          </CorporateModal>
        )}
      </div>

      {/* =====================================================================
          MODAL: DEVOLVER À EXPEDIÇÃO PARA CORREÇÃO
      ===================================================================== */}
      {showReturnExpedicaoModal && selectedFreight && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleReturnToExpedicao}
            className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-gray-100">
              <h3 className="text-sm font-black text-[#15191D]">
                Devolver Frete {selectedFreight.protocol} {returnTarget === 'COMERCIAL' ? 'ao Comercial' : 'à Expedição'}
              </h3>
              <button
                type="button"
                onClick={() => setShowReturnExpedicaoModal(false)}
                className="text-gray-400 hover:text-gray-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-gray-600">
              {returnTarget === 'COMERCIAL'
                ? `Informe o motivo obrigatório. O frete volta para o Comercial (${selectedFreight.comercialResponsavelNome || 'responsável'}), que é o responsável por ele, e sai do Monitoramento.`
                : `Informe o motivo obrigatório para que a Expedição (${selectedFreight.expedicaoResponsavelNome || 'Responsável'}) faça a correção operacional necessária.`}
            </p>
            <textarea
              rows={3}
              required
              value={returnExpedicaoReason}
              onChange={(e) => setReturnExpedicaoReason(e.target.value)}
              placeholder="Ex.: Placa do implemento divergente ou ajuste nos dados do motorista..."
              className="w-full px-3 py-2 rounded-xl border border-gray-300 text-xs"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowReturnExpedicaoModal(false)}
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={actionBusy}
                className="bg-[#E5252A] hover:bg-red-700 text-white text-xs font-extrabold px-4 py-2 rounded-xl cursor-pointer"
              >
                {returnTarget === 'COMERCIAL' ? 'Confirmar Devolução ao Comercial' : 'Confirmar Devolução à Expedição'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =====================================================================
          MODAL: REABRIR FRETE FINALIZADO OU ENTREGUE
      ===================================================================== */}
      {showReopenModal && selectedFreight && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleReopenFreight}
            className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-gray-100">
              <h3 className="text-sm font-black text-[#15191D]">
                Reabrir Frete {selectedFreight.protocol}
              </h3>
              <button
                type="button"
                onClick={() => setShowReopenModal(false)}
                className="text-gray-400 hover:text-gray-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-gray-600">
              Todo o histórico e comprovantes anteriores serão preservados. Informe o motivo da reabertura (mínimo 5 caracteres):
            </p>
            {selectedFreight.situacaoMonitoramento === 'FINALIZADO' && (
              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Retornar para a etapa
                </label>
                <select
                  value={reopenTargetStage}
                  onChange={(e) => setReopenTargetStage(e.target.value as MonitoringFreightStatus)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 text-xs font-semibold bg-white"
                >
                  <option value="NO_LOCAL_ENTREGA">No local de entrega (painel ativo)</option>
                  <option value="ENTREGUE">Entregue (pendente de conferência final)</option>
                </select>
              </div>
            )}
            <textarea
              rows={3}
              required
              minLength={5}
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder="Ex.: Necessária reconferência do canhoto assinado..."
              className="w-full px-3 py-2 rounded-xl border border-gray-300 text-xs"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowReopenModal(false)}
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={actionBusy || reopenReason.trim().length < 5}
                className="bg-[#080B0D] hover:bg-gray-800 text-[#FFD400] text-xs font-extrabold px-4 py-2 rounded-xl cursor-pointer disabled:opacity-50"
              >
                Confirmar Reabertura
              </button>
            </div>
          </form>
        </div>
      )}
      {rpaFreight && <RpaModal freight={rpaFreight} issuedBy={currentUser.name} onClose={() => setRpaFreight(null)} />}
      {orderModalFreight && (
        <OrdemColetaModal
          freight={orderModalFreight}
          issuedByName={currentUser.name}
          onClose={() => setOrderModalFreight(null)}
        />
      )}

      {scriptExportFreight && (
        <ExportFreightScriptModal
          isOpen={Boolean(scriptExportFreight)}
          freight={scriptExportFreight}
          includeFinancialValues={canViewFinancialValuesAndStats(currentUser)}
          onClose={() => setScriptExportFreight(null)}
        />
      )}

      {confirmDeleteFreight && (
        <CorporateModal
          isOpen={Boolean(confirmDeleteFreight)}
          onClose={() => {
            if (!deletingFreight) {
              setConfirmDeleteFreight(null);
              setDeletePassword('');
              setDeleteError(null);
            }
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
                  setDeleteError(null);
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
          <div className="space-y-3">
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900 space-y-2">
              <p className="font-bold">
                Tem certeza que deseja excluir permanentemente o frete {confirmDeleteFreight.protocol}?
              </p>
              <p className="text-red-800 leading-relaxed">
                Esta ação remove o cadastro completo do frete, ocorrências, histórico, anexos e projeção financeira no servidor e será registrada na Auditoria.
              </p>
            </div>
            <div>
              <label className="block text-xs font-extrabold text-slate-700 mb-1">
                Senha de acesso para confirmar exclusão *
              </label>
              <input
                type="password"
                value={deletePassword}
                onChange={(e) => {
                  setDeletePassword(e.target.value);
                  if (deleteError) setDeleteError(null);
                }}
                placeholder="Digite sua senha de login"
                autoComplete="current-password"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-red-500"
              />
            </div>
            {deleteError && (
              <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {deleteError}
              </p>
            )}
          </div>
        </CorporateModal>
      )}
    </div>
  );
};
