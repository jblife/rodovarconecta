// Lista de todas as cidades do Brasil (IBGE), para o campo Cidade/UF de origem e destino.
// Busca uma vez no serviço público do IBGE e guarda em data/cache, então depois funciona sem internet.
// Se o IBGE não responder e ainda não houver cópia, devolve as capitais e tenta de novo mais tarde.
import fs from 'node:fs';
import path from 'node:path';
import type { Express } from 'express';
import { resolveDataRoot } from './dataRoot.ts';

const IBGE_URL = 'https://servicodados.ibge.gov.br/api/v1/localidades/municipios?view=nivelado';
const RETRY_MS = 10 * 60 * 1000;

/** [nome, UF, capital?] */
export type BrCity = [string, string, 0 | 1];

const CAPITAIS: Array<[string, string]> = [
  ['Rio Branco', 'AC'], ['Maceió', 'AL'], ['Macapá', 'AP'], ['Manaus', 'AM'], ['Salvador', 'BA'],
  ['Fortaleza', 'CE'], ['Brasília', 'DF'], ['Vitória', 'ES'], ['Goiânia', 'GO'], ['São Luís', 'MA'],
  ['Cuiabá', 'MT'], ['Campo Grande', 'MS'], ['Belo Horizonte', 'MG'], ['Belém', 'PA'], ['João Pessoa', 'PB'],
  ['Curitiba', 'PR'], ['Recife', 'PE'], ['Teresina', 'PI'], ['Rio de Janeiro', 'RJ'], ['Natal', 'RN'],
  ['Porto Alegre', 'RS'], ['Porto Velho', 'RO'], ['Boa Vista', 'RR'], ['Florianópolis', 'SC'], ['São Paulo', 'SP'],
  ['Aracaju', 'SE'], ['Palmas', 'TO'],
];
const capitalKey = new Set(CAPITAIS.map(([n, uf]) => `${n}|${uf}`));
const fallback: BrCity[] = CAPITAIS.map(([n, uf]) => [n, uf, 1]);

const cacheFile = () => path.join(resolveDataRoot(), 'data', 'cache', 'cidades-ibge.json');

let cities: BrCity[] | null = null;
let loading: Promise<void> | null = null;
let lastFail = 0;

/** Converte a resposta do IBGE (formato "nivelado" ou o normal) na lista compacta. */
export function parseIbgeMunicipios(raw: unknown): BrCity[] {
  if (!Array.isArray(raw)) return [];
  const out: BrCity[] = [];
  const seen = new Set<string>();
  for (const m of raw as Array<Record<string, any>>) {
    const nome = String(m?.['municipio-nome'] ?? m?.nome ?? '').trim();
    const uf = String(
      m?.['UF-sigla'] ?? m?.microrregiao?.mesorregiao?.UF?.sigla ?? m?.['regiao-imediata']?.['regiao-intermediaria']?.UF?.sigla ?? '',
    )
      .trim()
      .toUpperCase();
    if (!nome || !/^[A-Z]{2}$/.test(uf)) continue;
    const key = `${nome}|${uf}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([nome, uf, capitalKey.has(key) ? 1 : 0]);
  }
  return out.sort((a, b) => a[0].localeCompare(b[0], 'pt-BR') || a[1].localeCompare(b[1]));
}

function readCache(): BrCity[] | null {
  try {
    const list = JSON.parse(fs.readFileSync(cacheFile(), 'utf8'));
    return Array.isArray(list) && list.length > 1000 ? (list as BrCity[]) : null;
  } catch {
    return null;
  }
}

async function fetchFromIbge(): Promise<void> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(IBGE_URL, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`IBGE ${r.status}`);
    const list = parseIbgeMunicipios(await r.json());
    if (list.length < 1000) throw new Error('lista do IBGE incompleta');
    cities = list;
    const file = cacheFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list));
    fs.renameSync(tmp, file);
  } catch (err) {
    lastFail = Date.now();
    console.warn('[cidades] não foi possível baixar a lista do IBGE:', (err as Error)?.message || err);
  } finally {
    clearTimeout(timer);
  }
}

async function ensureCities(): Promise<BrCity[]> {
  if (cities) return cities;
  const cached = readCache();
  if (cached) return (cities = cached);
  if (!loading && Date.now() - lastFail > RETRY_MS) loading = fetchFromIbge().finally(() => (loading = null));
  if (loading) await loading;
  return cities || fallback;
}

export function registerBrCities(app: Express) {
  app.get('/api/publico/cidades', async (_req, res) => {
    const list = await ensureCities();
    const completa = list !== fallback;
    res.setHeader('Cache-Control', completa ? 'public, max-age=86400' : 'no-store');
    res.json({ completa, total: list.length, cidades: list });
  });
}
