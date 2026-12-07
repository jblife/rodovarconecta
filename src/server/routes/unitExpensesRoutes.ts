// Contas da unidade (água, luz, telefone, internet, aluguel, orçamento…) por filial, com orçamento mensal
// e relatórios. Cada filial cadastrada na Administração aparece aqui automaticamente.
import crypto from 'node:crypto';
import type { Express } from 'express';
import type { RouteContext } from './routeContext.ts';
import { canAccessFinanceiroFreights } from '../../lib/permissions.ts';
import { canUseNeonDatabase, loadDocumentRowsPageFromNeon, persistDocumentRowToNeon } from '../../../neon.ts';

export const UNIT_EXPENSE_CATEGORIES = ['Água', 'Energia (luz)', 'Telefone', 'Internet', 'Aluguel', 'Condomínio', 'Orçamento', 'Manutenção', 'Limpeza', 'Material de escritório', 'Combustível', 'Impostos e taxas', 'Outros'] as const;

export interface UnitExpenseRecord {
  id: string;
  unidade: string; // nome da filial, ex.: "BA - Salvador"
  categoria: string;
  descricao: string;
  fornecedor: string;
  competencia: string; // AAAA-MM
  vencimento: string; // AAAA-MM-DD
  valorCentavos: number;
  status: 'PENDENTE' | 'PAGO';
  pagoEm?: string; // AAAA-MM-DD
  formaPagamento?: string;
  /** Empresa dona da conta: define a logo do recibo (RODOVAR, VL TRANSPORTES ou RCK FLUX LOG LTDA). */
  empresa?: string;
  comprovanteNome?: string;
  comprovanteDataUrl?: string;
  criadoPor: string;
  criadoEmIso: string;
  atualizadoPor: string;
  atualizadoEmIso: string;
  removido?: boolean;
}
export interface UnitBudgetRecord {
  id: string; // unidade|AAAA-MM
  unidade: string;
  competencia: string;
  valorCentavos: number;
  atualizadoPor: string;
  atualizadoEmIso: string;
}

const COLLECTION = 'unit_expense';
const BUDGETS = 'unit_budget';
const clean = (v: unknown, max: number) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, max);
const isMonth = (v: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
export const canManageUnitExpenses = (u: any) => !!u && (u.accessLevel === 'ADMINISTRADOR' || u.accessLevel === 'DIRETORIA' || canAccessFinanceiroFreights(u));

export function sanitizeUnitExpense(b: any, prev?: UnitExpenseRecord) {
  const pick = (k: keyof UnitExpenseRecord, max: number) => clean(b[k] ?? (prev as any)?.[k], max);
  const out = {
    unidade: pick('unidade', 80),
    categoria: pick('categoria', 40) || 'Outros',
    descricao: pick('descricao', 160),
    fornecedor: pick('fornecedor', 120),
    competencia: pick('competencia', 7),
    vencimento: pick('vencimento', 10),
    valorCentavos: Math.round(Number(b.valorCentavos ?? prev?.valorCentavos ?? 0)),
    formaPagamento: pick('formaPagamento', 40),
    empresa: ['RODOVAR', 'VL TRANSPORTES', 'RCK FLUX LOG LTDA'].includes(String(b.empresa ?? prev?.empresa)) ? String(b.empresa ?? prev?.empresa) : 'RODOVAR',
  };
  if (!out.unidade) throw new Error('Escolha a unidade.');
  if (!isMonth(out.competencia)) throw new Error('Informe o mês de competência.');
  if (out.vencimento && !isDay(out.vencimento)) throw new Error('Data de vencimento inválida.');
  if (!Number.isFinite(out.valorCentavos) || out.valorCentavos <= 0 || out.valorCentavos > 1_000_000_000) throw new Error('Informe um valor válido.');
  return out;
}

function checkReceipt(data: string) {
  if (!data) return;
  const m = /^data:(image\/(?:png|jpeg|webp)|application\/pdf);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(data);
  if (!m) throw new Error('Comprovante inválido (use PDF, PNG, JPG ou WEBP).');
  if (Buffer.from(m[2], 'base64').length > 3 * 1024 * 1024) throw new Error('Comprovante acima de 3 MB.');
}

export function registerUnitExpensesRoutes(app: Express, ctx: RouteContext) {
  const { dbState, requireApprovedSession, saveDatabaseAsync, appendAuditLog } = ctx;
  const db = dbState as any;
  if (!Array.isArray(db.unitExpenses)) db.unitExpenses = [];
  if (!Array.isArray(db.unitBudgets)) db.unitBudgets = [];
  const items = (): UnitExpenseRecord[] => db.unitExpenses;
  const budgets = (): UnitBudgetRecord[] => db.unitBudgets;

  void (async () => {
    if (!canUseNeonDatabase()) return;
    for (const [col, list] of [[COLLECTION, items], [BUDGETS, budgets]] as const) {
      let after = '';
      for (let page = 0; page < 50; page++) {
        const rows = await loadDocumentRowsPageFromNeon(col, after, 1000).catch(() => []);
        for (const row of rows) {
          const rec = row.payload;
          if (!rec?.id) continue;
          const arr = (list as () => any[])();
          const idx = arr.findIndex((x) => x.id === rec.id);
          if (idx >= 0) arr[idx] = rec;
          else arr.push(rec);
        }
        if (rows.length < 1000) break;
        after = rows[rows.length - 1].id;
      }
    }
  })();

  const persist = async (col: string, rec: { id: string }) => {
    void persistDocumentRowToNeon(col, rec.id, rec);
    await saveDatabaseAsync(dbState);
  };
  const guard = (req: any, res: any) => {
    if (!canManageUnitExpenses(req.sessionUser)) {
      res.status(403).json({ error: 'Somente Financeiro, Diretoria ou Administrador acessam as contas da unidade.' });
      return null;
    }
    return req.sessionUser;
  };
  // Lista sem o arquivo do comprovante (vem só quando abre)
  const light = (e: UnitExpenseRecord) => {
    const { comprovanteDataUrl, ...rest } = e;
    return { ...rest, temComprovante: !!comprovanteDataUrl };
  };

  app.get('/api/despesas-unidade', requireApprovedSession, (req: any, res: any) => {
    if (!guard(req, res)) return;
    res.setHeader('Cache-Control', 'private, no-store');
    const de = String(req.query.de || '');
    const ate = String(req.query.ate || '');
    const list = items().filter((e) => !e.removido && (!isMonth(de) || e.competencia >= de) && (!isMonth(ate) || e.competencia <= ate));
    res.json({ ok: true, categorias: UNIT_EXPENSE_CATEGORIES, despesas: list.map(light), orcamentos: budgets().filter((b) => (!isMonth(de) || b.competencia >= de) && (!isMonth(ate) || b.competencia <= ate)) });
  });

  app.get('/api/despesas-unidade/:id/comprovante', requireApprovedSession, (req: any, res: any) => {
    if (!guard(req, res)) return;
    const e = items().find((x) => x.id === String(req.params.id) && !x.removido);
    if (!e?.comprovanteDataUrl) return res.status(404).json({ error: 'Comprovante não encontrado.' });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, nome: e.comprovanteNome || 'comprovante', dataUrl: e.comprovanteDataUrl });
  });

  app.post('/api/despesas-unidade', requireApprovedSession, async (req: any, res: any) => {
    const u = guard(req, res);
    if (!u) return;
    try {
      const b = req.body || {};
      const data = sanitizeUnitExpense(b);
      const comprovanteDataUrl = String(b.comprovanteDataUrl || '');
      checkReceipt(comprovanteDataUrl);
      const now = new Date().toISOString();
      const pago = b.status === 'PAGO';
      const rec: UnitExpenseRecord = {
        id: `ue-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
        ...data,
        status: pago ? 'PAGO' : 'PENDENTE',
        pagoEm: pago ? (isDay(String(b.pagoEm || '')) ? String(b.pagoEm) : now.slice(0, 10)) : undefined,
        comprovanteNome: comprovanteDataUrl ? clean(b.comprovanteNome, 120) || 'comprovante' : undefined,
        comprovanteDataUrl: comprovanteDataUrl || undefined,
        criadoPor: u.name,
        criadoEmIso: now,
        atualizadoPor: u.name,
        atualizadoEmIso: now,
      };
      items().push(rec);
      appendAuditLog(u.id, u.name, u.accessLevel, 'DESPESA_UNIDADE_CRIADA', `Conta ${rec.categoria} (${rec.unidade}, ${rec.competencia}) de R$ ${(rec.valorCentavos / 100).toFixed(2)} registrada.`, req.ip);
      await persist(COLLECTION, rec);
      res.status(201).json({ ok: true, despesa: light(rec) });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  app.put('/api/despesas-unidade/:id', requireApprovedSession, async (req: any, res: any) => {
    const u = guard(req, res);
    if (!u) return;
    const rec = items().find((x) => x.id === String(req.params.id) && !x.removido);
    if (!rec) return res.status(404).json({ error: 'Conta não encontrada.' });
    try {
      const b = req.body || {};
      Object.assign(rec, sanitizeUnitExpense(b, rec));
      if (b.status === 'PAGO' || b.status === 'PENDENTE') {
        rec.status = b.status;
        rec.pagoEm = b.status === 'PAGO' ? (isDay(String(b.pagoEm || '')) ? String(b.pagoEm) : rec.pagoEm || new Date().toISOString().slice(0, 10)) : undefined;
      }
      if (b.comprovanteDataUrl !== undefined) {
        const d = String(b.comprovanteDataUrl || '');
        checkReceipt(d);
        rec.comprovanteDataUrl = d || undefined;
        rec.comprovanteNome = d ? clean(b.comprovanteNome, 120) || 'comprovante' : undefined;
      }
      rec.atualizadoPor = u.name;
      rec.atualizadoEmIso = new Date().toISOString();
      appendAuditLog(u.id, u.name, u.accessLevel, 'DESPESA_UNIDADE_EDITADA', `Conta ${rec.categoria} (${rec.unidade}, ${rec.competencia}) atualizada — ${rec.status}.`, req.ip);
      await persist(COLLECTION, rec);
      res.json({ ok: true, despesa: light(rec) });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  app.delete('/api/despesas-unidade/:id', requireApprovedSession, async (req: any, res: any) => {
    const u = guard(req, res);
    if (!u) return;
    const rec = items().find((x) => x.id === String(req.params.id) && !x.removido);
    if (!rec) return res.status(404).json({ error: 'Conta não encontrada.' });
    rec.removido = true;
    rec.atualizadoPor = u.name;
    rec.atualizadoEmIso = new Date().toISOString();
    appendAuditLog(u.id, u.name, u.accessLevel, 'DESPESA_UNIDADE_REMOVIDA', `Conta ${rec.categoria} (${rec.unidade}, ${rec.competencia}) excluída.`, req.ip);
    await persist(COLLECTION, rec);
    res.json({ ok: true });
  });

  app.put('/api/despesas-unidade-orcamento', requireApprovedSession, async (req: any, res: any) => {
    const u = guard(req, res);
    if (!u) return;
    const unidade = clean(req.body?.unidade, 80);
    const competencia = clean(req.body?.competencia, 7);
    const valorCentavos = Math.round(Number(req.body?.valorCentavos || 0));
    if (!unidade || !isMonth(competencia) || !Number.isFinite(valorCentavos) || valorCentavos < 0) return res.status(400).json({ error: 'Informe unidade, mês e valor do orçamento.' });
    const id = `${unidade}|${competencia}`;
    let b = budgets().find((x) => x.id === id);
    if (!b) {
      b = { id, unidade, competencia, valorCentavos, atualizadoPor: u.name, atualizadoEmIso: new Date().toISOString() };
      budgets().push(b);
    } else Object.assign(b, { valorCentavos, atualizadoPor: u.name, atualizadoEmIso: new Date().toISOString() });
    appendAuditLog(u.id, u.name, u.accessLevel, 'ORCAMENTO_UNIDADE', `Orçamento de ${unidade} em ${competencia}: R$ ${(valorCentavos / 100).toFixed(2)}.`, req.ip);
    await persist(BUDGETS, b);
    res.json({ ok: true, orcamento: b });
  });
}
