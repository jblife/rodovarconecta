// Fretes citados no chat: detecção de protocolos (RDV-011), rótulo de situação e cache compartilhado.
import type { Employee, MenuSection } from '../types';
import { apiChatResolveProtocols, type ChatFreightSummaryDto } from './serverApi';
import { hasPagePermission } from './permissions';

/** Protocolo de frete num texto (ex.: RDV-011), sem pegar AUT-RDV-001 / ROTA-RDV-002. */
export const FREIGHT_PROTOCOL_SPLIT_RE = /(^|[^A-Za-z0-9-])(RDV-\d{3,})(?![\dA-Za-z])/gi;

export function extractFreightProtocols(text: string): string[] {
  const found = new Set<string>();
  for (const m of String(text || '').matchAll(FREIGHT_PROTOCOL_SPLIT_RE)) found.add(m[2].toUpperCase());
  return [...found];
}

/** Divide o texto em pedaços de texto comum e protocolos, para renderizar os protocolos como etiqueta. */
export function splitByProtocols(text: string): Array<{ type: 'text' | 'protocol'; value: string }> {
  const parts: Array<{ type: 'text' | 'protocol'; value: string }> = [];
  let last = 0;
  for (const m of String(text || '').matchAll(FREIGHT_PROTOCOL_SPLIT_RE)) {
    const start = (m.index || 0) + m[1].length;
    if (start > last) parts.push({ type: 'text', value: text.slice(last, start) });
    parts.push({ type: 'protocol', value: m[2].toUpperCase() });
    last = start + m[2].length;
  }
  if (last < text.length) parts.push({ type: 'text', value: text.slice(last) });
  return parts;
}

const MON_LABEL: Record<string, string> = {
  NOVO_PARA_CARREGAR: 'Aguardando coleta',
  DEVOLVIDO_EXPEDICAO: 'Devolvido à Expedição',
  EM_DESLOCAMENTO_COLETA: 'Indo para a coleta',
  NO_LOCAL_COLETA: 'No local de coleta',
  CARREGADO_EM_TRANSPORTE: 'Em trânsito',
  NO_LOCAL_ENTREGA: 'No local de entrega',
  ENTREGUE: 'Entregue',
  FINALIZADO: 'Finalizado',
};
const OP_LABEL: Record<string, string> = {
  DISPONIVEL_FILA: 'Na fila da Expedição',
  RECEBIDO: 'Recebido na Expedição',
  EM_PREPARACAO: 'Em preparação',
  AGUARDANDO_FECHAMENTO: 'Aguardando fechamento',
  DEVOLVIDO_CORRECAO: 'Devolvido para correção',
  FECHADO: 'Fechado na Expedição',
  AGUARDANDO_COLETA: 'Aguardando coleta',
  EM_TRANSPORTE: 'Em trânsito',
  CONCLUIDO: 'Concluído',
  LIBERADO_MONITORAMENTO: 'No Monitoramento',
  CANCELADO: 'Cancelado',
};
const COM_LABEL: Record<string, string> = {
  EM_NEGOCIACAO: 'Em negociação',
  CONTRATADO: 'Contratado',
  AGUARDANDO_EXPEDICAO: 'Aguardando Expedição',
  NA_EXPEDICAO: 'Na Expedição',
  EM_MONITORAMENTO: 'No Monitoramento',
  EM_TRANSPORTE: 'Em trânsito',
  CONCLUIDO: 'Concluído',
  FINALIZADO: 'Finalizado',
  CANCELADO: 'Cancelado',
};

export function chatFreightStatus(f: ChatFreightSummaryDto): { label: string; tone: 'gray' | 'yellow' | 'blue' | 'green' | 'red' } {
  if (f.situacaoOperacional === 'CANCELADO') return { label: 'Cancelado', tone: 'red' };
  if (f.situacaoOperacional === 'LIBERADO_MONITORAMENTO') {
    const label = MON_LABEL[f.situacaoMonitoramento] || 'No Monitoramento';
    const tone = f.situacaoMonitoramento === 'ENTREGUE' || f.situacaoMonitoramento === 'FINALIZADO' ? 'green' : 'blue';
    return { label, tone };
  }
  if (f.situacaoOperacional && f.situacaoOperacional !== 'NAO_ENVIADO') {
    return { label: OP_LABEL[f.situacaoOperacional] || 'Na Expedição', tone: 'yellow' };
  }
  return { label: COM_LABEL[f.situacaoComercial] || 'No Comercial', tone: 'gray' };
}

export function formatIsoDateShort(iso: string): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}` : '';
}

/** Página onde o usuário abre esse frete (respeitando as permissões dele). */
export function freightSectionFor(user: Employee, f: ChatFreightSummaryDto): MenuSection | null {
  const released = f.situacaoOperacional === 'LIBERADO_MONITORAMENTO';
  const order: MenuSection[] = released
    ? ['fretes_ativos', 'fretes_expedicao', 'fretes_comercial', 'financeiro']
    : f.situacaoOperacional && f.situacaoOperacional !== 'NAO_ENVIADO'
    ? ['fretes_expedicao', 'fretes_comercial', 'fretes_ativos', 'financeiro']
    : ['fretes_comercial', 'fretes_expedicao', 'fretes_ativos', 'financeiro'];
  return order.find((s) => hasPagePermission(user, s)) || null;
}

// Cache compartilhado entre as conversas (evita buscar o mesmo protocolo várias vezes)
const cache = new Map<string, ChatFreightSummaryDto | null>();
const listeners = new Set<() => void>();

export function getCachedFreight(protocol: string): ChatFreightSummaryDto | null | undefined {
  return cache.get(protocol.toUpperCase());
}

export function rememberFreights(list: ChatFreightSummaryDto[]) {
  for (const f of list) cache.set(f.protocol.toUpperCase(), f);
  listeners.forEach((l) => l());
}

export async function resolveFreightProtocols(protocols: string[]): Promise<void> {
  const missing = [...new Set(protocols.map((p) => p.toUpperCase()))].filter((p) => !cache.has(p));
  if (missing.length === 0) return;
  for (const p of missing) cache.set(p, null); // marca como "consultado" (sem acesso ou inexistente fica null)
  try {
    const found = await apiChatResolveProtocols(missing);
    rememberFreights(found);
  } catch {
    for (const p of missing) cache.delete(p);
  }
  listeners.forEach((l) => l());
}

export function subscribeFreightCache(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
