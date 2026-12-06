// Validação universal de documentos e contatos brasileiros (usada nas telas e no servidor).
// Recusa números inventados: CPF/CNPJ pelos dígitos verificadores, telefone com DDD real,
// placa antiga/Mercosul, CEP, e-mail e chave PIX conforme o tipo.

export const onlyDigits = (v: unknown) => String(v ?? '').replace(/\D/g, '');

export function isValidCPF(v: unknown): boolean {
  const d = onlyDigits(v);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const len of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const check = ((sum * 10) % 11) % 10;
    if (check !== Number(d[len])) return false;
  }
  return true;
}

export function isValidCNPJ(v: unknown): boolean {
  const d = onlyDigits(v);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const calc = (len: number) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = w.reduce((s, wi, i) => s + wi * Number(d[i]), 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

export const isValidCpfOrCnpj = (v: unknown) => {
  const d = onlyDigits(v);
  return d.length === 11 ? isValidCPF(d) : d.length === 14 ? isValidCNPJ(d) : false;
};

/** DDDs em uso no Brasil (Anatel). */
const DDD = new Set([11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28, 31, 32, 33, 34, 35, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48, 49, 51, 53, 54, 55, 61, 62, 63, 64, 65, 66, 67, 68, 69, 71, 73, 74, 75, 77, 79, 81, 82, 83, 84, 85, 86, 87, 88, 89, 91, 92, 93, 94, 95, 96, 97, 98, 99]);

/** Telefone fixo (10 dígitos) ou celular (11 dígitos começando com 9), com DDD real; aceita +55. */
export function isValidPhoneBR(v: unknown): boolean {
  let d = onlyDigits(v);
  if (d.length === 13 && d.startsWith('55')) d = d.slice(2);
  if (d.length !== 10 && d.length !== 11) return false;
  if (!DDD.has(Number(d.slice(0, 2)))) return false;
  const n = d.slice(2);
  if (/^(\d)\1+$/.test(n)) return false;
  if (d.length === 11) return n[0] === '9';
  return /^[2-5]/.test(n);
}

export const isValidCEP = (v: unknown) => {
  const d = onlyDigits(v);
  return d.length === 8 && !/^(\d)\1{7}$/.test(d);
};

/** Placa antiga (ABC1234) ou Mercosul (ABC1D23). */
export const isValidPlaca = (v: unknown) => /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''));

export const isValidEmail = (v: unknown) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(String(v ?? '').trim());

export type PixKeyType = 'CPF/CNPJ' | 'CPF' | 'CNPJ' | 'Telefone' | 'E-mail' | 'Aleatória' | string;

/** Chave PIX coerente com o tipo escolhido. */
export function isValidPixKey(type: PixKeyType, key: unknown): boolean {
  const k = String(key ?? '').trim();
  const t = String(type || '').toLowerCase();
  if (!k) return false;
  if (t.includes('cpf') || t.includes('cnpj')) return isValidCpfOrCnpj(k);
  if (t.includes('tel') || t.includes('celular')) return isValidPhoneBR(k);
  if (t.includes('mail')) return isValidEmail(k);
  if (t.includes('aleat') || t.includes('evp')) return /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(k);
  return isValidCpfOrCnpj(k) || isValidPhoneBR(k) || isValidEmail(k) || /^[0-9a-f-]{32,36}$/i.test(k);
}

// ---- Máscaras ---------------------------------------------------------------
export function formatCPF(v: unknown) {
  const d = onlyDigits(v).slice(0, 11);
  return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}
export function formatCNPJ(v: unknown) {
  const d = onlyDigits(v).slice(0, 14);
  return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
}
export const formatCpfOrCnpj = (v: unknown) => (onlyDigits(v).length > 11 ? formatCNPJ(v) : formatCPF(v));
export function formatPhoneBR(v: unknown) {
  const d = onlyDigits(v).slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}
export const formatCEP = (v: unknown) => onlyDigits(v).slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');
export const formatPlaca = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);

export type DocKind = 'cpf' | 'cnpj' | 'cpfCnpj' | 'phone' | 'cep' | 'placa' | 'email';

/** Validação + mensagem curta para a tela e para o servidor. */
export function checkDoc(kind: DocKind, value: unknown): { ok: boolean; message: string } {
  const v = String(value ?? '').trim();
  const msgs: Record<DocKind, [boolean, string, string]> = {
    cpf: [isValidCPF(v), 'CPF válido', 'CPF inválido (confira os números)'],
    cnpj: [isValidCNPJ(v), 'CNPJ válido', 'CNPJ inválido (confira os números)'],
    cpfCnpj: [isValidCpfOrCnpj(v), onlyDigits(v).length === 14 ? 'CNPJ válido' : 'CPF válido', onlyDigits(v).length > 11 ? 'CNPJ inválido' : 'CPF inválido'],
    phone: [isValidPhoneBR(v), 'Telefone válido', 'Telefone inválido (DDD + número; celular começa com 9)'],
    cep: [isValidCEP(v), 'CEP válido', 'CEP inválido'],
    placa: [isValidPlaca(v), 'Placa válida', 'Placa inválida (ABC1234 ou ABC1D23)'],
    email: [isValidEmail(v), 'E-mail válido', 'E-mail inválido'],
  };
  const [ok, good, bad] = msgs[kind];
  return { ok, message: ok ? good : bad };
}

export function formatDoc(kind: DocKind, v: unknown): string {
  switch (kind) {
    case 'cpf':
      return formatCPF(v);
    case 'cnpj':
      return formatCNPJ(v);
    case 'cpfCnpj':
      return formatCpfOrCnpj(v);
    case 'phone':
      return formatPhoneBR(v);
    case 'cep':
      return formatCEP(v);
    case 'placa':
      return formatPlaca(v);
    default:
      return String(v ?? '');
  }
}

// ---- Consultas oficiais (no navegador) ---------------------------------------
export interface CepResult {
  cep: string;
  logradouro: string;
  bairro: string;
  cidade: string;
  uf: string;
}

/** CEP → endereço (BrasilAPI, com ViaCEP de reserva). */
export async function lookupCEP(cep: string): Promise<CepResult | null> {
  const d = onlyDigits(cep);
  if (!isValidCEP(d)) return null;
  try {
    const r = await fetch(`https://brasilapi.com.br/api/cep/v1/${d}`);
    if (r.ok) {
      const j = await r.json();
      return { cep: d, logradouro: j.street || '', bairro: j.neighborhood || '', cidade: j.city || '', uf: j.state || '' };
    }
  } catch {
    /* tenta o ViaCEP */
  }
  try {
    const r = await fetch(`https://viacep.com.br/ws/${d}/json/`);
    const j = await r.json();
    if (j.erro) return null;
    return { cep: d, logradouro: j.logradouro || '', bairro: j.bairro || '', cidade: j.localidade || '', uf: j.uf || '' };
  } catch {
    return null;
  }
}

export interface CnpjResult {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string;
  situacao: string;
  ativa: boolean;
  cidade: string;
  uf: string;
  telefone: string;
}

/** CNPJ na Receita Federal (BrasilAPI): razão social e situação cadastral. */
export async function lookupCNPJ(cnpj: string): Promise<CnpjResult | null> {
  const d = onlyDigits(cnpj);
  if (!isValidCNPJ(d)) return null;
  try {
    const r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${d}`);
    if (!r.ok) return null;
    const j = await r.json();
    const situacao = String(j.descricao_situacao_cadastral || '').toUpperCase();
    return {
      cnpj: d,
      razaoSocial: j.razao_social || '',
      nomeFantasia: j.nome_fantasia || '',
      situacao,
      ativa: situacao === 'ATIVA',
      cidade: j.municipio || '',
      uf: j.uf || '',
      telefone: j.ddd_telefone_1 || '',
    };
  } catch {
    return null;
  }
}

/**
 * Servidor: confere campos de documento enviados (vazios são aceitos; preenchidos precisam ser válidos).
 * Devolve a primeira mensagem de erro ou null.
 */
export function firstInvalidDoc(fields: { label: string; kind: DocKind; value: unknown }[]): string | null {
  for (const f of fields) {
    const v = String(f.value ?? '').trim();
    if (!v) continue;
    if (!checkDoc(f.kind, v).ok) return `${f.label} inválido: ${v}. Confira os números (o sistema não aceita documentos inventados).`;
  }
  return null;
}
