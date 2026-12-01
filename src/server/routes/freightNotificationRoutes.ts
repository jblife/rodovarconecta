// Rotas de fretes extraídas do unifiedFreightEngine.ts (divisão em módulos, nov/2026). Mesma lógica.
import { materializeFinancialAlertsForUser } from '../unifiedFreightEngine.ts';
import type { Express } from 'express';
import type { FreightRouteContext } from './freightRouteContext.ts';
import { dismissNotificationInNeon, flushPendingNeonWrites, loadDismissedNotificationIdsFromNeon, loadNotificationsFromNeon, markAllNotificationsReadInNeon, markNotificationReadInNeon } from '../../../neon.ts';
import { formatTextEmbeddedIsoDatesBr } from '../../lib/freightClassificationLabels.ts';
import { canAccessComercialFreights, canAccessExpedicaoFreights, canAccessMonitoramentoFreights, canOperateMonitoring, canViewFinancialValuesAndStats, canViewFreightTeam, hasFreightAlertAudience, hasPagePermission, shouldUserReceiveNotification } from '../../lib/permissions.ts';
import type { Employee } from '../../types/index.ts';
import type { Response } from 'express';
import type { ServerNotificationRecord } from '../unifiedFreightEngine.ts';

export function registerFreightNotificationRoutes(app: Express, ctx: FreightRouteContext): void {
  const {
    getAllServerUsers,
    requireApprovedSession,
    saveNotifications,
    syncFinancialDeadlineNotificationsThrottled,
  } = ctx;

  // --------------------------------------------------------------------------
  // 1. GET AUTHORIZED EMPLOYEES FOR COMERCIAL, EXPEDIÇÃO & MONITORAMENTO
  // --------------------------------------------------------------------------
  app.get('/api/meus-fretes/operators', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (
      !canAccessComercialFreights(user) &&
      !canAccessExpedicaoFreights(user) &&
      !canAccessMonitoramentoFreights(user)
    ) {
      res.status(403).json({
        error: 'Acesso negado: seu perfil não possui permissão para os módulos de Fretes.',
        code: 'FORBIDDEN_FREIGHTS_MODULE',
      });
      return;
    }

    const allUsers = getAllServerUsers().filter(
      (u) => u.approvalStatus === 'APROVADO' && u.active && u.accessLevel !== 'ADMINISTRADOR'
    );
    const comercialOperators = allUsers
      .filter((u) => canAccessComercialFreights(u))
      .map((u) => ({
        id: u.id,
        name: u.name,
        roleTitle: u.roleTitle,
        department: u.department,
        avatar: u.avatar,
      }));
    const expedicaoOperators = allUsers
      .filter((u) => canAccessExpedicaoFreights(u))
      .map((u) => ({
        id: u.id,
        name: u.name,
        roleTitle: u.roleTitle,
        department: u.department,
        avatar: u.avatar,
      }));
    const monitoramentoOperators = allUsers
      .filter((u) => canOperateMonitoring(u))
      .map((u) => ({
        id: u.id,
        name: u.name,
        roleTitle: u.roleTitle,
        department: u.department,
        avatar: u.avatar,
      }));

    res.json({
      comercialOperators,
      expedicaoOperators,
      monitoramentoOperators,
      permissions: {
        canAccessComercial: canAccessComercialFreights(user),
        canAccessExpedicao: canAccessExpedicaoFreights(user),
        canAccessMonitoramento: canAccessMonitoramentoFreights(user),
        canViewTeam: canViewFreightTeam(user),
        canTransfer:
          user.accessLevel === 'ADMINISTRADOR' ||
          user.accessLevel === 'DIRETORIA' ||
          hasPagePermission(user, 'fretes_transferir'),
        canCancel:
          user.accessLevel === 'ADMINISTRADOR' ||
          user.accessLevel === 'DIRETORIA' ||
          hasPagePermission(user, 'fretes_cancelar'),
      },
    });
  });

  // --------------------------------------------------------------------------
  // 2. GET NOTIFICATIONS FOR CURRENT USER
  // --------------------------------------------------------------------------
  app.get('/api/meus-fretes/notifications', requireApprovedSession, async (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    try {
      syncFinancialDeadlineNotificationsThrottled();
    } catch {
      // ignore notification sync error
    }
    // Avisos de públicos grandes: cria só os desta pessoa, na hora em que ela abre o sino
    try {
      materializeFinancialAlertsForUser(user);
    } catch {
      // segue com o que já existe
    }
    const localNotifs = ctx.getServerNotifications().filter((n) => n.recipientId === user.id);
    const [neonNotifs, dismissedNeon] = await Promise.all([
      loadNotificationsFromNeon(user.id, 50).catch(() => []),
      loadDismissedNotificationIdsFromNeon(user.id).catch(() => ({ ids: [], dedupeKeys: [] })),
    ]);

    const dismissedIds = new Set<string>(dismissedNeon.ids);
    const dismissedKeys = new Set<string>(dismissedNeon.dedupeKeys);
    for (const n of localNotifs) {
      if (n.dismissed) {
        dismissedIds.add(n.id);
        if (n.dedupeKey) dismissedKeys.add(n.dedupeKey);
      }
    }

    const byId = new Map<string, ServerNotificationRecord>();
    for (const n of localNotifs) {
      if (n.dismissed || dismissedIds.has(n.id) || (n.dedupeKey && dismissedKeys.has(n.dedupeKey))) {
        continue;
      }
      byId.set(n.id, { ...n });
    }
    for (const n of neonNotifs) {
      if (n.dismissed || dismissedIds.has(n.id) || (n.dedupeKey && dismissedKeys.has(n.dedupeKey))) {
        continue;
      }
      const existing = byId.get(n.id);
      if (existing) {
        // Read is irreversible / sticky
        existing.read = Boolean(existing.read || n.read);
      } else {
        byId.set(n.id, {
          id: n.id,
          recipientId: n.recipientId,
          type: n.type || 'prazo',
          dotColor: (n.dotColor === 'red' || n.dotColor === 'yellow' ? n.dotColor : 'blue'),
          title: n.title,
          subtitle: n.subtitle || '',
          timeLabel: n.timeLabel || '',
          createdAtIso: n.createdAt ? new Date(n.createdAt).toISOString() : new Date().toISOString(),
          read: Boolean(n.read),
          targetSection: n.targetSection || 'fretes_comercial',
          targetId: n.targetId,
          dedupeKey: n.dedupeKey,
        });
      }
    }

    // Collapse any historical duplicates with the exact same information, keeping sticky read
    const sorted = Array.from(byId.values()).sort((a, b) =>
      (b.createdAtIso || '').localeCompare(a.createdAtIso || '')
    );
    const semanticMap = new Map<string, ServerNotificationRecord>();
    for (const item of sorted) {
      const semanticKey = `${item.targetSection}|${item.targetId || ''}|${String(item.title || '').trim()}|${String(item.subtitle || '').trim()}`;
      const existing = semanticMap.get(semanticKey);
      if (!existing) {
        semanticMap.set(semanticKey, item);
      } else {
        existing.read = Boolean(existing.read || item.read);
      }
    }

    const canSeeValues = canViewFinancialValuesAndStats(user);
    const canSeeFreightAlerts = hasFreightAlertAudience(user);

    const myNotifs = Array.from(semanticMap.values())
      .filter((n) => {
        if (!hasPagePermission(user, n.targetSection)) return false;
        if (!shouldUserReceiveNotification(user, n)) return false;
        const isFreightDeadlineAlert =
          n.type === 'alerta_sla' ||
          Boolean(n.financialDeadlineMeta) ||
          /ALERTA VERMELHO|ADIANTAMENTO\s*>\s*6H|SALDO\s*>\s*24H|PEND[ÊE]NCIA DE SALDO/i.test(
            `${n.title || ''} ${n.subtitle || ''}`
          );
        if (isFreightDeadlineAlert && !canSeeFreightAlerts) return false;
        return true;
      })
      .map((n) => {
        const cleanTitle = formatTextEmbeddedIsoDatesBr(n.title);
        let cleanSubtitle = formatTextEmbeddedIsoDatesBr(n.subtitle);
        if (!canSeeValues) {
          cleanSubtitle = cleanSubtitle.replace(/R\$\s*[\d.,]+/g, 'R$ ••••••');
        }
        return {
          ...n,
          title: cleanTitle,
          subtitle: cleanSubtitle,
          financialDeadlineMeta:
            n.financialDeadlineMeta && !canSeeValues
              ? { ...n.financialDeadlineMeta, valorCentavos: 0, valorFormatted: 'Sigiloso' }
              : n.financialDeadlineMeta,
        };
      })
      .slice(0, 50);

    res.json({
      notifications: myNotifs,
      unreadCount: myNotifs.filter((n) => !n.read).length,
    });
  });

  app.post(
    '/api/meus-fretes/notifications/:notifId/read',
    requireApprovedSession,
    async (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const notifId = String(req.params.notifId || '');
      const target = ctx.getServerNotifications().find(
        (n) => n.id === notifId && n.recipientId === user.id
      );
      if (target) {
        target.read = true;
        // Mark any matching semantic duplicates in memory as read too
        ctx.getServerNotifications().forEach((n) => {
          if (
            n.recipientId === user.id &&
            n.targetSection === target.targetSection &&
            (n.targetId || '') === (target.targetId || '') &&
            String(n.title || '').trim() === String(target.title || '').trim() &&
            String(n.subtitle || '').trim() === String(target.subtitle || '').trim()
          ) {
            n.read = true;
          }
        });
        saveNotifications();
      }
      await markNotificationReadInNeon(notifId, user.id);
      await flushPendingNeonWrites();
      res.json({ ok: true });
    }
  );

  app.post(
    '/api/meus-fretes/notifications/read-all',
    requireApprovedSession,
    async (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      let changed = false;
      ctx.getServerNotifications().forEach((n) => {
        if (n.recipientId === user.id && !n.read) {
          n.read = true;
          changed = true;
        }
      });
      if (changed) saveNotifications();
      await markAllNotificationsReadInNeon(user.id);
      await flushPendingNeonWrites();
      res.json({ ok: true });
    }
  );

  app.delete(
    '/api/meus-fretes/notifications/:notifId',
    requireApprovedSession,
    async (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const notifId = String(req.params.notifId || '');
      const target = ctx.getServerNotifications().find(
        (n) => n.id === notifId && n.recipientId === user.id
      );
      if (target) {
        target.dismissed = true;
        target.read = true;
        ctx.getServerNotifications().forEach((n) => {
          if (
            n.recipientId === user.id &&
            ((target.dedupeKey && n.dedupeKey === target.dedupeKey) ||
              (n.targetSection === target.targetSection &&
                (n.targetId || '') === (target.targetId || '') &&
                String(n.title || '').trim() === String(target.title || '').trim() &&
                String(n.subtitle || '').trim() === String(target.subtitle || '').trim()))
          ) {
            n.dismissed = true;
            n.read = true;
          }
        });
      } else {
        ctx.getServerNotifications().unshift({
          id: notifId,
          recipientId: user.id,
          type: 'prazo',
          dotColor: 'blue',
          title: '',
          subtitle: '',
          timeLabel: '',
          createdAtIso: new Date().toISOString(),
          read: true,
          dismissed: true,
          targetSection: 'fretes_comercial',
          targetId: '',
        });
      }
      saveNotifications();
      await dismissNotificationInNeon(notifId, user.id);
      await flushPendingNeonWrites();
      res.json({ ok: true });
    }
  );

}
