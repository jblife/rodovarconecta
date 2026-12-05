// Viagem consolidada (VG-001): um motorista e um caminhão levam fretes de vários vendedores.
// Cada vendedor continua dono do seu frete (cliente, valor e comissão). A viagem guarda o motorista,
// o valor total combinado com ele e o rateio desse valor entre os fretes. Os dados do motorista são
// aplicados em cada frete pela rota normal da Expedição (mesmas regras: motorista bloqueado, margem...).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Express } from 'express';
import type { FreightRouteContext } from './freightRouteContext.ts';
import type { AuthenticatedRequest } from '../serverTypes.ts';
import type { Employee, FreightExecutionModality, FreightTripRecord, TripAllocationMode, UnifiedFreightRecord } from '../../types/index.ts';
import {
  canAccessExpedicaoFreights,
  canAccessMonitoramentoFreights,
  canOperateEmission,
  canViewFinancialValuesAndStats,
  canViewFreightTeam,
  hasPagePermission,
} from '../../lib/permissions.ts';
import { EXPEDITION_EDITABLE, allocateTripPayment, tripDeliveryProgress, tripStatus } from '../../lib/freightTrip.ts';
import { emissionPendingDocs } from '../../lib/documentEmission.ts';
import { formatSaoPauloDateTime } from '../saoPauloTime.ts';
import { scheduleJsonFileWrite } from '../localJsonWriter.ts';

interface TripStore {
  seq: number;
  trips: FreightTripRecord[];
}

const MODALITIES: FreightExecutionModality[] = ['FROTA_PROPRIA', 'TRANSPORTADOR_TERCEIRIZADO', 'MOTORISTA_AUTONOMO', 'VEICULO_CONTRATADO'];

let store: TripStore | null = null;
let storePath = '';

function loadStore(dir: string): TripStore {
  if (store) return store;
  storePath = path.join(dir, 'trips-store.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    store = { seq: Number(parsed.seq) || 0, trips: Array.isArray(parsed.trips) ? parsed.trips : [] };
  } catch {
    store = { seq: 0, trips: [] };
  }
  return store;
}
const saveStore = () => store && scheduleJsonFileWrite(storePath, () => store);

/** Viagens (para outros módulos: Painel TV, Escritório). */
export function getTripsSnapshot(): FreightTripRecord[] {
  return store ? store.trips : [];
}

const canSeeTrips = (u: Employee) =>
  canAccessExpedicaoFreights(u) || canAccessMonitoramentoFreights(u) || canOperateEmission(u) || hasPagePermission(u, 'financeiro') || hasPagePermission(u, 'escritorio_gerente');
const canManageTrips = (u: Employee) => canAccessExpedicaoFreights(u);
/** Vendedor (sem visão de equipe): vê só viagens com frete dele, e os fretes dos colegas sem cliente/endereço. */
const isSellerOnly = (u: Employee) => String(u.accessProfile || '').toUpperCase() === 'COMERCIAL' && !canViewFreightTeam(u) && !canAccessExpedicaoFreights(u);

export function registerTripRoutes(app: Express, ctx: FreightRouteContext): void {
  const { requireApprovedSession, freightsIndex, getOrCreateSubDoc, appendHistoryEntry, persistFreightAndSubDoc, pushFreightNotification, getAllServerUsers, FREIGHTS_STORE_DIR } = ctx;
  const dataDir = path.dirname(FREIGHTS_STORE_DIR);
  loadStore(dataDir);

  const freightsOf = (t: FreightTripRecord) =>
    t.freightIds.map((id) => freightsIndex.get(id) as UnifiedFreightRecord | undefined).filter(Boolean) as UnifiedFreightRecord[];

  const ownsForExpedition = (u: Employee, f: UnifiedFreightRecord) => f.expedicaoResponsavelId === u.id || canViewFreightTeam(u);

  const tripView = (t: FreightTripRecord, u: Employee) => {
    // Mesma regra do resto do sistema: Expedição vê o valor do motorista, não o do cliente
    const showContracted = canViewFinancialValuesAndStats(u) || canAccessExpedicaoFreights(u);
    const showCommercial = canViewFinancialValuesAndStats(u);
    const fs_ = freightsOf(t).sort((a, b) => (a.viagemOrdem || 99) - (b.viagemOrdem || 99));
    const status = tripStatus(fs_, Boolean(t.canceladaEmIso));
    const valorClientes = fs_.reduce((n, f) => n + Number(f.valorCobradoClienteCentavos || 0), 0);
    return {
      id: t.id,
      protocol: t.protocol,
      status,
      progresso: tripDeliveryProgress(fs_),
      motoristaNome: t.motoristaNome,
      motoristaTelefone: t.motoristaTelefone || '',
      ...(canManageTrips(u) ? { motoristaCpf: t.motoristaCpf || '' } : {}),
      transportadorNome: t.transportadorNome || '',
      placaVeiculo: t.placaVeiculo,
      placaCarreta: t.placaCarreta || '',
      modalidadeExecucao: t.modalidadeExecucao,
      rateioModo: t.rateioModo,
      condicoesPagamento: t.condicoesPagamento,
      criadaPorNome: t.criadaPorNome,
      criadaEmFormatado: t.criadaEmFormatado,
      historico: t.historico.slice(-20),
      pesoTotalKg: fs_.reduce((n, f) => n + Number(f.pesoKg || 0), 0),
      vendedores: [...new Set(fs_.map((f) => f.comercialResponsavelNome || '—'))],
      ...(showContracted ? { valorMotoristaCentavos: t.valorMotoristaCentavos } : {}),
      ...(showCommercial ? { valorClientesCentavos: valorClientes, margemCentavos: valorClientes - t.valorMotoristaCentavos } : {}),
      margemNegativa: valorClientes - t.valorMotoristaCentavos < 0,
      fretes: fs_.map((f) => isSellerOnly(u) && f.comercialResponsavelId !== u.id ? {
        id: f.id,
        protocol: f.protocol,
        ordem: f.viagemOrdem || 0,
        cliente: 'Frete de outro vendedor',
        comercial: '',
        origem: f.origemCidadeUf,
        destino: f.destinoCidadeUf,
        enderecoColeta: '',
        enderecoEntrega: '',
        pesoKg: Number(f.pesoKg || 0),
        operacional: f.situacaoOperacional,
        monitoramento: f.situacaoMonitoramento || 'NAO_LIBERADO',
        motoristaAplicado: true,
        documentosPendentes: [],
        canhotoConferido: Boolean(f.comprovanteEntregaConferido),
        entregaComprovadaEm: '',
        ocorrenciasAbertas: 0,
        margemNegativa: false,
        outroVendedor: true,
      } : ({
        id: f.id,
        protocol: f.protocol,
        ordem: f.viagemOrdem || 0,
        cliente: f.clienteNomeFantasia || f.cliente,
        comercial: f.comercialResponsavelNome || '',
        origem: f.origemCidadeUf,
        destino: f.destinoCidadeUf,
        enderecoColeta: f.enderecoColeta || '',
        enderecoEntrega: f.enderecoEntrega || '',
        pesoKg: Number(f.pesoKg || 0),
        operacional: f.situacaoOperacional,
        monitoramento: f.situacaoMonitoramento || 'NAO_LIBERADO',
        motoristaAplicado: Boolean(f.motoristaNome) && f.placaVeiculo === t.placaVeiculo,
        documentosPendentes: f.emissaoDocumentos ? emissionPendingDocs(f.emissaoDocumentos) : [],
        canhotoConferido: Boolean(f.comprovanteEntregaConferido),
        entregaComprovadaEm: f.entregaComprovadaEm || '',
        ocorrenciasAbertas: Number(f.ocorrenciasAbertasCount || 0),
        margemNegativa: Number(f.valorCobradoClienteCentavos || 0) - (t.rateio[f.id] || 0) < 0,
        ...(showContracted ? { parteMotoristaCentavos: t.rateio[f.id] || 0 } : {}),
        ...(showCommercial
          ? {
              valorClienteCentavos: Number(f.valorCobradoClienteCentavos || 0),
              margemCentavos: Number(f.valorCobradoClienteCentavos || 0) - (t.rateio[f.id] || 0),
            }
          : {}),
      })),
    };
  };

  const log = (t: FreightTripRecord, u: Employee, texto: string) => {
    const sp = formatSaoPauloDateTime();
    t.historico.push({ emIso: sp.iso, emFormatado: sp.formatted, porNome: u.name, texto });
  };

  const stampFreight = (f: UnifiedFreightRecord, u: Employee, summary: string) => {
    const sp = formatSaoPauloDateTime();
    f.updatedAtIso = sp.iso;
    f.updatedAtFormatted = sp.formatted;
    f.revision += 1;
    const sub = getOrCreateSubDoc(f.id);
    appendHistoryEntry(sub, { actorId: u.id, actorName: u.name, actorSector: 'Expedição', eventType: 'VIAGEM_CONSOLIDADA', summary });
    persistFreightAndSubDoc(f, sub);
  };

  const notifySellers = (t: FreightTripRecord, list: UnifiedFreightRecord[], title: string, subtitle: (f: UnifiedFreightRecord) => string) => {
    const active = new Set(getAllServerUsers().filter((x) => x.active).map((x) => x.id));
    for (const f of list) {
      if (!f.comercialResponsavelId || !active.has(f.comercialResponsavelId)) continue;
      pushFreightNotification({
        recipientId: f.comercialResponsavelId,
        title,
        subtitle: subtitle(f),
        dotColor: 'blue',
        targetSection: 'fretes_comercial',
        targetId: f.id,
        dedupeKey: `viagem:${t.id}:${f.id}:${title}`,
      });
    }
  };

  const reallocate = (t: FreightTripRecord, list: UnifiedFreightRecord[], manual?: Record<string, number>) =>
    allocateTripPayment(
      t.valorMotoristaCentavos,
      list.map((f) => ({ id: f.id, valorCentavos: Number(f.valorCobradoClienteCentavos || 0), pesoKg: Number(f.pesoKg || 0) })),
      t.rateioModo,
      manual
    );

  // Lista: viagens ativas e as concluídas nas últimas 48 h
  app.get('/api/viagens', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const u = req.sessionUser as Employee;
    if (!canSeeTrips(u)) {
      res.status(403).json({ error: 'Sem permissão para ver viagens consolidadas.' });
      return;
    }
    const cutoff = Date.now() - 48 * 3600_000;
    const rows = store!.trips
      .filter((t) => !isSellerOnly(u) || freightsOf(t).some((f) => f.comercialResponsavelId === u.id))
      .map((t) => tripView(t, u))
      .filter((v) => {
        if (v.status !== 'CONCLUIDA' && v.status !== 'CANCELADA') return true;
        const t = store!.trips.find((x) => x.id === v.id)!;
        const last = Date.parse(t.historico[t.historico.length - 1]?.emIso || t.criadaEmIso);
        return req.query?.todas === '1' || last >= cutoff;
      })
      .sort((a, b) => b.protocol.localeCompare(a.protocol));
    res.json({ ok: true, rows });
  });

  app.get('/api/viagens/:id', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const t = store!.trips.find((x) => x.id === req.params.id || x.protocol === req.params.id);
    if (!t || !canSeeTrips(u) || (isSellerOnly(u) && !freightsOf(t).some((f) => f.comercialResponsavelId === u.id))) {
      res.status(404).json({ error: 'Viagem não encontrada.' });
      return;
    }
    res.json({ ok: true, row: tripView(t, u) });
  });

  // Prévia do rateio: a tela da Expedição não tem o valor dos clientes, então o servidor calcula
  app.post('/api/viagens/previa', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    if (!canManageTrips(u)) {
      res.status(403).json({ error: 'Só a Expedição consolida fretes em viagem.' });
      return;
    }
    const b = req.body || {};
    const ids: string[] = [...new Set((Array.isArray(b.freightIds) ? b.freightIds : []).map(String))] as string[];
    const freights = ids.map((id) => freightsIndex.get(id) as UnifiedFreightRecord | undefined).filter((f): f is UnifiedFreightRecord => Boolean(f) && ownsForExpedition(u, f!));
    const modo: TripAllocationMode = ['VALOR', 'PESO', 'MANUAL'].includes(b.rateioModo) ? b.rateioModo : 'VALOR';
    const alloc = allocateTripPayment(
      Math.round(Number(b.valorMotoristaCentavos) || 0),
      freights.map((f) => ({ id: f.id, valorCentavos: Number(f.valorCobradoClienteCentavos || 0), pesoKg: Number(f.pesoKg || 0) })),
      modo,
      b.rateioManual
    );
    if ('error' in alloc) {
      res.json({ ok: false, error: alloc.error });
      return;
    }
    const showCommercial = canViewFinancialValuesAndStats(u);
    const totalClientes = freights.reduce((n, f) => n + Number(f.valorCobradoClienteCentavos || 0), 0);
    res.json({
      ok: true,
      shares: alloc.shares,
      margemNegativa: Object.fromEntries(freights.map((f) => [f.id, Number(f.valorCobradoClienteCentavos || 0) - alloc.shares[f.id] < 0])),
      viagemMargemNegativa: totalClientes - Math.round(Number(b.valorMotoristaCentavos) || 0) < 0,
      ...(showCommercial ? { valorCliente: Object.fromEntries(freights.map((f) => [f.id, Number(f.valorCobradoClienteCentavos || 0)])) } : {}),
    });
  });

  // Consolidar: Expedição junta 2+ fretes num motorista e caminhão
  app.post('/api/viagens', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    if (!canManageTrips(u)) {
      res.status(403).json({ error: 'Só a Expedição consolida fretes em viagem.' });
      return;
    }
    const b = req.body || {};
    const ids: string[] = [...new Set((Array.isArray(b.freightIds) ? b.freightIds : []).map(String))] as string[];
    const list = ids.map((id) => freightsIndex.get(id) as UnifiedFreightRecord | undefined);
    if (ids.length < 2 || list.some((f) => !f)) {
      res.status(400).json({ error: 'Escolha pelo menos 2 fretes válidos para consolidar.' });
      return;
    }
    const freights = list as UnifiedFreightRecord[];
    for (const f of freights) {
      if (!ownsForExpedition(u, f)) {
        res.status(403).json({ error: `O frete ${f.protocol} não está na sua fila da Expedição. Assuma o frete antes de consolidar.` });
        return;
      }
      if (!EXPEDITION_EDITABLE.includes(f.situacaoOperacional)) {
        res.status(409).json({ error: `O frete ${f.protocol} já saiu da Expedição e não pode entrar numa viagem.` });
        return;
      }
      if (f.viagemId && store!.trips.some((t) => t.id === f.viagemId && !t.canceladaEmIso)) {
        res.status(409).json({ error: `O frete ${f.protocol} já está na viagem ${f.viagemProtocolo}.` });
        return;
      }
    }
    const motoristaNome = String(b.motoristaNome || '').trim().slice(0, 120);
    const placaVeiculo = String(b.placaVeiculo || '').trim().toUpperCase().slice(0, 10);
    if (!motoristaNome || !placaVeiculo) {
      res.status(400).json({ error: 'Informe o motorista e a placa do veículo da viagem.' });
      return;
    }
    const rateioModo: TripAllocationMode = ['VALOR', 'PESO', 'MANUAL'].includes(b.rateioModo) ? b.rateioModo : 'VALOR';
    const valorMotoristaCentavos = Math.round(Number(b.valorMotoristaCentavos) || 0);
    const alloc = allocateTripPayment(
      valorMotoristaCentavos,
      freights.map((f) => ({ id: f.id, valorCentavos: Number(f.valorCobradoClienteCentavos || 0), pesoKg: Number(f.pesoKg || 0) })),
      rateioModo,
      b.rateioManual
    );
    if ("error" in alloc) {
      res.status(400).json({ error: alloc.error });
      return;
    }
    const sp = formatSaoPauloDateTime();
    store!.seq += 1;
    const t: FreightTripRecord = {
      id: `viagem-${crypto.randomUUID()}`,
      protocol: `VG-${String(store!.seq).padStart(3, '0')}`,
      freightIds: freights.map((f) => f.id),
      motoristaNome,
      motoristaCpf: String(b.motoristaCpf || '').replace(/\D/g, '').slice(0, 11) || undefined,
      motoristaTelefone: String(b.motoristaTelefone || '').trim().slice(0, 30) || undefined,
      transportadorNome: String(b.transportadorNome || '').trim().slice(0, 120) || undefined,
      placaVeiculo,
      placaCarreta: String(b.placaCarreta || '').trim().toUpperCase().slice(0, 10) || undefined,
      modalidadeExecucao: MODALITIES.includes(b.modalidadeExecucao) ? b.modalidadeExecucao : 'TRANSPORTADOR_TERCEIRIZADO',
      valorMotoristaCentavos,
      rateioModo,
      rateio: alloc.shares,
      condicoesPagamento: String(b.condicoesPagamento || '70% Adiantamento / 30% Saldo').trim().slice(0, 200),
      criadaPorId: u.id,
      criadaPorNome: u.name,
      criadaEmIso: sp.iso,
      criadaEmFormatado: sp.formatted,
      historico: [],
    };
    log(t, u, `Viagem criada com ${freights.length} fretes (${freights.map((f) => f.protocol).join(', ')}). Motorista ${motoristaNome}, placa ${placaVeiculo}.`);
    store!.trips.push(t);
    freights.forEach((f, i) => {
      f.viagemId = t.id;
      f.viagemProtocolo = t.protocol;
      f.viagemOrdem = i + 1;
      stampFreight(f, u, `Frete incluído na viagem consolidada ${t.protocol} (parada ${i + 1} de ${freights.length}) por ${u.name}. Motorista ${motoristaNome}, placa ${placaVeiculo}.`);
    });
    saveStore();
    notifySellers(t, freights, `Seu frete entrou na viagem ${t.protocol}`, (f) => `${f.protocol} • ${f.cliente} vai junto com outros ${freights.length - 1} frete(s), motorista ${motoristaNome} (${placaVeiculo}). Seu valor e seu cliente não mudam.`);
    res.status(201).json({ ok: true, row: tripView(t, u), rateio: t.rateio });
  });

  // Reordenar as entregas
  app.post('/api/viagens/:id/ordem', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const t = store!.trips.find((x) => x.id === req.params.id);
    if (!t || t.canceladaEmIso) {
      res.status(404).json({ error: 'Viagem não encontrada.' });
      return;
    }
    if (!canManageTrips(u) && !canAccessMonitoramentoFreights(u)) {
      res.status(403).json({ error: 'Sem permissão para reordenar as entregas.' });
      return;
    }
    const order: string[] = Array.isArray(req.body?.freightIds) ? req.body.freightIds.map(String) : [];
    if (order.length !== t.freightIds.length || order.some((id) => !t.freightIds.includes(id))) {
      res.status(400).json({ error: 'A nova ordem precisa conter todos os fretes da viagem.' });
      return;
    }
    t.freightIds = order;
    order.forEach((id, i) => {
      const f = freightsIndex.get(id) as UnifiedFreightRecord | undefined;
      if (f && f.viagemOrdem !== i + 1) {
        f.viagemOrdem = i + 1;
        stampFreight(f, u, `Ordem de entrega na viagem ${t.protocol} alterada para a parada ${i + 1} por ${u.name}.`);
      }
    });
    log(t, u, `Ordem das entregas: ${order.map((id) => (freightsIndex.get(id) as UnifiedFreightRecord | undefined)?.protocol || id).join(' → ')}.`);
    saveStore();
    res.json({ ok: true, row: tripView(t, u) });
  });

  // Tirar um frete da viagem (só antes de sair da Expedição); refaz o rateio
  app.post('/api/viagens/:id/remover-frete', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const t = store!.trips.find((x) => x.id === req.params.id);
    if (!t || t.canceladaEmIso) {
      res.status(404).json({ error: 'Viagem não encontrada.' });
      return;
    }
    if (!canManageTrips(u)) {
      res.status(403).json({ error: 'Só a Expedição altera a viagem.' });
      return;
    }
    const fid = String(req.body?.freightId || '');
    const motivo = String(req.body?.motivo || '').trim().slice(0, 300);
    const f = freightsIndex.get(fid) as UnifiedFreightRecord | undefined;
    if (!f || !t.freightIds.includes(fid)) {
      res.status(404).json({ error: 'Frete não faz parte desta viagem.' });
      return;
    }
    if (!EXPEDITION_EDITABLE.includes(f.situacaoOperacional) && f.situacaoOperacional !== 'CANCELADO') {
      res.status(409).json({ error: 'O frete já foi liberado para o Monitoramento: não sai mais da viagem.' });
      return;
    }
    if (motivo.length < 5) {
      res.status(400).json({ error: 'Informe o motivo (mínimo 5 caracteres).' });
      return;
    }
    t.freightIds = t.freightIds.filter((id) => id !== fid);
    delete t.rateio[fid];
    f.viagemId = undefined;
    f.viagemProtocolo = undefined;
    f.viagemOrdem = undefined;
    stampFreight(f, u, `Frete retirado da viagem ${t.protocol} por ${u.name}. Motivo: ${motivo}.`);
    const rest = freightsOf(t);
    if (rest.length < 2) {
      // Com 1 frete não é mais consolidada: desfaz a viagem
      t.canceladaEmIso = formatSaoPauloDateTime().iso;
      for (const r of rest) {
        r.viagemId = undefined;
        r.viagemProtocolo = undefined;
        r.viagemOrdem = undefined;
        stampFreight(r, u, `Viagem ${t.protocol} desfeita (ficou com 1 frete) por ${u.name}.`);
      }
      log(t, u, `Viagem desfeita: ${f.protocol} saiu (${motivo}) e restou só 1 frete.`);
      saveStore();
      res.json({ ok: true, desfeita: true, rateio: {} });
      return;
    }
    const alloc = t.rateioModo === 'MANUAL' ? allocateTripPayment(t.valorMotoristaCentavos, rest.map((r) => ({ id: r.id, valorCentavos: Number(r.valorCobradoClienteCentavos || 0), pesoKg: Number(r.pesoKg || 0) })), 'VALOR') : reallocate(t, rest);
    if (alloc.ok) {
      t.rateio = alloc.shares;
      if (t.rateioModo === 'MANUAL') t.rateioModo = 'VALOR';
    }
    rest.forEach((r, i) => {
      r.viagemOrdem = i + 1;
      stampFreight(r, u, `Rateio do motorista refeito na viagem ${t.protocol}: ${f.protocol} saiu (${motivo}).`);
    });
    t.freightIds = rest.map((r) => r.id);
    log(t, u, `${f.protocol} retirado da viagem (${motivo}). Rateio refeito entre ${rest.length} fretes.`);
    saveStore();
    res.json({ ok: true, row: tripView(t, u), rateio: t.rateio });
  });

  // Desfazer a viagem inteira (só enquanto todos os fretes estão na Expedição)
  app.post('/api/viagens/:id/desfazer', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const u = req.sessionUser as Employee;
    const t = store!.trips.find((x) => x.id === req.params.id);
    if (!t || t.canceladaEmIso) {
      res.status(404).json({ error: 'Viagem não encontrada.' });
      return;
    }
    if (!canManageTrips(u)) {
      res.status(403).json({ error: 'Só a Expedição desfaz a viagem.' });
      return;
    }
    const list = freightsOf(t);
    if (list.some((f) => !EXPEDITION_EDITABLE.includes(f.situacaoOperacional) && f.situacaoOperacional !== 'CANCELADO')) {
      res.status(409).json({ error: 'Algum frete já foi liberado para o Monitoramento. Retire os fretes um a um, se ainda for possível.' });
      return;
    }
    t.canceladaEmIso = formatSaoPauloDateTime().iso;
    for (const f of list) {
      f.viagemId = undefined;
      f.viagemProtocolo = undefined;
      f.viagemOrdem = undefined;
      stampFreight(f, u, `Viagem ${t.protocol} desfeita por ${u.name}. O frete voltou a ser individual.`);
    }
    log(t, u, 'Viagem desfeita pela Expedição.');
    saveStore();
    res.json({ ok: true });
  });
}
