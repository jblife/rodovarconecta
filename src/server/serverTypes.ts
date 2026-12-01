// Tipos do banco local e da sessão do servidor (extraídos do server.ts).
import type { Request } from 'express';
import type { AccessDecisionRecord, AccountApprovalStatus, Department, PortalNotificationPreferences, SystemConfig, UserRole } from '../types/index.ts';

export interface ServerUserRecord {
  accessProfile?: import('../lib/accessPolicy').AccessProfile;
  id: string;
  name: string;
  email: string;
  login: string;
  passwordHash: string;
  passwordSalt: string;
  mustChangePassword: boolean;
  roleTitle: string;
  department: Department;
  accessLevel: UserRole;
  avatar: string; // Empty string '' when using default avatar
  hasCustomAvatar: boolean;
  approvalStatus: AccountApprovalStatus;
  requestedAt: string;
  approvedBy?: string;
  approvedAt?: string;
  statusReason?: string;
  migratedFromGoogle?: boolean;
  phoneExt: string;
  joinedAt: string;
  active: boolean;
  location: string;
  phone: string;
  permissoesPaginas: string[];
  notificationPreferences?: PortalNotificationPreferences;
}

export interface LoginLockState {
  identifier: string;
  consecutiveFailures: number;
  blockedUntil: number | null; // Server timestamp in ms
  lastFailureAt: number;
}

export interface ServerSessionRecord {
  sessionId: string;
  csrfToken: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
  ip: string;
  userAgent: string;
}

export interface PasswordResetTokenRecord {
  tokenHash: string;
  userId: string;
  expiresAt: number;
  used: boolean;
  createdAt: number;
}

export interface ServerAuditEntry {
  id: string;
  timestampIso: string;
  timestampFormatted: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole | 'ANONIMO';
  action: string;
  details: string;
  ip?: string;
}

export interface ServerDatabase {
  accessPolicy?: { protectedAdminUid: string; authorizedUids: string[]; version: number };
  archivedUsers?: import('./accountLifecycle.ts').ArchivedAccount[];
  users: ServerUserRecord[];
  loginLocks: Record<string, LoginLockState>;
  sessions: Record<string, ServerSessionRecord>;
  passwordResetTokens: PasswordResetTokenRecord[];
  accessDecisions: AccessDecisionRecord[];
  auditLogs: ServerAuditEntry[];
  systemConfig: SystemConfig;
}

export interface AuthenticatedRequest extends Request {
  sessionRecord?: ServerSessionRecord;
  sessionUser?: ServerUserRecord;
}
