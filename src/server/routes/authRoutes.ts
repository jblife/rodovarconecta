// Rotas extraídas do server.ts (divisão em módulos, nov/2026). Mesma lógica, sem mudança de comportamento.
import type { Express } from 'express';
import type { RouteContext } from './routeContext.ts';
import { flushPendingNeonWrites, markUserPasswordResetTokensUsedInNeon, persistLoginLockToNeon, persistPasswordResetTokenToNeon, persistSessionRevocationToNeon, persistUserToNeon } from '../../../neon.ts';
import type { LoginLockState } from '../serverTypes.ts';
import crypto from 'crypto';

export function registerAuthRoutes(app: Express, ctx: RouteContext): void {
  const {
    DUMMY_HASH_HEX,
    DUMMY_SALT_HEX,
    LOCKOUT_DURATION_MS,
    LOCKOUT_THRESHOLD,
    REMEMBER_SESSION_TTL_MS,
    SESSION_TTL_MS,
    appendAuditLog,
    checkIpRateLimit,
    clearSessionCookie,
    createSignedStatelessSession,
    dbState,
    findUserByIdentifier,
    getCanonicalLockKey,
    getLoginLockStore,
    hashPasswordAsync,
    isProductionRuntime,
    isRequestSecure,
    isUserGloballyThrottled,
    normalizeIdentifier,
    parseCookies,
    readSessionHeader,
    registerUserGlobalFailure,
    requireAdminSession,
    resolveSessionRecord,
    revokeAllSessionsForUser,
    revokedSessionIds,
    sanitizeUserForClient,
    saveDatabase,
    saveDatabaseAsync,
    setSessionCookie,
    transientLoginLocks,
    userGlobalFailures,
    validateStrongPasswordPolicy,
    verifyPasswordAsync,
  } = ctx;


  // --------------------------------------------------------------------------
  // REQUIREMENT 5: GET LOCK STATUS FROM SERVER CLOCK (FOR LIVE COUNTDOWN)
  // --------------------------------------------------------------------------
  app.get('/api/auth/lock-status', (req, res) => {
    const identifier = String(req.query.identifier || '');
    const serverNow = Date.now();
    if (!identifier.trim()) {
      res.json({
        locked: false,
        blockedUntil: null,
        serverNow,
        remainingSeconds: 0,
      });
      return;
    }

    const lockKey = getCanonicalLockKey(identifier, req.ip || 'unknown');
    const lockStore = getLoginLockStore(identifier);
    const lock = lockStore[lockKey];
    if (lock && lock.blockedUntil) {
      if (serverNow < lock.blockedUntil) {
        const remainingSeconds = Math.max(1, Math.ceil((lock.blockedUntil - serverNow) / 1000));
        res.json({
          locked: true,
          blockedUntil: lock.blockedUntil,
          serverNow,
          remainingSeconds,
          message:
            'Não foi possível entrar. Confira os dados ou tente novamente após o prazo indicado.',
        });
        return;
      } else {
        // Bloqueio expirado: zera sem gravar a base (rota de leitura).
        delete lockStore[lockKey];
      }
    }

    res.json({
      locked: false,
      blockedUntil: null,
      serverNow,
      remainingSeconds: 0,
    });
  });

  // --------------------------------------------------------------------------
  // REQUIREMENT 4 & 5: LOGIN WITH 5 FAILURES = 120 SECONDS LOCKOUT
  // --------------------------------------------------------------------------
  app.post('/api/auth/login', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkIpRateLimit(ip, 'login_burst', 60)) {
      res.status(429).json({
        error: 'Muitas tentativas originadas deste endereço. Aguarde um instante.',
        code: 'IP_RATE_LIMIT',
      });
      return;
    }

    const { identifier, password, rememberMe } = req.body || {};
    const normIdentifier = normalizeIdentifier(identifier);
    const rawPassword = String(password || '');
    const serverNow = Date.now();

    if (!normIdentifier || !rawPassword) {
      res.status(400).json({
        error: 'Informe seu usuário e senha.',
        code: 'MISSING_CREDENTIALS',
      });
      return;
    }

    const user = findUserByIdentifier(normIdentifier);
    const lockKey = getCanonicalLockKey(normIdentifier, ip);
    const lockStore = user ? dbState.loginLocks : transientLoginLocks;
    const persistLock = (l: LoginLockState) => {
      if (user) void persistLoginLockToNeon(l);
    };
    let lock = lockStore[lockKey];

    if (user && isUserGloballyThrottled(user.id, serverNow)) {
      res.status(429).json({
        error: 'Não foi possível entrar. Confira os dados ou tente novamente após o prazo indicado.',
        code: 'ACCOUNT_LOCKED_120S',
        locked: true,
        blockedUntil: serverNow + LOCKOUT_DURATION_MS,
        serverNow,
        remainingSeconds: Math.round(LOCKOUT_DURATION_MS / 1000),
      });
      return;
    }

    // 1. Check if currently locked
    if (lock && lock.blockedUntil) {
      if (serverNow < lock.blockedUntil) {
        // Do NOT extend blockedUntil during lock! Deny even with correct password.
        const remainingSeconds = Math.max(1, Math.ceil((lock.blockedUntil - serverNow) / 1000));
        appendAuditLog(
          'anon',
          normIdentifier,
          'ANONIMO',
          'LOGIN_BLOQUEADO_TEMPORARIAMENTE',
          `Tentativa de login negada durante bloqueio de 120s (${remainingSeconds}s restantes).`,
          ip
        );
        saveDatabase(dbState);
        res.status(429).json({
          error:
            'Não foi possível entrar. Confira os dados ou tente novamente após o prazo indicado.',
          code: 'ACCOUNT_LOCKED_120S',
          locked: true,
          blockedUntil: lock.blockedUntil,
          serverNow,
          remainingSeconds,
        });
        return;
      } else {
        // 120 seconds have elapsed: atomically reset failure counter
        lock = {
          identifier: lockKey,
          consecutiveFailures: 0,
          blockedUntil: null,
          lastFailureAt: 0,
        };
        lockStore[lockKey] = lock;
        persistLock(lock);
      }
    }

    if (!lock) {
      lock = {
        identifier: lockKey,
        consecutiveFailures: 0,
        blockedUntil: null,
        lastFailureAt: 0,
      };
      lockStore[lockKey] = lock;
    }

    // 2. Comparação scrypt em tempo constante (mesmo se o usuário não existir)
    const trimmedPassword = rawPassword.trim();
    const passwordMatches = user
      ? (await verifyPasswordAsync(rawPassword, user.passwordHash, user.passwordSalt)) ||
        (trimmedPassword !== rawPassword &&
          (await verifyPasswordAsync(trimmedPassword, user.passwordHash, user.passwordSalt)))
      : (await verifyPasswordAsync(rawPassword, DUMMY_HASH_HEX, DUMMY_SALT_HEX)) && false;

    if (!user || !passwordMatches) {
      if (user) registerUserGlobalFailure(user.id, serverNow);
      lock.consecutiveFailures += 1;
      lock.lastFailureAt = serverNow;

      if (lock.consecutiveFailures >= LOCKOUT_THRESHOLD) {
        lock.blockedUntil = serverNow + LOCKOUT_DURATION_MS;
        appendAuditLog(
          user?.id || 'anon',
          normIdentifier,
          user?.accessLevel || 'ANONIMO',
          'BLOQUEIO_5_FALHAS_SENHA',
          `5 falhas consecutivas de senha contabilizadas. Identificador bloqueado por 120 segundos.`,
          ip
        );
        saveDatabase(dbState);
        persistLock(lock);
        res.status(429).json({
          error:
            'Não foi possível entrar. Confira os dados ou tente novamente após o prazo indicado.',
          code: 'ACCOUNT_LOCKED_120S',
          locked: true,
          blockedUntil: lock.blockedUntil,
          serverNow,
          remainingSeconds: 120,
          consecutiveFailures: lock.consecutiveFailures,
        });
        return;
      }

      appendAuditLog(
        user?.id || 'anon',
        normIdentifier,
        user?.accessLevel || 'ANONIMO',
        'FALHA_AUTENTICACAO_SENHA',
        `Falha de autenticação (${lock.consecutiveFailures}/${LOCKOUT_THRESHOLD}).`,
        ip
      );
      saveDatabase(dbState);
      persistLock(lock);
      res.status(401).json({
        error:
          'Não foi possível entrar. Confira os dados ou tente novamente após o prazo indicado.',
        code: 'INVALID_CREDENTIALS',
        locked: false,
        blockedUntil: null,
        serverNow,
        remainingSeconds: 0,
        remainingAttempts: Math.max(0, LOCKOUT_THRESHOLD - lock.consecutiveFailures),
      });
      return;
    }

    // 3. Senha correta fora de bloqueio: zera contadores
    userGlobalFailures.delete(user.id);
    if (lock.consecutiveFailures > 0 || lock.blockedUntil !== null) {
      lock.consecutiveFailures = 0;
      lock.blockedUntil = null;
      lock.lastFailureAt = 0;
      persistLock(lock);
    }

    // 4. Verify account approval status BEFORE issuing any session
    if (user.approvalStatus === 'PENDENTE') {
      appendAuditLog(
        user.id,
        user.name,
        user.accessLevel,
        'LOGIN_CONTA_PENDENTE_RETIDO',
        `Tentativa de entrada com conta PENDENTE (${user.login}). Acesso retido até aprovação do administrador.`,
        ip
      );
      saveDatabase(dbState);
      res.status(403).json({
        error:
          'Sua solicitação de acesso foi recebida e aguarda a liberação do administrador.',
        code: 'ACCOUNT_PENDING',
        approvalStatus: 'PENDENTE',
      });
      return;
    }

    if (user.approvalStatus === 'RECUSADO') {
      appendAuditLog(
        user.id,
        user.name,
        user.accessLevel,
        'LOGIN_CONTA_RECUSADA_BLOQUEADO',
        `Tentativa de entrada em conta RECUSADA (${user.login}).`,
        ip
      );
      saveDatabase(dbState);
      res.status(403).json({
        error: 'O acesso desta conta não foi aprovado pela administração.',
        code: 'ACCOUNT_REJECTED',
        approvalStatus: 'RECUSADO',
      });
      return;
    }

    if (user.approvalStatus === 'SUSPENSO' || !user.active) {
      appendAuditLog(
        user.id,
        user.name,
        user.accessLevel,
        'LOGIN_CONTA_SUSPENSA_BLOQUEADO',
        `Tentativa de entrada em conta SUSPENSA/INATIVA (${user.login}).`,
        ip
      );
      saveDatabase(dbState);
      res.status(403).json({
        error: 'Esta conta encontra-se suspensa. Entre em contato com o administrador.',
        code: 'ACCOUNT_SUSPENDED',
        approvalStatus: 'SUSPENSO',
      });
      return;
    }

    // 5. Approved & Active -> Issue HttpOnly session cookie + CSRF token
    const ttl = rememberMe ? REMEMBER_SESSION_TTL_MS : SESSION_TTL_MS;
    const sess = createSignedStatelessSession(
      user.id,
      serverNow,
      serverNow + ttl,
      ip,
      String(req.headers['user-agent'] || '').slice(0, 200)
    );
    const { sessionId, csrfToken } = sess;

    appendAuditLog(
      user.id,
      user.name,
      user.accessLevel,
      'LOGIN_SUCESSO_SERVIDOR',
      `Login autenticado com sucesso no servidor (${user.login} • ${user.accessLevel}).`,
      ip
    );
    await saveDatabaseAsync(dbState);
    await flushPendingNeonWrites();

    const isSecure = isRequestSecure(req);
    setSessionCookie(res, sessionId, ttl, isSecure);

    res.json({
      ok: true,
      csrfToken,
      ...(isProductionRuntime ? {} : { sessionId }),
      user: sanitizeUserForClient(user, dbState.systemConfig),
      systemConfig: dbState.systemConfig,
    });
  });



  // (Cadastro público bloqueado pelo middleware acima com 403 PUBLIC_REGISTRATION_DISABLED)

  // --------------------------------------------------------------------------
  // REQUIREMENT 6: VALIDATE CURRENT SESSION & LOGOUT
  // --------------------------------------------------------------------------
  app.get('/api/auth/session', (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const headerSid = readSessionHeader(req);
    const sid = cookies.rodovar_sid || headerSid;
    const sess = resolveSessionRecord(sid);

    if (!sid || !sess) {
      res.status(401).json({
        authenticated: false,
        systemConfig: dbState.systemConfig,
      });
      return;
    }

    if (Date.now() >= sess.expiresAt) {
      revokedSessionIds.add(sid);
      void persistSessionRevocationToNeon(sid, sess.userId);
      delete dbState.sessions[sid];
      saveDatabase(dbState);
      clearSessionCookie(res, isRequestSecure(req));
      res.status(401).json({
        authenticated: false,
        systemConfig: dbState.systemConfig,
      });
      return;
    }

    const user = dbState.users.find((u) => u.id === sess.userId);
    if (!user || user.approvalStatus !== 'APROVADO' || !user.active) {
      revokedSessionIds.add(sid);
      void persistSessionRevocationToNeon(sid, sess.userId);
      delete dbState.sessions[sid];
      saveDatabase(dbState);
      clearSessionCookie(res, isRequestSecure(req));
      res.status(403).json({
        authenticated: false,
        error: 'Sua conta não está ativa ou aprovada.',
        systemConfig: dbState.systemConfig,
      });
      return;
    }

    res.json({
      authenticated: true,
      csrfToken: sess.csrfToken,
      ...(isProductionRuntime ? {} : { sessionId: sess.sessionId }),
      user: sanitizeUserForClient(user, dbState.systemConfig),
      systemConfig: dbState.systemConfig,
    });
  });

  app.post('/api/auth/logout', async (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const headerSid = readSessionHeader(req);
    const sid = cookies.rodovar_sid || headerSid;
    const sess = resolveSessionRecord(sid);
    if (sid) {
      revokedSessionIds.add(sid);
      void persistSessionRevocationToNeon(sid, sess?.userId);
    }
    if (sid && sess) {
      const user = dbState.users.find((u) => u.id === sess.userId);
      if (user) {
        appendAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'LOGOUT_SESSAO',
          `Sessão encerrada pelo usuário (${user.login}).`,
          req.ip
        );
      }
      delete dbState.sessions[sid];
      await saveDatabaseAsync(dbState);
    }
    await flushPendingNeonWrites();
    clearSessionCookie(res, isRequestSecure(req));
    res.json({ ok: true });
  });

  // --------------------------------------------------------------------------
  // REQUIREMENT 4: PASSWORD RECOVERY WITH SINGLE-USE EXPIRING TOKEN
  // (Never unlocks RECUSADO, SUSPENSO, or PENDENTE accounts)
  // --------------------------------------------------------------------------
  app.post('/api/auth/request-password-reset', requireAdminSession, async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkIpRateLimit(ip, 'pw_reset_req', 6)) {
      res.status(429).json({
        error: 'Muitas solicitações de recuperação. Aguarde um minuto.',
      });
      return;
    }

    const { identifier } = req.body || {};
    const user = findUserByIdentifier(String(identifier || ''));

    // Only issue a valid token if the account exists AND is APROVADO and active
    if (user && user.approvalStatus === 'APROVADO' && user.active) {
      const rawToken = `RDV-RST-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const now = Date.now();

      // Invalidate any previous unused tokens for this user
      for (const t of dbState.passwordResetTokens) {
        if (t.userId === user.id) t.used = true;
      }
      void markUserPasswordResetTokensUsedInNeon(user.id);

      const newTokenRecord = {
        tokenHash,
        userId: user.id,
        createdAt: now,
        expiresAt: now + 15 * 60 * 1000, // 15 minutes expiration
        used: false,
      };
      dbState.passwordResetTokens.push(newTokenRecord);
      void persistPasswordResetTokenToNeon(newTokenRecord);

      appendAuditLog(
        user.id,
        user.name,
        user.accessLevel,
        'TOKEN_RECUPERACAO_SENHA_EMITIDO',
        `Token único de recuperação de senha emitido com expiração de 15 minutos.`,
        ip
      );
      await saveDatabaseAsync(dbState);
      await flushPendingNeonWrites();

      res.json({
        ok: true,
        message:
          'Token único de recuperação gerado com validade de 15 minutos.',
        resetToken: rawToken,
        expiresInMinutes: 15,
      });
      return;
    }

    // For non-existent, PENDENTE, RECUSADO, or SUSPENSO accounts: do not issue token or unlock
    res.status(403).json({
      error:
        'Não foi possível iniciar a recuperação de senha. Contas pendentes, recusadas, suspensas ou inexistentes não podem ser desbloqueadas por recuperação.',
      code: 'RESET_NOT_ELIGIBLE',
    });
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    // Limite por IP: impede tentar códigos de recuperação em massa
    if (!checkIpRateLimit(req.ip || 'unknown', 'pw_reset_use', 10)) {
      res.status(429).json({ error: 'Muitas tentativas. Aguarde um minuto e tente novamente.', code: 'RATE_LIMITED' });
      return;
    }
    const { token, newPassword } = req.body || {};
    const rawToken = String(token || '').trim().toUpperCase();
    if (!rawToken) {
      res.status(400).json({ error: 'Informe o token único de recuperação.' });
      return;
    }

    const pwCheck = validateStrongPasswordPolicy(String(newPassword || ''));
    if (!pwCheck.valid) {
      res.status(400).json({ error: pwCheck.reason });
      return;
    }

    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const now = Date.now();
    const record = dbState.passwordResetTokens.find(
      (t) => t.tokenHash === tokenHash && !t.used && now < t.expiresAt
    );

    if (!record) {
      res.status(400).json({
        error: 'Token de recuperação inválido, já utilizado ou expirado.',
        code: 'INVALID_RESET_TOKEN',
      });
      return;
    }

    const user = dbState.users.find((u) => u.id === record.userId);
    const onboarding=(record as any).onboarding && (dbState as any).accessPolicy?.authorizedUids.includes(user?.id);
    if (!user || (!onboarding && (user.approvalStatus !== 'APROVADO' || !user.active))) {
      record.used = true;
      void persistPasswordResetTokenToNeon(record);
      saveDatabase(dbState);
      res.status(403).json({
        error: 'Esta conta não está autorizada ou encontra-se suspensa/recusada.',
        code: 'ACCOUNT_NOT_ELIGIBLE',
      });
      return;
    }

    // Mark single-use token as used immediately
    record.used = true;
    void persistPasswordResetTokenToNeon(record);
    const { hash, salt } = await hashPasswordAsync(String(newPassword));
    user.passwordHash = hash;
    user.passwordSalt = salt;
    user.mustChangePassword = false;
    if (onboarding) { user.active=true; user.approvalStatus='APROVADO'; }

    // Revoke existing sessions so user logs in fresh with new password
    revokeAllSessionsForUser(user.id);

    appendAuditLog(
      user.id,
      user.name,
      user.accessLevel,
      'SENHA_REDEFINIDA_COM_TOKEN_UNICO',
      `Senha redefinida com sucesso via token único para ${user.login}.`,
      req.ip
    );
    void persistUserToNeon(user);
    await saveDatabaseAsync(dbState);
    await flushPendingNeonWrites();

    res.json({
      ok: true,
      message: 'Senha redefinida com sucesso! Você já pode entrar com sua nova senha.',
    });
  });

  // --------------------------------------------------------------------------
  // PROTECTED DIRECTORY & EMPLOYEE LIST FOR APPROVED USERS
  // --------------------------------------------------------------------------

}
