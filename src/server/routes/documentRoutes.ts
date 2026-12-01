// Rotas extraídas do server.ts (divisão em módulos, nov/2026). Mesma lógica, sem mudança de comportamento.
import type { Express } from 'express';
import type { RouteContext } from './routeContext.ts';
import { flushPendingNeonWrites, persistSystemAssetToNeon } from '../../../neon.ts';
import type { AuthenticatedRequest } from '../serverTypes.ts';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export function registerDocumentUploadRoutes(app: Express, ctx: RouteContext): void {
  const {
    UPLOADS_DIR,
    appendAuditLog,
    dbState,
    requireApprovedSession,
    saveDatabaseAsync,
  } = ctx;


  // --------------------------------------------------------------------------
  // CORPORATE DOCUMENTS ATTACHMENT UPLOAD & VALIDATION (REQUISITO 4)
  // --------------------------------------------------------------------------
  const DOCS_UPLOADS_DIR = path.join(UPLOADS_DIR, 'documents');
  try {
    if (!fs.existsSync(DOCS_UPLOADS_DIR)) {
      fs.mkdirSync(DOCS_UPLOADS_DIR, { recursive: true });
    }
  } catch {}

  const ALLOWED_DOC_EXTS = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx']);

  app.post(
    '/api/documentos/upload-anexos',
    requireApprovedSession,
    async (req: AuthenticatedRequest, res) => {
      const user = req.sessionUser!;
      const { files } = req.body || {};

      if (!Array.isArray(files) || files.length === 0) {
        res.status(400).json({ error: 'Nenhum arquivo enviado para anexo.' });
        return;
      }

      if (files.length > 10) {
        res.status(400).json({ error: 'Limite máximo de 10 arquivos por publicação excedido.' });
        return;
      }

      const attachments: Array<{
        id: string;
        name: string;
        size: string;
        fileType: string;
        url: string;
      }> = [];

      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const rawName = String(f.name || `anexo-${i + 1}`).trim().replace(/[<>:"/\\|?*]/g, '');
        const ext = (rawName.split('.').pop() || '').toLowerCase();

        if (!ALLOWED_DOC_EXTS.has(ext)) {
          res.status(400).json({
            error: `O arquivo "${rawName}" possui formato inválido (.${ext}). Formatos aceitos: .pdf, .doc, .docx, .xls, .xlsx.`,
          });
          return;
        }

        const dataUrl = String(f.dataUrl || '');
        const commaIdx = dataUrl.indexOf(',');
        if (commaIdx < 0) {
          res.status(400).json({ error: `Dados corrompidos no arquivo "${rawName}".` });
          return;
        }

        const base64Data = dataUrl.slice(commaIdx + 1);
        let buffer: Buffer;
        try {
          buffer = Buffer.from(base64Data, 'base64');
        } catch {
          res.status(400).json({ error: `Falha na decodificação do arquivo "${rawName}".` });
          return;
        }

        const MAX_DOC_BYTES = 25 * 1024 * 1024; // 25 MB
        if (buffer.length > MAX_DOC_BYTES) {
          res.status(400).json({
            error: `O arquivo "${rawName}" excede o tamanho máximo permitido de 25 MB.`,
          });
          return;
        }

        const fileId = `doc-att-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
        const fileName = `${fileId}.${ext}`;
        const filePath = path.join(DOCS_UPLOADS_DIR, fileName);
        try {
          fs.mkdirSync(DOCS_UPLOADS_DIR, { recursive: true });
          fs.writeFileSync(filePath, buffer);
        } catch {}
        void persistSystemAssetToNeon({
          id: fileName,
          slot: 'documentAttachment',
          mimeType: ext === 'pdf' ? 'application/pdf' : 'application/octet-stream',
          dataBase64: buffer.toString('base64'),
        });

        const sizeKb = Math.max(1, Math.round(buffer.length / 1024));
        const sizeStr = sizeKb > 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`;

        attachments.push({
          id: fileId,
          name: rawName,
          size: sizeStr,
          fileType: ext.toUpperCase(),
          url: `/uploads/documents/${fileName}`,
        });
      }

      appendAuditLog(
        user.id,
        user.name,
        user.accessLevel,
        'UPLOAD_ANEXOS_DOCUMENTO',
        `Anexou ${attachments.length} arquivo(s) oficial(is) com validação de formato e tamanho no servidor.`,
        req.ip
      );
      await saveDatabaseAsync(dbState);
      await flushPendingNeonWrites();

      res.json({
        ok: true,
        attachments,
      });
    }
  );


}
