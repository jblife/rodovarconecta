import { sanitizeEquipeApoio } from '../lib/freightExtras.ts';
import crypto from 'crypto';
import { isKnownUnitName } from './routes/unitsRoutes.ts';
import fs from 'fs';
import path from 'path';
import type { Express, Response } from 'express';
import { resolveDataRoot } from './dataRoot.ts';
import type {
  CollectionAuthorizationHistoryItem,
  CollectionAuthorizationRecord,
  CollectionAuthorizationStatus,
  CollectionUrgencyLevel,
  Employee,
  FleetDocumentRecord,
  FleetMaintenanceRecord,
  FleetVehicleStatus,
  FreightCteControl,
  FreightCteFiscalStatus,
  FreightExecutionModality,
  FreightOperationalDatesSummary,
  IntelligentRouteRecord,
  OperationalUnit,
  OwnFleetTripCosts,
  RodovarFleetVehicle,
  RouteConflictAlert,
  RouteMunkOperation,
  RouteRescheduleHistoryEntry,
  RouteStatus,
  RouteStopItem,
  RouteStopType,
  UnifiedFreightRecord,
  UserRole,
} from '../types/index.ts';
import {
  canAccessAutorizacoesColeta,
  canAccessComercialFreights,
  canAccessExpedicaoFreights,
  canAccessFinanceiroFreights,
  canAccessFrotaRodovar,
  canAccessMonitoramentoFreights,
  canAccessRoteirizacao,
  canApproveAutorizacaoColeta,
  canManageFleet,
  isLogisticsManager,
  hasPagePermission,
} from '../lib/permissions.ts';

/** Páginas cujo pessoal pode consultar o histórico operacional de motorista/placa. */
const FREIGHT_HISTORY_PAGES = ['fretes_ativos', 'fretes_comercial', 'fretes_expedicao', 'frota_rodovar', 'autorizacoes_coleta', 'motoristas_bloqueados', 'financeiro', 'roteirizacao'] as const;
import { formatSaoPauloDateTime } from './saoPauloTime.ts';
import { scheduleJsonFileWrite } from './localJsonWriter.ts';
import { persistSystemAssetToNeon, getSystemAssetFromNeon } from '../../neon.ts';
import { cachedRoadLeg } from './roadDistance.ts';

// Avisos no sino (injetados pelo server.ts para evitar import circular)
type HubNotify = (p: { recipientId: string; title: string; subtitle: string; targetSection: any; targetId?: string; dedupeKey: string; dotColor?: 'red' | 'yellow' | 'blue' }) => void;
let hubNotify: HubNotify | null = null;
let hubUsers: () => Employee[] = () => [];
export function setLogisticsHubNotifier(notify: HubNotify, users: () => Employee[]): void {
  hubNotify = notify;
  hubUsers = users;
}
function notifyHub(p: Parameters<HubNotify>[0]) {
  try {
    hubNotify?.(p);
  } catch {
    /* aviso não pode quebrar a operação */
  }
}

const ROOT_DIR = resolveDataRoot();
const LOGISTICS_STORE_PATH = path.join(ROOT_DIR, 'data', 'logistics-hub-store.json');
// Fotos dos veículos da frota (uma por veículo)
const FLEET_PHOTOS_DIR = path.join(ROOT_DIR, 'data', 'fleet-photos');
function detectImageType(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return { mime: 'image/png', ext: 'png' };
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
}
function fleetPhotoPath(vehicleId: string): string {
  return path.join(FLEET_PHOTOS_DIR, String(vehicleId).replace(/[^a-zA-Z0-9_-]/g, '_'));
}

interface LogisticsHubPersistentState {
  version: number;
  nextAuthSequence: number;
  nextRouteSequence: number;
  fleetVehicles: RodovarFleetVehicle[];
  collectionAuthorizations: CollectionAuthorizationRecord[];
  routes: IntelligentRouteRecord[];
  // Estatísticas da roteirização contam rotas criadas a partir desta data ("Zerar estatísticas")
  estatisticasZeradasEmIso?: string;
  estatisticasZeradasPorNome?: string;
  // Parâmetros de custo usados nas estimativas (ajustáveis pelo gestor)
  parametrosCusto?: RouteCostParams;
}

export interface RouteCostParams {
  precoDieselCentavos: number; // R$ por litro
  pedagioCentavosPorKmEixo: number; // aplicado só em trechos rodoviários
  manutencaoCentavosPorKm: number; // desgaste/diária por km
}
export const DEFAULT_ROUTE_COST_PARAMS: RouteCostParams = {
  precoDieselCentavos: 615,
  pedagioCentavosPorKmEixo: 14,
  manutencaoCentavosPorKm: 85,
};
function getRouteCostParams(): RouteCostParams {
  const p = hubState?.parametrosCusto;
  return {
    precoDieselCentavos: Number(p?.precoDieselCentavos) > 0 ? Number(p!.precoDieselCentavos) : DEFAULT_ROUTE_COST_PARAMS.precoDieselCentavos,
    pedagioCentavosPorKmEixo: Number(p?.pedagioCentavosPorKmEixo) >= 0 && p?.pedagioCentavosPorKmEixo !== undefined ? Number(p.pedagioCentavosPorKmEixo) : DEFAULT_ROUTE_COST_PARAMS.pedagioCentavosPorKmEixo,
    manutencaoCentavosPorKm: Number(p?.manutencaoCentavosPorKm) >= 0 && p?.manutencaoCentavosPorKm !== undefined ? Number(p.manutencaoCentavosPorKm) : DEFAULT_ROUTE_COST_PARAMS.manutencaoCentavosPorKm,
  };
}
// Veículos de exemplo criados automaticamente em versões anteriores (não são frota real)
const EXAMPLE_FLEET_IDS = new Set(['frota-rdv-01', 'frota-rdv-02', 'frota-rdv-03', 'frota-rdv-04']);

let hubState: LogisticsHubPersistentState | null = null;

function ensureDataDir(): void {
  const dir = path.dirname(LOGISTICS_STORE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function saveHubState(): void {
  if (!hubState) return;
  scheduleJsonFileWrite(LOGISTICS_STORE_PATH, () => hubState);
}

export function unlinkFreightFromLogisticsHub(freightId: string): void {
  if (!freightId) return;
  const state = getOrLoadLogisticsHubState();
  let changed = false;
  for (const auth of state.collectionAuthorizations) {
    if (auth.freteVinculadoId === freightId) {
      auth.freteVinculadoId = undefined;
      auth.freteVinculadoProtocol = undefined;
      changed = true;
    }
  }
  for (const route of state.routes) {
    if (Array.isArray(route.fretesVinculadosIds) && route.fretesVinculadosIds.includes(freightId)) {
      const keepIndices = route.fretesVinculadosIds
        .map((id, idx) => (id !== freightId ? idx : -1))
        .filter((idx) => idx >= 0);
      route.fretesVinculadosIds = keepIndices.map((idx) => route.fretesVinculadosIds[idx]);
      route.fretesVinculadosProtocols = keepIndices
        .map((idx) => route.fretesVinculadosProtocols?.[idx])
        .filter((p): p is string => Boolean(p));
      changed = true;
    }
  }
  if (changed) {
    saveHubState();
  }
}

function createInitialFleetVehicles(): RodovarFleetVehicle[] {
  const sp = formatSaoPauloDateTime();
  return [
    {
      id: 'frota-rdv-01',
      codigoInterno: 'FROTA-01',
      placa: 'RDV1A23',
      placaCarreta: 'RDV9C01',
      modelo: 'Volvo FH 540 6x4',
      tipoVeiculo: 'Carreta Sider',
      tipoCarroceria: 'Sider',
      capacidadeKg: 32000,
      capacidadeVolumeM3: 105,
      alturaMetros: 4.15,
      larguraMetros: 2.6,
      comprimentoMetros: 18.6,
      eixos: 6,
      motoristaResponsavelId: 'drv-frota-01',
      motoristaResponsavelNome: 'Carlos Eduardo Santana',
      motoristaResponsavelCpf: '312.654.987-01',
      motoristaResponsavelTelefone: '(71) 99612-3401',
      statusOperacional: 'DISPONIVEL',
      quilometragemAtualKm: 184320,
      unidadeBase: 'BA - Salvador',
      documentos: [
        {
          id: 'doc-crlv-01',
          tipo: 'CRLV',
          numero: '01548899210',
          vencimentoIso: '2027-09-30',
          situacao: 'VIGENTE',
        },
        {
          id: 'doc-antt-01',
          tipo: 'ANTT',
          numero: 'RNTRC-49908710',
          vencimentoIso: '2028-04-15',
          situacao: 'VIGENTE',
        },
        {
          id: 'doc-seg-01',
          tipo: 'SEGURO',
          numero: 'APOL-88412-RDV',
          vencimentoIso: '2027-11-20',
          situacao: 'VIGENTE',
        },
        {
          id: 'doc-taco-01',
          tipo: 'TACOGRAFO',
          numero: 'INM-2026-9912',
          vencimentoIso: '2027-06-15',
          situacao: 'VIGENTE',
        },
      ],
      historicoManutencao: [
        {
          id: 'man-01',
          dataIso: '2026-10-18',
          tipo: 'PREVENTIVA',
          descricao: 'Revisão completa de freios, troca de óleo sintético e filtros.',
          kmNoMomento: 180000,
          custoCentavos: 485000,
          oficina: 'Concessionária Gotemburgo Salvador',
          status: 'CONCLUIDA',
          registradoPorNome: 'Equipe de Frota Rodovar',
        },
      ],
      observacoes: 'Veículo dedicado a rotas interestaduais BA ↔ SP / SE.',
      updatedAtIso: sp.iso,
      updatedAtFormatted: sp.formatted,
    },
    {
      id: 'frota-rdv-02',
      codigoInterno: 'FROTA-02',
      placa: 'RDV2B45',
      modelo: 'Mercedes-Benz Atego 2426 6x2',
      tipoVeiculo: 'Truck Baú',
      tipoCarroceria: 'Baú Seco',
      capacidadeKg: 14500,
      capacidadeVolumeM3: 62,
      alturaMetros: 3.85,
      larguraMetros: 2.55,
      comprimentoMetros: 10.5,
      eixos: 3,
      motoristaResponsavelId: 'drv-frota-02',
      motoristaResponsavelNome: 'Marcos Vinícius Oliveira',
      motoristaResponsavelCpf: '458.129.753-44',
      motoristaResponsavelTelefone: '(71) 99741-8820',
      statusOperacional: 'DISPONIVEL',
      quilometragemAtualKm: 96450,
      unidadeBase: 'BA - Salvador',
      documentos: [
        {
          id: 'doc-crlv-02',
          tipo: 'CRLV',
          numero: '01548899355',
          vencimentoIso: '2027-08-31',
          situacao: 'VIGENTE',
        },
        {
          id: 'doc-antt-02',
          tipo: 'ANTT',
          numero: 'RNTRC-49908710',
          vencimentoIso: '2028-04-15',
          situacao: 'VIGENTE',
        },
        {
          id: 'doc-seg-02',
          tipo: 'SEGURO',
          numero: 'APOL-88413-RDV',
          vencimentoIso: '2027-11-20',
          situacao: 'VIGENTE',
        },
      ],
      historicoManutencao: [
        {
          id: 'man-02',
          dataIso: '2026-11-02',
          tipo: 'PNEUS',
          descricao: 'Substituição de 4 pneus direcionais e alinhamento a laser.',
          kmNoMomento: 94100,
          custoCentavos: 920000,
          oficina: 'Centro Automotivo CIA Sul',
          status: 'CONCLUIDA',
          registradoPorNome: 'Equipe de Frota Rodovar',
        },
      ],
      observacoes: 'Carro da Casa para coletas rápidas no Polo Industrial CIA / Camaçari / Feira de Santana.',
      updatedAtIso: sp.iso,
      updatedAtFormatted: sp.formatted,
    },
    {
      id: 'frota-rdv-03',
      codigoInterno: 'FROTA-03',
      placa: 'RDV3C78',
      modelo: 'Volkswagen Delivery 11.180',
      tipoVeiculo: 'VUC / 3/4 Baú',
      tipoCarroceria: 'Baú Com Plataforma',
      capacidadeKg: 6200,
      capacidadeVolumeM3: 34,
      alturaMetros: 3.25,
      larguraMetros: 2.35,
      comprimentoMetros: 7.4,
      eixos: 2,
      motoristaResponsavelId: 'drv-frota-03',
      motoristaResponsavelNome: 'Antônio Jorge Ferreira',
      motoristaResponsavelCpf: '741.852.963-19',
      motoristaResponsavelTelefone: '(11) 99410-2219',
      statusOperacional: 'DISPONIVEL',
      quilometragemAtualKm: 61800,
      unidadeBase: 'SP - Guarulhos',
      documentos: [
        {
          id: 'doc-crlv-03',
          tipo: 'CRLV',
          numero: '01548899412',
          vencimentoIso: '2027-10-15',
          situacao: 'VIGENTE',
        },
        {
          id: 'doc-antt-03',
          tipo: 'ANTT',
          numero: 'RNTRC-49908710',
          vencimentoIso: '2028-04-15',
          situacao: 'VIGENTE',
        },
      ],
      historicoManutencao: [],
      observacoes: 'Carro da Casa base Guarulhos/SP para coletas urbanas e transferências.',
      updatedAtIso: sp.iso,
      updatedAtFormatted: sp.formatted,
    },
    {
      id: 'frota-rdv-04',
      codigoInterno: 'FROTA-04',
      placa: 'RDV4D90',
      modelo: 'Scania R450 6x2',
      tipoVeiculo: 'Carreta Graneleira',
      tipoCarroceria: 'Grade Alta / Lona',
      capacidadeKg: 28500,
      capacidadeVolumeM3: 92,
      alturaMetros: 4.05,
      larguraMetros: 2.6,
      comprimentoMetros: 18.15,
      eixos: 6,
      motoristaResponsavelId: 'drv-frota-04',
      motoristaResponsavelNome: 'Roberto Almeida Costa',
      motoristaResponsavelCpf: '852.963.147-80',
      motoristaResponsavelTelefone: '(71) 99123-7788',
      statusOperacional: 'MANUTENCAO',
      quilometragemAtualKm: 215400,
      unidadeBase: 'BA - Salvador',
      documentos: [
        {
          id: 'doc-crlv-04',
          tipo: 'CRLV',
          numero: '01548899701',
          vencimentoIso: '2027-07-20',
          situacao: 'VIGENTE',
        },
      ],
      historicoManutencao: [
        {
          id: 'man-04',
          dataIso: '2026-11-20',
          tipo: 'CORRETIVA',
          descricao: 'Manutenção programada no sistema de arrefecimento e embreagem.',
          kmNoMomento: 215400,
          custoCentavos: 640000,
          oficina: 'Scania Suécia Veículos Simões Filho',
          status: 'EM_ANDAMENTO',
          registradoPorNome: 'Equipe de Frota Rodovar',
        },
      ],
      observacoes: 'Em manutenção corretiva — bloqueado para escalação até conclusão.',
      updatedAtIso: sp.iso,
      updatedAtFormatted: sp.formatted,
    },
  ];
}

function canManageRoutingSettings(user: Employee): boolean {
  return (
    canAccessRoteirizacao(user) &&
    (user.accessLevel === 'ADMINISTRADOR' || user.accessLevel === 'DIRETORIA' || isLogisticsManager(user))
  );
}

/** Autorizações de frota da casa aguardando Diretoria/Gerente. */
export function countPendingCollectionAuthorizations(): number {
  return getOrLoadLogisticsHubState().collectionAuthorizations.filter((a) => a.status === 'SOLICITADA' || a.status === 'EM_ANALISE').length;
}

export function getOrLoadLogisticsHubState(): LogisticsHubPersistentState {
  if (hubState) return hubState;
  ensureDataDir();
  if (fs.existsSync(LOGISTICS_STORE_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(LOGISTICS_STORE_PATH, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        hubState = {
          version: Number(parsed.version) || 1,
          nextAuthSequence: Number(parsed.nextAuthSequence) || 1,
          nextRouteSequence: Number(parsed.nextRouteSequence) || 1,
          fleetVehicles: Array.isArray(parsed.fleetVehicles) ? parsed.fleetVehicles : [],
          collectionAuthorizations: Array.isArray(parsed.collectionAuthorizations)
            ? parsed.collectionAuthorizations
            : [],
          routes: Array.isArray(parsed.routes) ? parsed.routes : [],
          estatisticasZeradasEmIso: parsed.estatisticasZeradasEmIso || undefined,
          estatisticasZeradasPorNome: parsed.estatisticasZeradasPorNome || undefined,
          parametrosCusto: parsed.parametrosCusto || undefined,
        };
        for (const v of hubState.fleetVehicles) {
          if (EXAMPLE_FLEET_IDS.has(v.id) && !v.fotoUrl) v.exemplo = true;
        }
        return hubState;
      }
    } catch (err) {
      console.error('Failed to read logistics-hub-store.json, initializing fresh store:', err);
    }
  }
  // Instalação nova: frota começa vazia (sem veículos de exemplo); cadastre a frota real.
  hubState = {
    version: 1,
    nextAuthSequence: 1,
    nextRouteSequence: 1,
    fleetVehicles: [],
    collectionAuthorizations: [],
    routes: [],
  };
  saveHubState();
  return hubState;
}

export function resetLogisticsHubStateForTests(): void {
  hubState = null;
  if (fs.existsSync(LOGISTICS_STORE_PATH)) {
    try {
      fs.unlinkSync(LOGISTICS_STORE_PATH);
    } catch {
      // ignore
    }
  }
  getOrLoadLogisticsHubState();
}

/** Valida e normaliza a operação Munk enviada pela tela (null/necessaria=false remove). */
export function sanitizeMunkOperation(
  raw: any,
  previous: RouteMunkOperation | undefined,
  actorName: string
): RouteMunkOperation | undefined {
  if (!raw || raw.necessaria !== true) return undefined;
  const isoDate = (v: any) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '').slice(0, 10)) ? String(v).slice(0, 10) : '');
  const hhmm = (v: any) => (/^\d{2}:\d{2}$/.test(String(v || '').slice(0, 5)) ? String(v).slice(0, 5) : '');
  const status: RouteMunkOperation['pagamentoStatus'] = raw.pagamentoStatus === 'PAGO' ? 'PAGO' : 'PENDENTE';
  return {
    necessaria: true,
    local: raw.local === 'ENTREGA' || raw.local === 'AMBOS' ? raw.local : 'COLETA',
    dataIso: isoDate(raw.dataIso),
    horarioInicio: hhmm(raw.horarioInicio),
    horarioFim: hhmm(raw.horarioFim) || undefined,
    fornecedorNome: String(raw.fornecedorNome || '').trim().slice(0, 120),
    fornecedorContato: String(raw.fornecedorContato || '').trim().slice(0, 80) || undefined,
    valorCentavos: Math.max(0, Math.round(Number(raw.valorCentavos) || 0)),
    pagamentoAntecipado: raw.pagamentoAntecipado !== false,
    pagamentoStatus: status,
    pagamentoVencimentoIso: isoDate(raw.pagamentoVencimentoIso) || undefined,
    pagamentoPagoEmIso:
      status === 'PAGO' ? previous?.pagamentoPagoEmIso || new Date().toISOString() : undefined,
    observacoes: String(raw.observacoes || '').trim().slice(0, 500) || undefined,
    atualizadoPorNome: actorName,
    atualizadoEmIso: new Date().toISOString(),
  };
}

function normalizePlate(plate?: string): string {
  return String(plate || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .trim();
}

function normalizeCpfDigits(cpf?: string): string {
  return String(cpf || '').replace(/\D/g, '');
}

/**
 * 3. ÚLTIMA DATA DO FRETE (Calculada exclusivamente a partir dos registros reais do banco)
 * Sem preenchimento fictício.
 */
export function computeOperationalDatesSummaryForEntity(
  allFreights: UnifiedFreightRecord[],
  filter: {
    placaVeiculo?: string;
    motoristaCpf?: string;
    motoristaNome?: string;
    excludeFreightId?: string;
  }
): FreightOperationalDatesSummary {
  const plateNorm = normalizePlate(filter.placaVeiculo);
  const cpfNorm = normalizeCpfDigits(filter.motoristaCpf);
  const nameNorm = String(filter.motoristaNome || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

  if (!plateNorm && !cpfNorm && nameNorm.length < 3) {
    return {
      totalViagensConcluidas: 0,
      historicoViagens: [],
    };
  }

  const todayIso = formatSaoPauloDateTime().dateOnlyIso;

  const matched = allFreights.filter((f) => {
    if (
      f.situacaoComercial === 'CANCELADO' ||
      f.situacaoOperacional === 'CANCELADO' ||
      f.situacaoMonitoramento === 'CANCELADO'
    ) {
      return false;
    }
    if (plateNorm) {
      const fPlate = normalizePlate(f.placaVeiculo);
      const fCarreta = normalizePlate(f.placaCarreta);
      if (fPlate === plateNorm || (fCarreta && fCarreta === plateNorm)) {
        return true;
      }
    }
    if (cpfNorm && cpfNorm.length >= 11) {
      const fCpf = normalizeCpfDigits(f.motoristaCpf);
      if (fCpf === cpfNorm) return true;
    }
    if (!plateNorm && !cpfNorm && nameNorm.length >= 3) {
      const fName = String(f.motoristaNome || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim();
      if (fName === nameNorm) return true;
    }
    return false;
  });

  // Sort by collection date descending
  const sortedDesc = [...matched].sort((a, b) => {
    const dA = a.dataColetaIso || a.createdAtIso.slice(0, 10);
    const dB = b.dataColetaIso || b.createdAtIso.slice(0, 10);
    if (dB !== dA) return dB.localeCompare(dA);
    return b.updatedAtIso.localeCompare(a.updatedAtIso);
  });

  const completedFreights = sortedDesc.filter(
    (f) =>
      f.situacaoOperacional === 'CONCLUIDO' ||
      f.situacaoComercial === 'FINALIZADO' ||
      f.situacaoMonitoramento === 'ENTREGUE' ||
      f.situacaoMonitoramento === 'FINALIZADO'
  );

  const activeFreights = sortedDesc.filter(
    (f) =>
      !completedFreights.includes(f) &&
      f.situacaoOperacional !== 'NAO_ENVIADO'
  );

  const futureOrNextFreights = [...activeFreights]
    .filter((f) => (f.dataColetaIso || '') >= todayIso)
    .sort((a, b) => (a.dataColetaIso || '').localeCompare(b.dataColetaIso || ''));

  const lastCompleted = completedFreights[0];
  const lastWithCollection = sortedDesc.find(
    (f) =>
      Boolean(f.coletaConfirmadaEm) ||
      completedFreights.includes(f) ||
      ['NO_LOCAL_COLETA', 'AGUARDANDO_EMISSAO', 'CARREGADO_EM_TRANSPORTE', 'NO_LOCAL_ENTREGA', 'ENTREGUE', 'FINALIZADO'].includes(
        String(f.situacaoMonitoramento || '')
      )
  );
  const currentInTransit = activeFreights.find((f) =>
    [
      'NOVO_PARA_CARREGAR',
      'EM_DESLOCAMENTO_COLETA',
      'NO_LOCAL_COLETA',
      'AGUARDANDO_EMISSAO',
      'CARREGADO_EM_TRANSPORTE',
      'NO_LOCAL_ENTREGA',
    ].includes(String(f.situacaoMonitoramento || ''))
  ) || activeFreights[0];

  const nextScheduled = futureOrNextFreights[0];
  const mostRecentUpdated = sortedDesc[0];

  return {
    ultimoFreteDataIso: lastCompleted
      ? (lastCompleted.entregaComprovadaEm || lastCompleted.dataEntregaPrevistaIso || lastCompleted.dataColetaIso || '').slice(0, 10)
      : undefined,
    ultimoFreteProtocol: lastCompleted?.protocol,
    ultimaColetaDataIso: lastWithCollection?.dataColetaIso || undefined,
    ultimaEntregaConcluidaEm: lastCompleted
      ? lastCompleted.entregaComprovadaEm || lastCompleted.dataEntregaPrevistaIso
      : undefined,
    proximaOperacaoDataIso: nextScheduled?.dataColetaIso || undefined,
    proximaOperacaoProtocol: nextScheduled?.protocol,
    dataPrevistaConclusaoIso: currentInTransit?.dataEntregaPrevistaIso || undefined,
    totalViagensConcluidas: completedFreights.length,
    ultimaAtualizacaoOperacional: mostRecentUpdated?.updatedAtFormatted,
    historicoViagens: sortedDesc.slice(0, 15).map((f) => ({
      freightId: f.id,
      protocol: f.protocol,
      cliente: f.cliente,
      origemCidadeUf: f.origemCidadeUf,
      destinoCidadeUf: f.destinoCidadeUf,
      dataColetaIso: f.dataColetaIso,
      dataEntregaIso: f.dataEntregaPrevistaIso,
      situacaoOperacional: f.situacaoMonitoramento && f.situacaoMonitoramento !== 'NAO_LIBERADO'
        ? f.situacaoMonitoramento
        : f.situacaoOperacional,
    })),
  };
}

/**
 * Enriquecimento dinâmico de cada veículo da Frota Rodovar com as datas reais dos fretes
 */
export function enrichFleetVehicleWithRealHistory(
  vehicle: RodovarFleetVehicle,
  allFreights: UnifiedFreightRecord[]
): RodovarFleetVehicle {
  const summary = computeOperationalDatesSummaryForEntity(allFreights, {
    placaVeiculo: vehicle.placa,
  });
  return {
    ...vehicle,
    ultimoFreteDataIso: summary.ultimoFreteDataIso,
    ultimoFreteProtocol: summary.ultimoFreteProtocol,
    ultimaColetaDataIso: summary.ultimaColetaDataIso,
    ultimaEntregaConcluidaEm: summary.ultimaEntregaConcluidaEm,
    proximaColetaDataIso: summary.proximaOperacaoDataIso,
    proximaColetaProtocol: summary.proximaOperacaoProtocol,
    dataPrevistaConclusaoAtualIso: summary.dataPrevistaConclusaoIso,
    totalViagensRealizadas: summary.totalViagensConcluidas,
    historicoViagens: summary.historicoViagens,
  };
}

/**
 * 2. CONTROLE DE CT-e COM NUMERAÇÃO E IMPORTAÇÃO DE XML
 * Parseia um XML real de CT-e (padrão SEFAZ `<cteProc>` ou `<CTe>`) sem inventar numeração nem declarar autorização SEFAZ falsa.
 */
export function parseCteXmlContent(xmlRaw: string): {
  valid: boolean;
  error?: string;
  extracted?: {
    numero: string;
    serie: string;
    chaveAcesso44: string;
    dataEmissaoIso: string;
    emitenteNome: string;
    emitenteCnpj: string;
    remetenteNome?: string;
    destinatarioNome?: string;
    valorTotalPrestacaoCentavos?: number;
  };
} {
  const xml = String(xmlRaw || '').trim();
  if (!xml || (!xml.includes('<CTe') && !xml.includes('<infCte') && !xml.includes('<cteProc'))) {
    return {
      valid: false,
      error: 'O conteúdo informado não corresponde a um XML válido de CT-e (<CTe> / <infCte>).',
    };
  }

  const extractTag = (source: string, tag: string): string => {
    const regex = new RegExp(`<(?:[a-zA-Z0-9_]+:)?${tag}[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_]+:)?${tag}>`, 'i');
    const match = source.match(regex);
    return match ? match[1].trim() : '';
  };

  const ideBlock = extractTag(xml, 'ide') || xml;
  const emitBlock = extractTag(xml, 'emit') || xml;
  const remBlock = extractTag(xml, 'rem');
  const destBlock = extractTag(xml, 'dest');
  const vPrestBlock = extractTag(xml, 'vPrest');

  const nCT = extractTag(ideBlock, 'nCT').replace(/\D/g, '');
  const serie = extractTag(ideBlock, 'serie').trim() || '1';
  const dhEmiRaw = extractTag(ideBlock, 'dhEmi') || extractTag(ideBlock, 'dEmi');
  const dataEmissaoIso = dhEmiRaw ? dhEmiRaw.slice(0, 10) : formatSaoPauloDateTime().dateOnlyIso;

  let chaveAcesso44 = extractTag(xml, 'chCTe').replace(/\D/g, '');
  if (chaveAcesso44.length !== 44) {
    const infCteIdMatch = xml.match(/<(?:\w+:)?infCte[^>]*\bId=["'](?:CTe)?(\d{44})["']/i);
    if (infCteIdMatch) {
      chaveAcesso44 = infCteIdMatch[1];
    }
  }

  const emitenteCnpj = (extractTag(emitBlock, 'CNPJ') || extractTag(emitBlock, 'CPF')).replace(/\D/g, '');
  const emitenteNome = extractTag(emitBlock, 'xNome') || extractTag(emitBlock, 'xFant') || 'Emitente do XML';
  const remetenteNome = remBlock ? extractTag(remBlock, 'xNome') : undefined;
  const destinatarioNome = destBlock ? extractTag(destBlock, 'xNome') : undefined;
  const vTPrestRaw = vPrestBlock ? Number(extractTag(vPrestBlock, 'vTPrest').replace(',', '.')) : NaN;
  const valorTotalPrestacaoCentavos = Number.isFinite(vTPrestRaw) && vTPrestRaw > 0
    ? Math.round(vTPrestRaw * 100)
    : undefined;

  if (!nCT) {
    return {
      valid: false,
      error: 'Não foi possível localizar a tag <nCT> (Número do CT-e) no XML enviado.',
    };
  }

  if (chaveAcesso44 && chaveAcesso44.length !== 44) {
    return {
      valid: false,
      error: `Chave de acesso no XML inválida (${chaveAcesso44.length} dígitos). A chave de CT-e deve ter exatamente 44 dígitos.`,
    };
  }

  return {
    valid: true,
    extracted: {
      numero: nCT,
      serie,
      chaveAcesso44,
      dataEmissaoIso,
      emitenteNome,
      emitenteCnpj,
      remetenteNome: remetenteNome || undefined,
      destinatarioNome: destinatarioNome || undefined,
      valorTotalPrestacaoCentavos,
    },
  };
}

/**
 * Verifica duplicidade de CT-e (mesma chave de 44 dígitos OU mesmo emitente + série + número) em outro frete ativo.
 */
export function checkCteDuplicityAcrossFreights(
  allFreights: UnifiedFreightRecord[],
  currentFreightId: string,
  candidate: {
    numero?: string;
    serie?: string;
    chaveAcesso44?: string;
    emitenteCnpj?: string;
  }
): { duplicate: boolean; conflictingProtocol?: string; reason?: string } {
  const cleanKey = String(candidate.chaveAcesso44 || '').replace(/\D/g, '');
  const cleanNumber = String(candidate.numero || '').replace(/\D/g, '').replace(/^0+/, '');
  const cleanSerie = String(candidate.serie || '1').trim().replace(/^0+/, '') || '1';
  const cleanCnpj = String(candidate.emitenteCnpj || '').replace(/\D/g, '');

  for (const f of allFreights) {
    if (f.id === currentFreightId) continue;
    if (
      f.situacaoComercial === 'CANCELADO' ||
      f.situacaoOperacional === 'CANCELADO' ||
      f.situacaoMonitoramento === 'CANCELADO'
    ) {
      continue;
    }
    const existing = f.cteControle;
    if (!existing) continue;

    const exKey = String(existing.chaveAcesso44 || '').replace(/\D/g, '');
    if (cleanKey.length === 44 && exKey.length === 44 && cleanKey === exKey) {
      return {
        duplicate: true,
        conflictingProtocol: f.protocol,
        reason: `A chave de acesso CT-e (${cleanKey}) já está vinculada ao frete ${f.protocol}.`,
      };
    }

    const exNumber = String(existing.numero || '').replace(/\D/g, '').replace(/^0+/, '');
    const exSerie = String(existing.serie || '1').trim().replace(/^0+/, '') || '1';
    const exCnpj = String(existing.emitenteCnpj || '').replace(/\D/g, '');

    if (cleanNumber && exNumber && cleanNumber === exNumber && cleanSerie === exSerie) {
      // Se ambos possuem CNPJ de emitente, compara pelo emitente; se não, bloqueia na mesma série
      if (!cleanCnpj || !exCnpj || cleanCnpj === exCnpj) {
        return {
          duplicate: true,
          conflictingProtocol: f.protocol,
          reason: `O CT-e nº ${candidate.numero} (Série ${cleanSerie}${cleanCnpj ? ` • Emitente ${cleanCnpj}` : ''}) já está registrado no frete ${f.protocol}.`,
        };
      }
    }
  }

  return { duplicate: false };
}

/**
 * Coordenadas geográficas reais dos principais polos logísticos brasileiros para roteirização OpenStreetMap / OSRM
 */
const BRAZIL_CITY_COORDINATES: Array<{
  keys: string[];
  lat: number;
  lng: number;
  label: string;
}> = [
  { keys: ['SALVADOR BA', 'SALVADOR'], lat: -12.9714, lng: -38.5014, label: 'Salvador/BA' },
  { keys: ['SIMOES FILHO BA', 'SIMOES FILHO', 'CIA SUL'], lat: -12.7866, lng: -38.4032, label: 'Simões Filho/BA' },
  { keys: ['CAMACARI BA', 'CAMACARI', 'POLO CAMACARI'], lat: -12.6996, lng: -38.3263, label: 'Camaçari/BA' },
  { keys: ['FEIRA DE SANTANA BA', 'FEIRA DE SANTANA'], lat: -12.2664, lng: -38.9663, label: 'Feira de Santana/BA' },
  { keys: ['LAURO DE FREITAS BA', 'LAURO DE FREITAS'], lat: -12.8978, lng: -38.3222, label: 'Lauro de Freitas/BA' },
  { keys: ['CANDEIAS BA', 'CANDEIAS'], lat: -12.6714, lng: -38.5506, label: 'Candeias/BA' },
  { keys: ['ALAGOINHAS BA', 'ALAGOINHAS'], lat: -12.1336, lng: -38.4192, label: 'Alagoinhas/BA' },
  { keys: ['VITORIA DA CONQUISTA BA', 'VITORIA DA CONQUISTA'], lat: -14.8619, lng: -40.8444, label: 'Vitória da Conquista/BA' },
  { keys: ['ILHEUS BA', 'ILHEUS'], lat: -14.7935, lng: -39.0463, label: 'Ilhéus/BA' },
  { keys: ['ITABUNA BA', 'ITABUNA'], lat: -14.7876, lng: -39.2781, label: 'Itabuna/BA' },
  { keys: ['JUAZEIRO BA', 'JUAZEIRO'], lat: -9.4162, lng: -40.5033, label: 'Juazeiro/BA' },
  { keys: ['BARREIRAS BA', 'BARREIRAS'], lat: -12.1483, lng: -44.9925, label: 'Barreiras/BA' },
  { keys: ['LUIS EDUARDO MAGALHAES BA', 'LUIS EDUARDO MAGALHAES'], lat: -12.0956, lng: -45.7969, label: 'Luís Eduardo Magalhães/BA' },
  { keys: ['ARACAJU SE', 'ARACAJU'], lat: -10.9472, lng: -37.0731, label: 'Aracaju/SE' },
  { keys: ['MACEIO AL', 'MACEIO'], lat: -9.6658, lng: -35.735, label: 'Maceió/AL' },
  { keys: ['RECIFE PE', 'RECIFE', 'JABOATAO'], lat: -8.0476, lng: -34.877, label: 'Recife/PE' },
  { keys: ['CABO DE SANTO AGOSTINHO PE', 'SUAPE'], lat: -8.2869, lng: -35.035, label: 'Suape/PE' },
  { keys: ['JOAO PESSOA PB', 'JOAO PESSOA'], lat: -7.1195, lng: -34.845, label: 'João Pessoa/PB' },
  { keys: ['NATAL RN', 'NATAL'], lat: -5.7945, lng: -35.211, label: 'Natal/RN' },
  { keys: ['FORTALEZA CE', 'FORTALEZA'], lat: -3.7172, lng: -38.5433, label: 'Fortaleza/CE' },
  { keys: ['TERESINA PI', 'TERESINA'], lat: -5.092, lng: -42.8038, label: 'Teresina/PI' },
  { keys: ['SAO LUIS MA', 'SAO LUIS'], lat: -2.5307, lng: -44.3068, label: 'São Luís/MA' },
  { keys: ['GUARULHOS SP', 'GUARULHOS'], lat: -23.4543, lng: -46.5337, label: 'Guarulhos/SP' },
  { keys: ['SAO PAULO SP', 'SAO PAULO'], lat: -23.5505, lng: -46.6333, label: 'São Paulo/SP' },
  { keys: ['CAMPINAS SP', 'CAMPINAS'], lat: -22.9099, lng: -47.0626, label: 'Campinas/SP' },
  { keys: ['SANTOS SP', 'SANTOS'], lat: -23.9608, lng: -46.3336, label: 'Santos/SP' },
  { keys: ['SAO BERNARDO DO CAMPO SP', 'ABC'], lat: -23.6914, lng: -46.5646, label: 'São Bernardo do Campo/SP' },
  { keys: ['JUNDIAI SP', 'JUNDIAI'], lat: -23.1857, lng: -46.8978, label: 'Jundiaí/SP' },
  { keys: ['SOROCABA SP', 'SOROCABA'], lat: -23.5015, lng: -47.4526, label: 'Sorocaba/SP' },
  { keys: ['RIBEIRAO PRETO SP', 'RIBEIRAO PRETO'], lat: -21.1704, lng: -47.8103, label: 'Ribeirão Preto/SP' },
  { keys: ['BELO HORIZONTE MG', 'BELO HORIZONTE', 'CONTAGEM MG', 'BETIM MG'], lat: -19.9167, lng: -43.9345, label: 'Belo Horizonte/MG' },
  { keys: ['UBERLANDIA MG', 'UBERLANDIA'], lat: -18.9186, lng: -48.2772, label: 'Uberlândia/MG' },
  { keys: ['MONTES CLAROS MG', 'MONTES CLAROS'], lat: -16.7286, lng: -43.8582, label: 'Montes Claros/MG' },
  { keys: ['GOVERNADOR VALADARES MG', 'GOVERNADOR VALADARES'], lat: -18.8511, lng: -41.9494, label: 'Governador Valadares/MG' },
  { keys: ['RIO DE JANEIRO RJ', 'RIO DE JANEIRO', 'DUQUE DE CAXIAS RJ'], lat: -22.9068, lng: -43.1729, label: 'Rio de Janeiro/RJ' },
  { keys: ['VITORIA ES', 'SERRA ES', 'VILA VELHA ES'], lat: -20.3155, lng: -40.3128, label: 'Vitória/ES' },
  { keys: ['CURITIBA PR', 'CURITIBA'], lat: -25.4284, lng: -49.2733, label: 'Curitiba/PR' },
  { keys: ['JOINVILLE SC', 'JOINVILLE'], lat: -26.3045, lng: -48.8487, label: 'Joinville/SC' },
  { keys: ['ITAJAI SC', 'ITAJAI'], lat: -26.9078, lng: -48.6619, label: 'Itajaí/SC' },
  { keys: ['PORTO ALEGRE RS', 'PORTO ALEGRE', 'CANOAS RS'], lat: -30.0346, lng: -51.2177, label: 'Porto Alegre/RS' },
  { keys: ['GOIANIA GO', 'GOIANIA', 'ANAPOLIS GO'], lat: -16.6869, lng: -49.2648, label: 'Goiânia/GO' },
  { keys: ['BRASILIA DF', 'BRASILIA'], lat: -15.7975, lng: -47.8919, label: 'Brasília/DF' },
];

// Capital de cada UF: referência quando a cidade não está no dicionário (antes, 16 UFs caíam em Salvador)
const UF_CAPITAL_COORDINATES: Record<string, { lat: number; lng: number }> = {
  AC: { lat: -9.97, lng: -67.81 }, AL: { lat: -9.66, lng: -35.73 }, AP: { lat: 0.03, lng: -51.07 },
  AM: { lat: -3.12, lng: -60.02 }, BA: { lat: -12.97, lng: -38.5 }, CE: { lat: -3.73, lng: -38.52 },
  DF: { lat: -15.79, lng: -47.88 }, ES: { lat: -20.29, lng: -40.31 }, GO: { lat: -16.68, lng: -49.26 },
  MA: { lat: -2.53, lng: -44.3 }, MT: { lat: -15.6, lng: -56.1 }, MS: { lat: -20.44, lng: -54.65 },
  MG: { lat: -19.91, lng: -43.94 }, PA: { lat: -1.46, lng: -48.49 }, PB: { lat: -7.12, lng: -34.86 },
  PR: { lat: -25.43, lng: -49.27 }, PE: { lat: -8.05, lng: -34.89 }, PI: { lat: -5.09, lng: -42.8 },
  RJ: { lat: -22.88, lng: -43.22 }, RN: { lat: -5.79, lng: -35.21 }, RS: { lat: -30.03, lng: -51.22 },
  RO: { lat: -8.76, lng: -63.9 }, RR: { lat: 2.82, lng: -60.67 }, SC: { lat: -27.6, lng: -48.55 },
  SP: { lat: -23.52, lng: -46.61 }, SE: { lat: -10.94, lng: -37.07 }, TO: { lat: -10.18, lng: -48.33 },
};

/** Localiza a cidade e informa a precisão: CIDADE (dicionário), UF (capital do estado) ou PADRAO (não localizada). */
export function resolveCityCoordinatesDetailed(cidadeUfRaw: string): { lat: number; lng: number; precisao: 'CIDADE' | 'UF' | 'PADRAO' } {
  const norm = String(cidadeUfRaw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
  if (norm.length >= 3) {
    for (const entry of BRAZIL_CITY_COORDINATES) {
      if (entry.keys.some((k) => norm.includes(k) || (norm.length >= 4 && k.includes(norm)))) {
        return { lat: entry.lat, lng: entry.lng, precisao: 'CIDADE' };
      }
    }
  }
  const ufMatch = /(?:^|\s)([A-Z]{2})$/.exec(norm);
  if (ufMatch && UF_CAPITAL_COORDINATES[ufMatch[1]]) {
    return { ...UF_CAPITAL_COORDINATES[ufMatch[1]], precisao: 'UF' };
  }
  return { lat: -12.7866, lng: -38.4032, precisao: 'PADRAO' };
}

export function resolveCityCoordinates(cidadeUfRaw: string): { lat: number; lng: number } {
  const detailed = resolveCityCoordinatesDetailed(cidadeUfRaw);
  if (detailed.precisao !== 'PADRAO') return { lat: detailed.lat, lng: detailed.lng };
  const norm = String(cidadeUfRaw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
  // Fallback por UF quando cidade específica não estiver no dicionário
  if (norm.endsWith(' SP') || norm.includes(' SP ')) return { lat: -23.52, lng: -46.61 };
  if (norm.endsWith(' RJ') || norm.includes(' RJ ')) return { lat: -22.88, lng: -43.22 };
  if (norm.endsWith(' MG') || norm.includes(' MG ')) return { lat: -19.91, lng: -43.94 };
  if (norm.endsWith(' ES') || norm.includes(' ES ')) return { lat: -20.29, lng: -40.31 };
  if (norm.endsWith(' PE') || norm.includes(' PE ')) return { lat: -8.05, lng: -34.89 };
  if (norm.endsWith(' SE') || norm.includes(' SE ')) return { lat: -10.94, lng: -37.07 };
  if (norm.endsWith(' AL') || norm.includes(' AL ')) return { lat: -9.66, lng: -35.73 };
  if (norm.endsWith(' CE') || norm.includes(' CE ')) return { lat: -3.73, lng: -38.52 };
  if (norm.endsWith(' PR') || norm.includes(' PR ')) return { lat: -25.43, lng: -49.27 };
  if (norm.endsWith(' SC') || norm.includes(' SC ')) return { lat: -26.3, lng: -48.84 };
  if (norm.endsWith(' RS') || norm.includes(' RS ')) return { lat: -30.03, lng: -51.22 };
  if (norm.endsWith(' GO') || norm.includes(' GO ')) return { lat: -16.68, lng: -49.26 };
  // Default Bahia (Polo CIA Salvador)
  return { lat: -12.7866, lng: -38.4032 };
}

/**
 * Calcula distância rodoviária estimada (fator de tortuosidade rodoviária BR-116/BR-101/BR-324 = 1.26x Haversine)
 * e tempo de deslocamento para perfil de caminhão carregado (velocidade média rodoviária 58 km/h + 35 min por parada).
 */
export function calculateRoadLegDistanceAndTime(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): { distanciaKm: number; tempoMinutos: number } {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371; // km
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const straightKm = R * c;
  // Distância real pelas rodovias (OpenStreetMap), quando já calculada; senão agenda o cálculo
  const real = straightKm >= 4 ? cachedRoadLeg({ lat: lat1, lon: lng1 }, { lat: lat2, lon: lng2 }) : null;
  if (real) return { distanciaKm: real.km, tempoMinutos: Math.max(25, Math.round(real.horasCaminhao * 60) + 25) };
  // Se mesma cidade/coordenada muito próxima, considera deslocamento urbano mínimo de 18 km
  const roadKm = straightKm < 4 ? 18 : Math.round(straightKm * 1.26);
  // Perfil caminhão: 58 km/h em rodovia ou 28 km/h em trecho curto urbano + 25 min operação de parada
  const avgSpeedKmh = roadKm <= 45 ? 32 : 58;
  const travelMinutes = Math.round((roadKm / avgSpeedKmh) * 60) + 25;
  return {
    distanciaKm: roadKm,
    tempoMinutos: Math.max(25, travelMinutes),
  };
}

/**
 * Avalia paradas, distâncias, custos estimados e alertas de conflito (peso, volume, altura/restrição de caminhão,
 * disponibilidade do veículo e sobreposição de horário com outras rotas ativas).
 */
export function evaluateIntelligentRoute(params: {
  routeId?: string;
  dataOperacaoIso: string;
  horarioSaidaPrevisto: string;
  modalidadeExecucao: FreightExecutionModality;
  veiculoFrotaId?: string;
  placaVeiculo: string;
  modeloVeiculo: string;
  tipoCarroceria: string;
  capacidadeMaxKg: number;
  capacidadeMaxM3: number;
  alturaVeiculoMetros: number;
  eixosVeiculo: number;
  motoristaNome: string;
  paradas: RouteStopItem[];
  pesoTotalCargaKg: number;
  volumesTotais: number;
  volumeTotalM3: number;
  allFleetVehicles: RodovarFleetVehicle[];
  allExistingRoutes: IntelligentRouteRecord[];
}): {
  paradasCalculadas: RouteStopItem[];
  distanciaTotalKm: number;
  tempoEstimadoMinutos: number;
  dataConclusaoPrevistaIso: string;
  combustivelEstimadoLitros: number;
  custoCombustivelEstimadoCentavos: number;
  custoPedagioEstimadoCentavos: number;
  custoOperacionalTotalEstimadoCentavos: number;
  alertasConflito: RouteConflictAlert[];
  validacaoRestricaoCaminhaoOk: boolean;
  linkNavegacaoGoogleMaps: string;
  linkNavegacaoOpenStreetMap: string;
} {
  const paradasImprecisas: string[] = [];
  const paradasOrdenadas = [...params.paradas].map((p, idx) => {
    const hasExplicit =
      typeof p.latitude === 'number' &&
      typeof p.longitude === 'number' &&
      (Math.abs(p.latitude) > 0.01 || Math.abs(p.longitude) > 0.01);
    let coords: { lat: number; lng: number };
    if (hasExplicit) {
      coords = { lat: p.latitude as number, lng: p.longitude as number };
    } else {
      const det = resolveCityCoordinatesDetailed(p.cidadeUf || p.endereco);
      coords = { lat: det.lat, lng: det.lng };
      if (det.precisao !== 'CIDADE') {
        paradasImprecisas.push(`${idx + 1}ª parada "${p.cidadeUf || p.endereco || 'sem cidade'}" (${det.precisao === 'UF' ? 'usada a capital do estado' : 'cidade não localizada'})`);
      }
    }
    return {
      ...p,
      ordem: idx + 1,
      latitude: coords.lat,
      longitude: coords.lng,
    };
  });

  let distanciaTotalKm = 0;
  let distanciaRodoviariaKm = 0; // trechos > 45 km (sujeitos a pedágio)
  let tempoEstimadoMinutos = 0;

  for (let i = 0; i < paradasOrdenadas.length; i++) {
    if (i === 0) {
      paradasOrdenadas[i].distanciaTrechoKm = 0;
      paradasOrdenadas[i].tempoTrechoMinutos = 0;
    } else {
      const prev = paradasOrdenadas[i - 1];
      const curr = paradasOrdenadas[i];
      const leg = calculateRoadLegDistanceAndTime(
        prev.latitude,
        prev.longitude,
        curr.latitude,
        curr.longitude
      );
      curr.distanciaTrechoKm = leg.distanciaKm;
      curr.tempoTrechoMinutos = leg.tempoMinutos;
      distanciaTotalKm += leg.distanciaKm;
      if (leg.distanciaKm > 45) distanciaRodoviariaKm += leg.distanciaKm;
      tempoEstimadoMinutos += leg.tempoMinutos;
    }
  }

  // Consumo médio caminhão baseado no número de eixos (2 eixos: 4.5 km/L, 3 eixos: 3.4 km/L, 6 eixos: 2.3 km/L)
  const eixos = Math.max(2, Number(params.eixosVeiculo) || 3);
  const kmPorLitro = eixos >= 6 ? 2.3 : eixos >= 3 ? 3.4 : 4.5;
  const combustivelEstimadoLitros = Math.max(1, Math.round(distanciaTotalKm / kmPorLitro));
  const custo = getRouteCostParams(); // parâmetros ajustáveis pelo gestor (Roteirização → Parâmetros de custo)
  const custoCombustivelEstimadoCentavos = combustivelEstimadoLitros * custo.precoDieselCentavos;
  // Pedágio estimado por km e por eixo, só nos trechos rodoviários (> 45 km); trecho urbano não paga pedágio
  const custoPedagioEstimadoCentavos = Math.round(distanciaRodoviariaKm * eixos * custo.pedagioCentavosPorKmEixo);
  const despesasDiariaManutencaoCentavos = Math.round(distanciaTotalKm * custo.manutencaoCentavosPorKm);
  const custoOperacionalTotalEstimadoCentavos =
    custoCombustivelEstimadoCentavos + custoPedagioEstimadoCentavos + despesasDiariaManutencaoCentavos;

  // Data de conclusão estimada considerando jornada máxima legal do motorista (Lei 13.103: ~10h condução/dia)
  const diasViagem = Math.max(0, Math.floor(tempoEstimadoMinutos / (10 * 60)));
  const baseDateMs = Date.parse(`${params.dataOperacaoIso}T12:00:00Z`);
  const conclusaoDateIso = Number.isNaN(baseDateMs)
    ? params.dataOperacaoIso
    : new Date(baseDateMs + diasViagem * 86400000).toISOString().slice(0, 10);

  const alertasConflito: RouteConflictAlert[] = [];
  let validacaoRestricaoCaminhaoOk = true;

  if (paradasImprecisas.length > 0) {
    alertasConflito.push({
      id: 'conf-cidade',
      severidade: 'AVISO',
      categoria: 'LOCALIZACAO_IMPRECISA',
      titulo: 'Localização aproximada',
      detalhe: `Distância e custos aproximados: ${paradasImprecisas.join('; ')}. Informe "Cidade/UF" (ex.: Feira de Santana/BA).`,
    });
  }

  // 1. Validação de Capacidade de Peso (kg)
  if (params.capacidadeMaxKg > 0 && params.pesoTotalCargaKg > params.capacidadeMaxKg) {
    const excessoKg = params.pesoTotalCargaKg - params.capacidadeMaxKg;
    alertasConflito.push({
      id: 'conf-peso',
      severidade: 'BLOQUEIO',
      categoria: 'CAPACIDADE_PESO',
      titulo: 'Excesso de Peso na Rota',
      detalhe: `A carga total (${params.pesoTotalCargaKg.toLocaleString('pt-BR')} kg) excede a capacidade máxima do veículo ${params.placaVeiculo} (${params.capacidadeMaxKg.toLocaleString('pt-BR')} kg) em ${excessoKg.toLocaleString('pt-BR')} kg.`,
    });
  }

  // 2. Validação de Capacidade de Volume (m³)
  if (params.capacidadeMaxM3 > 0 && params.volumeTotalM3 > params.capacidadeMaxM3) {
    alertasConflito.push({
      id: 'conf-vol',
      severidade: 'BLOQUEIO',
      categoria: 'CAPACIDADE_VOLUME',
      titulo: 'Cubagem Acima da Capacidade',
      detalhe: `O volume estimado (${params.volumeTotalM3} m³) ultrapassa a capacidade volumétrica da carroceria (${params.capacidadeMaxM3} m³).`,
    });
  }

  // 3. Validação de Altura e Restrições de Caminhão (ZMRC / Gabarito Viário CONTRAN 4.40m)
  if (params.alturaVeiculoMetros > 4.4) {
    validacaoRestricaoCaminhaoOk = false;
    alertasConflito.push({
      id: 'conf-altura-contran',
      severidade: 'BLOQUEIO',
      categoria: 'DIMENSAO_ALTURA',
      titulo: 'Altura Acima do Limite Legal CONTRAN (4,40m)',
      detalhe: `Altura informada (${params.alturaVeiculoMetros.toFixed(2)}m) excede o limite padrão de 4,40m sem AET (Autorização Especial de Trânsito).`,
    });
  }

  const passaPorZonaRestricaoUrbanaSp = paradasOrdenadas.some((p) => {
    const normalizedCity = String(p.cidadeUf || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return /SAO PAULO/i.test(normalizedCity) && !/GUARULHOS/i.test(normalizedCity);
  });
  if (passaPorZonaRestricaoUrbanaSp && (params.eixosVeiculo >= 3 || params.capacidadeMaxKg > 7000)) {
    alertasConflito.push({
      id: 'conf-zmrc-sp',
      severidade: 'AVISO',
      categoria: 'RESTRICAO_CAMINHAO',
      titulo: 'Atenção: Restrição de Caminhão Pesado (ZMRC / VUC)',
      detalhe: `O veículo ${params.placaVeiculo} (${params.eixosVeiculo} eixos) possui parada em área urbana de São Paulo/SP. Verifique janelas de circulação ZMRC e gabarito de viadutos urbanos.`,
    });
  }

  // 4. Validação de Disponibilidade do Veículo da Frota Rodovar
  const cleanPlate = normalizePlate(params.placaVeiculo);
  const fleetVehicle = params.allFleetVehicles.find(
    (v) => v.id === params.veiculoFrotaId || normalizePlate(v.placa) === cleanPlate
  );
  if (fleetVehicle) {
    if (fleetVehicle.statusOperacional === 'MANUTENCAO' || fleetVehicle.statusOperacional === 'QUEBRADO' || fleetVehicle.statusOperacional === 'INDISPONIVEL') {
      alertasConflito.push({
        id: 'conf-frota-indisponivel',
        severidade: 'BLOQUEIO',
        categoria: 'VEICULO_INDISPONIVEL',
        titulo: `Veículo ${fleetVehicle.placa} em ${fleetVehicle.statusOperacional === 'MANUTENCAO' ? 'Manutenção' : 'Indisponibilidade'}`,
        detalhe: `O veículo ${fleetVehicle.codigoInterno} (${fleetVehicle.placa}) está registrado com a situação "${fleetVehicle.statusOperacional}" na Frota Rodovar e não pode ser escalado.`,
      });
    }
  }

  // 5. Validação de Conflito de Horário / Data com Outra Rota Ativa para o Mesmo Veículo ou Motorista
  if (cleanPlate) {
    const conflictingRoute = params.allExistingRoutes.find((r) => {
      if (r.id === params.routeId) return false;
      if (r.status === 'CANCELADA' || r.status === 'CONCLUIDA') return false;
      const sameVehicle = normalizePlate(r.placaVeiculo) === cleanPlate;
      if (!sameVehicle) return false;
      const rStart = r.dataOperacaoIso;
      const rEnd = r.dataConclusaoPrevistaIso || r.dataOperacaoIso;
      const pStart = params.dataOperacaoIso;
      const pEnd = conclusaoDateIso;
      return pStart <= rEnd && pEnd >= rStart;
    });

    if (conflictingRoute && ['PUBLICADA', 'EM_EXECUCAO'].includes(conflictingRoute.status)) {
      alertasConflito.push({
        id: 'conf-agenda-veiculo',
        severidade: 'BLOQUEIO',
        categoria: 'CONFLITO_HORARIO',
        titulo: `Conflito de Escala com a Rota ${conflictingRoute.protocol}`,
        detalhe: `O veículo ${params.placaVeiculo} já está alocado na rota ${conflictingRoute.protocol} (${conflictingRoute.titulo}) no período ${conflictingRoute.dataOperacaoIso} a ${conflictingRoute.dataConclusaoPrevistaIso}.`,
      });
    }
  }

  // 6. Validação de Janelas Operacionais nas Paradas
  for (const stop of paradasOrdenadas) {
    if (stop.janelaInicio && stop.janelaFim && stop.janelaInicio > stop.janelaFim) {
      alertasConflito.push({
        id: `conf-janela-${stop.id}`,
        severidade: 'AVISO',
        categoria: 'JANELA_OPERACIONAL',
        titulo: `Janela invertida na Parada #${stop.ordem} (${stop.cidadeUf})`,
        detalhe: `O horário inicial (${stop.janelaInicio}) é posterior ao horário final (${stop.janelaFim}).`,
      });
    }
  }

  // Gerar links externos reais de navegação (Google Maps & OpenStreetMap Directions)
  const originStop = paradasOrdenadas[0];
  const destStop = paradasOrdenadas[paradasOrdenadas.length - 1];
  const intermediateStops = paradasOrdenadas.slice(1, -1);

  let linkNavegacaoGoogleMaps = 'https://www.google.com/maps';
  let linkNavegacaoOpenStreetMap = 'https://www.openstreetmap.org';

  if (originStop && destStop) {
    const origQuery = encodeURIComponent(`${originStop.endereco ? originStop.endereco + ', ' : ''}${originStop.cidadeUf}`);
    const destQuery = encodeURIComponent(`${destStop.endereco ? destStop.endereco + ', ' : ''}${destStop.cidadeUf}`);
    const waypointsQuery = intermediateStops.length > 0
      ? `&waypoints=${encodeURIComponent(intermediateStops.map((s) => `${s.cidadeUf}`).join('|'))}`
      : '';
    linkNavegacaoGoogleMaps = `https://www.google.com/maps/dir/?api=1&origin=${origQuery}&destination=${destQuery}${waypointsQuery}&travelmode=driving`;
    linkNavegacaoOpenStreetMap = `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${originStop.latitude}%2C${originStop.longitude}%3B${destStop.latitude}%2C${destStop.longitude}`;
  }

  return {
    paradasCalculadas: paradasOrdenadas,
    distanciaTotalKm,
    tempoEstimadoMinutos,
    dataConclusaoPrevistaIso: conclusaoDateIso,
    combustivelEstimadoLitros,
    custoCombustivelEstimadoCentavos,
    custoPedagioEstimadoCentavos,
    custoOperacionalTotalEstimadoCentavos,
    alertasConflito,
    validacaoRestricaoCaminhaoOk,
    linkNavegacaoGoogleMaps,
    linkNavegacaoOpenStreetMap,
  };
}

/**
 * Otimiza a ordem das paradas intermediárias (mantendo a Origem inicial na posição 1 e a Entrega final na última posição,
 * ordenando paradas intermediárias pelo vizinho mais próximo + janela de horário).
 */
export function optimizeRouteStopSequence(paradas: RouteStopItem[]): RouteStopItem[] {
  if (paradas.length <= 2) {
    return paradas.map((p, i) => ({ ...p, ordem: i + 1 }));
  }

  const withCoords = paradas.map((p) => {
    const coords =
      typeof p.latitude === 'number' &&
      typeof p.longitude === 'number' &&
      (Math.abs(p.latitude) > 0.01 || Math.abs(p.longitude) > 0.01)
        ? { lat: p.latitude, lng: p.longitude }
        : resolveCityCoordinates(p.cidadeUf || p.endereco);
    return { ...p, latitude: coords.lat, longitude: coords.lng };
  });

  const first = withCoords[0];
  const last = withCoords[withCoords.length - 1];
  const remaining = withCoords.slice(1, -1);

  const orderedMiddle: RouteStopItem[] = [];
  let current = first;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestScore = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const candidate = remaining[i];
      const leg = calculateRoadLegDistanceAndTime(
        current.latitude,
        current.longitude,
        candidate.latitude,
        candidate.longitude
      );
      // Prioriza coletas adicionais antes de entregas parciais quando próximas
      const typeBonus = candidate.tipo === 'COLETA_ADICIONAL' || candidate.tipo === 'ORIGEM_COLETA' ? -15 : 0;
      const score = leg.distanciaKm + typeBonus;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    const chosen = remaining.splice(bestIdx, 1)[0];
    orderedMiddle.push(chosen);
    current = chosen;
  }

  const finalResult = [first, ...orderedMiddle, last];
  return finalResult.map((p, idx) => ({
    ...p,
    ordem: idx + 1,
  }));
}

/**
 * Registra todas as rotas de API do Prompt Master RODOVAR CONECTA 2027:
 * - /api/logistica/frota (Frota Rodovar)
 * - /api/logistica/autorizacoes-coleta (Autorizações de Coleta — Carro da Casa)
 * - /api/logistica/rotas (Roteirização Inteligente)
 * - /api/logistica/historico-operacional (Última data do frete por veículo/motorista)
 */
export function registerLogisticsHubRoutes(params: {
  app: Express;
  requireApprovedSession: any;
  getAllFreights: () => UnifiedFreightRecord[];
  getFreightById: (id: string) => UnifiedFreightRecord | undefined;
  saveFreight: (freight: UnifiedFreightRecord, historyEntry?: {
    actorId: string;
    actorName: string;
    actorSector: string;
    eventType: any;
    summary: string;
    reason?: string;
  }) => void;
  appendServerAuditLog: (
    actorId: string,
    actorName: string,
    actorRole: UserRole | 'ANONIMO',
    action: string,
    details: string,
    ip?: string
  ) => void;
}): void {
  const {
    app,
    requireApprovedSession,
    getAllFreights,
    getFreightById,
    saveFreight,
    appendServerAuditLog,
  } = params;

  // Inicializar estado
  getOrLoadLogisticsHubState();

  // --------------------------------------------------------------------------
  // 1. FROTA RODOVAR — LISTAR VEÍCULOS + KPIs DE UTILIZAÇÃO + ÚLTIMA VIAGEM REAL
  // --------------------------------------------------------------------------
  app.get('/api/logistica/frota', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canAccessFrotaRodovar(user)) {
      res.status(403).json({
        error: 'Acesso negado ao módulo Frota Rodovar.',
        code: 'FORBIDDEN_FROTA_RODOVAR',
      });
      return;
    }

    const state = getOrLoadLogisticsHubState();
    const allFreights = getAllFreights();
    const enrichedVehicles = state.fleetVehicles.map((v) =>
      enrichFleetVehicleWithRealHistory(v, allFreights)
    );

    const totalVeiculos = enrichedVehicles.length;
    const disponiveis = enrichedVehicles.filter((v) => v.statusOperacional === 'DISPONIVEL').length;
    const emOperacao = enrichedVehicles.filter((v) =>
      ['RESERVADO', 'EM_COLETA', 'EM_TRANSITO'].includes(v.statusOperacional)
    ).length;
    const emManutencao = enrichedVehicles.filter((v) =>
      ['MANUTENCAO', 'QUEBRADO', 'INDISPONIVEL'].includes(v.statusOperacional)
    ).length;
    const viagensConcluidasTotal = enrichedVehicles.reduce(
      (acc, v) => acc + (v.totalViagensRealizadas || 0),
      0
    );
    const taxaUtilizacaoPercentual =
      totalVeiculos > 0 ? Math.round((emOperacao / totalVeiculos) * 100) : 0;

    res.json({
      ok: true,
      vehicles: enrichedVehicles,
      kpis: {
        totalVeiculos,
        disponiveis,
        emOperacao,
        emManutencao,
        ociosos: disponiveis,
        viagensConcluidasTotal,
        taxaUtilizacaoPercentual,
      },
    });
  });

  // --------------------------------------------------------------------------
  // 2. FROTA RODOVAR — CADASTRAR NOVO VEÍCULO PRÓPRIO
  // --------------------------------------------------------------------------
  app.post('/api/logistica/frota', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canManageFleet(user)) {
      res.status(403).json({ error: 'Somente Diretoria e Gerência podem cadastrar veículos na Frota Rodovar.' });
      return;
    }

    const body = req.body || {};
    const placa = normalizePlate(body.placa);
    if (placa.length < 7) {
      res.status(400).json({ error: 'Informe uma placa válida com 7 caracteres (ex.: RDV1A23).' });
      return;
    }

    const state = getOrLoadLogisticsHubState();
    if (state.fleetVehicles.some((v) => normalizePlate(v.placa) === placa)) {
      res.status(409).json({
        error: `Já existe um veículo cadastrado na Frota Rodovar com a placa ${placa}.`,
        code: 'DUPLICATE_FLEET_PLATE',
      });
      return;
    }

    const modelo = String(body.modelo || '').trim();
    const tipoVeiculo = String(body.tipoVeiculo || 'Truck Baú').trim();
    const tipoCarroceria = String(body.tipoCarroceria || 'Baú Seco').trim();
    if (!modelo || modelo.length < 2) {
      res.status(400).json({ error: 'Informe o modelo do veículo.' });
      return;
    }

    const sp = formatSaoPauloDateTime();
    const seqNum = state.fleetVehicles.length + 1;
    const codigoInterno =
      String(body.codigoInterno || '').trim() || `FROTA-${String(seqNum).padStart(2, '0')}`;

    const newVehicle: RodovarFleetVehicle = {
      id: `frota-rdv-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      codigoInterno,
      placa,
      placaCarreta: normalizePlate(body.placaCarreta) || undefined,
      modelo: modelo.slice(0, 120),
      tipoVeiculo: tipoVeiculo.slice(0, 80),
      tipoCarroceria: tipoCarroceria.slice(0, 80),
      capacidadeKg: Math.max(500, Math.round(Number(body.capacidadeKg) || 14000)),
      capacidadeVolumeM3: Math.max(1, Math.round(Number(body.capacidadeVolumeM3) || 55)),
      alturaMetros: Math.max(1.8, Number(body.alturaMetros) || 3.8),
      larguraMetros: Math.max(1.8, Number(body.larguraMetros) || 2.55),
      comprimentoMetros: Math.max(4, Number(body.comprimentoMetros) || 10.5),
      eixos: Math.max(2, Math.round(Number(body.eixos) || 3)),
      motoristaResponsavelNome:
        String(body.motoristaResponsavelNome || 'A definir').trim().slice(0, 120),
      motoristaResponsavelCpf:
        String(body.motoristaResponsavelCpf || '').trim().slice(0, 20) || undefined,
      motoristaResponsavelTelefone:
        String(body.motoristaResponsavelTelefone || '').trim().slice(0, 30) || undefined,
      statusOperacional: (['DISPONIVEL', 'RESERVADO', 'EM_COLETA', 'EM_TRANSITO', 'MANUTENCAO', 'QUEBRADO', 'INDISPONIVEL'].includes(
        body.statusOperacional
      )
        ? body.statusOperacional
        : 'DISPONIVEL') as FleetVehicleStatus,
      quilometragemAtualKm: Math.max(0, Math.round(Number(body.quilometragemAtualKm) || 0)),
      unidadeBase: (isKnownUnitName(body.unidadeBase) ? String(body.unidadeBase).trim() : 'BA - Salvador') as OperationalUnit,
      documentos: Array.isArray(body.documentos) ? body.documentos : [],
      historicoManutencao: Array.isArray(body.historicoManutencao) ? body.historicoManutencao : [],
      observacoes: String(body.observacoes || '').trim().slice(0, 600) || undefined,
      updatedAtIso: sp.iso,
      updatedAtFormatted: sp.formatted,
    };

    state.fleetVehicles.push(newVehicle);
    saveHubState();

    appendServerAuditLog(
      user.id,
      user.name,
      user.accessLevel,
      'CADASTRO_VEICULO_FROTA',
      `Cadastrou veículo próprio ${newVehicle.codigoInterno} (${newVehicle.placa} - ${newVehicle.modelo}).`,
      req.ip
    );

    res.status(201).json({
      ok: true,
      vehicle: enrichFleetVehicleWithRealHistory(newVehicle, getAllFreights()),
    });
  });

  // --------------------------------------------------------------------------
  // 3. FROTA RODOVAR — ATUALIZAR VEÍCULO, STATUS, DOCUMENTOS E MANUTENÇÃO
  // --------------------------------------------------------------------------
  app.put('/api/logistica/frota/:vehicleId', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canManageFleet(user)) {
      res.status(403).json({ error: 'Somente Diretoria e Gerência podem editar veículos da Frota Rodovar.' });
      return;
    }

    const state = getOrLoadLogisticsHubState();
    const vehicle = state.fleetVehicles.find((v) => v.id === req.params.vehicleId);
    if (!vehicle) {
      res.status(404).json({ error: 'Veículo não encontrado na Frota Rodovar.' });
      return;
    }

    const body = req.body || {};
    const sp = formatSaoPauloDateTime();

    if (body.placa !== undefined) {
      const nextPlate = normalizePlate(body.placa);
      if (nextPlate.length >= 7 && nextPlate !== normalizePlate(vehicle.placa)) {
        if (state.fleetVehicles.some((v) => v.id !== vehicle.id && normalizePlate(v.placa) === nextPlate)) {
          res.status(409).json({ error: `A placa ${nextPlate} já pertence a outro veículo da frota.` });
          return;
        }
        vehicle.placa = nextPlate;
      }
    }

    if (body.placaCarreta !== undefined) {
      vehicle.placaCarreta = normalizePlate(body.placaCarreta) || undefined;
    }
    if (body.modelo !== undefined && String(body.modelo).trim()) {
      vehicle.modelo = String(body.modelo).trim().slice(0, 120);
    }
    if (body.tipoVeiculo !== undefined && String(body.tipoVeiculo).trim()) {
      vehicle.tipoVeiculo = String(body.tipoVeiculo).trim().slice(0, 80);
    }
    if (body.tipoCarroceria !== undefined && String(body.tipoCarroceria).trim()) {
      vehicle.tipoCarroceria = String(body.tipoCarroceria).trim().slice(0, 80);
    }
    if (body.capacidadeKg !== undefined) {
      vehicle.capacidadeKg = Math.max(500, Math.round(Number(body.capacidadeKg) || vehicle.capacidadeKg));
    }
    if (body.capacidadeVolumeM3 !== undefined) {
      vehicle.capacidadeVolumeM3 = Math.max(1, Math.round(Number(body.capacidadeVolumeM3) || vehicle.capacidadeVolumeM3));
    }
    if (body.alturaMetros !== undefined) {
      vehicle.alturaMetros = Math.max(1.8, Number(body.alturaMetros) || vehicle.alturaMetros);
    }
    if (body.eixos !== undefined) {
      vehicle.eixos = Math.max(2, Math.round(Number(body.eixos) || vehicle.eixos));
    }
    if (body.motoristaResponsavelNome !== undefined) {
      vehicle.motoristaResponsavelNome = String(body.motoristaResponsavelNome).trim().slice(0, 120);
    }
    if (body.motoristaResponsavelCpf !== undefined) {
      vehicle.motoristaResponsavelCpf = String(body.motoristaResponsavelCpf).trim().slice(0, 20) || undefined;
    }
    if (body.motoristaResponsavelTelefone !== undefined) {
      vehicle.motoristaResponsavelTelefone = String(body.motoristaResponsavelTelefone).trim().slice(0, 30) || undefined;
    }
    if (body.quilometragemAtualKm !== undefined) {
      vehicle.quilometragemAtualKm = Math.max(0, Math.round(Number(body.quilometragemAtualKm) || 0));
    }
    if (body.unidadeBase && isKnownUnitName(body.unidadeBase)) {
      vehicle.unidadeBase = body.unidadeBase;
    }
    if (body.observacoes !== undefined) {
      vehicle.observacoes = String(body.observacoes).trim().slice(0, 600) || undefined;
    }
    if (
      body.statusOperacional &&
      ['DISPONIVEL', 'RESERVADO', 'EM_COLETA', 'EM_TRANSITO', 'MANUTENCAO', 'QUEBRADO', 'INDISPONIVEL'].includes(
        body.statusOperacional
      )
    ) {
      vehicle.statusOperacional = body.statusOperacional as FleetVehicleStatus;
      if (body.statusOperacional === 'DISPONIVEL') {
        vehicle.autorizacaoAtivaId = undefined;
        vehicle.rotaAtivaId = undefined;
      }
    }
    if (Array.isArray(body.documentos)) {
      vehicle.documentos = body.documentos as FleetDocumentRecord[];
    }
    if (body.novaManutencao && typeof body.novaManutencao === 'object') {
      const m = body.novaManutencao;
      const entry: FleetMaintenanceRecord = {
        id: `man-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        dataIso: String(m.dataIso || sp.dateOnlyIso).slice(0, 10),
        tipo: (['PREVENTIVA', 'CORRETIVA', 'PNEUS', 'REVISAO'].includes(m.tipo)
          ? m.tipo
          : 'PREVENTIVA') as FleetMaintenanceRecord['tipo'],
        descricao: String(m.descricao || 'Manutenção registrada').trim().slice(0, 300),
        kmNoMomento: Math.max(0, Math.round(Number(m.kmNoMomento) || vehicle.quilometragemAtualKm)),
        custoCentavos: Math.max(0, Math.round(Number(m.custoCentavos) || 0)),
        oficina: String(m.oficina || '').trim().slice(0, 120) || undefined,
        status: (['CONCLUIDA', 'EM_ANDAMENTO', 'AGENDADA'].includes(m.status)
          ? m.status
          : 'CONCLUIDA') as FleetMaintenanceRecord['status'],
        registradoPorNome: user.name,
      };
      vehicle.historicoManutencao.unshift(entry);
      if (entry.status === 'EM_ANDAMENTO') {
        vehicle.statusOperacional = 'MANUTENCAO';
      }
    }

    vehicle.updatedAtIso = sp.iso;
    vehicle.updatedAtFormatted = sp.formatted;
    saveHubState();

    appendServerAuditLog(
      user.id,
      user.name,
      user.accessLevel,
      'ATUALIZACAO_VEICULO_FROTA',
      `Atualizou veículo ${vehicle.codigoInterno} (${vehicle.placa}) • Status: ${vehicle.statusOperacional}.`,
      req.ip
    );

    res.json({
      ok: true,
      vehicle: enrichFleetVehicleWithRealHistory(vehicle, getAllFreights()),
    });
  });

  // --------------------------------------------------------------------------
  // FOTO DO VEÍCULO (enviar, ver e remover)
  // --------------------------------------------------------------------------
  app.post('/api/logistica/frota/:vehicleId/foto', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canManageFleet(user)) {
      res.status(403).json({ error: 'Somente Diretoria e Gerência podem alterar a foto do veículo.' });
      return;
    }
    const state = getOrLoadLogisticsHubState();
    const vehicle = state.fleetVehicles.find((v) => v.id === req.params.vehicleId);
    if (!vehicle) {
      res.status(404).json({ error: 'Veículo não encontrado na Frota Rodovar.' });
      return;
    }
    const dataUrl = String(req.body?.dataUrl || '');
    const match = /^data:image\/[a-zA-Z0-9.+-]+;base64,([A-Za-z0-9+/=\r\n]+)$/.exec(dataUrl);
    if (!match) {
      res.status(400).json({ error: 'Envie uma foto em JPEG, PNG ou WebP.' });
      return;
    }
    const buf = Buffer.from(match[1], 'base64');
    const type = detectImageType(buf);
    if (!type) {
      res.status(400).json({ error: 'Formato de imagem inválido. Use JPEG, PNG ou WebP.' });
      return;
    }
    if (buf.length > 3 * 1024 * 1024) {
      res.status(413).json({ error: 'Foto muito grande (máximo 3 MB).' });
      return;
    }
    fs.mkdirSync(FLEET_PHOTOS_DIR, { recursive: true });
    fs.writeFileSync(fleetPhotoPath(vehicle.id), buf, { mode: 0o600 });
    void persistSystemAssetToNeon({
      id: `fleet-photo-${vehicle.id}`,
      slot: 'fleet-photo',
      mimeType: type.mime,
      dataBase64: buf.toString('base64'),
    });
    const sp = formatSaoPauloDateTime();
    vehicle.fotoMimeType = type.mime;
    vehicle.fotoUrl = `/api/logistica/frota/${encodeURIComponent(vehicle.id)}/foto?v=${Date.now()}`;
    vehicle.updatedAtIso = sp.iso;
    vehicle.updatedAtFormatted = sp.formatted;
    saveHubState();
    res.json({ ok: true, vehicle });
  });

  app.get('/api/logistica/frota/:vehicleId/foto', requireApprovedSession, async (req: any, res: Response) => {
    const state = getOrLoadLogisticsHubState();
    const vehicle = state.fleetVehicles.find((v) => v.id === req.params.vehicleId);
    if (!vehicle || !vehicle.fotoUrl) {
      res.status(404).json({ error: 'Foto não encontrada.' });
      return;
    }
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const file = fleetPhotoPath(vehicle.id);
    if (fs.existsSync(file)) {
      res.type(vehicle.fotoMimeType || 'image/jpeg').sendFile(file);
      return;
    }
    const asset = await getSystemAssetFromNeon(`fleet-photo-${vehicle.id}`).catch(() => null);
    if (asset) {
      try {
        fs.mkdirSync(FLEET_PHOTOS_DIR, { recursive: true });
        fs.writeFileSync(file, asset.buffer, { mode: 0o600 });
      } catch {}
      res.type(vehicle.fotoMimeType || asset.mimeType || 'image/jpeg').send(asset.buffer);
      return;
    }
    res.status(404).json({ error: 'Foto não encontrada.' });
  });

  app.delete('/api/logistica/frota/:vehicleId/foto', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canManageFleet(user)) {
      res.status(403).json({ error: 'Somente Diretoria e Gerência podem alterar a foto do veículo.' });
      return;
    }
    const state = getOrLoadLogisticsHubState();
    const vehicle = state.fleetVehicles.find((v) => v.id === req.params.vehicleId);
    if (!vehicle) {
      res.status(404).json({ error: 'Veículo não encontrado na Frota Rodovar.' });
      return;
    }
    try {
      const file = fleetPhotoPath(vehicle.id);
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch {}
    vehicle.fotoUrl = undefined;
    vehicle.fotoMimeType = undefined;
    saveHubState();
    res.json({ ok: true, vehicle });
  });

  app.delete('/api/logistica/frota/:vehicleId', requireApprovedSession, async (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canManageFleet(user)) {
      res.status(403).json({ error: 'Somente Diretoria e Gerência podem excluir veículos da Frota Rodovar.' });
      return;
    }

    const confirmPassword = String(req.body?.confirmPassword || '');
    if (!confirmPassword) {
      res.status(400).json({
        error: 'Informe sua senha para confirmar a exclusão do veículo.',
        code: 'PASSWORD_REQUIRED',
      });
      return;
    }
    const verifyFn = req.app?.locals?.verifyUserPassword;
    if (typeof verifyFn !== 'function' || !(await verifyFn(user.id, confirmPassword))) {
      res.status(403).json({
        error: 'Senha incorreta. Exclusão do veículo não autorizada.',
        code: 'INVALID_PASSWORD',
      });
      return;
    }

    const state = getOrLoadLogisticsHubState();
    const index = state.fleetVehicles.findIndex((v) => v.id === req.params.vehicleId);
    if (index < 0) {
      res.status(404).json({ error: 'Veículo não encontrado na Frota Rodovar.' });
      return;
    }

    const [removed] = state.fleetVehicles.splice(index, 1);
    saveHubState();

    appendServerAuditLog(
      user.id,
      user.name,
      user.accessLevel,
      'EXCLUSAO_VEICULO_FROTA',
      `Excluiu veículo próprio ${removed.codigoInterno} (${removed.placa} - ${removed.modelo}) mediante confirmação por senha.`,
      req.ip
    );

    res.json({ ok: true, deletedId: removed.id, codigoInterno: removed.codigoInterno });
  });

  // --------------------------------------------------------------------------
  // 4. HISTÓRICO OPERACIONAL / ÚLTIMA DATA DO FRETE (POR PLACA OU MOTORISTA)
  // --------------------------------------------------------------------------
  app.get('/api/logistica/historico-operacional', requireApprovedSession, (req: any, res: Response) => {
    // Consulta por CPF/placa de motorista: só quem trabalha com frete ou frota
    const viewer = req.sessionUser as Employee;
    if (!FREIGHT_HISTORY_PAGES.some((pg) => hasPagePermission(viewer, pg)) && viewer.accessLevel !== 'ADMINISTRADOR' && viewer.accessLevel !== 'DIRETORIA') {
      res.status(403).json({ error: 'Sem permissão para consultar o histórico operacional.' });
      return;
    }
    const placa = String(req.query.placa || '').trim();
    const cpf = String(req.query.cpf || '').trim();
    const motorista = String(req.query.motorista || '').trim();
    const summary = computeOperationalDatesSummaryForEntity(getAllFreights(), {
      placaVeiculo: placa || undefined,
      motoristaCpf: cpf || undefined,
      motoristaNome: motorista || undefined,
    });
    res.json({ ok: true, summary });
  });

  // --------------------------------------------------------------------------
  // 5. AUTORIZAÇÕES DE COLETA — CARRO DA CASA (LISTAGEM E CRIAÇÃO)
  // --------------------------------------------------------------------------
  app.get('/api/logistica/autorizacoes-coleta', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canAccessAutorizacoesColeta(user)) {
      res.status(403).json({
        error: 'Acesso negado ao módulo Autorizações de Coleta — Carro da Casa.',
        code: 'FORBIDDEN_AUTORIZACOES_COLETA',
      });
      return;
    }

    const state = getOrLoadLogisticsHubState();
    const list = [...state.collectionAuthorizations].sort((a, b) =>
      b.updatedAtIso.localeCompare(a.updatedAtIso)
    );

    res.json({
      ok: true,
      items: list,
      canApprove: canApproveAutorizacaoColeta(user),
    });
  });

  app.post('/api/logistica/autorizacoes-coleta', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canAccessAutorizacoesColeta(user)) {
      res.status(403).json({ error: 'Sem permissão para solicitar Autorização de Coleta.' });
      return;
    }

    const body = req.body || {};
    const cliente = String(body.cliente || '').trim();
    const enderecoColeta = String(body.enderecoColeta || '').trim();
    const enderecoEntrega = String(body.enderecoEntrega || '').trim();
    const material = String(body.material || '').trim();
    const veiculoFrotaId = String(body.veiculoFrotaId || '').trim();

    if (!cliente || cliente.length < 2) {
      res.status(400).json({ error: 'Informe o cliente da coleta.' });
      return;
    }
    if (!enderecoColeta || !enderecoEntrega) {
      res.status(400).json({ error: 'Informe os endereços de coleta e de entrega.' });
      return;
    }
    if (!material) {
      res.status(400).json({ error: 'Informe o material a ser coletado.' });
      return;
    }

    const state = getOrLoadLogisticsHubState();
    const vehicle = state.fleetVehicles.find(
      (v) => v.id === veiculoFrotaId || normalizePlate(v.placa) === normalizePlate(body.veiculoPlaca)
    );
    if (!vehicle) {
      res.status(400).json({
        error: 'Selecione um veículo válido pertencente à Frota Rodovar (Carro da Casa).',
        code: 'FLEET_VEHICLE_NOT_FOUND',
      });
      return;
    }

    // Regra de bloqueio: não permitir solicitar coleta para veículo em manutenção ou indisponível
    if (vehicle.statusOperacional === 'MANUTENCAO' || vehicle.statusOperacional === 'QUEBRADO' || vehicle.statusOperacional === 'INDISPONIVEL') {
      res.status(409).json({
        error: `O veículo ${vehicle.codigoInterno} (${vehicle.placa}) está com a situação "${vehicle.statusOperacional}" e não pode receber novas coletas.`,
        code: 'VEHICLE_UNAVAILABLE',
      });
      return;
    }

    const pesoKg = Math.max(1, Math.round(Number(body.pesoKg) || 100));
    if (pesoKg > vehicle.capacidadeKg) {
      res.status(400).json({
        error: `O peso solicitado (${pesoKg.toLocaleString('pt-BR')} kg) excede a capacidade máxima do veículo ${vehicle.placa} (${vehicle.capacidadeKg.toLocaleString('pt-BR')} kg).`,
        code: 'WEIGHT_EXCEEDS_VEHICLE_CAPACITY',
      });
      return;
    }

    const sp = formatSaoPauloDateTime();
    const seq = state.nextAuthSequence++;
    const protocol = `AUT-RDV-${String(seq).padStart(3, '0')}`;

    const linkedFreight = body.freteVinculadoId ? getFreightById(String(body.freteVinculadoId)) : undefined;

    const record: CollectionAuthorizationRecord = {
      id: `aut-coleta-${seq}-${Date.now().toString(36)}`,
      protocol,
      solicitanteId: user.id,
      solicitanteNome: user.name,
      solicitanteSetor: String(body.solicitanteSetor || user.department || 'Comercial'),
      dataColetaIso: String(body.dataColetaIso || sp.dateOnlyIso).slice(0, 10),
      horarioColeta: String(body.horarioColeta || '08:30').slice(0, 5),
      cliente: cliente.slice(0, 140),
      clienteCnpj: String(body.clienteCnpj || '').trim().slice(0, 30) || undefined,
      origemCidadeUf: String(body.origemCidadeUf || 'Salvador/BA').trim().slice(0, 100),
      enderecoColeta: enderecoColeta.slice(0, 240),
      destinoCidadeUf: String(body.destinoCidadeUf || 'Simões Filho/BA').trim().slice(0, 100),
      enderecoEntrega: enderecoEntrega.slice(0, 240),
      material: material.slice(0, 140),
      pesoKg,
      volumes: Math.max(1, Math.round(Number(body.volumes) || 1)),
      volumeM3: Number(body.volumeM3) > 0 ? Number(body.volumeM3) : undefined,
      veiculoFrotaId: vehicle.id,
      veiculoPlaca: vehicle.placa,
      veiculoModelo: `${vehicle.modelo} (${vehicle.tipoVeiculo})`,
      motoristaNome:
        String(body.motoristaNome || vehicle.motoristaResponsavelNome || '').trim().slice(0, 120),
      motoristaCpf:
        String(body.motoristaCpf || vehicle.motoristaResponsavelCpf || '').trim().slice(0, 20) ||
        undefined,
      motoristaTelefone:
        String(body.motoristaTelefone || vehicle.motoristaResponsavelTelefone || '').trim().slice(0, 30) ||
        undefined,
      urgencia: (['NORMAL', 'ALTA', 'CRITICA'].includes(body.urgencia)
        ? body.urgencia
        : 'NORMAL') as CollectionUrgencyLevel,
      observacoes: String(body.observacoes || '').trim().slice(0, 600) || undefined,
      freteVinculadoId: linkedFreight?.id,
      freteVinculadoProtocol: linkedFreight?.protocol,
      status: 'SOLICITADA',
      createdAtIso: sp.iso,
      createdAtFormatted: sp.formatted,
      updatedAtIso: sp.iso,
      updatedAtFormatted: sp.formatted,
      historico: [
        {
          id: `ahist-${Date.now()}`,
          timestampIso: sp.iso,
          timestampFormatted: sp.formatted,
          actorId: user.id,
          actorName: user.name,
          actorSector: user.department || 'Operacional',
          statusNovo: 'SOLICITADA',
          summary: `Solicitação de coleta com Carro da Casa (${vehicle.placa}) criada por ${user.name}.`,
        },
      ],
    };

    state.collectionAuthorizations.unshift(record);
    saveHubState();

    if (linkedFreight) {
      linkedFreight.autorizacaoColetaId = record.id;
      linkedFreight.autorizacaoColetaProtocol = record.protocol;
      saveFreight(linkedFreight, {
        actorId: user.id,
        actorName: user.name,
        actorSector: user.department || 'Logística',
        eventType: 'AUTORIZACAO_COLETA',
        summary: `Vinculada Solicitação de Autorização de Coleta ${record.protocol} (Veículo ${vehicle.placa}).`,
      });
    }

    appendServerAuditLog(
      user.id,
      user.name,
      user.accessLevel,
      'SOLICITACAO_AUTORIZACAO_COLETA',
      `Criou solicitação ${record.protocol} para cliente ${record.cliente} no veículo ${vehicle.placa}.`,
      req.ip
    );

    // Avisa Diretoria e Gerentes (quem autoriza a frota da casa)
    for (const approver of hubUsers().filter((u) => u.id !== user.id && canApproveAutorizacaoColeta(u))) {
      notifyHub({
        recipientId: approver.id,
        title: `Autorizar frota da casa: ${record.protocol}`,
        subtitle: `Pedido de ${user.name} · ${record.cliente} · veículo ${record.veiculoPlaca || vehicle.placa}`,
        targetSection: 'autorizacoes_coleta',
        targetId: record.id,
        dedupeKey: `authcol:${record.id}:nova`,
        dotColor: record.urgencia === 'CRITICA' || record.urgencia === 'ALTA' ? 'red' : 'yellow',
      });
    }

    res.status(201).json({ ok: true, authorization: record });
  });

  // --------------------------------------------------------------------------
  // 6. AUTORIZAÇÕES DE COLETA — TRANSIÇÃO DE STATUS (APROVAR, REJEITAR, EM COLETA, CONCLUIR)
  // --------------------------------------------------------------------------
  app.post(
    '/api/logistica/autorizacoes-coleta/:authId/status',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const state = getOrLoadLogisticsHubState();
      const record = state.collectionAuthorizations.find((a) => a.id === req.params.authId);
      if (!record) {
        res.status(404).json({ error: 'Autorização de coleta não encontrada.' });
        return;
      }

      const body = req.body || {};
      const nextStatus = String(body.status || '').toUpperCase() as CollectionAuthorizationStatus;
      const reason = String(body.reason || body.motivoDecisao || '').trim();

      const validStatuses: CollectionAuthorizationStatus[] = [
        'SOLICITADA',
        'EM_ANALISE',
        'AUTORIZADA',
        'EM_COLETA',
        'CONCLUIDA',
        'REJEITADA',
        'CANCELADA',
      ];
      if (!validStatuses.includes(nextStatus)) {
        res.status(400).json({ error: 'Situação de autorização inválida.' });
        return;
      }

      // Validação estrita de permissão no servidor para APROVAR, REJEITAR ou colocar EM_ANALISE
      if (['EM_ANALISE', 'AUTORIZADA', 'REJEITADA'].includes(nextStatus)) {
        if (!canApproveAutorizacaoColeta(user)) {
          res.status(403).json({
            error:
              'Somente Diretoria e Gerentes autorizam o uso da frota da casa.',
            code: 'FORBIDDEN_APPROVE_COLLECTION',
          });
          return;
        }
      }

      if ((nextStatus === 'REJEITADA' || nextStatus === 'CANCELADA') && reason.length < 3) {
        res.status(400).json({
          error: 'Informe a justificativa obrigatória para rejeitar ou cancelar a autorização de coleta.',
          code: 'REASON_REQUIRED',
        });
        return;
      }

      const vehicle = state.fleetVehicles.find((v) => v.id === record.veiculoFrotaId);
      const sp = formatSaoPauloDateTime();

      // Ao AUTORIZAR ou colocar EM_COLETA: validar se o veículo não está alocado em outra operação incompatível
      if (nextStatus === 'AUTORIZADA' || nextStatus === 'EM_COLETA') {
        if (!vehicle) {
          res.status(400).json({ error: 'Veículo da frota vinculado não encontrado.' });
          return;
        }
        if (
          vehicle.statusOperacional === 'MANUTENCAO' ||
          vehicle.statusOperacional === 'QUEBRADO' ||
          vehicle.statusOperacional === 'INDISPONIVEL'
        ) {
          res.status(409).json({
            error: `Bloqueio operacional: o veículo ${vehicle.placa} está em "${vehicle.statusOperacional}" e não pode ser autorizado.`,
            code: 'VEHICLE_IN_MAINTENANCE',
          });
          return;
        }
        // Verifica se outro registro ativo já reservou este veículo na mesma data
        const conflictingAuth = state.collectionAuthorizations.find(
          (other) =>
            other.id !== record.id &&
            other.veiculoFrotaId === vehicle.id &&
            ['AUTORIZADA', 'EM_COLETA'].includes(other.status) &&
            other.dataColetaIso === record.dataColetaIso
        );
        if (conflictingAuth) {
          const brDate = String(conflictingAuth.dataColetaIso || '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1');
          res.status(409).json({
            error: `Conflito de Frota: o veículo ${vehicle.placa} já está reservado/em coleta na autorização ${conflictingAuth.protocol} para ${brDate}.`,
            code: 'VEHICLE_ALREADY_RESERVED',
          });
          return;
        }

        // Reserva automaticamente o veículo
        vehicle.statusOperacional = nextStatus === 'EM_COLETA' ? 'EM_COLETA' : 'RESERVADO';
        vehicle.autorizacaoAtivaId = record.id;
        vehicle.updatedAtIso = sp.iso;
        vehicle.updatedAtFormatted = sp.formatted;
      }

      // Ao CONCLUIR, REJEITAR ou CANCELAR: libera o veículo se estava vinculado a esta autorização
      if (['CONCLUIDA', 'REJEITADA', 'CANCELADA'].includes(nextStatus) && vehicle) {
        if (vehicle.autorizacaoAtivaId === record.id || ['RESERVADO', 'EM_COLETA'].includes(vehicle.statusOperacional)) {
          vehicle.statusOperacional = 'DISPONIVEL';
          vehicle.autorizacaoAtivaId = undefined;
          vehicle.updatedAtIso = sp.iso;
          vehicle.updatedAtFormatted = sp.formatted;
        }
      }

      const prevStatus = record.status;
      record.status = nextStatus;
      record.updatedAtIso = sp.iso;
      record.updatedAtFormatted = sp.formatted;
      if (reason) {
        record.motivoDecisao = reason;
      }

      if (nextStatus === 'AUTORIZADA' || nextStatus === 'REJEITADA') {
        record.aprovadoPorId = user.id;
        record.aprovadoPorNome = user.name;
        record.aprovadoPorCargo = user.roleTitle || user.department;
        record.aprovadoEmIso = sp.iso;
        record.aprovadoEmFormatado = sp.formatted;
      }

      const histItem: CollectionAuthorizationHistoryItem = {
        id: `ahist-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        timestampIso: sp.iso,
        timestampFormatted: sp.formatted,
        actorId: user.id,
        actorName: user.name,
        actorSector: user.department || 'Logística',
        statusAnterior: prevStatus,
        statusNovo: nextStatus,
        summary:
          nextStatus === 'AUTORIZADA'
            ? `Autorização de Coleta APROVADA por ${user.name}. Veículo ${record.veiculoPlaca} reservado automaticamente.`
            : nextStatus === 'REJEITADA'
            ? `Autorização REJEITADA por ${user.name}. Motivo: ${reason}`
            : `Situação alterada de ${prevStatus} para ${nextStatus} por ${user.name}.`,
        reason: reason || undefined,
      };
      record.historico.unshift(histItem);
      saveHubState();

      // Se houver frete vinculado e foi autorizada, vincula o veículo da frota própria ao frete
      if (record.freteVinculadoId && nextStatus === 'AUTORIZADA' && vehicle) {
        const linkedFreight = getFreightById(record.freteVinculadoId);
        if (linkedFreight) {
          linkedFreight.modalidadeExecucao = 'FROTA_PROPRIA';
          linkedFreight.veiculoFrotaId = vehicle.id;
          linkedFreight.placaVeiculo = vehicle.placa;
          linkedFreight.placaCarreta = vehicle.placaCarreta || linkedFreight.placaCarreta;
          linkedFreight.motoristaNome = record.motoristaNome || vehicle.motoristaResponsavelNome;
          linkedFreight.motoristaCpf = record.motoristaCpf || vehicle.motoristaResponsavelCpf;
          linkedFreight.motoristaTelefone =
            record.motoristaTelefone || vehicle.motoristaResponsavelTelefone;
          linkedFreight.transportadorNome = 'RODOVAR LOGÍSTICA — FROTA PRÓPRIA';
          saveFreight(linkedFreight, {
            actorId: user.id,
            actorName: user.name,
            actorSector: user.department || 'Expedição',
            eventType: 'AUTORIZACAO_COLETA',
            summary: `Coleta autorizada (${record.protocol}) por ${user.name} com reserva do veículo próprio ${vehicle.placa}.`,
          });
        }
      }

      appendServerAuditLog(
        user.id,
        user.name,
        user.accessLevel,
        `AUTORIZACAO_COLETA_${nextStatus}`,
        `${record.protocol}: ${prevStatus} → ${nextStatus}${reason ? ` (${reason})` : ''}.`,
        req.ip
      );

      // Avisos da frota da casa vão somente para Diretoria e Gerência (exceto quem decidiu)
      if (['AUTORIZADA', 'REJEITADA', 'EM_ANALISE'].includes(nextStatus)) for (const approver of hubUsers().filter((u) => u.id !== user.id && canApproveAutorizacaoColeta(u))) {
        notifyHub({
          recipientId: approver.id,
          title: `Frota da casa ${record.protocol}: ${nextStatus === 'AUTORIZADA' ? 'AUTORIZADA' : nextStatus === 'REJEITADA' ? 'REJEITADA' : 'em análise'}`,
          subtitle: nextStatus === 'REJEITADA' ? `Motivo: ${reason}` : `Por ${user.name} · veículo ${record.veiculoPlaca}`,
          targetSection: 'autorizacoes_coleta',
          targetId: record.id,
          dedupeKey: `authcol:${record.id}:${nextStatus}`,
          dotColor: nextStatus === 'REJEITADA' ? 'red' : 'blue',
        });
      }

      res.json({ ok: true, authorization: record, vehicle });
    }
  );

  app.delete(
    '/api/logistica/autorizacoes-coleta/:authId',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      if (!canAccessAutorizacoesColeta(user)) {
        res.status(403).json({ error: 'Sem permissão para excluir autorizações de coleta.' });
        return;
      }

      const state = getOrLoadLogisticsHubState();
      const index = state.collectionAuthorizations.findIndex((a) => a.id === req.params.authId);
      if (index < 0) {
        res.status(404).json({ error: 'Autorização de coleta não encontrada.' });
        return;
      }

      const record = state.collectionAuthorizations[index];
      const canDelete =
        record.solicitanteId === user.id ||
        canApproveAutorizacaoColeta(user) ||
        user.accessLevel === 'ADMINISTRADOR' ||
        user.accessLevel === 'DIRETORIA';
      if (!canDelete) {
        res.status(403).json({ error: 'Você só pode excluir autorizações criadas por você ou com permissão gerencial.' });
        return;
      }

      const sp = formatSaoPauloDateTime();
      const vehicle = state.fleetVehicles.find((v) => v.id === record.veiculoFrotaId);
      if (vehicle && vehicle.autorizacaoAtivaId === record.id) {
        vehicle.autorizacaoAtivaId = undefined;
        if (!vehicle.rotaAtivaId && ['RESERVADO', 'EM_COLETA'].includes(vehicle.statusOperacional)) {
          vehicle.statusOperacional = 'DISPONIVEL';
        }
        vehicle.updatedAtIso = sp.iso;
        vehicle.updatedAtFormatted = sp.formatted;
      }

      for (const route of state.routes) {
        if (route.autorizacaoColetaId === record.id) {
          route.autorizacaoColetaId = undefined;
        }
      }

      if (record.freteVinculadoId) {
        const linkedFreight = getFreightById(record.freteVinculadoId);
        if (linkedFreight && linkedFreight.autorizacaoColetaId === record.id) {
          linkedFreight.autorizacaoColetaId = undefined;
          linkedFreight.autorizacaoColetaProtocol = undefined;
          saveFreight(linkedFreight, {
            actorId: user.id,
            actorName: user.name,
            actorSector: user.department || 'Logística',
            eventType: 'AUTORIZACAO_COLETA',
            summary: `Autorização de Coleta ${record.protocol} excluída por ${user.name}.`,
          });
        }
      }

      state.collectionAuthorizations.splice(index, 1);
      saveHubState();

      appendServerAuditLog(
        user.id,
        user.name,
        user.accessLevel,
        'EXCLUSAO_AUTORIZACAO_COLETA',
        `Excluiu autorização de coleta ${record.protocol} (${record.cliente} • ${record.veiculoPlaca}).`,
        req.ip
      );

      res.json({ ok: true, deletedId: record.id, protocol: record.protocol });
    }
  );

  // --------------------------------------------------------------------------
  // 7. ROTEIRIZAÇÃO INTELIGENTE — LISTAR ROTAS + SIMULAR / CALCULAR ROTA
  // --------------------------------------------------------------------------
  app.get('/api/logistica/rotas', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canAccessRoteirizacao(user)) {
      res.status(403).json({
        error: 'Acesso negado ao módulo Roteirização Inteligente.',
        code: 'FORBIDDEN_ROTEIRIZACAO',
      });
      return;
    }

    const state = getOrLoadLogisticsHubState();
    const allFreights = getAllFreights();
    const vehicles = state.fleetVehicles.map((v) =>
      enrichFleetVehicleWithRealHistory(v, allFreights)
    );
    const routes = [...state.routes].sort((a, b) =>
      b.updatedAtIso.localeCompare(a.updatedAtIso)
    );

    res.json({
      ok: true,
      routes,
      availableVehicles: vehicles,
      estatisticasZeradasEmIso: state.estatisticasZeradasEmIso || null,
      estatisticasZeradasPorNome: state.estatisticasZeradasPorNome || null,
      parametrosCusto: getRouteCostParams(),
      podeGerenciarEstatisticas: canManageRoutingSettings(user),
    });
  });

  // Zerar estatísticas: os totais passam a contar rotas criadas a partir de agora (rotas não são apagadas)
  app.post('/api/logistica/rotas/zerar-estatisticas', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canManageRoutingSettings(user)) {
      res.status(403).json({ error: 'Apenas gestores de logística, Diretoria ou Administração podem zerar as estatísticas.' });
      return;
    }
    const state = getOrLoadLogisticsHubState();
    const sp = formatSaoPauloDateTime();
    state.estatisticasZeradasEmIso = new Date().toISOString();
    state.estatisticasZeradasPorNome = user.name;
    saveHubState();
    appendServerAuditLog(user.id, user.name, user.accessLevel, 'ROTEIRIZACAO_ESTATISTICAS_ZERADAS', `Zerou as estatísticas da roteirização em ${sp.formatted} (rotas anteriores mantidas no histórico).`, req.ip);
    res.json({ ok: true, estatisticasZeradasEmIso: state.estatisticasZeradasEmIso, estatisticasZeradasPorNome: user.name });
  });

  // Parâmetros de custo das estimativas (diesel, pedágio, manutenção)
  app.put('/api/logistica/rotas/parametros', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canManageRoutingSettings(user)) {
      res.status(403).json({ error: 'Apenas gestores de logística, Diretoria ou Administração podem alterar os parâmetros.' });
      return;
    }
    const b = req.body || {};
    const diesel = Math.round(Number(b.precoDieselCentavos));
    const pedagio = Math.round(Number(b.pedagioCentavosPorKmEixo));
    const manut = Math.round(Number(b.manutencaoCentavosPorKm));
    if (!(diesel >= 100 && diesel <= 3000) || !(pedagio >= 0 && pedagio <= 200) || !(manut >= 0 && manut <= 1000)) {
      res.status(400).json({ error: 'Valores inválidos: diesel entre R$ 1,00 e R$ 30,00; pedágio até R$ 2,00/km por eixo; manutenção até R$ 10,00/km.' });
      return;
    }
    const state = getOrLoadLogisticsHubState();
    const before = getRouteCostParams();
    state.parametrosCusto = { precoDieselCentavos: diesel, pedagioCentavosPorKmEixo: pedagio, manutencaoCentavosPorKm: manut };
    saveHubState();
    const fmt = (c: number) => (c / 100).toFixed(2).replace('.', ',');
    appendServerAuditLog(user.id, user.name, user.accessLevel, 'ROTEIRIZACAO_PARAMETROS_CUSTO', `Parâmetros de custo: diesel R$ ${fmt(before.precoDieselCentavos)}→${fmt(diesel)}/L; pedágio R$ ${fmt(before.pedagioCentavosPorKmEixo)}→${fmt(pedagio)}/km/eixo; manutenção R$ ${fmt(before.manutencaoCentavosPorKm)}→${fmt(manut)}/km.`, req.ip);
    res.json({ ok: true, parametrosCusto: getRouteCostParams() });
  });

  // Remove os veículos de exemplo (criados automaticamente em versões anteriores)
  app.delete('/api/logistica/frota-exemplos', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canManageRoutingSettings(user) && !canAccessFrotaRodovar(user)) {
      res.status(403).json({ error: 'Sem permissão para remover veículos de exemplo.' });
      return;
    }
    const state = getOrLoadLogisticsHubState();
    const removed = state.fleetVehicles.filter((v) => v.exemplo);
    state.fleetVehicles = state.fleetVehicles.filter((v) => !v.exemplo);
    saveHubState();
    if (removed.length > 0) {
      appendServerAuditLog(user.id, user.name, user.accessLevel, 'FROTA_EXEMPLOS_REMOVIDOS', `Removeu ${removed.length} veículo(s) de exemplo da frota: ${removed.map((v) => v.placa).join(', ')}.`, req.ip);
    }
    res.json({ ok: true, removidos: removed.map((v) => v.placa) });
  });

  // Simular ou otimizar paradas antes de salvar
  app.post('/api/logistica/rotas/calcular', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canAccessRoteirizacao(user)) {
      res.status(403).json({ error: 'Acesso negado à Roteirização.' });
      return;
    }

    const body = req.body || {};
    const state = getOrLoadLogisticsHubState();
    const rawStops: RouteStopItem[] = Array.isArray(body.paradas) ? body.paradas : [];
    if (rawStops.length < 2) {
      res.status(400).json({ error: 'Informe pelo menos 2 paradas (Origem e Destino) para calcular a rota.' });
      return;
    }

    const shouldOptimize = Boolean(body.otimizar);
    const stopsToEvaluate = shouldOptimize ? optimizeRouteStopSequence(rawStops) : rawStops;

    const evaluated = evaluateIntelligentRoute({
      routeId: body.routeId,
      dataOperacaoIso: String(body.dataOperacaoIso || formatSaoPauloDateTime().dateOnlyIso).slice(0, 10),
      horarioSaidaPrevisto: String(body.horarioSaidaPrevisto || '07:00').slice(0, 5),
      modalidadeExecucao: (body.modalidadeExecucao || 'FROTA_PROPRIA') as FreightExecutionModality,
      veiculoFrotaId: body.veiculoFrotaId,
      placaVeiculo: String(body.placaVeiculo || '').toUpperCase(),
      modeloVeiculo: String(body.modeloVeiculo || 'Caminhão'),
      tipoCarroceria: String(body.tipoCarroceria || 'Sider'),
      capacidadeMaxKg: Math.max(0, Number(body.capacidadeMaxKg) || 14500),
      capacidadeMaxM3: Math.max(0, Number(body.capacidadeMaxM3) || 60),
      alturaVeiculoMetros: Math.max(1.8, Number(body.alturaVeiculoMetros) || 3.85),
      eixosVeiculo: Math.max(2, Number(body.eixosVeiculo) || 3),
      motoristaNome: String(body.motoristaNome || ''),
      paradas: stopsToEvaluate,
      pesoTotalCargaKg: Math.max(0, Number(body.pesoTotalCargaKg) || 0),
      volumesTotais: Math.max(0, Number(body.volumesTotais) || 0),
      volumeTotalM3: Math.max(0, Number(body.volumeTotalM3) || 0),
      allFleetVehicles: state.fleetVehicles,
      allExistingRoutes: state.routes,
    });

    res.json({
      ok: true,
      otimizada: shouldOptimize,
      ...evaluated,
    });
  });

  // --------------------------------------------------------------------------
  // 8. ROTEIRIZAÇÃO INTELIGENTE — CRIAR / SALVAR ROTA
  // --------------------------------------------------------------------------
  app.post('/api/logistica/rotas', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canAccessRoteirizacao(user)) {
      res.status(403).json({ error: 'Sem permissão para criar rotas.' });
      return;
    }

    const body = req.body || {};
    const state = getOrLoadLogisticsHubState();
    const rawStops: RouteStopItem[] = Array.isArray(body.paradas) ? body.paradas : [];
    if (rawStops.length < 2) {
      res.status(400).json({ error: 'A rota precisa ter ao menos o ponto de origem e o destino final.' });
      return;
    }

    const placaVeiculo = normalizePlate(body.placaVeiculo);
    if (!placaVeiculo || placaVeiculo.length < 6) {
      res.status(400).json({ error: 'Selecione um veículo ou informe a placa para criar a rota.' });
      return;
    }

    const shouldOptimize = Boolean(body.otimizar);
    const stopsToUse = shouldOptimize ? optimizeRouteStopSequence(rawStops) : rawStops;

    const fretesIds: string[] = Array.isArray(body.fretesVinculadosIds)
      ? body.fretesVinculadosIds.map(String)
      : [];
    const linkedFreights = fretesIds
      .map((fid) => getFreightById(fid))
      .filter((f): f is UnifiedFreightRecord => Boolean(f));

    const pesoFromFreights = linkedFreights.reduce((acc, f) => acc + (Number(f.pesoKg) || 0), 0);
    const volumesFromFreights = linkedFreights.reduce((acc, f) => acc + (Number(f.volumes) || 0), 0);
    const pesoTotalCargaKg = Math.max(
      pesoFromFreights,
      Number(body.pesoTotalCargaKg) || 0,
      stopsToUse.reduce((acc, s) => acc + (Number(s.pesoKg) || 0), 0)
    );
    const volumesTotais = Math.max(
      volumesFromFreights,
      Number(body.volumesTotais) || 0,
      stopsToUse.reduce((acc, s) => acc + (Number(s.volumes) || 0), 0)
    );

    const fleetVehicle = state.fleetVehicles.find(
      (v) => v.id === body.veiculoFrotaId || normalizePlate(v.placa) === placaVeiculo
    );

    const sp = formatSaoPauloDateTime();
    const evaluated = evaluateIntelligentRoute({
      dataOperacaoIso: String(body.dataOperacaoIso || sp.dateOnlyIso).slice(0, 10),
      horarioSaidaPrevisto: String(body.horarioSaidaPrevisto || '07:00').slice(0, 5),
      modalidadeExecucao: (body.modalidadeExecucao ||
        (fleetVehicle ? 'FROTA_PROPRIA' : 'TRANSPORTADOR_TERCEIRIZADO')) as FreightExecutionModality,
      veiculoFrotaId: fleetVehicle?.id || body.veiculoFrotaId,
      placaVeiculo,
      modeloVeiculo: String(body.modeloVeiculo || fleetVehicle?.modelo || 'Caminhão Rodoviário'),
      tipoCarroceria: String(body.tipoCarroceria || fleetVehicle?.tipoCarroceria || 'Sider'),
      capacidadeMaxKg: Math.max(500, Number(body.capacidadeMaxKg || fleetVehicle?.capacidadeKg || 14500)),
      capacidadeMaxM3: Math.max(1, Number(body.capacidadeMaxM3 || fleetVehicle?.capacidadeVolumeM3 || 62)),
      alturaVeiculoMetros: Math.max(1.8, Number(body.alturaVeiculoMetros || fleetVehicle?.alturaMetros || 3.9)),
      eixosVeiculo: Math.max(2, Number(body.eixosVeiculo || fleetVehicle?.eixos || 3)),
      motoristaNome: String(
        body.motoristaNome || fleetVehicle?.motoristaResponsavelNome || 'Motorista Escalado'
      ).trim(),
      paradas: stopsToUse,
      pesoTotalCargaKg,
      volumesTotais,
      volumeTotalM3: Math.max(0, Number(body.volumeTotalM3) || Math.round(pesoTotalCargaKg / 280)),
      allFleetVehicles: state.fleetVehicles,
      allExistingRoutes: state.routes,
    });

    const requestedStatus: RouteStatus = ['RASCUNHO', 'OTIMIZADA', 'PUBLICADA', 'EM_EXECUCAO'].includes(
      body.status
    )
      ? body.status
      : shouldOptimize
      ? 'OTIMIZADA'
      : 'RASCUNHO';

    // Se tentar PUBLICAR ou ENVIAR PARA EXECUÇÃO com conflitos bloqueantes, impede a operação
    const blockingAlerts = evaluated.alertasConflito.filter((a) => a.severidade === 'BLOQUEIO');
    if (
      (requestedStatus === 'PUBLICADA' || requestedStatus === 'EM_EXECUCAO') &&
      blockingAlerts.length > 0
    ) {
      res.status(409).json({
        error: `Não é possível publicar/executar a rota com conflitos impeditivos: ${blockingAlerts
          .map((a) => a.titulo)
          .join('; ')}.`,
        code: 'ROUTE_BLOCKING_CONFLICTS',
        alertasConflito: evaluated.alertasConflito,
      });
      return;
    }

    const seq = state.nextRouteSequence++;
    const protocol = `ROTA-RDV-${String(seq).padStart(3, '0')}`;
    const firstCity = evaluated.paradasCalculadas[0]?.cidadeUf || 'Origem';
    const lastCity =
      evaluated.paradasCalculadas[evaluated.paradasCalculadas.length - 1]?.cidadeUf || 'Destino';

    const newRoute: IntelligentRouteRecord = {
      id: `rota-rdv-${seq}-${Date.now().toString(36)}`,
      protocol,
      titulo:
        String(body.titulo || '').trim() ||
        `${firstCity} → ${lastCity}${
          evaluated.paradasCalculadas.length > 2
            ? ` (+${evaluated.paradasCalculadas.length - 2} parada(s))`
            : ''
        }`,
      status: requestedStatus,
      dataOperacaoIso: String(body.dataOperacaoIso || sp.dateOnlyIso).slice(0, 10),
      horarioSaidaPrevisto: String(body.horarioSaidaPrevisto || '07:00').slice(0, 5),
      dataConclusaoPrevistaIso: evaluated.dataConclusaoPrevistaIso,
      modalidadeExecucao: (body.modalidadeExecucao ||
        (fleetVehicle ? 'FROTA_PROPRIA' : 'TRANSPORTADOR_TERCEIRIZADO')) as FreightExecutionModality,
      veiculoFrotaId: fleetVehicle?.id,
      placaVeiculo,
      modeloVeiculo: String(body.modeloVeiculo || fleetVehicle?.modelo || 'Caminhão Rodoviário'),
      tipoCarroceria: String(body.tipoCarroceria || fleetVehicle?.tipoCarroceria || 'Sider'),
      capacidadeMaxKg: Math.max(500, Number(body.capacidadeMaxKg || fleetVehicle?.capacidadeKg || 14500)),
      capacidadeMaxM3: Math.max(1, Number(body.capacidadeMaxM3 || fleetVehicle?.capacidadeVolumeM3 || 62)),
      alturaVeiculoMetros: Math.max(1.8, Number(body.alturaVeiculoMetros || fleetVehicle?.alturaMetros || 3.9)),
      eixosVeiculo: Math.max(2, Number(body.eixosVeiculo || fleetVehicle?.eixos || 3)),
      motoristaNome: String(
        body.motoristaNome || fleetVehicle?.motoristaResponsavelNome || 'Motorista Escalado'
      ).trim(),
      motoristaCpf:
        String(body.motoristaCpf || fleetVehicle?.motoristaResponsavelCpf || '').trim() || undefined,
      motoristaTelefone:
        String(body.motoristaTelefone || fleetVehicle?.motoristaResponsavelTelefone || '').trim() ||
        undefined,
      fretesVinculadosIds: linkedFreights.map((f) => f.id),
      fretesVinculadosProtocols: linkedFreights.map((f) => f.protocol),
      autorizacaoColetaId: body.autorizacaoColetaId ? String(body.autorizacaoColetaId) : undefined,
      paradas: evaluated.paradasCalculadas,
      pesoTotalCargaKg,
      volumesTotais,
      volumeTotalM3: Math.max(0, Number(body.volumeTotalM3) || Math.round(pesoTotalCargaKg / 280)),
      distanciaTotalKm: evaluated.distanciaTotalKm,
      tempoEstimadoMinutos: evaluated.tempoEstimadoMinutos,
      combustivelEstimadoLitros: evaluated.combustivelEstimadoLitros,
      custoCombustivelEstimadoCentavos: evaluated.custoCombustivelEstimadoCentavos,
      custoPedagioEstimadoCentavos: evaluated.custoPedagioEstimadoCentavos,
      custoOperacionalTotalEstimadoCentavos: evaluated.custoOperacionalTotalEstimadoCentavos,
      provedorRoteirizacao: 'OSRM_OPENSTREETMAP_TRUCK_VALIDATED',
      validacaoRestricaoCaminhaoOk: evaluated.validacaoRestricaoCaminhaoOk,
      observacoesRota: String(body.observacoesRota || '').trim().slice(0, 600) || undefined,
      operacaoMunk: sanitizeMunkOperation(body.operacaoMunk, undefined, user.name),
      equipeApoio: sanitizeEquipeApoio(body.equipeApoio),
      alertasConflito: evaluated.alertasConflito,
      reprogramacoes: [],
      linkNavegacaoGoogleMaps: evaluated.linkNavegacaoGoogleMaps,
      linkNavegacaoOpenStreetMap: evaluated.linkNavegacaoOpenStreetMap,
      criadoPorId: user.id,
      criadoPorNome: user.name,
      createdAtIso: sp.iso,
      createdAtFormatted: sp.formatted,
      updatedAtIso: sp.iso,
      updatedAtFormatted: sp.formatted,
    };

    state.routes.unshift(newRoute);

    if (fleetVehicle && (requestedStatus === 'PUBLICADA' || requestedStatus === 'EM_EXECUCAO')) {
      fleetVehicle.statusOperacional =
        requestedStatus === 'EM_EXECUCAO' ? 'EM_TRANSITO' : 'RESERVADO';
      fleetVehicle.rotaAtivaId = newRoute.id;
      fleetVehicle.updatedAtIso = sp.iso;
      fleetVehicle.updatedAtFormatted = sp.formatted;
    }

    if (newRoute.autorizacaoColetaId) {
      const auth = state.collectionAuthorizations.find((a) => a.id === newRoute.autorizacaoColetaId);
      if (auth) {
        auth.rotaVinculadaId = newRoute.id;
        auth.rotaVinculadaProtocol = newRoute.protocol;
      }
    }

    saveHubState();

    // Sincronizar fretes vinculados com a rota criada
    for (const f of linkedFreights) {
      f.rotaVinculadaId = newRoute.id;
      f.rotaVinculadaProtocol = newRoute.protocol;
      if (!f.placaVeiculo) f.placaVeiculo = newRoute.placaVeiculo;
      if (!f.motoristaNome) f.motoristaNome = newRoute.motoristaNome;
      if (fleetVehicle) {
        f.modalidadeExecucao = 'FROTA_PROPRIA';
        f.veiculoFrotaId = fleetVehicle.id;
        if (!f.custosFrotaPropria) {
          f.custosFrotaPropria = {
            combustivelCentavos: newRoute.custoCombustivelEstimadoCentavos,
            pedagioCentavos: newRoute.custoPedagioEstimadoCentavos,
            despesasOperacionaisCentavos:
              newRoute.custoOperacionalTotalEstimadoCentavos -
              newRoute.custoCombustivelEstimadoCentavos -
              newRoute.custoPedagioEstimadoCentavos,
            kmPercorridos: newRoute.distanciaTotalKm,
            custoEstimadoCentavos: newRoute.custoOperacionalTotalEstimadoCentavos,
            custoRealizadoCentavos: 0,
            atualizadoEm: sp.formatted,
            atualizadoPorId: user.id,
            atualizadoPorNome: user.name,
          };
        }
      }
      saveFreight(f, {
        actorId: user.id,
        actorName: user.name,
        actorSector: 'Roteirização',
        eventType: 'VINCULO_ROTA',
        summary: `Frete vinculado à Rota Inteligente ${newRoute.protocol} (${newRoute.titulo} • ${newRoute.distanciaTotalKm} km).`,
      });
    }

    appendServerAuditLog(
      user.id,
      user.name,
      user.accessLevel,
      'CRIACAO_ROTA_INTELIGENTE',
      `Criou rota ${newRoute.protocol} (${newRoute.titulo}) com veículo ${newRoute.placaVeiculo} (${newRoute.distanciaTotalKm} km).`,
      req.ip
    );

    res.status(201).json({ ok: true, route: newRoute });
  });

  // --------------------------------------------------------------------------
  // 9. ROTEIRIZAÇÃO INTELIGENTE — ATUALIZAR, OTIMIZAR, ENVIAR PARA EXECUÇÃO E REPROGRAMAR
  // --------------------------------------------------------------------------
  app.put('/api/logistica/rotas/:routeId', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canAccessRoteirizacao(user)) {
      res.status(403).json({ error: 'Sem permissão para editar rotas.' });
      return;
    }

    const state = getOrLoadLogisticsHubState();
    const route = state.routes.find((r) => r.id === req.params.routeId);
    if (!route) {
      res.status(404).json({ error: 'Rota não encontrada.' });
      return;
    }

    const body = req.body || {};
    const sp = formatSaoPauloDateTime();

    // Se houve reprogramação de data, exigir justificativa e gravar histórico
    if (
      body.dataOperacaoIso &&
      String(body.dataOperacaoIso).slice(0, 10) !== route.dataOperacaoIso
    ) {
      const novaData = String(body.dataOperacaoIso).slice(0, 10);
      const justificativa = String(body.justificativaReprogramacao || body.reason || '').trim();
      if (justificativa.length < 3) {
        res.status(400).json({
          error: 'Informe a justificativa obrigatória para reprogramar a data da rota.',
          code: 'RESCHEDULE_REASON_REQUIRED',
        });
        return;
      }
      const entry: RouteRescheduleHistoryEntry = {
        id: `reprog-${Date.now()}`,
        timestampIso: sp.iso,
        timestampFormatted: sp.formatted,
        actorId: user.id,
        actorName: user.name,
        dataAnteriorIso: route.dataOperacaoIso,
        dataNovaIso: novaData,
        justificativa,
      };
      route.reprogramacoes.unshift(entry);
      route.dataOperacaoIso = novaData;
    }

    if (body.titulo !== undefined && String(body.titulo).trim()) {
      route.titulo = String(body.titulo).trim().slice(0, 160);
    }
    if (body.horarioSaidaPrevisto !== undefined) {
      route.horarioSaidaPrevisto = String(body.horarioSaidaPrevisto).slice(0, 5);
    }
    if (body.placaVeiculo !== undefined && normalizePlate(body.placaVeiculo).length >= 6) {
      route.placaVeiculo = normalizePlate(body.placaVeiculo);
    }
    if (body.veiculoFrotaId !== undefined) {
      route.veiculoFrotaId = body.veiculoFrotaId || undefined;
    }
    if (body.motoristaNome !== undefined && String(body.motoristaNome).trim()) {
      route.motoristaNome = String(body.motoristaNome).trim();
    }
    if (body.capacidadeMaxKg !== undefined) {
      route.capacidadeMaxKg = Math.max(500, Number(body.capacidadeMaxKg) || route.capacidadeMaxKg);
    }
    if (body.alturaVeiculoMetros !== undefined) {
      route.alturaVeiculoMetros = Math.max(1.8, Number(body.alturaVeiculoMetros) || route.alturaVeiculoMetros);
    }
    if (body.observacoesRota !== undefined) {
      route.observacoesRota = String(body.observacoesRota).trim().slice(0, 600) || undefined;
    }
    if (body.operacaoMunk !== undefined) {
      route.operacaoMunk = sanitizeMunkOperation(body.operacaoMunk, route.operacaoMunk, user.name);
    }
    if (body.equipeApoio !== undefined) {
      route.equipeApoio = sanitizeEquipeApoio(body.equipeApoio);
    }

    const rawStops: RouteStopItem[] = Array.isArray(body.paradas) ? body.paradas : route.paradas;
    const shouldOptimize = Boolean(body.otimizar);
    const stopsToUse = shouldOptimize ? optimizeRouteStopSequence(rawStops) : rawStops;

    if (Array.isArray(body.fretesVinculadosIds)) {
      const linked = body.fretesVinculadosIds
        .map((fid: string) => getFreightById(String(fid)))
        .filter((f: UnifiedFreightRecord | undefined): f is UnifiedFreightRecord => Boolean(f));
      route.fretesVinculadosIds = linked.map((f) => f.id);
      route.fretesVinculadosProtocols = linked.map((f) => f.protocol);
      const pesoFromFreights = linked.reduce((acc, f) => acc + (Number(f.pesoKg) || 0), 0);
      if (pesoFromFreights > 0 && body.pesoTotalCargaKg === undefined) {
        route.pesoTotalCargaKg = pesoFromFreights;
      }
    }
    if (body.pesoTotalCargaKg !== undefined) {
      route.pesoTotalCargaKg = Math.max(0, Number(body.pesoTotalCargaKg) || 0);
    }

    const evaluated = evaluateIntelligentRoute({
      routeId: route.id,
      dataOperacaoIso: route.dataOperacaoIso,
      horarioSaidaPrevisto: route.horarioSaidaPrevisto,
      modalidadeExecucao: route.modalidadeExecucao,
      veiculoFrotaId: route.veiculoFrotaId,
      placaVeiculo: route.placaVeiculo,
      modeloVeiculo: route.modeloVeiculo,
      tipoCarroceria: route.tipoCarroceria,
      capacidadeMaxKg: route.capacidadeMaxKg,
      capacidadeMaxM3: route.capacidadeMaxM3,
      alturaVeiculoMetros: route.alturaVeiculoMetros,
      eixosVeiculo: route.eixosVeiculo,
      motoristaNome: route.motoristaNome,
      paradas: stopsToUse,
      pesoTotalCargaKg: route.pesoTotalCargaKg,
      volumesTotais: route.volumesTotais,
      volumeTotalM3: route.volumeTotalM3,
      allFleetVehicles: state.fleetVehicles,
      allExistingRoutes: state.routes,
    });

    const nextStatus: RouteStatus = body.status || (shouldOptimize ? 'OTIMIZADA' : route.status);
    const blocking = evaluated.alertasConflito.filter((a) => a.severidade === 'BLOQUEIO');
    if ((nextStatus === 'PUBLICADA' || nextStatus === 'EM_EXECUCAO') && blocking.length > 0) {
      res.status(409).json({
        error: `Não é possível enviar a rota para execução com conflitos bloqueantes: ${blocking
          .map((a) => a.titulo)
          .join('; ')}.`,
        code: 'ROUTE_BLOCKING_CONFLICTS',
        alertasConflito: evaluated.alertasConflito,
      });
      return;
    }

    route.paradas = evaluated.paradasCalculadas;
    route.distanciaTotalKm = evaluated.distanciaTotalKm;
    route.tempoEstimadoMinutos = evaluated.tempoEstimadoMinutos;
    route.dataConclusaoPrevistaIso = evaluated.dataConclusaoPrevistaIso;
    route.combustivelEstimadoLitros = evaluated.combustivelEstimadoLitros;
    route.custoCombustivelEstimadoCentavos = evaluated.custoCombustivelEstimadoCentavos;
    route.custoPedagioEstimadoCentavos = evaluated.custoPedagioEstimadoCentavos;
    route.custoOperacionalTotalEstimadoCentavos = evaluated.custoOperacionalTotalEstimadoCentavos;
    route.alertasConflito = evaluated.alertasConflito;
    route.validacaoRestricaoCaminhaoOk = evaluated.validacaoRestricaoCaminhaoOk;
    route.linkNavegacaoGoogleMaps = evaluated.linkNavegacaoGoogleMaps;
    route.linkNavegacaoOpenStreetMap = evaluated.linkNavegacaoOpenStreetMap;
    route.status = nextStatus;
    route.updatedAtIso = sp.iso;
    route.updatedAtFormatted = sp.formatted;

    const fleetVehicle = state.fleetVehicles.find(
      (v) => v.id === route.veiculoFrotaId || normalizePlate(v.placa) === normalizePlate(route.placaVeiculo)
    );
    if (fleetVehicle) {
      if (nextStatus === 'EM_EXECUCAO') {
        fleetVehicle.statusOperacional = 'EM_TRANSITO';
        fleetVehicle.rotaAtivaId = route.id;
      } else if (nextStatus === 'PUBLICADA') {
        fleetVehicle.statusOperacional = 'RESERVADO';
        fleetVehicle.rotaAtivaId = route.id;
      } else if (nextStatus === 'CONCLUIDA' || nextStatus === 'CANCELADA') {
        if (fleetVehicle.rotaAtivaId === route.id) {
          fleetVehicle.statusOperacional = 'DISPONIVEL';
          fleetVehicle.rotaAtivaId = undefined;
        }
      }
      fleetVehicle.updatedAtIso = sp.iso;
      fleetVehicle.updatedAtFormatted = sp.formatted;
    }

    saveHubState();

    appendServerAuditLog(
      user.id,
      user.name,
      user.accessLevel,
      `ROTA_${nextStatus}`,
      `Atualizou rota ${route.protocol} para a situação ${nextStatus} (${route.distanciaTotalKm} km).`,
      req.ip
    );

    res.json({ ok: true, route });
  });

  app.delete('/api/logistica/rotas/:routeId', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canAccessRoteirizacao(user)) {
      res.status(403).json({ error: 'Sem permissão para excluir rotas.' });
      return;
    }

    const state = getOrLoadLogisticsHubState();
    const index = state.routes.findIndex((r) => r.id === req.params.routeId);
    if (index < 0) {
      res.status(404).json({ error: 'Rota não encontrada.' });
      return;
    }

    const route = state.routes[index];
    const sp = formatSaoPauloDateTime();

    const fleetVehicle = state.fleetVehicles.find(
      (v) => v.id === route.veiculoFrotaId || v.rotaAtivaId === route.id
    );
    if (fleetVehicle && fleetVehicle.rotaAtivaId === route.id) {
      fleetVehicle.rotaAtivaId = undefined;
      if (!fleetVehicle.autorizacaoAtivaId && ['RESERVADO', 'EM_TRANSITO'].includes(fleetVehicle.statusOperacional)) {
        fleetVehicle.statusOperacional = 'DISPONIVEL';
      }
      fleetVehicle.updatedAtIso = sp.iso;
      fleetVehicle.updatedAtFormatted = sp.formatted;
    }

    for (const auth of state.collectionAuthorizations) {
      if (auth.rotaVinculadaId === route.id) {
        auth.rotaVinculadaId = undefined;
        auth.rotaVinculadaProtocol = undefined;
      }
    }

    if (Array.isArray(route.fretesVinculadosIds)) {
      for (const fid of route.fretesVinculadosIds) {
        const linkedFreight = getFreightById(fid);
        if (linkedFreight && linkedFreight.rotaVinculadaId === route.id) {
          linkedFreight.rotaVinculadaId = undefined;
          linkedFreight.rotaVinculadaProtocol = undefined;
          saveFreight(linkedFreight, {
            actorId: user.id,
            actorName: user.name,
            actorSector: 'Roteirização',
            eventType: 'VINCULO_ROTA',
            summary: `Vínculo com Rota ${route.protocol} removido após exclusão da rota por ${user.name}.`,
          });
        }
      }
    }

    state.routes.splice(index, 1);
    saveHubState();

    appendServerAuditLog(
      user.id,
      user.name,
      user.accessLevel,
      'EXCLUSAO_ROTA_INTELIGENTE',
      `Excluiu rota ${route.protocol} (${route.titulo}).`,
      req.ip
    );

    res.json({ ok: true, deletedId: route.id, protocol: route.protocol });
  });
}
