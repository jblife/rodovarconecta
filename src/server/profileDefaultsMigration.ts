// Migração única (29/11/2026): aplica as páginas padrão novas de cada setor a quem já está cadastrado.
// Só ADICIONA o que passou a ser padrão do setor; nunca remove liberações manuais.
import { PROFILE_MODULES, type AccessProfile } from '../lib/accessPolicy.ts';
import { MONITORING_GRANT_ID, resolveAccessProfileFromSector } from '../lib/permissions.ts';

const FLAG = 'profileDefaults_2026_11_29';
const TARGET: AccessProfile[] = ['COMERCIAL', 'EXPEDICAO', 'MONITORAMENTO'];

export function applyProfileDefaultsMigration(db: any, onUserChanged?: (u: any) => void): number {
  if (!db || db.migrations?.[FLAG] || !Array.isArray(db.users)) return 0;
  let changed = 0;
  for (const u of db.users) {
    if (u.accessLevel === 'ADMINISTRADOR') continue;
    const prof = (u.accessProfile || resolveAccessProfileFromSector(u.department, u.accessLevel, u.accessProfile, u.roleTitle)) as AccessProfile | undefined;
    if (!prof || !TARGET.includes(prof)) continue;
    const list: string[] = Array.isArray(u.permissoesPaginas) ? u.permissoesPaginas.filter((p: string) => p !== MONITORING_GRANT_ID) : [];
    if (list.length === 0) continue; // sem lista manual: já segue o padrão do setor automaticamente
    const missing = PROFILE_MODULES[prof].filter((m) => !u.permissoesPaginas.includes(m));
    if (missing.length) {
      u.permissoesPaginas = [...u.permissoesPaginas, ...missing];
      changed++;
      onUserChanged?.(u);
    }
  }
  db.migrations = { ...(db.migrations || {}), [FLAG]: new Date().toISOString() };
  return changed;
}
