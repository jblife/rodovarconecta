// Catálogo de documentos da empresa no servidor (antes ficava só no navegador de cada pessoa).
// Todos veem a mesma lista; só Administrador e Diretoria adicionam, atualizam ou removem.
import type { Express } from 'express';
import type { RouteContext } from './routeContext.ts';
import type { AuthenticatedRequest } from '../serverTypes.ts';
import type { CorporateDocument, Department } from '../../types/index.ts';
import { INITIAL_DOCUMENTS } from '../../data/initialData.ts';
import {
  canUseNeonDatabase,
  loadDocumentRowsPageFromNeon,
  persistDocumentRowToNeon,
} from '../../../neon.ts';
import crypto from 'crypto';
import { canPublishCorporateDocuments } from '../../lib/permissions.ts';

const COLLECTION = 'corporate_document';

type StoredDocument = CorporateDocument & {
  createdAtIso?: string;
  updatedAtIso?: string;
  updatedByName?: string;
  removedAtIso?: string;
  removedByName?: string;
};

export function canManageCorporateDocuments(user: Record<string, any> | undefined): boolean {
  return canPublishCorporateDocuments(user as any);
}

const ALLOWED_TYPES = new Set(['PDF', 'DOCX', 'XLSX', 'DOC', 'XLS']);

function cleanText(v: unknown, max: number): string {
  return String(v ?? '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, max);
}

function sanitizeDocInput(body: any, previous?: StoredDocument): Partial<StoredDocument> {
  const out: Partial<StoredDocument> = {};
  if (body.title !== undefined) out.title = cleanText(body.title, 160);
  if (body.category !== undefined) out.category = cleanText(body.category, 80) as CorporateDocument['category'];
  if (body.version !== undefined) out.version = cleanText(body.version, 20) || previous?.version || 'v1.0';
  if (body.author !== undefined) out.author = cleanText(body.author, 120);
  if (body.size !== undefined) out.size = cleanText(body.size, 20);
  if (body.fileType !== undefined) {
    const t = cleanText(body.fileType, 8).toUpperCase();
    out.fileType = ALLOWED_TYPES.has(t) ? t : 'PDF';
  }
  if (body.description !== undefined) out.description = cleanText(body.description, 1200);
  if (body.contentPreview !== undefined) out.contentPreview = String(body.contentPreview ?? '').slice(0, 20000);
  if (body.allowedDepartments !== undefined) {
    out.allowedDepartments = Array.isArray(body.allowedDepartments)
      ? (body.allowedDepartments.map((d: unknown) => cleanText(d, 60)).filter(Boolean) as Department[])
      : 'Todos';
  }
  if (body.pdfUrl !== undefined) {
    const url = String(body.pdfUrl || '');
    out.pdfUrl = url.startsWith('/uploads/documents/') ? url : undefined;
  }
  if (body.attachments !== undefined && Array.isArray(body.attachments)) {
    out.attachments = body.attachments
      .filter((a: any) => a && String(a.url || '').startsWith('/uploads/documents/'))
      .slice(0, 10)
      .map((a: any) => ({
        id: cleanText(a.id, 80),
        name: cleanText(a.name, 160),
        size: cleanText(a.size, 20),
        fileType: cleanText(a.fileType, 8),
        url: String(a.url),
      }));
  }
  return out;
}

export function registerCorporateDocumentsRoutes(app: Express, ctx: RouteContext): void {
  const { appendAuditLog, dbState, requireApprovedSession, saveDatabaseAsync } = ctx;
  const db = dbState as any;
  if (!Array.isArray(db.corporateDocuments)) db.corporateDocuments = [];
  const store = (): StoredDocument[] => db.corporateDocuments as StoredDocument[];

  // Primeira execução: importa a biblioteca atual (ou recupera do banco, se houver)
  void (async () => {
    if (store().length > 0 || db.corporateDocumentsSeeded) return;
    let restored = 0;
    if (canUseNeonDatabase()) {
      let after = '';
      for (;;) {
        const page = await loadDocumentRowsPageFromNeon(COLLECTION, after, 500).catch(() => []);
        if (page.length === 0) break;
        for (const row of page) {
          const doc = row.payload as StoredDocument;
          if (doc?.id) {
            store().push(doc);
            restored++;
          }
        }
        after = page[page.length - 1].id;
      }
    }
    if (restored === 0) {
      const nowIso = new Date().toISOString();
      for (const d of INITIAL_DOCUMENTS) {
        const doc: StoredDocument = { ...(d as CorporateDocument), createdAtIso: nowIso, updatedAtIso: nowIso };
        store().push(doc);
        void persistDocumentRowToNeon(COLLECTION, doc.id, doc);
      }
    }
    db.corporateDocumentsSeeded = true;
    await saveDatabaseAsync(dbState);
  })();

  const visibleFor = (user: any) =>
    store().filter(
      (d) =>
        !d.removedAtIso &&
        (canManageCorporateDocuments(user) ||
          d.allowedDepartments === 'Todos' ||
          !Array.isArray(d.allowedDepartments) ||
          d.allowedDepartments.includes(user.department))
    );

  const persist = async (doc: StoredDocument) => {
    void persistDocumentRowToNeon(COLLECTION, doc.id, doc);
    await saveDatabaseAsync(dbState);
  };

  // Lista para o usuário logado
  app.get('/api/documentos', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = req.sessionUser!;
    res.json({ ok: true, canManage: canManageCorporateDocuments(user), documents: visibleFor(user) });
  });

  // Adicionar documento
  app.post('/api/documentos', requireApprovedSession, async (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser!;
    if (!canManageCorporateDocuments(user)) {
      res.status(403).json({ error: 'Somente Administrador, Diretoria, Gerência, RH, Financeiro ou Monitoramento podem adicionar documentos da empresa.' });
      return;
    }
    const input = sanitizeDocInput(req.body || {});
    if (!input.title || input.title.length < 3) {
      res.status(400).json({ error: 'Informe o título do documento (mínimo 3 caracteres).' });
      return;
    }
    const nowIso = new Date().toISOString();
    const doc: StoredDocument = {
      id: `doc-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      title: input.title,
      category: input.category || ('Políticas da Empresa' as CorporateDocument['category']),
      version: input.version || 'v1.0',
      updatedAt: new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Bahia' }),
      author: input.author || user.department || user.name,
      size: input.size || '—',
      fileType: input.fileType || 'PDF',
      allowedDepartments: input.allowedDepartments || 'Todos',
      description: input.description || '',
      contentPreview: input.contentPreview || '',
      pdfUrl: input.pdfUrl,
      attachments: input.attachments || [],
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
      updatedByName: user.name,
    };
    store().unshift(doc);
    appendAuditLog(user.id, user.name, user.accessLevel, 'INCLUSAO_DOCUMENTO_EMPRESA', `Adicionou o documento "${doc.title}" (${doc.version}).`, req.ip);
    await persist(doc);
    res.status(201).json({ ok: true, document: doc });
  });

  // Atualizar documento (nova versão, descrição, anexos, departamentos)
  app.put('/api/documentos/:docId', requireApprovedSession, async (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser!;
    if (!canManageCorporateDocuments(user)) {
      res.status(403).json({ error: 'Somente Administrador, Diretoria, Gerência, RH, Financeiro ou Monitoramento podem alterar documentos da empresa.' });
      return;
    }
    const doc = store().find((d) => d.id === String(req.params.docId || '') && !d.removedAtIso);
    if (!doc) {
      res.status(404).json({ error: 'Documento não encontrado.' });
      return;
    }
    const before = doc.version;
    Object.assign(doc, sanitizeDocInput(req.body || {}, doc), {
      updatedAt: new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Bahia' }),
      updatedAtIso: new Date().toISOString(),
      updatedByName: user.name,
    });
    appendAuditLog(
      user.id,
      user.name,
      user.accessLevel,
      'ATUALIZACAO_DOCUMENTO_EMPRESA',
      `Atualizou o documento "${doc.title}"${before !== doc.version ? ` (${before} → ${doc.version})` : ''}.`,
      req.ip
    );
    await persist(doc);
    res.json({ ok: true, document: doc });
  });

  // Remover documento (fica guardado para auditoria, mas some para todos)
  app.delete('/api/documentos/:docId', requireApprovedSession, async (req: AuthenticatedRequest, res) => {
    const user = req.sessionUser!;
    if (!canManageCorporateDocuments(user)) {
      res.status(403).json({ error: 'Somente Administrador, Diretoria, Gerência, RH, Financeiro ou Monitoramento podem remover documentos da empresa.' });
      return;
    }
    const doc = store().find((d) => d.id === String(req.params.docId || '') && !d.removedAtIso);
    if (!doc) {
      res.status(404).json({ error: 'Documento não encontrado.' });
      return;
    }
    doc.removedAtIso = new Date().toISOString();
    doc.removedByName = user.name;
    appendAuditLog(user.id, user.name, user.accessLevel, 'REMOCAO_DOCUMENTO_EMPRESA', `Removeu o documento "${doc.title}" (${doc.version}).`, req.ip);
    await persist(doc);
    res.json({ ok: true });
  });
}
