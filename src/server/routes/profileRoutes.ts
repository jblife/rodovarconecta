// Rotas extraídas do server.ts (divisão em módulos, nov/2026). Mesma lógica, sem mudança de comportamento.
import type { Express } from 'express';
import type { RouteContext } from './routeContext.ts';
import { ensureNeonReady, flushPendingNeonWrites, isIsolatedTestEnv, isNeonConfigured, persistSystemAssetToNeon, persistUserToNeon } from '../../../neon.ts';
import { normalizePortalNotificationPreferences } from '../../lib/permissions.ts';
import type { AuthenticatedRequest } from '../serverTypes.ts';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export function registerProfileRoutes(app: Express, ctx: RouteContext): void {
  const {
    PUBLIC_DIR,
    SESSION_TTL_MS,
    UPLOADS_DIR,
    appendAuditLog,
    checkIpRateLimit,
    createSignedStatelessSession,
    dbState,
    hashPasswordAsync,
    isRequestSecure,
    normalizeIdentifier,
    requireApprovedSession,
    revokeAllSessionsForUser,
    sanitizeUserForClient,
    saveDatabaseAsync,
    setSessionCookie,
    validateAndSanitizeImageBuffer,
    validateStrongPasswordPolicy,
    verifyPasswordAsync,
  } = ctx;

  app.post('/api/profile/avatar', requireApprovedSession, async (req: AuthenticatedRequest, res) => {
    const actor = req.sessionUser!;
    const { dataUrl, targetUserId } = req.body || {};

    const effectiveUserId = targetUserId ? String(targetUserId) : actor.id;
    // User cannot alter another account's photo without admin permission
    if (effectiveUserId !== actor.id && actor.accessLevel !== 'ADMINISTRADOR') {
      res.status(403).json({
        error: 'Permissão negada: você não pode alterar a foto de outra conta.',
        code: 'FORBIDDEN_OTHER_USER_AVATAR',
      });
      return;
    }

    const targetUser = dbState.users.find((u) => u.id === effectiveUserId);
    if (!targetUser) {
      res.status(404).json({ error: 'Conta não encontrada.' });
      return;
    }

    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
      res.status(400).json({
        error: 'Envie um arquivo de imagem válido (PNG, JPEG ou WebP).',
      });
      return;
    }

    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) {
      res.status(400).json({ error: 'Dados de imagem malformados.' });
      return;
    }

    const base64Data = dataUrl.slice(commaIdx + 1);
    let rawBuffer: Buffer;
    try {
      rawBuffer = Buffer.from(base64Data, 'base64');
    } catch {
      res.status(400).json({ error: 'Codificação de imagem inválida.' });
      return;
    }

    const validation = validateAndSanitizeImageBuffer(rawBuffer);
    if (!validation.valid || !validation.sanitizedBuffer || !validation.extension) {
      res.status(400).json({
        error: validation.error || 'Arquivo de imagem rejeitado pelo servidor.',
        code: 'INVALID_IMAGE_FILE',
      });
      return;
    }

    const fileName = `avatar-${crypto.randomUUID()}.${validation.extension}`;
    const filePath = path.join(UPLOADS_DIR, fileName);
    try {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      fs.writeFileSync(filePath, validation.sanitizedBuffer);
    } catch {}
    if (isNeonConfigured && !isIsolatedTestEnv()) {
      await ensureNeonReady().catch(() => {});
      const assetSaved = await persistSystemAssetToNeon({
        id: fileName,
        slot: 'userAvatar',
        mimeType: validation.mimeType || 'image/jpeg',
        dataBase64: validation.sanitizedBuffer.toString('base64'),
        width: validation.width,
        height: validation.height,
      });
      if (!assetSaved) {
        res.status(500).json({
          error: 'Falha ao persistir a imagem de perfil no banco de dados Neon. Tente novamente.',
          code: 'NEON_ASSET_SAVE_FAILED',
        });
        return;
      }
    }

    // Delete old custom uploaded avatar file if it was in /uploads/avatar-
    if (targetUser.hasCustomAvatar && targetUser.avatar.startsWith('/uploads/avatar-')) {
      const oldClean = targetUser.avatar.split('?')[0];
      const oldFsPath = path.join(PUBLIC_DIR, oldClean);
      if (fs.existsSync(oldFsPath)) {
        try {
          fs.unlinkSync(oldFsPath);
        } catch {
          // ignore
        }
      }
    }

    targetUser.avatar = `/uploads/${fileName}`;
    targetUser.hasCustomAvatar = true;

    appendAuditLog(
      actor.id,
      actor.name,
      actor.accessLevel,
      'UPLOAD_AVATAR_VALIDADO',
      `Foto de perfil atualizada e sanitizada (${validation.mimeType}, ${validation.width}x${validation.height}px) para ${targetUser.login}.`,
      req.ip
    );
    await persistUserToNeon(targetUser);
    await saveDatabaseAsync(dbState);
    await flushPendingNeonWrites();

    res.json({
      ok: true,
      avatarUrl: targetUser.avatar,
      user: sanitizeUserForClient(targetUser, dbState.systemConfig),
    });
  });

  app.post(
    '/api/profile/restore-default-avatar',
    requireApprovedSession,
    async (req: AuthenticatedRequest, res) => {
      const actor = req.sessionUser!;
      const { targetUserId } = req.body || {};
      const effectiveUserId = targetUserId ? String(targetUserId) : actor.id;

      if (effectiveUserId !== actor.id && actor.accessLevel !== 'ADMINISTRADOR') {
        res.status(403).json({
          error: 'Permissão negada: você não pode alterar a foto de outra conta.',
          code: 'FORBIDDEN_OTHER_USER_AVATAR',
        });
        return;
      }

      const targetUser = dbState.users.find((u) => u.id === effectiveUserId);
      if (!targetUser) {
        res.status(404).json({ error: 'Conta não encontrada.' });
        return;
      }

      if (targetUser.hasCustomAvatar && targetUser.avatar.startsWith('/uploads/avatar-')) {
        const oldClean = targetUser.avatar.split('?')[0];
        const oldFsPath = path.join(PUBLIC_DIR, oldClean);
        if (fs.existsSync(oldFsPath)) {
          try {
            fs.unlinkSync(oldFsPath);
          } catch {
            // ignore
          }
        }
      }

      // Store absence of custom photo as a reference so future global default avatar changes apply automatically
      targetUser.avatar = '';
      targetUser.hasCustomAvatar = false;

      appendAuditLog(
        actor.id,
        actor.name,
        actor.accessLevel,
        'RESTAURACAO_AVATAR_PADRAO',
        `Avatar padrão neutro restaurado para a conta ${targetUser.login}.`,
        req.ip
      );
      await persistUserToNeon(targetUser);
      await saveDatabaseAsync(dbState);
      await flushPendingNeonWrites();

      res.json({
        ok: true,
        user: sanitizeUserForClient(targetUser, dbState.systemConfig),
      });
    }
  );

  app.put('/api/profile', requireApprovedSession, async (req: AuthenticatedRequest, res) => {
    const actor = req.sessionUser!;
    const { name, phoneExt, login, password, currentPassword, notificationPreferences } = req.body || {};

    // Troca de senha exige a senha atual (exceto na troca obrigatória do 1º acesso),
    // para que uma sessão roubada não consiga tomar a conta.
    const wantsPasswordChange = Boolean(password && String(password).trim() !== '');
    if (wantsPasswordChange && !actor.mustChangePassword) {
      if (!checkIpRateLimit(req.ip || 'unknown', 'pw_change', 10)) {
        res.status(429).json({ error: 'Muitas tentativas. Aguarde um minuto.' });
        return;
      }
      const current = String(currentPassword || '');
      if (!current) {
        res.status(400).json({ error: 'Informe sua senha atual.', code: 'CURRENT_PASSWORD_REQUIRED' });
        return;
      }
      if (!(await verifyPasswordAsync(current, actor.passwordHash, actor.passwordSalt))) {
        appendAuditLog(actor.id, actor.name, actor.accessLevel, 'TROCA_SENHA_SENHA_ATUAL_INCORRETA', 'Tentativa de troca de senha com senha atual incorreta.', req.ip);
        res.status(403).json({ error: 'Senha atual incorreta.', code: 'CURRENT_PASSWORD_INVALID' });
        return;
      }
    }

    if (name && String(name).trim().length >= 3) {
      actor.name = String(name).trim().replace(/[<>]/g, '').slice(0, 120);
    }
    if (phoneExt !== undefined) {
      actor.phoneExt = String(phoneExt).trim().slice(0, 40);
      actor.phone = actor.phoneExt;
    }
    if (notificationPreferences && typeof notificationPreferences === 'object') {
      actor.notificationPreferences = normalizePortalNotificationPreferences({
        ...(actor.notificationPreferences || {}),
        ...notificationPreferences,
      });
    }
    if (false && login && String(login).trim().length >= 3) {
      const nextLogin = normalizeIdentifier(login);
      const conflict = dbState.users.find(
        (u) => u.id !== actor.id && (u.login === nextLogin || u.email === nextLogin)
      );
      if (conflict) {
        res.status(409).json({ error: 'Este login já está em uso por outra conta.' });
        return;
      }
      actor.login = nextLogin;
      actor.email = nextLogin.includes('@') ? nextLogin : `${nextLogin}@rodovar.com.br`;
    }

    let renewedCsrfToken: string | null = null;
    if (password && String(password).trim() !== '') {
      if (actor.mustChangePassword && (await verifyPasswordAsync(String(password), actor.passwordHash, actor.passwordSalt))) {
        res.status(400).json({ error: 'A nova senha deve ser diferente da senha inicial.' });
        return;
      }
      const pwCheck = validateStrongPasswordPolicy(String(password));
      if (!pwCheck.valid) {
        res.status(400).json({ error: pwCheck.reason });
        return;
      }
      const { hash, salt } = await hashPasswordAsync(String(password));
      actor.passwordHash = hash;
      actor.passwordSalt = salt;
      actor.mustChangePassword = false;
      // Revoga TODAS as sessões (inclusive tokens assinados em outros dispositivos)
      // e emite uma sessão nova para este dispositivo.
      revokeAllSessionsForUser(actor.id);
      const previous = req.sessionRecord;
      const nowMs = Date.now() + 1;
      const ttlMs = previous ? Math.max(60_000, previous.expiresAt - previous.createdAt) : SESSION_TTL_MS;
      const fresh = createSignedStatelessSession(
        actor.id,
        nowMs,
        nowMs + ttlMs,
        req.ip || 'unknown',
        String(req.headers['user-agent'] || '').slice(0, 200)
      );
      setSessionCookie(res, fresh.sessionId, ttlMs, isRequestSecure(req));
      renewedCsrfToken = fresh.csrfToken;
    }

    appendAuditLog(
      actor.id,
      actor.name,
      actor.accessLevel,
      'ATUALIZACAO_PROPRIO_PERFIL',
      `Titular ${actor.name} atualizou seus dados pessoais em Meu Perfil.`,
      req.ip
    );
    void persistUserToNeon(actor);
    await saveDatabaseAsync(dbState);
    await flushPendingNeonWrites();

    res.json({
      ok: true,
      user: sanitizeUserForClient(actor, dbState.systemConfig),
      ...(renewedCsrfToken ? { csrfToken: renewedCsrfToken } : {}),
    });
  });

  // --------------------------------------------------------------------------
  // REQUIREMENT 8: ADMINISTRAÇÃO > CONFIGURAÇÃO DO SISTEMA
  // --------------------------------------------------------------------------

}
