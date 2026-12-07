// Grupos de transportadora no navegador (RODOVAR, VL, RCK e os cadastrados na Administração).
import { useEffect, useState } from 'react';
import { getAuthHeaders } from './serverApi';

export interface CarrierGroup {
  id: string;
  nome: string;
  rotulo: string;
  sigla: string;
  razaoSocial: string;
  cnpj: string;
  ie: string;
  endereco: string;
  telefone: string;
  logoDataUrl: string;
  padrao?: boolean;
  ativo: boolean;
  removida?: boolean;
  removidaEmIso?: string;
  removidaPor?: string;
  atualizadoEmIso?: string;
  atualizadoPor?: string;
}

const DEFAULTS: CarrierGroup[] = [
  { id: 'cg-rodovar', nome: 'RODOVAR', rotulo: 'RODOVAR LOGÍSTICA', sigla: 'RDV', razaoSocial: '', cnpj: '', ie: '', endereco: '', telefone: '', logoDataUrl: '', padrao: true, ativo: true },
  { id: 'cg-vl', nome: 'VL TRANSPORTES', rotulo: 'VL TRANSPORTES', sigla: 'VL', razaoSocial: '', cnpj: '', ie: '', endereco: '', telefone: '', logoDataUrl: '', padrao: true, ativo: true },
  { id: 'cg-rck', nome: 'RCK FLUX LOG LTDA', rotulo: 'RCK FLUX LOG LTDA', sigla: 'RCK', razaoSocial: '', cnpj: '', ie: '', endereco: '', telefone: '', logoDataUrl: '', padrao: true, ativo: true },
];
const EVENT = 'rodovar:carrier-groups-updated';
let cache: CarrierGroup[] = DEFAULTS;
let canManageCache = false;
let vinculadosCache: Record<string, number> = {};
let loading: Promise<void> | null = null;

export const getCachedCarrierGroups = () => cache;
export const findCarrierGroup = (nome?: string | null) => (nome ? cache.find((g) => g.nome.toUpperCase() === String(nome).toUpperCase()) : undefined);

export function loadCarrierGroups(force = false): Promise<void> {
  if (loading && !force) return loading;
  loading = fetch('/api/grupos-transportadora', { headers: getAuthHeaders() })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      if (j && Array.isArray(j.grupos) && j.grupos.length) {
        cache = j.grupos;
        canManageCache = !!j.canManage;
        vinculadosCache = j.vinculados || {};
        window.dispatchEvent(new Event(EVENT));
      }
    })
    .catch(() => {});
  return loading;
}

/** Grupos ativos (ou todos) que se atualizam quando a Administração cadastra/remove um grupo. */
export function useCarrierGroups(includeRemoved = false) {
  const [state, setState] = useState({ list: cache, canManage: canManageCache, vinculados: vinculadosCache });
  useEffect(() => {
    const sync = () => setState({ list: [...cache], canManage: canManageCache, vinculados: { ...vinculadosCache } });
    window.addEventListener(EVENT, sync);
    void loadCarrierGroups();
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  return { ...state, groups: includeRemoved ? state.list : state.list.filter((g) => g.ativo && !g.removida), reload: () => loadCarrierGroups(true) };
}
