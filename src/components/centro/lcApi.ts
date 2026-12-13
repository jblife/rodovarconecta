// Centro Logístico: tipos da tela, chamadas ao servidor e utilidades (fotos, datas).
import { getAuthHeaders } from '../../lib/serverApi';
import type { LcUnitId, LcVolumeStatus } from '../../lib/logisticsCenter';

export async function lcReq<T = any>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Não foi possível concluir.');
  return j as T;
}

export interface LcEventRow {
  emFormatado: string;
  porNome: string;
  tipo: string;
  texto: string;
  fotos?: string[];
}

export interface LcVolumeRow {
  id: string;
  codigo: string;
  unidade: LcUnitId;
  status: LcVolumeStatus;
  endereco: string;
  zona: string;
  freightId?: string;
  protocolo?: string;
  cte?: string;
  nfe?: string;
  cliente: string;
  clienteDoc?: string;
  vendedor?: string;
  descricao: string;
  quantidade: number;
  pesoKg: number;
  origem: string;
  destino: string;
  entradaEmFormatado: string;
  entradaPor: string;
  entradaTipo: string;
  avaria?: string;
  permanenciaHoras: number;
  radar: 'ok' | 'atencao' | 'critico' | null;
  eventos: LcEventRow[];
}

export interface LcMovementRow {
  id: string;
  tipo: 'ENTRADA' | 'SAIDA';
  emFormatado: string;
  porNome: string;
  motorista: string;
  placa: string;
  veiculo?: string;
  transportadora?: string;
  origemDestino: string;
  doca?: string;
  volumeIds: string[];
  fotos: string[];
  observacao?: string;
  motivo?: string;
}

export interface LcTransferRow {
  id: string;
  codigo: string;
  origem: LcUnitId;
  destino: LcUnitId;
  status: 'EM_TRANSITO' | 'RECEBIDA' | 'RECEBIDA_COM_DIVERGENCIA';
  saidaEmIso: string;
  saidaEmFormatado: string;
  saidaPor: string;
  previsaoChegadaIso: string;
  chegadaEmFormatado?: string;
  recebidaPor?: string;
  motorista: string;
  placa: string;
  veiculo?: string;
  faltas: string[];
  avariados: string[];
  fotosSaida: string[];
  fotosChegada: string[];
  observacao?: string;
  volumes: { id: string; codigo: string; cliente: string; destino: string; status: string; pesoKg: number }[];
}

export interface LcDashboard {
  unidade: { id: LcUnitId; nome: string; cidadeUf: string };
  unidades: { id: LcUnitId; nome: string; cidadeUf: string; volumes: number; ocupacao: number; chegando?: number }[];
  layout: { id: string; nome: string; tipo: string; descricao: string; posicoes: { id: string; volumes: number; radar: 'ok' | 'atencao' | 'critico' | null; destinos: string[] }[] }[];
  kpis: Record<string, number>;
  volumes: LcVolumeRow[];
  movimentos: LcMovementRow[];
  transferencias: LcTransferRow[];
  alertas: { tipo: string; texto: string; volumeId?: string; transferenciaId?: string }[];
}

export interface LcFreightOption {
  id: string;
  protocol: string;
  cliente: string;
  clienteDoc: string;
  cte: string;
  nfe: string;
  origem: string;
  destino: string;
  pesoKg: number;
  volumes: number;
  tipoCarga: string;
  motorista: string;
  placa: string;
  vendedor: string;
}

/** Reduz a foto no aparelho (máx. 1600 px, JPEG) antes de enviar: rápido até no 4G do galpão. */
export function compressPhoto(file: File, max = 1600, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível ler a foto.'));
    };
    img.src = url;
  });
}

export const kg = (n: number) => `${Math.round(n).toLocaleString('pt-BR')} kg`;
export const horas = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${Math.round(h)} h` : `${Math.floor(h / 24)} d ${Math.round(h % 24)} h`);

export const RADAR_STYLE: Record<'ok' | 'atencao' | 'critico', { cell: string; chip: string; label: string }> = {
  ok: { cell: 'bg-emerald-400/90 border-emerald-500', chip: 'bg-emerald-100 text-emerald-800', label: 'até 24 h' },
  atencao: { cell: 'bg-amber-400/90 border-amber-500', chip: 'bg-amber-100 text-amber-900', label: '24 a 72 h' },
  critico: { cell: 'bg-red-500/90 border-red-600 lc-pulse', chip: 'bg-red-100 text-red-700', label: 'mais de 72 h' },
};

/** Ficha do frete encontrada pelo CT-e (ou NF-e, protocolo, cliente): onde a mercadoria está agora. */
export interface LcFreteCteRow {
  id: string;
  protocol: string;
  cte: string;
  nfe: string;
  cliente: string;
  origem: string;
  destino: string;
  tipoCarga: string;
  pesoKg: number;
  volumesFrete: number;
  motorista: string;
  placa: string;
  vendedor: string;
  situacao: string;
  cancelado: boolean;
  resumo: string;
  volumes: (LcVolumeRow & { onde: string; entradaPlaca: string; saidaEmFormatado: string })[];
}
