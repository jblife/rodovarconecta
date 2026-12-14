import type { FreightRecord, UnifiedFreightRecord } from '../types/index.ts';
import {
  buildAndValidatePaymentConfig,
  expeditionPaymentMode,
} from '../lib/expeditionValidation.ts';
import { formatIsoDateBr } from '../lib/freightClassificationLabels.ts';
import { apoioPaymentLegs, type ApoioPaymentLeg } from '../lib/monitora2xr.ts';

const ANTES_DA_VIAGEM = new Set(['NOVO_PARA_CARREGAR', 'EM_DESLOCAMENTO_COLETA', 'NO_LOCAL_COLETA', 'AGUARDANDO_EMISSAO']);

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
  // O pedido de adiantamento nasce no Financeiro quando o frete começa a viajar
  // (cards já criados antes continuam sendo atualizados normalmente).
  if (!existing && ANTES_DA_VIAGEM.has(f.situacaoMonitoramento || '')) {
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
      pixPendencia: f.pixPendencia,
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
      monitoramentoResponsavel: f.monitoramentoResponsavelNome || existing.monitoramentoResponsavel,
      monitoramentoResponsavelId: f.monitoramentoResponsavelId || existing.monitoramentoResponsavelId,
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
    monitoramentoResponsavel: f.monitoramentoResponsavelNome || undefined,
    monitoramentoResponsavelId: f.monitoramentoResponsavelId || undefined,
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
    pixPendencia: f.pixPendencia,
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


// ============================================================================
// Pagamento separado por parada (coletas/entregas adicionais com valor próprio)
// ============================================================================
export const PAYMENT_PART_SEPARATOR = '::';

export interface PaymentLeg {
  key: string;
  label: string;
  cidadeUf: string;
  cents: number;
}

/**
 * Quando o Comercial escolhe "pagar separado" e as paradas adicionais têm valor do motorista,
 * o Financeiro recebe um pagamento para cada parada (mesmo motorista). Sem isso, devolve null (tudo junto).
 */
export function paymentLegsFor(f: UnifiedFreightRecord): PaymentLeg[] | null {
  if (f.rpaModo !== 'SEPARADO') return null;
  const extras: PaymentLeg[] = [
    ...(f.multiStopColetas || []).map((s, i) => ({ key: s.id, label: `Coleta adicional ${i + 1}${s.cliente ? ` · ${s.cliente}` : ''}`, cidadeUf: s.cidadeUf, cents: Math.round(Number(s.valorMotoristaCentavos) || 0) })),
    ...(f.multiStopEntregas || []).map((s, i) => ({ key: s.id, label: `Entrega adicional ${i + 1}${s.cliente ? ` · ${s.cliente}` : ''}`, cidadeUf: s.cidadeUf, cents: Math.round(Number(s.valorMotoristaCentavos) || 0) })),
  ].filter((l) => l.cents > 0 && l.key);
  if (!extras.length) return null;
  const total = Math.round(Number(f.valorContratadoCentavos) || 0);
  const extrasSum = extras.reduce((a, l) => a + l.cents, 0);
  const principal = Math.round(Number(f.valorEntregaPrincipalMotoristaCentavos) || 0) || total - extrasSum;
  if (!(principal > 0)) return null;
  return [{ key: 'principal', label: 'Rota principal', cidadeUf: f.destinoCidadeUf, cents: principal }, ...extras];
}

const PAYMENT_STATE_KEYS = [
  'status', 'adiantamentoPago', 'adiantamentoPagoEm', 'codigoTransacaoAdiantamento', 'entregaConfirmada', 'entregaConfirmadaEm',
  'saldoPago', 'saldoPagoEm', 'codigoTransacaoSaldo', 'docs', 'adiantamentoVerificacaoStatus', 'adiantamentoComprovanteId',
  'adiantamentoConfirmadoPorId', 'adiantamentoConfirmadoPorNome', 'adiantamentoConfirmadoEm', 'saldoVerificacaoStatus',
  'saldoComprovanteId', 'saldoConfirmadoPorId', 'saldoConfirmadoPorNome', 'saldoConfirmadoEm', 'comprovantesList',
  'historicoPagamentos', 'canhotoWhatsappEm', 'canhotoWhatsappPor', 'canhotoWhatsappObs', 'observacoes', 'saldoBloqueio',
] as const;

function withShare(rec: FreightRecord, cents: number, existing?: FreightRecord): FreightRecord {
  const advPct = Number(rec.percentualAdiantamento) || 0;
  const adv = Math.round((cents * advPct) / 100);
  const sal = cents - adv;
  const cfg = rec.configuracaoPagamento;
  let parcelas = cfg?.parcelas || [];
  if (cfg && cfg.valorTotalCentavos > 0 && parcelas.length) {
    const ratio = cents / cfg.valorTotalCentavos;
    let used = 0;
    parcelas = parcelas.map((p, i) => {
      const v = i === parcelas.length - 1 ? cents - used : Math.round(p.valorCentavos * ratio);
      used += v;
      return { ...p, valorCentavos: v };
    });
  }
  return {
    ...rec,
    valorTotal: cents / 100,
    valorFreteMotorista: cents / 100,
    valorAdiantamento: rec.adiantamentoPago && existing ? existing.valorAdiantamento : adv / 100,
    valorSaldo: rec.saldoPago && existing ? existing.valorSaldo : sal / 100,
    configuracaoPagamento: cfg ? { ...cfg, valorTotalCentavos: cents, adiantamentoCentavos: adv, saldoCentavos: sal, parcelas } : cfg,
  };
}

/** Todos os registros do Financeiro de um frete: o principal e, se pago separado, um por parada adicional. */
export function projectFinancialRecords(
  f: UnifiedFreightRecord,
  getExisting: (id: string) => FreightRecord | undefined
): FreightRecord[] {
  const main = financialProjection(f, getExisting(f.id));
  if (!main) return [];
  return [...projectStopRecords(f, main, getExisting), ...apoioRecords(f, main, getExisting)];
}

/** Frete descarregado: Entregue (ou depois). Só então chapa, ajudantes e munk vão para o Financeiro. */
export const freightDelivered = (f: UnifiedFreightRecord) =>
  f.situacaoMonitoramento === 'ENTREGUE' || f.situacaoMonitoramento === 'FINALIZADO' || Boolean(f.entregaComprovadaEm);

/** Um pagamento por chapa/ajudante/munk (100% de uma vez, sem saldo e sem canhoto). */
export function apoioRecords(
  f: UnifiedFreightRecord,
  main: FreightRecord,
  getExisting: (id: string) => FreightRecord | undefined
): FreightRecord[] {
  if (!freightDelivered(f) || f.situacaoOperacional === 'CANCELADO') return [];
  return apoioPaymentLegs(f.monitora as any).map((leg: ApoioPaymentLeg) => {
    const id = `${f.id}${PAYMENT_PART_SEPARATOR}${leg.key}`;
    const ex = getExisting(id);
    const base: any = { ...main };
    for (const k of PAYMENT_STATE_KEYS) delete base[k];
    delete base.pagamentoParte;
    delete base.pixPendencia; // chapa, ajudante e munk têm PIX próprio
    const state: any = {};
    if (ex) for (const k of PAYMENT_STATE_KEYS) if ((ex as any)[k] !== undefined) state[k] = (ex as any)[k];
    const pago = Boolean(state.adiantamentoPago || state.adiantamentoVerificacaoStatus === 'PAGAMENTO_CONFIRMADO');
    const venc = (f.entregaComprovadaEm || f.updatedAtIso || f.createdAtIso || '').slice(0, 10);
    const cfg = main.configuracaoPagamento;
    const resumo = `${leg.label} — pagamento único`;
    const rec: FreightRecord = {
      ...base,
      ...state,
      id,
      code: `${main.code}-${leg.tipo === 'MUNK' ? 'MK' : leg.tipo === 'GUINDASTE' ? 'GD' : 'CH'}`,
      pagamentoPaiId: f.id,
      pagamentoApoio: { tipo: leg.tipo, label: leg.label, favorecido: leg.favorecido },
      motoristaNome: leg.favorecido,
      motoristaTelefone: '',
      favorecido: leg.favorecido,
      banco: '',
      tipoChavePix: 'CPF/CNPJ',
      chavePix: leg.pix || '',
      regraTipo: 'INTEGRAL_100',
      regraLabel: resumo,
      condicaoPagamentoTexto: resumo,
      percentualAdiantamento: 100,
      percentualSaldo: 0,
      valorTotal: leg.cents / 100,
      valorFreteMotorista: leg.cents / 100,
      valorFreteEmpresa: 0,
      valorAdiantamento: pago && ex ? ex.valorAdiantamento : leg.cents / 100,
      valorSaldo: 0,
      adiantamentoPago: pago,
      saldoPago: pago,
      entregaConfirmada: true,
      entregaConfirmadaEm: state.entregaConfirmadaEm || main.entregaConfirmadaEm || f.entregaComprovadaEm,
      status: pago ? 'Pago' : 'Pendente Adiantamento',
      docs: state.docs || {},
      vencimentoAdiantamentoIso: venc,
      vencimentoSaldoIso: venc,
      configuracaoPagamento: cfg
        ? {
            ...cfg,
            preset: '100_0',
            resumoTexto: resumo,
            valorTotalCentavos: leg.cents,
            adiantamentoPercentual: 100,
            adiantamentoCentavos: leg.cents,
            vencimentoAdiantamentoIso: venc,
            saldoPercentual: 0,
            saldoCentavos: 0,
            parcelas: [{ id: `${id}-pg`, numero: 1, tipo: 'ADIANTAMENTO', descricao: leg.label, percentual: 100, valorCentavos: leg.cents, vencimentoIso: venc, pago }],
          }
        : cfg,
      observacoes: state.observacoes ?? `${leg.label} do frete ${main.code} (${main.origem} → ${main.destino}). Pagamento separado gerado quando o frete foi entregue.`,
    };
    return rec;
  });
}

function projectStopRecords(
  f: UnifiedFreightRecord,
  main: FreightRecord,
  getExisting: (id: string) => FreightRecord | undefined
): FreightRecord[] {
  const legs = paymentLegsFor(f);
  if (!legs) {
    const { pagamentoParte, ...rest } = main;
    void pagamentoParte;
    return [rest];
  }
  const n = legs.length;
  const out: FreightRecord[] = [
    { ...withShare(main, legs[0].cents, getExisting(f.id)), pagamentoParte: { numero: 1, total: n, label: legs[0].label, cidadeUf: legs[0].cidadeUf } },
  ];
  legs.slice(1).forEach((leg, i) => {
    const id = `${f.id}${PAYMENT_PART_SEPARATOR}${leg.key}`;
    const ex = getExisting(id);
    const base: any = { ...main };
    for (const k of PAYMENT_STATE_KEYS) delete base[k];
    const state: any = {};
    if (ex) for (const k of PAYMENT_STATE_KEYS) if ((ex as any)[k] !== undefined) state[k] = (ex as any)[k];
    const advPct = Number(main.percentualAdiantamento) || 0;
    const advCents = Math.round((leg.cents * advPct) / 100);
    const salCents = leg.cents - advCents;
    const adiantamentoPago = Boolean(state.adiantamentoPago || state.adiantamentoVerificacaoStatus === 'PAGAMENTO_CONFIRMADO' || advCents === 0);
    const saldoPago = Boolean(state.saldoPago || state.saldoVerificacaoStatus === 'PAGAMENTO_CONFIRMADO' || (salCents === 0 && adiantamentoPago));
    const entregaConfirmada = Boolean(main.entregaConfirmada || state.entregaConfirmada);
    const status: FreightRecord['status'] = saldoPago && adiantamentoPago ? 'Pago' : adiantamentoPago ? (entregaConfirmada ? 'Pendente Saldo' : 'Adiantamento Pago') : 'Pendente Adiantamento';
    const rec: FreightRecord = {
      ...base,
      ...state,
      id,
      code: `${main.code}-P${i + 2}`,
      destino: leg.cidadeUf || main.destino,
      pagamentoPaiId: f.id,
      pagamentoParte: { numero: i + 2, total: n, label: leg.label, cidadeUf: leg.cidadeUf },
      adiantamentoPago,
      saldoPago,
      entregaConfirmada,
      entregaConfirmadaEm: state.entregaConfirmadaEm || main.entregaConfirmadaEm,
      status,
      docs: state.docs || {},
      observacoes: state.observacoes ?? `Pagamento separado — ${leg.label}${leg.cidadeUf ? ` (${leg.cidadeUf})` : ''} do frete ${main.code}. Mesmo motorista.`,
    };
    out.push(withShare(rec, leg.cents, ex));
  });
  return out;
}
