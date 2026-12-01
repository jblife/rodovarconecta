// Painel financeiro da empresa (Estatísticas): entradas e saídas calculadas automaticamente.
// Entradas: faturamento dos fretes (valor cobrado do cliente).
// Saídas: pagamentos a motoristas/terceiros (adiantamento + saldo pagos), requisições pagas
// (Chapa, descarga, Munk…) e custos realizados da frota própria.
// Somente Financeiro e Diretoria veem (o Administrador não).
import type { Express } from 'express';
import type { RouteContext } from './routeContext.ts';
import type { AuthenticatedRequest } from '../serverTypes.ts';
import type { Employee, FreightRecord, UnifiedFreightRecord } from '../../types/index.ts';
import { canViewFinancialValuesAndStats } from '../../lib/permissions.ts';
import { getUnifiedFreightsSnapshot } from '../unifiedFreightEngine.ts';
import { getPaymentFreightsSnapshot } from '../paymentReceiptsEngine.ts';

export function canViewCompanyFinancePanel(u: Employee | null | undefined): boolean {
  if (!u || u.accessLevel === 'ADMINISTRADOR') return false;
  return canViewFinancialValuesAndStats(u);
}

export type FinancePeriod = 'mes' | '30d' | 'ano' | 'tudo';

/** Aceita ISO (2026-11-29…) e data brasileira (29/11/2026 …). Retorna "AAAA-MM-DD" ou ''. */
export function toIsoDay(value?: string | null): string {
  const s = String(value || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return '';
}

function periodStart(period: FinancePeriod, todayIso: string): string {
  const [y, mo, d] = todayIso.split('-').map(Number);
  if (period === 'mes') return `${y}-${String(mo).padStart(2, '0')}-01`;
  if (period === 'ano') return `${y}-01-01`;
  if (period === '30d') {
    const dt = new Date(Date.UTC(y, mo - 1, d - 29));
    return dt.toISOString().slice(0, 10);
  }
  return '0000-01-01';
}

interface PaidRequisition {
  tipo: string;
  status: string;
  valorCentavos: number;
  pagamento?: { dataPagamento: string; valorPagoCentavos: number };
}

export interface CompanyFinanceSummary {
  period: FinancePeriod;
  desdeIso: string;
  ateIso: string;
  entradas: { faturamentoFretesCentavos: number; fretes: number };
  saidas: {
    motoristasCentavos: number;
    requisicoesCentavos: number;
    frotaPropriaCentavos: number;
    totalCentavos: number;
    requisicoesPorTipo: Record<string, number>;
  };
  resultadoCentavos: number;
  margemPercentual: number | null;
  pendentes: { aPagarMotoristasCentavos: number; requisicoesAbertasCentavos: number };
  mensal: { mes: string; entradasCentavos: number; saidasCentavos: number }[];
}

export function computeCompanyFinance(
  input: { freights: UnifiedFreightRecord[]; payments: FreightRecord[]; requisitions: PaidRequisition[] },
  period: FinancePeriod,
  todayIso: string
): CompanyFinanceSummary {
  const desde = periodStart(period, todayIso);
  const inRange = (day: string) => Boolean(day) && day >= desde && day <= todayIso;
  const monthKeys: string[] = [];
  {
    const [y, m] = todayIso.split('-').map(Number);
    for (let i = 5; i >= 0; i--) {
      const dt = new Date(Date.UTC(y, m - 1 - i, 1));
      monthKeys.push(dt.toISOString().slice(0, 7));
    }
  }
  const monthly = new Map(monthKeys.map((k) => [k, { entradas: 0, saidas: 0 }]));
  const addMonth = (day: string, field: 'entradas' | 'saidas', cents: number) => {
    const slot = monthly.get(day.slice(0, 7));
    if (slot) slot[field] += cents;
  };

  let faturamento = 0;
  let fretes = 0;
  let frota = 0;
  for (const f of input.freights) {
    if (f.situacaoOperacional === 'CANCELADO') continue;
    const day = toIsoDay(f.dataColetaIso) || toIsoDay(f.createdAtIso);
    const cobrado = Math.max(0, Number(f.valorCobradoClienteCentavos || 0));
    if (cobrado > 0) {
      if (inRange(day)) {
        faturamento += cobrado;
        fretes++;
      }
      addMonth(day, 'entradas', cobrado);
    }
    const custo = Math.max(0, Number(f.custosFrotaPropria?.custoRealizadoCentavos || 0));
    if (custo > 0) {
      if (inRange(day)) frota += custo;
      addMonth(day, 'saidas', custo);
    }
  }

  let motoristas = 0;
  let aPagar = 0;
  for (const p of input.payments) {
    const adv = Math.round(Number(p.valorAdiantamento || 0) * 100);
    const sal = Math.round(Number(p.valorSaldo || 0) * 100);
    if (p.adiantamentoPago) {
      const day = toIsoDay(p.adiantamentoPagoEm);
      if (inRange(day)) motoristas += adv;
      addMonth(day, 'saidas', adv);
    } else aPagar += adv;
    if (p.saldoPago) {
      const day = toIsoDay(p.saldoPagoEm);
      if (inRange(day)) motoristas += sal;
      addMonth(day, 'saidas', sal);
    } else aPagar += sal;
  }

  let requisicoes = 0;
  let abertas = 0;
  const porTipo: Record<string, number> = {};
  for (const r of input.requisitions) {
    if (r.status === 'PAGA' && r.pagamento) {
      const day = toIsoDay(r.pagamento.dataPagamento);
      const v = Math.max(0, Number(r.pagamento.valorPagoCentavos || 0));
      if (inRange(day)) {
        requisicoes += v;
        porTipo[r.tipo] = (porTipo[r.tipo] || 0) + v;
      }
      addMonth(day, 'saidas', v);
    } else if (r.status === 'ENVIADA' || r.status === 'EM_ANALISE') {
      abertas += Math.max(0, Number(r.valorCentavos || 0));
    }
  }

  const total = motoristas + requisicoes + frota;
  const resultado = faturamento - total;
  return {
    period,
    desdeIso: desde === '0000-01-01' ? '' : desde,
    ateIso: todayIso,
    entradas: { faturamentoFretesCentavos: faturamento, fretes },
    saidas: { motoristasCentavos: motoristas, requisicoesCentavos: requisicoes, frotaPropriaCentavos: frota, totalCentavos: total, requisicoesPorTipo: porTipo },
    resultadoCentavos: resultado,
    margemPercentual: faturamento > 0 ? Math.round((resultado / faturamento) * 1000) / 10 : null,
    pendentes: { aPagarMotoristasCentavos: aPagar, requisicoesAbertasCentavos: abertas },
    mensal: monthKeys.map((k) => ({ mes: k, entradasCentavos: monthly.get(k)!.entradas, saidasCentavos: monthly.get(k)!.saidas })),
  };
}

export function registerCompanyFinanceStatsRoutes(app: Express, ctx: RouteContext): void {
  const { dbState, requireApprovedSession } = ctx;
  app.get('/api/estatisticas/financeiro', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = req.sessionUser as Employee;
    if (!canViewCompanyFinancePanel(user)) {
      res.status(403).json({ error: 'Painel de valores disponível somente para Financeiro e Diretoria.' });
      return;
    }
    const raw = String(req.query?.periodo || 'mes');
    const period: FinancePeriod = raw === '30d' || raw === 'ano' || raw === 'tudo' ? raw : 'mes';
    const todayIso = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bahia' });
    const summary = computeCompanyFinance(
      {
        freights: getUnifiedFreightsSnapshot(),
        payments: getPaymentFreightsSnapshot(),
        requisitions: Array.isArray((dbState as any).paymentRequisitions) ? (dbState as any).paymentRequisitions : [],
      },
      period,
      todayIso
    );
    res.json({ ok: true, summary });
  });
}
