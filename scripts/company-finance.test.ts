import test from 'node:test';
import assert from 'node:assert/strict';
import { canViewCompanyFinancePanel, computeCompanyFinance, toIsoDay } from '../src/server/routes/companyFinanceStatsRoutes';
import { hasPagePermission } from '../src/lib/permissions';

const u = (over: any) => ({ id: 'x', name: 'x', email: '', avatar: '', active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', ...over });

test('Datas ISO e brasileiras viram AAAA-MM-DD', () => {
  assert.equal(toIsoDay('2026-11-29T10:00:00Z'), '2026-11-29');
  assert.equal(toIsoDay('29/11/2026 14:30'), '2026-11-29');
  assert.equal(toIsoDay(''), '');
});

test('Entradas e saídas da empresa são calculadas automaticamente', () => {
  const s = computeCompanyFinance(
    {
      freights: [
        { dataColetaIso: '2026-11-10', valorCobradoClienteCentavos: 1_000_000, situacaoOperacional: 'EM_TRANSITO' },
        { dataColetaIso: '2026-11-12', valorCobradoClienteCentavos: 500_000, custosFrotaPropria: { custoRealizadoCentavos: 80_000 } },
        { dataColetaIso: '2026-11-15', valorCobradoClienteCentavos: 999_999, situacaoOperacional: 'CANCELADO' },
        { dataColetaIso: '2026-10-05', valorCobradoClienteCentavos: 300_000 },
      ] as any,
      payments: [
        { valorAdiantamento: 3600, valorSaldo: 900, adiantamentoPago: true, adiantamentoPagoEm: '20/11/2026 10:00', saldoPago: false },
      ] as any,
      requisitions: [
        { tipo: 'MUNK', status: 'PAGA', valorCentavos: 50_000, pagamento: { dataPagamento: '2026-11-25', valorPagoCentavos: 50_000 } },
        { tipo: 'CHAPA', status: 'ENVIADA', valorCentavos: 20_000 },
      ],
    },
    'mes',
    '2026-11-29'
  );
  assert.equal(s.entradas.faturamentoFretesCentavos, 1_500_000, 'cancelado e mês anterior ficam fora');
  assert.equal(s.saidas.motoristasCentavos, 360_000);
  assert.equal(s.saidas.requisicoesCentavos, 50_000);
  assert.equal(s.saidas.frotaPropriaCentavos, 80_000);
  assert.equal(s.resultadoCentavos, 1_500_000 - 490_000);
  assert.equal(s.pendentes.aPagarMotoristasCentavos, 90_000);
  assert.equal(s.pendentes.requisicoesAbertasCentavos, 20_000);
  assert.equal(s.saidas.requisicoesPorTipo.MUNK, 50_000);
  assert.equal(s.mensal.length, 6);
  assert.equal(s.mensal[4].entradasCentavos, 300_000, 'outubro no gráfico');
});

test('Painel de valores: só Financeiro e Diretoria (nem Administrador)', () => {
  assert.equal(canViewCompanyFinancePanel(u({ accessProfile: 'FINANCEIRO' }) as any), true);
  assert.equal(canViewCompanyFinancePanel(u({ accessLevel: 'DIRETORIA', accessProfile: 'DIRETORIA', email: 'vitor@rodovar.com.br' }) as any), true);
  assert.equal(canViewCompanyFinancePanel(u({ accessLevel: 'ADMINISTRADOR' }) as any), false);
  assert.equal(canViewCompanyFinancePanel(u({ accessProfile: 'MONITORAMENTO' }) as any), false);
});

test('Início e Mural são padrão para todos', () => {
  const fin = u({ accessProfile: 'FINANCEIRO', permissoesPaginas: ['financeiro', 'solicitacoes'] });
  assert.equal(hasPagePermission(fin as any, 'inicio'), true);
  assert.equal(hasPagePermission(fin as any, 'comunicados'), true);
  assert.equal(hasPagePermission(u({ active: false }) as any, 'inicio'), false, 'conta inativa não entra');
});
