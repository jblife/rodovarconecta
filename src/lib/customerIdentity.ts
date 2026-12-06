// Identidade única do cliente: o mesmo cliente nunca vira dois cadastros.
// - CNPJ/CPF válido manda: mesmo documento = mesmo cliente (com ou sem pontuação).
// - Sem documento, o nome é comparado "limpo": sem acento, pontuação e sufixos (LTDA, S.A., ME, EPP...).
// - Nomes parecidos (erro de digitação, abreviação) viram "possível duplicado" para alguém confirmar.
import { isValidCNPJ, isValidCPF, onlyDigits } from './brDocs';

const LEGAL_SUFFIX = new Set(['LTDA', 'LTD', 'LIMITADA', 'SA', 'S', 'A', 'ME', 'EPP', 'EIRELI', 'EIRELLI', 'MEI', 'CIA', 'COMPANHIA', 'SLU', 'SS', 'INC', 'CO', 'E']);
const STOP = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E']);

/** Nome comparável: "Ambev S.A." → "AMBEV"; "Petroquímica Bahia Ltda." → "PETROQUIMICA BAHIA". */
export function companyKey(name: unknown): string {
  const tokens = String(name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/&/g, ' E ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  while (tokens.length > 1 && LEGAL_SUFFIX.has(tokens[tokens.length - 1])) tokens.pop();
  return tokens.join(' ');
}

/** Documento só conta se for válido (CNPJ de 14 ou CPF de 11 dígitos com dígito verificador certo). */
export function docKey(v: unknown): string {
  const d = onlyDigits(v);
  if (d.length === 14 && isValidCNPJ(d)) return d;
  if (d.length === 11 && isValidCPF(d)) return d;
  return '';
}

/** Raiz do CNPJ (8 primeiros dígitos): mesma empresa, outra filial. */
export const cnpjRoot = (doc: string) => (doc.length === 14 ? doc.slice(0, 8) : '');

const bigrams = (s: string) => {
  const t = s.replace(/\s+/g, '');
  const out = new Map<string, number>();
  for (let i = 0; i < t.length - 1; i++) out.set(t.slice(i, i + 2), (out.get(t.slice(i, i + 2)) || 0) + 1);
  return out;
};

/** Semelhança entre dois nomes de empresa (0 a 1). */
export function nameSimilarity(a: unknown, b: unknown): number {
  const ka = companyKey(a);
  const kb = companyKey(b);
  if (!ka || !kb) return 0;
  if (ka === kb) return 1;
  const ta = ka.split(' ').filter((t) => !STOP.has(t));
  const tb = kb.split(' ').filter((t) => !STOP.has(t));
  // "AMBEV" x "AMBEV BEBIDAS": um contém o outro e começam igual
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (short.length && short[0] === long[0] && short[0].length >= 4 && short.every((t) => long.includes(t))) return 0.9;
  // Erro de digitação: coeficiente de Dice sobre pares de letras
  const full = dice(ta.join(' '), tb.join(' '));
  // Erro de digitação + palavra a mais no fim ("Petroquimca Bahia" x "Petroquímica Bahia Química")
  const head = short.length >= 2 && short.length < long.length ? dice(short.join(' '), long.slice(0, short.length).join(' ')) * 0.95 : 0;
  return Math.round(Math.max(full, head) * 100) / 100;
}

function dice(a: string, b: string): number {
  const ba = bigrams(a);
  const bb = bigrams(b);
  let inter = 0;
  let total = 0;
  for (const [g, n] of ba) {
    inter += Math.min(n, bb.get(g) || 0);
    total += n;
  }
  for (const n of bb.values()) total += n;
  return total ? (2 * inter) / total : 0;
}

export const SIMILAR_THRESHOLD = 0.82;

export interface CustomerIdentity {
  key: string;
  nome: string;
  doc: string;
}

export type CustomerCheckStatus = 'NOVO' | 'EXISTENTE' | 'FILIAL' | 'POSSIVEL_DUPLICADO' | 'DOC_INVALIDO';

export interface CustomerCheck<T extends CustomerIdentity = CustomerIdentity> {
  status: CustomerCheckStatus;
  mensagem: string;
  cliente?: T;
  candidatos: (T & { semelhanca: number; motivo: string })[];
}

/** Confere um cliente digitado contra a carteira inteira. */
export function checkCustomer<T extends CustomerIdentity>(input: { nome?: string; doc?: string }, carteira: T[]): CustomerCheck<T> {
  const rawDoc = onlyDigits(input.doc);
  const doc = docKey(rawDoc);
  const nome = String(input.nome || '').trim();
  if (rawDoc && !doc) return { status: 'DOC_INVALIDO', mensagem: 'CPF/CNPJ inválido: confira os números.', candidatos: [] };

  if (doc) {
    const same = carteira.find((c) => c.doc === doc);
    if (same) return { status: 'EXISTENTE', mensagem: `Este documento já é do cliente ${same.nome}.`, cliente: same, candidatos: [] };
    const root = cnpjRoot(doc);
    const filial = root ? carteira.find((c) => cnpjRoot(c.doc) === root) : undefined;
    if (filial) return { status: 'FILIAL', mensagem: `Mesma empresa de ${filial.nome} (outra filial).`, cliente: filial, candidatos: [] };
  }

  const k = companyKey(nome);
  if (!k) return { status: 'NOVO', mensagem: '', candidatos: [] };
  const scored = carteira
    .map((c) => ({ c, s: nameSimilarity(nome, c.nome) }))
    .filter((x) => x.s >= SIMILAR_THRESHOLD)
    .sort((a, b) => b.s - a.s);
  const exact = scored.find((x) => x.s === 1);
  // Mesmo nome e sem conflito de documento: é o mesmo cliente
  if (exact && (!doc || !exact.c.doc)) return { status: 'EXISTENTE', mensagem: `Cliente já cadastrado: ${exact.c.nome}.`, cliente: exact.c, candidatos: [] };
  const candidatos = scored.slice(0, 3).map(({ c, s }) => ({
    ...c,
    semelhanca: s,
    motivo: s === 1 ? 'Mesmo nome, outro CNPJ' : 'Nome parecido',
  }));
  if (candidatos.length) return { status: 'POSSIVEL_DUPLICADO', mensagem: `Parece com ${candidatos[0].nome}. É o mesmo cliente?`, candidatos };
  return { status: 'NOVO', mensagem: 'Cliente novo: será criado ao salvar o frete.', candidatos: [] };
}

/** Pares que parecem o mesmo cliente dentro da carteira (para a tela "Possíveis duplicados"). */
export function findDuplicatePairs<T extends CustomerIdentity>(carteira: T[], ignorar: Set<string> = new Set(), max = 40) {
  const out: { a: T; b: T; semelhanca: number; motivo: string }[] = [];
  for (let i = 0; i < carteira.length; i++) {
    for (let j = i + 1; j < carteira.length; j++) {
      const a = carteira[i];
      const b = carteira[j];
      if (ignorar.has(pairId(a.key, b.key))) continue;
      if (a.doc && b.doc && a.doc !== b.doc) {
        if (cnpjRoot(a.doc) && cnpjRoot(a.doc) === cnpjRoot(b.doc)) out.push({ a, b, semelhanca: 1, motivo: 'Mesma empresa (filiais diferentes)' });
        continue; // documentos diferentes e empresas diferentes: não são duplicados
      }
      const s = nameSimilarity(a.nome, b.nome);
      if (s >= SIMILAR_THRESHOLD) out.push({ a, b, semelhanca: s, motivo: s === 1 ? 'Mesmo nome' : 'Nome parecido' });
    }
  }
  return out.sort((x, y) => y.semelhanca - x.semelhanca).slice(0, max);
}

export const pairId = (a: string, b: string) => [a, b].sort().join('|');
