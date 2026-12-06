// Capa do cliente: acha a capa mesmo quando o nome do cliente vem escrito de jeitos diferentes
// ("AMBEV S.A.", "Ambev SA", "ambev"). Usado no navegador (cartões de frete) e no servidor (Clientes).
export const coverExactKey = (name: string) =>
  String(name || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');

const SUFFIX = /\b(ltda|s\s*\/?\s*a|sa|me|epp|eireli|mei|cia)\b/g;

export function coverLooseKey(name: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[.,\-_/()&]+/g, ' ')
    .replace(SUFFIX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface CoverLike {
  key: string;
  customer?: string;
  dataUrl: string;
  updatedAt?: string;
}

/** Capa do cliente: primeiro o nome exato; senão o nome "limpo" igual (a mais recente). */
export function findCustomerCover<T extends CoverLike>(covers: T[] | undefined, customer: string): T | undefined {
  const list = covers || [];
  const exact = list.find((c) => c.key === coverExactKey(customer));
  if (exact) return exact;
  const loose = coverLooseKey(customer);
  if (!loose) return undefined;
  return list
    .filter((c) => coverLooseKey(c.customer || c.key) === loose)
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0];
}
