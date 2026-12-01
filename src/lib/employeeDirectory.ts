// Diretório de colaboradores para empresas grandes.
// Até alguns milhares de pessoas, a lista completa vem em /api/employees (truncated = false).
// Acima disso, ela traz só um subconjunto prioritário e as telas buscam no servidor.
import { useEffect, useState } from 'react';
import type { Employee } from '../types';
import { getAuthHeaders } from './serverApi';

export interface EmployeesMeta {
  total: number;
  truncated: boolean;
}

export interface EmployeeStats {
  total: number;
  active: number;
  pending: number;
  inactive: number;
  firstAccess: number;
  recent: number;
  leaders: number;
  byDepartment: Record<string, number>;
  departments: string[];
}

const EVENT = 'rodovar:employees-meta';
let meta: EmployeesMeta = { total: 0, truncated: false };

export function setEmployeesMeta(json: any) {
  const list = Array.isArray(json?.employees) ? json.employees : [];
  meta = { total: Number(json?.total) || list.length, truncated: Boolean(json?.truncated) };
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
}

export function getEmployeesMeta(): EmployeesMeta {
  return meta;
}

export function useEmployeesMeta(): EmployeesMeta {
  const [m, setM] = useState(meta);
  useEffect(() => {
    const sync = () => setM({ ...meta });
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  return m;
}

export async function searchEmployees(params: {
  q?: string;
  department?: string;
  status?: string;
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
}): Promise<{ employees: Employee[]; total: number }> {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.department && params.department !== 'Todos') qs.set('department', params.department);
  if (params.status) qs.set('status', params.status);
  qs.set('limit', String(params.limit ?? 40));
  qs.set('offset', String(params.offset ?? 0));
  const res = await fetch(`/api/employees/search?${qs}`, { headers: getAuthHeaders(), credentials: 'include', signal: params.signal });
  if (!res.ok) throw new Error('Não foi possível buscar colaboradores.');
  const json = await res.json();
  return { employees: json.employees || [], total: Number(json.total) || 0 };
}

export async function fetchEmployeeStats(signal?: AbortSignal): Promise<EmployeeStats | null> {
  const res = await fetch('/api/employees/stats', { headers: getAuthHeaders(), credentials: 'include', signal });
  if (!res.ok) return null;
  return res.json();
}

/**
 * Atualizações automáticas (polling) adaptadas ao tamanho da empresa: com lista parcial (milhares de
 * pessoas), cada atualização acontece com intervalo 4x maior, para o servidor aguentar todos ao mesmo tempo.
 * Uso: const gate = createPollGate(); setInterval(() => { if (gate()) carregar(); }, 20000);
 */
export const LARGE_COMPANY_POLL_FACTOR = 4;
export function createPollGate(): () => boolean {
  let tick = 0;
  return () => {
    tick++;
    if (!meta.truncated) return true;
    return tick % LARGE_COMPANY_POLL_FACTOR === 0;
  };
}
