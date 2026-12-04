// Chamadas das telas de Viagem consolidada (reaproveitam as rotas normais dos fretes).
import { getAuthHeaders } from '../../lib/serverApi';

let seq = 0;
export async function vReq<T = any>(url: string, body?: unknown, method?: string): Promise<T> {
  const r = await fetch(url, {
    method: method || (body === undefined ? 'GET' : 'POST'),
    credentials: 'include',
    headers: { ...getAuthHeaders(), 'x-idempotency-key': `vg-${Date.now()}-${++seq}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Não foi possível concluir.');
  return j as T;
}

export interface TripFreightRow {
  id: string;
  protocol: string;
  ordem: number;
  cliente: string;
  comercial: string;
  origem: string;
  destino: string;
  enderecoColeta: string;
  enderecoEntrega: string;
  pesoKg: number;
  operacional: string;
  monitoramento: string;
  motoristaAplicado: boolean;
  documentosPendentes: string[];
  canhotoConferido: boolean;
  entregaComprovadaEm: string;
  ocorrenciasAbertas: number;
  margemNegativa?: boolean;
  outroVendedor?: boolean;
  valorClienteCentavos?: number;
  parteMotoristaCentavos?: number;
  margemCentavos?: number;
}

export interface TripRow {
  id: string;
  protocol: string;
  status: 'MONTAGEM' | 'COLETA' | 'EM_VIAGEM' | 'CONCLUIDA' | 'CANCELADA';
  progresso: { done: number; total: number };
  motoristaNome: string;
  motoristaCpf?: string;
  motoristaTelefone: string;
  transportadorNome: string;
  placaVeiculo: string;
  placaCarreta: string;
  modalidadeExecucao: string;
  rateioModo: string;
  condicoesPagamento: string;
  criadaPorNome: string;
  criadaEmFormatado: string;
  historico: { emFormatado: string; porNome: string; texto: string }[];
  pesoTotalKg: number;
  margemNegativa?: boolean;
  vendedores: string[];
  valorMotoristaCentavos?: number;
  valorClientesCentavos?: number;
  margemCentavos?: number;
  fretes: TripFreightRow[];
}

export const brl = (c?: number) => ((c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** "6.000,50" ou "6000.5" → centavos */
export function parseBrl(input: string): number {
  const s = String(input || '').replace(/[^\d,.-]/g, '');
  if (!s) return 0;
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  return Math.round((Number(normalized) || 0) * 100);
}

export const MON_LABEL: Record<string, string> = {
  NAO_LIBERADO: 'Na Expedição',
  NOVO_PARA_CARREGAR: 'Aguardando ida à coleta',
  EM_DESLOCAMENTO_COLETA: 'Indo para a coleta',
  NO_LOCAL_COLETA: 'Na coleta (carregando)',
  AGUARDANDO_EMISSAO: 'Carregado · documentos',
  CARREGADO_EM_TRANSPORTE: 'Em transporte',
  NO_LOCAL_ENTREGA: 'No local de entrega',
  ENTREGUE: 'Entregue',
  FINALIZADO: 'Finalizado',
  DEVOLVIDO_EXPEDICAO: 'Devolvido à Expedição',
  CANCELADO: 'Cancelado',
};

export const navigateTo = (section: string, recordId?: string) =>
  window.dispatchEvent(new CustomEvent('rodovar:workspace-navigate', { detail: { section, ...(recordId ? { recordId } : {}) } }));

export const readFileAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo.'));
    reader.readAsDataURL(file);
  });
