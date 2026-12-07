// Centro Logístico RODOVAR: galpões de Salvador-BA e Guarulhos-SP.
// "Mapa Vivo": endereçamento por rota (mercadoria do mesmo destino fica junta) e radar de permanência.
// Regras puras, usadas pelo servidor, pela tela e pelos testes.

export type LcUnitId = 'SSA-BA' | 'GRU-SP';
export type LcZoneType = 'RECEBIMENTO' | 'ARMAZENAGEM' | 'AVARIAS' | 'EXPEDICAO' | 'TRANSFERENCIA';
export type LcVolumeStatus = 'RECEBIDO' | 'ARMAZENADO' | 'SEPARADO' | 'EXPEDIDO' | 'EM_TRANSFERENCIA' | 'AVARIADO' | 'FALTA';

export interface LcUnit {
  id: LcUnitId;
  nome: string;
  /** Mesmo nome de unidade usado nos fretes (unidadeOperacional). */
  unidadeOperacional: string;
  cidadeUf: string;
  uf: string;
  lat: number;
  lng: number;
}

export const LC_UNITS: LcUnit[] = [
  { id: 'SSA-BA', nome: 'Unidade Salvador - BA', unidadeOperacional: 'BA - Salvador', cidadeUf: 'Salvador/BA', uf: 'BA', lat: -12.97, lng: -38.5 },
  { id: 'GRU-SP', nome: 'Unidade Guarulhos - SP', unidadeOperacional: 'SP - Guarulhos', cidadeUf: 'Guarulhos/SP', uf: 'SP', lat: -23.46, lng: -46.53 },
];
export const lcUnit = (id?: string) => LC_UNITS.find((u) => u.id === id) || LC_UNITS[0];
export const otherUnit = (id: LcUnitId) => LC_UNITS.find((u) => u.id !== id)!;

export interface LcZone {
  id: string;
  nome: string;
  tipo: LcZoneType;
  descricao: string;
  posicoes: string[];
}

const range = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${String(i + 1).padStart(2, '0')}`);

/** Layout padrão do galpão: recebimento, 4 ruas de armazenagem por rota, avarias, docas e transferência. */
export function lcLayout(unit: LcUnitId): LcZone[] {
  const local = unit === 'SSA-BA' ? 'Bahia (entregas locais)' : 'São Paulo (entregas locais)';
  const ruaB = unit === 'SSA-BA' ? 'Nordeste' : 'Sudeste';
  const ruaC = unit === 'SSA-BA' ? 'Sudeste' : 'Nordeste';
  return [
    { id: 'REC', nome: 'Recebimento', tipo: 'RECEBIMENTO', descricao: 'Descarga e conferência', posicoes: range('REC-', 6) },
    { id: 'A', nome: 'Rua A', tipo: 'ARMAZENAGEM', descricao: local, posicoes: range('A-', 12) },
    { id: 'B', nome: 'Rua B', tipo: 'ARMAZENAGEM', descricao: ruaB, posicoes: range('B-', 12) },
    { id: 'C', nome: 'Rua C', tipo: 'ARMAZENAGEM', descricao: ruaC, posicoes: range('C-', 12) },
    { id: 'D', nome: 'Rua D', tipo: 'ARMAZENAGEM', descricao: 'Sul, Centro-Oeste e Norte', posicoes: range('D-', 12) },
    { id: 'TRF', nome: 'Transferência', tipo: 'TRANSFERENCIA', descricao: `Vai para ${otherUnit(unit).nome}`, posicoes: range('TRF-', 6) },
    { id: 'AVR', nome: 'Avarias', tipo: 'AVARIAS', descricao: 'Volumes avariados em análise', posicoes: range('AVR-', 24) },
    { id: 'DOCA', nome: 'Área de carregamento', tipo: 'EXPEDICAO', descricao: 'Separado para carregar', posicoes: ['DOCA-1', 'DOCA-2', 'DOCA-3', 'DOCA-4'] },
  ];
}

export const allPositions = (unit: LcUnitId) => lcLayout(unit).flatMap((z) => z.posicoes);
export const zoneOf = (unit: LcUnitId, pos: string) => lcLayout(unit).find((z) => z.posicoes.includes(pos));

const REGION: Record<string, 'NE' | 'SE' | 'S' | 'CO' | 'N'> = {
  BA: 'NE', SE: 'NE', AL: 'NE', PE: 'NE', PB: 'NE', RN: 'NE', CE: 'NE', PI: 'NE', MA: 'NE',
  SP: 'SE', RJ: 'SE', MG: 'SE', ES: 'SE',
  PR: 'S', SC: 'S', RS: 'S',
  GO: 'CO', MT: 'CO', MS: 'CO', DF: 'CO',
  AM: 'N', PA: 'N', AC: 'N', RO: 'N', RR: 'N', AP: 'N', TO: 'N',
};

/** "Salvador/BA", "Recife - PE", "Guarulhos-SP" → UF */
export function ufOf(cidadeUf?: string): string {
  const m = /([A-Za-z]{2})\s*$/.exec(String(cidadeUf || '').trim());
  return m ? m[1].toUpperCase() : '';
}

/** Rua de armazenagem pela rota do destino (o coração do endereçamento por rota). */
export function routeStreet(unit: LcUnitId, destinoCidadeUf?: string): 'A' | 'B' | 'C' | 'D' | 'TRF' {
  const uf = ufOf(destinoCidadeUf);
  const u = lcUnit(unit);
  if (!uf) return 'D';
  if (uf === u.uf) return 'A';
  // Destino na região da outra unidade: vai para a área de transferência (cruza o país de uma vez)
  if (uf === otherUnit(unit).uf) return 'TRF';
  const r = REGION[uf];
  if (unit === 'SSA-BA') return r === 'NE' ? 'B' : r === 'SE' ? 'C' : 'D';
  return r === 'SE' ? 'B' : r === 'NE' ? 'C' : 'D';
}

/**
 * Sugere o endereço: primeira posição livre da rua da rota; se cheia, qualquer posição livre de
 * armazenagem; se tudo cheio, uma posição do recebimento. Uma posição comporta até `capacity` volumes.
 */
export function suggestAddress(unit: LcUnitId, destinoCidadeUf: string | undefined, occupancy: Record<string, number>, capacity = 4): string {
  const layout = lcLayout(unit);
  const street = routeStreet(unit, destinoCidadeUf);
  const free = (p: string) => (occupancy[p] || 0) < capacity;
  const primary = layout.find((z) => z.id === street)?.posicoes || [];
  const hit = primary.find(free);
  if (hit) return hit;
  const storage = layout.filter((z) => z.tipo === 'ARMAZENAGEM').flatMap((z) => z.posicoes).find(free);
  if (storage) return storage;
  return layout[0].posicoes.find(free) || layout[0].posicoes[0];
}

/** Radar de permanência: verde até 24 h, amarelo até 72 h, vermelho acima. */
export function dwellTone(hours: number): 'ok' | 'atencao' | 'critico' {
  if (hours <= 24) return 'ok';
  if (hours <= 72) return 'atencao';
  return 'critico';
}

export const hoursSince = (iso?: string, now = Date.now()) => {
  const t = Date.parse(iso || '');
  return Number.isFinite(t) ? Math.max(0, (now - t) / 3_600_000) : 0;
};

/** Volume ainda fisicamente no galpão. */
export const isInWarehouse = (status: LcVolumeStatus) => status === 'RECEBIDO' || status === 'ARMAZENADO' || status === 'SEPARADO' || status === 'AVARIADO';

export const LC_STATUS_LABEL: Record<LcVolumeStatus, string> = {
  RECEBIDO: 'Recebido (aguardando endereço)',
  ARMAZENADO: 'Armazenado',
  SEPARADO: 'Separado para carregar',
  EXPEDIDO: 'Saiu do galpão',
  EM_TRANSFERENCIA: 'Em transferência',
  AVARIADO: 'Avariado',
  FALTA: 'Falta (não chegou)',
};

/** Código da etiqueta do volume: SSA-261202-0001 */
export function volumeCode(unit: LcUnitId, seq: number, date = new Date()): string {
  const d = date.toLocaleDateString('sv-SE', { timeZone: 'America/Bahia' }).replace(/-/g, '').slice(2);
  return `${unit.slice(0, 3)}-${d}-${String(seq).padStart(4, '0')}`;
}
