// Acompanhamento de CT-e e pagamentos (só consulta): para o supervisor da Expedição ver, frete a frete,
// se já tem CT-e e se o motorista já recebeu o adiantamento e o saldo. Não mostra valores em reais
// e não tem nenhuma ação: nada é liberado, pago ou alterado por aqui.
import type { Express } from 'express';
import type { FreightRouteContext } from './freightRouteContext.ts';
import type { AuthenticatedRequest } from '../serverTypes.ts';
import type { Employee, UnifiedFreightRecord } from '../../types/index.ts';
import { canViewCtePaymentTracking } from '../../lib/permissions.ts';
import { getPaymentFreightsSnapshot } from '../paymentReceiptsEngine.ts';
import { PAYMENT_PART_SEPARATOR } from '../financialProjection.ts';

const ETAPA: Record<string, string> = {
  NAO_LIBERADO: 'Na Expedição',
  NOVO_PARA_CARREGAR: 'Aguardando coleta',
  DEVOLVIDO_EXPEDICAO: 'Devolvido à Expedição',
  EM_DESLOCAMENTO_COLETA: 'Indo para a coleta',
  NO_LOCAL_COLETA: 'Na coleta',
  AGUARDANDO_EMISSAO: 'Aguardando emissão',
  CARREGADO_EM_TRANSPORTE: 'Em viagem',
  NO_LOCAL_ENTREGA: 'No local de entrega',
  ENTREGUE: 'Entregue',
  FINALIZADO: 'Finalizado',
};

export type CteTrackingRow = {
  id: string;
  protocol: string;
  cliente: string;
  rota: string;
  comercial: string;
  expedicao: string;
  motorista: string;
  placa: string;
  etapa: string;
  etapaKey: string;
  cte: { situacao: 'SEM_CTE' | 'COM_CTE' | 'DISPENSADO'; numero?: string; emitidoEm?: string };
  adiantamento: { situacao: 'PAGO' | 'PENDENTE' | 'NAO_SE_APLICA'; em?: string };
  saldo: { situacao: 'PAGO' | 'PENDENTE' | 'NAO_SE_APLICA'; em?: string };
  atualizadoEm: string;
};

function cteOf(f: UnifiedFreightRecord): CteTrackingRow['cte'] {
  const em = f.emissaoDocumentos?.docs?.CTE as { status?: string; numero?: string; emitidoEmFormatado?: string } | undefined;
  const numero = f.cteControle?.numero || em?.numero;
  if (numero || f.cteControle?.statusFiscal === 'VINCULADO' || f.cteControle?.statusFiscal === 'XML_IMPORTADO' || em?.status === 'EMITIDO')
    return { situacao: 'COM_CTE', numero: numero || undefined, emitidoEm: em?.emitidoEmFormatado || f.cteControle?.ultimaAtualizacaoEm };
  if (em?.status === 'DISPENSADO') return { situacao: 'DISPENSADO' };
  return { situacao: 'SEM_CTE' };
}

export function buildCteTrackingRows(freights: UnifiedFreightRecord[], payments: Array<{ code?: string; adiantamentoPago?: boolean; adiantamentoPagoEm?: string; saldoPago?: boolean; saldoPagoEm?: string }>): CteTrackingRow[] {
  const payByProtocol = new Map<string, (typeof payments)[number]>();
  for (const p of payments) {
    const code = String(p.code || '').trim().toUpperCase();
    if (code && !code.includes(PAYMENT_PART_SEPARATOR)) payByProtocol.set(code, p);
  }
  return freights
    .filter((f) => f.situacaoOperacional !== 'CANCELADO' && f.situacaoComercial !== 'EM_NEGOCIACAO' && f.situacaoOperacional !== 'NAO_ENVIADO')
    .map((f) => {
      const pay = payByProtocol.get(String(f.protocol || '').toUpperCase());
      const noFinanceiro = Boolean(pay);
      const adiantamento: CteTrackingRow['adiantamento'] = pay?.adiantamentoPago
        ? { situacao: 'PAGO', em: pay.adiantamentoPagoEm }
        : { situacao: noFinanceiro || f.situacaoFinanceira === 'PENDENTE_ADIANTAMENTO' ? 'PENDENTE' : 'NAO_SE_APLICA' };
      const saldo: CteTrackingRow['saldo'] = pay?.saldoPago
        ? { situacao: 'PAGO', em: pay.saldoPagoEm }
        : { situacao: noFinanceiro || ['ADIANTAMENTO_PAGO', 'PENDENTE_SALDO'].includes(f.situacaoFinanceira) ? 'PENDENTE' : 'NAO_SE_APLICA' };
      if (!pay && f.situacaoFinanceira === 'PAGO') {
        adiantamento.situacao = 'PAGO';
        saldo.situacao = 'PAGO';
      } else if (!pay && f.situacaoFinanceira === 'ADIANTAMENTO_PAGO') adiantamento.situacao = 'PAGO';
      const etapaKey = f.situacaoMonitoramento || 'NAO_LIBERADO';
      return {
        id: f.id,
        protocol: f.protocol,
        cliente: f.cliente,
        rota: `${f.origemCidadeUf || '—'} → ${f.destinoCidadeUf || '—'}`,
        comercial: f.comercialResponsavelNome || '',
        expedicao: f.expedicaoResponsavelNome || '',
        motorista: f.motoristaNome || '',
        placa: f.placaVeiculo || '',
        etapa: ETAPA[etapaKey] || etapaKey,
        etapaKey,
        cte: cteOf(f),
        adiantamento,
        saldo,
        atualizadoEm: f.updatedAtIso || f.createdAtIso || '',
      };
    })
    .sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
}

export function registerCteTrackingRoutes(app: Express, ctx: FreightRouteContext): void {
  const { requireApprovedSession, freightsIndex } = ctx;
  app.get('/api/expedicao/acompanhamento-cte', requireApprovedSession, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const u = req.sessionUser as Employee;
    if (!canViewCtePaymentTracking(u)) {
      res.status(403).json({ error: 'Sem permissão para o acompanhamento de CT-e e pagamentos.' });
      return;
    }
    const rows = buildCteTrackingRows(Array.from(freightsIndex.values()) as UnifiedFreightRecord[], getPaymentFreightsSnapshot());
    res.json({ rows: rows.slice(0, 400), total: rows.length });
  });
}
