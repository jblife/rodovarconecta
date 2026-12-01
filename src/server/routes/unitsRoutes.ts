// Unidades (filiais) da RODOVAR: nome, sigla, CNPJ, IE, endereço, telefone e logo.
// Entram na lista de unidades dos fretes e no cabeçalho da Ordem de Coleta de cada filial.
import crypto from 'node:crypto';
import type { Express } from 'express';
import type { RouteContext } from './routeContext.ts';
import { canUseNeonDatabase, loadDocumentRowsPageFromNeon, persistDocumentRowToNeon } from '../../../neon.ts';

export interface OperationalUnitRecord {
  id: string;
  nome: string; // valor gravado no frete, ex.: "BA - Salvador"
  sigla: string; // ex.: "SSA-BA"
  uf: string;
  cidade: string;
  cnpj: string;
  ie: string;
  endereco: string;
  telefone: string;
  logoDataUrl: string;
  ativo: boolean;
  atualizadoEmIso: string;
  atualizadoPor: string;
}

const COLLECTION = 'operational_unit';

export const DEFAULT_UNITS: OperationalUnitRecord[] = [
  { id: 'unit-ssa', nome: 'BA - Salvador', sigla: 'SSA-BA', uf: 'BA', cidade: 'Salvador', cnpj: '49.908.710/0001-03', ie: '205429099', endereco: 'Travessa Acalanto / Jardim das Margaridas - Salvador - BA', telefone: '(71) 9 9920-2476', logoDataUrl: '', ativo: true, atualizadoEmIso: '', atualizadoPor: 'Sistema' },
  { id: 'unit-gru', nome: 'SP - Guarulhos', sigla: 'GRU-SP', uf: 'SP', cidade: 'Guarulhos', cnpj: '', ie: '', endereco: 'Guarulhos - SP', telefone: '', logoDataUrl: '', ativo: true, atualizadoEmIso: '', atualizadoPor: 'Sistema' },
];

let unitsRef: OperationalUnitRecord[] = DEFAULT_UNITS;
/** true quando o nome é de uma unidade cadastrada e ativa (usado na validação dos fretes). */
export function isKnownUnitName(name: unknown): boolean {
  const n = String(name ?? '').trim().toLowerCase();
  return !!n && unitsRef.some((u) => u.ativo && u.nome.toLowerCase() === n);
}

export const canManageUnits = (u: any) => u?.accessLevel === 'ADMINISTRADOR' || u?.accessLevel === 'DIRETORIA' || u?.accessProfile === 'DIRETORIA';

const clean = (v: unknown, max: number) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, max);

export function sanitizeUnitInput(b: any, prev?: OperationalUnitRecord): Omit<OperationalUnitRecord, 'id' | 'atualizadoEmIso' | 'atualizadoPor'> {
  const uf = clean(b.uf ?? prev?.uf, 2).toUpperCase();
  const cidade = clean(b.cidade ?? prev?.cidade, 80);
  let logo = b.logoDataUrl !== undefined ? String(b.logoDataUrl || '') : prev?.logoDataUrl || '';
  if (logo) {
    const m = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=\r\n]+)$/.exec(logo);
    if (!m) throw new Error('Logo inválida (use PNG ou JPG).');
    if (Buffer.from(m[2], 'base64').length > 1024 * 1024) throw new Error('Logo acima de 1 MB.');
  }
  const nome = clean(b.nome ?? prev?.nome, 80) || (uf && cidade ? `${uf} - ${cidade}` : '');
  return {
    nome,
    sigla: clean(b.sigla ?? prev?.sigla, 12).toUpperCase(),
    uf,
    cidade,
    cnpj: clean(b.cnpj ?? prev?.cnpj, 20),
    ie: clean(b.ie ?? prev?.ie, 20),
    endereco: clean(b.endereco ?? prev?.endereco, 200),
    telefone: clean(b.telefone ?? prev?.telefone, 30),
    logoDataUrl: logo,
    ativo: b.ativo !== undefined ? b.ativo !== false : prev?.ativo ?? true,
  };
}

export function registerUnitsRoutes(app: Express, ctx: RouteContext) {
  const { dbState, requireApprovedSession, saveDatabaseAsync, appendAuditLog } = ctx;
  const db = dbState as any;
  if (!Array.isArray(db.operationalUnits) || db.operationalUnits.length === 0) db.operationalUnits = structuredClone(DEFAULT_UNITS);
  const store = (): OperationalUnitRecord[] => db.operationalUnits;
  unitsRef = db.operationalUnits;

  void (async () => {
    if (!canUseNeonDatabase()) return;
    const rows = await loadDocumentRowsPageFromNeon(COLLECTION, '', 200).catch(() => []);
    for (const row of rows) {
      const u = row.payload as OperationalUnitRecord & { removida?: boolean };
      if (!u?.id) continue;
      const idx = store().findIndex((x) => x.id === u.id);
      if (u.removida) {
        if (idx >= 0) store().splice(idx, 1);
      } else if (idx >= 0) store()[idx] = u;
      else store().push(u);
    }
  })();

  const persist = async (u: any) => {
    void persistDocumentRowToNeon(COLLECTION, u.id, u);
    await saveDatabaseAsync(dbState);
  };

  app.get('/api/unidades', requireApprovedSession, (req: any, res: any) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, canManage: canManageUnits(req.sessionUser), unidades: store() });
  });

  app.post('/api/unidades', requireApprovedSession, async (req: any, res: any) => {
    const u = req.sessionUser;
    if (!canManageUnits(u)) return res.status(403).json({ error: 'Somente Administrador ou Diretoria cadastram unidades.' });
    try {
      const data = sanitizeUnitInput(req.body || {});
      if (!data.nome || data.nome.length < 3) return res.status(400).json({ error: 'Informe o nome da unidade (ex.: BA - Feira de Santana).' });
      if (store().some((x) => x.nome.toLowerCase() === data.nome.toLowerCase())) return res.status(409).json({ error: 'Já existe uma unidade com esse nome.' });
      const rec: OperationalUnitRecord = { id: `unit-${crypto.randomBytes(4).toString('hex')}`, ...data, atualizadoEmIso: new Date().toISOString(), atualizadoPor: u.name };
      store().push(rec);
      appendAuditLog(u.id, u.name, u.accessLevel, 'UNIDADE_CRIADA', `Unidade ${rec.nome} (${rec.sigla || '—'}) cadastrada.`, req.ip);
      await persist(rec);
      res.status(201).json({ ok: true, unidade: rec });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  app.put('/api/unidades/:id', requireApprovedSession, async (req: any, res: any) => {
    const u = req.sessionUser;
    if (!canManageUnits(u)) return res.status(403).json({ error: 'Somente Administrador ou Diretoria alteram unidades.' });
    const rec = store().find((x) => x.id === req.params.id);
    if (!rec) return res.status(404).json({ error: 'Unidade não encontrada.' });
    try {
      const data = sanitizeUnitInput(req.body || {}, rec);
      if (rec.ativo && !data.ativo && store().filter((x) => x.ativo).length <= 1) return res.status(409).json({ error: 'Mantenha pelo menos uma unidade ativa.' });
      // O nome identifica a unidade nos fretes já gravados: não muda depois de criado
      Object.assign(rec, { ...data, nome: rec.nome, atualizadoEmIso: new Date().toISOString(), atualizadoPor: u.name });
      appendAuditLog(u.id, u.name, u.accessLevel, 'UNIDADE_ATUALIZADA', `Unidade ${rec.nome} atualizada.`, req.ip);
      await persist(rec);
      res.json({ ok: true, unidade: rec });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  app.delete('/api/unidades/:id', requireApprovedSession, async (req: any, res: any) => {
    const u = req.sessionUser;
    if (!canManageUnits(u)) return res.status(403).json({ error: 'Somente Administrador ou Diretoria removem unidades.' });
    const idx = store().findIndex((x) => x.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Unidade não encontrada.' });
    if (store().filter((x) => x.ativo).length <= 1 && store()[idx].ativo) return res.status(409).json({ error: 'Mantenha pelo menos uma unidade ativa.' });
    const [removed] = store().splice(idx, 1);
    appendAuditLog(u.id, u.name, u.accessLevel, 'UNIDADE_REMOVIDA', `Unidade ${removed.nome} removida.`, req.ip);
    void persistDocumentRowToNeon(COLLECTION, removed.id, { ...removed, removida: true });
    await saveDatabaseAsync(dbState);
    res.json({ ok: true });
  });
}
