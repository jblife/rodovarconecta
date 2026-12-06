// Unidades (filiais) no navegador: lista carregada do servidor e usada nos fretes e na Ordem de Coleta.
import { useEffect, useState } from 'react';
import { getAuthHeaders } from './serverApi';

export interface OperationalUnitRecord {
  id: string;
  nome: string;
  sigla: string;
  uf: string;
  cidade: string;
  cnpj: string;
  ie: string;
  endereco: string;
  telefone: string;
  logoDataUrl: string;
  fotoDataUrl?: string;
  ativo: boolean;
  removida?: boolean;
  removidaEmIso?: string;
  removidaPor?: string;
  atualizadoEmIso?: string;
  atualizadoPor?: string;
}

const DEFAULTS: OperationalUnitRecord[] = [
  { id: 'unit-ssa', nome: 'BA - Salvador', sigla: 'SSA-BA', uf: 'BA', cidade: 'Salvador', cnpj: '', ie: '', endereco: '', telefone: '', logoDataUrl: '', ativo: true },
  { id: 'unit-gru', nome: 'SP - Guarulhos', sigla: 'GRU-SP', uf: 'SP', cidade: 'Guarulhos', cnpj: '', ie: '', endereco: '', telefone: '', logoDataUrl: '', ativo: true },
];

let cache: OperationalUnitRecord[] = DEFAULTS;
let canManageCache = false;
let loading: Promise<void> | null = null;
const EVENT = 'rodovar:units-updated';

export function getCachedUnits(): OperationalUnitRecord[] {
  return cache;
}

export function findUnit(value?: string | null): OperationalUnitRecord | undefined {
  if (!value) return undefined;
  const v = value.trim().toLowerCase();
  return cache.find((u) => u.nome.toLowerCase() === v || u.sigla.toLowerCase() === v || u.id === value);
}

export const UNIT_UNAVAILABLE_LABEL = 'FILIAL INDISPONÍVEL NO FRETE VINCULADO';

/** true quando o frete aponta para uma filial que foi removida da Administração. */
export function isUnitUnavailable(value?: string | null): boolean {
  if (!value) return false;
  const v = value.trim().toLowerCase();
  return cache.some((u) => u.removida && u.nome.toLowerCase() === v);
}

export function loadOperationalUnits(force = false): Promise<void> {
  if (loading && !force) return loading;
  loading = fetch('/api/unidades', { headers: getAuthHeaders() })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      if (j && Array.isArray(j.unidades) && j.unidades.length) {
        cache = j.unidades;
        canManageCache = !!j.canManage;
        window.dispatchEvent(new Event(EVENT));
      }
    })
    .catch(() => {});
  return loading;
}

/** Lista de unidades (ativas por padrão) que se atualiza quando alguém cadastra/edita uma filial. */
export function useOperationalUnits(includeInactive = false) {
  const [units, setUnits] = useState<OperationalUnitRecord[]>(cache);
  const [canManage, setCanManage] = useState(canManageCache);
  useEffect(() => {
    const sync = () => {
      setUnits([...cache]);
      setCanManage(canManageCache);
    };
    window.addEventListener(EVENT, sync);
    void loadOperationalUnits();
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  return { units: includeInactive ? units : units.filter((u) => u.ativo && !u.removida), canManage, reload: () => loadOperationalUnits(true) };
}

/** Re-renderiza quando a lista de filiais muda (para o aviso de filial indisponível aparecer na hora). */
export function useUnitsVersion(): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    const sync = () => setV((n) => n + 1);
    window.addEventListener(EVENT, sync);
    void loadOperationalUnits();
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  return v;
}
