// Unidades (filiais) da RODOVAR: nome, sigla, CNPJ, IE, endereço, telefone e logo.
// Entram na lista de unidades dos fretes e no cabeçalho da Ordem de Coleta de cada filial.
import crypto from 'node:crypto';
import type { Express } from 'express';
import type { RouteContext } from './routeContext.ts';
import { getUnifiedFreightsSnapshot } from '../unifiedFreightEngine.ts';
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
  /** Foto da filial (fachada/galpão), exibida no cadastro de filiais. */
  fotoDataUrl?: string;
  ativo: boolean;
  /** Filial removida: some das listas de novos fretes, mas o registro fica para os fretes antigos. */
  removida?: boolean;
  removidaEmIso?: string;
  removidaPor?: string;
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
  return !!n && unitsRef.some((u) => u.ativo && !u.removida && u.nome.toLowerCase() === n);
}

/** Primeira unidade ativa (usada quando o frete chega sem unidade válida). */
export function defaultUnitName(): string {
  return unitsRef.find((u) => u.ativo && !u.removida)?.nome || 'BA - Salvador';
}

const activeCount = (list: OperationalUnitRecord[]) => list.filter((x) => x.ativo && !x.removida).length;

function checkImage(data: string, label: string, maxBytes: number) {
  if (!data) return;
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/.exec(data);
  if (!m) throw new Error(`${label} inválida (use PNG, JPG ou WEBP).`);
  if (Buffer.from(m[2], 'base64').length > maxBytes) throw new Error(`${label} acima de ${Math.round(maxBytes / 1024 / 1024)} MB.`);
}

export const canManageUnits = (u: any) => u?.accessLevel === 'ADMINISTRADOR' || u?.accessLevel === 'DIRETORIA' || u?.accessProfile === 'DIRETORIA';

const clean = (v: unknown, max: number) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, max);

export function sanitizeUnitInput(b: any, prev?: OperationalUnitRecord): Omit<OperationalUnitRecord, 'id' | 'atualizadoEmIso' | 'atualizadoPor'> {
  const uf = clean(b.uf ?? prev?.uf, 2).toUpperCase();
  const cidade = clean(b.cidade ?? prev?.cidade, 80);
  const logo = b.logoDataUrl !== undefined ? String(b.logoDataUrl || '') : prev?.logoDataUrl || '';
  checkImage(logo, 'Logo', 1024 * 1024);
  const foto = b.fotoDataUrl !== undefined ? String(b.fotoDataUrl || '') : prev?.fotoDataUrl || '';
  checkImage(foto, 'Foto da filial', 2 * 1024 * 1024);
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
    fotoDataUrl: foto,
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
      const u = row.payload as OperationalUnitRecord;
      if (!u?.id) continue;
      // Removidas continuam guardadas (marcadas) para os fretes que já usam o nome delas
      if (u.removida) u.ativo = false;
      const idx = store().findIndex((x) => x.id === u.id);
      if (idx >= 0) store()[idx] = u;
      else store().push(u);
    }
  })();

  // Quantos fretes (comerciais e da central) estão gravados com o nome desta unidade
  const countLinkedFreights = (nome: string) => {
    const n = nome.toLowerCase();
    let c = 0;
    for (const f of getUnifiedFreightsSnapshot()) if (String(f?.unidadeOperacional || '').toLowerCase() === n) c++;
    return c;
  };

  const persist = async (u: any) => {
    void persistDocumentRowToNeon(COLLECTION, u.id, u);
    await saveDatabaseAsync(dbState);
  };

  app.get('/api/unidades', requireApprovedSession, (req: any, res: any) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const canManage = canManageUnits(req.sessionUser);
    let vinculados: Record<string, number> | undefined;
    if (canManage) {
      vinculados = {};
      const byName = new Map(store().map((x) => [x.nome.toLowerCase(), x.id]));
      for (const f of getUnifiedFreightsSnapshot()) {
        const id = byName.get(String(f?.unidadeOperacional || '').toLowerCase());
        if (id) vinculados[id] = (vinculados[id] || 0) + 1;
      }
    }
    res.json({ ok: true, canManage, unidades: store(), vinculados });
  });

  app.post('/api/unidades', requireApprovedSession, async (req: any, res: any) => {
    const u = req.sessionUser;
    if (!canManageUnits(u)) return res.status(403).json({ error: 'Somente Administrador ou Diretoria cadastram unidades.' });
    try {
      const data = sanitizeUnitInput(req.body || {});
      if (!data.nome || data.nome.length < 3) return res.status(400).json({ error: 'Informe o nome da unidade (ex.: BA - Feira de Santana).' });
      const same = store().find((x) => x.nome.toLowerCase() === data.nome.toLowerCase());
      if (same?.removida) return res.status(409).json({ error: `A filial ${same.nome} foi removida antes. Use "Restaurar" na lista de filiais removidas para trazê-la de volta com o histórico.`, restaurarId: same.id });
      if (same) return res.status(409).json({ error: 'Já existe uma unidade com esse nome.' });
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
    if (rec.removida) return res.status(409).json({ error: 'Filial removida. Restaure antes de editar.' });
    try {
      const data = sanitizeUnitInput(req.body || {}, rec);
      if (rec.ativo && !data.ativo && activeCount(store()) <= 1) return res.status(409).json({ error: 'Mantenha pelo menos uma unidade ativa.' });
      // O nome identifica a unidade nos fretes já gravados: não muda depois de criado
      Object.assign(rec, { ...data, nome: rec.nome, atualizadoEmIso: new Date().toISOString(), atualizadoPor: u.name });
      appendAuditLog(u.id, u.name, u.accessLevel, 'UNIDADE_ATUALIZADA', `Unidade ${rec.nome} atualizada.`, req.ip);
      await persist(rec);
      res.json({ ok: true, unidade: rec });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  // Remover = arquivar: o registro fica guardado e os fretes vinculados mantêm o nome gravado,
  // passando a mostrar "FILIAL INDISPONÍVEL NO FRETE VINCULADO". Nada nos fretes é alterado.
  app.delete('/api/unidades/:id', requireApprovedSession, async (req: any, res: any) => {
    const u = req.sessionUser;
    if (!canManageUnits(u)) return res.status(403).json({ error: 'Somente Administrador ou Diretoria removem unidades.' });
    const rec = store().find((x) => x.id === req.params.id);
    if (!rec) return res.status(404).json({ error: 'Unidade não encontrada.' });
    if (rec.removida) return res.json({ ok: true, unidade: rec, fretesVinculados: countLinkedFreights(rec.nome) });
    if (activeCount(store()) <= 1 && rec.ativo) return res.status(409).json({ error: 'Mantenha pelo menos uma unidade ativa.' });
    Object.assign(rec, { removida: true, ativo: false, removidaEmIso: new Date().toISOString(), removidaPor: u.name, atualizadoEmIso: new Date().toISOString(), atualizadoPor: u.name });
    const linked = countLinkedFreights(rec.nome);
    appendAuditLog(u.id, u.name, u.accessLevel, 'UNIDADE_REMOVIDA', `Filial ${rec.nome} removida (${linked} frete(s) vinculados mantidos com aviso de filial indisponível).`, req.ip);
    await persist(rec);
    res.json({ ok: true, unidade: rec, fretesVinculados: linked });
  });

  app.post('/api/unidades/:id/restaurar', requireApprovedSession, async (req: any, res: any) => {
    const u = req.sessionUser;
    if (!canManageUnits(u)) return res.status(403).json({ error: 'Somente Administrador ou Diretoria restauram unidades.' });
    const rec = store().find((x) => x.id === req.params.id);
    if (!rec) return res.status(404).json({ error: 'Unidade não encontrada.' });
    Object.assign(rec, { removida: false, ativo: true, removidaEmIso: undefined, removidaPor: undefined, atualizadoEmIso: new Date().toISOString(), atualizadoPor: u.name });
    delete rec.removidaEmIso;
    delete rec.removidaPor;
    appendAuditLog(u.id, u.name, u.accessLevel, 'UNIDADE_RESTAURADA', `Filial ${rec.nome} restaurada.`, req.ip);
    await persist(rec);
    res.json({ ok: true, unidade: rec, fretesVinculados: countLinkedFreights(rec.nome) });
  });
}
