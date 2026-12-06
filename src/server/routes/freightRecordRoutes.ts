// Rotas de fretes extraídas do unifiedFreightEngine.ts (divisão em módulos, nov/2026). Mesma lógica.
import type { Express } from 'express';
import type { FreightRouteContext } from './freightRouteContext.ts';
import { deleteDocumentRowFromNeon, deleteFreightFromNeon, getSystemAssetFromNeon, persistSystemAssetToNeon } from '../../../neon.ts';
import { classifyMandatoryDocumentByFileName } from '../../lib/expeditionValidation.ts';
import { isManagerRole, canAccessComercialFreights, canAccessExpedicaoFreights, canAccessFinanceiroFreights, canAccessMonitoramentoFreights, canOperateMonitoring, canViewFreightTeam, hasPagePermission, isLogisticsManager } from '../../lib/permissions.ts';
import type { Employee, FreightAttachmentCategory, MonitoringFreightStatus, OperationalFreightStatus, UnifiedFreightAttachment, UnifiedFreightComment, UnifiedFreightOccurrence } from '../../types/index.ts';
import { unlinkFreightFromLogisticsHub } from '../logisticsHubEngine.ts';
import { formatSaoPauloDateTime } from '../saoPauloTime.ts';
import { resolveShardedDocPaths } from '../storage/jsonShardedFreightRepository.ts';
import crypto from 'crypto';
import type { Response } from 'express';
import fs from 'fs';
import path from 'path';

/** Erros de senha na exclusão de frete, por pessoa (janela de 15 min). */
const deletePasswordFailures = new Map<string, { since: number; count: number }>();

export function registerFreightRecordRoutes(app: Express, ctx: FreightRouteContext): void {
  const {
    FREIGHTS_STORE_DIR,
    FREIGHT_ATTACHMENTS_DIR,
    appendHistoryEntry,
    appendServerAuditLog,
    canUserAccessFreightRecord,
    checkIdempotency,
    ensureDirectories,
    freightDeleteListeners,
    freightSubDocs,
    freightsIndex,
    getAllServerUsers,
    getOrCreateSubDoc,
    isDeliveryProofAttachment,
    loadSubDoc,
    persistFreightAndSubDoc,
    protocolToFreightIdIndex,
    pushFreightNotification,
    requireApprovedSession,
    sanitizeFreightForUser,
    saveNotifications,
    storeIdempotentResponse,
    validateAttachmentFileBuffer,
  } = ctx;

  // Dedicated reopen endpoint for completed/delivered freights (same authorization & audit guarantees)
  app.post(
    '/api/meus-fretes/:freightId/reopen',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      const canReopen =
        user.accessLevel === 'ADMINISTRADOR' ||
        user.accessLevel === 'DIRETORIA' ||
        hasPagePermission(user, 'fretes_cancelar') ||
        (canOperateMonitoring(user) && freight.monitoramentoResponsavelId === user.id);

      if (!canReopen) {
        res.status(403).json({
          error:
            'Permissão negada: apenas usuários autorizados podem reabrir um frete finalizado ou entregue.',
          code: 'FORBIDDEN_REOPEN_FREIGHT',
        });
        return;
      }

      const { motivo, reason: rawReason, targetStage, baseRevision, horarioRealEvento } =
        req.body || {};

      const idemKey = checkIdempotency(req, res, user.id);
      if (idemKey === '__HANDLED__') return;

      if (typeof baseRevision === 'number' && baseRevision !== freight.revision) {
        res.status(409).json({
          error: 'Conflito de revisão detectado. Recarregue os dados do frete antes de prosseguir.',
          code: 'REVISION_CONFLICT',
          currentRevision: freight.revision,
          freight: sanitizeFreightForUser(freight, user),
        });
        return;
      }

      if (freight.situacaoMonitoramento !== 'FINALIZADO' && freight.situacaoMonitoramento !== 'ENTREGUE') {
        res.status(400).json({
          error: 'Apenas fretes entregues ou finalizados podem ser reabertos.',
          code: 'INVALID_REOPEN_STATE',
        });
        return;
      }

      const cleanObs = String(motivo || rawReason || '').trim().slice(0, 500);
      if (cleanObs.length < 5) {
        res.status(400).json({
          error: 'Informe o motivo obrigatório da reabertura (mínimo 5 caracteres).',
          code: 'MISSING_REOPEN_REASON',
        });
        return;
      }

      const sp = formatSaoPauloDateTime();
      const sub = loadSubDoc(freight.id) || {
        freightId: freight.id,
        anexos: [],
        comentarios: [],
        ocorrencias: [],
        historico: [],
      };
      const cleanRealTime = String(horarioRealEvento || sp.formatted).trim().slice(0, 60);
      const reopenStage: MonitoringFreightStatus =
        freight.situacaoMonitoramento === 'FINALIZADO' && targetStage === 'ENTREGUE'
          ? 'ENTREGUE'
          : 'NO_LOCAL_ENTREGA';
      const prevStatusLabel =
        freight.situacaoMonitoramento === 'FINALIZADO' ? 'Finalizado' : 'Entregue';
      const nextStatusLabel = reopenStage === 'ENTREGUE' ? 'Entregue' : 'No local de entrega';

      freight.situacaoMonitoramento = reopenStage;
      freight.situacaoComercial = 'EM_MONITORAMENTO';
      freight.situacaoOperacional = 'LIBERADO_MONITORAMENTO';
      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;

      appendHistoryEntry(sub, {
        actorId: user.id,
        actorName: user.name,
        actorSector: 'Monitoramento',
        eventType: 'REABERTURA_MONITORAMENTO',
        summary: `Frete reaberto de "${prevStatusLabel}" para "${nextStatusLabel}" por ${user.name}.`,
        horarioRealEvento: cleanRealTime,
        reason: cleanObs,
      });

      persistFreightAndSubDoc(freight, sub);
      appendServerAuditLog(
        user.id,
        user.name,
        user.accessLevel,
        'REABERTURA_FRETE_MONITORAMENTO',
        `Frete ${freight.protocol} reaberto (${prevStatusLabel} -> ${nextStatusLabel}). Motivo: ${cleanObs}`,
        req.ip
      );

      const payload = {
        ok: true,
        freight: sanitizeFreightForUser(freight, user),
        historico: sub.historico,
      };
      storeIdempotentResponse(idemKey, 200, payload);
      res.json(payload);
    }
  );

  // --------------------------------------------------------------------------
  // 11. OCCURRENCES (REGISTRAR & RESOLVER OCORRÊNCIA)
  // --------------------------------------------------------------------------
  app.post(
    '/api/meus-fretes/:freightId/occurrences',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      if (!canUserAccessFreightRecord(freight, user)) {
        res.status(403).json({ error: 'Sem permissão para registrar ocorrência neste frete.' });
        return;
      }

      const idemKey = checkIdempotency(req, res, user.id);
      if (idemKey === '__HANDLED__') return;

      const { title, description, severity, horarioRealEvento, attachment } = req.body || {};
      const cleanTitle = String(title || '').trim();
      const cleanDesc = String(description || '').trim();
      if (cleanTitle.length < 3) {
        res.status(400).json({ error: 'Informe o título da ocorrência (mínimo 3 caracteres).' });
        return;
      }

      const safeSeverity: 'BAIXA' | 'MEDIA' | 'IMPEDITIVA' = ['BAIXA', 'MEDIA', 'IMPEDITIVA'].includes(
        severity
      )
        ? severity
        : 'MEDIA';

      const sp = formatSaoPauloDateTime();
      const sub = getOrCreateSubDoc(freight.id);

      let occAttachment: UnifiedFreightAttachment | undefined;
      if (attachment && typeof attachment.dataUrl === 'string' && attachment.dataUrl.includes(',')) {
        const base64Part = attachment.dataUrl.slice(attachment.dataUrl.indexOf(',') + 1);
        let fileBuf: Buffer;
        try {
          fileBuf = Buffer.from(base64Part, 'base64');
        } catch {
          res.status(400).json({ error: 'Falha ao decodificar o anexo da ocorrência.' });
          return;
        }
        const cleanAttName = String(attachment.fileName || 'comprovante_ocorrencia.pdf')
          .replace(/[^a-zA-Z0-9._-]/g, '_')
          .slice(0, 120);
        const attValidation = validateAttachmentFileBuffer(fileBuf, cleanAttName);
        if (!attValidation.valid || !attValidation.extension || !attValidation.mimeType) {
          res.status(400).json({
            error: attValidation.error || 'Anexo da ocorrência inválido.',
            code: 'INVALID_ATTACHMENT_FORMAT',
          });
          return;
        }
        ensureDirectories();
        const storageName = `focc-${freight.id}-${crypto.randomUUID()}.${attValidation.extension}`;
        fs.writeFileSync(path.join(FREIGHT_ATTACHMENTS_DIR, storageName), fileBuf);
        void persistSystemAssetToNeon({
          id: storageName,
          slot: 'freightAttachment',
          mimeType: attValidation.mimeType,
          dataBase64: fileBuf.toString('base64'),
        });
        const sizeKb = Math.max(1, Math.round(fileBuf.length / 1024));
        const isPaymentDoc = /comprovante|pix|pagamento|adiantamento|saldo/i.test(
          `${cleanTitle} ${cleanAttName}`
        );
        occAttachment = {
          id: `fatt-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          freightId: freight.id,
          category: isPaymentDoc ? 'COMPROVANTE_PAGAMENTO' : 'OUTRO',
          label: `Ocorrência: ${cleanTitle.slice(0, 60)}`,
          fileName: cleanAttName,
          storageName,
          mimeType: attValidation.mimeType,
          sizeBytes: fileBuf.length,
          sizeLabel: sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`,
          conferido: false,
          uploadedById: user.id,
          uploadedByName: user.name,
          uploadedAtIso: sp.iso,
          uploadedAtFormatted: sp.formatted,
        };
        sub.anexos.unshift(occAttachment);
      }

      const occ: UnifiedFreightOccurrence = {
        id: `focc-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        freightId: freight.id,
        severity: safeSeverity,
        title: cleanTitle.slice(0, 140),
        description: cleanDesc.slice(0, 800),
        resolved: false,
        createdById: user.id,
        createdByName: user.name,
        createdAtIso: sp.iso,
        createdAtFormatted: sp.formatted,
        ...(occAttachment
          ? {
              attachmentId: occAttachment.id,
              attachmentName: occAttachment.fileName,
              attachmentMimeType: occAttachment.mimeType,
            }
          : {}),
      };
      sub.ocorrencias.unshift(occ);

      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;

      const actorSector: 'Comercial' | 'Expedição' | 'Monitoramento' =
        freight.monitoramentoResponsavelId === user.id
          ? 'Monitoramento'
          : canAccessExpedicaoFreights(user)
          ? 'Expedição'
          : 'Comercial';

      appendHistoryEntry(sub, {
        actorId: user.id,
        actorName: user.name,
        actorSector,
        eventType: 'OCORRENCIA',
        summary: `Ocorrência registrada (${safeSeverity}): ${occ.title}${occAttachment ? ` • Anexo: ${occAttachment.fileName}` : ''}`,
        reason: occ.description || undefined,
        horarioRealEvento: horarioRealEvento ? String(horarioRealEvento).slice(0, 60) : sp.formatted,
      });

      persistFreightAndSubDoc(freight, sub);

      // Notify Comercial, Expedição and Monitoramento responsibles
      if (freight.comercialResponsavelId && freight.comercialResponsavelId !== user.id) {
        pushFreightNotification({
          recipientId: freight.comercialResponsavelId,
          title: `Ocorrência no Frete ${freight.protocol} (${safeSeverity})`,
          subtitle: `${occ.title} — registrada por ${user.name}`,
          dotColor: safeSeverity === 'IMPEDITIVA' ? 'red' : 'blue',
          targetSection: 'fretes_comercial',
          targetId: freight.id,
          dedupeKey: `occ:${occ.id}:com`,
        });
      }
      if (freight.expedicaoResponsavelId && freight.expedicaoResponsavelId !== user.id) {
        pushFreightNotification({
          recipientId: freight.expedicaoResponsavelId,
          title: `Ocorrência no Frete ${freight.protocol} (${safeSeverity})`,
          subtitle: `${occ.title} — registrada por ${user.name}`,
          dotColor: safeSeverity === 'IMPEDITIVA' ? 'red' : 'blue',
          targetSection: 'fretes_expedicao',
          targetId: freight.id,
          dedupeKey: `occ:${occ.id}:exp`,
        });
      }
      if (freight.monitoramentoResponsavelId && freight.monitoramentoResponsavelId !== user.id) {
        pushFreightNotification({
          recipientId: freight.monitoramentoResponsavelId,
          title: `Ocorrência no Frete ${freight.protocol} (${safeSeverity})`,
          subtitle: `${occ.title} — registrada por ${user.name}`,
          dotColor: safeSeverity === 'IMPEDITIVA' ? 'red' : 'blue',
          targetSection: 'fretes_ativos',
          targetId: freight.id,
          dedupeKey: `occ:${occ.id}:mon`,
        });
      } else if (!freight.monitoramentoResponsavelId) {
        for (const mon of getAllServerUsers().filter((u) => u.id !== user.id && canOperateMonitoring(u))) {
          pushFreightNotification({
            recipientId: mon.id,
            title: `Ocorrência no Frete ${freight.protocol} (${safeSeverity})`,
            subtitle: `${occ.title} — registrada por ${user.name}`,
            dotColor: safeSeverity === 'IMPEDITIVA' ? 'red' : 'blue',
            targetSection: 'fretes_ativos',
            targetId: freight.id,
            dedupeKey: `occ:${occ.id}:mon:${mon.id}`,
          });
        }
      }

      const payload = {
        ok: true,
        occurrence: occ,
        freight: sanitizeFreightForUser(freight, user),
        ocorrencias: sub.ocorrencias,
        anexos: sub.anexos,
        historico: sub.historico,
      };
      storeIdempotentResponse(idemKey, 201, payload);
      res.status(201).json(payload);
    }
  );

  app.post(
    '/api/meus-fretes/:freightId/occurrences/:occId/resolve',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const occId = String(req.params.occId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }
      // Gerentes tratam ocorrências de qualquer frete (Escritório do Gerente)
      if (!canUserAccessFreightRecord(freight, user) && !isManagerRole(user) && user.accessLevel !== 'DIRETORIA') {
        res.status(403).json({ error: 'Sem permissão para resolver ocorrência neste frete.' });
        return;
      }

      const sub = getOrCreateSubDoc(freight.id);
      const occ = sub.ocorrencias.find((o) => o.id === occId);
      if (!occ) {
        res.status(404).json({ error: 'Ocorrência não encontrada.' });
        return;
      }

      const sp = formatSaoPauloDateTime();
      occ.resolved = true;
      occ.resolvedById = user.id;
      occ.resolvedByName = user.name;
      occ.resolvedAtFormatted = sp.formatted;

      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;

      appendHistoryEntry(sub, {
        actorId: user.id,
        actorName: user.name,
        actorSector:
          freight.monitoramentoResponsavelId === user.id
            ? 'Monitoramento'
            : canAccessExpedicaoFreights(user)
            ? 'Expedição'
            : 'Comercial',
        eventType: 'RESOLUCAO_OCORRENCIA',
        summary: `Ocorrência resolvida por ${user.name}: ${occ.title}${String(req.body?.nota || '').trim() ? ` — Tratativa: ${String(req.body.nota).trim().slice(0, 500)}` : ''}`,
      });
      if (String(req.body?.nota || '').trim()) (occ as any).tratativa = String(req.body.nota).trim().slice(0, 1000);

      persistFreightAndSubDoc(freight, sub);
      res.json({
        ok: true,
        freight: sanitizeFreightForUser(freight, user),
        ocorrencias: sub.ocorrencias,
        historico: sub.historico,
      });
    }
  );

  // --------------------------------------------------------------------------
  // 12. COMMENTS (COMENTÁRIOS DO FRETE)
  // --------------------------------------------------------------------------
  app.post(
    '/api/meus-fretes/:freightId/comments',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }
      if (!canUserAccessFreightRecord(freight, user)) {
        res.status(403).json({ error: 'Acesso negado a este frete.' });
        return;
      }

      const idemKey = checkIdempotency(req, res, user.id);
      if (idemKey === '__HANDLED__') return;

      const text = String(req.body?.text || '').trim();
      if (!text) {
        res.status(400).json({ error: 'Digite o conteúdo do comentário.' });
        return;
      }

      const sp = formatSaoPauloDateTime();
      const sub = getOrCreateSubDoc(freight.id);
      const sector: 'COMERCIAL' | 'EXPEDICAO' | 'GESTAO' =
        user.accessLevel !== 'FUNCIONARIO'
          ? 'GESTAO'
          : (canAccessExpedicaoFreights(user) && freight.expedicaoResponsavelId === user.id) ||
            freight.monitoramentoResponsavelId === user.id
          ? 'EXPEDICAO'
          : 'COMERCIAL';

      const comment: UnifiedFreightComment = {
        id: `fcom-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        freightId: freight.id,
        authorId: user.id,
        authorName: user.name,
        authorRole: user.roleTitle,
        sector,
        text: text.slice(0, 1500),
        createdAtIso: sp.iso,
        createdAtFormatted: sp.formatted,
      };
      sub.comentarios.push(comment);
      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;

      persistFreightAndSubDoc(freight, sub);
      const payload = {
        ok: true,
        comment,
        freight: sanitizeFreightForUser(freight, user),
        comentarios: sub.comentarios,
      };
      storeIdempotentResponse(idemKey, 201, payload);
      res.status(201).json(payload);
    }
  );

  // --------------------------------------------------------------------------
  // 13. ATTACHMENTS (UPLOAD TO SERVER FILE STORAGE, VERIFY & PROTECTED DOWNLOAD)
  // --------------------------------------------------------------------------
  app.post(
    '/api/meus-fretes/:freightId/attachments',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }
      if (!canUserAccessFreightRecord(freight, user)) {
        res.status(403).json({
          error: 'Permissão negada para enviar anexos neste frete.',
          code: 'FORBIDDEN_ATTACHMENT_UPLOAD',
        });
        return;
      }

      const idemKey = checkIdempotency(req, res, user.id);
      if (idemKey === '__HANDLED__') return;

      const { category, label, fileName, dataUrl } = req.body || {};
      if (typeof dataUrl !== 'string' || !dataUrl.includes(',')) {
        res.status(400).json({ error: 'Envie um arquivo válido (PDF, PNG, JPEG ou WebP).' });
        return;
      }

      const base64Part = dataUrl.slice(dataUrl.indexOf(',') + 1);
      let fileBuf: Buffer;
      try {
        fileBuf = Buffer.from(base64Part, 'base64');
      } catch {
        res.status(400).json({ error: 'Falha ao decodificar o arquivo enviado.' });
        return;
      }

      const cleanOriginalName = String(fileName || 'documento.pdf')
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .slice(0, 120);
      const validation = validateAttachmentFileBuffer(fileBuf, cleanOriginalName);
      if (!validation.valid || !validation.extension || !validation.mimeType) {
        res.status(400).json({
          error: validation.error || 'Arquivo inválido.',
          code: 'INVALID_ATTACHMENT_FORMAT',
        });
        return;
      }

      const validCategories: FreightAttachmentCategory[] = [
        'COMERCIAL',
        'CTE',
        'MDFE',
        'RPA',
        'COMPROVANTE_VIDEOCHAMADA',
        'COMPROVANTE_ENTREGA',
        'COMPROVANTE_PAGAMENTO',
        'ORDEM_CARREGAMENTO',
        'DOC_MOTORISTA_CNH_RG',
        'DOC_MOTORISTA_ANTT',
        'DOC_VEICULO_CRLV',
        'DOC_MOTORISTA_RESIDENCIA',
        'OUTRO',
      ];
      const autoDetectedDoc = classifyMandatoryDocumentByFileName(String(fileName || cleanOriginalName));
      const requestedCategory = validCategories.includes(category) ? (category as FreightAttachmentCategory) : undefined;
      const safeCat: FreightAttachmentCategory =
        requestedCategory === 'COMPROVANTE_VIDEOCHAMADA'
          ? 'COMPROVANTE_VIDEOCHAMADA'
          : req.body?.autoClassify === true && autoDetectedDoc
          ? autoDetectedDoc
          : requestedCategory && requestedCategory !== 'OUTRO'
          ? requestedCategory
          : autoDetectedDoc || requestedCategory || 'OUTRO';

      if (safeCat === 'COMPROVANTE_VIDEOCHAMADA' && !validation.mimeType.startsWith('image/')) {
        res.status(400).json({
          error:
            'A Foto de Comprovação da Videochamada deve ser uma imagem válida (PNG, JPEG ou WebP).',
          code: 'INVALID_VIDEOCALL_IMAGE_FORMAT',
        });
        return;
      }

      ensureDirectories();
      const storageName = `fdoc-${freight.id}-${crypto.randomUUID()}.${validation.extension}`;
      const diskPath = path.join(FREIGHT_ATTACHMENTS_DIR, storageName);
      try {
        fs.writeFileSync(diskPath, fileBuf);
        const stat = fs.statSync(diskPath);
        if (!stat.isFile() || stat.size !== fileBuf.length) {
          res.status(500).json({
            error: 'Falha ao confirmar a integridade do armazenamento do arquivo no servidor.',
            code: 'STORAGE_VERIFICATION_FAILED',
          });
          return;
        }
      } catch {
        res.status(500).json({
          error: 'Erro ao gravar arquivo no armazenamento do servidor.',
          code: 'STORAGE_WRITE_ERROR',
        });
        return;
      }
      void persistSystemAssetToNeon({
        id: storageName,
        slot: 'freightAttachment',
        mimeType: validation.mimeType || 'application/octet-stream',
        dataBase64: fileBuf.toString('base64'),
      });

      const sp = formatSaoPauloDateTime();
      const sizeKb = Math.max(1, Math.round(fileBuf.length / 1024));
      const initiallyVerified =
        req.body?.conferido === true || safeCat === 'COMPROVANTE_VIDEOCHAMADA';
      const defaultCategoryLabel =
        safeCat === 'CTE'
          ? 'CT-e'
          : safeCat === 'MDFE'
          ? 'MDF-e'
          : safeCat === 'RPA'
          ? 'RPA'
          : safeCat === 'COMPROVANTE_VIDEOCHAMADA'
          ? 'Foto de Comprovação da Videochamada'
          : safeCat;
      const attachment: UnifiedFreightAttachment = {
        id: `fatt-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        freightId: freight.id,
        category: safeCat,
        label: String(label || defaultCategoryLabel).trim().slice(0, 80),
        fileName: cleanOriginalName,
        storageName,
        mimeType: validation.mimeType,
        sizeBytes: fileBuf.length,
        sizeLabel: sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`,
        conferido: initiallyVerified,
        conferidoPorId: initiallyVerified ? user.id : undefined,
        conferidoPorNome: initiallyVerified ? user.name : undefined,
        conferidoEmFormatado: initiallyVerified ? sp.formatted : undefined,
        uploadedById: user.id,
        uploadedByName: user.name,
        uploadedAtIso: sp.iso,
        uploadedAtFormatted: sp.formatted,
      };

      const sub = getOrCreateSubDoc(freight.id);
      sub.anexos.unshift(attachment);
      if (isDeliveryProofAttachment(attachment) && initiallyVerified) {
        freight.comprovanteEntregaConferido = true;
        freight.comprovanteEntregaAnexoId = attachment.id;
      }
      if (safeCat === 'COMPROVANTE_VIDEOCHAMADA') {
        freight.checklistFechamento.videochamadaComprovanteAnexoId = attachment.id;
        freight.checklistFechamento.videochamadaComprovanteNome = attachment.fileName;
        freight.checklistFechamento.videochamadaComprovanteEnviadoEm = sp.formatted;
        freight.checklistFechamento.videochamadaComprovanteEnviadoPorNome = user.name;
        freight.checklistFechamento.videochamadaRealizada = true;
        freight.checklistFechamento.videochamadaRealizadaPorId = user.id;
        freight.checklistFechamento.videochamadaRealizadaPorNome = user.name;
        freight.checklistFechamento.videochamadaRealizadaEmIso = sp.iso;
        freight.checklistFechamento.videochamadaRealizadaEmFormatado = sp.formatted;
      }

      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;

      const actorSector =
        freight.monitoramentoResponsavelId === user.id
          ? 'Monitoramento'
          : canAccessExpedicaoFreights(user)
          ? 'Expedição'
          : 'Comercial';

      if (safeCat === 'COMPROVANTE_VIDEOCHAMADA') {
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector,
          eventType: 'INCLUSAO_FOTO_VIDEOCHAMADA',
          summary: `Foto de Comprovação da Videochamada anexada e confirmada no servidor (${attachment.fileName}, ${attachment.sizeLabel}) por ${user.name} em ${sp.formatted}.`,
        });
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'INCLUSAO_FOTO_VIDEOCHAMADA',
          `Anexou Foto de Comprovação da Videochamada (${attachment.fileName}) no frete ${freight.protocol}.`,
          req.ip
        );
      } else {
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector,
          eventType: 'UPLOAD_ANEXO',
          summary: `Anexo adicionado (${attachment.label}: ${attachment.fileName}, ${attachment.sizeLabel}) — ${initiallyVerified ? 'conferido e validado.' : 'aguardando conferência.'}`,
        });
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'UPLOAD_ANEXO',
          `Anexou documento ${attachment.label} (${attachment.fileName}) no frete ${freight.protocol}${initiallyVerified ? ` e marcou como CONFERIDO no envio (${sp.formatted})` : ' (aguardando conferência)'}.`,
          req.ip
        );
      }

      persistFreightAndSubDoc(freight, sub);
      const payload = {
        ok: true,
        attachment,
        autoDetectedCategory: autoDetectedDoc,
        freight: sanitizeFreightForUser(freight, user),
        anexos: sub.anexos,
        historico: sub.historico,
      };
      storeIdempotentResponse(idemKey, 201, payload);
      res.status(201).json(payload);
    }
  );

  // Verify (conferir) or manually reclassify attachment by Expedição, Monitoramento or Gestão
  app.post(
    '/api/meus-fretes/:freightId/attachments/:attId/verify',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const attId = String(req.params.attId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      const isAdminOrDirector =
        user.accessLevel === 'ADMINISTRADOR' || user.accessLevel === 'DIRETORIA';
      const isAssignedOperator =
        freight.expedicaoResponsavelId === user.id ||
        freight.monitoramentoResponsavelId === user.id ||
        freight.comercialResponsavelId === user.id;
      const hasOperationalPerm =
        isAdminOrDirector ||
        isLogisticsManager(user) ||
        canAccessExpedicaoFreights(user) ||
        canAccessMonitoramentoFreights(user) ||
        canOperateMonitoring(user) ||
        canAccessFinanceiroFreights(user);
      const hasScopeAccess =
        isAdminOrDirector || isLogisticsManager(user) || isAssignedOperator || canViewFreightTeam(user);

      if (!hasOperationalPerm || !hasScopeAccess) {
        res.status(403).json({
          error:
            'Apenas o responsável da Expedição, do Monitoramento ou a Gestão pode atestar a conferência de documentos.',
          code: 'FORBIDDEN_VERIFY_ATTACHMENT',
        });
        return;
      }

      const sub = getOrCreateSubDoc(freight.id);
      const att = sub.anexos.find((a) => a.id === attId);
      if (!att) {
        res.status(404).json({ error: 'Anexo não encontrado.' });
        return;
      }

      const sp = formatSaoPauloDateTime();
      const validCategories: FreightAttachmentCategory[] = [
        'COMERCIAL',
        'CTE',
        'MDFE',
        'RPA',
        'COMPROVANTE_VIDEOCHAMADA',
        'COMPROVANTE_ENTREGA',
        'COMPROVANTE_PAGAMENTO',
        'ORDEM_CARREGAMENTO',
        'DOC_MOTORISTA_CNH_RG',
        'DOC_MOTORISTA_ANTT',
        'DOC_VEICULO_CRLV',
        'DOC_MOTORISTA_RESIDENCIA',
        'OUTRO',
      ];
      const requestedNewCategory =
        req.body?.category && validCategories.includes(req.body.category)
          ? (req.body.category as FreightAttachmentCategory)
          : undefined;
      const prevCategory = att.category;
      const categoryChanged = Boolean(requestedNewCategory && requestedNewCategory !== prevCategory);

      if (requestedNewCategory) {
        att.category = requestedNewCategory;
        if (req.body?.label) {
          att.label = String(req.body.label).trim().slice(0, 80);
        } else if (requestedNewCategory === 'CTE') {
          att.label = 'CT-e';
        } else if (requestedNewCategory === 'MDFE') {
          att.label = 'MDF-e';
        } else if (requestedNewCategory === 'RPA') {
          att.label = 'RPA';
        } else if (requestedNewCategory === 'COMPROVANTE_VIDEOCHAMADA') {
          att.label = 'Foto de Comprovação da Videochamada';
        }
      }

      const isOnlyCategoryReclassification =
        categoryChanged && req.body?.conferido === undefined;

      if (!isOnlyCategoryReclassification) {
        const nextVerified = req.body?.conferido === undefined ? true : Boolean(req.body.conferido);
        if (req.body?.markAsDeliveryProof === true && att.category === 'OUTRO') {
          att.category = 'COMPROVANTE_ENTREGA';
        }
        att.conferido = nextVerified;
        if (nextVerified) {
          att.conferidoPorId = user.id;
          att.conferidoPorNome = user.name;
          att.conferidoEmFormatado = sp.formatted;
        } else {
          att.conferidoPorId = undefined;
          att.conferidoPorNome = undefined;
          att.conferidoEmFormatado = undefined;
        }

        if (isDeliveryProofAttachment(att) || req.body?.markAsDeliveryProof === true) {
          freight.comprovanteEntregaConferido = nextVerified;
          freight.comprovanteEntregaAnexoId = att.id;
        }
      }

      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;

      if (categoryChanged) {
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector:
            freight.monitoramentoResponsavelId === user.id ? 'Monitoramento' : 'Expedição',
          eventType: 'RECLASSIFICACAO_ANEXO',
          summary: `Classificação do documento "${att.fileName}" alterada manualmente de ${prevCategory} para ${att.category} (${att.label}) por ${user.name}.`,
        });
      }

      if (!isOnlyCategoryReclassification) {
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector:
            freight.monitoramentoResponsavelId === user.id ? 'Monitoramento' : 'Expedição',
          eventType: 'CONFERENCIA_ANEXO',
          summary: `Documento "${att.fileName}" (${att.label}) marcado como ${att.conferido ? 'VALIDADO / CONFERIDO' : 'PENDENTE DE VALIDAÇÃO'} por ${user.name}.`,
        });
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          att.conferido ? 'CONFERENCIA_ANEXO' : 'CONFERENCIA_ANEXO_DESFEITA',
          `Documento ${att.label} (${att.fileName}) do frete ${freight.protocol} marcado como ${att.conferido ? 'CONFERIDO' : 'PENDENTE DE CONFERÊNCIA'}${att.uploadedById === user.id ? ' pela mesma pessoa que o anexou' : ` (anexado por ${att.uploadedByName || 'outro usuário'})`}.`,
          req.ip
        );
      }

      persistFreightAndSubDoc(freight, sub);
      res.json({
        ok: true,
        attachment: att,
        freight: sanitizeFreightForUser(freight, user),
        anexos: sub.anexos,
        historico: sub.historico,
      });
    }
  );

  // Protected download endpoint
  app.get(
    [
      '/api/meus-fretes/:freightId/attachments/:attId/file',
      '/api/meus-fretes/:freightId/attachments/:attId/download',
    ],
    requireApprovedSession,
    async (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const attId = String(req.params.attId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      const isSharedUnclaimed =
        freight.expedicaoResponsavelId === null &&
        freight.comercialResponsavelId !== user.id &&
        freight.monitoramentoResponsavelId !== user.id &&
        !canViewFreightTeam(user);
      if (!canUserAccessFreightRecord(freight, user) || isSharedUnclaimed) {
        res.status(403).json({
          error: 'Acesso negado: você não possui autorização para baixar documentos deste frete.',
          code: 'FORBIDDEN_DOCUMENT_DOWNLOAD',
        });
        return;
      }

      const sub = loadSubDoc(freight.id);
      const att = sub?.anexos.find((a) => a.id === attId);
      if (!att) {
        res.status(404).json({ error: 'Anexo não encontrado.' });
        return;
      }

      const safeFile = path.basename(att.storageName);
      const diskPath = path.join(FREIGHT_ATTACHMENTS_DIR, safeFile);
      if (!fs.existsSync(diskPath)) {
        const neonAsset = await getSystemAssetFromNeon(safeFile);
        if (neonAsset && neonAsset.buffer) {
          try {
            ensureDirectories();
            fs.writeFileSync(diskPath, neonAsset.buffer);
          } catch {}
          res.setHeader('Content-Type', att.mimeType || neonAsset.mimeType);
          res.setHeader(
            'Content-Disposition',
            `inline; filename="${encodeURIComponent(att.fileName)}"`
          );
          res.setHeader('Cache-Control', 'private, no-store');
          res.send(neonAsset.buffer);
          return;
        }
        res.status(404).json({ error: 'Arquivo físico não encontrado no armazenamento do servidor.' });
        return;
      }

      res.setHeader('Content-Type', att.mimeType);
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${encodeURIComponent(att.fileName)}"`
      );
      res.setHeader('Cache-Control', 'private, no-store');
      fs.createReadStream(diskPath).pipe(res);
    }
  );

  // Delete single attachment (Requirement 4)
  app.delete(
    '/api/meus-fretes/:freightId/attachments/:attId',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const attId = String(req.params.attId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      const isAssignedOrManager =
        freight.comercialResponsavelId === user.id ||
        freight.expedicaoResponsavelId === user.id ||
        freight.monitoramentoResponsavelId === user.id ||
        user.accessLevel === 'ADMINISTRADOR' ||
        user.accessLevel === 'DIRETORIA' ||
        canViewFreightTeam(user);

      if (!isAssignedOrManager) {
        res.status(403).json({
          error: 'Permissão negada para remover anexos deste frete.',
          code: 'FORBIDDEN_DELETE_ATTACHMENT',
        });
        return;
      }

      const sub = getOrCreateSubDoc(freight.id);
      const attIdx = sub.anexos.findIndex((a) => a.id === attId);
      if (attIdx === -1) {
        res.status(404).json({ error: 'Anexo não encontrado.' });
        return;
      }

      const att = sub.anexos[attIdx];
      try {
        const diskPath = path.join(FREIGHT_ATTACHMENTS_DIR, path.basename(att.storageName));
        if (fs.existsSync(diskPath)) fs.unlinkSync(diskPath);
      } catch {
        // ignore disk error
      }

      sub.anexos.splice(attIdx, 1);
      const sp = formatSaoPauloDateTime();
      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;

      if (att.category === 'COMPROVANTE_VIDEOCHAMADA') {
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: user.department || 'Expedição',
          eventType: 'REMOCAO_FOTO_VIDEOCHAMADA',
          summary: `Foto de Comprovação da Videochamada "${att.fileName}" removida por ${user.name} em ${sp.formatted}.`,
        });
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'REMOCAO_FOTO_VIDEOCHAMADA',
          `Removeu Foto de Comprovação da Videochamada (${att.fileName}) do frete ${freight.protocol}.`,
          req.ip
        );
      } else {
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: user.department || 'Operacional',
          eventType: 'EXCLUSAO_ANEXO',
          summary: `Documento "${att.fileName}" (${att.label}) excluído por ${user.name}.`,
        });
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'EXCLUSAO_ANEXO',
          `Excluiu documento ${att.label} (${att.fileName}) do frete ${freight.protocol}.`,
          req.ip
        );
      }

      persistFreightAndSubDoc(freight, sub);
      res.json({
        ok: true,
        freight: sanitizeFreightForUser(freight, user),
        anexos: sub.anexos,
        historico: sub.historico,
      });
    }
  );

  // Bulk delete all attachments (Requirement 4: requires confirmation and permission)
  app.delete(
    '/api/meus-fretes/:freightId/attachments',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      const isAuthorized =
        user.accessLevel === 'ADMINISTRADOR' ||
        user.accessLevel === 'DIRETORIA' ||
        freight.comercialResponsavelId === user.id ||
        freight.expedicaoResponsavelId === user.id;

      if (!isAuthorized) {
        res.status(403).json({
          error: 'Permissão negada para excluir todos os documentos salvos.',
          code: 'FORBIDDEN_BULK_DELETE_ATTACHMENTS',
        });
        return;
      }

      const sub = getOrCreateSubDoc(freight.id);
      const count = sub.anexos.length;

      for (const att of sub.anexos) {
        try {
          const diskPath = path.join(FREIGHT_ATTACHMENTS_DIR, path.basename(att.storageName));
          if (fs.existsSync(diskPath)) fs.unlinkSync(diskPath);
        } catch {}
      }

      sub.anexos = [];
      const sp = formatSaoPauloDateTime();
      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;

      appendHistoryEntry(sub, {
        actorId: user.id,
        actorName: user.name,
        actorSector: user.department || 'Operacional',
        eventType: 'EXCLUSAO_TODOS_ANEXOS',
        summary: `Todos os ${count} documentos salvos foram excluídos por ${user.name}.`,
      });

      persistFreightAndSubDoc(freight, sub);
      res.json({
        ok: true,
        freight: sanitizeFreightForUser(freight, user),
        anexos: [],
        historico: sub.historico,
      });
    }
  );

  app.delete(
    '/api/meus-fretes/:freightId',
    requireApprovedSession,
    async (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      // A Expedição não exclui fretes: devolve ao Comercial (salvo Administrador, Diretoria ou gerente)
      const isPureExpedicao =
        user.accessProfile === 'EXPEDICAO' &&
        user.accessLevel !== 'ADMINISTRADOR' &&
        user.accessLevel !== 'DIRETORIA' &&
        !isLogisticsManager(user);
      if (isPureExpedicao) {
        res.status(403).json({
          error: 'A Expedição não exclui fretes. Devolva o frete ao Comercial para que ele exclua.',
          code: 'EXPEDICAO_CANNOT_DELETE',
        });
        return;
      }
      const canDeleteFreight =
        canUserAccessFreightRecord(freight, user) &&
        (user.accessLevel === 'ADMINISTRADOR' ||
          user.accessLevel === 'DIRETORIA' ||
          isLogisticsManager(user) ||
          freight.autorId === user.id ||
          freight.comercialResponsavelId === user.id ||
          freight.expedicaoResponsavelId === user.id ||
          canAccessComercialFreights(user) ||
          canAccessExpedicaoFreights(user) ||
          canOperateMonitoring(user) ||
          canAccessFinanceiroFreights(user));

      if (!canDeleteFreight) {
        res.status(403).json({
          error: 'Permissão negada para excluir este frete.',
          code: 'FORBIDDEN_DELETE_FREIGHT',
        });
        return;
      }

      const confirmPassword = String(req.body?.confirmPassword || '');
      if (!confirmPassword) {
        res.status(400).json({
          error: 'Informe a senha de autorização para confirmar a exclusão deste frete.',
          code: 'PASSWORD_REQUIRED',
        });
        return;
      }
      // Limite de tentativas: impede adivinhar a senha de exclusão por tentativa e erro
      const attempts = deletePasswordFailures.get(user.id);
      if (attempts && attempts.count >= 8 && Date.now() - attempts.since < 15 * 60_000) {
        res.status(429).json({ error: 'Muitas tentativas de senha erradas. Aguarde 15 minutos.', code: 'TOO_MANY_ATTEMPTS' });
        return;
      }
      // Senha padrão da empresa (se o Administrador definiu); senão, a senha de login da pessoa
      const defaultCheck = req.app?.locals?.verifyFreightDeletePassword;
      const defaultResult = typeof defaultCheck === 'function' ? defaultCheck(confirmPassword) : null;
      const verifyFn = req.app?.locals?.verifyUserPassword;
      const authorized =
        defaultResult === null
          ? typeof verifyFn === 'function' && (await verifyFn(user.id, confirmPassword))
          : defaultResult === true;
      if (!authorized) {
        const prev = deletePasswordFailures.get(user.id);
        deletePasswordFailures.set(user.id, prev && Date.now() - prev.since < 15 * 60_000 ? { since: prev.since, count: prev.count + 1 } : { since: Date.now(), count: 1 });
        res.status(403).json({
          error:
            defaultResult === null
              ? 'Senha incorreta. Exclusão do frete não autorizada.'
              : 'Senha de autorização incorreta. Use a senha padrão de exclusão definida pela Administração.',
          code: 'INVALID_PASSWORD',
        });
        return;
      }

      const sub = getOrCreateSubDoc(freight.id);
      for (const att of sub.anexos) {
        try {
          const diskPath = path.join(FREIGHT_ATTACHMENTS_DIR, path.basename(att.storageName));
          if (fs.existsSync(diskPath)) fs.unlinkSync(diskPath);
        } catch {}
      }

      freightsIndex.delete(freight.id);
      if (freight.protocol) {
        const key = freight.protocol.trim().toUpperCase();
        if (protocolToFreightIdIndex.get(key) === freight.id) {
          protocolToFreightIdIndex.delete(key);
        }
      }
      freightSubDocs.delete(freight.id);
      void deleteDocumentRowFromNeon('freight_sub', freight.id);

      const docPaths = resolveShardedDocPaths(FREIGHTS_STORE_DIR, freight.id);
      for (const p of [
        docPaths.docPath,
        docPaths.subDocPath,
        docPaths.legacyFlatDocPath,
        docPaths.legacyFlatSubDocPath,
      ]) {
        try {
          if (p && fs.existsSync(p)) fs.unlinkSync(p);
        } catch {}
      }

      ctx.setServerNotifications(ctx.getServerNotifications().filter((n) => n.targetId !== freight.id));
      unlinkFreightFromLogisticsHub(freight.id);
      for (const listener of freightDeleteListeners) {
        try {
          listener(freight.id);
        } catch {}
      }

      saveNotifications();
      void deleteFreightFromNeon(freight.id);

      appendServerAuditLog(
        user.id,
        user.name,
        user.accessLevel,
        'EXCLUSAO_FRETE',
        `Excluiu o frete ${freight.protocol} (${freight.cliente} • ${freight.origemCidadeUf} -> ${freight.destinoCidadeUf}).`,
        req.ip
      );

      res.json({
        ok: true,
        deletedId: freight.id,
        protocol: freight.protocol,
      });
    }
  );

  // --------------------------------------------------------------------------
  // 14. TRANSFER RESPONSIBILITY (COMERCIAL, EXPEDIÇÃO OR MONITORAMENTO)
  // --------------------------------------------------------------------------
  app.post(
    '/api/meus-fretes/:freightId/transfer',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      const canTransfer =
        user.accessLevel === 'ADMINISTRADOR' ||
        user.accessLevel === 'DIRETORIA' ||
        hasPagePermission(user, 'fretes_transferir') ||
        canViewFreightTeam(user);

      if (!canTransfer || !canUserAccessFreightRecord(freight, user)) {
        res.status(403).json({
          error:
            'Permissão negada: sua conta não possui autorização para transferir responsabilidade de fretes.',
          code: 'FORBIDDEN_TRANSFER',
        });
        return;
      }

      const { sector, newResponsibleId, reason, baseRevision } = req.body || {};
      if (typeof baseRevision === 'number' && baseRevision !== freight.revision) {
        res.status(409).json({
          error: 'Conflito de revisão detectado. Recarregue os dados do frete.',
          code: 'REVISION_CONFLICT',
        });
        return;
      }

      const cleanReason = String(reason || '').trim();
      if (cleanReason.length < 5) {
        res.status(400).json({
          error: 'Informe o motivo da transferência de responsabilidade (mínimo 5 caracteres).',
          code: 'MISSING_TRANSFER_REASON',
        });
        return;
      }

      const targetUser = getAllServerUsers().find(
        (u) => u.id === String(newResponsibleId || '') && u.approvalStatus === 'APROVADO' && u.active
      );
      if (!targetUser) {
        res.status(404).json({ error: 'Novo responsável não encontrado ou conta inativa.' });
        return;
      }

      const sp = formatSaoPauloDateTime();
      const sub = getOrCreateSubDoc(freight.id);
      const targetSector = String(sector || 'EXPEDICAO').toUpperCase();

      if (targetSector === 'COMERCIAL') {
        if (!canAccessComercialFreights(targetUser) || targetUser.accessLevel === 'ADMINISTRADOR') {
          res.status(400).json({
            error: 'O funcionário selecionado não possui permissão para o módulo Comercial.',
          });
          return;
        }
        const prevName = freight.comercialResponsavelNome;
        freight.comercialResponsavelId = targetUser.id;
        freight.comercialResponsavelNome = targetUser.name;
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Comercial',
          eventType: 'TRANSFERENCIA',
          summary: `Responsabilidade comercial transferida de ${prevName} para ${targetUser.name}.`,
          reason: cleanReason.slice(0, 300),
          previousResponsibleName: prevName,
          newResponsibleName: targetUser.name,
        });

        pushFreightNotification({
          recipientId: targetUser.id,
          title: `Frete ${freight.protocol} transferido para sua carteira Comercial`,
          subtitle: `Transferido por ${user.name}. Motivo: ${cleanReason}`,
          dotColor: 'blue',
          targetSection: 'fretes_comercial',
          targetId: freight.id,
          dedupeKey: `xfer:com:${freight.id}:${freight.revision}`,
        });
      } else if (targetSector === 'MONITORAMENTO') {
        if (!canOperateMonitoring(targetUser)) {
          res.status(400).json({
            error: 'O funcionário selecionado não possui permissão para o Monitoramento de Fretes.',
          });
          return;
        }
        const prevName = freight.monitoramentoResponsavelNome || 'Não definido';
        freight.monitoramentoResponsavelId = targetUser.id;
        freight.monitoramentoResponsavelNome = targetUser.name;
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Monitoramento',
          eventType: 'TRANSFERENCIA',
          summary: `Responsabilidade de Monitoramento transferida de ${prevName} para ${targetUser.name}. Vínculos Comercial (${freight.comercialResponsavelNome}) e Expedição (${freight.expedicaoResponsavelNome || '—'}) preservados.`,
          reason: cleanReason.slice(0, 300),
          previousResponsibleName: prevName,
          newResponsibleName: targetUser.name,
        });

        pushFreightNotification({
          recipientId: targetUser.id,
          title: `Novo frete para carregar — ${freight.protocol} — ${freight.origemCidadeUf} → ${freight.destinoCidadeUf}`,
          subtitle: `Transferido para seu monitoramento por ${user.name}. Motivo: ${cleanReason}`,
          dotColor: 'blue',
          targetSection: 'fretes_ativos',
          targetId: freight.id,
          dedupeKey: `xfer:mon:${freight.id}:${freight.revision}`,
        });
      } else {
        if (!canAccessExpedicaoFreights(targetUser) || targetUser.accessLevel === 'ADMINISTRADOR') {
          res.status(400).json({
            error: 'O funcionário selecionado não possui permissão para o módulo Expedição.',
          });
          return;
        }
        const prevName = freight.expedicaoResponsavelNome || 'Fila Disponível';
        freight.expedicaoResponsavelId = targetUser.id;
        freight.expedicaoResponsavelNome = targetUser.name;
        if (freight.situacaoOperacional === 'DISPONIVEL_FILA') {
          freight.situacaoOperacional = 'RECEBIDO';
        }
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'TRANSFERENCIA',
          summary: `Responsabilidade operacional (Expedição) transferida de ${prevName} para ${targetUser.name}. Vínculo Comercial (${freight.comercialResponsavelNome}) preservado.`,
          reason: cleanReason.slice(0, 300),
          previousResponsibleName: prevName,
          newResponsibleName: targetUser.name,
        });

        pushFreightNotification({
          recipientId: targetUser.id,
          title: `Frete ${freight.protocol} transferido para sua fila da Expedição`,
          subtitle: `Transferido por ${user.name} (Anterior: ${prevName}). Motivo: ${cleanReason}`,
          dotColor: 'blue',
          targetSection: 'fretes_expedicao',
          targetId: freight.id,
          dedupeKey: `xfer:exp:${freight.id}:${freight.revision}`,
        });
      }

      persistFreightAndSubDoc(freight, sub);
      res.json({
        ok: true,
        freight: sanitizeFreightForUser(freight, user),
        historico: sub.historico,
      });
    }
  );

  // --------------------------------------------------------------------------
  // 15. CANCEL FREIGHT (PRESERVING RECORD FOR FILTER CONSULTATION)
  // --------------------------------------------------------------------------
  app.post(
    '/api/meus-fretes/:freightId/cancel',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      const canCancel =
        user.accessLevel === 'ADMINISTRADOR' ||
        user.accessLevel === 'DIRETORIA' ||
        hasPagePermission(user, 'fretes_cancelar') ||
        (freight.comercialResponsavelId === user.id &&
          ['EM_NEGOCIACAO', 'CONTRATADO'].includes(freight.situacaoComercial));

      if (!canCancel || !canUserAccessFreightRecord(freight, user)) {
        res.status(403).json({
          error: 'Permissão negada para cancelar este frete.',
          code: 'FORBIDDEN_CANCEL',
        });
        return;
      }

      const cleanReason = String(req.body?.reason || '').trim();
      if (cleanReason.length < 5) {
        res.status(400).json({
          error: 'Informe o motivo do cancelamento do frete (mínimo 5 caracteres).',
          code: 'MISSING_CANCEL_REASON',
        });
        return;
      }

      const sp = formatSaoPauloDateTime();
      freight.preCancelComercial = freight.situacaoComercial;
      freight.preCancelOperacional = freight.situacaoOperacional;
      freight.preCancelMonitoramento = freight.situacaoMonitoramento;
      freight.situacaoComercial = 'CANCELADO';
      freight.situacaoOperacional = 'CANCELADO';
      freight.situacaoMonitoramento = 'CANCELADO';
      freight.situacaoFinanceira = 'CANCELADO';
      freight.motivoCancelamento = cleanReason.slice(0, 400);
      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;

      const sub = getOrCreateSubDoc(freight.id);
      appendHistoryEntry(sub, {
        actorId: user.id,
        actorName: user.name,
        actorSector: canAccessExpedicaoFreights(user) ? 'Expedição' : 'Comercial',
        eventType: 'CANCELAMENTO',
        summary: `Frete cancelado por ${user.name}. Registro preservado para auditoria e consulta.`,
        reason: freight.motivoCancelamento,
      });

      persistFreightAndSubDoc(freight, sub);
      if (freight.comercialResponsavelId && freight.comercialResponsavelId !== user.id) {
        pushFreightNotification({
          recipientId: freight.comercialResponsavelId,
          title: `Frete ${freight.protocol} Cancelado`,
          subtitle: `Cancelado por ${user.name}. Motivo: ${freight.motivoCancelamento}`,
          dotColor: 'red',
          targetSection: 'fretes_comercial',
          targetId: freight.id,
          dedupeKey: `cancel:${freight.id}:com`,
        });
      }
      if (freight.expedicaoResponsavelId && freight.expedicaoResponsavelId !== user.id) {
        pushFreightNotification({
          recipientId: freight.expedicaoResponsavelId,
          title: `Frete ${freight.protocol} Cancelado`,
          subtitle: `Cancelado por ${user.name}. Motivo: ${freight.motivoCancelamento}`,
          dotColor: 'red',
          targetSection: 'fretes_expedicao',
          targetId: freight.id,
          dedupeKey: `cancel:${freight.id}:exp`,
        });
      }
      if (freight.monitoramentoResponsavelId && freight.monitoramentoResponsavelId !== user.id) {
        pushFreightNotification({
          recipientId: freight.monitoramentoResponsavelId,
          title: `Frete ${freight.protocol} Cancelado`,
          subtitle: `Cancelado por ${user.name}. Motivo: ${freight.motivoCancelamento}`,
          dotColor: 'red',
          targetSection: 'fretes_ativos',
          targetId: freight.id,
          dedupeKey: `cancel:${freight.id}:mon`,
        });
      }

      res.json({
        ok: true,
        freight: sanitizeFreightForUser(freight, user),
        historico: sub.historico,
      });
    }
  );

  // --------------------------------------------------------------------------
  // 15B. REACTIVATE FREIGHT (Requirement 5)
  // --------------------------------------------------------------------------
  app.post(
    '/api/meus-fretes/:freightId/reactivate',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      const canReactivate =
        user.accessLevel === 'ADMINISTRADOR' ||
        user.accessLevel === 'DIRETORIA' ||
        hasPagePermission(user, 'fretes_cancelar') ||
        canViewFreightTeam(user);

      if (!canReactivate) {
        res.status(403).json({
          error: 'Permissão negada: sua conta não possui autorização para reativar fretes.',
          code: 'FORBIDDEN_REACTIVATE',
        });
        return;
      }

      if (freight.situacaoOperacional !== 'CANCELADO' && freight.situacaoComercial !== 'CANCELADO') {
        res.status(400).json({ error: 'Este frete não está cancelado.' });
        return;
      }

      const cleanReason = String(req.body?.reason || '').trim();
      if (cleanReason.length < 5) {
        res.status(400).json({
          error: 'Informe a justificativa da reativação do frete (mínimo 5 caracteres).',
          code: 'MISSING_REACTIVATION_REASON',
        });
        return;
      }

      const sp = formatSaoPauloDateTime();
      const targetOperacional = (req.body?.targetStage as OperationalFreightStatus) || freight.preCancelOperacional || 'EM_PREPARACAO';
      const targetComercial = freight.preCancelComercial || (targetOperacional === 'LIBERADO_MONITORAMENTO' ? 'EM_MONITORAMENTO' : 'AGUARDANDO_EXPEDICAO');
      const targetMonitoramento = freight.preCancelMonitoramento || (targetOperacional === 'LIBERADO_MONITORAMENTO' ? 'NOVO_PARA_CARREGAR' : 'NAO_LIBERADO');

      freight.situacaoComercial = targetComercial;
      freight.situacaoOperacional = targetOperacional;
      freight.situacaoMonitoramento = targetMonitoramento;
      freight.situacaoFinanceira = 'PENDENTE';
      freight.motivoCancelamento = undefined;
      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;

      const sub = getOrCreateSubDoc(freight.id);
      appendHistoryEntry(sub, {
        actorId: user.id,
        actorName: user.name,
        actorSector: user.department || 'Gestão',
        eventType: 'REATIVACAO_FRETE',
        summary: `Frete reativado por ${user.name}. Motivo: ${cleanReason}. Etapa restabelecida: ${targetOperacional}.`,
      });

      persistFreightAndSubDoc(freight, sub);

      // Notify Commercial and Expedição
      if (freight.comercialResponsavelId && freight.comercialResponsavelId !== user.id) {
        pushFreightNotification({
          recipientId: freight.comercialResponsavelId,
          title: `Frete ${freight.protocol} Reativado`,
          subtitle: `Reativado por ${user.name}. Etapa: ${targetOperacional}`,
          dotColor: 'blue',
          targetSection: 'fretes_comercial',
          targetId: freight.id,
          dedupeKey: `reactivate:${freight.id}:com`,
        });
      }
      if (freight.expedicaoResponsavelId && freight.expedicaoResponsavelId !== user.id) {
        pushFreightNotification({
          recipientId: freight.expedicaoResponsavelId,
          title: `Frete ${freight.protocol} Reativado na Expedição`,
          subtitle: `Reativado por ${user.name}. Motivo: ${cleanReason}`,
          dotColor: 'blue',
          targetSection: 'fretes_expedicao',
          targetId: freight.id,
          dedupeKey: `reactivate:${freight.id}:exp`,
        });
      }

      res.json({
        ok: true,
        freight: sanitizeFreightForUser(freight, user),
        historico: sub.historico,
      });
    }
  );

}
