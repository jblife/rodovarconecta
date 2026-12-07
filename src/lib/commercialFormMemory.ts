/**
 * Memória do cadastro comercial (fica no navegador, separada por funcionário).
 * - Clientes: último cadastro usado para cada cliente (CNPJ, contato, rota e carga),
 *   para preencher o formulário ao escolher um cliente já atendido.
 * - Preferências: transportadora, unidade, origem comercial, modalidade e condições
 *   usadas no último frete, aplicadas como padrão no próximo "Novo frete".
 */

export type CommercialClientMemory = {
  cliente: string;
  cnpj: string;
  contato: string;
  origemCidadeUf?: string;
  enderecoColeta?: string;
  destinoCidadeUf?: string;
  enderecoEntrega?: string;
  tipoCarga?: string;
  veiculoNecessario?: string;
  updatedAtIso?: string;
};

export type CommercialFormDefaults = {
  empresaMarca?: string;
  unidadeOperacional?: string;
  origemComercial?: string;
  modalidadeExecucao?: string;
  condicoesComerciais?: string;
};

const MAX_CLIENTS = 80;
const clientsKey = (userId: string) => `rodovar_comercial_clientes_v1:${userId}`;
const defaultsKey = (userId: string) => `rodovar_comercial_padroes_v1:${userId}`;

function readJson<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined') return fallback;
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Armazenamento cheio ou bloqueado: a memória é só uma conveniência.
  }
}

export const normalizeClientKey = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

export function loadClientMemory(userId: string): CommercialClientMemory[] {
  const list = readJson<CommercialClientMemory[]>(clientsKey(userId), []);
  return Array.isArray(list) ? list.filter((c) => c && typeof c.cliente === 'string' && c.cliente.trim()) : [];
}

export function rememberClient(userId: string, entry: CommercialClientMemory) {
  const name = entry.cliente.trim();
  if (!name) return;
  const key = normalizeClientKey(name);
  const rest = loadClientMemory(userId).filter((c) => normalizeClientKey(c.cliente) !== key);
  writeJson(
    clientsKey(userId),
    [{ ...entry, cliente: name, updatedAtIso: new Date().toISOString() }, ...rest].slice(0, MAX_CLIENTS)
  );
}

export function loadFormDefaults(userId: string): CommercialFormDefaults {
  const value = readJson<CommercialFormDefaults>(defaultsKey(userId), {});
  return value && typeof value === 'object' ? value : {};
}

export function rememberFormDefaults(userId: string, defaults: CommercialFormDefaults) {
  writeJson(defaultsKey(userId), defaults);
}

/** Motoristas já usados pelo Comercial: escolher um preenche os dados do motorista no novo frete. */
export type CommercialDriverMemory = {
  nome: string;
  telefone?: string;
  emergenciaNome?: string;
  emergenciaTelefone?: string;
  favorecidoPagamento?: string;
  tipoChavePix?: string;
  chavePix?: string;
  bancoPagamento?: string;
  placa?: string;
  ultimaRota?: string;
  usos?: number;
  updatedAtIso?: string;
};

const MAX_DRIVERS = 120;
const driversKey = (userId: string) => `rodovar_comercial_motoristas_v1:${userId}`;

export function loadDriverMemory(userId: string): CommercialDriverMemory[] {
  const list = readJson<CommercialDriverMemory[]>(driversKey(userId), []);
  return Array.isArray(list) ? list.filter((d) => d && typeof d.nome === 'string' && d.nome.trim()) : [];
}

export function rememberDriver(userId: string, entry: CommercialDriverMemory) {
  const nome = entry.nome.trim();
  if (!nome) return;
  const key = normalizeClientKey(nome);
  const all = loadDriverMemory(userId);
  const prev = all.find((d) => normalizeClientKey(d.nome) === key);
  const rest = all.filter((d) => normalizeClientKey(d.nome) !== key);
  const clean = Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== '' && v !== undefined));
  writeJson(
    driversKey(userId),
    [{ ...prev, ...clean, nome, usos: (prev?.usos || 0) + 1, updatedAtIso: new Date().toISOString() }, ...rest].slice(0, MAX_DRIVERS)
  );
}

export function forgetDriver(userId: string, nome: string) {
  const key = normalizeClientKey(nome);
  writeJson(driversKey(userId), loadDriverMemory(userId).filter((d) => normalizeClientKey(d.nome) !== key));
}
