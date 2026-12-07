import type {
  FreightPaymentConditionsConfig,
  FreightPaymentInstallment,
  MandatoryFreightDocStatus,
  MandatoryFreightDocType,
  PaymentCalculationMode,
  UnifiedFreightAttachment,
  UnifiedFreightRecord,
} from '../types/index.ts';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function formatBRLFromCentavos(centavos: number): string {
  const safe = Number.isFinite(centavos) ? centavos : 0;
  return (safe / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

/**
 * Parseia texto livre de condição de pagamento (ex.: "70/30", "80/20", "50/50", "100%", "65% Adiantamento / 35% Saldo")
 * e retorna [adiantamentoPct, ...demaisPcts] se válido.
 */
export function parsePercentagesFromPaymentString(raw?: string): number[] | null {
  const text = String(raw || '').trim();
  if (!text) return null;
  const lower = text.toLowerCase();
  if (/integral|100\s*%(\s|$)/.test(lower) && !/\//.test(lower)) {
    return [100];
  }
  const slashMatch = lower.match(/^(\d+(?:[.,]\d+)?)\s*%?\s*\/\s*(\d+(?:[.,]\d+)?)\s*%?$/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1].replace(',', '.'));
    const p2 = Number(slashMatch[2].replace(',', '.'));
    if (Number.isFinite(p1) && Number.isFinite(p2) && p1 >= 0 && p2 >= 0 && Math.abs(p1 + p2 - 100) <= 0.05) {
      return [round2(p1), round2(100 - round2(p1))];
    }
  }
  const pctMatches = Array.from(lower.matchAll(/(\d+(?:[.,]\d+)?)\s*%/g)).map((m) =>
    Number(m[1].replace(',', '.'))
  );
  if (pctMatches.length >= 1) {
    const allValid = pctMatches.every((p) => Number.isFinite(p) && p >= 0 && p <= 100);
    const sum = pctMatches.reduce((acc, p) => acc + p, 0);
    if (allValid && Math.abs(sum - 100) <= 0.05) {
      return pctMatches.map((p) => round2(p));
    }
  }
  return null;
}

/**
 * Constrói e normaliza a configuração de pagamento livre (por percentual ou por valor em R$),
 * garantindo que a soma das parcelas seja exatamente igual ao valor total contratado em centavos.
 */
export function buildAndValidatePaymentConfig(params: {
  valorTotalCentavos: number;
  modoCalculo?: PaymentCalculationMode;
  condicoesPagamentoTexto?: string;
  configInput?: Partial<FreightPaymentConditionsConfig> | null;
  defaultVencimentoAdiantamentoIso?: string;
  defaultVencimentoSaldoIso?: string;
}): {
  valid: boolean;
  errors: string[];
  config: FreightPaymentConditionsConfig;
  resumoTexto: string;
} {
  const errors: string[] = [];
  const totalRaw = Number(params.valorTotalCentavos ?? params.configInput?.valorTotalCentavos ?? 0);
  const valorTotalCentavos = Number.isFinite(totalRaw) ? Math.round(totalRaw) : 0;

  if (valorTotalCentavos < 0) {
    errors.push('O valor contratado com o motorista não pode ser negativo.');
  }

  const modoCalculo: PaymentCalculationMode =
    params.modoCalculo || params.configInput?.modoCalculo || 'PERCENTUAL';

  const inputParcelas = Array.isArray(params.configInput?.parcelas)
    ? params.configInput!.parcelas!
    : [];

  let normalizedParcelas: FreightPaymentInstallment[] = [];

  if (inputParcelas.length > 0) {
    // Validar valores/percentuais negativos nas parcelas informadas
    for (let i = 0; i < inputParcelas.length; i++) {
      const p = inputParcelas[i];
      const pct = Number(p.percentual ?? 0);
      const val = Number(p.valorCentavos ?? 0);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        errors.push(`Parcela #${i + 1} (${p.descricao || p.tipo}): percentual inválido (${p.percentual}%).`);
      }
      if (!Number.isFinite(val) || val < 0) {
        errors.push(`Parcela #${i + 1} (${p.descricao || p.tipo}): valor em reais não pode ser negativo.`);
      }
    }

    if (modoCalculo === 'VALOR') {
      // Usuário informou valores diretamente em centavos (R$)
      let sumCents = 0;
      normalizedParcelas = inputParcelas.map((p, idx) => {
        const rawCents = Math.round(Number(p.valorCentavos || 0));
        sumCents += rawCents;
        const pct =
          valorTotalCentavos > 0 ? round2((rawCents / valorTotalCentavos) * 100) : 0;
        const tipo: FreightPaymentInstallment['tipo'] =
          p.tipo || (idx === 0 ? 'ADIANTAMENTO' : idx === inputParcelas.length - 1 ? 'SALDO' : 'PARCELA');
        return {
          id: p.id || `inst-${idx + 1}`,
          numero: idx + 1,
          tipo,
          descricao:
            p.descricao ||
            (tipo === 'ADIANTAMENTO'
              ? 'Adiantamento na Liberação'
              : tipo === 'SALDO'
              ? 'Saldo na Entrega'
              : `Parcela ${idx + 1}`),
          percentual: pct,
          valorCentavos: Math.max(0, rawCents),
          vencimentoIso: String(p.vencimentoIso || '').trim(),
          condicaoVencimento: String(p.condicaoVencimento || '').trim() || undefined,
          pago: Boolean(p.pago),
          pagoEmIso: p.pagoEmIso,
          pagoEmFormatado: p.pagoEmFormatado,
        };
      });

      if (valorTotalCentavos > 0 && sumCents !== valorTotalCentavos) {
        const diffCents = valorTotalCentavos - sumCents;
        // Se a diferença for de apenas 1 centavo de arredondamento, reconcilia na última parcela ativa; caso contrário, aponta erro
        if (Math.abs(diffCents) <= 1 && normalizedParcelas.length > 0) {
          const lastIdx = normalizedParcelas.length - 1;
          normalizedParcelas[lastIdx].valorCentavos += diffCents;
        } else {
          errors.push(
            `A soma das parcelas (${formatBRLFromCentavos(sumCents)}) deve ser exatamente igual ao valor contratado (${formatBRLFromCentavos(valorTotalCentavos)}).`
          );
        }
      }

      // Ajustar soma de percentuais para fechar 100% quando valorTotalCentavos > 0
      if (valorTotalCentavos > 0 && normalizedParcelas.length > 0 && errors.length === 0) {
        const sumPctExceptLast = normalizedParcelas
          .slice(0, -1)
          .reduce((acc, item) => acc + item.percentual, 0);
        normalizedParcelas[normalizedParcelas.length - 1].percentual = round2(
          Math.max(0, 100 - sumPctExceptLast)
        );
      }
    } else {
      // Modo PERCENTUAL: calcular valorCentavos a partir do percentual e reconciliar arredondamento no saldo/última parcela
      const sumPct = round2(
        inputParcelas.reduce((acc, p) => acc + Number(p.percentual || 0), 0)
      );
      if (Math.abs(sumPct - 100) > 0.05) {
        errors.push(
          `A soma dos percentuais das parcelas (${sumPct.toFixed(2).replace('.', ',')}%) deve totalizar 100%.`
        );
      }

      let allocatedCents = 0;
      normalizedParcelas = inputParcelas.map((p, idx) => {
        const pct = round2(Math.max(0, Number(p.percentual || 0)));
        const isLast = idx === inputParcelas.length - 1;
        const cents = isLast
          ? Math.max(0, valorTotalCentavos - allocatedCents)
          : Math.round((valorTotalCentavos * pct) / 100);
        allocatedCents += cents;
        const tipo: FreightPaymentInstallment['tipo'] =
          p.tipo || (idx === 0 ? 'ADIANTAMENTO' : isLast ? 'SALDO' : 'PARCELA');
        return {
          id: p.id || `inst-${idx + 1}`,
          numero: idx + 1,
          tipo,
          descricao:
            p.descricao ||
            (tipo === 'ADIANTAMENTO'
              ? 'Adiantamento na Liberação'
              : tipo === 'SALDO'
              ? 'Saldo na Entrega'
              : `Parcela ${idx + 1}`),
          percentual: pct,
          valorCentavos: Math.max(0, cents),
          vencimentoIso: String(p.vencimentoIso || '').trim(),
          condicaoVencimento: String(p.condicaoVencimento || '').trim() || undefined,
          pago: Boolean(p.pago),
          pagoEmIso: p.pagoEmIso,
          pagoEmFormatado: p.pagoEmFormatado,
        };
      });
    }
  } else {
    // Construir a partir de adiantamentoPercentual/adiantamentoCentavos ou do texto livre condicoesPagamentoTexto
    const parsedPcts = parsePercentagesFromPaymentString(
      params.condicoesPagamentoTexto || params.configInput?.resumoTexto
    );
    const hasExplicitAdv =
      params.configInput?.adiantamentoPercentual !== undefined ||
      params.configInput?.adiantamentoCentavos !== undefined;

    if (
      !parsedPcts &&
      !hasExplicitAdv &&
      params.condicoesPagamentoTexto !== undefined &&
      String(params.condicoesPagamentoTexto).trim() === ''
    ) {
      errors.push('Informe as condições de pagamento (percentuais ou valores das parcelas).');
    } else if (
      !parsedPcts &&
      !hasExplicitAdv &&
      params.condicoesPagamentoTexto &&
      String(params.condicoesPagamentoTexto).trim().length > 0
    ) {
      // Verifica se o texto tem percentuais inválidos que não somam 100%
      const rawMatches = Array.from(
        String(params.condicoesPagamentoTexto).matchAll(/(-?\d+(?:[.,]\d+)?)\s*%/g)
      ).map((m) => Number(m[1].replace(',', '.')));
      if (rawMatches.length > 0) {
        const sum = rawMatches.reduce((a, b) => a + b, 0);
        if (rawMatches.some((n) => n < 0)) {
          errors.push('Não são permitidos percentuais negativos nas condições de pagamento.');
        } else if (Math.abs(sum - 100) > 0.05) {
          errors.push(
            `Os percentuais informados (${sum.toFixed(2).replace('.', ',')}%) devem somar 100%.`
          );
        }
      }
    }

    let advPct = 70;
    let salPct = 30;
    let advCents = Math.round((valorTotalCentavos * 70) / 100);
    let salCents = Math.max(0, valorTotalCentavos - advCents);

    if (modoCalculo === 'VALOR' && params.configInput?.adiantamentoCentavos !== undefined) {
      advCents = Math.round(Number(params.configInput.adiantamentoCentavos || 0));
      salCents =
        params.configInput.saldoCentavos !== undefined
          ? Math.round(Number(params.configInput.saldoCentavos || 0))
          : Math.max(0, valorTotalCentavos - advCents);
      if (advCents < 0 || salCents < 0) {
        errors.push('Adiantamento e saldo não podem ter valores negativos.');
      }
      if (valorTotalCentavos > 0 && advCents + salCents !== valorTotalCentavos) {
        const diff = valorTotalCentavos - (advCents + salCents);
        if (Math.abs(diff) <= 1) {
          salCents += diff;
        } else {
          errors.push(
            `A soma de Adiantamento (${formatBRLFromCentavos(advCents)}) e Saldo (${formatBRLFromCentavos(salCents)}) deve ser igual ao Valor Contratado (${formatBRLFromCentavos(valorTotalCentavos)}).`
          );
        }
      }
      advPct = valorTotalCentavos > 0 ? round2((advCents / valorTotalCentavos) * 100) : 0;
      salPct = round2(Math.max(0, 100 - advPct));
    } else {
      if (params.configInput?.adiantamentoPercentual !== undefined) {
        advPct = round2(Number(params.configInput.adiantamentoPercentual));
        salPct =
          params.configInput.saldoPercentual !== undefined
            ? round2(Number(params.configInput.saldoPercentual))
            : round2(100 - advPct);
      } else if (parsedPcts && parsedPcts.length > 0) {
        advPct = parsedPcts[0];
        salPct = parsedPcts.length > 1 ? round2(parsedPcts.slice(1).reduce((a, b) => a + b, 0)) : round2(100 - advPct);
      }

      if (advPct < 0 || salPct < 0 || advPct > 100 || salPct > 100) {
        errors.push('Percentuais de adiantamento e saldo devem estar entre 0% e 100%.');
      }
      if (Math.abs(advPct + salPct - 100) > 0.05) {
        errors.push(
          `A soma de Adiantamento (${advPct}%) e Saldo (${salPct}%) deve ser igual a 100%.`
        );
      }
      advCents = Math.round((valorTotalCentavos * Math.max(0, advPct)) / 100);
      salCents = Math.max(0, valorTotalCentavos - advCents);
    }

    const vencAdv =
      String(
        params.configInput?.vencimentoAdiantamentoIso ||
          params.defaultVencimentoAdiantamentoIso ||
          ''
      ).trim();
    const vencSal =
      String(
        params.configInput?.vencimentoSaldoIso ||
          params.defaultVencimentoSaldoIso ||
          ''
      ).trim();

    if (advPct > 0 || advCents > 0 || salPct === 0) {
      normalizedParcelas.push({
        id: 'inst-1',
        numero: 1,
        tipo: 'ADIANTAMENTO',
        descricao: salPct === 0 ? 'Pagamento Integral (100%)' : 'Adiantamento na Liberação',
        percentual: advPct,
        valorCentavos: advCents,
        vencimentoIso: vencAdv,
        condicaoVencimento:
          params.configInput?.condicaoAdiantamento ||
          (salPct === 0 ? 'Pagamento Integral' : 'Na liberação do frete'),
      });
    }
    if (salPct > 0 || salCents > 0) {
      normalizedParcelas.push({
        id: `inst-${normalizedParcelas.length + 1}`,
        numero: normalizedParcelas.length + 1,
        tipo: 'SALDO',
        descricao: 'Saldo na Entrega',
        percentual: salPct,
        valorCentavos: salCents,
        vencimentoIso: vencSal,
        condicaoVencimento:
          params.configInput?.condicaoSaldo || 'Após entrega e conferência do canhoto',
      });
    }
  }

  // Filtrar parcelas zeradas quando houver outra parcela de 100%
  if (normalizedParcelas.length > 1) {
    const nonZero = normalizedParcelas.filter((p) => p.percentual > 0 || p.valorCentavos > 0);
    if (nonZero.length > 0) {
      normalizedParcelas = nonZero.map((p, idx) => ({
        ...p,
        numero: idx + 1,
      }));
    }
  }

  const advItems = normalizedParcelas.filter((p) => p.tipo === 'ADIANTAMENTO');
  const nonAdvItems = normalizedParcelas.filter((p) => p.tipo !== 'ADIANTAMENTO');

  const adiantamentoCentavos =
    advItems.length > 0
      ? advItems.reduce((acc, p) => acc + p.valorCentavos, 0)
      : normalizedParcelas[0]?.valorCentavos || 0;
  const adiantamentoPercentual =
    advItems.length > 0
      ? round2(advItems.reduce((acc, p) => acc + p.percentual, 0))
      : normalizedParcelas[0]?.percentual || 0;

  const saldoCentavos =
    advItems.length > 0
      ? nonAdvItems.reduce((acc, p) => acc + p.valorCentavos, 0)
      : normalizedParcelas.slice(1).reduce((acc, p) => acc + p.valorCentavos, 0);
  const saldoPercentual = round2(Math.max(0, 100 - adiantamentoPercentual));

  const vencimentoAdiantamentoIso =
    advItems[0]?.vencimentoIso || normalizedParcelas[0]?.vencimentoIso || params.configInput?.vencimentoAdiantamentoIso;
  const vencimentoSaldoIso =
    nonAdvItems[nonAdvItems.length - 1]?.vencimentoIso ||
    normalizedParcelas[normalizedParcelas.length - 1]?.vencimentoIso ||
    params.configInput?.vencimentoSaldoIso;

  let preset: FreightPaymentConditionsConfig['preset'] = 'LIVRE';
  if (normalizedParcelas.length <= 2) {
    if (Math.abs(adiantamentoPercentual - 70) < 0.05 && Math.abs(saldoPercentual - 30) < 0.05) {
      preset = '70_30';
    } else if (Math.abs(adiantamentoPercentual - 80) < 0.05 && Math.abs(saldoPercentual - 20) < 0.05) {
      preset = '80_20';
    } else if (Math.abs(adiantamentoPercentual - 50) < 0.05 && Math.abs(saldoPercentual - 50) < 0.05) {
      preset = '50_50';
    } else if (Math.abs(adiantamentoPercentual - 100) < 0.05 && Math.abs(saldoPercentual) < 0.05) {
      preset = '100_0';
    }
  }

  let resumoTexto = '';
  if (preset === '70_30') {
    resumoTexto = '70% Adiantamento / 30% Saldo na Entrega';
  } else if (preset === '80_20') {
    resumoTexto = '80% Adiantamento / 20% Saldo na Entrega';
  } else if (preset === '50_50') {
    resumoTexto = '50% Adiantamento / 50% Saldo na Entrega';
  } else if (preset === '100_0') {
    resumoTexto = 'Integral (100%)';
  } else if (normalizedParcelas.length === 2) {
    const fmtPct = (n: number) => (Number.isInteger(n) ? `${n}%` : `${n.toFixed(1).replace('.', ',')}%`);
    resumoTexto = `${fmtPct(adiantamentoPercentual)} Adiantamento / ${fmtPct(saldoPercentual)} Saldo na Entrega`;
  } else if (normalizedParcelas.length > 2) {
    resumoTexto = normalizedParcelas
      .map((p) => {
        const pctStr = Number.isInteger(p.percentual)
          ? `${p.percentual}%`
          : `${p.percentual.toFixed(1).replace('.', ',')}%`;
        return `${p.descricao}: ${pctStr}`;
      })
      .join(' / ');
  } else if (normalizedParcelas.length === 1) {
    resumoTexto = 'Integral (100%)';
  }

  const config: FreightPaymentConditionsConfig = {
    modoCalculo,
    preset,
    resumoTexto,
    valorTotalCentavos,
    adiantamentoPercentual,
    adiantamentoCentavos,
    vencimentoAdiantamentoIso: vencimentoAdiantamentoIso || undefined,
    condicaoAdiantamento:
      advItems[0]?.condicaoVencimento || params.configInput?.condicaoAdiantamento || undefined,
    saldoPercentual,
    saldoCentavos,
    vencimentoSaldoIso: vencimentoSaldoIso || undefined,
    condicaoSaldo:
      nonAdvItems[nonAdvItems.length - 1]?.condicaoVencimento ||
      params.configInput?.condicaoSaldo ||
      undefined,
    parcelas: normalizedParcelas,
  };

  return {
    valid: errors.length === 0 && resumoTexto.length > 0,
    errors,
    config,
    resumoTexto,
  };
}

/**
 * Retorna a descrição normalizada da condição de pagamento quando válida, ou '' caso inválida/vazia.
 * Suporta qualquer percentual livre (70/30, 80/20, 50/50, 100%, 60/40, 3 parcelas, etc.) ou valores em R$.
 */
export function expeditionPaymentMode(
  value?: string,
  config?: Partial<FreightPaymentConditionsConfig> | null,
  valorContratadoCentavos?: number
): string {
  if (config && (Array.isArray(config.parcelas) || config.adiantamentoPercentual !== undefined || config.adiantamentoCentavos !== undefined)) {
    const total = Number(valorContratadoCentavos ?? config.valorTotalCentavos ?? 0);
    const evaluated = buildAndValidatePaymentConfig({
      valorTotalCentavos: total > 0 ? total : 10000,
      modoCalculo: config.modoCalculo,
      condicoesPagamentoTexto: value || config.resumoTexto,
      configInput: config,
    });
    if (evaluated.valid) {
      return evaluated.resumoTexto;
    }
    return '';
  }

  const raw = String(value || '').trim();
  if (!raw) return '';
  const v = raw.toLowerCase();
  if (/^70\s*%?\s*(?:adiantamento)?\s*\/\s*30\s*%?/.test(v) || /70\s*%.*30\s*%/.test(v)) {
    return '70% Adiantamento / 30% Saldo na Entrega';
  }
  if (/^80\s*%?\s*(?:adiantamento)?\s*\/\s*20\s*%?/.test(v) || /80\s*%.*20\s*%/.test(v)) {
    return '80% Adiantamento / 20% Saldo na Entrega';
  }
  if (/^50\s*%?\s*(?:adiantamento)?\s*\/\s*50\s*%?/.test(v) || /50\s*%.*50\s*%/.test(v)) {
    return '50% Adiantamento / 50% Saldo na Entrega';
  }
  if (/integral|^100\s*%(\s|$)/.test(v) && !/\//.test(v)) {
    return 'Integral (100%)';
  }

  const parsedPcts = parsePercentagesFromPaymentString(raw);
  if (parsedPcts && parsedPcts.length > 0) {
    if (parsedPcts.length === 1 && Math.abs(parsedPcts[0] - 100) < 0.05) {
      return 'Integral (100%)';
    }
    if (parsedPcts.length === 2) {
      const fmt = (n: number) => (Number.isInteger(n) ? `${n}%` : `${n.toFixed(1).replace('.', ',')}%`);
      return `${fmt(parsedPcts[0])} Adiantamento / ${fmt(parsedPcts[1])} Saldo na Entrega`;
    }
    return raw;
  }

  // Se não tiver números negativos nem percentuais inválidos e for texto descritivo explícito sem '%' quebrado
  const rawPctMatches = Array.from(raw.matchAll(/(-?\d+(?:[.,]\d+)?)\s*%/g));
  if (rawPctMatches.length > 0) {
    return '';
  }
  if (/-\s*\d/.test(raw)) {
    return '';
  }
  if (raw.length >= 3) {
    return raw;
  }
  return '';
}

/**
 * Verifica o status da Comprovação da Videochamada:
 * - 'COMPROVADA': possui foto anexada (category === 'COMPROVANTE_VIDEOCHAMADA' ou id === checklistFechamento.videochamadaComprovanteAnexoId)
 * - 'IGNORADO': possui dispensa autorizada ativa (freight.videochamadaDispensa?.ignored === true)
 * - 'LEGADO_CONCLUIDO': frete antigo já liberado/em transporte antes da exigência de foto
 * - 'PENDENTE': ainda sem foto anexada e sem dispensa autorizada
 */
export function getVideochamadaVerificationStatus(
  f?: Partial<UnifiedFreightRecord> | null,
  anexos?: UnifiedFreightAttachment[]
): 'PENDENTE' | 'COMPROVADA' | 'IGNORADO' | 'LEGADO_CONCLUIDO' {
  if (!f) return 'PENDENTE';

  if (f.videochamadaDispensa?.ignored) {
    return 'IGNORADO';
  }

  const c = f.checklistFechamento;
  if (Array.isArray(anexos)) {
    const hasPhoto = anexos.some(
      (a) =>
        a.category === 'COMPROVANTE_VIDEOCHAMADA' ||
        (c?.videochamadaComprovanteAnexoId && a.id === c.videochamadaComprovanteAnexoId)
    );
    if (hasPhoto) {
      return 'COMPROVADA';
    }
  } else if (c?.videochamadaComprovanteAnexoId) {
    return 'COMPROVADA';
  }

  // Compatibilidade com fretes antigos já liberados/concluídos antes da obrigatoriedade de foto
  const alreadyReleasedStatuses = [
    'FECHADO',
    'LIBERADO_MONITORAMENTO',
    'AGUARDANDO_COLETA',
    'EM_TRANSPORTE',
    'CONCLUIDO',
  ];
  if (
    c?.videochamadaRealizada &&
    alreadyReleasedStatuses.includes(String(f.situacaoOperacional || '')) &&
    !f.videochamadaDispensa &&
    !c?.videochamadaComprovanteAnexoId
  ) {
    return 'LEGADO_CONCLUIDO';
  }

  return 'PENDENTE';
}

export function hasVideochamadaProofOrDispensation(
  f?: Partial<UnifiedFreightRecord> | null,
  anexos?: UnifiedFreightAttachment[]
): boolean {
  const status = getVideochamadaVerificationStatus(f, anexos);
  return status === 'COMPROVADA' || status === 'IGNORADO' || status === 'LEGADO_CONCLUIDO';
}

export function effectiveExpeditionChecklist(
  f: UnifiedFreightRecord,
  anexos?: UnifiedFreightAttachment[]
) {
  const c = (f.checklistFechamento || {}) as any;
  const paymentMode = expeditionPaymentMode(
    f.condicoesPagamento,
    f.configuracaoPagamento,
    f.valorContratadoCentavos
  );
  const videochamadaOk = hasVideochamadaProofOrDispensation(f, anexos);
  return {
    ...c,
    motoristaConfirmado:
      !!c.motoristaConfirmado &&
      String(f.motoristaNome || '').trim().length >= 3 &&
      String(f.motoristaCpf || '').replace(/\D/g, '').length === 11 &&
      String(f.motoristaTelefone || '').replace(/\D/g, '').length >= 8,
    veiculoConfirmado:
      !!c.veiculoConfirmado &&
      String(f.placaVeiculo || '').trim().length >= 6 &&
      String(f.veiculoNecessario || '').trim().length >= 2,
    condicoesConferidas:
      !!c.condicoesConferidas &&
      String(f.condicoesOperacionais || '').trim().length >= 3 &&
      !!paymentMode &&
      Number(f.valorContratadoCentavos) > 0 &&
      // Exige documento do motorista/veículo anexado (fretes já liberados antes da regra continuam valendo)
      (!Array.isArray(anexos) || hasDriverDocumentAttachment(anexos) || ['LIBERADO_MONITORAMENTO', 'AGUARDANDO_COLETA', 'EM_TRANSPORTE', 'CONCLUIDO'].includes(String(f.situacaoOperacional || ''))),
    videochamadaRealizada: videochamadaOk,
    ordemColetaEnviadaMotorista:
      !!c.ordemColetaEnviadaMotorista && !!f.ordemCarregamentoNumero,
  };
}

export function expeditionChecklistCount(
  f: UnifiedFreightRecord,
  anexos?: UnifiedFreightAttachment[]
) {
  const c = effectiveExpeditionChecklist(f, anexos);
  return [
    c.motoristaConfirmado,
    c.veiculoConfirmado,
    c.condicoesConferidas && c.documentosConferidos,
    c.videochamadaRealizada,
    c.ordemColetaEnviadaMotorista,
  ].filter(Boolean).length;
}

export function canReleaseWithCollectionOrderOrPending(
  f: UnifiedFreightRecord,
  anexos?: UnifiedFreightAttachment[]
): boolean {
  const c = effectiveExpeditionChecklist(f, anexos);
  return Boolean(
    (f.ordemCarregamentoNumero && c.ordemColetaEnviadaMotorista) || f.ordemColetaPendente
  );
}

/** Documentos do motorista/veículo que liberam a etapa "Condições e documentos conferidos". */
export const DRIVER_DOCUMENT_CATEGORIES = ['DOC_MOTORISTA_CNH_RG', 'DOC_MOTORISTA_ANTT', 'DOC_VEICULO_CRLV', 'DOC_MOTORISTA_RESIDENCIA'] as const;

export function hasDriverDocumentAttachment(anexos?: UnifiedFreightAttachment[]): boolean {
  return Array.isArray(anexos) && anexos.some((a) => (DRIVER_DOCUMENT_CATEGORIES as readonly string[]).includes(a.category));
}

export function expeditionVerificationIssue(
  f: UnifiedFreightRecord,
  key: string,
  anexos?: UnifiedFreightAttachment[]
): { message: string; field: string } | null {
  if (key === 'MOTORISTA') {
    if (String(f.motoristaNome || '').trim().length < 3)
      return { message: 'Informe o nome completo do motorista.', field: 'exp-driver-name' };
    if (String(f.motoristaCpf || '').replace(/\D/g, '').length !== 11)
      return {
        message: 'Complete o CPF do motorista com 11 dígitos na aba Dados Operacionais.',
        field: 'exp-driver-cpf',
      };
    if (String(f.motoristaTelefone || '').replace(/\D/g, '').length < 8)
      return { message: 'Informe o telefone do motorista.', field: 'exp-driver-phone' };
  }
  if (
    key === 'VEICULO' &&
    (String(f.placaVeiculo || '').trim().length < 6 ||
      String(f.veiculoNecessario || '').trim().length < 2)
  )
    return {
      message: 'Informe a placa e o tipo de veículo em Dados Operacionais.',
      field: 'exp-vehicle-plate',
    };
  if (key === 'CONDICOES_DOCS') {
    if (!hasDriverDocumentAttachment(anexos))
      return {
        message: 'Anexe os documentos do motorista/veículo (CNH, CRLV, ANTT…) na aba Anexos antes de confirmar esta conferência.',
        field: 'exp-driver-docs',
      };
    if (String(f.condicoesOperacionais || '').trim().length < 3)
      return {
        message: 'Preencha as condições operacionais antes de confirmar esta conferência.',
        field: 'exp-operational-conditions',
      };
    if (!(f.valorContratadoCentavos > 0))
      return {
        message: 'Informe o valor contratado com o motorista.',
        field: 'exp-driver-value',
      };
    if (
      !expeditionPaymentMode(
        f.condicoesPagamento,
        f.configuracaoPagamento,
        f.valorContratadoCentavos
      )
    )
      return {
        message:
          'Configure condições de pagamento válidas (a soma das parcelas deve corresponder a 100% do valor contratado).',
        field: 'exp-payment-mode',
      };
  }
  if (key === 'VIDEOCHAMADA' && !hasVideochamadaProofOrDispensation(f, anexos)) {
    return {
      message:
        'Anexe a Foto de Comprovação da Videochamada ou registre dispensa autorizada ("Ignorar Etapa") para concluir esta verificação.',
      field: 'exp-videocall-proof',
    };
  }
  if (key === 'ORDEM_ENVIADA' && !f.ordemCarregamentoNumero)
    return {
      message: 'Gere a Ordem de Coleta, envie ao motorista e depois confirme o envio.',
      field: '',
    };
  return null;
}

export const MANDATORY_FREIGHT_DOC_TYPES: readonly MandatoryFreightDocType[] = [
  'CTE',
  'MDFE',
  'RPA',
] as const;

export const MANDATORY_FREIGHT_DOC_LABELS: Record<
  MandatoryFreightDocType,
  { short: string; full: string }
> = {
  CTE: {
    short: 'CT-e',
    full: 'Conhecimento de Transporte Eletrônico (CT-e)',
  },
  MDFE: {
    short: 'MDF-e',
    full: 'Manifesto Eletrônico de Documentos Fiscais (MDF-e)',
  },
  RPA: {
    short: 'RPA',
    full: 'Recibo de Pagamento Autônomo (RPA)',
  },
};

/**
 * Identifica automaticamente o tipo de documento obrigatório (CTE, MDFE, RPA) pelo nome do arquivo,
 * ignorando diferenças entre maiúsculas, minúsculas, espaços, hífens, sublinhados e acentos.
 */
export function classifyMandatoryDocumentByFileName(
  fileName: string
): MandatoryFreightDocType | null {
  const raw = String(fileName || '').trim();
  if (!raw) return null;

  const withoutExt = raw.replace(/\.[a-zA-Z0-9]{2,5}$/, '');
  const normalized = withoutExt
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();

  if (!normalized) return null;

  const padded = ` ${normalized} `;

  const matchesCte =
    /\sCTE(?:\s|\d|$)/.test(padded) ||
    /\sCT\s+E(?:\s|\d|$)/.test(padded) ||
    padded.includes(' CONHECIMENTO DE TRANSPORTE ') ||
    padded.includes(' CONHECIMENTO TRANSPORTE ');

  const matchesMdfe =
    /\sMDFE(?:\s|\d|$)/.test(padded) ||
    /\sMDF\s+E(?:\s|\d|$)/.test(padded) ||
    /\sMANIFESTO(?:\s|\d|$)/.test(padded);

  const matchesRpa =
    /\sRPA(?:\s|\d|$)/.test(padded) ||
    padded.includes(' RECIBO DE PAGAMENTO AUTONOMO ') ||
    padded.includes(' RECIBO PAGAMENTO AUTONOMO ');

  const matched: MandatoryFreightDocType[] = [];
  if (matchesCte) matched.push('CTE');
  if (matchesMdfe) matched.push('MDFE');
  if (matchesRpa) matched.push('RPA');

  if (matched.length !== 1) {
    return null;
  }
  return matched[0];
}

export function computeMandatoryDocumentsStatus(
  freight?: Partial<UnifiedFreightRecord> | null,
  anexos?: UnifiedFreightAttachment[]
): Record<MandatoryFreightDocType, MandatoryFreightDocStatus> {
  const result: Record<MandatoryFreightDocType, MandatoryFreightDocStatus> = {
    CTE: 'PENDENTE',
    MDFE: 'PENDENTE',
    RPA: 'PENDENTE',
  };

  for (const docType of MANDATORY_FREIGHT_DOC_TYPES) {
    const dispensation = freight?.documentosObrigatoriosDispensas?.[docType];
    const isIgnored = Boolean(dispensation?.ignored);
    const isFrotaPropriaRpa =
      docType === 'RPA' && freight?.modalidadeExecucao === 'FROTA_PROPRIA';
    const isCteControlValidated =
      docType === 'CTE' &&
      (freight?.cteControle?.statusFiscal === 'XML_IMPORTADO' ||
        freight?.cteControle?.statusFiscal === 'VALIDADO_INTERNAMENTE');

    if (Array.isArray(anexos)) {
      const matching = anexos.filter((a) => a.category === docType);
      const hasValidated = matching.some((a) => Boolean(a.conferido));
      if (hasValidated || isCteControlValidated) {
        result[docType] = 'VALIDADO';
      } else if (isIgnored || isFrotaPropriaRpa) {
        result[docType] = 'IGNORADO';
      } else if (matching.length > 0 || (docType === 'CTE' && freight?.cteControle?.statusFiscal === 'VINCULADO')) {
        result[docType] = 'ANEXADO';
      } else {
        result[docType] = 'PENDENTE';
      }
    } else if (freight?.documentosObrigatoriosStatus?.[docType] && !isFrotaPropriaRpa && !isCteControlValidated) {
      result[docType] = freight.documentosObrigatoriosStatus[docType];
    } else if (isCteControlValidated) {
      result[docType] = 'VALIDADO';
    } else if (isIgnored || isFrotaPropriaRpa) {
      result[docType] = 'IGNORADO';
    } else {
      result[docType] = 'PENDENTE';
    }
  }

  return result;
}

export function getMissingMandatoryDocumentsErrors(
  freight?: Partial<UnifiedFreightRecord> | null,
  anexos?: UnifiedFreightAttachment[]
): string[] {
  const statuses = computeMandatoryDocumentsStatus(freight, anexos);
  const errors: string[] = [];

  for (const docType of MANDATORY_FREIGHT_DOC_TYPES) {
    const status = statuses[docType];
    const label = MANDATORY_FREIGHT_DOC_LABELS[docType].short;
    if (status === 'PENDENTE') {
      errors.push(
        `Documento obrigatório pendente: ${label} (anexe e valide ou registre dispensa autorizada na aba Anexos)`
      );
    } else if (status === 'ANEXADO') {
      errors.push(
        `Documento obrigatório aguardando validação: ${label} (anexado na aba Anexos, clique em Validar)`
      );
    }
  }

  return errors;
}

/**
 * Avalia o controle de prazo financeiro de uma obrigação (Adiantamento, Parcela ou Saldo):
 * - Dentro do prazo: dotColor = 'blue' (ou 'yellow' se for pendência de saldo), paymentStatus = 'NO_PRAZO'
 * - Vencido há até 24 horas (0 < atraso <= 24h): dotColor = 'yellow' para pendência de saldo (ou 'blue' para demais), paymentStatus = 'VENCIDO'
 * - Atraso superior a 24 horas após o vencimento (atraso > 24h): dotColor = 'red', paymentStatus = 'ATRASADO_CRITICO'
 * - Pago: dotColor = 'blue', paymentStatus = 'PAGO' (encerra alertas de atraso)
 */
/** Prazo para pagar o saldo do motorista depois da entrega (definição da RODOVAR em 03/12/2026). */
export const SALDO_PRAZO_HORAS = 48;

export function evaluateFinancialObligationDeadline(params: {
  vencimentoIso?: string;
  pago?: boolean;
  isPendingSaldo?: boolean;
  criticalThresholdHours?: number;
  nowMs?: number;
}): {
  paymentStatus: 'NO_PRAZO' | 'VENCIDO' | 'ATRASADO_CRITICO' | 'PAGO';
  dotColor: 'blue' | 'yellow' | 'red';
  isOverdue: boolean;
  isCriticalOverdue: boolean;
  isCriticalOverdue24h: boolean;
  criticalThresholdHours: number;
  delayMs: number;
  delayHours: number;
  delayLabel: string;
  vencimentoFormatted: string;
  dueTimestampMs: number | null;
} {
  const nowMs = params.nowMs ?? Date.now();
  const criticalThresholdHours =
    typeof params.criticalThresholdHours === 'number' && params.criticalThresholdHours > 0
      ? params.criticalThresholdHours
      : 24;
  const rawIso = String(params.vencimentoIso || '').trim();

  let dueMs: number | null = null;
  let vencimentoFormatted = 'Não definido';

  if (rawIso) {
    // 1. Formato ISO data simples YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawIso)) {
      const [y, m, d] = rawIso.split('-');
      vencimentoFormatted = `${d}/${m}/${y}`;
      const parsed = Date.parse(`${rawIso}T18:00:00-03:00`);
      dueMs = Number.isNaN(parsed) ? null : parsed;
    } else {
      // 2. Formato brasileiro DD/MM/YYYY ou DD/MM/YYYY HH:mm
      const brMatch = rawIso.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
      if (brMatch) {
        const [, dd, mm, yyyy, hh, min, sec] = brMatch;
        const timePart = hh && min ? `${hh}:${min}:${sec || '00'}` : '18:00:00';
        vencimentoFormatted = hh && min ? `${dd}/${mm}/${yyyy} ${hh}:${min}` : `${dd}/${mm}/${yyyy}`;
        const parsed = Date.parse(`${yyyy}-${mm}-${dd}T${timePart}-03:00`);
        dueMs = Number.isNaN(parsed) ? null : parsed;
      } else {
        const parsed = Date.parse(rawIso);
        if (!Number.isNaN(parsed)) {
          dueMs = parsed;
          vencimentoFormatted = new Date(parsed).toLocaleString('pt-BR', {
            timeZone: 'America/Bahia',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          });
        }
      }
    }
  }

  if (params.pago) {
    return {
      paymentStatus: 'PAGO',
      dotColor: 'blue',
      isOverdue: false,
      isCriticalOverdue: false,
      isCriticalOverdue24h: false,
      criticalThresholdHours,
      delayMs: 0,
      delayHours: 0,
      delayLabel: 'Quitado',
      vencimentoFormatted,
      dueTimestampMs: dueMs,
    };
  }

  if (dueMs === null || nowMs <= dueMs) {
    return {
      paymentStatus: 'NO_PRAZO',
      dotColor: params.isPendingSaldo ? 'yellow' : 'blue',
      isOverdue: false,
      isCriticalOverdue: false,
      isCriticalOverdue24h: false,
      criticalThresholdHours,
      delayMs: 0,
      delayHours: 0,
      delayLabel: params.isPendingSaldo ? 'Saldo pendente (no prazo)' : 'No prazo',
      vencimentoFormatted,
      dueTimestampMs: dueMs,
    };
  }

  const delayMs = nowMs - dueMs;
  const delayHours = round2(delayMs / (1000 * 60 * 60));
  const totalMinutes = Math.max(1, Math.floor(delayMs / (1000 * 60)));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;

  let delayLabel = '';
  if (days > 0) {
    delayLabel = `${days}d ${hours}h em atraso`;
  } else if (hours > 0) {
    delayLabel = `${hours}h ${mins}min em atraso`;
  } else {
    delayLabel = `${mins}min em atraso`;
  }

  const thresholdMs = criticalThresholdHours * 60 * 60 * 1000;
  const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
  if (delayMs > thresholdMs) {
    return {
      paymentStatus: 'ATRASADO_CRITICO',
      dotColor: 'red',
      isOverdue: true,
      isCriticalOverdue: true,
      isCriticalOverdue24h: delayMs > TWENTY_FOUR_HOURS_MS,
      criticalThresholdHours,
      delayMs,
      delayHours,
      delayLabel,
      vencimentoFormatted,
      dueTimestampMs: dueMs,
    };
  }

  // Até o limite crítico após o vencimento: amarelo para pendência de saldo, azul para demais obrigações
  return {
    paymentStatus: 'VENCIDO',
    dotColor: params.isPendingSaldo ? 'yellow' : 'blue',
    isOverdue: true,
    isCriticalOverdue: false,
    isCriticalOverdue24h: false,
    criticalThresholdHours,
    delayMs,
    delayHours,
    delayLabel,
    vencimentoFormatted,
    dueTimestampMs: dueMs,
  };
}

export type FreightSaldoAlertLevel = 'NONE' | 'PENDENTE_SALDO' | 'SALDO_ATRASADO_24H';

export interface FreightSaldoAlertResult {
  level: FreightSaldoAlertLevel;
  isSaldoOverdue24h: boolean;
  isSaldoPending: boolean;
  dueDateRef?: string;
  vencimentoFormatted: string;
  delayLabel: string;
  delayHours: number;
}

/**
 * Avalia o status visual e de alerta de SALDO de um frete (tanto UnifiedFreightRecord quanto FreightRecord):
 * - SALDO_ATRASADO_24H (Vermelho): saldo não quitado com prazo vencido há mais de 24 horas.
 * - PENDENTE_SALDO (Amarelo): frete com pendência de saldo (aguardando pagamento de saldo ou vencido há até 24h).
 * - NONE: frete cancelado, pago integralmente ou sem pendência de saldo.
 */
export function evaluateFreightSaldoAlert(
  freight: {
    situacaoOperacional?: string;
    situacaoMonitoramento?: string;
    situacaoFinanceira?: string;
    status?: string;
    saldoPago?: boolean;
    adiantamentoPago?: boolean;
    valorSaldo?: number;
    percentualSaldo?: number;
    regraTipo?: string;
    condicoesPagamento?: string;
    configuracaoPagamento?: FreightPaymentConditionsConfig;
    vencimentoSaldoIso?: string;
    entregaComprovadaEm?: string;
    entregaConfirmada?: boolean;
    entregaConfirmadaEm?: string;
    dataEntregaPrevistaIso?: string;
    dataEntrega?: string;
  },
  nowMs?: number
): FreightSaldoAlertResult {
  const noneResult: FreightSaldoAlertResult = {
    level: 'NONE',
    isSaldoOverdue24h: false,
    isSaldoPending: false,
    vencimentoFormatted: 'Não definido',
    delayLabel: '',
    delayHours: 0,
  };

  if (!freight) return noneResult;

  if (
    freight.situacaoOperacional === 'CANCELADO' ||
    freight.situacaoMonitoramento === 'CANCELADO' ||
    freight.situacaoFinanceira === 'PAGO' ||
    freight.status === 'Pago' ||
    freight.saldoPago === true
  ) {
    return noneResult;
  }

  // Verifica se o frete realmente possui parcela de saldo em aberto
  const saldoParcela = freight.configuracaoPagamento?.parcelas?.find(
    (p) => p.tipo === 'SALDO' || (p.tipo !== 'ADIANTAMENTO' && !p.pago)
  );
  if (saldoParcela && saldoParcela.pago) {
    return noneResult;
  }

  // Pagamento de chapa/ajudante/munk: pagamento único, sem saldo
  if ((freight as any).pagamentoApoio) {
    return noneResult;
  }

  const isIntegralPaidOnly =
    (freight.regraTipo === 'INTEGRAL_100' && freight.adiantamentoPago) ||
    (typeof freight.percentualSaldo === 'number' &&
      freight.percentualSaldo <= 0 &&
      freight.adiantamentoPago);
  if (isIntegralPaidOnly) {
    return noneResult;
  }

  const hasSaldoComponent = Boolean(
    freight.situacaoFinanceira === 'PENDENTE_SALDO' ||
      freight.status === 'Pendente Saldo' ||
      (saldoParcela && saldoParcela.valorCentavos > 0 && !saldoParcela.pago) ||
      (typeof freight.valorSaldo === 'number' && freight.valorSaldo > 0) ||
      (typeof freight.percentualSaldo === 'number' && freight.percentualSaldo > 0) ||
      (freight.configuracaoPagamento?.saldoCentavos || 0) > 0 ||
      expeditionPaymentMode(freight.condicoesPagamento) !== 'Integral (100%)'
  );

  if (!hasSaldoComponent) {
    return noneResult;
  }

  const isDeliveredOrFinalized = Boolean(
    freight.situacaoMonitoramento === 'ENTREGUE' ||
      freight.situacaoMonitoramento === 'FINALIZADO' ||
      freight.entregaConfirmada ||
      freight.entregaComprovadaEm ||
      freight.entregaConfirmadaEm
  );

  const hasPendingSaldoState = Boolean(
    freight.situacaoFinanceira === 'PENDENTE_SALDO' ||
      freight.situacaoFinanceira === 'ADIANTAMENTO_PAGO' ||
      freight.status === 'Pendente Saldo' ||
      freight.status === 'Adiantamento Pago' ||
      isDeliveredOrFinalized
  );

  // Referência de vencimento do saldo:
  // Prioriza vencimento explícito do saldo; se entregue sem vencimento explícito, usa a data/hora da entrega comprovada; por fim previsão de entrega.
  const explicitSaldoDue =
    saldoParcela?.vencimentoIso ||
    freight.configuracaoPagamento?.vencimentoSaldoIso ||
    freight.vencimentoSaldoIso;

  const deliveryRef = freight.entregaComprovadaEm || freight.entregaConfirmadaEm;

  let dueDateRef = explicitSaldoDue || deliveryRef || freight.dataEntregaPrevistaIso;

  // Se já foi entregue e o vencimento explícito é apenas data anterior ou ausente, garantimos que o relógio de 24h conte corretamente
  if (!dueDateRef && freight.dataEntrega && /^\d{2}\/\d{2}\/\d{4}/.test(freight.dataEntrega)) {
    dueDateRef = freight.dataEntrega;
  }

  const deadline = evaluateFinancialObligationDeadline({
    vencimentoIso: dueDateRef,
    pago: false,
    isPendingSaldo: hasPendingSaldoState,
    criticalThresholdHours: SALDO_PRAZO_HORAS,
    nowMs,
  });

  if (deadline.isCriticalOverdue24h) {
    return {
      level: 'SALDO_ATRASADO_24H',
      isSaldoOverdue24h: true,
      isSaldoPending: true,
      dueDateRef,
      vencimentoFormatted: deadline.vencimentoFormatted,
      delayLabel: deadline.delayLabel,
      delayHours: deadline.delayHours,
    };
  }

  if (hasPendingSaldoState || deadline.isOverdue) {
    return {
      level: 'PENDENTE_SALDO',
      isSaldoOverdue24h: false,
      isSaldoPending: true,
      dueDateRef,
      vencimentoFormatted: deadline.vencimentoFormatted,
      delayLabel: deadline.delayLabel,
      delayHours: deadline.delayHours,
    };
  }

  return noneResult;
}

export type FreightAdiantamentoAlertLevel =
  | 'NONE'
  | 'ADIANTAMENTO_PENDENTE'
  | 'ADIANTAMENTO_ATRASADO_6H';

export interface FreightAdiantamentoAlertResult {
  level: FreightAdiantamentoAlertLevel;
  isAdiantamentoOverdue6h: boolean;
  isAdiantamentoPending: boolean;
  dueDateRef?: string;
  vencimentoFormatted: string;
  delayLabel: string;
  delayHours: number;
}

/**
 * Avalia o status visual e de alerta de ADIANTAMENTO de um frete (UnifiedFreightRecord ou FreightRecord):
 * - ADIANTAMENTO_ATRASADO_6H (Vermelho): adiantamento não quitado com mais de 6 horas de atraso após o vencimento.
 * - ADIANTAMENTO_PENDENTE: adiantamento ainda em aberto (no prazo ou vencido há até 6h).
 * - NONE: frete cancelado, adiantamento já pago ou sem parcela de adiantamento.
 */
export function evaluateFreightAdiantamentoAlert(
  freight: {
    situacaoOperacional?: string;
    situacaoMonitoramento?: string;
    situacaoFinanceira?: string;
    status?: string;
    adiantamentoPago?: boolean;
    valorAdiantamento?: number;
    percentualAdiantamento?: number;
    condicoesPagamento?: string;
    configuracaoPagamento?: FreightPaymentConditionsConfig;
    vencimentoAdiantamentoIso?: string;
    dataColetaIso?: string;
    dataColeta?: string;
    liberadoMonitoramentoEm?: string;
    createdAtIso?: string;
  },
  nowMs?: number
): FreightAdiantamentoAlertResult {
  const noneResult: FreightAdiantamentoAlertResult = {
    level: 'NONE',
    isAdiantamentoOverdue6h: false,
    isAdiantamentoPending: false,
    vencimentoFormatted: 'Não definido',
    delayLabel: '',
    delayHours: 0,
  };

  if (!freight) return noneResult;

  if (
    freight.situacaoOperacional === 'CANCELADO' ||
    freight.situacaoMonitoramento === 'CANCELADO' ||
    freight.situacaoFinanceira === 'PAGO' ||
    freight.situacaoFinanceira === 'ADIANTAMENTO_PAGO' ||
    freight.situacaoFinanceira === 'PENDENTE_SALDO' ||
    freight.status === 'Pago' ||
    freight.status === 'Adiantamento Pago' ||
    freight.status === 'Pendente Saldo' ||
    freight.adiantamentoPago === true
  ) {
    return noneResult;
  }

  const adiantParcela = freight.configuracaoPagamento?.parcelas?.find(
    (p) => p.tipo === 'ADIANTAMENTO'
  );
  if (adiantParcela && adiantParcela.pago) {
    return noneResult;
  }

  const hasAdiantComponent = Boolean(
    freight.situacaoFinanceira === 'PENDENTE_ADIANTAMENTO' ||
      freight.status === 'Pendente Adiantamento' ||
      (adiantParcela && adiantParcela.valorCentavos > 0 && !adiantParcela.pago) ||
      (typeof freight.valorAdiantamento === 'number' && freight.valorAdiantamento > 0) ||
      (typeof freight.percentualAdiantamento === 'number' && freight.percentualAdiantamento > 0) ||
      (freight.configuracaoPagamento?.adiantamentoCentavos || 0) > 0
  );

  if (!hasAdiantComponent) {
    return noneResult;
  }

  const dueDateRef =
    adiantParcela?.vencimentoIso ||
    freight.configuracaoPagamento?.vencimentoAdiantamentoIso ||
    freight.vencimentoAdiantamentoIso ||
    freight.dataColetaIso ||
    freight.dataColeta ||
    freight.liberadoMonitoramentoEm ||
    freight.createdAtIso;

  const deadline = evaluateFinancialObligationDeadline({
    vencimentoIso: dueDateRef,
    pago: false,
    isPendingSaldo: false,
    criticalThresholdHours: 6,
    nowMs,
  });

  if (deadline.isCriticalOverdue) {
    return {
      level: 'ADIANTAMENTO_ATRASADO_6H',
      isAdiantamentoOverdue6h: true,
      isAdiantamentoPending: true,
      dueDateRef,
      vencimentoFormatted: deadline.vencimentoFormatted,
      delayLabel: deadline.delayLabel,
      delayHours: deadline.delayHours,
    };
  }

  return {
    level: 'ADIANTAMENTO_PENDENTE',
    isAdiantamentoOverdue6h: false,
    isAdiantamentoPending: true,
    dueDateRef,
    vencimentoFormatted: deadline.vencimentoFormatted,
    delayLabel: deadline.delayLabel,
    delayHours: deadline.delayHours,
  };
}



