// Página Clientes: carteira de clientes montada automaticamente a partir dos fretes.
// - Lista: um cartão por cliente (agrupa por CNPJ; sem CNPJ, pelo nome), com a última entrega.
// - Ficha: dados cadastrais, histórico completo de fretes e o que o Monitoramento registrou.
// - Canhotos: só comprovantes de entrega, servidos com a permissão da página.
// - "Tempo real": a lista traz uma versão; o navegador pergunta a cada poucos segundos se mudou.
import { findCustomerCover } from '../../lib/customerCoverMatch.ts';
import type { Express } from 'express';
import fs from 'node:fs';
import type { RouteContext } from './routeContext.ts';
import type { AuthenticatedRequest } from '../serverTypes.ts';
import type { Employee, UnifiedFreightRecord } from '../../types/index.ts';
import { canViewFinancialValuesAndStats, hasPagePermission } from '../../lib/permissions.ts';
import {
  freightAttachmentDiskPath,
  getFreightSubDocSnapshot,
  getUnifiedFreightsSnapshot,
  isFreightDeliveryProof,
  persistFreightAndSubDoc,
} from '../unifiedFreightEngine.ts';
import { customerCoverKey } from '../customerCovers.ts';
import { getOrLoadLogisticsHubState } from '../logisticsHubEngine.ts';
import { formatSaoPauloDateTime } from '../saoPauloTime.ts';
import crypto from 'node:crypto';
import { WORKSHOP_LABEL, fleetWorkshopStatus, isWorkshopStatus, normalizePlate, occurrenceWorkshopStatus, type WorkshopItem } from '../../lib/tvWorkshop.ts';
import { getSystemAssetFromNeon } from '../../../neon.ts';
import { deliveryDayIso } from '../../lib/deliveryDate.ts';
import { checkCustomer, companyKey, docKey, findDuplicatePairs, nameSimilarity, pairId } from '../../lib/customerIdentity.ts';
import { canAccessComercialFreights } from '../../lib/permissions.ts';
import { scheduleJsonFileWrite } from '../localJsonWriter.ts';
import path from 'node:path';

export const OPERATIONAL_LABEL: Record<string, string> = {
  NAO_ENVIADO: 'Em negociação',
  DISPONIVEL_FILA: 'Na fila da Expedição',
  RECEBIDO: 'Recebido pela Expedição',
  EM_PREPARACAO: 'Em preparação',
  AGUARDANDO_FECHAMENTO: 'Aguardando fechamento',
  DEVOLVIDO_CORRECAO: 'Devolvido para correção',
  FECHADO: 'Fechado',
  LIBERADO_MONITORAMENTO: 'Liberado ao Monitoramento',
  AGUARDANDO_COLETA: 'Aguardando coleta',
  EM_TRANSPORTE: 'Em transporte',
  CONCLUIDO: 'Entregue',
  CANCELADO: 'Cancelado',
};

export const MONITORING_LABEL: Record<string, string> = {
  NOVO_PARA_CARREGAR: 'Aguardando ida à coleta',
  EM_DESLOCAMENTO_COLETA: 'Indo para a coleta',
  NO_LOCAL_COLETA: 'No local da coleta',
  AGUARDANDO_EMISSAO: 'Carregado, aguardando documentos',
  CARREGADO_EM_TRANSPORTE: 'Carregado, em viagem',
  NO_LOCAL_ENTREGA: 'No local da entrega',
  ENTREGUE: 'Entregue',
  FINALIZADO: 'Finalizado',
  DEVOLVIDO_EXPEDICAO: 'Devolvido à Expedição',
  NAO_LIBERADO: 'Ainda na Expedição',
  CANCELADO: 'Cancelado',
};

const ACTIVE = new Set(['LIBERADO_MONITORAMENTO', 'AGUARDANDO_COLETA', 'EM_TRANSPORTE']);
const IN_PREP = new Set(['NAO_ENVIADO', 'DISPONIVEL_FILA', 'RECEBIDO', 'EM_PREPARACAO', 'AGUARDANDO_FECHAMENTO', 'DEVOLVIDO_CORRECAO', 'FECHADO']);

/** Quem vê a página Clientes: Comercial, Expedição, Monitoramento, Financeiro, Diretoria, Gerentes e Admin. */
export function canViewCustomers(u: Employee | null | undefined): boolean {
  return hasPagePermission(u, 'clientes');
}

const docOf = (f: Partial<UnifiedFreightRecord>) => docKey(f.clienteCnpj) || docKey((f as any).remetenteCnpjCpf);
const dayOf = (f: Partial<UnifiedFreightRecord>) =>
  String(f.entregaComprovadaEm || f.dataColetaIso || f.createdAtIso || '').slice(0, 10);

/** União de cadastros feita por uma pessoa (o "de" passa a fazer parte do "para"). Pode ser desfeita. */
export interface CustomerMerge {
  de: string;
  para: string;
  por: string;
  em: string;
  nomeDe?: string;
  nomePara?: string;
}

const followMerges = (key: string, merges: CustomerMerge[]) => {
  const to = new Map(merges.map((m) => [m.de, m.para]));
  let k = key;
  for (let i = 0; i < 10 && to.has(k); i++) k = to.get(k)!;
  return k;
};

/**
 * Agrupa os fretes por cliente: CNPJ/CPF válido = mesmo cliente; sem documento, o nome "limpo"
 * (sem acento, pontuação e LTDA/S.A./ME...) liga ao documento já conhecido; uniões manuais por cima.
 */
export function groupFreightsByCustomer(freights: UnifiedFreightRecord[], merges: CustomerMerge[] = []): Map<string, UnifiedFreightRecord[]> {
  const docByName = new Map<string, string>();
  for (const f of freights) {
    const d = docOf(f);
    const n = companyKey(f.cliente);
    if (d && n && !docByName.has(n)) docByName.set(n, d);
  }
  const groups = new Map<string, UnifiedFreightRecord[]>();
  for (const f of freights) {
    const n = companyKey(f.cliente);
    if (!n && !docOf(f)) continue;
    const d = docOf(f) || docByName.get(n) || '';
    const raw = d ? `doc-${d}` : `nm-${n.toLowerCase().replace(/\s+/g, '-').slice(0, 80)}`;
    const key = followMerges(raw, merges);
    const list = groups.get(key);
    if (list) list.push(f);
    else groups.set(key, [f]);
  }
  return groups;
}

/** Carteira resumida (chave, nome e documento) para conferir duplicidade. */
export function customerIdentities(groups: Map<string, UnifiedFreightRecord[]>) {
  return [...groups].map(([key, list]) => {
    const p = pickProfile(list);
    const valid = list.filter((f) => f.situacaoOperacional !== 'CANCELADO');
    const last = [...valid].sort(newestFirst)[0];
    return {
      key,
      nome: p.nome,
      doc: key.startsWith('doc-') ? key.slice(4) : docKey(p.cnpj),
      cnpj: p.cnpj,
      contato: p.contato,
      telefone: p.telefone,
      email: p.email,
      endereco: p.endereco,
      totalFretes: valid.length,
      ultimaRota: last ? { origem: last.origemCidadeUf || '', destino: last.destinoCidadeUf || '', tipoCarga: last.tipoCarga || '', enderecoColeta: last.enderecoColeta || '', enderecoEntrega: last.enderecoEntrega || '', veiculo: (last as any).veiculoNecessario || '' } : null,
    };
  });
}

const newestFirst = (a: UnifiedFreightRecord, b: UnifiedFreightRecord) =>
  dayOf(b).localeCompare(dayOf(a)) || String(b.updatedAtIso || '').localeCompare(String(a.updatedAtIso || ''));

function pickProfile(list: UnifiedFreightRecord[]) {
  const sorted = [...list].sort((a, b) => String(b.updatedAtIso || '').localeCompare(String(a.updatedAtIso || '')));
  const pick = (fn: (f: UnifiedFreightRecord) => unknown) => {
    for (const f of sorted) {
      const v = fn(f);
      if (v) return String(v);
    }
    return '';
  };
  return {
    nome: pick((f) => f.cliente),
    nomeFantasia: pick((f) => f.clienteNomeFantasia),
    cnpj: pick((f) => f.clienteCnpj || (f as any).remetenteCnpjCpf),
    contato: pick((f) => f.clienteResponsavel || f.clienteContato),
    telefone: pick((f) => f.clienteTelefone || (f as any).remetenteTelefone),
    email: pick((f) => f.clienteEmail),
    endereco: pick((f) => f.clienteEndereco || (f as any).remetenteEndereco || f.enderecoColeta),
    observacoes: pick((f) => f.clienteObservacoes),
  };
}

function topValue(values: string[]): string {
  const count = new Map<string, number>();
  for (const v of values) if (v) count.set(v, (count.get(v) || 0) + 1);
  let best = '';
  let n = 0;
  for (const [v, c] of count) if (c > n) (best = v), (n = c);
  return best;
}

export function freightSummary(f: UnifiedFreightRecord, showValues: boolean) {
  return {
    id: f.id,
    protocol: f.protocol,
    empresaMarca: f.empresaMarca,
    situacao: f.situacaoOperacional,
    situacaoLabel: OPERATIONAL_LABEL[f.situacaoOperacional] || f.situacaoOperacional,
    monitoramento: f.situacaoMonitoramento || '',
    monitoramentoLabel: f.situacaoMonitoramento ? MONITORING_LABEL[f.situacaoMonitoramento] || f.situacaoMonitoramento : '',
    origem: f.origemCidadeUf,
    destino: f.destinoCidadeUf,
    dataColetaIso: f.dataColetaIso,
    entregaPrevistaIso: f.dataEntregaPrevistaIso,
    entregaComprovadaEm: f.entregaComprovadaEm || '',
    motorista: f.motoristaNome || '',
    placa: f.placaVeiculo || '',
    tipoCarga: f.tipoCarga || '',
    pesoKg: Number(f.pesoKg || 0),
    cte: f.cteControle?.numero || '',
    ultimaLocalizacao: (f as any).ultimaLocalizacaoInformada || '',
    ultimaLocalizacaoEm: (f as any).ultimaLocalizacaoAtualizadaEm || '',
    ocorrenciasAbertas: Number(f.ocorrenciasAbertasCount || 0),
    atualizadoEm: f.updatedAtIso || '',
    valorCentavos: showValues ? Number(f.valorCobradoClienteCentavos || 0) : null,
  };
}

export function buildCustomerCard(key: string, list: UnifiedFreightRecord[], showValues: boolean, coverKeys: Set<string>, coverVersion?: (nome: string) => string) {
  const valid = list.filter((f) => f.situacaoOperacional !== 'CANCELADO');
  const sorted = [...valid].sort(newestFirst);
  const profile = pickProfile(list);
  const delivered = sorted.filter((f) => f.situacaoOperacional === 'CONCLUIDO');
  const active = sorted.filter((f) => ACTIVE.has(f.situacaoOperacional));
  const lastActivity = list.reduce((m, f) => (String(f.updatedAtIso || '') > m ? String(f.updatedAtIso || '') : m), '');
  const lastDay = sorted[0] ? dayOf(sorted[0]) : '';
  const daysSince = lastDay ? Math.floor((Date.now() - Date.parse(lastDay + 'T12:00:00Z')) / 86_400_000) : 9999;
  return {
    key,
    ...profile,
    cidadeBase: topValue(valid.map((f) => f.origemCidadeUf)),
    destinoFrequente: topValue(valid.map((f) => f.destinoCidadeUf)),
    totalFretes: valid.length,
    emAndamento: active.length,
    emPreparacao: sorted.filter((f) => IN_PREP.has(f.situacaoOperacional)).length,
    entregues: delivered.length,
    ocorrenciasAbertas: active.reduce((s, f) => s + Number(f.ocorrenciasAbertasCount || 0), 0),
    primeiroFreteIso: sorted.length ? dayOf(sorted[sorted.length - 1]) : '',
    ultimaAtividadeIso: lastActivity,
    status: active.length > 0 ? 'EM_ROTA' : daysSince <= 90 ? 'ATIVO' : 'INATIVO',
    temCapa: coverVersion ? Boolean(coverVersion(profile.nome)) : coverKeys.has(customerCoverKey(profile.nome)),
    capaVersao: coverVersion ? coverVersion(profile.nome) : '',
    ultimoFrete: sorted[0] ? freightSummary(sorted[0], showValues) : null,
    ultimaEntrega: delivered[0] ? freightSummary(delivered[0], showValues) : null,
    faturamentoCentavos: showValues ? valid.reduce((s, f) => s + Number(f.valorCobradoClienteCentavos || 0), 0) : null,
  };
}

/**
 * Oficina do Painel TV: veículos da Frota quebrados, em manutenção ou indisponíveis (parados)
 * e fretes ativos com ocorrência aberta de quebra/manutenção.
 */
/** Veículos na oficina (Frota quebrada/manutenção/indisponível, marcação do Painel TV ou ocorrência aberta). */
/** Pátio do Painel TV: veículos da frota própria livres (sem frete ativo e fora da oficina). */
export interface YardItem {
  key: string;
  placa: string;
  modelo: string;
  tipo: string;
}
export function buildYard(freights: UnifiedFreightRecord[], oficina: WorkshopItem[]): YardItem[] {
  const busy = new Set(
    freights
      .filter((f) => f.situacaoOperacional !== 'CANCELADO' && f.situacaoOperacional !== 'CONCLUIDO')
      .map((f) => normalizePlate(f.placaVeiculo))
      .filter(Boolean)
  );
  const inShop = new Set(oficina.map((o) => o.key));
  return getOrLoadLogisticsHubState()
    .fleetVehicles.filter((v) => !v.exemplo && v.statusOperacional === 'DISPONIVEL')
    .map((v) => ({ key: normalizePlate(v.placa), placa: v.placa, modelo: v.modelo || '', tipo: v.tipoVeiculo || '' }))
    .filter((v) => v.key && !busy.has(v.key) && !inShop.has(v.key))
    .sort((a, b) => a.key.localeCompare(b.key));
}

export function buildWorkshop(freights: UnifiedFreightRecord[]): WorkshopItem[] {
  const shop = new Map<string, WorkshopItem>();
  const active = freights.filter((f) => f.situacaoOperacional !== 'CANCELADO' && f.situacaoOperacional !== 'CONCLUIDO');
  const freightByPlate = new Map(active.filter((f) => normalizePlate(f.placaVeiculo)).map((f) => [normalizePlate(f.placaVeiculo), f]));
  for (const v of getOrLoadLogisticsHubState().fleetVehicles) {
    const status = fleetWorkshopStatus(v.statusOperacional);
    const plate = normalizePlate(v.placa);
    if (!status || !plate || v.exemplo) continue;
    const f = freightByPlate.get(plate);
    shop.set(plate, {
      key: plate,
      placa: v.placa,
      modelo: v.modelo || v.tipoVeiculo || '',
      motorista: v.motoristaResponsavelNome || f?.motoristaNome || '',
      status,
      label: WORKSHOP_LABEL[status],
      protocol: f?.protocol || '',
    });
  }
  for (const f of active) {
    // Marcado no Painel TV vale mais; senão, ocorrência aberta de quebra/manutenção
    let status = isWorkshopStatus(f.veiculoSituacao) ? f.veiculoSituacao : null;
    if (!status && f.ocorrenciasAbertasCount) {
      const open = (getFreightSubDocSnapshot(f.id)?.ocorrencias || []).filter((o) => !o.resolved);
      status = occurrenceWorkshopStatus(open.map((o) => `${o.title || ''} ${o.description || ''}`));
    }
    if (!status) continue;
    const key = normalizePlate(f.placaVeiculo) || `FRETE-${f.protocol}`;
    const known = shop.get(key);
    shop.set(key, {
      key,
      placa: f.placaVeiculo || known?.placa || '',
      modelo: known?.modelo || '',
      motorista: f.motoristaNome || known?.motorista || '',
      status: f.veiculoSituacao ? status : known?.status || status,
      label: WORKSHOP_LABEL[f.veiculoSituacao ? status : known?.status || status],
      protocol: f.protocol,
    });
  }
  return [...shop.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** Muda quando qualquer frete entra, sai (excluído), é alterado, ou quando vira o dia (janela de 48h). */
function versionOf(freights: UnifiedFreightRecord[]): string {
  let h = 2166136261;
  for (const f of freights) {
    const sig = `${f.id}@${f.updatedAtIso || ''}`;
    let x = 0;
    for (let i = 0; i < sig.length; i++) x = (Math.imul(x, 31) + sig.charCodeAt(i)) | 0;
    h = (h ^ x) >>> 0; // XOR: não depende da ordem
  }
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bahia' });
  return `${freights.length}:${h.toString(36)}:${day}`;
}

function canhotosOf(freightId: string) {
  const sub = getFreightSubDocSnapshot(freightId);
  return (sub?.anexos || [])
    .filter((a) => isFreightDeliveryProof(a))
    .map((a) => ({
      id: a.id,
      fileName: a.fileName,
      mimeType: a.mimeType,
      isImage: /^image\//.test(a.mimeType || ''),
      enviadoEm: a.uploadedAtFormatted || '',
      enviadoPor: a.uploadedByName || '',
      conferido: Boolean(a.conferido),
      conferidoPor: a.conferidoPorNome || '',
    }));
}

export function registerCustomersRoutes(app: Express, ctx: RouteContext): void {
  const { dbState, requireApprovedSession, appendAuditLog, DATA_DIR } = ctx;
  // Uniões de cadastro e pares marcados como "não são o mesmo cliente" (arquivo próprio em data/)
  const idFile = DATA_DIR ? path.join(DATA_DIR, 'customer-identity.json') : '';
  let idStore: { merges: CustomerMerge[]; distintos: string[] } = { merges: [], distintos: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(idFile, 'utf8'));
    idStore = { merges: Array.isArray(raw.merges) ? raw.merges : [], distintos: Array.isArray(raw.distintos) ? raw.distintos : [] };
  } catch {
    /* primeiro uso */
  }
  const saveIds = () => {
    if (idFile) scheduleJsonFileWrite(idFile, () => idStore);
  };
  const groupsNow = () => groupFreightsByCustomer(getUnifiedFreightsSnapshot(), idStore.merges);
  const idVersion = () => `${idStore.merges.length}.${idStore.distintos.length}.${idStore.merges.map((m) => m.de).join(',').length}`;
  const canMerge = (u: Employee) =>
    canViewCustomers(u) && (u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA' || String(u.accessProfile || '').toUpperCase() === 'COMERCIAL');
  // Quem cadastra frete (Comercial) ou vê a carteira pode consultar o cadastro único
  const canLookup = (u: Employee) => canViewCustomers(u) || canAccessComercialFreights(u);

  // Busca na carteira inteira (de todos os vendedores) para preencher o frete com o cadastro existente
  app.get('/api/clientes-cadastro/busca', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = req.sessionUser as Employee;
    if (!canLookup(user)) return void res.status(403).json({ error: 'Sem permissão.' });
    const q = String(req.query?.q || '').trim().slice(0, 80);
    const qDigits = q.replace(/\D/g, '');
    const qKey = companyKey(q);
    const ids = customerIdentities(groupsNow());
    const scored = ids
      .map((c) => {
        let s = 0;
        if (qDigits.length >= 4 && c.doc.includes(qDigits)) s = 1;
        else if (qKey && companyKey(c.nome).includes(qKey)) s = 0.95;
        else if (qKey) s = nameSimilarity(q, c.nome);
        return { c, s: q ? s : 0.5 };
      })
      .filter((x) => x.s >= (q ? 0.6 : 0))
      .sort((a, b) => b.s - a.s || b.c.totalFretes - a.c.totalFretes)
      .slice(0, 8)
      .map((x) => x.c);
    res.json({ ok: true, clientes: scored });
  });

  // Confere o cliente digitado: já existe? é filial? parece com outro? documento inválido?
  app.post('/api/clientes-cadastro/verificar', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = req.sessionUser as Employee;
    if (!canLookup(user)) return void res.status(403).json({ error: 'Sem permissão.' });
    const nome = String(req.body?.nome || '').slice(0, 140);
    const doc = String(req.body?.cnpj || '').slice(0, 30);
    const ignorar = new Set((Array.isArray(req.body?.ignorar) ? req.body.ignorar : []).map(String));
    const carteira = customerIdentities(groupsNow()).filter((c) => !ignorar.has(c.key));
    res.json({ ok: true, ...checkCustomer({ nome, doc }, carteira) });
  });

  // Possíveis duplicados já existentes na carteira
  app.get('/api/clientes-cadastro/duplicados', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = req.sessionUser as Employee;
    if (!canViewCustomers(user)) return void res.status(403).json({ error: 'Sem permissão para a página Clientes.' });
    const pares = findDuplicatePairs(customerIdentities(groupsNow()), new Set(idStore.distintos));
    res.json({ ok: true, podeUnir: canMerge(user), pares, unioes: idStore.merges });
  });

  // Unir: os fretes do cadastro "de" passam a aparecer no cadastro "para". Nenhum frete é alterado.
  app.post('/api/clientes-cadastro/unir', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser as Employee;
    if (!canMerge(user)) return void res.status(403).json({ error: 'Só Comercial, Diretoria ou Administração podem unir cadastros.' });
    const de = String(req.body?.de || '');
    const para = String(req.body?.para || '');
    const groups = groupsNow();
    if (!groups.has(de) || !groups.has(para) || de === para) return void res.status(400).json({ error: 'Escolha dois clientes diferentes da carteira.' });
    const nomeDe = pickProfile(groups.get(de)!).nome;
    const nomePara = pickProfile(groups.get(para)!).nome;
    idStore.merges = idStore.merges.filter((m) => m.de !== de).map((m) => (m.para === de ? { ...m, para, nomePara } : m));
    idStore.merges.push({ de, para, por: user.name, em: new Date().toISOString(), nomeDe, nomePara });
    saveIds();
    appendAuditLog(user.id, user.name, user.accessLevel, 'CLIENTES_UNIDOS', `Cadastro "${nomeDe}" unido a "${nomePara}".`, req.ip);
    res.json({ ok: true });
  });

  // Desfazer uma união
  app.post('/api/clientes-cadastro/separar', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser as Employee;
    if (!canMerge(user)) return void res.status(403).json({ error: 'Só Comercial, Diretoria ou Administração podem desfazer uniões.' });
    const de = String(req.body?.de || '');
    const before = idStore.merges.length;
    idStore.merges = idStore.merges.filter((m) => m.de !== de);
    if (idStore.merges.length === before) return void res.status(404).json({ error: 'União não encontrada.' });
    saveIds();
    appendAuditLog(user.id, user.name, user.accessLevel, 'CLIENTES_SEPARADOS', `União do cadastro ${de} desfeita.`, req.ip);
    res.json({ ok: true });
  });

  // "Não são o mesmo cliente": o par some da lista de possíveis duplicados
  app.post('/api/clientes-cadastro/distintos', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser as Employee;
    if (!canMerge(user)) return void res.status(403).json({ error: 'Sem permissão.' });
    const id = pairId(String(req.body?.a || ''), String(req.body?.b || ''));
    if (!idStore.distintos.includes(id)) idStore.distintos.push(id);
    saveIds();
    res.json({ ok: true });
  });

  const covers = (): { key: string; customer?: string; dataUrl: string; updatedAt?: string }[] => (Array.isArray((dbState as any).customerCovers) ? (dbState as any).customerCovers : []);
  const coverVersion = (nome: string) => {
    const c = findCustomerCover(covers(), nome);
    return c ? String(c.updatedAt || 'v1') : '';
  };

  app.get('/api/clientes', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = req.sessionUser as Employee;
    if (!canViewCustomers(user)) {
      res.status(403).json({ error: 'Sem permissão para a página Clientes.' });
      return;
    }
    const freights = getUnifiedFreightsSnapshot();
    const version = `${versionOf(freights)}:${idVersion()}`;
    if (String(req.query?.versao || '') === version) {
      res.json({ ok: true, unchanged: true, version });
      return;
    }
    const showValues = canViewFinancialValuesAndStats(user);
    const coverKeys = new Set(covers().map((c) => c.key));
    const customers = [...groupFreightsByCustomer(freights, idStore.merges)].map(([key, list]) => buildCustomerCard(key, list, showValues, coverKeys, coverVersion));
    customers.sort((a, b) => b.ultimaAtividadeIso.localeCompare(a.ultimaAtividadeIso));
    res.json({ ok: true, version, showValues, customers, geradoEmIso: new Date().toISOString() });
  });

  // Ficha do cliente: histórico completo + canhotos da última entrega
  app.get('/api/clientes/:key', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = req.sessionUser as Employee;
    if (!canViewCustomers(user)) {
      res.status(403).json({ error: 'Sem permissão para a página Clientes.' });
      return;
    }
    const key = String(req.params.key || '');
    const list = groupsNow().get(key);
    if (!list) {
      res.status(404).json({ error: 'Cliente não encontrado.' });
      return;
    }
    const showValues = canViewFinancialValuesAndStats(user);
    const card = buildCustomerCard(key, list, showValues, new Set(covers().map((c) => c.key)), coverVersion);
    const freights = [...list].sort(newestFirst).slice(0, 500).map((f) => freightSummary(f, showValues));
    const lastDelivered = card.ultimaEntrega;
    res.json({
      ok: true,
      showValues,
      cliente: card,
      fretes: freights,
      canhotosUltimaEntrega: lastDelivered ? canhotosOf(lastDelivered.id) : [],
    });
  });

  // Tudo o que foi registrado em um frete do cliente (linha do tempo, ocorrências, canhotos)
  app.get('/api/clientes/frete/:freightId', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = req.sessionUser as Employee;
    if (!canViewCustomers(user)) {
      res.status(403).json({ error: 'Sem permissão para a página Clientes.' });
      return;
    }
    const freight = getUnifiedFreightsSnapshot().find((f) => f.id === String(req.params.freightId || ''));
    if (!freight) {
      res.status(404).json({ error: 'Frete não encontrado.' });
      return;
    }
    const sub = getFreightSubDocSnapshot(freight.id);
    res.json({
      ok: true,
      frete: freightSummary(freight, canViewFinancialValuesAndStats(user)),
      linhaDoTempo: [...(sub?.historico || [])]
        .sort((a, b) => String(b.timestampIso).localeCompare(String(a.timestampIso)))
        .slice(0, 120)
        .map((h) => ({
          id: h.id,
          quando: h.timestampFormatted,
          quandoIso: h.timestampIso,
          quem: h.actorName,
          setor: h.actorSector,
          tipo: h.eventType,
          resumo: h.summary,
          motivo: h.reason || '',
        })),
      ocorrencias: (sub?.ocorrencias || []).map((o) => ({
        id: o.id,
        titulo: o.title,
        descricao: o.description,
        gravidade: o.severity,
        resolvida: o.resolved,
        criadaEm: o.createdAtFormatted,
        criadaPor: o.createdByName,
        resolvidaEm: o.resolvedAtFormatted || '',
      })),
      canhotos: canhotosOf(freight.id),
    });
  });

  // Arquivo do canhoto (só comprovantes de entrega)
  app.get('/api/clientes/canhoto/:freightId/:attId', requireApprovedSession, async (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser as Employee;
    if (!canViewCustomers(user)) {
      res.status(403).json({ error: 'Sem permissão.' });
      return;
    }
    const sub = getFreightSubDocSnapshot(String(req.params.freightId || ''));
    const att = sub?.anexos.find((a) => a.id === String(req.params.attId || ''));
    if (!att || !isFreightDeliveryProof(att)) {
      res.status(404).json({ error: 'Canhoto não encontrado.' });
      return;
    }
    let buffer: Buffer | null = null;
    const disk = freightAttachmentDiskPath(att.storageName);
    try {
      if (fs.existsSync(disk)) buffer = fs.readFileSync(disk);
    } catch {
      buffer = null;
    }
    if (!buffer) {
      const asset = await getSystemAssetFromNeon(att.storageName.split(/[\\/]/).pop() || '').catch(() => null);
      buffer = asset?.buffer || null;
    }
    if (!buffer) {
      res.status(404).json({ error: 'Arquivo do canhoto indisponível.' });
      return;
    }
    res.setHeader('Content-Type', att.mimeType || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(att.fileName)}`);
    res.send(buffer);
  });

  // Painel TV (estilo aeroporto): fretes em andamento, em preparação e entregues nas últimas 48h
  app.get('/api/painel-fretes', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = req.sessionUser as Employee;
    if (!hasPagePermission(user, 'painel_tv')) {
      res.status(403).json({ error: 'Sem permissão para o Painel de Fretes.' });
      return;
    }
    const freights = getUnifiedFreightsSnapshot();
    const oficina = buildWorkshop(freights);
    const patio = buildYard(freights, oficina);
    const version = `${versionOf(freights)}|${oficina.map((o) => `${o.key}:${o.status}:${o.protocol}`).join(',')}|${patio.map((p) => p.key).join(',')}`;
    if (String(req.query?.versao || '') === version) {
      res.json({ ok: true, unchanged: true, version });
      return;
    }
    const byPlate = new Map(oficina.map((o) => [normalizePlate(o.placa), o]));
    const byProtocol = new Map(oficina.filter((o) => o.protocol).map((o) => [o.protocol, o]));
    const cutoff = new Date(Date.now() - 48 * 3600_000).toISOString().slice(0, 10);
    const rows = freights
      .filter((f) => {
        if (f.situacaoOperacional === 'CANCELADO') return false;
        if (f.situacaoOperacional === 'CONCLUIDO') return deliveryDayIso(f) >= cutoff;
        return true;
      })
      .map((f) => {
        const active = f.situacaoOperacional !== 'CONCLUIDO';
        const shop = active ? byProtocol.get(f.protocol) || (normalizePlate(f.placaVeiculo) ? byPlate.get(normalizePlate(f.placaVeiculo)) : undefined) : undefined;
        return {
          ...freightSummary(f, false),
          cliente: f.clienteNomeFantasia || f.cliente,
          motoristaTelefone: f.motoristaTelefone || '',
          veiculoStatus: shop?.status || '',
          viagemProtocolo: f.viagemProtocolo || '',
          monitora: f.monitora || null,
        };
      });
    // Frota própria rodando em frete ativo (na rua)
    const placasAtivas = new Set(
      freights.filter((f) => f.situacaoOperacional !== 'CANCELADO' && f.situacaoOperacional !== 'CONCLUIDO').map((f) => normalizePlate(f.placaVeiculo)).filter(Boolean)
    );
    const naOficina = new Set(oficina.map((o) => o.key));
    const frotaNaRua = getOrLoadLogisticsHubState().fleetVehicles.filter((v) => !v.exemplo && placasAtivas.has(normalizePlate(v.placa)) && !naOficina.has(normalizePlate(v.placa))).length;
    res.json({ ok: true, version: `${version}|rua:${frotaNaRua}`, rows, oficina, patio, frotaNaRua, geradoEmIso: new Date().toISOString() });
  });

  // Painel TV: marca o veículo do frete como quebrado, em manutenção, parado (vai para a oficina) ou rodando
  app.post('/api/painel-fretes/:id/veiculo', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser as Employee;
    if (!hasPagePermission(user, 'painel_tv') || !hasPagePermission(user, 'fretes_ativos')) {
      res.status(403).json({ error: 'Sem permissão para alterar a situação do veículo.' });
      return;
    }
    const raw = String(req.body?.status || '');
    if (raw && !isWorkshopStatus(raw)) {
      res.status(400).json({ error: 'Situação inválida.' });
      return;
    }
    const freight = getUnifiedFreightsSnapshot().find((f) => f.id === String(req.params.id));
    if (!freight || freight.situacaoOperacional === 'CANCELADO' || freight.situacaoOperacional === 'CONCLUIDO') {
      res.status(404).json({ error: 'Frete não encontrado ou já encerrado.' });
      return;
    }
    const next = isWorkshopStatus(raw) ? raw : undefined;
    if ((freight.veiculoSituacao || undefined) === next) {
      res.json({ ok: true, veiculoSituacao: next || '' });
      return;
    }
    const sub = getFreightSubDocSnapshot(freight.id);
    const sp = formatSaoPauloDateTime();
    freight.veiculoSituacao = next;
    freight.veiculoSituacaoEm = sp.formatted;
    freight.veiculoSituacaoPor = user.name;
    freight.updatedAtIso = sp.iso;
    freight.updatedAtFormatted = sp.formatted;
    freight.revision = Number(freight.revision || 0) + 1;
    if (sub) {
      sub.historico.unshift({
        id: `fhist-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        freightId: freight.id,
        timestampIso: sp.iso,
        timestampFormatted: sp.formatted,
        timeShort: sp.timeShort,
        actorId: user.id,
        actorName: user.name,
        actorSector: 'Monitoramento',
        eventType: 'REGISTRO_LOCALIZACAO',
        summary: next
          ? `Veículo ${freight.placaVeiculo || ''} marcado como "${WORKSHOP_LABEL[next]}" no Painel TV por ${user.name}.`
          : `Veículo ${freight.placaVeiculo || ''} liberado da oficina (voltou a rodar) no Painel TV por ${user.name}.`,
      });
    }
    persistFreightAndSubDoc(freight, sub);
    res.json({ ok: true, veiculoSituacao: next || '' });
  });

  // Capa do cliente (a mesma usada em Fretes Ativos)
  app.get('/api/clientes/:key/capa', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser as Employee;
    if (!canViewCustomers(user)) {
      res.sendStatus(403);
      return;
    }
    const list = groupsNow().get(String(req.params.key || ''));
    const nome = list ? pickProfile(list).nome : '';
    const cover = findCustomerCover(covers(), nome);
    const m = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,(.+)$/.exec(String(cover?.dataUrl || ''));
    if (!m) {
      res.sendStatus(404);
      return;
    }
    res.setHeader('Content-Type', m[1] === 'image/jpg' ? 'image/jpeg' : m[1]);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // A URL leva a versão da capa (?v=): capa nova = URL nova; a mesma versão pode ficar em cache
    res.setHeader('Cache-Control', req.query.v ? 'private, max-age=86400, immutable' : 'private, no-cache');
    res.send(Buffer.from(m[2], 'base64'));
  });
}

/**
 * Na hora de salvar um frete: liga ao cadastro que já existe.
 * - Documento já conhecido e nome parecido → usa o nome oficial do cadastro.
 * - Sem documento, mas o nome limpo é exatamente o de um cliente com CNPJ → completa o CNPJ.
 */
export function canonicalCustomer(nome: string, doc: string, freights: UnifiedFreightRecord[]): { cliente: string; clienteCnpj: string; ligado: boolean } {
  const ids = customerIdentities(groupFreightsByCustomer(freights));
  const d = docKey(doc);
  if (d) {
    const same = ids.find((c) => c.doc === d);
    if (same && same.nome && (!nome.trim() || nameSimilarity(nome, same.nome) >= 0.6)) return { cliente: same.nome, clienteCnpj: doc, ligado: true };
    return { cliente: nome, clienteCnpj: doc, ligado: !!same };
  }
  if (doc.replace(/\D/g, '')) return { cliente: nome, clienteCnpj: doc, ligado: false };
  const k = companyKey(nome);
  const exact = k ? ids.find((c) => c.doc && companyKey(c.nome) === k) : undefined;
  if (exact) return { cliente: exact.nome, clienteCnpj: exact.cnpj, ligado: true };
  return { cliente: nome, clienteCnpj: doc, ligado: false };
}
