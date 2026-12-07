// Grupos de transportadora (empresas do grupo que aparecem no frete: RODOVAR, VL, RCK e as novas).
// Cadastro igual ao das filiais: incluir, editar, remover (fica guardado para os fretes antigos) e restaurar.
// As três empresas originais continuam fixas no código (numeração da Ordem de Coleta, dados do PDF);
// as novas usam os dados informados aqui.
import crypto from 'node:crypto';
import type { Express } from 'express';
import type { RouteContext } from './routeContext.ts';
import { getUnifiedFreightsSnapshot } from '../unifiedFreightEngine.ts';
import { canUseNeonDatabase, loadDocumentRowsPageFromNeon, persistDocumentRowToNeon } from '../../../neon.ts';

export interface CarrierGroupRecord {
  id: string;
  nome: string; // valor gravado no frete (empresaMarca)
  rotulo: string; // nome mostrado nas listas
  sigla: string;
  razaoSocial: string;
  cnpj: string;
  ie: string;
  endereco: string;
  telefone: string;
  logoDataUrl: string;
  padrao?: boolean; // empresa original do sistema
  ativo: boolean;
  removida?: boolean;
  removidaEmIso?: string;
  removidaPor?: string;
  atualizadoEmIso: string;
  atualizadoPor: string;
}

const COLLECTION = 'carrier_group';

export const DEFAULT_CARRIER_GROUPS: CarrierGroupRecord[] = [
  { id: 'cg-rodovar', nome: 'RODOVAR', rotulo: 'RODOVAR LOGÍSTICA', sigla: 'RDV', razaoSocial: 'RODOVAR LOGÍSTICA E TRANSPORTE', cnpj: '', ie: '', endereco: '', telefone: '', logoDataUrl: '', padrao: true, ativo: true, atualizadoEmIso: '', atualizadoPor: 'Sistema' },
  { id: 'cg-vl', nome: 'VL TRANSPORTES', rotulo: 'VL TRANSPORTES', sigla: 'VL', razaoSocial: 'VL TRANSPORTES', cnpj: '', ie: '', endereco: '', telefone: '', logoDataUrl: '', padrao: true, ativo: true, atualizadoEmIso: '', atualizadoPor: 'Sistema' },
  { id: 'cg-rck', nome: 'RCK FLUX LOG LTDA', rotulo: 'RCK FLUX LOG LTDA', sigla: 'RCK', razaoSocial: 'RCK FLUX LOG LTDA', cnpj: '', ie: '', endereco: '', telefone: '', logoDataUrl: '', padrao: true, ativo: true, atualizadoEmIso: '', atualizadoPor: 'Sistema' },
];

let groupsRef: CarrierGroupRecord[] = DEFAULT_CARRIER_GROUPS;

/** true quando o nome é de um grupo ativo (validação do campo empresaMarca nos fretes). */
export function isKnownCarrierGroup(name: unknown): boolean {
  const n = String(name ?? '').trim().toUpperCase();
  return !!n && groupsRef.some((g) => g.ativo && !g.removida && g.nome.toUpperCase() === n);
}
export function carrierGroupCanonical(name: unknown): string | null {
  const n = String(name ?? '').trim().toUpperCase();
  return groupsRef.find((g) => g.ativo && !g.removida && g.nome.toUpperCase() === n)?.nome || null;
}

export const canManageCarrierGroups = (u: any) => u?.accessLevel === 'ADMINISTRADOR' || u?.accessLevel === 'DIRETORIA' || u?.accessProfile === 'DIRETORIA';
const clean = (v: unknown, max: number) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, max);

function checkLogo(data: string) {
  if (!data) return;
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/.exec(data);
  if (!m) throw new Error('Logo inválida (use PNG, JPG ou WEBP).');
  if (Buffer.from(m[2], 'base64').length > 1024 * 1024) throw new Error('Logo acima de 1 MB.');
}

export function sanitizeCarrierGroup(b: any, prev?: CarrierGroupRecord) {
  const logo = b.logoDataUrl !== undefined ? String(b.logoDataUrl || '') : prev?.logoDataUrl || '';
  checkLogo(logo);
  const nome = prev?.nome || clean(b.nome, 60).toUpperCase();
  return {
    nome,
    rotulo: clean(b.rotulo ?? prev?.rotulo ?? nome, 80) || nome,
    sigla: clean(b.sigla ?? prev?.sigla, 8).toUpperCase(),
    razaoSocial: clean(b.razaoSocial ?? prev?.razaoSocial, 120),
    cnpj: clean(b.cnpj ?? prev?.cnpj, 20),
    ie: clean(b.ie ?? prev?.ie, 20),
    endereco: clean(b.endereco ?? prev?.endereco, 200),
    telefone: clean(b.telefone ?? prev?.telefone, 30),
    logoDataUrl: logo,
  };
}

export function registerCarrierGroupsRoutes(app: Express, ctx: RouteContext) {
  const { dbState, requireApprovedSession, saveDatabaseAsync, appendAuditLog } = ctx;
  const db = dbState as any;
  if (!Array.isArray(db.carrierGroups) || !db.carrierGroups.length) db.carrierGroups = structuredClone(DEFAULT_CARRIER_GROUPS);
  // Garante que as originais existem mesmo em bancos antigos
  for (const d of DEFAULT_CARRIER_GROUPS) if (!db.carrierGroups.some((g: CarrierGroupRecord) => g.nome === d.nome)) db.carrierGroups.push(structuredClone(d));
  const store = (): CarrierGroupRecord[] => db.carrierGroups;
  groupsRef = db.carrierGroups;

  void (async () => {
    if (!canUseNeonDatabase()) return;
    const rows = await loadDocumentRowsPageFromNeon(COLLECTION, '', 200).catch(() => []);
    for (const row of rows) {
      const g = row.payload as CarrierGroupRecord;
      if (!g?.id) continue;
      if (g.removida) g.ativo = false;
      const idx = store().findIndex((x) => x.id === g.id);
      if (idx >= 0) store()[idx] = g;
      else store().push(g);
    }
  })();

  const persist = async (g: CarrierGroupRecord) => {
    void persistDocumentRowToNeon(COLLECTION, g.id, g);
    await saveDatabaseAsync(dbState);
  };
  const linked = () => {
    const out: Record<string, number> = {};
    const byName = new Map(store().map((g) => [g.nome.toUpperCase(), g.id]));
    for (const f of getUnifiedFreightsSnapshot()) {
      const id = byName.get(String(f?.empresaMarca || '').toUpperCase());
      if (id) out[id] = (out[id] || 0) + 1;
    }
    return out;
  };

  app.get('/api/grupos-transportadora', requireApprovedSession, (req: any, res: any) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const canManage = canManageCarrierGroups(req.sessionUser);
    res.json({ ok: true, canManage, grupos: store(), vinculados: canManage ? linked() : undefined });
  });

  app.post('/api/grupos-transportadora', requireApprovedSession, async (req: any, res: any) => {
    const u = req.sessionUser;
    if (!canManageCarrierGroups(u)) return res.status(403).json({ error: 'Somente Administrador ou Diretoria cadastram grupos de transportadora.' });
    try {
      const data = sanitizeCarrierGroup(req.body || {});
      if (!data.nome || data.nome.length < 2) return res.status(400).json({ error: 'Informe o nome da transportadora.' });
      if (data.nome === 'AXD') return res.status(409).json({ error: 'Esse nome é reservado para registros históricos.' });
      const same = store().find((g) => g.nome.toUpperCase() === data.nome);
      if (same?.removida) return res.status(409).json({ error: `${same.rotulo} foi removida antes. Use "Restaurar" para trazê-la de volta.`, restaurarId: same.id });
      if (same) return res.status(409).json({ error: 'Já existe um grupo com esse nome.' });
      const rec: CarrierGroupRecord = { id: `cg-${crypto.randomBytes(4).toString('hex')}`, ...data, ativo: true, atualizadoEmIso: new Date().toISOString(), atualizadoPor: u.name };
      store().push(rec);
      appendAuditLog(u.id, u.name, u.accessLevel, 'GRUPO_TRANSPORTADORA_CRIADO', `Grupo de transportadora ${rec.rotulo} cadastrado.`, req.ip);
      await persist(rec);
      res.status(201).json({ ok: true, grupo: rec });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  app.put('/api/grupos-transportadora/:id', requireApprovedSession, async (req: any, res: any) => {
    const u = req.sessionUser;
    if (!canManageCarrierGroups(u)) return res.status(403).json({ error: 'Somente Administrador ou Diretoria editam grupos de transportadora.' });
    const g = store().find((x) => x.id === String(req.params.id));
    if (!g) return res.status(404).json({ error: 'Grupo não encontrado.' });
    try {
      Object.assign(g, sanitizeCarrierGroup(req.body || {}, g), { atualizadoEmIso: new Date().toISOString(), atualizadoPor: u.name });
      appendAuditLog(u.id, u.name, u.accessLevel, 'GRUPO_TRANSPORTADORA_EDITADO', `Grupo de transportadora ${g.rotulo} atualizado.`, req.ip);
      await persist(g);
      res.json({ ok: true, grupo: g });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  // Remover: some das listas de novos fretes; os fretes antigos continuam com o nome gravado.
  app.delete('/api/grupos-transportadora/:id', requireApprovedSession, async (req: any, res: any) => {
    const u = req.sessionUser;
    if (!canManageCarrierGroups(u)) return res.status(403).json({ error: 'Somente Administrador ou Diretoria removem grupos de transportadora.' });
    const g = store().find((x) => x.id === String(req.params.id));
    if (!g || g.removida) return res.status(404).json({ error: 'Grupo não encontrado.' });
    if (g.nome === 'RODOVAR') return res.status(409).json({ error: 'A RODOVAR é a empresa principal do sistema e não pode ser removida.' });
    if (store().filter((x) => x.ativo && !x.removida).length <= 1) return res.status(409).json({ error: 'É preciso manter pelo menos um grupo ativo.' });
    Object.assign(g, { removida: true, ativo: false, removidaEmIso: new Date().toISOString(), removidaPor: u.name, atualizadoEmIso: new Date().toISOString(), atualizadoPor: u.name });
    appendAuditLog(u.id, u.name, u.accessLevel, 'GRUPO_TRANSPORTADORA_REMOVIDO', `Grupo de transportadora ${g.rotulo} removido (${linked()[g.id] || 0} frete(s) mantidos).`, req.ip);
    await persist(g);
    res.json({ ok: true, grupo: g });
  });

  app.post('/api/grupos-transportadora/:id/restaurar', requireApprovedSession, async (req: any, res: any) => {
    const u = req.sessionUser;
    if (!canManageCarrierGroups(u)) return res.status(403).json({ error: 'Somente Administrador ou Diretoria restauram grupos de transportadora.' });
    const g = store().find((x) => x.id === String(req.params.id));
    if (!g || !g.removida) return res.status(404).json({ error: 'Grupo removido não encontrado.' });
    Object.assign(g, { removida: false, ativo: true, removidaEmIso: undefined, removidaPor: undefined, atualizadoEmIso: new Date().toISOString(), atualizadoPor: u.name });
    appendAuditLog(u.id, u.name, u.accessLevel, 'GRUPO_TRANSPORTADORA_RESTAURADO', `Grupo de transportadora ${g.rotulo} restaurado.`, req.ip);
    await persist(g);
    res.json({ ok: true, grupo: g });
  });
}
