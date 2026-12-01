// Limpeza dos avisos guardados por módulo (Agenda, Solicitações): sem isso a lista crescia para sempre
// no arquivo local e no backup do banco, que é regravado inteiro a cada alteração.
export interface PrunableNotification {
  recipientId: string;
  createdAtIso?: string;
  read?: boolean;
  dismissed?: boolean;
}

export function pruneModuleNotifications<T extends PrunableNotification>(
  list: T[],
  opts: { perRecipient?: number; maxAgeDays?: number; maxTotal?: number } = {}
): T[] {
  const perRecipient = opts.perRecipient ?? 100;
  const maxAgeMs = (opts.maxAgeDays ?? 90) * 86_400_000;
  const maxTotal = opts.maxTotal ?? 300_000;
  if (!Array.isArray(list) || list.length === 0) return list;
  const now = Date.now();
  // Mais novos primeiro, para manter os recentes de cada pessoa
  const sorted = [...list].sort((a, b) => String(b.createdAtIso || '').localeCompare(String(a.createdAtIso || '')));
  const count = new Map<string, number>();
  const kept: T[] = [];
  for (const n of sorted) {
    const t = Date.parse(String(n.createdAtIso || ''));
    // Avisos já lidos/dispensados e antigos saem; os não lidos ficam até o limite por pessoa
    if (Number.isFinite(t) && now - t > maxAgeMs && (n.read || n.dismissed)) continue;
    const c = count.get(n.recipientId) || 0;
    if (c >= perRecipient) continue;
    count.set(n.recipientId, c + 1);
    kept.push(n);
    if (kept.length >= maxTotal) break;
  }
  return kept.length === list.length ? list : kept;
}
