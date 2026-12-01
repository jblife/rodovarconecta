// Rotas extraídas do server.ts (divisão em módulos, nov/2026). Mesma lógica, sem mudança de comportamento.
import zlib from 'node:zlib';
import type { Express } from 'express';
import type { RouteContext } from './routeContext.ts';
import { flushPendingNeonWrites, markUserPasswordResetTokensUsedInNeon, persistAccessDecisionToNeon, persistAccessPolicyToNeon, persistPasswordResetTokenToNeon, persistSessionRevocationToNeon, persistUserToNeon } from '../../../neon.ts';
import { getDefaultPermissionsForDepartment, resolveAccessProfileFromSector } from '../../lib/permissions.ts';
import type { AccessDecisionRecord, AccountApprovalStatus, Department, UserRole } from '../../types/index.ts';
import type { AuthenticatedRequest, ServerUserRecord } from '../serverTypes.ts';
import crypto from 'crypto';

export function registerAccountRoutes(app: Express, ctx: RouteContext): void {
  const {
    appendAuditLog,
    clearAllLoginLocksForUser,
    countActiveAdmins,
    dbState,
    findUserByIdentifier,
    hashPasswordAsync,
    normalizeIdentifier,
    requireAdminSession,
    requireApprovedSession,
    revokeAllSessionsForUser,
    revokedSessionIds,
    sanitizeUserForClient,
    saveDatabaseAsync,
    validateStrongPasswordPolicy,
  } = ctx;

  // ------------------------------------------------------------------------
  // Colaboradores. Até EMPLOYEE_FULL_LIST_LIMIT pessoas a lista vem inteira (como sempre).
  // Acima disso (empresas grandes, ex.: 100 mil contas) a lista inicial traz só um subconjunto
  // prioritário e o restante é consultado por busca paginada — mandar dezenas de MB para cada
  // pessoa que abre o app travaria o celular e o servidor.
  // ------------------------------------------------------------------------
  const EMPLOYEE_FULL_LIST_LIMIT = Math.max(200, Number(process.env.RODOVAR_EMPLOYEE_LIST_LIMIT) || 3000);
  const PRIORITY_LIST_SIZE = Math.min(EMPLOYEE_FULL_LIST_LIMIT, 1500);
  const normalizeText = (v: unknown) =>
    String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const isVisibleTo = (u: any, isAdmin: boolean) => isAdmin || (u.approvalStatus === 'APROVADO' && u.active);
  // Caches derivados das contas (empresas grandes): renovados a cada 20 s ou quando o total muda
  const CACHE_MS = 20_000;
  const searchText = new WeakMap<object, { sig: string; hay: string }>();
  const haystackOf = (u: any) => {
    const sig = `${u.name}|${u.login}|${u.email}|${u.roleTitle}|${u.department}`;
    const hit = searchText.get(u);
    if (hit && hit.sig === sig) return hit.hay;
    const hay = normalizeText(sig.replace(/\|/g, ' '));
    searchText.set(u, { sig, hay });
    return hay;
  };
  let statsCache: { at: number; len: number; admin: boolean; value: any }[] = [];
  const priorityCache = new Map<string, { at: number; len: number; ids: string[]; total: number; body?: string; gz?: Buffer }>();
  // Envia a lista em cache já comprimida (gzip feito uma vez por renovação do cache)
  const sendCachedJson = (req: any, res: any, entry: { body?: string; gz?: Buffer }) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (entry.gz && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.send(entry.gz);
      return;
    }
    res.send(entry.body);
  };
  // Índice de busca: texto normalizado + situação de cada conta, montado no máximo a cada 20 s
  let searchIndex: { at: number; len: number; rows: { u: any; hay: string; approvedActive: boolean }[] } | null = null;
  const getSearchIndex = () => {
    if (searchIndex && searchIndex.len === dbState.users.length && Date.now() - searchIndex.at < CACHE_MS) return searchIndex.rows;
    const rows = dbState.users.map((u: any) => ({ u, hay: haystackOf(u), approvedActive: u.approvalStatus === 'APROVADO' && !!u.active }));
    searchIndex = { at: Date.now(), len: dbState.users.length, rows };
    return rows;
  };
  const isLeadership = (u: any) =>
    u.accessLevel === 'ADMINISTRADOR' ||
    u.accessLevel === 'DIRETORIA' ||
    u.accessProfile === 'DIRETORIA' ||
    u.accessProfile === 'FINANCEIRO' ||
    /gerent|diretor|coordenad|supervis/.test(normalizeText(u.roleTitle));

  app.get('/api/employees', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const me = req.sessionUser!;
    const isAdmin = me.accessLevel === 'ADMINISTRADOR';
    res.setHeader('Cache-Control', 'private, no-store');
    // Empresas grandes: responde do cache do setor antes de percorrer todas as contas
    const pkey = `${isAdmin ? 'A' : 'U'}|${me.department}|${(me as any).location || ''}`;
    const cachedP = dbState.users.length > EMPLOYEE_FULL_LIST_LIMIT ? priorityCache.get(pkey) : undefined;
    if (cachedP && cachedP.body && cachedP.len === dbState.users.length && Date.now() - cachedP.at < CACHE_MS) {
      sendCachedJson(req, res, cachedP);
      return;
    }
    const visibleUsers = dbState.users.filter((u) => isVisibleTo(u, isAdmin));
    if (visibleUsers.length <= EMPLOYEE_FULL_LIST_LIMIT) {
      res.json({
        employees: visibleUsers.map((u) => sanitizeUserForClient(u, dbState.systemConfig)),
        total: visibleUsers.length,
        truncated: false,
      });
      return;
    }
    // Subconjunto prioritário: a própria pessoa, a liderança e o mesmo setor/unidade (guardado em cache por setor/unidade)

    const picked = new Map<string, any>();
    const add = (u: any) => {
      if (picked.size < PRIORITY_LIST_SIZE && !picked.has(u.id)) picked.set(u.id, u);
    };
    const self = visibleUsers.find((u) => u.id === me.id);
    if (self) add(self);
    for (const u of visibleUsers) if (isLeadership(u)) add(u);
    for (const u of visibleUsers) if (u.department === me.department && (u as any).location === (me as any).location) add(u);
    for (const u of visibleUsers) if (u.department === me.department) add(u);
    const body = JSON.stringify({
      employees: [...picked.values()].map((u) => sanitizeUserForClient(u, dbState.systemConfig)),
      total: visibleUsers.length,
      truncated: true,
    });
    const entry = { at: Date.now(), len: dbState.users.length, ids: [...picked.keys()], total: visibleUsers.length, body, gz: zlib.gzipSync(body, { level: 6 }) };
    priorityCache.set(pkey, entry);
    sendCachedJson(req, res, entry);
  });

  // Busca paginada (nome, login, e-mail, cargo, setor) em todas as contas visíveis
  app.get('/api/employees/search', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const isAdmin = req.sessionUser?.accessLevel === 'ADMINISTRADOR';
    const q = normalizeText(req.query.q).trim();
    const department = String(req.query.department || '').trim();
    const status = String(req.query.status || '').trim().toUpperCase();
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const terms = q.split(/\s+/).filter(Boolean);
    const out: any[] = [];
    let total = 0;
    for (const row of getSearchIndex()) {
      const u = row.u;
      if (!isAdmin && !row.approvedActive) continue;
      if (department && department !== 'Todos' && u.department !== department) continue;
      if (status && status !== 'TODOS' && u.approvalStatus !== status) continue;
      if (terms.length && !terms.every((t) => row.hay.includes(t))) continue;
      if (total >= offset && out.length < limit) out.push(u);
      total++;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ employees: out.map((u) => sanitizeUserForClient(u, dbState.systemConfig)), total, offset, limit });
  });

  // Números do diretório calculados sobre todas as contas (não só a lista carregada)
  app.get('/api/employees/stats', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    const isAdmin = req.sessionUser?.accessLevel === 'ADMINISTRADOR';
    const cachedS = statsCache.find((c) => c.admin === isAdmin && c.len === dbState.users.length && Date.now() - c.at < CACHE_MS);
    if (cachedS) {
      res.setHeader('Cache-Control', 'private, no-store');
      res.json(cachedS.value);
      return;
    }
    const recentLimit = Date.now() - 30 * 86400000;
    const byDepartment: Record<string, number> = {};
    const byStatus: Record<string, number> = {};
    let total = 0, active = 0, pending = 0, firstAccess = 0, recent = 0, leaders = 0;
    for (const u of dbState.users) {
      byStatus[u.approvalStatus] = (byStatus[u.approvalStatus] || 0) + 1;
      if (!isVisibleTo(u, isAdmin)) continue;
      total++;
      const isActive = u.active !== false && u.approvalStatus !== 'PENDENTE';
      if (u.approvalStatus === 'PENDENTE') pending++;
      if (isActive) {
        active++;
        if (u.mustChangePassword) firstAccess++;
        if (isLeadership(u)) leaders++;
        if (u.department) byDepartment[u.department] = (byDepartment[u.department] || 0) + 1;
      }
      const joined = Date.parse(String((u as any).approvedAt || (u as any).requestedAt || ''));
      if (Number.isFinite(joined) && joined >= recentLimit) recent++;
    }
    const statsValue = {
      total, active, pending, inactive: Math.max(0, total - active - pending), firstAccess, recent, leaders,
      byDepartment, byStatus: isAdmin ? byStatus : undefined,
      departments: Object.keys(byDepartment).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      fullListLimit: EMPLOYEE_FULL_LIST_LIMIT,
    };
    statsCache = [...statsCache.filter((c) => c.admin !== isAdmin), { at: Date.now(), len: dbState.users.length, admin: isAdmin, value: statsValue }];
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(statsValue);
  });

  // --------------------------------------------------------------------------
  // REQUIREMENT 3: ADMINISTRAÇÃO > LIBERAÇÃO DE USO
  // --------------------------------------------------------------------------
  app.get(
    '/api/admin/access-requests',
    requireAdminSession,
    (req: AuthenticatedRequest, res) => {
      const pendingCount = dbState.users.filter((u) => u.approvalStatus === 'PENDENTE').length;
      // Empresas grandes: a lista vem paginada/filtrada (q, status, limit, offset) em vez de todas as contas.
      const q = normalizeText(req.query.q).trim();
      const status = String(req.query.status || '').trim().toUpperCase();
      const paginate = dbState.users.length > EMPLOYEE_FULL_LIST_LIMIT || req.query.limit !== undefined;
      let accountSource = dbState.users;
      let accountsTotal = dbState.users.length;
      if (paginate) {
        const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
        const offset = Math.max(0, Number(req.query.offset) || 0);
        const terms = q.split(/\s+/).filter(Boolean);
        // Pendentes primeiro: é o que a Administração precisa decidir
        const ordered = [
          ...dbState.users.filter((u) => u.approvalStatus === 'PENDENTE'),
          ...dbState.users.filter((u) => u.approvalStatus !== 'PENDENTE'),
        ];
        const filtered = ordered.filter((u) => {
          if (status && status !== 'TODOS' && u.approvalStatus !== status) return false;
          if (!terms.length) return true;
          const hay = haystackOf(u);
          return terms.every((t) => hay.includes(t));
        });
        accountsTotal = filtered.length;
        accountSource = filtered.slice(offset, offset + limit);
      }
      const statusCounts: Record<string, number> = {};
      for (const u of dbState.users) statusCounts[u.approvalStatus] = (statusCounts[u.approvalStatus] || 0) + 1;
      const accounts = accountSource.map((u) => sanitizeUserForClient(u, dbState.systemConfig));
      const formattedAuditLogs = dbState.auditLogs.slice(0, 300).map((entry: any) => ({
        ...entry,
        timestamp:
          entry.timestamp ||
          entry.timestampFormatted ||
          (entry.timestampIso
            ? new Date(entry.timestampIso).toLocaleString('pt-BR', {
                timeZone: 'America/Sao_Paulo',
              })
            : 'Agora'),
        actor: entry.actor || entry.actorName || 'Sistema',
      }));
      res.json({
        pendingCount,
        accounts,
        accountsTotal,
        accountsPaginated: paginate,
        statusCounts,
        totalAccounts: dbState.users.length,
        decisionsHistory: dbState.accessDecisions.slice(0, 100),
        auditLogs: formattedAuditLogs,
      });
    }
  );

  app.get(
    '/api/admin/audit-logs',
    requireAdminSession,
    (_req: AuthenticatedRequest, res) => {
      const formattedAuditLogs = dbState.auditLogs.slice(0, 300).map((entry: any) => ({
        ...entry,
        timestamp:
          entry.timestamp ||
          entry.timestampFormatted ||
          (entry.timestampIso
            ? new Date(entry.timestampIso).toLocaleString('pt-BR', {
                timeZone: 'America/Sao_Paulo',
              })
            : 'Agora'),
        actor: entry.actor || entry.actorName || 'Sistema',
      }));
      res.json({ ok: true, auditLogs: formattedAuditLogs });
    }
  );

  app.post(
    '/api/admin/access-requests/:userId/decision',
    requireAdminSession,
    async (req: AuthenticatedRequest, res) => {
      const admin = req.sessionUser!;
      const targetUserId = String(req.params.userId || '');
      const { action, accessLevel, permissoesPaginas, reason, department, roleTitle, accessProfile, location } =
        req.body || {};
      const nextLocation = typeof location === 'string' && location.trim() ? location.trim().slice(0, 80) : '';

      const targetUser = dbState.users.find((u) => u.id === targetUserId);
      if (!targetUser) {
        res.status(404).json({ error: 'Conta de usuário não encontrada.' });
        return;
      }

      // Rule: User cannot approve their own account
      if (admin.id === targetUser.id && (action === 'APROVAR' || targetUser.approvalStatus !== 'APROVADO')) {
        res.status(403).json({
          error: 'Operação bloqueada: o usuário não pode aprovar ou liberar a própria conta.',
          code: 'SELF_APPROVAL_FORBIDDEN',
        });
        return;
      }

      const validActions = ['APROVAR', 'RECUSAR', 'SUSPENDER', 'ALTERAR_PERMISSOES'];
      if (!validActions.includes(action)) {
        res.status(400).json({ error: 'Ação administrativa inválida.' });
        return;
      }

      const validRoles: UserRole[] = ['FUNCIONARIO', 'ADMINISTRADOR', 'DIRETORIA'];
      const nextRole: UserRole = validRoles.includes(accessLevel)
        ? accessLevel
        : targetUser.accessLevel;

      // Rule: Prevent deactivating, suspending, rejecting, or demoting the last active administrator
      const isCurrentlyActiveAdmin =
        targetUser.accessLevel === 'ADMINISTRADOR' &&
        targetUser.approvalStatus === 'APROVADO' &&
        targetUser.active;
      const willRemainActiveAdmin =
        (action === 'APROVAR' || action === 'ALTERAR_PERMISSOES') &&
        nextRole === 'ADMINISTRADOR';

      if (isCurrentlyActiveAdmin && !willRemainActiveAdmin) {
        const activeAdminsCount = countActiveAdmins();
        if (activeAdminsCount <= 1) {
          res.status(409).json({
            error:
              'Operação bloqueada: não é permitido suspender, recusar ou remover o privilégio do último administrador ativo do sistema.',
            code: 'LAST_ADMIN_PROTECTION',
          });
          return;
        }
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const nowFormatted = now.toLocaleString('pt-BR');
      const cleanReason = String(reason || '').trim().slice(0, 300);

      let newStatus: AccountApprovalStatus = targetUser.approvalStatus;
      if (nextLocation && (action === 'APROVAR' || action === 'ALTERAR_PERMISSOES')) (targetUser as any).location = nextLocation;
      if (action === 'APROVAR') {
        newStatus = 'APROVADO';
        targetUser.approvalStatus = 'APROVADO';
        targetUser.active = true;
        targetUser.accessLevel = nextRole;
        if (department) targetUser.department = department;
        if (roleTitle) targetUser.roleTitle = String(roleTitle).trim();
        const resolvedProfile = resolveAccessProfileFromSector(
          targetUser.department,
          nextRole,
          accessProfile,
          targetUser.roleTitle
        );
        if (resolvedProfile) targetUser.accessProfile = resolvedProfile;
        targetUser.permissoesPaginas =
          Array.isArray(permissoesPaginas) && permissoesPaginas.length > 0
            ? permissoesPaginas
            : getDefaultPermissionsForDepartment(targetUser.department, nextRole, targetUser.accessProfile);
        targetUser.approvedBy = `${admin.name} (${admin.login})`;
        targetUser.approvedAt = nowIso;
        targetUser.statusReason = cleanReason || 'Acesso permitido pelo administrador.';
        const policy = (dbState as any).accessPolicy;
        if (policy && Array.isArray(policy.authorizedUids) && !policy.authorizedUids.includes(targetUser.id) && targetUser.id !== policy.protectedAdminUid) {
          policy.authorizedUids.push(targetUser.id);
          void persistAccessPolicyToNeon(policy);
        }
      } else if (action === 'RECUSAR') {
        newStatus = 'RECUSADO';
        targetUser.approvalStatus = 'RECUSADO';
        targetUser.active = false;
        targetUser.approvedBy = `${admin.name} (${admin.login})`;
        targetUser.approvedAt = nowIso;
        targetUser.statusReason = cleanReason || 'Solicitação recusada pelo administrador.';
        revokeAllSessionsForUser(targetUser.id);
      } else if (action === 'SUSPENDER') {
        newStatus = 'SUSPENSO';
        targetUser.approvalStatus = 'SUSPENSO';
        targetUser.active = false;
        targetUser.approvedBy = `${admin.name} (${admin.login})`;
        targetUser.approvedAt = nowIso;
        targetUser.statusReason = cleanReason || 'Conta suspensa pelo administrador.';
        revokeAllSessionsForUser(targetUser.id);
      } else if (action === 'ALTERAR_PERMISSOES') {
        targetUser.accessLevel = nextRole;
        if (department) targetUser.department = department;
        if (roleTitle) targetUser.roleTitle = String(roleTitle).trim();
        const resolvedProfile = resolveAccessProfileFromSector(
          targetUser.department,
          nextRole,
          accessProfile,
          targetUser.roleTitle
        );
        if (resolvedProfile) targetUser.accessProfile = resolvedProfile;
        if (Array.isArray(permissoesPaginas) && permissoesPaginas.length > 0) {
          targetUser.permissoesPaginas = permissoesPaginas;
        } else {
          targetUser.permissoesPaginas = getDefaultPermissionsForDepartment(
            targetUser.department,
            nextRole,
            targetUser.accessProfile
          );
        }
        targetUser.approvedBy = `${admin.name} (${admin.login})`;
        targetUser.approvedAt = nowIso;
        if (cleanReason) targetUser.statusReason = cleanReason;
      }

      const decisionRecord: AccessDecisionRecord = {
        id: `dec-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        targetUserId: targetUser.id,
        targetName: targetUser.name,
        targetLogin: targetUser.login,
        adminId: admin.id,
        adminName: `${admin.name} (${admin.login})`,
        action,
        newStatus,
        accessLevel: targetUser.accessLevel,
        permissoesPaginas: targetUser.permissoesPaginas,
        reason: cleanReason || undefined,
        timestampIso: nowIso,
        timestampFormatted: nowFormatted,
      };

      dbState.accessDecisions.unshift(decisionRecord);
      void persistAccessDecisionToNeon(decisionRecord);
      appendAuditLog(
        admin.id,
        admin.name,
        admin.accessLevel,
        `DECISAO_LIBERACAO_USO_${action}`,
        `Administrador ${admin.login} executou ${action} na conta ${targetUser.name} (${targetUser.login}) -> Situação: ${newStatus}, Perfil: ${targetUser.accessLevel}.${cleanReason ? ` Motivo: ${cleanReason}` : ''}`,
        req.ip
      );
      await persistUserToNeon(targetUser);
      await saveDatabaseAsync(dbState);
      await flushPendingNeonWrites();

      const pendingCount = dbState.users.filter((u) => u.approvalStatus === 'PENDENTE').length;
      res.json({
        ok: true,
        pendingCount,
        user: sanitizeUserForClient(targetUser, dbState.systemConfig),
        decision: decisionRecord,
      });
    }
  );

  // Admin direct account creation or update (preserving security rules)
  app.post('/api/admin/users', requireAdminSession, async (req: AuthenticatedRequest, res) => {
    const admin = req.sessionUser!;
    const {
      name,
      login,
      email,
      password,
      department,
      roleTitle,
      accessLevel,
      phoneExt,
      permissoesPaginas,
      mustChangePassword,
    } = req.body || {};

    const cleanName = String(name || '').trim().replace(/[<>]/g, '');
    const normLogin = normalizeIdentifier(login || email);
    if (!cleanName || !normLogin) {
      res.status(400).json({ error: 'Nome e login são obrigatórios.' });
      return;
    }

    const pwCheck = validateStrongPasswordPolicy(String(password || ''));
    if (!pwCheck.valid) {
      res.status(400).json({ error: pwCheck.reason });
      return;
    }

    let finalLogin = normLogin;
    if (findUserByIdentifier(finalLogin)) {
      finalLogin = `${normLogin}-${crypto.randomBytes(2).toString('hex')}`;
    }

    const { hash, salt } = await hashPasswordAsync(String(password));
    const nowIso = new Date().toISOString();
    const role: UserRole = ['FUNCIONARIO', 'ADMINISTRADOR', 'DIRETORIA'].includes(accessLevel)
      ? accessLevel
      : 'FUNCIONARIO';
    const dept: Department = department || 'Operacional';
    const cleanRoleTitle = String(roleTitle || 'Colaborador Corporativo').trim();
    const resolvedProfile = resolveAccessProfileFromSector(
      dept,
      role,
      req.body?.accessProfile,
      cleanRoleTitle
    );

    const newUser: ServerUserRecord = {
      id: `emp-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      name: cleanName,
      email: (email ? normalizeIdentifier(email) : normLogin.includes('@') ? normLogin : `${normLogin}@rodovar.com.br`),
      login: finalLogin,
      passwordHash: hash,
      passwordSalt: salt,
      mustChangePassword: Boolean(mustChangePassword),
      roleTitle: cleanRoleTitle,
      department: dept,
      accessLevel: role,
      ...(resolvedProfile ? { accessProfile: resolvedProfile } : {}),
      avatar: '',
      hasCustomAvatar: false,
      approvalStatus: 'APROVADO',
      requestedAt: nowIso,
      approvedBy: `${admin.name} (${admin.login})`,
      approvedAt: nowIso,
      phoneExt: String(phoneExt || '71 9 9920-2476').trim(),
      phone: String(phoneExt || '71 9 9920-2476').trim(),
      // Unidade (filial) da pessoa: escolhida no cadastro (padrão Salvador)
      location: String(req.body?.location || 'BA - Salvador').trim().slice(0, 80) || 'BA - Salvador',
      joinedAt: new Date().toLocaleDateString('pt-BR'),
      active: true,
      permissoesPaginas:
        Array.isArray(permissoesPaginas) && permissoesPaginas.length > 0
          ? permissoesPaginas
          : getDefaultPermissionsForDepartment(dept, role, resolvedProfile),
    };

    const policy = (dbState as any).accessPolicy;
    if (policy && Array.isArray(policy.authorizedUids) && !policy.authorizedUids.includes(newUser.id)) {
      policy.authorizedUids.push(newUser.id);
      void persistAccessPolicyToNeon(policy);
    }
    dbState.users.unshift(newUser);
    appendAuditLog(
      admin.id,
      admin.name,
      admin.accessLevel,
      'CRIACAO_CONTA_PELO_ADMIN',
      `Criou conta aprovada para ${newUser.name} (${newUser.login} • ${newUser.accessLevel}).`,
      req.ip
    );
    void persistUserToNeon(newUser);
    await saveDatabaseAsync(dbState);
    await flushPendingNeonWrites();

    res.status(201).json({
      ok: true,
      user: sanitizeUserForClient(newUser, dbState.systemConfig),
    });
  });

  app.put('/api/admin/users/:userId', requireAdminSession, async (req: AuthenticatedRequest, res) => {
    const admin = req.sessionUser!;
    const targetId = String(req.params.userId || '');
    const target = dbState.users.find((u) => u.id === targetId);
    if (!target) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }

    const {
      name,
      login,
      email,
      password,
      department,
      roleTitle,
      accessLevel,
      accessProfile,
      phoneExt,
      permissoesPaginas,
      mustChangePassword,
      active,
    } = req.body || {};

    const protectedAdminUid = (dbState as any).accessPolicy?.protectedAdminUid || 'emp-admin-master';
    if (active === false && target.id === protectedAdminUid) {
      res.status(409).json({
        error: 'Operação bloqueada: não é permitido desativar o Administrador Master protegido.',
        code: 'PROTECTED_ADMIN_DEACTIVATION',
      });
      return;
    }

    // Prevent removing or deactivating the last active administrator
    if (
      target.accessLevel === 'ADMINISTRADOR' &&
      target.approvalStatus === 'APROVADO' &&
      target.active &&
      ((accessLevel && accessLevel !== 'ADMINISTRADOR') || active === false)
    ) {
      if (countActiveAdmins() <= 1) {
        res.status(409).json({
          error:
            'Operação bloqueada: não é permitido remover ou desativar o último administrador ativo.',
          code: 'LAST_ADMIN_PROTECTION',
        });
        return;
      }
    }

    if (name) target.name = String(name).trim();
    if (login) target.login = normalizeIdentifier(login);
    if (email) target.email = normalizeIdentifier(email);
    if (department) target.department = department;
    if (roleTitle) target.roleTitle = String(roleTitle).trim();
    if (accessLevel && ['FUNCIONARIO', 'ADMINISTRADOR', 'DIRETORIA'].includes(accessLevel)) {
      target.accessLevel = accessLevel;
    }
    if (
      department !== undefined ||
      accessLevel !== undefined ||
      accessProfile !== undefined
    ) {
      const resolvedProfile = resolveAccessProfileFromSector(
        target.department,
        target.accessLevel,
        accessProfile,
        target.roleTitle
      );
      if (resolvedProfile) {
        target.accessProfile = resolvedProfile;
      }
    }
    if (typeof req.body?.location === 'string' && req.body.location.trim()) {
      (target as any).location = req.body.location.trim().slice(0, 80);
    }
    if (phoneExt !== undefined) {
      target.phoneExt = String(phoneExt).trim();
      target.phone = target.phoneExt;
    }
    if (Array.isArray(permissoesPaginas) && permissoesPaginas.length > 0) {
      target.permissoesPaginas = permissoesPaginas;
    }
    if (typeof mustChangePassword === 'boolean') {
      target.mustChangePassword = mustChangePassword;
    }
    if (typeof active === 'boolean') {
      target.active = active;
    }

    if (password && String(password).trim() !== '') {
      const pwCheck = validateStrongPasswordPolicy(String(password));
      if (!pwCheck.valid) {
        res.status(400).json({ error: pwCheck.reason });
        return;
      }
      const { hash, salt } = await hashPasswordAsync(String(password));
      target.passwordHash = hash;
      target.passwordSalt = salt;
    }

    appendAuditLog(
      admin.id,
      admin.name,
      admin.accessLevel,
      'ATUALIZACAO_CONTA_PELO_ADMIN',
      `Atualizou dados/permissões de ${target.name} (${target.login} • ${target.accessLevel}).`,
      req.ip
    );
    if (target.id === admin.id && req.sessionRecord?.sessionId) {
      for (const [sid, session] of Object.entries(dbState.sessions)) {
        if (session.userId === target.id && sid !== req.sessionRecord.sessionId) {
          revokedSessionIds.add(sid);
          void persistSessionRevocationToNeon(sid, target.id);
          delete dbState.sessions[sid];
        }
      }
    } else {
      revokeAllSessionsForUser(target.id);
    }
    await persistUserToNeon(target);
    await saveDatabaseAsync(dbState);
    await flushPendingNeonWrites();

    res.json({
      ok: true,
      user: sanitizeUserForClient(target, dbState.systemConfig),
    });
  });

  app.post('/api/admin/users/:userId/password', requireAdminSession, async (req: AuthenticatedRequest, res) => {
    const admin = req.sessionUser!;
    const targetId = String(req.params.userId || '');
    const target = dbState.users.find((u) => u.id === targetId);
    if (!target) {
      res.status(404).json({ error: 'Colaborador não encontrado.' });
      return;
    }

    const { password, mustChangePassword } = req.body || {};
    const pwStr = String(password || '');
    const pwCheck = validateStrongPasswordPolicy(pwStr);
    if (!pwCheck.valid) {
      res.status(400).json({ error: pwCheck.reason });
      return;
    }

    const { hash, salt } = await hashPasswordAsync(pwStr);
    target.passwordHash = hash;
    target.passwordSalt = salt;
    target.mustChangePassword =
      typeof mustChangePassword === 'boolean' ? mustChangePassword : false;

    // Libera todos os bloqueios de login do usuário (de qualquer IP) para a nova senha valer já
    clearAllLoginLocksForUser(target.id);

    if (target.id === admin.id && req.sessionRecord?.sessionId) {
      for (const [sid, session] of Object.entries(dbState.sessions)) {
        if (session.userId === target.id && sid !== req.sessionRecord.sessionId) {
          revokedSessionIds.add(sid);
          void persistSessionRevocationToNeon(sid, target.id);
          delete dbState.sessions[sid];
        }
      }
    } else {
      revokeAllSessionsForUser(target.id);
    }

    appendAuditLog(
      admin.id,
      admin.name,
      admin.accessLevel,
      'ALTERACAO_SENHA_PELO_ADMIN',
      `Alterou a senha de ${target.name} (${target.login})${target.mustChangePassword ? ' com troca obrigatória no próximo acesso' : ''}.`,
      req.ip
    );

    await persistUserToNeon(target);
    await saveDatabaseAsync(dbState);
    await flushPendingNeonWrites();

    res.json({
      ok: true,
      user: sanitizeUserForClient(target, dbState.systemConfig),
    });
  });

  // --------------------------------------------------------------------------
  // REQUIREMENT 1: AVATAR UPLOAD, VALIDATION, METADATA REMOVAL & RESTORE DEFAULT
  // --------------------------------------------------------------------------

  app.post('/api/admin/first-access/:uid', requireAdminSession, async (req: AuthenticatedRequest, res) => {
    const user = dbState.users.find((u) => u.id === req.params.uid);
    const policy = (dbState as any).accessPolicy;
    if (!user || !policy?.authorizedUids.includes(user.id)) {
      res.status(403).json({ error: 'Identidade ainda não vinculada à lista autorizada.' });
      return;
    }
    const token = 'RDV-RST-' + crypto.randomBytes(24).toString('hex').toUpperCase();
    for (const t of dbState.passwordResetTokens) {
      if (t.userId === user.id) t.used = true;
    }
    void markUserPasswordResetTokensUsedInNeon(user.id);
    const newTokenRecord = {
      tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
      userId: user.id,
      createdAt: Date.now(),
      expiresAt: Date.now() + 86400000,
      used: false,
      onboarding: true,
    };
    dbState.passwordResetTokens.push(newTokenRecord as any);
    void persistPasswordResetTokenToNeon(newTokenRecord);
    revokeAllSessionsForUser(user.id);
    await saveDatabaseAsync(dbState);
    await flushPendingNeonWrites();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ token, login: user.login, expiresInHours: 24 });
  });

}
