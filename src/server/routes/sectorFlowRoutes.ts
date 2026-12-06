// Resumo do fluxo entre setores: quantos fretes/pedidos estão parados em cada etapa agora.
// Só contagens (sem valores), para a página "Fluxo de Notificações entre Setores".
import type { Express } from 'express';
import type { RouteContext } from './routeContext.ts';
import type { AuthenticatedRequest } from '../serverTypes.ts';
import type { FreightRecord, UnifiedFreightRecord } from '../../types/index.ts';
import { getUnifiedFreightsSnapshot } from '../unifiedFreightEngine.ts';
import { getPaymentFreightsSnapshot } from '../paymentReceiptsEngine.ts';
import { needsBaixa } from '../../lib/documentEmission.ts';
import { registerRealtimeRoutes } from '../realtimeBus.ts';

const EXPEDICAO = new Set(['DISPONIVEL_FILA', 'RECEBIDO', 'EM_PREPARACAO', 'AGUARDANDO_FECHAMENTO', 'DEVOLVIDO_CORRECAO', 'FECHADO']);
const EM_VIAGEM = new Set(['CARREGADO_EM_TRANSPORTE', 'NO_LOCAL_ENTREGA', 'ENTREGUE']);
const MONITORAMENTO = new Set(['LIBERADO_MONITORAMENTO', 'AGUARDANDO_COLETA', 'EM_TRANSPORTE']);

export interface SectorFlowSummary {
  comercial: { emNegociacao: number };
  expedicao: { naFila: number; emPreparacao: number; devolvidos: number };
  monitoramento: { aguardandoColeta: number; emTransporte: number; ocorrenciasAbertas: number };
  emissao: { aguardandoDocumentos: number; baixasPendentes: number };
  financeiro: { adiantamentosPendentes: number; saldosPendentes: number; requisicoesAbertas: number };
  diretoria: { autorizacoesPendentes: number };
  rh: { chamadosAbertos: number };
  concluidosHoje: number;
  geradoEmIso: string;
}

export function computeSectorFlow(
  freights: UnifiedFreightRecord[],
  payments: FreightRecord[],
  extras: { requisicoesAbertas: number; autorizacoesPendentes: number; chamadosRhAbertos: number },
  todayIso: string
): SectorFlowSummary {
  const s: SectorFlowSummary = {
    comercial: { emNegociacao: 0 },
    expedicao: { naFila: 0, emPreparacao: 0, devolvidos: 0 },
    monitoramento: { aguardandoColeta: 0, emTransporte: 0, ocorrenciasAbertas: 0 },
    emissao: { aguardandoDocumentos: 0, baixasPendentes: 0 },
    financeiro: { adiantamentosPendentes: 0, saldosPendentes: 0, requisicoesAbertas: extras.requisicoesAbertas },
    diretoria: { autorizacoesPendentes: extras.autorizacoesPendentes },
    rh: { chamadosAbertos: extras.chamadosRhAbertos },
    concluidosHoje: 0,
    geradoEmIso: new Date().toISOString(),
  };
  for (const f of freights) {
    const st = String(f.situacaoOperacional || '');
    if (st === 'CANCELADO') continue;
    const mon = String(f.situacaoMonitoramento || '');
    if (mon === 'AGUARDANDO_EMISSAO') s.emissao.aguardandoDocumentos++;
    else if (needsBaixa(f.emissaoDocumentos, mon)) s.emissao.baixasPendentes++;
    if (st === 'NAO_ENVIADO') s.comercial.emNegociacao++;
    else if (EXPEDICAO.has(st)) {
      if (st === 'DISPONIVEL_FILA') s.expedicao.naFila++;
      else if (st === 'DEVOLVIDO_CORRECAO') s.expedicao.devolvidos++;
      else s.expedicao.emPreparacao++;
    } else if (MONITORAMENTO.has(st)) {
      // A etapa do Monitoramento manda: carregado/na entrega = em viagem; antes de carregar = coleta
      if (EM_VIAGEM.has(mon) || (!mon && st === 'EM_TRANSPORTE')) s.monitoramento.emTransporte++;
      else if (mon !== 'AGUARDANDO_EMISSAO') s.monitoramento.aguardandoColeta++;
      s.monitoramento.ocorrenciasAbertas += Number(f.ocorrenciasAbertasCount || 0);
    } else if (st === 'CONCLUIDO') {
      const day = String(f.entregaComprovadaEm || f.updatedAtIso || '').slice(0, 10);
      if (day === todayIso) s.concluidosHoje++;
    }
  }
  for (const p of payments) {
    if (p.status === 'Cancelado' as any) continue;
    if (!p.adiantamentoPago && Number(p.valorAdiantamento || 0) > 0) s.financeiro.adiantamentosPendentes++;
    else if (!p.saldoPago && Number(p.valorSaldo || 0) > 0) s.financeiro.saldosPendentes++;
  }
  return s;
}

export function registerSectorFlowRoutes(
  app: Express,
  ctx: RouteContext,
  extras: { countPendingAuthorizations?: () => number; countOpenRhRequests?: () => number } = {}
): void {
  const { dbState, requireApprovedSession } = ctx;
  registerRealtimeRoutes(app, requireApprovedSession as any);
  app.get('/api/fluxo-setores/resumo', requireApprovedSession, (_req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const reqs = Array.isArray((dbState as any).paymentRequisitions) ? (dbState as any).paymentRequisitions : [];
    const todayIso = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bahia' });
    const summary = computeSectorFlow(
      getUnifiedFreightsSnapshot(),
      getPaymentFreightsSnapshot(),
      {
        requisicoesAbertas: reqs.filter((r: any) => r.status === 'ENVIADA' || r.status === 'EM_ANALISE').length,
        autorizacoesPendentes: safeCount(extras.countPendingAuthorizations),
        chamadosRhAbertos: safeCount(extras.countOpenRhRequests),
      },
      todayIso
    );
    res.json({ ok: true, summary });
  });
}

function safeCount(fn?: () => number): number {
  try {
    return fn ? Math.max(0, Number(fn()) || 0) : 0;
  } catch {
    return 0;
  }
}
