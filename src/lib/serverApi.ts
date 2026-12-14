import {newRequestKey} from './requestKey';
import {
  AccessDecisionRecord,
  AccountApprovalStatus,
  CollectionAuthorizationRecord,
  CollectionAuthorizationStatus,
  CollectionUrgencyLevel,
  CommercialFreightStatus,
  CorporateDocument,
  Department,
  Employee,
  FleetVehicleStatus,
  FreightCommercialOrigin,
  FreightCteControl,
  FreightCteFiscalStatus,
  FreightExecutionModality,
  FreightOperationalDatesSummary,
  IntelligentRouteRecord,
  MonitoringFreightStatus,
  OperationalFreightStatus,
  OwnFleetTripCosts,
  RodovarFleetVehicle,
  RouteConflictAlert,
  RouteStatus,
  RouteMunkOperation,
  EquipeApoio,
  RouteStopItem,
  SystemConfig,
  UnifiedFreightAttachment,
  UnifiedFreightChecklist,
  UnifiedFreightComment,
  UnifiedFreightDetailsPayload,
  UnifiedFreightOccurrence,
  UnifiedFreightRecord,
  UserRole,
  UserSocialProfile,
  SocialPost,
  SocialComment,
} from '../types';

export const DEFAULT_NEUTRAL_AVATAR_URL = '/assets/default-avatar.png';

let currentCsrfToken: string | null = null;
let currentSessionId: string | null = null;
const authResetListeners = new Set<() => void>();

export function onAuthTokensReset(listener: () => void): () => void {
  authResetListeners.add(listener);
  return () => authResetListeners.delete(listener);
}

// Segurança: o identificador de sessão vive SOMENTE no cookie HttpOnly (inacessível a scripts).
// Aqui guardamos apenas o token CSRF, em sessionStorage (some ao fechar a aba) — ao reabrir,
// /api/auth/session devolve um novo token a partir do cookie.
const CSRF_STORAGE_KEY = 'rodovar_csrf_v3';
try {
  // Limpa o formato antigo, que expunha o identificador de sessão no localStorage.
  localStorage.removeItem('rodovar_security_tokens_v2');
  sessionStorage.removeItem('rodovar_security_tokens_v2');
} catch {
  // ignore storage errors
}

export function setAuthTokens(csrfToken: string | null, _sessionId?: string | null) {
  currentCsrfToken = csrfToken;
  currentSessionId = null;
  if (!csrfToken) {
    for (const listener of authResetListeners) {
      try {
        listener();
      } catch {
        // ignore cleanup listener error
      }
    }
  }
  try {
    if (csrfToken) {
      sessionStorage.setItem(CSRF_STORAGE_KEY, csrfToken);
    } else {
      sessionStorage.removeItem(CSRF_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function loadStoredAuthTokens(): { csrfToken: string | null; sessionId: string | null } {
  if (!currentCsrfToken) {
    try {
      currentCsrfToken = sessionStorage.getItem(CSRF_STORAGE_KEY) || null;
    } catch {
      // ignore
    }
  }
  return { csrfToken: currentCsrfToken, sessionId: null };
}

export function getAuthHeaders(
  extra: Record<string, string> | boolean = {}
): Record<string, string> {
  const { csrfToken, sessionId } = loadStoredAuthTokens();
  const extraHeaders = typeof extra === 'object' && extra !== null ? extra : {};
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
  if (sessionId) headers['X-Rodovar-Session'] = sessionId;
  return headers;
}

export function withRevisionParam(url: string | undefined, revision: number = 1): string {
  const clean = (url || DEFAULT_NEUTRAL_AVATAR_URL).trim();
  if (!clean || clean.startsWith('data:')) return clean || DEFAULT_NEUTRAL_AVATAR_URL;
  const base = clean.split('?')[0];
  return `${base}?rev=${revision}`;
}

export function resolveAvatarUrl(
  emp?: Partial<Employee> | null,
  systemConfig?: SystemConfig | null
): string {
  const rev = systemConfig?.revision || 1;
  if (
    emp?.hasCustomAvatar &&
    emp?.avatar &&
    emp.avatar.trim() !== '' &&
    !emp.avatar.includes('default-avatar.png')
  ) {
    return emp.avatar.trim();
  }
  const defaultAvatarBase = systemConfig?.defaultAvatar?.imageUrl || DEFAULT_NEUTRAL_AVATAR_URL;
  return withRevisionParam(defaultAvatarBase, rev);
}

function createTimeoutSignal(timeoutMs = 10000): { signal: AbortSignal; clear: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return {
    signal: controller.signal,
    clear: () => clearTimeout(timer),
  };
}

export function sanitizeApiErrorMessage(
  err: unknown,
  fallback = 'Falha de comunicação com o servidor. Tente novamente em instantes.'
): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (
    !raw ||
    raw.includes('Unexpected token') ||
    raw.includes('is not valid JSON') ||
    raw.includes('<html') ||
    raw.includes('<!DOCTYPE')
  ) {
    return fallback;
  }
  return raw;
}

async function safeParseJson(res: Response): Promise<any> {
  try {
    const text = await res.text();
    if (!text) return {};
    return JSON.parse(text);
  } catch {
    return {
      ok: false,
      error: res.ok
        ? 'Resposta inválida do servidor.'
        : `Servidor temporariamente indisponível (HTTP ${res.status}). Tente novamente.`,
    };
  }
}

export interface NeonHealthDiagnostic {
  ok: boolean;
  serverOnline: boolean;
  connected: boolean;
  databaseUrlConfigured: boolean;
  quotaExceeded: boolean;
  errorCode: string;
  reason: string | null;
  host?: string | null;
  database?: string | null;
  usersLoaded?: number;
}

export async function apiFetchNeonHealth(refresh = false): Promise<NeonHealthDiagnostic | null> {
  const { signal, clear } = createTimeoutSignal(8000);
  try {
    const res = await fetch(`/api/neon/health${refresh ? '?refresh=1' : ''}`, {
      method: 'GET',
      credentials: 'include',
      signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || typeof data !== 'object') return null;
    return data as NeonHealthDiagnostic;
  } catch {
    return null;
  } finally {
    clear();
  }
}

export async function apiFetchSession(): Promise<{
  authenticated: boolean;
  user?: Employee;
  csrfToken?: string;
  sessionId?: string;
  systemConfig?: SystemConfig;
  pendingAccessRequestsCount?: number;
  apiError?: string;
  errorCode?: string;
  quotaExceeded?: boolean;
  serverOnline?: boolean;
  httpStatus?: number;
}> {
  const { sessionId } = loadStoredAuthTokens();
  const headers: Record<string, string> = {};
  if (sessionId) headers['X-Rodovar-Session'] = sessionId;

  const { signal, clear } = createTimeoutSignal(12000);
  try {
    const res = await fetch('/api/auth/session', {
      method: 'GET',
      credentials: 'include',
      headers,
      signal,
    });
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object') {
      if (res.status === 401 || res.status === 403) {
        setAuthTokens(null, null);
        return { authenticated: false };
      }
      throw new Error(`Resposta inválida do servidor (HTTP ${res.status}).`);
    }
    if (res.ok && data.authenticated && data.csrfToken) {
      setAuthTokens(data.csrfToken, data.sessionId);
    } else if (res.status === 401 || res.status === 403) {
      setAuthTokens(null, null);
    }
    if (!res.ok && res.status >= 500) {
      return {
        ...data,
        authenticated: false,
        httpStatus: res.status,
        apiError:
          typeof data.error === 'string' && data.error.trim()
            ? data.error
            : `Servidor retornou erro HTTP ${res.status}.`,
        errorCode: data.code,
        quotaExceeded: Boolean(data.quotaExceeded),
        serverOnline: data.serverOnline ?? true,
      };
    }
    return {
      ...data,
      httpStatus: res.status,
    };
  } finally {
    clear();
  }
}

export async function apiCheckLockStatus(identifier: string): Promise<{
  locked: boolean;
  blockedUntil: number | null;
  serverNow: number;
  remainingSeconds: number;
  message?: string;
}> {
  const { signal, clear } = createTimeoutSignal(6000);
  try {
    const res = await fetch(
      `/api/auth/lock-status?identifier=${encodeURIComponent(identifier.trim())}`,
      {
        method: 'GET',
        credentials: 'include',
        signal,
      }
    );
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object') {
      return { locked: false, blockedUntil: null, serverNow: Date.now(), remainingSeconds: 0 };
    }
    return data;
  } finally {
    clear();
  }
}

export async function apiLogin(
  identifier: string,
  password: string,
  rememberMe: boolean
): Promise<{
  ok: boolean;
  status: number;
  user?: Employee;
  csrfToken?: string;
  sessionId?: string;
  systemConfig?: SystemConfig;
  error?: string;
  code?: string;
  locked?: boolean;
  blockedUntil?: number | null;
  serverNow?: number;
  remainingSeconds?: number;
  remainingAttempts?: number;
  approvalStatus?: AccountApprovalStatus;
}> {
  const { signal, clear } = createTimeoutSignal(12000);
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password, rememberMe }),
      signal,
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok && data.csrfToken) {
      setAuthTokens(data.csrfToken, data.sessionId);
    }
    return {
      ...data,
      ok: Boolean(res.ok && data.ok),
      status: res.status,
    };
  } finally {
    clear();
  }
}

export async function apiLogout(): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
  } finally {
    setAuthTokens(null, null);
  }
}

export async function apiRequestPasswordReset(identifier: string): Promise<{
  ok: boolean;
  message?: string;
  resetToken?: string;
  error?: string;
}> {
  const res = await fetch('/api/auth/request-password-reset', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier }),
  });
  const data = await safeParseJson(res);
  return {
    ok: Boolean(res.ok && data.ok),
    message: data.message,
    resetToken: data.resetToken,
    error: data.error,
  };
}

export async function apiResetPasswordWithToken(
  token: string,
  newPassword: string
): Promise<{
  ok: boolean;
  message?: string;
  error?: string;
}> {
  const res = await fetch('/api/auth/reset-password', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, newPassword }),
  });
  const data = await safeParseJson(res);
  return {
    ok: Boolean(res.ok && data.ok),
    message: data.message,
    error: data.error,
  };
}

export async function apiFetchAdminAccessRequests(params?: { q?: string; status?: string; limit?: number; offset?: number }): Promise<{
  ok: boolean;
  pendingCount: number;
  accounts: Employee[];
  decisionsHistory: AccessDecisionRecord[];
  auditLogs?: any[];
  accountsTotal?: number;
  accountsPaginated?: boolean;
  statusCounts?: Record<string, number>;
  totalAccounts?: number;
  error?: string;
}> {
  const qs = new URLSearchParams();
  if (params?.q) qs.set('q', params.q);
  if (params?.status && params.status !== 'TODOS') qs.set('status', params.status);
  if (params?.limit !== undefined) qs.set('limit', String(params.limit));
  if (params?.offset) qs.set('offset', String(params.offset));
  const res = await fetch(`/api/admin/access-requests${qs.toString() ? `?${qs}` : ''}`, {
    method: 'GET',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = await safeParseJson(res);
  return {
    ok: res.ok,
    pendingCount: data.pendingCount ?? 0,
    accounts: data.accounts ?? [],
    decisionsHistory: data.decisionsHistory ?? [],
    auditLogs: Array.isArray(data.auditLogs) ? data.auditLogs : undefined,
    accountsTotal: data.accountsTotal,
    accountsPaginated: Boolean(data.accountsPaginated),
    statusCounts: data.statusCounts,
    totalAccounts: data.totalAccounts,
    error: data.error,
  };
}

export async function apiFetchAdminAuditLogs(): Promise<{
  ok: boolean;
  auditLogs: any[];
  error?: string;
}> {
  const res = await fetch('/api/admin/audit-logs', {
    method: 'GET',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = await safeParseJson(res);
  return {
    ok: Boolean(res.ok && data.ok),
    auditLogs: Array.isArray(data.auditLogs) ? data.auditLogs : [],
    error: data.error,
  };
}

export async function apiSubmitAdminDecision(
  targetUserId: string,
  payload: {
    action: 'APROVAR' | 'RECUSAR' | 'SUSPENDER' | 'ALTERAR_PERMISSOES';
    accessLevel: UserRole;
    permissoesPaginas: string[];
    department?: Department;
    accessProfile?: string;
    roleTitle?: string;
    reason?: string;
    location?: string;
  }
): Promise<{
  ok: boolean;
  pendingCount?: number;
  user?: Employee;
  decision?: AccessDecisionRecord;
  error?: string;
}> {
  const res = await fetch(`/api/admin/access-requests/${encodeURIComponent(targetUserId)}/decision`, {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ok: Boolean(res.ok && data.ok),
    pendingCount: data.pendingCount,
    user: data.user,
    decision: data.decision,
    error: data.error,
  };
}

export async function apiUploadProfileAvatar(
  dataUrl: string,
  targetUserId?: string
): Promise<{
  ok: boolean;
  avatarUrl?: string;
  user?: Employee;
  error?: string;
}> {
  const res = await fetch('/api/profile/avatar', {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify({ dataUrl, targetUserId }),
  });
  const data = await safeParseJson(res);
  return {
    ok: Boolean(res.ok && data.ok),
    avatarUrl: data.avatarUrl,
    user: data.user,
    error: data.error,
  };
}

export async function apiRestoreDefaultAvatar(targetUserId?: string): Promise<{
  ok: boolean;
  user?: Employee;
  error?: string;
}> {
  const res = await fetch('/api/profile/restore-default-avatar', {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify({ targetUserId }),
  });
  const data = await safeParseJson(res);
  return {
    ok: Boolean(res.ok && data.ok),
    user: data.user,
    error: data.error,
  };
}

export async function apiUpdateProfile(payload: {
  name?: string;
  phoneExt?: string;
  login?: string;
  password?: string;
  currentPassword?: string;
  notificationPreferences?: Partial<import('../types').PortalNotificationPreferences>;
}): Promise<{
  ok: boolean;
  user?: Employee;
  error?: string;
}> {
  const res = await fetch('/api/profile', {
    method: 'PUT',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  // Após troca de senha o servidor emite uma nova sessão (cookie) e um novo token CSRF.
  if (res.ok && data.ok && data.csrfToken) {
    setAuthTokens(data.csrfToken);
  }
  return {
    ok: Boolean(res.ok && data.ok),
    user: data.user,
    error: data.error,
  };
}

export async function apiDeleteUser(userId: string): Promise<{ok: boolean; error?: string}> {
  const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE', credentials: 'include', headers: getAuthHeaders() });
  const data = await safeParseJson(response);
  return {ok: response.ok && data.ok === true, error: data.error};
}

export async function apiAdminChangeUserPassword(
  userId: string,
  payload: { password: string; mustChangePassword?: boolean }
): Promise<{ ok: boolean; user?: Employee; error?: string }> {
  const response = await fetch(
    `/api/admin/users/${encodeURIComponent(userId)}/password`,
    {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    }
  );
  const data = await safeParseJson(response);
  return {
    ok: Boolean(response.ok && data.ok),
    user: data.user,
    error: data.error,
  };
}

export async function apiFetchSystemConfig(): Promise<{
  systemConfig: SystemConfig;
  defaults: SystemConfig;
}> {
  const { signal, clear } = createTimeoutSignal(10000);
  try {
    const res = await fetch('/api/system-config', {
      method: 'GET',
      credentials: 'include',
      signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || typeof data !== 'object') {
      throw new Error(`Falha ao carregar configuração (HTTP ${res.status}).`);
    }
    return data;
  } finally {
    clear();
  }
}

export async function apiUploadSystemConfigImage(
  slot: 'sidebarPoster' | 'topHeader' | 'welcomeBanner' | 'defaultAvatar' | 'profileCover',
  dataUrl: string
): Promise<{
  ok: boolean;
  imageUrl?: string;
  width?: number;
  height?: number;
  mimeType?: string;
  sizeBytes?: number;
  recommendedWidth?: number;
  recommendedHeight?: number;
  lowResolutionWarning?: boolean;
  error?: string;
}> {
  const res = await fetch('/api/system-config/upload', {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify({ slot, dataUrl }),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
  };
}

export async function apiPublishSystemConfig(payload: {
  baseRevision: number;
  sidebarPoster: SystemConfig['sidebarPoster'];
  topHeader: SystemConfig['topHeader'];
  welcomeBanner: SystemConfig['welcomeBanner'];
  defaultAvatar: SystemConfig['defaultAvatar'];
  profileCover?: SystemConfig['profileCover'];
}): Promise<{
  ok: boolean;
  status: number;
  message?: string;
  systemConfig?: SystemConfig;
  currentRevision?: number;
  error?: string;
}> {
  const res = await fetch('/api/system-config/publish', {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ok: Boolean(res.ok && data.ok),
    status: res.status,
    message: data.message,
    systemConfig: data.systemConfig,
    currentRevision: data.currentRevision,
    error: data.error,
  };
}

// ============================================================================
// MEUS FRETES — COMERCIAL & EXPEDIÇÃO API HELPERS
// ============================================================================

export function formatCentavosToBrl(centavos: number | undefined | null): string {
  if (centavos === undefined || centavos === null || isNaN(centavos)) return 'R$ 0,00';
  return (centavos / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function parseBrlInputToCentavos(raw: string | number): number {
  if (typeof raw === 'number') {
    return Math.max(0, Math.round(raw));
  }
  const clean = String(raw || '')
    .replace(/[R$\s]/g, '')
    .trim();
  if (!clean) return 0;
  // Milhar sem centavos: "10.000" / "1.250.000" (padrão brasileiro) ou "10,000" (digitado com vírgula)
  if (/^\d{1,3}(\.\d{3})+$/.test(clean) || /^\d{1,3}(,\d{3})+$/.test(clean)) {
    const val = parseInt(clean.replace(/[.,]/g, ''), 10);
    return isNaN(val) ? 0 : Math.max(0, val * 100);
  }
  // Support Brazilian format "6.000,50" or standard decimal "6000.50"
  if (clean.includes(',')) {
    const normalized = clean.replace(/\./g, '').replace(',', '.');
    const val = parseFloat(normalized);
    return isNaN(val) ? 0 : Math.max(0, Math.round(val * 100));
  }
  const val = parseFloat(clean);
  return isNaN(val) ? 0 : Math.max(0, Math.round(val * 100));
}

export interface FreightOperatorOption {
  id: string;
  name: string;
  roleTitle: string;
  department: string;
  avatar: string;
  accessLevel?: string;
}

export function isHiddenAdministratorOperator(op: Partial<FreightOperatorOption> | null | undefined): boolean {
  if (!op) return true;
  if (op.id === 'emp-admin-master') return true;
  if (op.accessLevel === 'ADMINISTRADOR') return true;
  const cleanName = String(op.name || '').trim();
  const cleanRole = String(op.roleTitle || '').trim();
  if (/^administrador\b/i.test(cleanName)) return true;
  if (/administrador\s+geral/i.test(cleanRole)) return true;
  return false;
}

export function filterVisibleFreightOperators(
  list: FreightOperatorOption[] | undefined | null
): FreightOperatorOption[] {
  if (!Array.isArray(list)) return [];
  return list.filter((op) => !isHiddenAdministratorOperator(op));
}

export async function apiFetchFreightOperators(): Promise<{
  ok: boolean;
  comercialOperators: FreightOperatorOption[];
  expedicaoOperators: FreightOperatorOption[];
  monitoramentoOperators: FreightOperatorOption[];
  permissions?: {
    canAccessComercial: boolean;
    canAccessExpedicao: boolean;
    canAccessMonitoramento: boolean;
    canViewTeam: boolean;
    canTransfer: boolean;
    canCancel: boolean;
  };
  error?: string;
}> {
  try {
    const res = await fetch('/api/meus-fretes/operators', {
      method: 'GET',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok,
      comercialOperators: filterVisibleFreightOperators(data.comercialOperators),
      expedicaoOperators: filterVisibleFreightOperators(data.expedicaoOperators),
      monitoramentoOperators: filterVisibleFreightOperators(data.monitoramentoOperators),
      permissions: data.permissions,
      error: data.error,
    };
  } catch (err: any) {
    return {
      ok: false,
      comercialOperators: [],
      expedicaoOperators: [],
      monitoramentoOperators: [],
      error: err?.message || 'Falha ao consultar operadores.',
    };
  }
}

export async function apiFetchFreightsList(params: {
  area: 'COMERCIAL' | 'EXPEDICAO' | 'MONITORAMENTO';
  scope?: 'MEUS' | 'DISPONIVEIS' | 'EQUIPE';
  viewMode?: 'ATIVOS' | 'FINALIZADOS' | 'ALL';
  responsavelId?: string;
  search?: string;
  periodo?: 'TODOS' | 'HOJE' | 'SEMANA' | 'MES' | 'ATRASADOS';
  situacao?: string;
  origemComercial?: FreightCommercialOrigin | 'TODAS';
  modalidadeExecucao?: FreightExecutionModality | 'TODAS';
  cliente?: string;
  veiculo?: string;
  motorista?: string;
  cte?: string;
  dataIso?: string;
  includeCanceled?: boolean;
  cursor?: string;
  page?: number;
  limit?: number;
  columnLimit?: number;
  omitKanban?: boolean;
  compact?: boolean;
  checkOnly?: boolean;
  sinceVersion?: number;
}): Promise<{
  ok: boolean;
  status: number;
  page?: number;
  limit?: number;
  totalPages?: number;
  totalMatched: number;
  items: UnifiedFreightRecord[];
  nextCursor: string | null;
  hasMore: boolean;
  dataVersion?: number;
  unchanged?: boolean;
  comercialCounters: Record<CommercialFreightStatus, number>;
  expedicaoCounters: {
    RECEBIDO: number;
    EM_PREPARACAO: number;
    LIBERADO_MONITORAMENTO: number;
    AGUARDANDO_FECHAMENTO: number;
    FECHADO: number;
    AGUARDANDO_COLETA: number;
    EM_TRANSPORTE: number;
    CONCLUIDO: number;
    COLETAS_HOJE: number;
    PENDENCIAS: number;
    CANCELADO?: number;
    DISPONIVEIS_FILA: number;
  };
  monitoramentoCounters?: {
    NOVO_PARA_CARREGAR: number;
    EM_DESLOCAMENTO_COLETA: number;
    NO_LOCAL_COLETA: number;
    AGUARDANDO_EMISSAO?: number;
    CARREGADO_EM_TRANSPORTE: number;
    NO_LOCAL_ENTREGA: number;
    ENTREGUE: number;
    FINALIZADO: number;
    COLETAS_HOJE: number;
    PENDENCIAS: number;
    CANCELADO?: number;
    TOTAL_ATIVOS: number;
    completedCount?: number;
  };
  kanbanColumns: Record<
    string,
    {
      items: UnifiedFreightRecord[];
      total: number;
      hasMore: boolean;
      nextCursor: string | null;
    }
  >;
  serverTimeFormatted?: string;
  error?: string;
}> {
  const qs = new URLSearchParams();
  qs.set('area', params.area);
  if (params.scope) qs.set('scope', params.scope);
  if (params.viewMode) qs.set('viewMode', params.viewMode);
  if (params.responsavelId) qs.set('responsavelId', params.responsavelId);
  if (params.search) qs.set('search', params.search);
  if (params.periodo) qs.set('periodo', params.periodo);
  if (params.situacao) qs.set('situacao', params.situacao);
  if (params.origemComercial && params.origemComercial !== 'TODAS') {
    qs.set('origemComercial', params.origemComercial);
  }
  if (params.modalidadeExecucao && params.modalidadeExecucao !== 'TODAS') {
    qs.set('modalidadeExecucao', params.modalidadeExecucao);
  }
  if (params.cliente) qs.set('cliente', params.cliente);
  if (params.veiculo) qs.set('veiculo', params.veiculo);
  if (params.motorista) qs.set('motorista', params.motorista);
  if (params.cte) qs.set('cte', params.cte);
  if (params.dataIso) qs.set('dataIso', params.dataIso);
  if (params.includeCanceled) qs.set('includeCanceled', 'true');
  if (params.cursor) qs.set('cursor', params.cursor);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.columnLimit) qs.set('columnLimit', String(params.columnLimit));
  if (params.omitKanban) qs.set('omitKanban', 'true');
  if (params.compact) qs.set('compact', 'true');
  if (params.checkOnly) qs.set('checkOnly', 'true');
  if (params.sinceVersion !== undefined) qs.set('sinceVersion', String(params.sinceVersion));

  const emptyComercialCounters: Record<CommercialFreightStatus, number> = {
    EM_NEGOCIACAO: 0,
    AGUARDANDO_EXPEDICAO: 0,
    EM_MONITORAMENTO: 0,
    CONCLUIDO: 0,
    CONTRATADO: 0,
    NA_EXPEDICAO: 0,
    EM_TRANSPORTE: 0,
    FINALIZADO: 0,
    CANCELADO: 0,
  };
  const emptyExpedicaoCounters = {
    RECEBIDO: 0,
    EM_PREPARACAO: 0,
    LIBERADO_MONITORAMENTO: 0,
    AGUARDANDO_FECHAMENTO: 0,
    FECHADO: 0,
    AGUARDANDO_COLETA: 0,
    EM_TRANSPORTE: 0,
    CONCLUIDO: 0,
    COLETAS_HOJE: 0,
    PENDENCIAS: 0,
    CANCELADO: 0,
    DISPONIVEIS_FILA: 0,
  };

  try {
    const res = await fetch(`/api/meus-fretes?${qs.toString()}`, {
      method: 'GET',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      items: [],
      comercialCounters: emptyComercialCounters,
      expedicaoCounters: emptyExpedicaoCounters,
      kanbanColumns: {},
      ...data,
      ok: Boolean(res.ok && data.ok),
      status: res.status,
      error: data.error || (!res.ok ? `Erro HTTP ${res.status} ao consultar fretes.` : undefined),
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      totalMatched: 0,
      items: [],
      nextCursor: null,
      hasMore: false,
      comercialCounters: emptyComercialCounters,
      expedicaoCounters: emptyExpedicaoCounters,
      kanbanColumns: {},
      error: err?.message || 'Falha de comunicação com o servidor.',
    };
  }
}

export async function apiFetchFreightDetails(freightId: string): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  anexos?: UnifiedFreightAttachment[];
  comentarios?: UnifiedFreightComment[];
  ocorrencias?: UnifiedFreightOccurrence[];
  historico?: UnifiedFreightDetailsPayload['historico'];
  error?: string;
}> {
  try {
    const res = await fetch(`/api/meus-fretes/${encodeURIComponent(freightId)}`, {
      method: 'GET',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ...data,
      ok: Boolean(res.ok && data.ok),
      status: res.status,
      error: data.error || (!res.ok ? 'Não foi possível carregar os detalhes do frete.' : undefined),
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      error: err?.message || 'Falha de conexão ao buscar detalhes do frete.',
    };
  }
}

export async function apiCreateCommercialFreight(
  payload: Partial<UnifiedFreightRecord> & {
    cliente: string;
    origemCidadeUf: string;
    destinoCidadeUf: string;
    confirmAndSendToExpedicao?: boolean;
    expedicaoResponsavelId?: string | null;
    initialComment?: string;
    idempotencyKey?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  missingFields?: string[];
  error?: string;
}> {
  const headers = getAuthHeaders(
    payload.idempotencyKey ? { 'X-Idempotency-Key': payload.idempotencyKey } : {}
  );
  const res = await fetch('/api/meus-fretes', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  if(data.code==='DRIVER_BLOCKED'&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('rodovar:driver-blocked',{detail:data.driver}));
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiUpdateCommercialFreight(
  freightId: string,
  payload: Partial<UnifiedFreightRecord> & { baseRevision: number; reason?: string; idempotencyKey?: string }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  reconfirmationTriggered?: boolean;
  currentRevision?: number;
  error?: string;
}> {
  const res = await fetch(`/api/meus-fretes/${encodeURIComponent(freightId)}/commercial`, {
    method: 'PUT',
    credentials: 'include',
    headers: getAuthHeaders({
      'X-Idempotency-Key': payload.idempotencyKey || expeditionRequestKey(freightId, 'commercial', payload),
    }),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  if(data.code==='DRIVER_BLOCKED'&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('rodovar:driver-blocked',{detail:data.driver}));
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiCommercialTransition(
  freightId: string,
  payload: {
    baseRevision: number;
    targetStatus: CommercialFreightStatus;
    expedicaoResponsavelId?: string | null;
    idempotencyKey?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  currentRevision?: number;
  missingFields?: string[];
  error?: string;
}> {
  const headers = getAuthHeaders(
    payload.idempotencyKey ? { 'X-Idempotency-Key': payload.idempotencyKey } : {}
  );
  const res = await fetch(
    `/api/meus-fretes/${encodeURIComponent(freightId)}/commercial-transition`,
    {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(payload),
    }
  );
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiClaimFreightFromQueue(
  freightId: string,
  idempotencyKey?: string
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  error?: string;
  code?: string;
}> {
  const headers = getAuthHeaders(idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {});
  const res = await fetch(`/api/meus-fretes/${encodeURIComponent(freightId)}/claim`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({ idempotencyKey }),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

// A retry refers to the same authenticated operation, freight and revision.
const expeditionRequestKeys = new Map<string, string>();
function expeditionRequestKey(freightId: string, operation: string, payload: unknown): string {
  const fingerprint = JSON.stringify([currentSessionId, freightId, operation, payload]);
  let key = expeditionRequestKeys.get(fingerprint);
  const storageKey = 'rodovar:expedition-retries:v1';
  let persisted: [string,string][] = [];
  try { persisted = JSON.parse(sessionStorage.getItem(storageKey) || '[]'); key ||= persisted.find(([f])=>f===fingerprint)?.[1]; } catch { /* Storage unavailable: memory retry protection remains active. */ }
  if (!key) {
    key = newRequestKey();
    expeditionRequestKeys.set(fingerprint, key);
    try { sessionStorage.setItem(storageKey, JSON.stringify([...persisted.filter(([f])=>f!==fingerprint),[fingerprint,key]].slice(-100))); } catch { /* Storage full or disabled. */ }
    if (expeditionRequestKeys.size > 500) expeditionRequestKeys.delete(expeditionRequestKeys.keys().next().value!);
  }
  return key;
}

export async function apiUpdateOperationalData(
  freightId: string,
  payload: {
    baseRevision: number;
    origemComercial?: FreightCommercialOrigin;
    modalidadeExecucao?: FreightExecutionModality;
    veiculoFrotaId?: string;
    enderecoColeta?: string;
    enderecoEntrega?: string;
    instrucoesColetaEntrega?: string;
    clienteContato?: string;
    tipoCarga?: string;
    pesoKg?: number;
    volumes?: number;
    veiculoNecessario?: string;
    dataColetaIso?: string;
    janelaColetaInicio?: string;
    janelaColetaFim?: string;
    dataEntregaPrevistaIso?: string;
    janelaEntregaInicio?: string;
    janelaEntregaFim?: string;
    transportadorNome?: string;
    transportadorDocumento?: string;
    motoristaNome?: string;
    motoristaCpf?: string;
    motoristaRg?: string;
    motoristaCnh?: string;
    motoristaTelefone?: string;
    placaVeiculo?: string;
    placaCarreta?: string;
    placaBitrem?: string;
    numeroPedido?: string;
    numeroOrcamento?: string;
    pontoReferencia?: string;
    especieCarga?: string;
    embalagemCarga?: string;
    valorMercadoriaCentavos?: number;
    quantidadeEntregas?: number;
    remetenteNome?: string;
    remetenteCnpjCpf?: string;
    remetenteIe?: string;
    remetenteTelefone?: string;
    remetenteEndereco?: string;
    remetenteBairro?: string;
    remetenteMunicipio?: string;
    remetenteCep?: string;
    destinatarioNome?: string;
    destinatarioCnpjCpf?: string;
    destinatarioIe?: string;
    destinatarioTelefone?: string;
    destinatarioEndereco?: string;
    destinatarioBairro?: string;
    destinatarioMunicipio?: string;
    destinatarioCep?: string;
    cliente?: string;
    clienteNomeFantasia?: string;
    clienteCnpj?: string;
    clienteInscricaoEstadual?: string;
    clienteResponsavel?: string;
    clienteTelefone?: string;
    clienteEmail?: string;
    clienteEndereco?: string;
    clienteObservacoes?: string;
    valorContratadoCentavos?: number;
    condicoesOperacionais?: string;
    condicoesPagamento?: string;
    configuracaoPagamento?: Partial<import('../types').FreightPaymentConditionsConfig>;
    favorecidoPagamento?: string;
    bancoPagamento?: string;
    tipoChavePix?: string;
    chavePix?: string;
    equipeApoioChapaPixChave?: string;
    equipeApoioChapaFavorecido?: string;
    observacoes?: string;
    monitoramentoResponsavelId?: string | null;
    reason?: string;
    checklistFechamento?: Partial<UnifiedFreightChecklist>;
  }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  historico?: UnifiedFreightDetailsPayload['historico'];
  currentRevision?: number;
  error?: string;
}> {
  const res = await fetch(`/api/meus-fretes/${encodeURIComponent(freightId)}/operational`, {
    method: 'PUT',
    credentials: 'include',
    headers: getAuthHeaders({'X-Idempotency-Key': expeditionRequestKey(freightId, 'operational', payload)}),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  if(data.code==='DRIVER_BLOCKED'&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('rodovar:driver-blocked',{detail:data.driver}));
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiExpedicaoAction(
  freightId: string,
  payload: {
    baseRevision: number;
    action:
      | 'EMITIR_ORDEM'
      | 'IGNORAR_ORDEM_COLETA'
      | 'CONFIRMAR_ENVIO_ORDEM_MOTORISTA'
      | 'REGISTRAR_VIDEOCHAMADA'
      | 'IGNORAR_VIDEOCHAMADA'
      | 'DESFAZER_DISPENSA_VIDEOCHAMADA'
      | 'LIBERAR_PARA_MONITORAMENTO'
      | 'CONFIRMAR_FECHAMENTO'
      | 'ATUALIZAR_CLIENTE'
      | 'IGNORAR_DOCUMENTO_OBRIGATORIO'
      | 'DESFAZER_DISPENSA_DOCUMENTO'
      | 'ATUALIZAR_PREVISAO'
      | 'DEVOLVER_COMERCIAL';
    monitoramentoResponsavelId?: string | null;
    videochamadaObservacoes?: string;
    dataColetaIso?: string;
    janelaColetaInicio?: string;
    janelaColetaFim?: string;
    dataEntregaPrevistaIso?: string;
    janelaEntregaInicio?: string;
    janelaEntregaFim?: string;
    docType?: 'CTE' | 'MDFE' | 'RPA';
    confirmed?: boolean;
    cliente?: string;
    clienteNomeFantasia?: string;
    clienteCnpj?: string;
    clienteInscricaoEstadual?: string;
    clienteResponsavel?: string;
    clienteContato?: string;
    clienteTelefone?: string;
    clienteEmail?: string;
    clienteEndereco?: string;
    clienteObservacoes?: string;
    motivo?: string;
    reason?: string;
    idempotencyKey?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  anexos?: UnifiedFreightAttachment[];
  historico?: UnifiedFreightDetailsPayload['historico'];
  loadingOrder?: any;
  missingFields?: string[];
  currentRevision?: number;
  error?: string;
  code?: string;
}> {
  const headers = getAuthHeaders(
    { 'X-Idempotency-Key': payload.idempotencyKey || expeditionRequestKey(freightId, 'expedicao-action', payload) }
  );
  const res = await fetch(`/api/meus-fretes/${encodeURIComponent(freightId)}/expedicao-action`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiMonitoramentoAction(
  freightId: string,
  payload: {
    baseRevision: number;
    action:
      | 'AVANCAR_ETAPA'
      | 'REGISTRAR_LOCALIZACAO_ORIENTACAO'
      | 'DEVOLVER_EXPEDICAO'
      | 'DEVOLVER_COMERCIAL'
      | 'REABRIR_FRETE';
    targetStage?: MonitoringFreightStatus;
    horarioRealEvento?: string;
    observacoes?: string;
    enderecoEntrega?: string;
    ultimaLocalizacaoInformada?: string;
    orientacoesMotorista?: string;
    dataColetaIso?: string;
    janelaColetaInicio?: string;
    dataEntregaPrevistaIso?: string;
    janelaEntregaInicio?: string;
    janelaEntregaFim?: string;
    motivo?: string;
    notasFiscais?: string;
    idempotencyKey?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  historico?: UnifiedFreightDetailsPayload['historico'];
  currentRevision?: number;
  error?: string;
  code?: string;
}> {
  const headers = getAuthHeaders(
    {'X-Idempotency-Key':payload.idempotencyKey || expeditionRequestKey(freightId,'monitoramento-action',payload)}
  );
  const res = await fetch(
    `/api/meus-fretes/${encodeURIComponent(freightId)}/monitoramento-action`,
    {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(payload),
    }
  );
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiReopenFreight(
  freightId: string,
  payload: {
    baseRevision: number;
    motivo: string;
    targetStage?: MonitoringFreightStatus;
    horarioRealEvento?: string;
    idempotencyKey?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  historico?: UnifiedFreightDetailsPayload['historico'];
  currentRevision?: number;
  error?: string;
  code?: string;
}> {
  const headers = getAuthHeaders({
    'X-Idempotency-Key':
      payload.idempotencyKey || expeditionRequestKey(freightId, 'reopen', payload),
  });
  const res = await fetch(`/api/meus-fretes/${encodeURIComponent(freightId)}/reopen`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiRegisterFreightOccurrence(
  freightId: string,
  payload: {
    title: string;
    description?: string;
    severity: 'BAIXA' | 'MEDIA' | 'IMPEDITIVA';
    horarioRealEvento?: string;
    attachment?: { fileName: string; dataUrl: string };
    idempotencyKey?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  occurrence?: UnifiedFreightOccurrence;
  ocorrencias?: UnifiedFreightOccurrence[];
  anexos?: UnifiedFreightAttachment[];
  historico?: UnifiedFreightDetailsPayload['historico'];
  error?: string;
}> {
  const headers = getAuthHeaders(
    {'X-Idempotency-Key':payload.idempotencyKey || expeditionRequestKey(freightId,'occurrence',payload)}
  );
  const res = await fetch(`/api/meus-fretes/${encodeURIComponent(freightId)}/occurrences`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiResolveFreightOccurrence(
  freightId: string,
  occId: string,
  options?: { semSolucao?: boolean; nota?: string }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  occurrence?: UnifiedFreightOccurrence;
  ocorrencias?: UnifiedFreightOccurrence[];
  historico?: UnifiedFreightDetailsPayload['historico'];
  error?: string;
}> {
  const res = await fetch(
    `/api/meus-fretes/${encodeURIComponent(freightId)}/occurrences/${encodeURIComponent(occId)}/resolve`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ semSolucao: options?.semSolucao === true, nota: options?.nota }),
    }
  );
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiAddFreightComment(
  freightId: string,
  text: string,
  idempotencyKey?: string
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  comment?: UnifiedFreightComment;
  error?: string;
}> {
  const headers = getAuthHeaders(idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {});
  const res = await fetch(`/api/meus-fretes/${encodeURIComponent(freightId)}/comments`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({ text, idempotencyKey }),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiUploadFreightAttachment(
  freightId: string,
  payload: {
    fileName: string;
    label?: string;
    category: UnifiedFreightAttachment['category'];
    dataUrl: string;
    conferido?: boolean;
    autoClassify?: boolean;
    idempotencyKey?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  attachment?: UnifiedFreightAttachment;
  autoDetectedCategory?: 'CTE' | 'MDFE' | 'RPA' | null;
  anexos?: UnifiedFreightAttachment[];
  historico?: UnifiedFreightDetailsPayload['historico'];
  error?: string;
}> {
  const res = await fetch(`/api/meus-fretes/${encodeURIComponent(freightId)}/attachments`, {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders({'X-Idempotency-Key':payload.idempotencyKey||newRequestKey()}),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiVerifyFreightAttachment(
  freightId: string,
  attId: string,
  conferido: boolean,
  options?: {
    markAsDeliveryProof?: boolean;
    category?: UnifiedFreightAttachment['category'];
    label?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  attachment?: UnifiedFreightAttachment;
  anexos?: UnifiedFreightAttachment[];
  historico?: UnifiedFreightDetailsPayload['historico'];
  error?: string;
}> {
  const res = await fetch(
    `/api/meus-fretes/${encodeURIComponent(freightId)}/attachments/${encodeURIComponent(attId)}/verify`,
    {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        conferido,
        ...(options?.markAsDeliveryProof ? { markAsDeliveryProof: true } : {}),
        ...(options?.category ? { category: options.category } : {}),
        ...(options?.label ? { label: options.label } : {}),
      }),
    }
  );
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiReclassifyFreightAttachment(
  freightId: string,
  attId: string,
  category: UnifiedFreightAttachment['category'],
  label?: string
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  attachment?: UnifiedFreightAttachment;
  anexos?: UnifiedFreightAttachment[];
  historico?: UnifiedFreightDetailsPayload['historico'];
  error?: string;
}> {
  const res = await fetch(
    `/api/meus-fretes/${encodeURIComponent(freightId)}/attachments/${encodeURIComponent(attId)}/verify`,
    {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        category,
        ...(label ? { label } : {}),
      }),
    }
  );
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiDownloadFreightAttachment(
  freightId: string,
  attId: string,
  fallbackFileName: string
): Promise<{ ok: boolean; error?: string }> {
  const { sessionId } = loadStoredAuthTokens();
  const headers: Record<string, string> = {};
  if (sessionId) headers['X-Rodovar-Session'] = sessionId;

  const res = await fetch(
    `/api/meus-fretes/${encodeURIComponent(freightId)}/attachments/${encodeURIComponent(attId)}/download`,
    {
      method: 'GET',
      credentials: 'include',
      headers,
    }
  );
  if (!res.ok) {
    let errMsg = 'Não foi possível baixar o anexo.';
    try {
      const json = await safeParseJson(res);
      if (json.error) errMsg = json.error;
    } catch {
      // ignore
    }
    return { ok: false, error: errMsg };
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackFileName || 'documento-rodovar';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { ok: true };
}

export async function apiTransferFreightResponsibility(
  freightId: string,
  payload: {
    baseRevision: number;
    sector: 'COMERCIAL' | 'EXPEDICAO' | 'MONITORAMENTO';
    newResponsibleId: string;
    reason: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  historico?: UnifiedFreightDetailsPayload['historico'];
  error?: string;
}> {
  const res = await fetch(`/api/meus-fretes/${encodeURIComponent(freightId)}/transfer`, {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiCancelFreight(
  freightId: string,
  payload: {
    baseRevision: number;
    reason: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  error?: string;
}> {
  const res = await fetch(`/api/meus-fretes/${encodeURIComponent(freightId)}/cancel`, {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiDeleteFreightAttachment(
  freightId: string,
  attId: string
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  anexos?: UnifiedFreightAttachment[];
  historico?: UnifiedFreightDetailsPayload['historico'];
  error?: string;
}> {
  const res = await fetch(
    `/api/meus-fretes/${encodeURIComponent(freightId)}/attachments/${encodeURIComponent(attId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
      headers: getAuthHeaders(),
    }
  );
  const data = await res.json().catch(() => ({}));
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiDeleteAllFreightAttachments(
  freightId: string
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  anexos?: UnifiedFreightAttachment[];
  historico?: UnifiedFreightDetailsPayload['historico'];
  error?: string;
}> {
  const res = await fetch(
    `/api/meus-fretes/${encodeURIComponent(freightId)}/attachments`,
    {
      method: 'DELETE',
      credentials: 'include',
      headers: getAuthHeaders(),
    }
  );
  const data = await res.json().catch(() => ({}));
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiReactivateFreight(
  freightId: string,
  payload: {
    reason: string;
    targetStage?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  historico?: UnifiedFreightDetailsPayload['historico'];
  error?: string;
}> {
  const res = await fetch(
    `/api/meus-fretes/${encodeURIComponent(freightId)}/reactivate`,
    {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    }
  );
  const data = await res.json().catch(() => ({}));
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiFetchFreightNotifications(): Promise<{
  notifications: Array<{
    id: string;
    recipientId: string;
    type: 'comunicado' | 'prazo';
    dotColor: 'red' | 'blue';
    title: string;
    subtitle: string;
    timeLabel: string;
    read: boolean;
    targetSection: 'fretes_comercial' | 'fretes_expedicao' | 'fretes_ativos' | 'financeiro';
    targetId: string;
    createdAtIso?: string;
  }>;
  unreadCount: number;
}> {
  try {
    const res = await fetch('/api/meus-fretes/notifications', {
      method: 'GET',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    if (!res.ok) return { notifications: [], unreadCount: 0 };
    return await res.json();
  } catch {
    return { notifications: [], unreadCount: 0 };
  }
}

export async function apiMarkFreightNotificationRead(notifId: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/meus-fretes/notifications/${encodeURIComponent(notifId)}/read`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function apiDeleteFreightNotification(notifId: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/meus-fretes/notifications/${encodeURIComponent(notifId)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function apiMarkAllFreightNotificationsRead(): Promise<void> {
  try {
    await fetch('/api/meus-fretes/notifications/read-all', {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
  } catch {
    // ignore
  }
}

export async function apiFetchEconomicMode(): Promise<{ economicMode: boolean }> {
  try {
    const res = await fetch('/api/economic-mode', {
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      return { economicMode: data.economicMode !== false };
    }
  } catch {
    // fallback
  }
  return { economicMode: true };
}

export async function apiUpdateEconomicMode(enabled: boolean): Promise<boolean> {
  try {
    const res = await fetch('/api/economic-mode', {
      method: 'POST',
      credentials: 'include',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ enabled }),
    });
    if (res.ok) {
      const data = await res.json();
      return !!data.ok;
    }
  } catch {
    // fallback
  }
  return false;
}

export async function apiUploadDocumentAttachments(files: Array<{
  name: string;
  dataUrl: string;
  size: number;
  type?: string;
}>): Promise<{
  ok: boolean;
  attachments?: Array<{
    id: string;
    name: string;
    size: string;
    fileType: string;
    url: string;
  }>;
  error?: string;
}> {
  try {
    const res = await fetch('/api/documentos/upload-anexos', {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ files }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      attachments: data.attachments || [],
      error: data.error || (!res.ok ? `Erro HTTP ${res.status} ao enviar anexos.` : undefined),
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err.message || 'Falha de comunicação ao enviar anexos para o servidor.',
    };
  }
}

// ============================================================================
// SOCIAL PROFILE & MURAL CORPORATIVO API HELPERS
// ============================================================================
export async function apiFetchSocialProfile(userId?: string): Promise<{
  ok: boolean;
  profile?: UserSocialProfile;
  user?: Partial<Employee>;
  postsCount?: number;
  photos?: string[];
  error?: string;
}> {
  try {
    const url = userId ? `/api/profile/social/${encodeURIComponent(userId)}` : '/api/profile/social';
    const res = await fetch(url, {
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      profile: data.profile,
      user: data.user,
      postsCount: data.postsCount,
      photos: data.photos || [],
      error: data.error,
    };
  } catch (err: any) {
    return { ok: false, error: err.message || 'Erro ao consultar perfil social.' };
  }
}

export async function apiUpdateSocialProfile(payload: {
  bio?: string;
  customDisplayName?: string;
  phone?: string;
  location?: string;
  socialLinks?: any;
  coverUrl?: string;
  photos?: string[];
}): Promise<{ ok: boolean; profile?: UserSocialProfile; error?: string }> {
  try {
    const res = await fetch('/api/profile/social', {
      method: 'PUT',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      profile: data.profile,
      error: data.error,
    };
  } catch (err: any) {
    return { ok: false, error: err.message || 'Erro ao atualizar dados do perfil.' };
  }
}

export async function apiUploadCoverPhoto(dataUrl: string): Promise<{
  ok: boolean;
  coverUrl?: string;
  profile?: UserSocialProfile;
  error?: string;
}> {
  try {
    const res = await fetch('/api/profile/cover', {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify({ dataUrl }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      coverUrl: data.coverUrl,
      profile: data.profile,
      error: data.error,
    };
  } catch (err: any) {
    return { ok: false, error: err.message || 'Erro ao enviar foto de capa.' };
  }
}

export async function apiFetchSocialPosts(authorId?: string): Promise<{
  ok: boolean;
  posts: SocialPost[];
  error?: string;
}> {
  try {
    const url = authorId ? `/api/profile/posts?authorId=${encodeURIComponent(authorId)}` : '/api/profile/posts';
    const res = await fetch(url, {
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      posts: Array.isArray(data.posts) ? data.posts : [],
      error: data.error,
    };
  } catch (err: any) {
    return { ok: false, posts: [], error: err.message || 'Erro ao carregar publicações.' };
  }
}

export async function apiCreateSocialPost(payload: {
  content: string;
  images?: string[];
  audioUrl?: string;
  videoUrl?: string;
  audience?: string;
  mentionIds?: string[];
  freightId?: string;
}): Promise<{ ok: boolean; post?: SocialPost; error?: string }> {
  try {
    const res = await fetch('/api/profile/posts', {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      post: data.post,
      error: data.error,
    };
  } catch (err: any) {
    return { ok: false, error: err.message || 'Erro ao publicar no perfil.' };
  }
}

export async function apiUpdateSocialPost(
  postId: string,
  payload: { content?: string; images?: string[]; audioUrl?: string; videoUrl?: string; audience?: string }
): Promise<{ ok: boolean; post?: SocialPost; error?: string }> {
  try {
    const res = await fetch(`/api/profile/posts/${encodeURIComponent(postId)}`, {
      method: 'PUT',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      post: data.post,
      error: data.error,
    };
  } catch (err: any) {
    return { ok: false, error: err.message || 'Erro ao atualizar publicação.' };
  }
}

export async function apiDeleteSocialPost(postId: string): Promise<{
  ok: boolean;
  deletedPostId?: string;
  error?: string;
}> {
  try {
    const res = await fetch(`/api/profile/posts/${encodeURIComponent(postId)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      deletedPostId: data.deletedPostId,
      error: data.error,
    };
  } catch (err: any) {
    return { ok: false, error: err.message || 'Erro ao excluir publicação.' };
  }
}

export async function apiTogglePostLike(postId: string): Promise<{
  ok: boolean;
  isLiked?: boolean;
  likesCount?: number;
  likes?: string[];
  error?: string;
}> {
  try {
    const res = await fetch(`/api/profile/posts/${encodeURIComponent(postId)}/like`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      isLiked: data.isLiked,
      likesCount: data.likesCount,
      likes: data.likes || [],
      error: data.error,
    };
  } catch (err: any) {
    return { ok: false, error: err.message || 'Erro ao curtir publicação.' };
  }
}

export async function apiTogglePostCongrats(postId: string): Promise<{
  ok: boolean;
  isCongratulated?: boolean;
  congratsCount?: number;
  congrats?: string[];
  error?: string;
}> {
  try {
    const res = await fetch(`/api/profile/posts/${encodeURIComponent(postId)}/congrats`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      isCongratulated: data.isCongratulated,
      congratsCount: data.congratsCount,
      congrats: data.congrats || [],
      error: data.error,
    };
  } catch (err: any) {
    return { ok: false, error: err.message || 'Erro ao enviar parabéns na publicação.' };
  }
}

export async function apiAddPostComment(
  postId: string,
  content: string,
  mentionIds: string[] = []
): Promise<{ ok: boolean; comment?: SocialComment; commentsCount?: number; error?: string }> {
  try {
    const res = await fetch(`/api/profile/posts/${encodeURIComponent(postId)}/comments`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify({ content, mentionIds }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      comment: data.comment,
      commentsCount: data.commentsCount,
      error: data.error,
    };
  } catch (err: any) {
    return { ok: false, error: err.message || 'Erro ao enviar comentário.' };
  }
}

export async function apiDeletePostComment(
  postId: string,
  commentId: string
): Promise<{ ok: boolean; commentsCount?: number; error?: string }> {
  try {
    const res = await fetch(
      `/api/profile/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
      {
        method: 'DELETE',
        credentials: 'include',
        headers: getAuthHeaders(),
      }
    );
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      commentsCount: data.commentsCount,
      error: data.error,
    };
  } catch (err: any) {
    return { ok: false, error: err.message || 'Erro ao excluir comentário.' };
  }
}

// ============================================================================
// RODOVAR CONECTA 2027 — CT-e, FRETEBRAS, FROTA PRÓPRIA, COLETAS & ROTEIRIZAÇÃO
// ============================================================================

export async function apiUpdateFreightCteControl(
  freightId: string,
  payload: {
    numero?: string;
    serie?: string;
    chaveAcesso44?: string;
    dataEmissaoIso?: string;
    emitenteNome?: string;
    emitenteCnpj?: string;
    statusFiscal?: FreightCteFiscalStatus;
    xmlContent?: string;
    xmlFileName?: string;
    dacteFileName?: string;
    observacoes?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  cteControle?: FreightCteControl;
  historico?: UnifiedFreightDetailsPayload['historico'];
  conflictingProtocol?: string;
  error?: string;
}> {
  const res = await fetch(`/api/meus-fretes/${encodeURIComponent(freightId)}/cte`, {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiUpdateFreightOwnFleetCosts(
  freightId: string,
  payload: {
    combustivelCentavos: number;
    pedagioCentavos: number;
    despesasOperacionaisCentavos: number;
    kmPercorridos: number;
    custoEstimadoCentavos?: number;
    custoRealizadoCentavos?: number;
    observacoes?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  freight?: UnifiedFreightRecord;
  custosFrotaPropria?: OwnFleetTripCosts;
  historico?: UnifiedFreightDetailsPayload['historico'];
  error?: string;
}> {
  const res = await fetch(`/api/meus-fretes/${encodeURIComponent(freightId)}/frota-custos`, {
    method: 'PUT',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiImportFreteBrasRows(payload: {
  fileName: string;
  rows: Array<{
    cliente: string;
    origemCidadeUf: string;
    destinoCidadeUf: string;
    tipoCarga?: string;
    pesoKg?: number;
    volumes?: number;
    veiculoNecessario?: string;
    valorCobradoClienteCentavos?: number;
    valorContratadoCentavos?: number;
    anuncioRef?: string;
    linkOrigem?: string;
    dataColetaIso?: string;
    dataContratacaoIso?: string;
    modalidadeExecucao?: FreightExecutionModality;
    motoristaNome?: string;
    placaVeiculo?: string;
    observacoes?: string;
  }>;
}): Promise<{
  ok: boolean;
  status: number;
  importedCount?: number;
  freights?: UnifiedFreightRecord[];
  error?: string;
}> {
  const res = await fetch('/api/meus-fretes/import-fretebras', {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiFetchRodovarFleet(): Promise<{
  ok: boolean;
  status: number;
  vehicles: RodovarFleetVehicle[];
  kpis?: {
    totalVeiculos: number;
    disponiveis: number;
    emOperacao: number;
    emManutencao: number;
    ociosos: number;
    viagensConcluidasTotal: number;
    taxaUtilizacaoPercentual: number;
  };
  error?: string;
}> {
  const res = await fetch('/api/logistica/frota', {
    method: 'GET',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
    vehicles: Array.isArray(data.vehicles) ? data.vehicles : [],
  };
}

/** Envia/troca a foto do veículo da frota (dataUrl JPEG/PNG/WebP já comprimido no aparelho). */
export async function apiUploadFleetVehiclePhoto(
  vehicleId: string,
  dataUrl: string
): Promise<{ ok: boolean; status: number; vehicle?: RodovarFleetVehicle; error?: string }> {
  const res = await fetch(`/api/logistica/frota/${encodeURIComponent(vehicleId)}/foto`, {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify({ dataUrl }),
  });
  const data = await safeParseJson(res);
  return { ...data, ok: Boolean(res.ok && data.ok), status: res.status };
}

export async function apiDeleteFleetVehiclePhoto(
  vehicleId: string
): Promise<{ ok: boolean; status: number; vehicle?: RodovarFleetVehicle; error?: string }> {
  const res = await fetch(`/api/logistica/frota/${encodeURIComponent(vehicleId)}/foto`, {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = await safeParseJson(res);
  return { ...data, ok: Boolean(res.ok && data.ok), status: res.status };
}

export async function apiCreateRodovarFleetVehicle(
  payload: Partial<RodovarFleetVehicle>
): Promise<{
  ok: boolean;
  status: number;
  vehicle?: RodovarFleetVehicle;
  error?: string;
}> {
  const res = await fetch('/api/logistica/frota', {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiUpdateRodovarFleetVehicle(
  vehicleId: string,
  payload: Partial<RodovarFleetVehicle> & {
    novaManutencao?: {
      dataIso?: string;
      tipo: 'PREVENTIVA' | 'CORRETIVA' | 'PNEUS' | 'REVISAO';
      descricao: string;
      kmNoMomento?: number;
      custoCentavos?: number;
      oficina?: string;
      status?: 'CONCLUIDA' | 'EM_ANDAMENTO' | 'AGENDADA';
    };
  }
): Promise<{
  ok: boolean;
  status: number;
  vehicle?: RodovarFleetVehicle;
  error?: string;
}> {
  const res = await fetch(`/api/logistica/frota/${encodeURIComponent(vehicleId)}`, {
    method: 'PUT',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiFetchOperationalHistory(params: {
  placa?: string;
  cpf?: string;
  motorista?: string;
}): Promise<{
  ok: boolean;
  summary?: FreightOperationalDatesSummary;
}> {
  const qs = new URLSearchParams();
  if (params.placa) qs.set('placa', params.placa);
  if (params.cpf) qs.set('cpf', params.cpf);
  if (params.motorista) qs.set('motorista', params.motorista);
  const res = await fetch(`/api/logistica/historico-operacional?${qs.toString()}`, {
    method: 'GET',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = await safeParseJson(res);
  return {
    ok: Boolean(res.ok && data.ok),
    summary: data.summary,
  };
}

export async function apiFetchCollectionAuthorizations(): Promise<{
  ok: boolean;
  status: number;
  items: CollectionAuthorizationRecord[];
  canApprove: boolean;
  error?: string;
}> {
  const res = await fetch('/api/logistica/autorizacoes-coleta', {
    method: 'GET',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = await safeParseJson(res);
  return {
    ok: Boolean(res.ok && data.ok),
    status: res.status,
    items: Array.isArray(data.items) ? data.items : [],
    canApprove: Boolean(data.canApprove),
    error: data.error,
  };
}

export async function apiCreateCollectionAuthorization(payload: {
  solicitanteSetor?: string;
  dataColetaIso: string;
  horarioColeta: string;
  cliente: string;
  clienteCnpj?: string;
  origemCidadeUf: string;
  enderecoColeta: string;
  destinoCidadeUf: string;
  enderecoEntrega: string;
  material: string;
  pesoKg: number;
  volumes: number;
  volumeM3?: number;
  veiculoFrotaId: string;
  motoristaNome?: string;
  motoristaCpf?: string;
  motoristaTelefone?: string;
  urgencia: CollectionUrgencyLevel;
  observacoes?: string;
  freteVinculadoId?: string;
}): Promise<{
  ok: boolean;
  status: number;
  authorization?: CollectionAuthorizationRecord;
  error?: string;
}> {
  const res = await fetch('/api/logistica/autorizacoes-coleta', {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiUpdateCollectionAuthorizationStatus(
  authId: string,
  payload: {
    status: CollectionAuthorizationStatus;
    reason?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  authorization?: CollectionAuthorizationRecord;
  vehicle?: RodovarFleetVehicle;
  error?: string;
}> {
  const res = await fetch(`/api/logistica/autorizacoes-coleta/${encodeURIComponent(authId)}/status`, {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiFetchIntelligentRoutes(): Promise<{
  ok: boolean;
  status: number;
  routes: IntelligentRouteRecord[];
  availableVehicles: RodovarFleetVehicle[];
  estatisticasZeradasEmIso?: string | null;
  estatisticasZeradasPorNome?: string | null;
  parametrosCusto?: { precoDieselCentavos: number; pedagioCentavosPorKmEixo: number; manutencaoCentavosPorKm: number };
  podeGerenciarEstatisticas?: boolean;
  error?: string;
}> {
  const res = await fetch('/api/logistica/rotas', {
    method: 'GET',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = await safeParseJson(res);
  return {
    ok: Boolean(res.ok && data.ok),
    status: res.status,
    routes: Array.isArray(data.routes) ? data.routes : [],
    availableVehicles: Array.isArray(data.availableVehicles) ? data.availableVehicles : [],
    estatisticasZeradasEmIso: data.estatisticasZeradasEmIso || null,
    estatisticasZeradasPorNome: data.estatisticasZeradasPorNome || null,
    parametrosCusto: data.parametrosCusto,
    podeGerenciarEstatisticas: Boolean(data.podeGerenciarEstatisticas),
    error: data.error,
  };
}

export async function apiResetRoutingStats(): Promise<{ ok: boolean; estatisticasZeradasEmIso?: string; estatisticasZeradasPorNome?: string; error?: string }> {
  const res = await fetch('/api/logistica/rotas/zerar-estatisticas', { method: 'POST', credentials: 'include', headers: getAuthHeaders(), body: '{}' });
  const data = await safeParseJson(res);
  return { ...data, ok: Boolean(res.ok && data.ok) };
}

export async function apiUpdateRoutingCostParams(params: { precoDieselCentavos: number; pedagioCentavosPorKmEixo: number; manutencaoCentavosPorKm: number }): Promise<{ ok: boolean; parametrosCusto?: typeof params; error?: string }> {
  const res = await fetch('/api/logistica/rotas/parametros', { method: 'PUT', credentials: 'include', headers: getAuthHeaders(), body: JSON.stringify(params) });
  const data = await safeParseJson(res);
  return { ...data, ok: Boolean(res.ok && data.ok) };
}

export async function apiRemoveExampleFleetVehicles(): Promise<{ ok: boolean; removidos?: string[]; error?: string }> {
  const res = await fetch('/api/logistica/frota-exemplos', { method: 'DELETE', credentials: 'include', headers: getAuthHeaders() });
  const data = await safeParseJson(res);
  return { ...data, ok: Boolean(res.ok && data.ok) };
}

export async function apiCalculateIntelligentRoute(payload: {
  routeId?: string;
  dataOperacaoIso: string;
  horarioSaidaPrevisto: string;
  modalidadeExecucao?: FreightExecutionModality;
  veiculoFrotaId?: string;
  placaVeiculo: string;
  modeloVeiculo?: string;
  tipoCarroceria?: string;
  capacidadeMaxKg: number;
  capacidadeMaxM3: number;
  alturaVeiculoMetros: number;
  eixosVeiculo: number;
  motoristaNome: string;
  paradas: RouteStopItem[];
  pesoTotalCargaKg: number;
  volumesTotais: number;
  volumeTotalM3: number;
  otimizar?: boolean;
}): Promise<{
  ok: boolean;
  status: number;
  paradasCalculadas?: RouteStopItem[];
  distanciaTotalKm?: number;
  tempoEstimadoMinutos?: number;
  dataConclusaoPrevistaIso?: string;
  combustivelEstimadoLitros?: number;
  custoCombustivelEstimadoCentavos?: number;
  custoPedagioEstimadoCentavos?: number;
  custoOperacionalTotalEstimadoCentavos?: number;
  alertasConflito?: RouteConflictAlert[];
  validacaoRestricaoCaminhaoOk?: boolean;
  linkNavegacaoGoogleMaps?: string;
  linkNavegacaoOpenStreetMap?: string;
  error?: string;
}> {
  const res = await fetch('/api/logistica/rotas/calcular', {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiCreateIntelligentRoute(payload: {
  titulo?: string;
  status?: RouteStatus;
  dataOperacaoIso: string;
  horarioSaidaPrevisto: string;
  modalidadeExecucao?: FreightExecutionModality;
  veiculoFrotaId?: string;
  placaVeiculo: string;
  modeloVeiculo?: string;
  tipoCarroceria?: string;
  capacidadeMaxKg?: number;
  capacidadeMaxM3?: number;
  alturaVeiculoMetros?: number;
  eixosVeiculo?: number;
  motoristaNome: string;
  motoristaCpf?: string;
  motoristaTelefone?: string;
  fretesVinculadosIds?: string[];
  autorizacaoColetaId?: string;
  paradas: RouteStopItem[];
  pesoTotalCargaKg: number;
  volumesTotais: number;
  volumeTotalM3?: number;
  observacoesRota?: string;
  operacaoMunk?: RouteMunkOperation | null;
  equipeApoio?: EquipeApoio | null;
  otimizar?: boolean;
}): Promise<{
  ok: boolean;
  status: number;
  route?: IntelligentRouteRecord;
  alertasConflito?: RouteConflictAlert[];
  error?: string;
}> {
  const res = await fetch('/api/logistica/rotas', {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiUpdateIntelligentRoute(
  routeId: string,
  payload: {
    titulo?: string;
    status?: RouteStatus;
    dataOperacaoIso?: string;
    horarioSaidaPrevisto?: string;
    justificativaReprogramacao?: string;
    veiculoFrotaId?: string;
    placaVeiculo?: string;
    motoristaNome?: string;
    capacidadeMaxKg?: number;
    alturaVeiculoMetros?: number;
    fretesVinculadosIds?: string[];
    paradas?: RouteStopItem[];
    pesoTotalCargaKg?: number;
    observacoesRota?: string;
    operacaoMunk?: RouteMunkOperation | null;
    equipeApoio?: EquipeApoio | null;
    otimizar?: boolean;
  }
): Promise<{
  ok: boolean;
  status: number;
  route?: IntelligentRouteRecord;
  alertasConflito?: RouteConflictAlert[];
  error?: string;
}> {
  const res = await fetch(`/api/logistica/rotas/${encodeURIComponent(routeId)}`, {
    method: 'PUT',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiDeleteFreight(
  freightId: string,
  confirmPassword?: string
): Promise<{ ok: boolean; status: number; deletedId?: string; protocol?: string; error?: string }> {
  const res = await fetch(`/api/meus-fretes/${encodeURIComponent(freightId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ confirmPassword: confirmPassword || '' }),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiDeletePaymentFreight(
  freightId: string,
  confirmPassword?: string
): Promise<{ ok: boolean; status: number; deletedId?: string; error?: string }> {
  const res = await fetch(`/api/pagamentos/fretes/${encodeURIComponent(freightId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ confirmPassword: confirmPassword || '' }),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiDeleteRodovarFleetVehicle(
  vehicleId: string,
  confirmPassword?: string
): Promise<{ ok: boolean; status: number; deletedId?: string; error?: string }> {
  const res = await fetch(`/api/logistica/frota/${encodeURIComponent(vehicleId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ confirmPassword: confirmPassword || '' }),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiDeleteCollectionAuthorization(
  authId: string,
  confirmPassword?: string
): Promise<{ ok: boolean; status: number; deletedId?: string; protocol?: string; error?: string }> {
  const res = await fetch(`/api/logistica/autorizacoes-coleta/${encodeURIComponent(authId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ confirmPassword: confirmPassword || '' }),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}

export async function apiDeleteIntelligentRoute(
  routeId: string,
  confirmPassword?: string
): Promise<{ ok: boolean; status: number; deletedId?: string; protocol?: string; error?: string }> {
  const res = await fetch(`/api/logistica/rotas/${encodeURIComponent(routeId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ confirmPassword: confirmPassword || '' }),
  });
  const data = await safeParseJson(res);
  return {
    ...data,
    ok: Boolean(res.ok && data.ok),
    status: res.status,
  };
}




// ── Mensagens diretas entre colaboradores ─────────────────────────────
export interface DirectMessageDto {
  id: string;
  fromId: string;
  toId: string;
  text: string;
  createdAtIso: string;
  readAtIso?: string;
  deletedAtIso?: string;
  attachment?: {
    id: string;
    kind: 'imagem' | 'audio' | 'arquivo';
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    durationSec?: number;
  };
}

/** Anexo para enviar no chat (arquivo, foto ou mensagem de voz). */
export interface DirectMessageAttachmentInput {
  dataUrl: string;
  fileName: string;
  voz?: boolean;
  duracaoSeg?: number;
}

/** Baixa um anexo do chat com a sessão atual e devolve um endereço local (blob) para exibir. */
export async function apiDmAttachmentBlobUrl(attachmentId: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/mensagens/anexos/${encodeURIComponent(attachmentId)}`, {
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  } catch {
    return null;
  }
}
export interface DirectConversationDto {
  conversationId: string;
  other: { id: string; name: string; roleTitle: string; department: string; avatar: string };
  lastMessage: { text: string; fromMe: boolean; createdAtIso: string } | null;
  unread: number;
  updatedAtIso: string;
}

export async function apiDmConversations(): Promise<DirectConversationDto[]> {
  const res = await fetch('/api/mensagens/conversas', { credentials: 'include', headers: getAuthHeaders() });
  const data = await safeParseJson(res);
  return res.ok && Array.isArray(data.conversations) ? data.conversations : [];
}

export async function apiDmUnread(): Promise<{ total: number; porRemetente: Record<string, number> }> {
  const res = await fetch('/api/mensagens/nao-lidas', { credentials: 'include', headers: getAuthHeaders() });
  const data = await safeParseJson(res);
  return res.ok ? { total: Number(data.total) || 0, porRemetente: data.porRemetente || {} } : { total: 0, porRemetente: {} };
}

export async function apiDmThread(
  userId: string,
  before?: string
): Promise<{ ok: boolean; messages: DirectMessageDto[]; hasMore: boolean; error?: string }> {
  const q = before ? `?antes=${encodeURIComponent(before)}` : '';
  const res = await fetch(`/api/mensagens/com/${encodeURIComponent(userId)}${q}`, {
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = await safeParseJson(res);
  return { ok: res.ok, messages: Array.isArray(data.messages) ? data.messages : [], hasMore: Boolean(data.hasMore), error: data.error };
}

export async function apiDmSend(
  userId: string,
  texto: string,
  chave: string,
  anexo?: DirectMessageAttachmentInput
): Promise<{ ok: boolean; message?: DirectMessageDto; error?: string }> {
  const res = await fetch(`/api/mensagens/com/${encodeURIComponent(userId)}`, {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify({ texto, chave, ...(anexo ? { anexo } : {}) }),
  });
  const data = await safeParseJson(res);
  return { ok: res.ok && Boolean(data.ok), message: data.message, error: data.error };
}

export async function apiDmDeleteMessage(
  userId: string,
  messageId: string
): Promise<{ ok: boolean; message?: DirectMessageDto; error?: string }> {
  const res = await fetch(
    `/api/mensagens/com/${encodeURIComponent(userId)}/mensagens/${encodeURIComponent(messageId)}`,
    { method: 'DELETE', credentials: 'include', headers: getAuthHeaders() }
  );
  const data = await safeParseJson(res);
  return { ok: res.ok && Boolean(data.ok), message: data.message, error: data.error };
}

export async function apiDmDeleteConversation(userId: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/mensagens/com/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = await safeParseJson(res);
  return { ok: res.ok && Boolean(data.ok), error: data.error };
}

// Documentos da empresa (catálogo único no servidor)
export async function apiListCorporateDocuments(): Promise<{ ok: boolean; documents: CorporateDocument[]; canManage: boolean }> {
  try {
    const res = await fetch('/api/documentos', { credentials: 'include', headers: getAuthHeaders() });
    const data = await safeParseJson(res);
    return { ok: res.ok && Boolean(data.ok), documents: Array.isArray(data.documents) ? data.documents : [], canManage: Boolean(data.canManage) };
  } catch {
    return { ok: false, documents: [], canManage: false };
  }
}

export async function apiSaveCorporateDocument(
  doc: Partial<CorporateDocument>,
  docId?: string
): Promise<{ ok: boolean; document?: CorporateDocument; error?: string }> {
  const res = await fetch(docId ? `/api/documentos/${encodeURIComponent(docId)}` : '/api/documentos', {
    method: docId ? 'PUT' : 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(doc),
  });
  const data = await safeParseJson(res);
  return { ok: res.ok && Boolean(data.ok), document: data.document, error: data.error };
}

export async function apiDeleteCorporateDocument(docId: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/documentos/${encodeURIComponent(docId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = await safeParseJson(res);
  return { ok: res.ok && Boolean(data.ok), error: data.error };
}

// Fretes no chat: busca para anexar e resolução dos protocolos citados (sem valores financeiros)
export interface ChatFreightSummaryDto {
  id: string;
  protocol: string;
  cliente: string;
  origemCidadeUf: string;
  destinoCidadeUf: string;
  tipoCarga: string;
  motoristaNome: string;
  motoristaTelefone: string;
  placaVeiculo: string;
  dataColetaIso: string;
  dataEntregaPrevistaIso: string;
  situacaoComercial: string;
  situacaoOperacional: string;
  situacaoMonitoramento: string;
  comercialResponsavelNome: string;
  expedicaoResponsavelNome: string;
  monitoramentoResponsavelNome: string;
  empresaMarca: string;
  updatedAtIso: string;
}

export async function apiChatSearchFreights(busca: string): Promise<ChatFreightSummaryDto[]> {
  const res = await fetch(`/api/mensagens/fretes?busca=${encodeURIComponent(busca)}&limite=15`, {
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = await safeParseJson(res);
  return res.ok && Array.isArray(data.fretes) ? data.fretes : [];
}

export async function apiChatResolveProtocols(protocols: string[]): Promise<ChatFreightSummaryDto[]> {
  if (protocols.length === 0) return [];
  const res = await fetch(`/api/mensagens/fretes/protocolos?lista=${encodeURIComponent(protocols.join(','))}`, {
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = await safeParseJson(res);
  return res.ok && Array.isArray(data.fretes) ? data.fretes : [];
}

export async function apiDmMarkRead(userId: string): Promise<void> {
  await fetch(`/api/mensagens/com/${encodeURIComponent(userId)}/lidas`, {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: '{}',
  }).catch(() => undefined);
}

export interface MentionOption { id: string; name: string; avatar: string; department: string; role: string; bot?: boolean }
export async function apiFetchMentionOptions(): Promise<MentionOption[]> {
  try {
    const res = await fetch('/api/profile/mention-options', { credentials: 'include', headers: getAuthHeaders() });
    const data = await res.json().catch(() => ({}));
    return Array.isArray(data.people) ? data.people : [];
  } catch {
    return [];
  }
}
export async function apiFetchFreightOptions(q = '', estado = ''): Promise<import('../types').SocialFreightRef[]> {
  try {
    const res = await fetch(`/api/profile/freight-options?q=${encodeURIComponent(q)}&estado=${encodeURIComponent(estado)}`, { credentials: 'include', headers: getAuthHeaders() });
    const data = await res.json().catch(() => ({}));
    return Array.isArray(data.freights) ? data.freights : [];
  } catch {
    return [];
  }
}
