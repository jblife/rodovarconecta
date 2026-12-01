/** Data e hora no fuso de São Paulo (usado pelos motores de frete e de logística). */
export function formatSaoPauloDateTime(date: Date = new Date()): {
  iso: string;
  formatted: string;
  timeShort: string;
  dateOnlyIso: string;
} {
  const iso = date.toISOString();
  const partsFormatter = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = partsFormatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  const day = map.day || '01';
  const month = map.month || '01';
  const year = map.year || '2027';
  const hour = map.hour === '24' ? '00' : map.hour || '00';
  const minute = map.minute || '00';

  return {
    iso,
    formatted: `${day}/${month}/${year} ${hour}:${minute}`,
    timeShort: `${hour}:${minute}`,
    dateOnlyIso: `${year}-${month}-${day}`,
  };
}
