// Senha padrão da empresa para autorizar a exclusão de fretes.
// Definida pelo Administrador em Administração; guardada só como hash (scrypt) no banco principal.
// Enquanto não houver senha padrão, a exclusão continua pedindo a senha de login da pessoa.
import crypto from 'node:crypto';
import type { Express } from 'express';
import { canUseNeonDatabase, loadDocumentRowsPageFromNeon, persistDocumentRowToNeon } from '../../neon.ts';

const NEON_COLLECTION = 'security_setting';
const NEON_ID = 'freight-delete-password';

interface StoredSecret {
  salt: string;
  hash: string;
  updatedAtIso: string;
  updatedByName: string;
}

const MIN_LENGTH = 6;

function hashSecret(secret: string, salt: string): string {
  return crypto.scryptSync(secret, salt, 32).toString('hex');
}

export function buildFreightDeleteSecret(secret: string, byName: string): StoredSecret {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: hashSecret(secret, salt), updatedAtIso: new Date().toISOString(), updatedByName: byName };
}

export function checkFreightDeleteSecret(stored: StoredSecret | undefined | null, attempt: string): boolean {
  if (!stored?.salt || !stored?.hash || !attempt) return false;
  const a = Buffer.from(hashSecret(attempt, stored.salt), 'hex');
  const b = Buffer.from(stored.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function registerFreightDeletePassword(
  app: Express,
  deps: {
    dbState: any;
    requireApprovedSession: any;
    requireAdminSession: any;
    saveDatabaseAsync: (db: any) => Promise<unknown>;
    appendAuditLog: (...args: any[]) => void;
  }
): void {
  const { dbState, requireApprovedSession, requireAdminSession, saveDatabaseAsync, appendAuditLog } = deps;
  const stored = (): StoredSecret | undefined => dbState.security?.freightDeletePassword;
  const persist = (value: StoredSecret | null) => void persistDocumentRowToNeon(NEON_COLLECTION, NEON_ID, { value }).catch?.(() => {});

  // Servidor novo (sem arquivo local): recupera do banco
  void (async () => {
    if (stored() || !canUseNeonDatabase()) return;
    const rows = await loadDocumentRowsPageFromNeon(NEON_COLLECTION, '', 50).catch(() => []);
    const row = rows.find((r: any) => r.id === NEON_ID);
    const value = (row?.payload as any)?.value;
    if (value?.hash && value?.salt) {
      if (!dbState.security || typeof dbState.security !== 'object') dbState.security = {};
      dbState.security.freightDeletePassword = value;
    }
  })();

  // Usado pelas rotas de exclusão: null = sem senha padrão (usa a senha de login)
  app.locals.verifyFreightDeletePassword = (attempt: string): boolean | null => {
    const s = stored();
    if (!s) return null;
    return checkFreightDeleteSecret(s, attempt);
  };

  // Qualquer pessoa logada sabe se existe senha padrão (para o texto do campo)
  app.get('/api/seguranca/senha-exclusao-fretes', requireApprovedSession, (_req: any, res: any) => {
    res.setHeader('Cache-Control', 'no-store');
    const s = stored();
    res.json({ ok: true, configured: Boolean(s), updatedAtIso: s?.updatedAtIso || null, updatedByName: s?.updatedByName || null });
  });

  // Somente o Administrador define/troca (confirmando a própria senha)
  app.put('/api/seguranca/senha-exclusao-fretes', requireAdminSession, async (req: any, res: any) => {
    const user = req.sessionUser;
    const nova = String(req.body?.novaSenha || '');
    const confirmacao = String(req.body?.confirmacao || '');
    const senhaAdmin = String(req.body?.senhaAdmin || '');
    if (nova.length < MIN_LENGTH) {
      res.status(400).json({ error: `A senha padrão precisa ter pelo menos ${MIN_LENGTH} caracteres.` });
      return;
    }
    if (nova !== confirmacao) {
      res.status(400).json({ error: 'A confirmação não confere com a nova senha.' });
      return;
    }
    const verifyFn = req.app?.locals?.verifyUserPassword;
    if (typeof verifyFn !== 'function' || !(await verifyFn(user.id, senhaAdmin))) {
      res.status(403).json({ error: 'Sua senha de administrador está incorreta.' });
      return;
    }
    if (!dbState.security || typeof dbState.security !== 'object') dbState.security = {};
    dbState.security.freightDeletePassword = buildFreightDeleteSecret(nova, user.name);
    persist(dbState.security.freightDeletePassword);
    appendAuditLog(user.id, user.name, user.accessLevel, 'SENHA_EXCLUSAO_FRETES_DEFINIDA', 'Senha padrão de exclusão de fretes definida/alterada.', req.ip);
    await saveDatabaseAsync(dbState);
    res.json({ ok: true, configured: true, updatedAtIso: dbState.security.freightDeletePassword.updatedAtIso });
  });

  // Remover a senha padrão (volta a pedir a senha de login)
  app.delete('/api/seguranca/senha-exclusao-fretes', requireAdminSession, async (req: any, res: any) => {
    const user = req.sessionUser;
    const verifyFn = req.app?.locals?.verifyUserPassword;
    if (typeof verifyFn !== 'function' || !(await verifyFn(user.id, String(req.body?.senhaAdmin || '')))) {
      res.status(403).json({ error: 'Sua senha de administrador está incorreta.' });
      return;
    }
    if (dbState.security) delete dbState.security.freightDeletePassword;
    persist(null);
    appendAuditLog(user.id, user.name, user.accessLevel, 'SENHA_EXCLUSAO_FRETES_REMOVIDA', 'Senha padrão de exclusão de fretes removida.', req.ip);
    await saveDatabaseAsync(dbState);
    res.json({ ok: true, configured: false });
  });
}
