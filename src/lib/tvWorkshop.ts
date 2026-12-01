// Oficina "MANUTENÇÃO" do Painel TV: quais veículos saem da estrada e ficam parados na oficina.
export type WorkshopStatus = 'QUEBRADO' | 'MANUTENCAO' | 'PARADO';

export const WORKSHOP_LABEL: Record<WorkshopStatus, string> = {
  QUEBRADO: 'Veículo quebrado',
  MANUTENCAO: 'Em manutenção',
  PARADO: 'Parado',
};

/** Veículo que está na oficina (vem da Frota ou de uma ocorrência aberta no frete). */
export interface WorkshopItem {
  key: string;
  placa: string;
  modelo: string;
  motorista: string;
  status: WorkshopStatus;
  label: string;
  protocol: string;
}

export const isWorkshopStatus = (s: unknown): s is WorkshopStatus => s === 'QUEBRADO' || s === 'MANUTENCAO' || s === 'PARADO';

export const normalizePlate = (s?: string) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Situação da Frota → oficina (Disponível, Em trânsito etc. continuam na estrada). */
export function fleetWorkshopStatus(status?: string): WorkshopStatus | null {
  if (status === 'QUEBRADO') return 'QUEBRADO';
  if (status === 'MANUTENCAO') return 'MANUTENCAO';
  if (status === 'INDISPONIVEL') return 'PARADO';
  return null;
}

/** Ocorrência aberta que fala de quebra, manutenção ou veículo parado. */
export function occurrenceWorkshopStatus(texts: string[]): WorkshopStatus | null {
  const all = texts.join(' \n ').toLowerCase();
  if (/quebr|\bpane\b|defeito|guincho|socorro mec|mec[aâ]nic|borrach|pneu (furado|estourado)|superaquec/.test(all)) return 'QUEBRADO';
  if (/manuten[cç]/.test(all) || /oficina/.test(all)) return 'MANUTENCAO';
  if (/(ve[ií]culo|caminh[aã]o|carreta|cavalo)\s+parad[oa]/.test(all)) return 'PARADO';
  return null;
}
