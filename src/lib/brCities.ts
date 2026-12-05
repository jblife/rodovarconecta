// Coordenadas aproximadas (lat, lng) das capitais e das principais cidades atendidas,
// para desenhar o Mapa de rotas sem depender de serviço externo.
// Cidade que não está na lista usa a capital do estado (marcada como "aproximada").

export const UF_CAPITAL: Record<string, [string, number, number]> = {
  AC: ['Rio Branco', -9.97, -67.81], AL: ['Maceió', -9.67, -35.74], AP: ['Macapá', 0.03, -51.07], AM: ['Manaus', -3.12, -60.02],
  BA: ['Salvador', -12.97, -38.5], CE: ['Fortaleza', -3.73, -38.53], DF: ['Brasília', -15.79, -47.88], ES: ['Vitória', -20.32, -40.34],
  GO: ['Goiânia', -16.69, -49.26], MA: ['São Luís', -2.53, -44.3], MT: ['Cuiabá', -15.6, -56.1], MS: ['Campo Grande', -20.47, -54.62],
  MG: ['Belo Horizonte', -19.92, -43.94], PA: ['Belém', -1.46, -48.5], PB: ['João Pessoa', -7.12, -34.86], PR: ['Curitiba', -25.43, -49.27],
  PE: ['Recife', -8.05, -34.88], PI: ['Teresina', -5.09, -42.8], RJ: ['Rio de Janeiro', -22.91, -43.17], RN: ['Natal', -5.79, -35.21],
  RS: ['Porto Alegre', -30.03, -51.23], RO: ['Porto Velho', -8.76, -63.9], RR: ['Boa Vista', 2.82, -60.67], SC: ['Florianópolis', -27.6, -48.55],
  SP: ['São Paulo', -23.55, -46.63], SE: ['Aracaju', -10.91, -37.07], TO: ['Palmas', -10.18, -48.33],
};

const CITIES: [string, string, number, number][] = [
  // Bahia
  ['feira de santana', 'BA', -12.27, -38.97], ['vitoria da conquista', 'BA', -14.86, -40.84], ['camacari', 'BA', -12.7, -38.32],
  ['ilheus', 'BA', -14.79, -39.05], ['itabuna', 'BA', -14.79, -39.28], ['lauro de freitas', 'BA', -12.89, -38.33], ['juazeiro', 'BA', -9.43, -40.5],
  ['alagoinhas', 'BA', -12.14, -38.42], ['simoes filho', 'BA', -12.79, -38.4], ['candeias', 'BA', -12.67, -38.55],
  ['luis eduardo magalhaes', 'BA', -12.1, -45.8], ['barreiras', 'BA', -12.15, -45.0], ['porto seguro', 'BA', -16.45, -39.06],
  ['teixeira de freitas', 'BA', -17.54, -39.74], ['jequie', 'BA', -13.86, -40.08], ['cruz das almas', 'BA', -12.67, -39.1],
  ['santo antonio de jesus', 'BA', -12.97, -39.26], ['paulo afonso', 'BA', -9.41, -38.21], ['eunapolis', 'BA', -16.38, -39.58], ['dias d avila', 'BA', -12.61, -38.3],
  // Nordeste
  ['jaboatao dos guararapes', 'PE', -8.11, -35.01], ['olinda', 'PE', -8.01, -34.86], ['caruaru', 'PE', -8.28, -35.98], ['petrolina', 'PE', -9.39, -40.5],
  ['paulista', 'PE', -7.94, -34.87], ['cabo de santo agostinho', 'PE', -8.29, -35.03], ['arapiraca', 'AL', -9.75, -36.66],
  ['itabaiana', 'SE', -10.68, -37.43], ['nossa senhora do socorro', 'SE', -10.86, -37.13], ['campina grande', 'PB', -7.23, -35.88],
  ['mossoro', 'RN', -5.19, -37.34], ['juazeiro do norte', 'CE', -7.21, -39.32], ['caucaia', 'CE', -3.74, -38.65],
  // Sudeste
  ['guarulhos', 'SP', -23.46, -46.53], ['campinas', 'SP', -22.91, -47.06], ['santos', 'SP', -23.96, -46.33], ['sao bernardo do campo', 'SP', -23.69, -46.56],
  ['santo andre', 'SP', -23.66, -46.53], ['osasco', 'SP', -23.53, -46.79], ['sorocaba', 'SP', -23.5, -47.46], ['ribeirao preto', 'SP', -21.18, -47.81],
  ['sao jose dos campos', 'SP', -23.18, -45.89], ['jundiai', 'SP', -23.19, -46.88], ['barueri', 'SP', -23.51, -46.88],
  ['uberlandia', 'MG', -18.92, -48.28], ['contagem', 'MG', -19.93, -44.05], ['juiz de fora', 'MG', -21.76, -43.35], ['montes claros', 'MG', -16.73, -43.86], ['betim', 'MG', -19.97, -44.2],
  ['duque de caxias', 'RJ', -22.79, -43.31], ['niteroi', 'RJ', -22.88, -43.1], ['nova iguacu', 'RJ', -22.76, -43.45], ['volta redonda', 'RJ', -22.52, -44.1],
  ['vila velha', 'ES', -20.33, -40.29], ['serra', 'ES', -20.13, -40.31], ['cariacica', 'ES', -20.26, -40.42],
  // Sul e Centro-Oeste
  ['londrina', 'PR', -23.31, -51.16], ['maringa', 'PR', -23.42, -51.94], ['joinville', 'SC', -26.3, -48.85], ['itajai', 'SC', -26.91, -48.66],
  ['blumenau', 'SC', -26.92, -49.07], ['caxias do sul', 'RS', -29.17, -51.18], ['anapolis', 'GO', -16.33, -48.95],
];

const norm = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();

const INDEX = new Map<string, [number, number]>();
for (const [c, uf, lat, lng] of CITIES) INDEX.set(`${c}|${uf}`, [lat, lng]);
for (const [uf, [c, lat, lng]] of Object.entries(UF_CAPITAL)) INDEX.set(`${norm(c)}|${uf}`, [lat, lng]);

export interface CityPoint {
  /** Nome como veio do frete (ex.: "Recife/PE"). */
  label: string;
  cidade: string;
  uf: string;
  lat: number;
  lng: number;
  /** true quando a cidade não está na tabela e o ponto é a capital do estado. */
  aproximada: boolean;
}

/** "Recife/PE", "Maceió - AL", "Guarulhos-SP" → ponto no mapa (ou null sem UF válida). */
export function locateCity(cidadeUf?: string): CityPoint | null {
  const raw = String(cidadeUf || '').trim();
  const m = /^(.*?)[\s/,-]*([A-Za-z]{2})\s*$/.exec(raw);
  if (!m) return null;
  const uf = m[2].toUpperCase();
  if (!UF_CAPITAL[uf]) return null;
  const cidade = m[1].replace(/[\s/,-]+$/, '').trim() || UF_CAPITAL[uf][0];
  const hit = INDEX.get(`${norm(cidade)}|${uf}`);
  const [lat, lng] = hit || [UF_CAPITAL[uf][1], UF_CAPITAL[uf][2]];
  return { label: `${cidade}/${uf}`, cidade, uf, lat, lng, aproximada: !hit };
}

/** Distância em linha reta (km). */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Estimativa de estrada: linha reta × 1,25 e média de 60 km/h. */
export function roadEstimate(km: number): { km: number; horas: number } {
  const road = Math.round(km * 1.25);
  return { km: road, horas: Math.max(1, Math.round(road / 60)) };
}
