// RH · Gestão de Pessoas: chamadas ao servidor e utilidades da tela.
import { useEffect, useState } from 'react';
import { getAuthHeaders } from '../../lib/serverApi';

export async function rhReq<T = any>(url: string, body?: unknown, method?: string): Promise<T> {
  const r = await fetch(url, {
    method: method || (body === undefined ? 'GET' : 'POST'),
    credentials: 'include',
    headers: getAuthHeaders(),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Não foi possível concluir.');
  return j as T;
}

export type RhStatus = 'ATIVO' | 'FERIAS' | 'AFASTADO' | 'DESLIGADO';
export type RhContrato = 'CLT' | 'PJ' | 'ESTAGIO' | 'TEMPORARIO' | 'AUTONOMO';

export interface RhPayslip {
  id: string;
  employeeId: string;
  competencia: string;
  fileId: string;
  fileName: string;
  bytes: number;
  enviadoEm: string;
  enviadoPor: string;
  visualizadoEm?: string;
}

export interface RhEmployee {
  id: string;
  userId?: string;
  nome: string;
  fotoId?: string;
  /** Foto escolhida pelo colaborador na própria conta (tem prioridade no cartão). */
  fotoConta?: string;
  cpf?: string;
  rg?: string;
  nascimento?: string;
  telefone?: string;
  email?: string;
  endereco?: string;
  cargo?: string;
  setor?: string;
  unidade?: string;
  admissao?: string;
  contrato: RhContrato;
  salarioCentavos?: number;
  banco?: string;
  pix?: string;
  emergenciaNome?: string;
  emergenciaTelefone?: string;
  status: RhStatus;
  criadoEm: string;
  atualizadoEm: string;
  historico: { em: string; por: string; texto: string }[];
  completo: number;
  contracheques: RhPayslip[];
}

export interface RhPainel {
  competenciaAtual: string;
  funcionarios: RhEmployee[];
  usuariosSemFicha: { id: string; name: string; email: string; department: string; roleTitle: string; location: string }[];
  kpis: { total: number; ativos: number; ferias: number; afastados: number; aniversariantes: number; contrachequesMes: number; cadastrosIncompletos: number };
}

export const STATUS_INFO: Record<RhStatus, { label: string; cls: string; dot: string }> = {
  ATIVO: { label: 'Ativo', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500' },
  FERIAS: { label: 'Férias', cls: 'bg-sky-50 text-sky-700 border-sky-200', dot: 'bg-sky-500' },
  AFASTADO: { label: 'Afastado', cls: 'bg-amber-50 text-amber-700 border-amber-200', dot: 'bg-amber-500' },
  DESLIGADO: { label: 'Desligado', cls: 'bg-slate-100 text-slate-500 border-slate-200', dot: 'bg-slate-400' },
};
export const CONTRATO_LABEL: Record<RhContrato, string> = { CLT: 'CLT', PJ: 'PJ', ESTAGIO: 'Estágio', TEMPORARIO: 'Temporário', AUTONOMO: 'Autônomo' };

export const competenciaLabel = (c: string) => {
  const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  return `${meses[Number(c.slice(5, 7)) - 1] || '?'}/${c.slice(0, 4)}`;
};
export const brDate = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');
export const initials = (nome: string) => nome.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
export const money = (c?: number) => (c === undefined ? '—' : (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));

/** Tempo de casa a partir da admissão (ex.: "3a 2m"). */
export function tempoDeCasa(iso?: string): string {
  if (!iso) return '';
  const a = new Date(`${iso}T12:00:00`);
  const n = new Date();
  let m = (n.getFullYear() - a.getFullYear()) * 12 + n.getMonth() - a.getMonth();
  if (n.getDate() < a.getDate()) m--;
  if (m < 0) return '';
  if (m < 1) return 'novo';
  return m >= 12 ? `${Math.floor(m / 12)}a${m % 12 ? ` ${m % 12}m` : ''}` : `${m}m`;
}

/** Arquivo protegido (foto ou PDF) como URL local do navegador. */
export function useRhFile(fileId?: string) {
  const [url, setUrl] = useState<string>('');
  useEffect(() => {
    if (!fileId) {
      setUrl('');
      return;
    }
    let alive = true;
    let obj = '';
    fetch(`/api/rh/arquivos/${encodeURIComponent(fileId)}`, { credentials: 'include', headers: getAuthHeaders() })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (!alive || !b) return;
        obj = URL.createObjectURL(b);
        setUrl(obj);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (obj) URL.revokeObjectURL(obj);
    };
  }, [fileId]);
  return url;
}

export async function openRhFile(fileId: string, fileName: string, download = false) {
  const r = await fetch(`/api/rh/arquivos/${encodeURIComponent(fileId)}`, { credentials: 'include', headers: getAuthHeaders() });
  if (!r.ok) throw new Error('Não foi possível abrir o arquivo.');
  const url = URL.createObjectURL(await r.blob());
  if (download) {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
  } else window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Foto reduzida para 640 px (JPEG) antes do envio. */
export function photoToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const src = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, 640 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(src);
      resolve(c.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => reject(new Error('Imagem inválida.'));
    img.src = src;
  });
}

export const fileToDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    fr.readAsDataURL(file);
  });
