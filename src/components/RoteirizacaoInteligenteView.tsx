import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Calendar,
  Construction,
  CheckCircle2,
  Clock,
  Compass,
  ExternalLink,
  Fuel,
  Layers,
  MapPin,
  Navigation,
  Package,
  Play,
  Plus,
  RefreshCw,
  Route as RouteIcon,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  Truck,
  X,
  CloudSun,
} from 'lucide-react';
import type {
  CollectionAuthorizationRecord,
  Employee,
  FreightExecutionModality,
  IntelligentRouteRecord,
  RodovarFleetVehicle,
  RouteConflictAlert,
  RouteStopItem,
  RouteStopType,
  UnifiedFreightRecord,
} from '../types';
import {
  apiCalculateIntelligentRoute,
  apiCreateIntelligentRoute,
  apiDeleteIntelligentRoute,
  apiFetchFreightsList,
  apiFetchIntelligentRoutes,
  apiUpdateIntelligentRoute,
  apiResetRoutingStats,
  apiUpdateRoutingCostParams,
  apiRemoveExampleFleetVehicles,
} from '../lib/serverApi';
import { FleetVehicleThumb } from './FleetVehicleThumb';
import { EMPTY_MUNK, RouteMunkPanel, munkFromRoute, munkToPayload, type MunkDraft } from './RouteMunkPanel';
import { EMPTY_FREIGHT_EXTRAS, EquipeApoioEditor } from './comercial/FreightExtrasSection';
import { brl, totalEquipeApoio } from '../lib/freightExtras';
import type { EquipeApoio } from '../types';
import { RouteWeatherModal } from './RouteWeatherModal';
import {
  FLEET_STATUS_META,
  ROUTE_STATUS_META,
  formatIsoDateBr,
  routeDaysLate,
} from '../lib/freightClassificationLabels';
import { formatBRLFromCentavos } from '../lib/expeditionValidation';

interface RoteirizacaoInteligenteViewProps {
  currentUser: Employee;
  prefillAuthorization?: CollectionAuthorizationRecord | null;
  onConsumePrefill?: () => void;
}

function formatDurationMinutes(totalMin: number): string {
  const safe = Math.max(0, Math.round(totalMin));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h <= 0) return `${m} min`;
  return `${h}h ${String(m).padStart(2, '0')}min`;
}

/**
 * Mapa Interativo OpenStreetMap (carregado sob demanda apenas nesta tela)
 * Exibe os tiles reais do OpenStreetMap centralizados na rota selecionada + marcadores numerados das paradas e traçado rodoviário.
 */
const OpenStreetMapRouteCanvas: React.FC<{
  stops: RouteStopItem[];
  googleMapsUrl?: string;
  osmUrl?: string;
}> = ({ stops, googleMapsUrl, osmUrl }) => {
  const validStops = stops.filter(
    (s) => Number.isFinite(s.latitude) && Number.isFinite(s.longitude)
  );

  // Bounding box para iframe OpenStreetMap + projeção SVG das paradas
  const bounds = useMemo(() => {
    if (validStops.length === 0) {
      return { minLat: -14.5, maxLat: -11.5, minLng: -40.5, maxLng: -37.0 };
    }
    const lats = validStops.map((s) => s.latitude);
    const lngs = validStops.map((s) => s.longitude);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const padLat = Math.max(0.35, (maxLat - minLat) * 0.25);
    const padLng = Math.max(0.35, (maxLng - minLng) * 0.25);
    return {
      minLat: minLat - padLat,
      maxLat: maxLat + padLat,
      minLng: minLng - padLng,
      maxLng: maxLng + padLng,
    };
  }, [validStops]);

  const osmEmbedSrc = useMemo(() => {
    const first = validStops[0];
    const marker = first ? `&marker=${first.latitude}%2C${first.longitude}` : '';
    return `https://www.openstreetmap.org/export/embed.html?bbox=${bounds.minLng.toFixed(4)}%2C${bounds.minLat.toFixed(4)}%2C${bounds.maxLng.toFixed(4)}%2C${bounds.maxLat.toFixed(4)}&layer=mapnik${marker}`;
  }, [bounds, validStops]);

  // Projeção simples para o diagrama tático interativo das paradas sobre o corredor rodoviário
  const projectedStops = useMemo(() => {
    const latSpan = Math.max(0.1, bounds.maxLat - bounds.minLat);
    const lngSpan = Math.max(0.1, bounds.maxLng - bounds.minLng);
    return validStops.map((s) => ({
      ...s,
      xPct: Math.min(92, Math.max(8, ((s.longitude - bounds.minLng) / lngSpan) * 84 + 8)),
      yPct: Math.min(88, Math.max(12, ((bounds.maxLat - s.latitude) / latSpan) * 76 + 12)),
    }));
  }, [validStops, bounds]);

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden shadow-sm">
      <div className="px-4 py-2.5 bg-zinc-950 text-white flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-bold">
          <Compass className="w-4 h-4 text-amber-400" />
          Mapa Rodoviário OpenStreetMap (Perfil Caminhão Validado)
        </div>
        <div className="flex items-center gap-2">
          {googleMapsUrl && (
            <a
              href={googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-amber-400 font-semibold flex items-center gap-1"
            >
              <Navigation className="w-3 h-3" />
              Google Maps
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          {osmUrl && (
            <a
              href={osmUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-semibold flex items-center gap-1"
            >
              OpenStreetMap
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      </div>

      {/* Área do Mapa OSM Real */}
      <div className="relative h-72 w-full bg-zinc-100">
        <iframe
          title="Mapa OpenStreetMap Rodovar Roteirização"
          src={osmEmbedSrc}
          className="w-full h-full border-0"
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />

        {/* Overlay leve do traçado sequencial das paradas no canto inferior esquerdo */}
        {projectedStops.length > 0 && (
          <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:max-w-md bg-zinc-950/90 backdrop-blur-xs text-white rounded-xl p-2.5 border border-zinc-700 shadow-lg">
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400 mb-1 flex items-center gap-1">
              <RouteIcon className="w-3 h-3" />
              Sequência de Paradas ({projectedStops.length})
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {projectedStops.map((s, idx) => (
                <React.Fragment key={s.id}>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700">
                    <span className="w-4 h-4 rounded-full bg-amber-400 text-zinc-950 font-extrabold text-[10px] inline-flex items-center justify-center">
                      {s.ordem}
                    </span>
                    <span className="font-semibold truncate max-w-[120px]">{s.cidadeUf}</span>
                  </span>
                  {idx < projectedStops.length - 1 && (
                    <span className="text-zinc-400 font-bold">→</span>
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="px-4 py-2 bg-zinc-50 border-t border-zinc-200 text-[11px] text-zinc-600 flex flex-wrap items-center justify-between gap-2">
        <span>
          Base cartográfica OpenStreetMap • Validação de gabarito, peso, cubagem e ZMRC aplicada pelo motor Rodovar.
        </span>
        <span className="font-semibold text-zinc-700">
          Planejamento estático e auditado (sem simulação de GPS em tempo real)
        </span>
      </div>
    </div>
  );
};

export const RoteirizacaoInteligenteView: React.FC<RoteirizacaoInteligenteViewProps> = ({
  currentUser,
  prefillAuthorization,
  onConsumePrefill,
}) => {
  const [routes, setRoutes] = useState<IntelligentRouteRecord[]>([]);
  // Estatísticas: contam rotas criadas a partir do último "Zerar estatísticas"
  const [statsSinceIso, setStatsSinceIso] = useState<string | null>(null);
  const [statsSinceBy, setStatsSinceBy] = useState<string | null>(null);
  const [canManageStats, setCanManageStats] = useState(false);
  const [confirmResetStats, setConfirmResetStats] = useState(false);
  const [costParams, setCostParams] = useState<{ precoDieselCentavos: number; pedagioCentavosPorKmEixo: number; manutencaoCentavosPorKm: number } | null>(null);
  const [paramsOpen, setParamsOpen] = useState(false);
  const [paramsDraft, setParamsDraft] = useState({ diesel: '', pedagio: '', manutencao: '' });
  const [vehicles, setVehicles] = useState<RodovarFleetVehicle[]>([]);
  const [availableFreights, setAvailableFreights] = useState<UnifiedFreightRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<'DIARIA' | 'SEMANAL' | 'POR_VEICULO'>('DIARIA');
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [weatherRouteId, setWeatherRouteId] = useState<string | null>(null);
  const [confirmDeleteRoute, setConfirmDeleteRoute] = useState<IntelligentRouteRecord | null>(null);
  const [isDraftDirty, setIsDraftDirty] = useState(false);

  // Estado do Planejador de Rota (criação ou edição)
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [titulo, setTitulo] = useState('');
  const [dataOperacaoIso, setDataOperacaoIso] = useState(new Date().toISOString().slice(0, 10));
  const [horarioSaidaPrevisto, setHorarioSaidaPrevisto] = useState('07:00');
  const [modalidadeExecucao, setModalidadeExecucao] =
    useState<FreightExecutionModality>('FROTA_PROPRIA');
  const [veiculoFrotaId, setVeiculoFrotaId] = useState('');
  const [placaVeiculo, setPlacaVeiculo] = useState('');
  const [modeloVeiculo, setModeloVeiculo] = useState('Truck Baú');
  const [tipoCarroceria, setTipoCarroceria] = useState('Baú Seco');
  const [capacidadeMaxKg, setCapacidadeMaxKg] = useState(14500);
  const [capacidadeMaxM3, setCapacidadeMaxM3] = useState(62);
  const [alturaVeiculoMetros, setAlturaVeiculoMetros] = useState(3.85);
  const [eixosVeiculo, setEixosVeiculo] = useState(3);
  const [motoristaNome, setMotoristaNome] = useState('');
  const [pesoTotalCargaKg, setPesoTotalCargaKg] = useState(4500);
  const [volumesTotais, setVolumesTotais] = useState(12);
  const [volumeTotalM3, setVolumeTotalM3] = useState(18);
  const [observacoesRota, setObservacoesRota] = useState('');
  const [munk, setMunk] = useState<MunkDraft>({ ...EMPTY_MUNK });
  const [equipe, setEquipe] = useState<EquipeApoio>({ ...EMPTY_FREIGHT_EXTRAS.equipe });
  // Editor da rota em janela própria (não desce a página)
  const [editorOpen, setEditorOpen] = useState(false);
  useEffect(() => {
    if (!editorOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"][data-route-subdialog]')) setEditorOpen(false);
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [editorOpen]);
  const equipePayload = () => (equipe.chapas > 0 || equipe.ajudantes > 0 ? equipe : null);
  const [linkedFreightIds, setLinkedFreightIds] = useState<string[]>([]);
  const [linkedAuthId, setLinkedAuthId] = useState<string | undefined>(undefined);

  const [paradas, setParadas] = useState<RouteStopItem[]>([
    {
      id: 'stop-init-1',
      ordem: 1,
      tipo: 'ORIGEM_COLETA',
      cidadeUf: 'Salvador/BA',
      endereco: 'Polo Industrial CIA Sul',
      janelaInicio: '08:00',
      janelaFim: '12:00',
      latitude: -12.9714,
      longitude: -38.5014,
    },
    {
      id: 'stop-init-2',
      ordem: 2,
      tipo: 'ENTREGA_FINAL',
      cidadeUf: 'Feira de Santana/BA',
      endereco: 'Centro de Distribuição BR-324',
      janelaInicio: '14:00',
      janelaFim: '18:00',
      latitude: -12.2664,
      longitude: -38.9663,
    },
  ]);

  // Métricas calculadas pelo servidor
  const [calcMetrics, setCalcMetrics] = useState<{
    distanciaTotalKm: number;
    tempoEstimadoMinutos: number;
    dataConclusaoPrevistaIso: string;
    combustivelEstimadoLitros: number;
    custoCombustivelEstimadoCentavos: number;
    custoPedagioEstimadoCentavos: number;
    custoOperacionalTotalEstimadoCentavos: number;
    alertasConflito: RouteConflictAlert[];
    linkNavegacaoGoogleMaps: string;
    linkNavegacaoOpenStreetMap: string;
  }>({
    distanciaTotalKm: 118,
    tempoEstimadoMinutos: 147,
    dataConclusaoPrevistaIso: new Date().toISOString().slice(0, 10),
    combustivelEstimadoLitros: 35,
    custoCombustivelEstimadoCentavos: 21525,
    custoPedagioEstimadoCentavos: 4956,
    custoOperacionalTotalEstimadoCentavos: 36511,
    alertasConflito: [],
    linkNavegacaoGoogleMaps: '',
    linkNavegacaoOpenStreetMap: '',
  });

  // Modal de Reprogramação Auditada
  const [rescheduleTarget, setRescheduleTarget] = useState<IntelligentRouteRecord | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const [routesRes, expFreightsRes, comFreightsRes] = await Promise.all([
      apiFetchIntelligentRoutes(),
      apiFetchFreightsList({ area: 'EXPEDICAO', scope: 'EQUIPE', limit: 30, omitKanban: true }).catch(() => null),
      apiFetchFreightsList({ area: 'COMERCIAL', scope: 'EQUIPE', limit: 30, omitKanban: true }).catch(() => null),
    ]);
    setLoading(false);

    if (!routesRes.ok) {
      setErrorMsg(routesRes.error || 'Erro ao carregar dados da Roteirização.');
      return;
    }
    setRoutes(routesRes.routes);
    setVehicles(routesRes.availableVehicles);
    setStatsSinceIso(routesRes.estatisticasZeradasEmIso || null);
    setStatsSinceBy(routesRes.estatisticasZeradasPorNome || null);
    setCanManageStats(Boolean(routesRes.podeGerenciarEstatisticas));
    if (routesRes.parametrosCusto) setCostParams(routesRes.parametrosCusto);

    // Selecionar automaticamente primeiro veículo disponível caso ainda não tenha placa
    setPlacaVeiculo((prev) => {
      if (prev) return prev;
      const firstAvail = routesRes.availableVehicles.find((v) => v.statusOperacional === 'DISPONIVEL' && !v.exemplo);
      if (firstAvail) {
        setVeiculoFrotaId(firstAvail.id);
        setModeloVeiculo(firstAvail.modelo);
        setTipoCarroceria(firstAvail.tipoCarroceria);
        setCapacidadeMaxKg(firstAvail.capacidadeKg);
        setCapacidadeMaxM3(firstAvail.capacidadeVolumeM3);
        setAlturaVeiculoMetros(firstAvail.alturaMetros);
        setEixosVeiculo(firstAvail.eixos);
        setMotoristaNome(firstAvail.motoristaResponsavelNome);
        return firstAvail.placa;
      }
      return prev;
    });

    // Unir fretes ativos elegíveis para vincular na rota (sem duplicatas)
    const map = new Map<string, UnifiedFreightRecord>();
    for (const src of [expFreightsRes, comFreightsRes]) {
      if (src && src.ok && Array.isArray(src.items)) {
        for (const f of src.items) {
          if (f.situacaoComercial !== 'CANCELADO' && f.situacaoOperacional !== 'CONCLUIDO') {
            map.set(f.id, f);
          }
        }
      }
    }
    setAvailableFreights(Array.from(map.values()));
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Pré-preencher a partir de uma Autorização de Coleta aprovada
  useEffect(() => {
    if (!prefillAuthorization) return;
    setEditingRouteId(null);
    setLinkedAuthId(prefillAuthorization.id);
    setTitulo(`Coleta ${prefillAuthorization.protocol} — ${prefillAuthorization.cliente}`);
    setDataOperacaoIso(prefillAuthorization.dataColetaIso);
    setHorarioSaidaPrevisto(prefillAuthorization.horarioColeta || '08:00');
    setModalidadeExecucao('FROTA_PROPRIA');
    setVeiculoFrotaId(prefillAuthorization.veiculoFrotaId);
    setPlacaVeiculo(prefillAuthorization.veiculoPlaca);
    setModeloVeiculo(prefillAuthorization.veiculoModelo);
    setMotoristaNome(prefillAuthorization.motoristaNome);
    setPesoTotalCargaKg(prefillAuthorization.pesoKg);
    setVolumesTotais(prefillAuthorization.volumes);
    setLinkedFreightIds(
      prefillAuthorization.freteVinculadoId ? [prefillAuthorization.freteVinculadoId] : []
    );
    setParadas([
      {
        id: `stop-auth-1-${Date.now()}`,
        ordem: 1,
        tipo: 'ORIGEM_COLETA',
        cidadeUf: prefillAuthorization.origemCidadeUf,
        endereco: prefillAuthorization.enderecoColeta,
        clienteNome: prefillAuthorization.cliente,
        pesoKg: prefillAuthorization.pesoKg,
        volumes: prefillAuthorization.volumes,
        janelaInicio: prefillAuthorization.horarioColeta,
        janelaFim: '18:00',
        latitude: 0,
        longitude: 0,
      },
      {
        id: `stop-auth-2-${Date.now()}`,
        ordem: 2,
        tipo: 'ENTREGA_FINAL',
        cidadeUf: prefillAuthorization.destinoCidadeUf,
        endereco: prefillAuthorization.enderecoEntrega,
        clienteNome: prefillAuthorization.cliente,
        janelaInicio: '10:00',
        janelaFim: '18:00',
        latitude: 0,
        longitude: 0,
      },
    ]);
    setFeedbackMsg(
      `Roteirização pré-carregada com a Autorização de Coleta ${prefillAuthorization.protocol} (${prefillAuthorization.veiculoPlaca}).`
    );
    setIsDraftDirty(true);
    onConsumePrefill?.();
  }, [prefillAuthorization, onConsumePrefill]);

  const handleSelectFleetVehicle = (v: RodovarFleetVehicle) => {
    setIsDraftDirty(true);
    setModalidadeExecucao('FROTA_PROPRIA');
    setVeiculoFrotaId(v.id);
    setPlacaVeiculo(v.placa);
    setModeloVeiculo(v.modelo);
    setTipoCarroceria(v.tipoCarroceria);
    setCapacidadeMaxKg(v.capacidadeKg);
    setCapacidadeMaxM3(v.capacidadeVolumeM3);
    setAlturaVeiculoMetros(v.alturaMetros);
    setEixosVeiculo(v.eixos);
    setMotoristaNome(v.motoristaResponsavelNome);
  };

  const handleToggleFreightLink = (f: UnifiedFreightRecord) => {
    setIsDraftDirty(true);
    const already = linkedFreightIds.includes(f.id);
    if (already) {
      setLinkedFreightIds((prev) => prev.filter((id) => id !== f.id));
      setParadas((prev) => prev.filter((p) => p.freightId !== f.id));
      return;
    }
    const nextIds = [...linkedFreightIds, f.id];
    setLinkedFreightIds(nextIds);
    const nextWeight =
      (linkedFreightIds.length === 0 ? 0 : pesoTotalCargaKg) + (Number(f.pesoKg) || 0);
    const nextVolumes =
      (linkedFreightIds.length === 0 ? 0 : volumesTotais) + (Number(f.volumes) || 1);
    setPesoTotalCargaKg(nextWeight);
    setVolumesTotais(nextVolumes);

    const newStops: RouteStopItem[] = [
      {
        id: `stop-f-orig-${f.id}`,
        ordem: paradas.length + 1,
        tipo: linkedFreightIds.length === 0 ? 'ORIGEM_COLETA' : 'COLETA_ADICIONAL',
        cidadeUf: f.origemCidadeUf,
        endereco: f.enderecoColeta || f.origemCidadeUf,
        clienteNome: f.cliente,
        freightId: f.id,
        freightProtocol: f.protocol,
        janelaInicio: f.janelaColetaInicio,
        janelaFim: f.janelaColetaFim,
        pesoKg: f.pesoKg,
        volumes: f.volumes,
        latitude: 0,
        longitude: 0,
      },
      {
        id: `stop-f-dest-${f.id}`,
        ordem: paradas.length + 2,
        tipo: 'ENTREGA_FINAL',
        cidadeUf: f.destinoCidadeUf,
        endereco: f.enderecoEntrega || f.destinoCidadeUf,
        clienteNome: f.cliente,
        freightId: f.id,
        freightProtocol: f.protocol,
        janelaInicio: f.janelaEntregaInicio,
        janelaFim: f.janelaEntregaFim,
        latitude: 0,
        longitude: 0,
      },
    ];
    setParadas((prev) =>
      linkedFreightIds.length === 0 && prev.every((s) => s.id.startsWith('stop-init-'))
        ? newStops
        : [...prev, ...newStops]
    );
  };

  const handleAddStop = () => {
    setIsDraftDirty(true);
    setParadas((prev) => [
      ...prev,
      {
        id: `stop-${Date.now()}`,
        ordem: prev.length + 1,
        tipo: 'PARADA_INTERMEDIARIA',
        cidadeUf: 'Aracaju/SE',
        endereco: '',
        janelaInicio: '08:00',
        janelaFim: '18:00',
        latitude: 0,
        longitude: 0,
      },
    ]);
  };

  const handleMoveStop = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= paradas.length) return;
    setIsDraftDirty(true);
    const copy = [...paradas];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    setParadas(copy.map((s, i) => ({ ...s, ordem: i + 1 })));
  };

  const handleRemoveStop = (idx: number) => {
    if (paradas.length <= 2) return;
    setIsDraftDirty(true);
    setParadas((prev) => prev.filter((_, i) => i !== idx).map((s, i) => ({ ...s, ordem: i + 1 })));
  };

  const handleCalculateOrOptimize = async (otimizar: boolean) => {
    const kmAntes = calcMetrics.distanciaTotalKm || 0;
    const minAntes = calcMetrics.tempoEstimadoMinutos || 0;
    if (paradas.filter((p) => String(p.cidadeUf || p.endereco || '').trim()).length < 2) {
      setErrorMsg('Abra uma rota salva ou informe pelo menos duas paradas para otimizar.');
      setEditorOpen(true);
      return;
    }
    setEditorOpen(true);
    setIsDraftDirty(true);
    setBusy(true);
    setErrorMsg(null);
    const res = await apiCalculateIntelligentRoute({
      routeId: editingRouteId || undefined,
      dataOperacaoIso,
      horarioSaidaPrevisto,
      modalidadeExecucao,
      veiculoFrotaId: veiculoFrotaId || undefined,
      placaVeiculo,
      modeloVeiculo,
      tipoCarroceria,
      capacidadeMaxKg,
      capacidadeMaxM3,
      alturaVeiculoMetros,
      eixosVeiculo,
      motoristaNome,
      paradas,
      pesoTotalCargaKg,
      volumesTotais,
      volumeTotalM3,
      otimizar,
    });
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Falha ao calcular a rota.');
      return;
    }
    if (res.paradasCalculadas) setParadas(res.paradasCalculadas);
    setCalcMetrics({
      distanciaTotalKm: res.distanciaTotalKm || 0,
      tempoEstimadoMinutos: res.tempoEstimadoMinutos || 0,
      dataConclusaoPrevistaIso: res.dataConclusaoPrevistaIso || dataOperacaoIso,
      combustivelEstimadoLitros: res.combustivelEstimadoLitros || 0,
      custoCombustivelEstimadoCentavos: res.custoCombustivelEstimadoCentavos || 0,
      custoPedagioEstimadoCentavos: res.custoPedagioEstimadoCentavos || 0,
      custoOperacionalTotalEstimadoCentavos: res.custoOperacionalTotalEstimadoCentavos || 0,
      alertasConflito: res.alertasConflito || [],
      linkNavegacaoGoogleMaps: res.linkNavegacaoGoogleMaps || '',
      linkNavegacaoOpenStreetMap: res.linkNavegacaoOpenStreetMap || '',
    });
    setFeedbackMsg(
      otimizar
        ? kmAntes > 0 && (res.distanciaTotalKm || 0) < kmAntes
          ? `Rota otimizada! ${kmAntes} km → ${res.distanciaTotalKm} km (economia de ${Math.round((kmAntes - (res.distanciaTotalKm || 0)) * 10) / 10} km e ${formatDurationMinutes(Math.max(0, minAntes - (res.tempoEstimadoMinutos || 0)))}). Salve para manter a nova ordem.`
          : kmAntes > 0
          ? `A ordem atual já é a melhor: ${res.distanciaTotalKm} km (${formatDurationMinutes(res.tempoEstimadoMinutos || 0)}).`
          : `Rota otimizada! Distância estimada: ${res.distanciaTotalKm} km (${formatDurationMinutes(res.tempoEstimadoMinutos || 0)}).`
        : `Cálculo atualizado: ${res.distanciaTotalKm} km • ${formatDurationMinutes(res.tempoEstimadoMinutos || 0)}.`
    );
  };

  const handleSaveRoute = async (targetStatus: 'RASCUNHO' | 'PUBLICADA' | 'EM_EXECUCAO') => {
    setBusy(true);
    setErrorMsg(null);
    if (editingRouteId) {
      const res = await apiUpdateIntelligentRoute(editingRouteId, {
        titulo: titulo || undefined,
        status: targetStatus,
        horarioSaidaPrevisto,
        veiculoFrotaId: veiculoFrotaId || undefined,
        placaVeiculo,
        motoristaNome,
        capacidadeMaxKg,
        alturaVeiculoMetros,
        fretesVinculadosIds: linkedFreightIds,
        paradas,
        pesoTotalCargaKg,
        observacoesRota,
        operacaoMunk: munkToPayload(munk),
        equipeApoio: equipePayload(),
      });
      setBusy(false);
      if (!res.ok) {
        if (res.alertasConflito) {
          setCalcMetrics((prev) => ({ ...prev, alertasConflito: res.alertasConflito! }));
        }
        setErrorMsg(res.error || 'Erro ao atualizar rota.');
        return;
      }
      setFeedbackMsg(
        `Rota ${res.route?.protocol} atualizada (${ROUTE_STATUS_META[res.route!.status].label}).`
      );
      setIsDraftDirty(false);
      await loadData();
      return;
    }

    const res = await apiCreateIntelligentRoute({
      titulo: titulo || undefined,
      status: targetStatus,
      dataOperacaoIso,
      horarioSaidaPrevisto,
      modalidadeExecucao,
      veiculoFrotaId: veiculoFrotaId || undefined,
      placaVeiculo,
      modeloVeiculo,
      tipoCarroceria,
      capacidadeMaxKg,
      capacidadeMaxM3,
      alturaVeiculoMetros,
      eixosVeiculo,
      motoristaNome,
      fretesVinculadosIds: linkedFreightIds,
      autorizacaoColetaId: linkedAuthId,
      paradas,
      pesoTotalCargaKg,
      volumesTotais,
      volumeTotalM3,
      observacoesRota,
      operacaoMunk: munkToPayload(munk),
      equipeApoio: equipePayload(),
    });
    setBusy(false);
    if (!res.ok) {
      if (res.alertasConflito) {
        setCalcMetrics((prev) => ({ ...prev, alertasConflito: res.alertasConflito! }));
      }
      setErrorMsg(res.error || 'Não foi possível criar a rota.');
      return;
    }
    if (res.route) {
      setEditingRouteId(res.route.id);
      setSelectedRouteId(res.route.id);
      setParadas(res.route.paradas);
      setCalcMetrics({
        distanciaTotalKm: res.route.distanciaTotalKm,
        tempoEstimadoMinutos: res.route.tempoEstimadoMinutos,
        dataConclusaoPrevistaIso: res.route.dataConclusaoPrevistaIso,
        combustivelEstimadoLitros: res.route.combustivelEstimadoLitros,
        custoCombustivelEstimadoCentavos: res.route.custoCombustivelEstimadoCentavos,
        custoPedagioEstimadoCentavos: res.route.custoPedagioEstimadoCentavos,
        custoOperacionalTotalEstimadoCentavos: res.route.custoOperacionalTotalEstimadoCentavos,
        alertasConflito: res.route.alertasConflito,
        linkNavegacaoGoogleMaps: res.route.linkNavegacaoGoogleMaps,
        linkNavegacaoOpenStreetMap: res.route.linkNavegacaoOpenStreetMap,
      });
      setFeedbackMsg(
        targetStatus === 'EM_EXECUCAO'
          ? `Rota ${res.route.protocol} enviada para execução! Veículo ${res.route.placaVeiculo} atualizado na Frota.`
          : `Rota ${res.route.protocol} criada com sucesso (${ROUTE_STATUS_META[res.route.status].label}).`
      );
    }
    setIsDraftDirty(false);
    await loadData();
  };

  const handleLoadExistingRouteIntoEditor = (r: IntelligentRouteRecord) => {
    setIsDraftDirty(false);
    setEditingRouteId(r.id);
    setSelectedRouteId(r.id);
    setTitulo(r.titulo);
    setDataOperacaoIso(r.dataOperacaoIso);
    setHorarioSaidaPrevisto(r.horarioSaidaPrevisto);
    setModalidadeExecucao(r.modalidadeExecucao);
    setVeiculoFrotaId(r.veiculoFrotaId || '');
    setPlacaVeiculo(r.placaVeiculo);
    setModeloVeiculo(r.modeloVeiculo);
    setTipoCarroceria(r.tipoCarroceria);
    setCapacidadeMaxKg(r.capacidadeMaxKg);
    setCapacidadeMaxM3(r.capacidadeMaxM3);
    setAlturaVeiculoMetros(r.alturaVeiculoMetros);
    setEixosVeiculo(r.eixosVeiculo);
    setMotoristaNome(r.motoristaNome);
    setPesoTotalCargaKg(r.pesoTotalCargaKg);
    setVolumesTotais(r.volumesTotais);
    setVolumeTotalM3(r.volumeTotalM3);
    setLinkedFreightIds(r.fretesVinculadosIds || []);
    setObservacoesRota(r.observacoesRota || '');
    setMunk(munkFromRoute(r.operacaoMunk));
    setEquipe(r.equipeApoio ? { ...EMPTY_FREIGHT_EXTRAS.equipe, ...r.equipeApoio } : { ...EMPTY_FREIGHT_EXTRAS.equipe });
    setEditorOpen(true);
    setParadas(r.paradas);
    setCalcMetrics({
      distanciaTotalKm: r.distanciaTotalKm,
      tempoEstimadoMinutos: r.tempoEstimadoMinutos,
      dataConclusaoPrevistaIso: r.dataConclusaoPrevistaIso,
      combustivelEstimadoLitros: r.combustivelEstimadoLitros,
      custoCombustivelEstimadoCentavos: r.custoCombustivelEstimadoCentavos,
      custoPedagioEstimadoCentavos: r.custoPedagioEstimadoCentavos,
      custoOperacionalTotalEstimadoCentavos: r.custoOperacionalTotalEstimadoCentavos,
      alertasConflito: r.alertasConflito,
      linkNavegacaoGoogleMaps: r.linkNavegacaoGoogleMaps,
      linkNavegacaoOpenStreetMap: r.linkNavegacaoOpenStreetMap,
    });
  };

  const handleResetNewRoute = () => {
    setEditingRouteId(null);
    setSelectedRouteId(null);
    setIsDraftDirty(false);
    setTitulo('');
    setMunk({ ...EMPTY_MUNK });
    setEquipe({ ...EMPTY_FREIGHT_EXTRAS.equipe });
    setLinkedFreightIds([]);
    setLinkedAuthId(undefined);
    setObservacoesRota('');
    setCalcMetrics((prev) => ({ ...prev, alertasConflito: [] }));
  };

  const handleConfirmReschedule = async () => {
    if (!rescheduleTarget || !rescheduleDate || rescheduleReason.trim().length < 3) return;
    setBusy(true);
    setErrorMsg(null);
    const res = await apiUpdateIntelligentRoute(rescheduleTarget.id, {
      dataOperacaoIso: rescheduleDate,
      justificativaReprogramacao: rescheduleReason.trim(),
    });
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Falha ao reprogramar rota.');
      return;
    }
    setRescheduleTarget(null);
    setRescheduleReason('');
    setFeedbackMsg(
      `Rota ${rescheduleTarget.protocol} reprogramada para ${formatIsoDateBr(rescheduleDate)} com justificativa auditada.`
    );
    await loadData();
  };

  const handleConfirmDeleteRoute = async () => {
    if (!confirmDeleteRoute) return;
    setBusy(true);
    setErrorMsg(null);
    const res = await apiDeleteIntelligentRoute(confirmDeleteRoute.id);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Falha ao excluir a rota.');
      return;
    }
    const proto = confirmDeleteRoute.protocol;
    if (editingRouteId === confirmDeleteRoute.id || selectedRouteId === confirmDeleteRoute.id) {
      handleResetNewRoute();
    }
    setConfirmDeleteRoute(null);
    setFeedbackMsg(`Rota ${proto} excluída com segurança.`);
    await loadData();
  };

  const groupedByVehicle = useMemo(() => {
    const map = new Map<string, IntelligentRouteRecord[]>();
    for (const r of routes) {
      const key = `${r.placaVeiculo} — ${r.modeloVeiculo}`;
      const list = map.get(key) || [];
      list.push(r);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [routes]);

  const totalRoutingStats = useMemo(() => {
    // Só rotas salvas, não canceladas, criadas desde o último "Zerar estatísticas" (o rascunho não entra)
    const activeRoutes = routes.filter(
      (r) => r.status !== 'CANCELADA' && (!statsSinceIso || String(r.createdAtIso || '') >= statsSinceIso)
    );
    let distanciaTotalKm = 0;
    let paradasCount = 0;
    let tempoEstimadoMinutos = 0;
    let combustivelEstimadoLitros = 0;
    let custoCombustivelEstimadoCentavos = 0;
    let custoPedagioEstimadoCentavos = 0;
    let custoOperacionalTotalEstimadoCentavos = 0;
    let totalPesoKg = 0;
    let totalCapacidadeKg = 0;
    let eixosTotal = 0;
    let routeCount = 0;
    let ultimaConclusaoIso = calcMetrics.dataConclusaoPrevistaIso;

    for (const r of activeRoutes) {
      routeCount += 1;
      const isEditingThis = editingRouteId === r.id;
      const dist = isEditingThis ? calcMetrics.distanciaTotalKm : Number(r.distanciaTotalKm || 0);
      const stops = isEditingThis ? paradas.length : Array.isArray(r.paradas) ? r.paradas.length : 0;
      const mins = isEditingThis ? calcMetrics.tempoEstimadoMinutos : Number(r.tempoEstimadoMinutos || 0);
      const fuelL = isEditingThis
        ? calcMetrics.combustivelEstimadoLitros
        : Number(r.combustivelEstimadoLitros || 0);
      const fuelCost = isEditingThis
        ? calcMetrics.custoCombustivelEstimadoCentavos
        : Number(r.custoCombustivelEstimadoCentavos || 0);
      const tollCost = isEditingThis
        ? calcMetrics.custoPedagioEstimadoCentavos
        : Number(r.custoPedagioEstimadoCentavos || 0);
      const totalCost = isEditingThis
        ? calcMetrics.custoOperacionalTotalEstimadoCentavos
        : Number(r.custoOperacionalTotalEstimadoCentavos || 0);
      const peso = isEditingThis ? pesoTotalCargaKg : Number(r.pesoTotalCargaKg || 0);
      const cap = isEditingThis ? capacidadeMaxKg : Number(r.capacidadeMaxKg || 0);
      const eixos = isEditingThis ? eixosVeiculo : Number(r.eixosVeiculo || 0);
      const endIso = isEditingThis ? calcMetrics.dataConclusaoPrevistaIso : r.dataConclusaoPrevistaIso;

      distanciaTotalKm += dist;
      paradasCount += stops;
      tempoEstimadoMinutos += mins;
      combustivelEstimadoLitros += fuelL;
      custoCombustivelEstimadoCentavos += fuelCost;
      custoPedagioEstimadoCentavos += tollCost;
      custoOperacionalTotalEstimadoCentavos += totalCost;
      totalPesoKg += peso;
      totalCapacidadeKg += cap;
      eixosTotal += eixos;
      if (endIso && (!ultimaConclusaoIso || endIso > ultimaConclusaoIso)) {
        ultimaConclusaoIso = endIso;
      }
    }

    // (Removido: antes o rascunho em edição era somado como se fosse uma rota salva.)

    return {
      routeCount,
      distanciaTotalKm,
      paradasCount,
      tempoEstimadoMinutos,
      combustivelEstimadoLitros,
      custoCombustivelEstimadoCentavos,
      custoPedagioEstimadoCentavos,
      custoOperacionalTotalEstimadoCentavos,
      totalPesoKg,
      totalCapacidadeKg,
      eixosTotal,
      ultimaConclusaoIso,
    };
  }, [
    routes,
    editingRouteId,
    isDraftDirty,
    calcMetrics,
    paradas.length,
    pesoTotalCargaKg,
    capacidadeMaxKg,
    eixosVeiculo,
  ]);

  return (
    <div className="space-y-6">
      {/* Banner Topo */}
      <div className="rv-photo-frame rv-frame-truck rounded-2xl bg-black text-white p-6 border border-zinc-800 shadow-lg flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-widest mb-1">
            <RouteIcon className="w-4 h-4" />
            Planejamento Rodoviário • OpenStreetMap + Validação de Caminhão
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight">Roteirização Inteligente</h1>
          <p className="text-sm text-zinc-300 mt-1 max-w-2xl">
            Monte rotas com múltiplas paradas e fretes vinculados, valide capacidade (kg/m³), altura e restrições viárias, otimize a sequência e envie diretamente para execução.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href="#rotas-salvas"
            onClick={(e) => { e.preventDefault(); document.getElementById('rotas-salvas')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-zinc-100 text-xs font-bold border border-white/15 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Layers className="w-4 h-4 text-amber-400" />
            Rotas salvas ({routes.length})
          </a>
          <button
            type="button"
            onClick={() => { handleResetNewRoute(); setEditorOpen(true); }}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-100 text-xs font-bold border border-zinc-700 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4 text-amber-400" />
            Criar Rota
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleCalculateOrOptimize(true)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-zinc-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <Sparkles className="w-4 h-4" />
            Otimizar Rota
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleSaveRoute('EM_EXECUCAO')}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-extrabold flex items-center gap-1.5 shadow-sm whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <Play className="w-4 h-4" />
            Enviar para Execução
          </button>
        </div>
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

      {/* Painel de Rotas Salvas — Visões Diária, Semanal e Por Veículo */}
      <section id="rotas-salvas" className="relative overflow-hidden bg-white rounded-2xl border border-zinc-300 shadow-[0_18px_40px_-26px_rgba(0,0,0,.45)] p-5 space-y-4 scroll-mt-4">
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-400 via-amber-300 to-transparent" aria-hidden="true" />
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-zinc-900 flex items-center gap-2">
              <span className="w-8 h-8 rounded-lg bg-zinc-900 text-amber-400 flex items-center justify-center"><Layers className="w-4 h-4" /></span>
              Rotas planejadas e em execução
              <span className="px-2 py-0.5 rounded-full bg-amber-400 text-zinc-950 text-xs font-black tabular-nums">{routes.length}</span>
            </h2>
            <p className="text-xs text-zinc-500">
              Abra uma rota no mapa para editar, ou use Reprogramar para mudar a data com justificativa.
            </p>
          </div>
          <div className="inline-flex rounded-xl border border-zinc-200 p-1 bg-zinc-50 text-xs font-bold">
            {(
              [
                ['DIARIA', 'Visão Diária'],
                ['SEMANAL', 'Visão Semanal'],
                ['POR_VEICULO', 'Por Veículo'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setViewMode(k)}
                className={`px-3 py-1.5 rounded-lg transition ${
                  viewMode === k ? 'bg-zinc-900 text-amber-400' : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {routes.length === 0 ? (
          <div className="text-center py-8 text-sm text-zinc-500 border border-dashed border-zinc-300 rounded-xl">
            Nenhuma rota salva ainda. Monte as paradas no construtor abaixo e clique em "Salvar Rascunho", "Publicar Rota" ou "Enviar para Execução".
          </div>
        ) : viewMode === 'POR_VEICULO' ? (
          <div className="space-y-4">
            {groupedByVehicle.map(([vehicleLabel, vRoutes]) => (
              <div key={vehicleLabel} className="rounded-xl border border-zinc-200 overflow-hidden">
                <div className="px-4 py-2.5 bg-zinc-50 border-b border-zinc-200 text-xs font-extrabold text-zinc-900 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-amber-600" />
                    {vehicleLabel}
                  </span>
                  <span className="text-zinc-500">{vRoutes.length} rota(s)</span>
                </div>
                <div className="divide-y divide-zinc-100">
                  {vRoutes.map((r) => (
                    <div
                      key={r.id}
                      className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-zinc-50"
                    >
                      <div>
                        <span className="font-extrabold text-zinc-900">{r.protocol}</span> — {r.titulo}{' '}
                        <span className="text-zinc-500">
                          ({formatIsoDateBr(r.dataOperacaoIso)} • {r.distanciaTotalKm} km)
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {routeDaysLate(r) > 0 && (
                          <span className="px-2 py-0.5 rounded bg-red-600 text-white font-black text-[10px]">
                            EM ATRASO · {routeDaysLate(r)}d
                          </span>
                        )}
                        <span className={`px-2 py-0.5 rounded border font-bold text-[10px] ${ROUTE_STATUS_META[r.status].badgeClass}`}>
                          {ROUTE_STATUS_META[r.status].label}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleLoadExistingRouteIntoEditor(r)}
                          className="px-2.5 py-1 rounded-lg bg-zinc-900 text-amber-400 font-bold cursor-pointer"
                        >
                          Abrir no Mapa
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRoute(r)}
                          className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          Excluir
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3">
            {routes.map((r) => {
              const st = ROUTE_STATUS_META[r.status];
              const diasAtraso = routeDaysLate(r);
              return (
                <div
                  key={r.id}
                  className={`p-4 rounded-xl border transition space-y-2.5 text-xs shadow-sm hover:shadow-md ${
                    selectedRouteId === r.id
                      ? 'border-amber-500 ring-2 ring-amber-300/50 bg-amber-50/40'
                      : diasAtraso > 0
                      ? 'border-red-400 ring-1 ring-red-200 bg-red-50/40'
                      : 'border-zinc-200 bg-white hover:border-zinc-300'
                  }`}
                >
                  {diasAtraso > 0 && (
                    <div role="alert" className="flex items-center gap-2 rounded-lg bg-red-600 text-white px-3 py-2 font-black text-[11px]">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        EM ATRASO · {diasAtraso} {diasAtraso === 1 ? 'dia' : 'dias'} depois do agendamento ({formatIsoDateBr(r.dataOperacaoIso)})
                      </span>
                    </div>
                  )}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold px-2 py-0.5 rounded bg-zinc-900 text-amber-400">
                          {r.protocol}
                        </span>
                        <span className={`px-2 py-0.5 rounded border font-bold text-[10px] ${st.badgeClass}`}>
                          {st.label}
                        </span>
                        {r.operacaoMunk?.necessaria && (
                          <span
                            className={`px-2 py-0.5 rounded border font-black text-[10px] ${
                              r.operacaoMunk.pagamentoAntecipado && r.operacaoMunk.pagamentoStatus !== 'PAGO'
                                ? 'bg-amber-100 text-amber-900 border-amber-300'
                                : 'bg-zinc-100 text-zinc-800 border-zinc-300'
                            }`}
                            title={`Munk ${formatIsoDateBr(r.operacaoMunk.dataIso)} ${r.operacaoMunk.horarioInicio || ''} • ${r.operacaoMunk.fornecedorNome || 'fornecedor a definir'} • Pagamento ${r.operacaoMunk.pagamentoStatus === 'PAGO' ? 'pago' : 'pendente'}`}
                          >
                            MUNK {r.operacaoMunk.horarioInicio || formatIsoDateBr(r.operacaoMunk.dataIso).slice(0, 5)}
                            {r.operacaoMunk.pagamentoAntecipado && r.operacaoMunk.pagamentoStatus !== 'PAGO' ? ' · pagar antes' : ''}
                          </span>
                        )}
                      </div>
                      <div className="font-extrabold text-zinc-900 text-sm mt-1">{r.titulo}</div>
                    </div>
                    <div className="text-right text-[11px] text-zinc-500 shrink-0 whitespace-nowrap">
                      <div className={`font-bold flex items-center gap-1 justify-end ${diasAtraso > 0 ? 'text-red-700' : 'text-zinc-800'}`}>
                        <Calendar className="w-3 h-3" />
                        {formatIsoDateBr(r.dataOperacaoIso)}
                      </div>
                      <div>Saída {r.horarioSaidaPrevisto}</div>
                    </div>
                  </div>

                  {r.operacaoMunk?.necessaria && (
                    <div className="rounded-xl bg-[#FFD400] text-[#080B0D] px-3 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 shadow-sm border-2 border-[#080B0D]">
                      <span className="inline-flex items-center gap-1.5 font-black text-[12px] uppercase tracking-wide">
                        <Construction className="w-4 h-4" /> Haverá operação Munk
                      </span>
                      <span className="font-bold text-[11.5px]">
                        {r.operacaoMunk.local === 'ENTREGA' ? 'Na entrega' : r.operacaoMunk.local === 'AMBOS' ? 'Na coleta e na entrega' : 'Na coleta'}
                        {r.operacaoMunk.dataIso ? ` · ${formatIsoDateBr(r.operacaoMunk.dataIso)}` : ''}
                        {r.operacaoMunk.horarioInicio ? ` às ${r.operacaoMunk.horarioInicio}` : ''}
                        {r.operacaoMunk.horarioFim ? `–${r.operacaoMunk.horarioFim}` : ''}
                      </span>
                      {r.operacaoMunk.fornecedorNome && (
                        <span className="font-semibold text-[11.5px]">Fornecedor: {r.operacaoMunk.fornecedorNome}</span>
                      )}
                      <span
                        className={`ml-auto px-2 py-0.5 rounded-md text-[11px] font-black ${
                          r.operacaoMunk.pagamentoStatus === 'PAGO'
                            ? 'bg-emerald-700 text-white'
                            : r.operacaoMunk.pagamentoAntecipado
                            ? 'bg-red-600 text-white'
                            : 'bg-[#080B0D] text-[#FFD400]'
                        }`}
                      >
                        {r.operacaoMunk.pagamentoStatus === 'PAGO'
                          ? 'Munk pago'
                          : r.operacaoMunk.pagamentoAntecipado
                          ? 'Pagamento antecipado pendente'
                          : 'Pagamento após a operação'}
                      </span>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-3 text-[11px] text-zinc-700">
                    <span>Veículo: <strong>{r.placaVeiculo}</strong></span>
                    <span>Motorista: <strong>{r.motoristaNome}</strong></span>
                    <span>Distância: <strong>{r.distanciaTotalKm} km</strong></span>
                    <span>Custo Est.: <strong>{formatBRLFromCentavos(r.custoOperacionalTotalEstimadoCentavos)}</strong></span>
                  </div>
                  {r.equipeApoio && (r.equipeApoio.chapas > 0 || r.equipeApoio.ajudantes > 0) && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {r.equipeApoio.chapas > 0 && <span className="px-2 py-0.5 rounded-md bg-zinc-100 border border-zinc-200 font-bold text-zinc-800">{r.equipeApoio.chapas} chapa(s) × {brl(r.equipeApoio.valorChapaCentavos)}</span>}
                      {r.equipeApoio.ajudantes > 0 && <span className="px-2 py-0.5 rounded-md bg-zinc-100 border border-zinc-200 font-bold text-zinc-800">{r.equipeApoio.ajudantes} ajudante(s) × {brl(r.equipeApoio.valorAjudanteCentavos)}</span>}
                      <span className="font-black text-zinc-900">Equipe {brl(totalEquipeApoio(r.equipeApoio))}{r.equipeApoio.pagoPor === 'CLIENTE' ? ' (cliente paga)' : ''}</span>
                    </div>
                  )}

                  {r.fretesVinculadosProtocols.length > 0 && (
                    <div className="text-[11px] text-indigo-700 font-semibold">
                      Fretes vinculados: {r.fretesVinculadosProtocols.join(', ')}
                    </div>
                  )}

                  {r.reprogramacoes.length > 0 && (
                    <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      Última reprogramação: {formatIsoDateBr(r.reprogramacoes[0].dataAnteriorIso)} →{' '}
                      {formatIsoDateBr(r.reprogramacoes[0].dataNovaIso)} ({r.reprogramacoes[0].justificativa})
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100">
                    <div className="flex items-center gap-2">
                      <a
                        href={r.linkNavegacaoGoogleMaps}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sky-700 hover:underline font-bold flex items-center gap-1"
                      >
                        <Navigation className="w-3 h-3" />
                        Link Navegação
                      </a>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setWeatherRouteId(r.id)}
                        className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                        title="Previsão do tempo na saída, no caminho e na chegada"
                      >
                        <CloudSun className="w-3.5 h-3.5" />
                        Clima da viagem
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRescheduleTarget(r);
                          setRescheduleDate(r.dataOperacaoIso);
                          setRescheduleReason('');
                        }}
                        className="px-2.5 py-1 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 font-bold text-zinc-700"
                      >
                        Reprogramar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLoadExistingRouteIntoEditor(r)}
                        className="px-2.5 py-1 rounded-lg bg-zinc-900 text-amber-400 font-bold cursor-pointer"
                      >
                        Ver / Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteRoute(r)}
                        className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        Excluir
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {weatherRouteId && <RouteWeatherModal routeId={weatherRouteId} onClose={() => setWeatherRouteId(null)} />}

      {/* Período das estatísticas + Zerar + Parâmetros de custo */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-zinc-50 border border-zinc-200 px-4 py-2.5">
        <div className="text-xs text-zinc-600">
          <strong className="text-zinc-900">Estatísticas das rotas salvas</strong>{' '}
          {statsSinceIso
            ? `desde ${new Date(statsSinceIso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}${statsSinceBy ? ` (zeradas por ${statsSinceBy})` : ''}`
            : '(todas as rotas, exceto canceladas)'}
          {costParams && (
            <span className="block sm:inline sm:ml-2 text-zinc-500">
              • Diesel R$ {(costParams.precoDieselCentavos / 100).toFixed(2).replace('.', ',')}/L • Pedágio R$ {(costParams.pedagioCentavosPorKmEixo / 100).toFixed(2).replace('.', ',')}/km/eixo (só rodovia) • Manutenção R$ {(costParams.manutencaoCentavosPorKm / 100).toFixed(2).replace('.', ',')}/km
            </span>
          )}
        </div>
        {canManageStats && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (costParams) setParamsDraft({ diesel: (costParams.precoDieselCentavos / 100).toFixed(2).replace('.', ','), pedagio: (costParams.pedagioCentavosPorKmEixo / 100).toFixed(2).replace('.', ','), manutencao: (costParams.manutencaoCentavosPorKm / 100).toFixed(2).replace('.', ',') });
                setParamsOpen((v) => !v);
              }}
              className="px-3 py-1.5 rounded-lg border border-zinc-300 bg-white text-zinc-800 text-xs font-bold hover:bg-zinc-100"
            >
              Parâmetros de custo
            </button>
            {confirmResetStats ? (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    const r = await apiResetRoutingStats();
                    setConfirmResetStats(false);
                    if (!r.ok) {
                      setErrorMsg(r.error || 'Não foi possível zerar as estatísticas.');
                      return;
                    }
                    setStatsSinceIso(r.estatisticasZeradasEmIso || new Date().toISOString());
                    setStatsSinceBy(r.estatisticasZeradasPorNome || null);
                    setFeedbackMsg('Estatísticas zeradas. As rotas continuam no histórico; os totais contam a partir de agora.');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-extrabold hover:bg-rose-700"
                >
                  Confirmar: zerar
                </button>
                <button type="button" onClick={() => setConfirmResetStats(false)} className="px-3 py-1.5 rounded-lg border border-zinc-300 bg-white text-xs font-bold">
                  Cancelar
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmResetStats(true)}
                className="px-3 py-1.5 rounded-lg bg-zinc-900 text-white text-xs font-extrabold hover:bg-black"
              >
                Zerar estatísticas
              </button>
            )}
          </div>
        )}
      </div>
      {paramsOpen && canManageStats && (
        <form
          className="rounded-xl border border-amber-300 bg-amber-50/60 p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            const toC = (v: string) => Math.round(Number(String(v).replace(/\./g, '').replace(',', '.')) * 100);
            const r = await apiUpdateRoutingCostParams({
              precoDieselCentavos: toC(paramsDraft.diesel),
              pedagioCentavosPorKmEixo: toC(paramsDraft.pedagio),
              manutencaoCentavosPorKm: toC(paramsDraft.manutencao),
            });
            if (!r.ok) {
              setErrorMsg(r.error || 'Não foi possível salvar os parâmetros.');
              return;
            }
            if (r.parametrosCusto) setCostParams(r.parametrosCusto);
            setParamsOpen(false);
            setFeedbackMsg('Parâmetros de custo salvos. Valem para os próximos cálculos de rota.');
          }}
        >
          {([
            ['diesel', 'Diesel (R$ por litro)'],
            ['pedagio', 'Pedágio (R$ por km por eixo, só rodovia)'],
            ['manutencao', 'Manutenção/desgaste (R$ por km)'],
          ] as const).map(([key, label]) => (
            <label key={key} className="text-xs font-bold text-zinc-700">
              {label}
              <input
                inputMode="decimal"
                value={paramsDraft[key]}
                onChange={(e) => setParamsDraft((d) => ({ ...d, [key]: e.target.value }))}
                className="mt-1 w-full px-3 py-2 rounded-lg border border-zinc-300 bg-white text-sm font-semibold"
              />
            </label>
          ))}
          <button type="submit" className="px-4 py-2 rounded-lg bg-amber-400 text-zinc-950 text-xs font-extrabold hover:bg-amber-300">
            Salvar parâmetros
          </button>
          <p className="sm:col-span-4 text-[11px] text-zinc-600">
            Valores de referência para as estimativas. Atualize o diesel pelo preço pago pela empresa; o pedágio é cobrado só nos trechos rodoviários (acima de 45 km).
          </p>
        </form>
      )}

      {/* Indicadores Consolidados de Toda a Roteirização */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-zinc-200 p-4 shadow-sm">
          <div className="text-[11px] font-semibold text-zinc-500 flex items-center gap-1">
            <RouteIcon className="w-3.5 h-3.5 text-amber-500" /> Distância Total
          </div>
          <div className="text-xl font-extrabold text-zinc-900 mt-1">
            {totalRoutingStats.distanciaTotalKm.toLocaleString('pt-BR')} km
          </div>
          <div className="text-[11px] text-zinc-500">
            {totalRoutingStats.routeCount} rota(s) • {totalRoutingStats.paradasCount} parada(s)
          </div>
        </div>
        <div className="bg-white rounded-xl border border-zinc-200 p-4 shadow-sm">
          <div className="text-[11px] font-semibold text-zinc-500 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-sky-500" /> Tempo Estimado
          </div>
          <div className="text-xl font-extrabold text-zinc-900 mt-1">
            {formatDurationMinutes(totalRoutingStats.tempoEstimadoMinutos)}
          </div>
          <div className="text-[11px] text-zinc-500">
            Prev. fim: {formatIsoDateBr(totalRoutingStats.ultimaConclusaoIso)}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-zinc-200 p-4 shadow-sm">
          <div className="text-[11px] font-semibold text-zinc-500 flex items-center gap-1">
            <Fuel className="w-3.5 h-3.5 text-emerald-600" /> Diesel Estimado
          </div>
          <div className="text-xl font-extrabold text-zinc-900 mt-1">
            {totalRoutingStats.combustivelEstimadoLitros.toLocaleString('pt-BR')} L
          </div>
          <div className="text-[11px] text-zinc-500">
            {formatBRLFromCentavos(totalRoutingStats.custoCombustivelEstimadoCentavos)}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-zinc-200 p-4 shadow-sm">
          <div className="text-[11px] font-semibold text-zinc-500">Pedágio + Custo Total Est.</div>
          <div className="text-xl font-extrabold text-zinc-900 mt-1">
            {formatBRLFromCentavos(totalRoutingStats.custoOperacionalTotalEstimadoCentavos)}
          </div>
          <div className="text-[11px] text-zinc-500">
            Pedágio: {formatBRLFromCentavos(totalRoutingStats.custoPedagioEstimadoCentavos)} • combustível + pedágio + manutenção
          </div>
        </div>
        <div className="bg-white rounded-xl border border-zinc-200 p-4 shadow-sm col-span-2 lg:col-span-1">
          <div className="text-[11px] font-semibold text-zinc-500">Ocupação de Peso</div>
          <div
            className={`text-xl font-extrabold mt-1 ${
              totalRoutingStats.totalPesoKg > totalRoutingStats.totalCapacidadeKg
                ? 'text-rose-700'
                : 'text-emerald-700'
            }`}
          >
            {totalRoutingStats.totalCapacidadeKg > 0
              ? Math.round((totalRoutingStats.totalPesoKg / totalRoutingStats.totalCapacidadeKg) * 100)
              : 0}
            %
          </div>
          <div className="text-[11px] text-zinc-500">
            {totalRoutingStats.totalPesoKg.toLocaleString('pt-BR')} /{' '}
            {totalRoutingStats.totalCapacidadeKg.toLocaleString('pt-BR')} kg
          </div>
        </div>
      </div>

      {/* Editor da rota: abre em janela própria por cima da página (a lista de rotas fica no lugar) */}
      <div className={editorOpen ? 'fixed inset-0 z-50 bg-zinc-950/75 backdrop-blur-sm p-2 sm:p-4 flex' : ''}>
        <div className={editorOpen ? 'w-full max-w-[1680px] mx-auto bg-zinc-100 rounded-2xl overflow-hidden flex flex-col shadow-2xl' : ''} role={editorOpen ? 'dialog' : undefined} aria-modal={editorOpen || undefined} aria-label={editorOpen ? 'Editor da rota' : undefined}>
          {editorOpen && (
            <div className="shrink-0 flex flex-wrap items-center gap-2 px-4 sm:px-5 py-3 bg-black text-white border-b border-amber-400/40">
              <RouteIcon className="w-5 h-5 text-amber-400" />
              <div className="min-w-0 flex-1">
                <strong className="block text-sm sm:text-base font-extrabold truncate">{editingRouteId ? `Editando ${routes.find((x) => x.id === editingRouteId)?.protocol || 'rota'}` : 'Nova rota'}{titulo ? ` · ${titulo}` : ''}</strong>
                <span className="block text-[11px] text-zinc-400">{calcMetrics.distanciaTotalKm ? `${calcMetrics.distanciaTotalKm} km · ${formatDurationMinutes(calcMetrics.tempoEstimadoMinutos)}` : 'Monte as paradas e calcule'}{isDraftDirty ? ' · alterações não salvas' : ''}</span>
              </div>
              <button type="button" disabled={busy} onClick={() => handleCalculateOrOptimize(true)} className="min-h-[38px] px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-zinc-950 text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60"><Sparkles className="w-4 h-4" /> Otimizar</button>
              <button type="button" disabled={busy} onClick={() => void handleSaveRoute('RASCUNHO')} className="min-h-[38px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-extrabold disabled:opacity-60">Salvar rascunho</button>
              <button type="button" disabled={busy} onClick={() => void handleSaveRoute('EM_EXECUCAO')} className="min-h-[38px] px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60"><Play className="w-4 h-4" /> Enviar para execução</button>
              <button type="button" onClick={() => setEditorOpen(false)} aria-label="Fechar editor" className="w-9 h-9 rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10"><X className="w-5 h-5" /></button>
            </div>
          )}
          {editorOpen && (feedbackMsg || errorMsg) && (
            <div className={`shrink-0 px-5 py-2 text-xs font-semibold ${errorMsg ? 'bg-rose-50 text-rose-900 border-b border-rose-200' : 'bg-emerald-50 text-emerald-900 border-b border-emerald-200'}`}>{errorMsg || feedbackMsg}</div>
          )}
          <div className={editorOpen ? 'flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 space-y-5' : 'space-y-6'}>
      {/* Alertas de Conflito e Restrições de Caminhão */}
      {calcMetrics.alertasConflito.length > 0 && (
        <div className="space-y-2">
          {calcMetrics.alertasConflito.map((alert) => (
            <div
              key={alert.id}
              className={`rounded-xl border px-4 py-3 text-xs flex items-start gap-2.5 ${
                alert.severidade === 'BLOQUEIO'
                  ? 'bg-rose-50 border-rose-300 text-rose-950'
                  : 'bg-amber-50 border-amber-300 text-amber-950'
              }`}
            >
              <ShieldAlert
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  alert.severidade === 'BLOQUEIO' ? 'text-rose-600' : 'text-amber-600'
                }`}
              />
              <div>
                <div className="font-extrabold">
                  [{alert.severidade}] {alert.titulo}
                </div>
                <div className="mt-0.5">{alert.detalhe}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Grade Principal: Painel Lateral Veículos + Centro (Mapa + Construtor de Paradas) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Coluna Lateral: Veículos Disponíveis & Fretes Elegíveis */}
        <div className="xl:col-span-4 space-y-4">
          {/* Veículos da Frota Rodovar */}
          <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 bg-zinc-900 text-white flex items-center justify-between">
              <div className="text-xs font-extrabold flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-amber-400" />
                Veículos da Frota Rodovar ({vehicles.length})
              </div>
              {vehicles.some((v) => v.exemplo) && canManageStats && (
                <button
                  type="button"
                  onClick={async () => {
                    const r = await apiRemoveExampleFleetVehicles();
                    if (!r.ok) {
                      setErrorMsg(r.error || 'Não foi possível remover os exemplos.');
                      return;
                    }
                    setFeedbackMsg(`Veículos de exemplo removidos: ${(r.removidos || []).join(', ')}. Cadastre a frota real em Frota Rodovar.`);
                    await loadData();
                  }}
                  className="ml-auto mr-2 text-[10px] font-bold px-2 py-1 rounded bg-amber-400 text-zinc-950 hover:bg-amber-300"
                >
                  Remover exemplos
                </button>
              )}
              <button
                type="button"
                onClick={loadData}
                className="text-zinc-400 hover:text-white"
                title="Atualizar disponibilidade"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
            <div className="p-3 space-y-2 max-h-80 overflow-y-auto">
              {vehicles.map((v) => {
                const st = FLEET_STATUS_META[v.statusOperacional];
                const isSelected = veiculoFrotaId === v.id;
                const unavailable =
                  v.statusOperacional === 'MANUTENCAO' || v.statusOperacional === 'QUEBRADO' || v.statusOperacional === 'INDISPONIVEL';
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => handleSelectFleetVehicle(v)}
                    className={`w-full text-left p-3 rounded-xl border transition text-xs ${
                      isSelected
                        ? 'border-amber-500 bg-amber-50/70 ring-1 ring-amber-400'
                        : unavailable
                        ? 'border-rose-200 bg-rose-50/40 opacity-80'
                        : 'border-zinc-200 hover:border-zinc-400 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                    <FleetVehicleThumb vehicle={v} size={40} />
                    <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-zinc-900">
                        {v.placa} • {v.codigoInterno}
                      </span>
                      <span className="flex items-center gap-1">
                        {v.exemplo && (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-zinc-200 text-zinc-700" title="Veículo de exemplo criado automaticamente — não é frota real">
                            EXEMPLO
                          </span>
                        )}
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${st.badgeClass}`}>
                          {st.label}
                        </span>
                      </span>
                    </div>
                    </div>
                    </div>
                    <div className="text-zinc-600 mt-0.5 truncate">
                      {v.modelo} • {(v.capacidadeKg / 1000).toFixed(1)}t / {v.capacidadeVolumeM3}m³ / {v.alturaMetros}m
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-1 flex items-center justify-between">
                      <span>Mot.: {v.motoristaResponsavelNome}</span>
                      <span className="font-semibold text-zinc-700">
                        Últ. frete: {v.ultimoFreteDataIso ? formatIsoDateBr(v.ultimoFreteDataIso) : '—'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Vincular Fretes Reais à Rota */}
          <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 bg-zinc-50 border-b border-zinc-200 flex items-center justify-between">
              <div className="text-xs font-extrabold text-zinc-900 flex items-center gap-1.5">
                <Package className="w-4 h-4 text-amber-600" />
                Vincular Fretes à Rota ({linkedFreightIds.length} selecionados)
              </div>
            </div>
            <div className="p-3 space-y-2 max-h-64 overflow-y-auto">
              {availableFreights.length === 0 ? (
                <div className="text-xs text-zinc-500 text-center py-4">
                  Nenhum frete ativo disponível para vínculo automático.
                </div>
              ) : (
                availableFreights.slice(0, 12).map((f) => {
                  const selected = linkedFreightIds.includes(f.id);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => handleToggleFreightLink(f)}
                      className={`w-full text-left p-2.5 rounded-xl border text-xs transition ${
                        selected
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                          : 'bg-white border-zinc-200 hover:border-zinc-400'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold">{f.protocol} — {f.cliente}</span>
                        <span className="text-[10px] font-bold">
                          {selected ? '✓ Vinculado' : '+ Vincular'}
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-600 mt-0.5">
                        {f.origemCidadeUf} → {f.destinoCidadeUf} • {(f.pesoKg || 0).toLocaleString('pt-BR')} kg
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Coluna Central: Mapa OSM + Construtor da Rota e Paradas */}
        <div className="xl:col-span-8 space-y-4">
          <OpenStreetMapRouteCanvas
            stops={paradas}
            googleMapsUrl={calcMetrics.linkNavegacaoGoogleMaps}
            osmUrl={calcMetrics.linkNavegacaoOpenStreetMap}
          />

          {/* Dados da Rota & Paradas */}
          <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-5 space-y-4 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-zinc-200">
              <div className="min-w-0">
                <h2 className="text-sm font-extrabold text-zinc-900">
                  {editingRouteId ? 'Editando Rota Selecionada' : 'Planejamento de Nova Rota'}
                </h2>
                <p className="text-[11px] text-zinc-500">
                  Operador: {currentUser.name} • Reordene paradas manualmente ou clique em Otimizar Rota.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleCalculateOrOptimize(false)}
                  className="w-full sm:w-auto min-h-[38px] px-3.5 py-2 rounded-lg border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 font-bold text-zinc-800 inline-flex items-center justify-center whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  Recalcular Km/Custos
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSaveRoute('RASCUNHO')}
                  className="w-full sm:w-auto min-h-[38px] px-3.5 py-2 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 font-bold text-zinc-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5 shrink-0" />
                  Salvar Rascunho
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSaveRoute('PUBLICADA')}
                  className="w-full sm:w-auto min-h-[38px] px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-400 font-bold inline-flex items-center justify-center whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  Publicar Rota
                </button>
              </div>
            </div>

            {/* Campos do Veículo, Motorista e Data */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="font-bold text-zinc-700 block mb-1">Título da Rota</label>
                <input
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                  placeholder="Ex: Rota Salvador → Feira → Aracaju (Consolidada)"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                />
              </div>
              <div>
                <label className="font-bold text-zinc-700 block mb-1">Data Operação *</label>
                <input
                  type="date"
                  value={dataOperacaoIso}
                  onChange={(e) => setDataOperacaoIso(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                />
              </div>
              <div>
                <label className="font-bold text-zinc-700 block mb-1">Saída Prevista</label>
                <input
                  type="time"
                  value={horarioSaidaPrevisto}
                  onChange={(e) => setHorarioSaidaPrevisto(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                />
              </div>
            </div>

            <RouteMunkPanel
              value={munk}
              onChange={(next) => {
                setMunk(next);
                setIsDraftDirty(true);
              }}
              dataOperacaoIso={dataOperacaoIso}
            />

            <EquipeApoioEditor
              value={equipe}
              onChange={(next) => {
                setEquipe(next);
                setIsDraftDirty(true);
              }}
            />

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
              <div>
                <label className="font-bold text-zinc-700 block mb-1">Placa *</label>
                <input
                  value={placaVeiculo}
                  onChange={(e) => setPlacaVeiculo(e.target.value.toUpperCase())}
                  className="w-full px-2.5 py-2 rounded-lg border border-zinc-300 font-bold"
                />
              </div>
              <div className="col-span-2">
                <label className="font-bold text-zinc-700 block mb-1">Motorista</label>
                <input
                  value={motoristaNome}
                  onChange={(e) => setMotoristaNome(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-zinc-300"
                />
              </div>
              <div>
                <label className="font-bold text-zinc-700 block mb-1">Peso Carga (kg)</label>
                <input
                  type="number"
                  value={pesoTotalCargaKg}
                  onChange={(e) => setPesoTotalCargaKg(Number(e.target.value) || 0)}
                  className="w-full px-2.5 py-2 rounded-lg border border-zinc-300"
                />
              </div>
              <div>
                <label className="font-bold text-zinc-700 block mb-1">Cap. Max (kg)</label>
                <input
                  type="number"
                  value={capacidadeMaxKg}
                  onChange={(e) => setCapacidadeMaxKg(Number(e.target.value) || 0)}
                  className="w-full px-2.5 py-2 rounded-lg border border-zinc-300"
                />
              </div>
              <div>
                <label className="font-bold text-zinc-700 block mb-1">Altura (m)</label>
                <input
                  type="number"
                  step="0.05"
                  value={alturaVeiculoMetros}
                  onChange={(e) => setAlturaVeiculoMetros(Number(e.target.value) || 3.85)}
                  className="w-full px-2.5 py-2 rounded-lg border border-zinc-300"
                />
              </div>
            </div>

            {/* Linha do Tempo de Paradas (Editável + Reordenação Manual) */}
            <div className="space-y-2 pt-2">
              <div className="flex items-center justify-between">
                <div className="font-extrabold text-zinc-900 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-amber-500" />
                  Linha do Tempo das Paradas ({paradas.length})
                </div>
                <button
                  type="button"
                  onClick={handleAddStop}
                  className="px-2.5 py-1 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-bold flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar Parada
                </button>
              </div>

              <div className="space-y-2">
                {paradas.map((stop, idx) => (
                  <div
                    key={stop.id}
                    className="p-3 rounded-xl border border-zinc-200 bg-zinc-50/70 flex flex-col gap-2.5 min-w-0 md:grid md:grid-cols-[auto_minmax(0,170px)_minmax(0,1fr)_minmax(0,1.3fr)_auto] md:items-center [&>*]:min-w-0"
                  >
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="w-6 h-6 rounded-full bg-zinc-900 text-amber-400 font-extrabold text-[11px] flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveStop(idx, -1)}
                        className="p-1 rounded hover:bg-zinc-200 disabled:opacity-30"
                        title="Subir parada"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === paradas.length - 1}
                        onClick={() => handleMoveStop(idx, 1)}
                        className="p-1 rounded hover:bg-zinc-200 disabled:opacity-30"
                        title="Descer parada"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <select
                      value={stop.tipo}
                      onChange={(e) =>
                        setParadas((prev) =>
                          prev.map((s, i) =>
                            i === idx ? { ...s, tipo: e.target.value as RouteStopType } : s
                          )
                        )
                      }
                      className="px-2 py-1.5 rounded-lg border border-zinc-300 bg-white font-semibold"
                    >
                      <option value="ORIGEM_COLETA">Origem / Coleta</option>
                      <option value="COLETA_ADICIONAL">Coleta Adicional</option>
                      <option value="PARADA_INTERMEDIARIA">Parada Intermediária</option>
                      <option value="ENTREGA_PARCIAL">Entrega Parcial</option>
                      <option value="ENTREGA_FINAL">Entrega Final</option>
                    </select>

                    <input
                      value={stop.cidadeUf}
                      onChange={(e) =>
                        setParadas((prev) =>
                          prev.map((s, i) =>
                            i === idx ? { ...s, cidadeUf: e.target.value, latitude: 0, longitude: 0 } : s
                          )
                        )
                      }
                      placeholder="Cidade/UF (ex: Guarulhos/SP)"
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-zinc-300 bg-white font-semibold"
                    />

                    <input
                      value={stop.endereco}
                      onChange={(e) =>
                        setParadas((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, endereco: e.target.value } : s))
                        )
                      }
                      placeholder="Endereço / Ponto de referência"
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-zinc-300 bg-white"
                    />

                    {stop.distanciaTrechoKm !== undefined && idx > 0 && (
                      <span className="text-[11px] font-bold text-zinc-600 shrink-0">
                        +{stop.distanciaTrechoKm} km
                      </span>
                    )}

                    <button
                      type="button"
                      disabled={paradas.length <= 2}
                      onClick={() => handleRemoveStop(idx)}
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 disabled:opacity-30 shrink-0"
                      title="Remover parada"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

          </div>
        </div>
      </div>

      {/* Modal de Reprogramação com Justificativa Obrigatória */}
      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-extrabold text-zinc-900">
                Reprogramar Rota {rescheduleTarget.protocol}
              </h3>
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
                aria-label="Fechar"
                title="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-600">
              Data atual: <strong>{formatIsoDateBr(rescheduleTarget.dataOperacaoIso)}</strong>. Toda reprogramação exige justificativa auditada.
            </p>
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-zinc-700 block mb-1">Nova Data da Operação *</label>
                <input
                  type="date"
                  value={rescheduleDate}
                  onChange={(e) => setRescheduleDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                />
              </div>
              <div>
                <label className="font-bold text-zinc-700 block mb-1">Justificativa Obrigatória *</label>
                <textarea
                  rows={3}
                  value={rescheduleReason}
                  onChange={(e) => setRescheduleReason(e.target.value)}
                  placeholder="Ex.: Cliente solicitou reagendamento da janela de descarga."
                  className="w-full px-3 py-2 rounded-lg border border-zinc-300"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="px-4 py-2 rounded-lg border border-zinc-300 text-xs font-semibold text-zinc-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy || !rescheduleDate || rescheduleReason.trim().length < 3}
                onClick={handleConfirmReschedule}
                className="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 text-xs font-bold"
              >
                Confirmar Reprogramação
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDeleteRoute && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-extrabold text-zinc-900">
                Excluir Rota {confirmDeleteRoute.protocol}?
              </h3>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDeleteRoute(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
                aria-label="Fechar"
                title="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-600">
              A rota <strong>{confirmDeleteRoute.titulo}</strong> (veículo{' '}
              <strong>{confirmDeleteRoute.placaVeiculo}</strong>) será excluída e o veículo será liberado na frota.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDeleteRoute(null)}
                className="px-4 py-2 rounded-lg border border-zinc-300 text-xs font-semibold text-zinc-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmDeleteRoute}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {busy ? 'Excluindo...' : 'Confirmar Exclusão'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
