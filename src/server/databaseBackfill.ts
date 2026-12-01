import fs from 'node:fs';
import {
  canUseNeonDatabase,
  listDocumentIdsFromNeon,
  listFreightIdsFromNeon,
  persistDocumentRowToNeon,
  persistFreightToNeon,
} from '../../neon.ts';

/**
 * Envio em segundo plano, em lotes pequenos, do que existe no disco local e ainda não está no banco
 * (fretes, históricos de frete e pagamentos por frete). Necessário uma vez após a atualização de
 * estrutura (antes esses dados iam numa cópia única) e serve de reconciliação a cada inicialização.
 * Não bloqueia o servidor: pausa entre lotes.
 */
export interface BackfillSource {
  collection: 'freight' | 'freight_sub' | 'payment_bundle';
  listLocalIds: () => string[];
  loadLocal: (id: string) => any | null;
}

const BATCH = 50;
const PAUSE_MS = 150;

export function startDatabaseBackfill(sources: BackfillSource[]): void {
  if (!canUseNeonDatabase() || process.env.RODOVAR_DISABLE_BACKFILL === '1') return;
  void (async () => {
    for (const source of sources) {
      try {
        const remote =
          source.collection === 'freight'
            ? await listFreightIdsFromNeon()
            : await listDocumentIdsFromNeon(source.collection);
        if (!remote) continue;
        const missing = source.listLocalIds().filter((id) => !remote.has(id));
        if (missing.length === 0) continue;
        console.log(`Banco: enviando ${missing.length} registro(s) de "${source.collection}" em segundo plano...`);
        let sent = 0;
        for (let i = 0; i < missing.length; i += BATCH) {
          const slice = missing.slice(i, i + BATCH);
          await Promise.all(
            slice.map(async (id) => {
              const doc = source.loadLocal(id);
              if (!doc) return;
              if (source.collection === 'freight') await persistFreightToNeon(doc);
              else await persistDocumentRowToNeon(source.collection, id, doc);
              sent++;
            })
          );
          await new Promise((r) => setTimeout(r, PAUSE_MS));
        }
        console.log(`Banco: ${sent} registro(s) de "${source.collection}" enviados.`);
      } catch (err) {
        console.warn(`Banco: envio em segundo plano de "${source.collection}" interrompido:`, (err as Error).message);
      }
    }
  })();
}

export function readJsonFileSafe(file: string): any | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}
