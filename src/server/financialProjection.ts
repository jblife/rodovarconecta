import type { FreightRecord, UnifiedFreightRecord } from '../types/index.ts';
import {
  buildAndValidatePaymentConfig,
  expeditionPaymentMode,
} from '../lib/expeditionValidation.ts';
import { formatIsoDateBr } from '../lib/freightClassificationLabels.ts';

export function financialProjection(
  f: UnifiedFreightRecord,
  existing?: FreightRecord
): FreightRecord | null {
  if (
    ['NAO_LIBERADO', 'DEVOLVIDO_EXPEDICAO'].includes(
      f.situacaoMonitoramento || 'NAO_LIBERADO'
    ) ||
    f.situacaoOperacional === 'CANCELADO'
  ) {
    return null;
  }

  const cents = Number(f.valorContratadoCentavos || 0);
  const mode = expeditionPaymentMode(
    f.condicoesPagamento,
    f.configuracaoPagamento,
    cents
  );
  if (!mode || !(cents > 0)) {
    return null;
  }

  const evaluated = buildAndValidatePaymentConfig({
    valorTotalCentavos: cents,
    modoCalculo: f.configuracaoPagamento?.modoCalculo,
    condicoesPagamentoTexto: f.condicoesPagamento || mode,
    configInput: f.configuracaoPagamento,
    defaultVencimentoAdiantamentoIso:
      f.configuracaoPagamento?.vencimentoAdiantamentoIso ||
      f.dataColetaIso ||
      f.liberadoMonitoramentoEm ||
      f.createdAtIso,
    defaultVencimentoSaldoIso:
      f.configuracaoPagamento?.vencimentoSaldoIso ||
      f.entregaComprovadaEm ||
      f.dataEntregaPrevistaIso ||
      f.dataColetaIso ||
      f.createdAtIso,
  });

  const cfg = evaluated.config;
  const advCents = cfg.adiantamentoCentavos;
  const salCents = cfg.saldoCentavos;
  const advPct = cfg.adiantamentoPercentual;
  const salPct = cfg.saldoPercentual;
  const totalBRL = cents / 100;
  const advBRL = advCents / 100;
  const salBRL = salCents / 100;

  const regraTipo: FreightRecord['regraTipo'] =
    Math.abs(advPct - 100) < 0.05 && Math.abs(salPct) < 0.05
      ? 'INTEGRAL_100'
      : Math.abs(advPct - 70) < 0.05 && Math.abs(salPct - 30) < 0.05
      ? '70_30'
      : 'PERSONALIZADO';

  const responsavelNome =
    f.expedicaoResponsavelNome || f.comercialResponsavelNome || f.autorNome || 'Expedição RODOVAR';

  const advParcelaFromUnified = cfg.parcelas.find((p) => p.tipo === 'ADIANTAMENTO');
  const saldoParcelaFromUnified = cfg.parcelas.find((p) => p.tipo !== 'ADIANTAMENTO');

  const unifiedSaysAllPaid = f.situacaoFinanceira === 'PAGO';
  const unifiedSaysAdvPaid = Boolean(
    unifiedSaysAllPaid ||
      f.situacaoFinanceira === 'ADIANTAMENTO_PAGO' ||
      f.situacaoFinanceira === 'PENDENTE_SALDO' ||
      advParcelaFromUnified?.pago
  );
  const unifiedSaysSaldoPaid = Boolean(
    unifiedSaysAllPaid ||
      saldoParcelaFromUnified?.pago ||
      (salCents === 0 && unifiedSaysAdvPaid)
  );
  const unifiedSaysDelivered = Boolean(
    f.situacaoMonitoramento === 'ENTREGUE' ||
      f.situacaoMonitoramento === 'FINALIZADO' ||
      f.entregaComprovadaEm
  );

  const computeStatus = (
    advPaid: boolean,
    salPaid: boolean,
    delivered: boolean
  ): FreightRecord['status'] => {
    if (salPaid && (advPaid || advCents === 0)) return 'Pago';
    if (advPaid) {
      if (salCents === 0) return 'Pago';
      return delivered || f.situacaoFinanceira === 'PENDENTE_SALDO'
        ? 'Pendente Saldo'
        : 'Adiantamento Pago';
    }
    if (f.situacaoFinanceira === 'PENDENTE_SALDO') return 'Pendente Saldo';
    return 'Pendente Adiantamento';
  };

  if (existing) {
    const adiantamentoPago = Boolean(
      existing.adiantamentoPago ||
        existing.adiantamentoVerificacaoStatus === 'PAGAMENTO_CONFIRMADO' ||
        unifiedSaysAdvPaid
    );
    const saldoPago = Boolean(
      existing.saldoPago ||
        existing.saldoVerificacaoStatus === 'PAGAMENTO_CONFIRMADO' ||
        unifiedSaysSaldoPaid ||
        (salCents === 0 && adiantamentoPago)
    );
    const entregaConfirmada = Boolean(existing.entregaConfirmada || unifiedSaysDelivered);
    const entregaConfirmadaEm = existing.entregaConfirmadaEm || f.entregaComprovadaEm || undefined;
    const syncedStatus = computeStatus(adiantamentoPago, saldoPago, entregaConfirmada);

    // Sincronizar status pago nas parcelas da configuração
    const syncedParcelas = cfg.parcelas.map((p) => {
      if (p.tipo === 'ADIANTAMENTO' && adiantamentoPago) {
        return {
          ...p,
          pago: true,
          pagoEmFormatado: existing.adiantamentoPagoEm || p.pagoEmFormatado,
        };
      }
      if (p.tipo !== 'ADIANTAMENTO' && saldoPago) {
        return {
          ...p,
          pago: true,
          pagoEmFormatado: existing.saldoPagoEm || p.pagoEmFormatado,
        };
      }
      return p;
    });

    return {
      ...existing,
      cliente: f.cliente,
      motoristaNome: f.motoristaNome,
      motoristaTelefone: f.motoristaTelefone,
      origem: f.origemCidadeUf,
      destino: f.destinoCidadeUf,
      dataColeta: f.dataColetaIso
        ? formatIsoDateBr(f.dataColetaIso)
        : existing.dataColeta
        ? formatIsoDateBr(existing.dataColeta)
        : '',
      dataEntrega: f.dataEntregaPrevistaIso
        ? formatIsoDateBr(f.dataEntregaPrevistaIso)
        : existing.dataEntrega
        ? formatIsoDateBr(existing.dataEntrega)
        : '',
      valorFreteEmpresa: (f.valorCobradoClienteCentavos || 0) / 100,
      valorFreteMotorista: totalBRL,
      regraTipo,
      regraLabel: cfg.resumoTexto || mode,
      percentualAdiantamento: advPct,
      percentualSaldo: salPct,
      valorTotal: totalBRL,
      valorAdiantamento: adiantamentoPago ? existing.valorAdiantamento : advBRL,
      valorSaldo: saldoPago ? existing.valorSaldo : salBRL,
      favorecido: f.favorecidoPagamento || f.motoristaNome || existing.favorecido || '',
      banco: f.bancoPagamento || existing.banco || '',
      tipoChavePix: (['CPF/CNPJ', 'Celular', 'E-mail', 'Chave Aleatória'].includes(
        f.tipoChavePix || ''
      )
        ? f.tipoChavePix
        : existing.tipoChavePix || 'CPF/CNPJ') as FreightRecord['tipoChavePix'],
      chavePix: f.chavePix || existing.chavePix || '',
      status: syncedStatus,
      adiantamentoPago,
      adiantamentoPagoEm:
        existing.adiantamentoPagoEm || advParcelaFromUnified?.pagoEmFormatado || undefined,
      entregaConfirmada,
      entregaConfirmadaEm,
      saldoPago,
      saldoPagoEm: existing.saldoPagoEm || saldoParcelaFromUnified?.pagoEmFormatado || undefined,
      solicitanteNome: responsavelNome,
      responsavelNome,
      expedicaoResponsavel: f.expedicaoResponsavelNome || existing.expedicaoResponsavel,
      comercialResponsavel: f.comercialResponsavelNome || existing.comercialResponsavel,
      configuracaoPagamento: {
        ...cfg,
        parcelas: syncedParcelas,
      },
      vencimentoAdiantamentoIso: cfg.vencimentoAdiantamentoIso,
      vencimentoSaldoIso: cfg.vencimentoSaldoIso,
      condicaoPagamentoTexto: cfg.resumoTexto || mode,
    };
  }

  const initialAdiantamentoPago = unifiedSaysAdvPaid;
  const initialSaldoPago = unifiedSaysSaldoPaid || (salCents === 0 && initialAdiantamentoPago);
  const initialEntregaConfirmada = unifiedSaysDelivered;
  const initialStatus = computeStatus(
    initialAdiantamentoPago,
    initialSaldoPago,
    initialEntregaConfirmada
  );

  const initialParcelas = cfg.parcelas.map((p) => {
    if (p.tipo === 'ADIANTAMENTO' && initialAdiantamentoPago) {
      return { ...p, pago: true };
    }
    if (p.tipo !== 'ADIANTAMENTO' && initialSaldoPago) {
      return { ...p, pago: true };
    }
    return p;
  });

  return {
    id: f.id,
    code: f.protocol,
    viagemProtocolo: f.viagemProtocolo || undefined,
    createdAtIso: f.createdAtIso,
    createdAtDate: new Date(f.createdAtIso).toLocaleDateString('pt-BR', {
      timeZone: 'America/Bahia',
    }),
    empresaMarca: f.empresaMarca,
    unidadeOperacional: f.unidadeOperacional,
    comercialResponsavel: f.comercialResponsavelNome,
    expedicaoResponsavel: f.expedicaoResponsavelNome || undefined,
    cliente: f.cliente,
    motoristaNome: f.motoristaNome,
    motoristaTelefone: f.motoristaTelefone,
    origem: f.origemCidadeUf,
    destino: f.destinoCidadeUf,
    dataColeta: f.dataColetaIso ? formatIsoDateBr(f.dataColetaIso) : '',
    dataEntrega: f.dataEntregaPrevistaIso ? formatIsoDateBr(f.dataEntregaPrevistaIso) : '',
    valorFreteEmpresa: (f.valorCobradoClienteCentavos || 0) / 100,
    valorFreteMotorista: totalBRL,
    regraTipo,
    regraLabel: cfg.resumoTexto || mode,
    percentualAdiantamento: advPct,
    percentualSaldo: salPct,
    valorTotal: totalBRL,
    valorAdiantamento: advBRL,
    valorSaldo: salBRL,
    favorecido: f.favorecidoPagamento || f.motoristaNome || '',
    banco: f.bancoPagamento || '',
    agencia: '',
    conta: '',
    tipoChavePix: (['CPF/CNPJ', 'Celular', 'E-mail', 'Chave Aleatória'].includes(
      f.tipoChavePix || ''
    )
      ? f.tipoChavePix
      : 'CPF/CNPJ') as FreightRecord['tipoChavePix'],
    chavePix: f.chavePix || '',
    status: initialStatus,
    adiantamentoPago: initialAdiantamentoPago,
    adiantamentoPagoEm: advParcelaFromUnified?.pagoEmFormatado || undefined,
    entregaConfirmada: initialEntregaConfirmada,
    entregaConfirmadaEm: f.entregaComprovadaEm || undefined,
    saldoPago: initialSaldoPago,
    saldoPagoEm: saldoParcelaFromUnified?.pagoEmFormatado || undefined,
    solicitanteNome: responsavelNome,
    responsavelNome,
    configuracaoPagamento: {
      ...cfg,
      parcelas: initialParcelas,
    },
    vencimentoAdiantamentoIso: cfg.vencimentoAdiantamentoIso,
    vencimentoSaldoIso: cfg.vencimentoSaldoIso,
    condicaoPagamentoTexto: cfg.resumoTexto || mode,
    docs: {},
  };
}

