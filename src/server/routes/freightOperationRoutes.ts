// Rotas de fretes extraídas do unifiedFreightEngine.ts (divisão em módulos, nov/2026). Mesma lógica.
import { applyMerchandiseCheck } from '../merchandiseCheck.ts';
import { firstInvalidDoc } from '../../lib/brDocs.ts';
import type { Express } from 'express';
import type { FreightRouteContext } from './freightRouteContext.ts';
import { MANDATORY_FREIGHT_DOC_LABELS, MANDATORY_FREIGHT_DOC_TYPES, buildAndValidatePaymentConfig, effectiveExpeditionChecklist, expeditionPaymentMode, formatBRLFromCentavos, hasDriverDocumentAttachment, hasVideochamadaProofOrDispensation } from '../../lib/expeditionValidation.ts';
import { formatIsoDateBr } from '../../lib/freightClassificationLabels.ts';
import { canAccessComercialFreights, canAccessExpedicaoFreights, canAccessMonitoramentoFreights, canOperateMonitoring, canViewFreightTeam, hasPagePermission } from '../../lib/permissions.ts';
import type { Employee, FreightCommercialOrigin, FreightExecutionModality, FreightPaymentConditionsConfig, MandatoryDocDispensation, MandatoryFreightDocType, MonitoringFreightStatus, VideochamadaStageDispensation } from '../../types/index.ts';
import { getOrLoadLogisticsHubState } from '../logisticsHubEngine.ts';
import { EMISSION_DOC_LABEL, emissionPendingDocs, needsBaixa, newEmissionRecord } from '../../lib/documentEmission.ts';
import { formatSaoPauloDateTime } from '../saoPauloTime.ts';
import type { Response } from 'express';

export function registerFreightOperationRoutes(app: Express, ctx: FreightRouteContext): void {
  const {
    COMPANY_OFFICIAL_PROFILES,
    allocateNextOrderNumber,
    appendHistoryEntry,
    appendServerAuditLog,
    checkIdempotency,
    evaluateFreightMarginAlert,
    freightsIndex,
    getAllServerUsers,
    getOrCreateSubDoc,
    isDeliveryProofAttachment,
    persistFreightAndSubDoc,
    propagateCustomerDataAcrossMatchingFreights,
    pushFreightNotification,
    requireApprovedSession,
    sanitizeFreightForUser,
    storeIdempotentResponse,
    syncFinancialDeadlineNotifications,
    syncSubDocCounters,
  } = ctx;

  // --------------------------------------------------------------------------
  // 9. EXPEDIÇÃO: UPDATE OPERATIONAL DATA, COMPLETE COMMERCIAL GAPS & 5 VERIFICATIONS
  // --------------------------------------------------------------------------
  app.put(
    [
      '/api/meus-fretes/:freightId/operational-data',
      '/api/meus-fretes/:freightId/operational',
    ],
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      const isAssignedOrManager =
        freight.expedicaoResponsavelId === user.id || canViewFreightTeam(user);
      if (!canAccessExpedicaoFreights(user) || !isAssignedOrManager) {
        res.status(403).json({
          error: 'Permissão negada: você só pode editar fretes atribuídos à sua fila da Expedição.',
          code: 'FORBIDDEN_EXPEDICAO_UPDATE',
        });
        return;
      }

      if (
        freight.situacaoOperacional === 'CONCLUIDO' ||
        freight.situacaoOperacional === 'CANCELADO' ||
        freight.situacaoMonitoramento === 'FINALIZADO'
      ) {
        res.status(409).json({
          error: 'Operação já finalizada ou cancelada. Não é permitido alterar dados operacionais.',
          code: 'TERMINAL_STATE_LOCKED',
        });
        return;
      }

      const body = req.body || {};
      if (app.locals.checkDriverBinding && ['motoristaCpf','motoristaNome','motoristaTelefone'].some(field=>body[field]!==undefined) && !app.locals.checkDriverBinding(req,res,body.motoristaCpf??freight.motoristaCpf??'')) return;
      // Documentos do motorista e do veículo precisam ser válidos (não aceita números inventados)
      {
        const docErr = firstInvalidDoc([
          { label: 'CPF do motorista', kind: 'cpf', value: body.motoristaCpf },
          { label: 'Telefone do motorista', kind: 'phone', value: body.motoristaTelefone },
          { label: 'Placa do veículo', kind: 'placa', value: body.placaVeiculo },
          { label: 'Placa da carreta', kind: 'placa', value: body.placaCarreta },
          { label: 'CPF/CNPJ do proprietário', kind: 'cpfCnpj', value: body.transportadorDocumento },
        ]);
        if (docErr) {
          res.status(400).json({ error: docErr, code: 'INVALID_DOCUMENT' });
          return;
        }
      }

      if (body.enderecoEntrega !== undefined && String(body.enderecoEntrega).trim() !== (freight.enderecoEntrega || '')) {
        res.status(403).json({error:'O endereço detalhado de entrega deve ser registrado pelo Monitoramento.',code:'DELIVERY_ADDRESS_MONITORING_ONLY'});
        return;
      }

      const idemKey = checkIdempotency(req, res, user.id);
      if (idemKey === '__HANDLED__') return;

      if (typeof body.baseRevision === 'number' && body.baseRevision !== freight.revision) {
        res.status(409).json({
          error: 'Conflito de revisão detectado. Recarregue os dados atualizados do frete.',
          code: 'REVISION_CONFLICT',
          currentRevision: freight.revision,
          freight: sanitizeFreightForUser(freight, user),
        });
        return;
      }

      const sp = formatSaoPauloDateTime();
      const wasAlreadyReleasedToMonitoring =
        freight.situacaoOperacional === 'LIBERADO_MONITORAMENTO';
      const changedPostReleaseFields: string[] = [];

      // Allow Expedição to complete/refine collection & delivery addresses, instructions, cargo details, dates
      if (body.enderecoColeta !== undefined) {
        const nextVal = String(body.enderecoColeta).trim().slice(0, 240);
        if (wasAlreadyReleasedToMonitoring && nextVal !== freight.enderecoColeta) {
          changedPostReleaseFields.push('Endereço de coleta');
        }
        freight.enderecoColeta = nextVal;
      }
      if (body.instrucoesColetaEntrega !== undefined) {
        freight.instrucoesColetaEntrega =
          String(body.instrucoesColetaEntrega).trim().slice(0, 1000) || undefined;
      }
      if (body.clienteContato !== undefined) {
        freight.clienteContato = String(body.clienteContato).trim().slice(0, 80) || undefined;
      }
      if (body.tipoCarga !== undefined && String(body.tipoCarga).trim()) {
        freight.tipoCarga = String(body.tipoCarga).trim().slice(0, 120);
      }
      if (body.pesoKg !== undefined) {
        freight.pesoKg = Math.max(0, Number(body.pesoKg) || 0);
      }
      if (body.volumes !== undefined) {
        freight.volumes = Math.max(0, Math.round(Number(body.volumes) || 0));
      }
      if (body.veiculoNecessario !== undefined) {
        freight.veiculoNecessario = String(body.veiculoNecessario).trim().slice(0, 100);
      }
      if (body.dataColetaIso !== undefined && String(body.dataColetaIso).trim()) {
        freight.dataColetaIso = String(body.dataColetaIso).slice(0, 10);
      }
      if (body.janelaColetaInicio !== undefined) {
        freight.janelaColetaInicio = String(body.janelaColetaInicio).slice(0, 5);
      }
      if (body.janelaColetaFim !== undefined) {
        freight.janelaColetaFim = String(body.janelaColetaFim).slice(0, 5);
      }
      if (body.dataEntregaPrevistaIso !== undefined && String(body.dataEntregaPrevistaIso).trim()) {
        freight.dataEntregaPrevistaIso = String(body.dataEntregaPrevistaIso).slice(0, 10);
      }
      if (body.janelaEntregaInicio !== undefined) {
        freight.janelaEntregaInicio = String(body.janelaEntregaInicio).slice(0, 5);
      }
      if (body.janelaEntregaFim !== undefined) {
        freight.janelaEntregaFim = String(body.janelaEntregaFim).slice(0, 5);
      }

      // Classificação de origem/modalidade e vínculo com Frota Própria Rodovar
      if (
        body.origemComercial &&
        ['FRETEBRAS', 'CLIENTE_DIRETO', 'CONTRATO', 'OUTRAS_ORIGENS'].includes(body.origemComercial)
      ) {
        freight.origemComercial = body.origemComercial as FreightCommercialOrigin;
      }
      if (
        body.modalidadeExecucao &&
        ['FROTA_PROPRIA', 'TRANSPORTADOR_TERCEIRIZADO', 'MOTORISTA_AUTONOMO', 'VEICULO_CONTRATADO'].includes(
          body.modalidadeExecucao
        )
      ) {
        freight.modalidadeExecucao = body.modalidadeExecucao as FreightExecutionModality;
      }
      if (body.veiculoFrotaId !== undefined) {
        const nextFleetId = String(body.veiculoFrotaId || '').trim() || undefined;
        if (nextFleetId) {
          const hub = getOrLoadLogisticsHubState();
          const fleetVehicle = hub.fleetVehicles.find((v) => v.id === nextFleetId);
          if (!fleetVehicle) {
            res.status(400).json({
              error: 'Veículo da Frota Rodovar selecionado não encontrado.',
              code: 'FLEET_VEHICLE_NOT_FOUND',
            });
            return;
          }
          if (
            fleetVehicle.statusOperacional === 'MANUTENCAO' ||
            fleetVehicle.statusOperacional === 'QUEBRADO' ||
            fleetVehicle.statusOperacional === 'INDISPONIVEL'
          ) {
            res.status(409).json({
              error: `O veículo ${fleetVehicle.codigoInterno} (${fleetVehicle.placa}) está com a situação "${fleetVehicle.statusOperacional}" e não pode ser vinculado a este frete.`,
              code: 'FLEET_VEHICLE_UNAVAILABLE',
            });
            return;
          }
          freight.veiculoFrotaId = fleetVehicle.id;
          freight.modalidadeExecucao = 'FROTA_PROPRIA';
          if (!body.placaVeiculo) freight.placaVeiculo = fleetVehicle.placa;
          if (!body.placaCarreta && fleetVehicle.placaCarreta) {
            freight.placaCarreta = fleetVehicle.placaCarreta;
          }
          if (!body.motoristaNome && fleetVehicle.motoristaResponsavelNome) {
            freight.motoristaNome = fleetVehicle.motoristaResponsavelNome;
          }
          if (!body.motoristaCpf && fleetVehicle.motoristaResponsavelCpf) {
            freight.motoristaCpf = fleetVehicle.motoristaResponsavelCpf;
          }
          if (!body.motoristaTelefone && fleetVehicle.motoristaResponsavelTelefone) {
            freight.motoristaTelefone = fleetVehicle.motoristaResponsavelTelefone;
          }
          if (!body.transportadorNome) {
            freight.transportadorNome = 'RODOVAR LOGÍSTICA — FROTA PRÓPRIA';
          }
        } else {
          freight.veiculoFrotaId = undefined;
        }
      }

      // Driver, carrier, plates, contracted value & payment conditions
      if (body.transportadorNome !== undefined) {
        freight.transportadorNome = String(body.transportadorNome).trim().slice(0, 140) || undefined;
      }
      if (body.transportadorDocumento !== undefined) {
        freight.transportadorDocumento =
          String(body.transportadorDocumento).trim().slice(0, 30) || undefined;
      }
      if (body.motoristaNome !== undefined) {
        const nextVal = String(body.motoristaNome).trim().slice(0, 120) || undefined;
        if (wasAlreadyReleasedToMonitoring && nextVal !== freight.motoristaNome) {
          changedPostReleaseFields.push(`Motorista (${freight.motoristaNome || '—'} → ${nextVal || '—'})`);
        }
        freight.motoristaNome = nextVal;
      }
      if (body.motoristaCpf !== undefined) {
        freight.motoristaCpf = String(body.motoristaCpf).trim().slice(0, 20) || undefined;
      }
      if (body.motoristaTelefone !== undefined) {
        freight.motoristaTelefone = String(body.motoristaTelefone).trim().slice(0, 30) || undefined;
      }
      if (body.placaVeiculo !== undefined) {
        const nextVal = String(body.placaVeiculo).trim().toUpperCase().slice(0, 12) || undefined;
        if (wasAlreadyReleasedToMonitoring && nextVal !== freight.placaVeiculo) {
          changedPostReleaseFields.push(`Placa (${freight.placaVeiculo || '—'} → ${nextVal || '—'})`);
        }
        freight.placaVeiculo = nextVal;
      }
      if (body.placaCarreta !== undefined) {
        freight.placaCarreta =
          String(body.placaCarreta).trim().toUpperCase().slice(0, 12) || undefined;
      }
      const prevValorContratadoCentavos = Number(freight.valorContratadoCentavos || 0);
      const prevCondicoesPagamento = freight.condicoesPagamento || '';
      const prevConfigPagamento = freight.configuracaoPagamento
        ? JSON.parse(JSON.stringify(freight.configuracaoPagamento))
        : undefined;

      if (body.valorContratadoCentavos !== undefined) {
        const rawVal = Number(body.valorContratadoCentavos);
        if (!Number.isFinite(rawVal) || rawVal < 0) {
          res.status(400).json({
            error: 'O valor contratado com o motorista não pode ser negativo.',
            code: 'NEGATIVE_CONTRACTED_VALUE',
          });
          return;
        }
        freight.valorContratadoCentavos = Math.round(rawVal);
      }
      if (body.condicoesOperacionais !== undefined) {
        freight.condicoesOperacionais = String(body.condicoesOperacionais).trim().slice(0, 1000);
      }
      if (body.condicoesPagamento !== undefined) {
        freight.condicoesPagamento =
          String(body.condicoesPagamento).trim().slice(0, 600) || undefined;
      }

      // Validação e cálculo automático de Condições de Pagamento livres (percentuais ou valores em R$)
      if (
        body.configuracaoPagamento !== undefined ||
        body.condicoesPagamento !== undefined ||
        body.valorContratadoCentavos !== undefined
      ) {
        const inputConfig =
          body.configuracaoPagamento && typeof body.configuracaoPagamento === 'object'
            ? (body.configuracaoPagamento as Partial<FreightPaymentConditionsConfig>)
            : freight.configuracaoPagamento;

        const hasPaymentInput =
          Boolean(inputConfig) ||
          Boolean(freight.condicoesPagamento && freight.condicoesPagamento.trim().length > 0);

        if (hasPaymentInput) {
          const evaluatedPayment = buildAndValidatePaymentConfig({
            valorTotalCentavos: freight.valorContratadoCentavos,
            modoCalculo: inputConfig?.modoCalculo,
            condicoesPagamentoTexto: freight.condicoesPagamento,
            configInput: inputConfig,
            defaultVencimentoAdiantamentoIso:
              inputConfig?.vencimentoAdiantamentoIso ||
              freight.dataColetaIso ||
              freight.liberadoMonitoramentoEm ||
              freight.createdAtIso,
            defaultVencimentoSaldoIso:
              inputConfig?.vencimentoSaldoIso ||
              freight.dataEntregaPrevistaIso ||
              freight.dataColetaIso ||
              freight.createdAtIso,
          });

          if (!evaluatedPayment.valid && body.configuracaoPagamento !== undefined) {
            res.status(400).json({
              error:
                evaluatedPayment.errors[0] ||
                'Condições de pagamento inconsistentes. Verifique os percentuais e valores das parcelas.',
              code: 'INVALID_PAYMENT_CONDITIONS',
              errors: evaluatedPayment.errors,
            });
            return;
          }

          if (evaluatedPayment.valid) {
            // Preservar flags de parcelas já pagas anteriormente
            if (prevConfigPagamento && Array.isArray(prevConfigPagamento.parcelas)) {
              evaluatedPayment.config.parcelas = evaluatedPayment.config.parcelas.map((p, idx) => {
                const prevP =
                  prevConfigPagamento.parcelas.find((old: any) => old.id === p.id || old.tipo === p.tipo) ||
                  prevConfigPagamento.parcelas[idx];
                if (prevP?.pago) {
                  return {
                    ...p,
                    pago: true,
                    pagoEmIso: prevP.pagoEmIso,
                    pagoEmFormatado: prevP.pagoEmFormatado,
                  };
                }
                return p;
              });
            }
            freight.configuracaoPagamento = evaluatedPayment.config;
            freight.condicoesPagamento = evaluatedPayment.resumoTexto;
          }
        }
      }

      if (body.favorecidoPagamento !== undefined) {
        freight.favorecidoPagamento =
          String(body.favorecidoPagamento).trim().slice(0, 140) || undefined;
      }
      if (body.bancoPagamento !== undefined) {
        freight.bancoPagamento = String(body.bancoPagamento).trim().slice(0, 100) || undefined;
      }
      if (body.tipoChavePix !== undefined) {
        freight.tipoChavePix = String(body.tipoChavePix).trim().slice(0, 40) || undefined;
      }
      if (body.chavePix !== undefined) {
        freight.chavePix = String(body.chavePix).trim().slice(0, 140) || undefined;
      }
      // PIX do chapa/ajudante combinado no frete: opcional, confirmado pela Expedição quando souber o dado.
      if ((body.equipeApoioChapaPixChave !== undefined || body.equipeApoioChapaFavorecido !== undefined) && freight.equipeApoio) {
        freight.equipeApoio = {
          ...freight.equipeApoio,
          chapaPixChave:
            body.equipeApoioChapaPixChave !== undefined
              ? String(body.equipeApoioChapaPixChave).trim().slice(0, 140) || undefined
              : freight.equipeApoio.chapaPixChave,
          chapaNomeFavorecido:
            body.equipeApoioChapaFavorecido !== undefined
              ? String(body.equipeApoioChapaFavorecido).trim().slice(0, 140) || undefined
              : freight.equipeApoio.chapaNomeFavorecido,
        };
      }
      if (body.observacoes !== undefined) {
        freight.observacoes = String(body.observacoes).trim().slice(0, 1000) || undefined;
      }
      // Extended Ordem de Coleta fields (optional operational complements)
      if (body.motoristaRg !== undefined) {
        freight.motoristaRg = String(body.motoristaRg).trim().slice(0, 30) || undefined;
      }
      if (body.motoristaCnh !== undefined) {
        freight.motoristaCnh = String(body.motoristaCnh).trim().slice(0, 30) || undefined;
      }
      if (body.placaBitrem !== undefined) {
        freight.placaBitrem = String(body.placaBitrem).trim().toUpperCase().slice(0, 12) || undefined;
      }
      if (body.numeroPedido !== undefined) {
        freight.numeroPedido = String(body.numeroPedido).trim().slice(0, 60) || undefined;
      }
      if (body.numeroOrcamento !== undefined) {
        freight.numeroOrcamento = String(body.numeroOrcamento).trim().slice(0, 60) || undefined;
      }
      if (body.pontoReferencia !== undefined) {
        freight.pontoReferencia = String(body.pontoReferencia).trim().slice(0, 240) || undefined;
      }
      if (body.especieCarga !== undefined) {
        freight.especieCarga = String(body.especieCarga).trim().slice(0, 80) || undefined;
      }
      if (body.embalagemCarga !== undefined) {
        freight.embalagemCarga = String(body.embalagemCarga).trim().slice(0, 80) || undefined;
      }
      let divergenciaResumo: string | null = null;
      if (body.valorMercadoriaCentavos !== undefined) {
        const valMerc = Math.round(Number(body.valorMercadoriaCentavos) || 0);
        freight.valorMercadoriaCentavos = valMerc > 0 ? valMerc : undefined;
        divergenciaResumo = applyMerchandiseCheck(freight, valMerc, 'EXPEDICAO', user, { pushFreightNotification, getAllServerUsers });
      }
      if (body.quantidadeEntregas !== undefined) {
        const qtd = Math.round(Number(body.quantidadeEntregas) || 0);
        freight.quantidadeEntregas = qtd > 0 ? qtd : undefined;
      }
      const optionalTextFields = [
        'remetenteNome',
        'remetenteCnpjCpf',
        'remetenteIe',
        'remetenteTelefone',
        'remetenteEndereco',
        'remetenteBairro',
        'remetenteMunicipio',
        'remetenteCep',
        'destinatarioNome',
        'destinatarioCnpjCpf',
        'destinatarioIe',
        'destinatarioTelefone',
        'destinatarioEndereco',
        'destinatarioBairro',
        'destinatarioMunicipio',
        'destinatarioCep',
        'clienteNomeFantasia',
        'clienteCnpj',
        'clienteInscricaoEstadual',
        'clienteResponsavel',
        'clienteTelefone',
        'clienteEmail',
        'clienteEndereco',
        'clienteObservacoes',
      ] as const;
      let customerFieldUpdated = false;
      for (const field of optionalTextFields) {
        if (body[field] !== undefined) {
          const limit = field === 'clienteObservacoes' || field === 'clienteEndereco' ? 600 : 200;
          const nextValue = String(body[field]).trim().slice(0, limit) || undefined;
          if ((freight as any)[field] !== nextValue) {
            (freight as any)[field] = nextValue;
            if (field.startsWith('cliente')) customerFieldUpdated = true;
          }
        }
      }
      if (body.cliente !== undefined && String(body.cliente).trim().length >= 2) {
        const nextCliente = String(body.cliente).trim().slice(0, 140);
        if (freight.cliente !== nextCliente) {
          freight.cliente = nextCliente;
          customerFieldUpdated = true;
        }
      }
      if (freight.clienteResponsavel && !freight.clienteContato) {
        freight.clienteContato = freight.clienteResponsavel;
      }
      if (customerFieldUpdated) {
        propagateCustomerDataAcrossMatchingFreights(freight);
      }
      if (body.monitoramentoResponsavelId !== undefined) {
        const monId = String(body.monitoramentoResponsavelId || '').trim();
        if (monId) {
          const monUser = getAllServerUsers().find(
            (u) => u.id === monId && u.approvalStatus === 'APROVADO' && u.active
          );
          if (monUser && canOperateMonitoring(monUser)) {
            freight.monitoramentoResponsavelId = monUser.id;
            freight.monitoramentoResponsavelNome = monUser.name;
          }
        } else if (!wasAlreadyReleasedToMonitoring) {
          freight.monitoramentoResponsavelId = null;
          freight.monitoramentoResponsavelNome = null;
        }
      }

      const sub = getOrCreateSubDoc(freight.id);
      if (divergenciaResumo) appendHistoryEntry(sub, { actorId: user.id, actorName: user.name, actorSector: 'Expedição', eventType: 'DIVERGENCIA_MERCADORIA', summary: divergenciaResumo });

      // Auditoria obrigatória de alterações de valores, percentuais e vencimentos de pagamento
      const nextCfg = freight.configuracaoPagamento;
      const valuesOrPercentagesChanged =
        prevValorContratadoCentavos !== freight.valorContratadoCentavos ||
        prevCondicoesPagamento !== (freight.condicoesPagamento || '') ||
        (nextCfg &&
          (!prevConfigPagamento ||
            prevConfigPagamento.adiantamentoPercentual !== nextCfg.adiantamentoPercentual ||
            prevConfigPagamento.adiantamentoCentavos !== nextCfg.adiantamentoCentavos ||
            prevConfigPagamento.saldoPercentual !== nextCfg.saldoPercentual ||
            prevConfigPagamento.saldoCentavos !== nextCfg.saldoCentavos ||
            prevConfigPagamento.parcelas?.length !== nextCfg.parcelas?.length));

      if (valuesOrPercentagesChanged && (freight.valorContratadoCentavos > 0 || freight.condicoesPagamento)) {
        const summaryMsg = `Condições/valores de pagamento atualizados por ${user.name}: Total ${formatBRLFromCentavos(freight.valorContratadoCentavos)} • ${freight.condicoesPagamento || 'Personalizado'}${
          nextCfg
            ? ` (Adiantamento: ${formatBRLFromCentavos(nextCfg.adiantamentoCentavos)} [${nextCfg.adiantamentoPercentual}%] / Saldo: ${formatBRLFromCentavos(nextCfg.saldoCentavos)} [${nextCfg.saldoPercentual}%])`
            : ''
        }.`;
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'ALTERACAO_CONDICOES_PAGAMENTO',
          summary: summaryMsg,
        });
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'ALTERACAO_CONDICOES_PAGAMENTO',
          `Frete ${freight.protocol}: ${summaryMsg}`,
          req.ip
        );
      }

      const prevDueSummary = prevConfigPagamento?.parcelas
        ? prevConfigPagamento.parcelas.map((p: any) => `${p.descricao}:${p.vencimentoIso || ''}`).join('|')
        : `${prevConfigPagamento?.vencimentoAdiantamentoIso || ''}|${prevConfigPagamento?.vencimentoSaldoIso || ''}`;
      const nextDueSummary = nextCfg?.parcelas
        ? nextCfg.parcelas.map((p) => `${p.descricao}:${p.vencimentoIso || ''}`).join('|')
        : `${nextCfg?.vencimentoAdiantamentoIso || ''}|${nextCfg?.vencimentoSaldoIso || ''}`;

      if (nextCfg && prevDueSummary !== nextDueSummary && (nextCfg.vencimentoAdiantamentoIso || nextCfg.vencimentoSaldoIso)) {
        const dueDetails = nextCfg.parcelas
          .map((p) => `${p.descricao}: ${p.vencimentoIso || 'Não definido'}`)
          .join(' • ');
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'ALTERACAO_VENCIMENTO_PAGAMENTO',
          summary: `Vencimentos das parcelas financeiras atualizados por ${user.name}: ${dueDetails}.`,
        });
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'ALTERACAO_VENCIMENTO_PAGAMENTO',
          `Frete ${freight.protocol}: Vencimentos atualizados (${dueDetails}).`,
          req.ip
        );
      }

      // 5 Persisted Functional Verifications
      if (body.checklistFechamento && typeof body.checklistFechamento === 'object') {
        const prev = freight.checklistFechamento || {
          motoristaConfirmado: false,
          veiculoConfirmado: false,
          condicoesConferidas: false,
          documentosConferidos: false,
          videochamadaRealizada: false,
          ordemColetaEnviadaMotorista: false,
        };
        const hasProofOrDispensation = hasVideochamadaProofOrDispensation(freight, sub.anexos);
        const requestedVideochamada =
          body.checklistFechamento.videochamadaRealizada !== undefined
            ? Boolean(body.checklistFechamento.videochamadaRealizada)
            : Boolean(prev.videochamadaRealizada);
        // Regra 3: Não permitir considerar a verificação concluída apenas com a seleção visual do campo sem foto anexada ou dispensa autorizada
        const nextVideochamada = requestedVideochamada && hasProofOrDispensation;

        const nextOrdemEnviada =
          body.checklistFechamento.ordemColetaEnviadaMotorista !== undefined
            ? Boolean(body.checklistFechamento.ordemColetaEnviadaMotorista)
            : Boolean(prev.ordemColetaEnviadaMotorista);

        const videoObs =
          body.checklistFechamento.videochamadaObservacoes !== undefined
            ? String(body.checklistFechamento.videochamadaObservacoes).trim().slice(0, 500)
            : prev.videochamadaObservacoes;

        freight.checklistFechamento = {
          ...prev,
          motoristaConfirmado:
            body.checklistFechamento.motoristaConfirmado !== undefined
              ? Boolean(body.checklistFechamento.motoristaConfirmado)
              : Boolean(prev.motoristaConfirmado),
          veiculoConfirmado:
            body.checklistFechamento.veiculoConfirmado !== undefined
              ? Boolean(body.checklistFechamento.veiculoConfirmado)
              : Boolean(prev.veiculoConfirmado),
          condicoesConferidas:
            body.checklistFechamento.condicoesConferidas !== undefined
              ? Boolean(body.checklistFechamento.condicoesConferidas)
              : Boolean(prev.condicoesConferidas),
          documentosConferidos:
            body.checklistFechamento.documentosConferidos !== undefined
              ? Boolean(body.checklistFechamento.documentosConferidos)
              : Boolean(prev.documentosConferidos),
          videochamadaRealizada: nextVideochamada,
          videochamadaRealizadaPorId: nextVideochamada
            ? prev.videochamadaRealizadaPorId || user.id
            : undefined,
          videochamadaRealizadaPorNome: nextVideochamada
            ? prev.videochamadaRealizadaPorNome || user.name
            : undefined,
          videochamadaRealizadaEmIso: nextVideochamada
            ? prev.videochamadaRealizadaEmIso || sp.iso
            : undefined,
          videochamadaRealizadaEmFormatado: nextVideochamada
            ? prev.videochamadaRealizadaEmFormatado || sp.formatted
            : undefined,
          videochamadaObservacoes: videoObs || undefined,
          ordemColetaEnviadaMotorista: nextOrdemEnviada,
          ordemColetaEnviadaPorId: nextOrdemEnviada
            ? prev.ordemColetaEnviadaPorId || user.id
            : undefined,
          ordemColetaEnviadaPorNome: nextOrdemEnviada
            ? prev.ordemColetaEnviadaPorNome || user.name
            : undefined,
          ordemColetaEnviadaEmFormatado: nextOrdemEnviada
            ? prev.ordemColetaEnviadaEmFormatado || sp.formatted
            : undefined,
          conferidoPorId: user.id,
          conferidoPorNome: user.name,
          conferidoEmIso: sp.iso,
          conferidoEmFormatado: sp.formatted,
        };

        if (!prev.videochamadaRealizada && nextVideochamada) {
          appendHistoryEntry(sub, {
            actorId: user.id,
            actorName: user.name,
            actorSector: 'Expedição',
            eventType: 'VIDEOCHAMADA_MOTORISTA',
            summary: `Videochamada externa com o motorista ${freight.motoristaNome || ''} validada por ${user.name}.${videoObs ? ` Obs: ${videoObs}` : ''}`,
          });
        }
        if (!prev.ordemColetaEnviadaMotorista && nextOrdemEnviada) {
          appendHistoryEntry(sub, {
            actorId: user.id,
            actorName: user.name,
            actorSector: 'Expedição',
            eventType: 'ENVIO_ORDEM_MOTORISTA',
            summary: `Confirmação de envio da Ordem de Coleta ao motorista registrada por ${user.name}.`,
          });
        }
      }

      // Auto-advance Expedição status from RECEBIDO to EM_PREPARACAO when preparation data is saved
      if (
        freight.situacaoOperacional === 'RECEBIDO' ||
        freight.situacaoOperacional === 'AGUARDANDO_FECHAMENTO'
      ) {
        freight.situacaoOperacional = 'EM_PREPARACAO';
      }

      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;

      if (wasAlreadyReleasedToMonitoring && changedPostReleaseFields.length > 0) {
        const editReason = String(body.reason || body.motivo || 'Correção operacional').trim();
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'ALTERACAO_RELEVANTE_POS_FECHAMENTO',
          summary: `Dados operacionais alterados após liberação ao Monitoramento (${changedPostReleaseFields.join(', ')}).`,
          reason: editReason,
        });
        if (freight.monitoramentoResponsavelId) {
          pushFreightNotification({
            recipientId: freight.monitoramentoResponsavelId,
            title: `Dados operacionais atualizados — Frete ${freight.protocol}`,
            subtitle: `${user.name} (Expedição) atualizou: ${changedPostReleaseFields.join(', ')}.`,
            dotColor: 'blue',
            targetSection: 'fretes_ativos',
            targetId: freight.id,
            dedupeKey: `expupd:${freight.id}:${freight.revision}`,
          });
        }
      }

      evaluateFreightMarginAlert(freight, req.sessionUser as Employee, req.ip);
      persistFreightAndSubDoc(freight, sub);
      syncFinancialDeadlineNotifications(freight.id);

      const payload = {
        ok: true,
        freight: sanitizeFreightForUser(freight, user),
        historico: sub.historico,
      };
      storeIdempotentResponse(idemKey, 200, payload);
      res.json(payload);
    }
  );

  // --------------------------------------------------------------------------
  // 10. EXPEDIÇÃO ACTIONS: EMITIR ORDEM DE COLETA, CONFIRMAR ENVIO AO MOTORISTA,
  //     LIBERAR PARA MONITORAMENTO, DEVOLVER AO COMERCIAL
  // --------------------------------------------------------------------------
  app.post(
    '/api/meus-fretes/:freightId/expedicao-action',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      const requestedAction = String(req.body?.action || '').trim();
      const isAssignedOrManager =
        freight.expedicaoResponsavelId === user.id ||
        canViewFreightTeam(user) ||
        // Frete ainda sem dono na fila: qualquer pessoa da Expedição pode devolvê-lo ao Comercial
        (requestedAction === 'DEVOLVER_COMERCIAL' && !freight.expedicaoResponsavelId);
      const canEditClientFromOtherStage =
        requestedAction === 'ATUALIZAR_CLIENTE' &&
        (user.accessLevel === 'ADMINISTRADOR' ||
          user.accessLevel === 'DIRETORIA' ||
          (canOperateMonitoring(user) &&
            (freight.monitoramentoResponsavelId === user.id || canViewFreightTeam(user))) ||
          (canAccessComercialFreights(user) &&
            (freight.comercialResponsavelId === user.id || canViewFreightTeam(user))));
      if ((!canAccessExpedicaoFreights(user) || !isAssignedOrManager) && !canEditClientFromOtherStage) {
        res.status(403).json({
          error: 'Permissão negada: este frete não pertence à sua fila operacional.',
          code: 'FORBIDDEN_EXPEDICAO_ACTION',
        });
        return;
      }

      const {
        action,
        baseRevision,
        reason: rawReason,
        motivo,
        monitoramentoResponsavelId: bodyMonRespId,
        videochamadaObservacoes,
        dataEntregaPrevistaIso,
        janelaEntregaInicio,
        janelaEntregaFim,
      } = req.body || {};
      const reason = rawReason ?? motivo;

      const idemKey = checkIdempotency(req, res, user.id);
      if (idemKey === '__HANDLED__') return;

      if (typeof baseRevision === 'number' && baseRevision !== freight.revision) {
        res.status(409).json({
          error: 'Conflito de revisão detectado. Recarregue os dados do frete antes de prosseguir.',
          code: 'REVISION_CONFLICT',
          currentRevision: freight.revision,
          freight: sanitizeFreightForUser(freight, user),
        });
        return;
      }

      const sp = formatSaoPauloDateTime();
      const sub = getOrCreateSubDoc(freight.id);

      // ACTION 1: EMITIR_ORDEM_CARREGAMENTO / EMITIR_ORDEM (Ordem de Coleta PDF oficial)
      if (action === 'EMITIR_ORDEM_CARREGAMENTO' || action === 'EMITIR_ORDEM') {
        if (freight.empresaMarca === 'AXD') {
          res.status(400).json({
            error:
              'A empresa AXD foi descontinuada e não permite emissão de nova Ordem de Coleta. Atualize a empresa do frete para RODOVAR ou VL TRANSPORTES caso seja uma nova contratação.',
            code: 'DISCONTINUED_COMPANY_BRAND',
          });
          return;
        }

        const activeBrand: 'RODOVAR' | 'VL TRANSPORTES' | 'RCK FLUX LOG LTDA' =
          freight.empresaMarca === 'VL TRANSPORTES' ? 'VL TRANSPORTES' : freight.empresaMarca === 'RCK FLUX LOG LTDA' ? 'RCK FLUX LOG LTDA' : 'RODOVAR';
        const companyProfile = COMPANY_OFFICIAL_PROFILES[activeBrand];

        const missingForOrder: string[] = [];
        if (!freight.cliente || freight.cliente.trim().length < 2)
          missingForOrder.push('Cliente');
        if (!freight.origemCidadeUf || !freight.enderecoColeta || freight.enderecoColeta.trim().length < 3)
          missingForOrder.push('Cidade e endereço de coleta');
        if (!freight.destinoCidadeUf)
          missingForOrder.push('Cidade/UF de entrega');
        if (!freight.tipoCarga || freight.tipoCarga.trim().length < 2)
          missingForOrder.push('Produto / descrição da carga');
        if (!freight.pesoKg || freight.pesoKg <= 0)
          missingForOrder.push('Peso da carga maior que zero');
        if (!freight.veiculoNecessario || freight.veiculoNecessario.trim().length < 2)
          missingForOrder.push('Tipo de veículo');
        if (!freight.motoristaNome || freight.motoristaNome.trim().length < 3)
          missingForOrder.push('Nome do motorista');
        const cpfDigits = String(freight.motoristaCpf || '').replace(/\D/g, '');
        if (cpfDigits.length !== 11)
          missingForOrder.push('CPF válido do motorista (11 dígitos)');
        if (!freight.placaVeiculo || freight.placaVeiculo.trim().length < 6)
          missingForOrder.push('Placa do veículo');

        if (missingForOrder.length > 0) {
          res.status(400).json({
            error: `Para gerar a Ordem de Coleta, preencha primeiro: ${missingForOrder.join(', ')}.`,
            code: 'INCOMPLETE_FOR_COLLECTION_ORDER',
            missingFields: missingForOrder,
          });
          return;
        }

        const spYear = Number(sp.dateOnlyIso.slice(0, 4)) || new Date().getFullYear();
        let orderNum = freight.ordemCarregamentoNumero;
        if (!orderNum || !freight.ordemColetaSequencia) {
          const allocated = allocateNextOrderNumber(activeBrand, spYear);
          orderNum = allocated.orderNumber;
          freight.ordemColetaSequencia = allocated.sequence;
          freight.ordemColetaAno = allocated.year;
        } else if (!freight.ordemColetaAno) {
          freight.ordemColetaAno = spYear;
        }
        freight.ordemCarregamentoNumero = orderNum;
        freight.ordemCarregamentoEmitidaEm = sp.formatted;
        freight.ordemColetaPendente = false;
        if (freight.situacaoOperacional === 'RECEBIDO') {
          freight.situacaoOperacional = 'EM_PREPARACAO';
        }
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'EMISSAO_ORDEM_COLETA',
          summary: `Ordem de Coleta ${orderNum} gerada no padrão oficial ${activeBrand} (CNPJ ${companyProfile.cnpj}) por ${user.name}.`,
        });

        persistFreightAndSubDoc(freight, sub);
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'EMISSAO_ORDEM_COLETA',
          `Emitiu Ordem de Coleta ${orderNum} (${activeBrand}) para o frete ${freight.protocol}.`,
          req.ip
        );

        // Never expose commercial sale value, internal margin, or internal-only notes in loadingOrder
        const payload = {
          ok: true,
          freight: sanitizeFreightForUser(freight, user),
          historico: sub.historico,
          loadingOrder: {
            orderNumber: orderNum,
            sequence: freight.ordemColetaSequencia,
            year: freight.ordemColetaAno,
            issuedAt: sp.formatted,
            issuedBy: user.name,
            razaoSocial: companyProfile.razaoSocial,
            cnpj: companyProfile.cnpj,
            ie: companyProfile.ie,
            enderecoEmpresa: companyProfile.endereco,
            telefoneEmpresa: companyProfile.telefone,
            protocol: freight.protocol,
            empresaMarca: activeBrand,
            unidadeOperacional: freight.unidadeOperacional,
            cliente: freight.cliente,
            clienteCnpj: freight.clienteCnpj,
            clienteContato: freight.clienteContato,
            comercialResponsavelNome: freight.comercialResponsavelNome,
            numeroPedido: freight.numeroPedido,
            numeroOrcamento: freight.numeroOrcamento,
            origemCidadeUf: freight.origemCidadeUf,
            enderecoColeta: freight.enderecoColeta,
            destinoCidadeUf: freight.destinoCidadeUf,
            enderecoEntrega: freight.enderecoEntrega,
            pontoReferencia: freight.pontoReferencia,
            remetenteNome: freight.remetenteNome,
            remetenteCnpjCpf: freight.remetenteCnpjCpf,
            remetenteIe: freight.remetenteIe,
            remetenteTelefone: freight.remetenteTelefone,
            remetenteEndereco: freight.remetenteEndereco,
            remetenteBairro: freight.remetenteBairro,
            remetenteMunicipio: freight.remetenteMunicipio,
            remetenteCep: freight.remetenteCep,
            destinatarioNome: freight.destinatarioNome,
            destinatarioCnpjCpf: freight.destinatarioCnpjCpf,
            destinatarioIe: freight.destinatarioIe,
            destinatarioTelefone: freight.destinatarioTelefone,
            destinatarioEndereco: freight.destinatarioEndereco,
            destinatarioBairro: freight.destinatarioBairro,
            destinatarioMunicipio: freight.destinatarioMunicipio,
            destinatarioCep: freight.destinatarioCep,
            instrucoesColetaEntrega: freight.instrucoesColetaEntrega,
            tipoCarga: freight.tipoCarga,
            especieCarga: freight.especieCarga,
            embalagemCarga: freight.embalagemCarga,
            valorMercadoriaCentavos: freight.valorMercadoriaCentavos,
            quantidadeEntregas: freight.quantidadeEntregas,
            pesoKg: freight.pesoKg,
            volumes: freight.volumes,
            veiculoNecessario: freight.veiculoNecessario,
            dataColetaIso: freight.dataColetaIso,
            janelaColeta: `${freight.janelaColetaInicio} às ${freight.janelaColetaFim}`,
            dataEntregaPrevistaIso: freight.dataEntregaPrevistaIso,
            janelaEntrega: `${freight.janelaEntregaInicio}${freight.janelaEntregaFim ? ` às ${freight.janelaEntregaFim}` : ''}`,
            motoristaNome: freight.motoristaNome,
            motoristaCpf: freight.motoristaCpf,
            motoristaRg: freight.motoristaRg,
            motoristaCnh: freight.motoristaCnh,
            motoristaTelefone: freight.motoristaTelefone,
            transportadorNome: freight.transportadorNome,
            transportadorDocumento: freight.transportadorDocumento,
            placaVeiculo: freight.placaVeiculo,
            placaCarreta: freight.placaCarreta,
            placaBitrem: freight.placaBitrem,
            condicoesOperacionais: freight.condicoesOperacionais,
            expedicaoResponsavelNome: freight.expedicaoResponsavelNome || user.name,
          },
        };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // ACTION 1B: IGNORAR_ORDEM_COLETA ("Ignorar por enquanto" na Expedição)
      if (action === 'IGNORAR_ORDEM_COLETA') {
        if (
          freight.situacaoOperacional === 'CONCLUIDO' ||
          freight.situacaoOperacional === 'CANCELADO' ||
          freight.situacaoMonitoramento === 'FINALIZADO'
        ) {
          res.status(409).json({
            error: 'Não é possível adiar a Ordem de Coleta em um frete concluído ou cancelado.',
            code: 'TERMINAL_STATE_LOCKED',
          });
          return;
        }
        const skipReason = String(reason || '').trim().slice(0, 300);
        freight.ordemColetaPendente = true;
        freight.ordemColetaIgnoradaEm = sp.formatted;
        freight.ordemColetaIgnoradaPorId = user.id;
        freight.ordemColetaIgnoradaPorNome = user.name;
        freight.ordemColetaIgnoradaMotivo = skipReason || undefined;
        if (freight.situacaoOperacional === 'RECEBIDO') {
          freight.situacaoOperacional = 'EM_PREPARACAO';
        }
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'ORDEM_COLETA_PENDENTE',
          summary: `Emissão da Ordem de Coleta marcada como "Ignorar por enquanto" por ${user.name} em ${sp.formatted}.`,
          reason: skipReason || undefined,
        });

        persistFreightAndSubDoc(freight, sub);
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'EXPEDICAO_IGNORAR_ORDEM_COLETA',
          `Marcou Ordem de Coleta como pendente ("Ignorar por enquanto") no frete ${freight.protocol}.${skipReason ? ` Motivo: ${skipReason}` : ''}`,
          req.ip
        );

        const payload = {
          ok: true,
          freight: sanitizeFreightForUser(freight, user),
          historico: sub.historico,
        };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // ACTION 2: CONFIRMAR_ENVIO_ORDEM_MOTORISTA
      if (action === 'CONFIRMAR_ENVIO_ORDEM_MOTORISTA') {
        if (!freight.ordemCarregamentoNumero) {
          res.status(400).json({
            error: 'Gere a Ordem de Coleta antes de confirmar o envio ao motorista.',
            code: 'ORDER_NOT_GENERATED',
          });
          return;
        }
        freight.checklistFechamento.ordemColetaEnviadaMotorista = true;
        freight.checklistFechamento.ordemColetaEnviadaPorId = user.id;
        freight.checklistFechamento.ordemColetaEnviadaPorNome = user.name;
        freight.checklistFechamento.ordemColetaEnviadaEmFormatado = sp.formatted;
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'ENVIO_ORDEM_MOTORISTA',
          summary: `Ordem de Coleta ${freight.ordemCarregamentoNumero} confirmada como enviada ao motorista ${freight.motoristaNome || ''} por ${user.name}.`,
        });

        persistFreightAndSubDoc(freight, sub);
        const payload = {
          ok: true,
          freight: sanitizeFreightForUser(freight, user),
          historico: sub.historico,
        };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // ACTION 3: REGISTRAR_VIDEOCHAMADA (Preserva registro de observações; conclusão exige foto de comprovação ou dispensa autorizada)
      if (action === 'REGISTRAR_VIDEOCHAMADA') {
        const obs = String(videochamadaObservacoes || reason || '').trim().slice(0, 500);
        const hasProofOrDisp = hasVideochamadaProofOrDispensation(freight, sub.anexos);
        freight.checklistFechamento.videochamadaRealizada = hasProofOrDisp;
        freight.checklistFechamento.videochamadaRealizadaPorId = user.id;
        freight.checklistFechamento.videochamadaRealizadaPorNome = user.name;
        freight.checklistFechamento.videochamadaRealizadaEmIso = sp.iso;
        freight.checklistFechamento.videochamadaRealizadaEmFormatado = sp.formatted;
        if (obs) {
          freight.checklistFechamento.videochamadaObservacoes = obs;
        }
        if (freight.situacaoOperacional === 'RECEBIDO') {
          freight.situacaoOperacional = 'EM_PREPARACAO';
        }
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'VIDEOCHAMADA_MOTORISTA',
          summary: `Observações da videochamada com o motorista (${freight.motoristaNome || 'Motorista'}) registradas por ${user.name} em ${sp.formatted}.${obs ? ` Observações: ${obs}` : ''}`,
        });

        persistFreightAndSubDoc(freight, sub);
        const payload = {
          ok: true,
          freight: sanitizeFreightForUser(freight, user),
          historico: sub.historico,
        };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // ACTION 3B: IGNORAR_VIDEOCHAMADA ("Ignorar Etapa" com justificativa obrigatória e auditoria para Comprovação da Videochamada)
      if (action === 'IGNORAR_VIDEOCHAMADA') {
        const cleanReason = String(reason || '').trim().slice(0, 500);
        if (cleanReason.length < 3) {
          res.status(400).json({
            error:
              'Informe uma justificativa obrigatória (mínimo 3 caracteres) para ignorar a etapa de Comprovação da Videochamada.',
            code: 'JUSTIFICATION_REQUIRED',
          });
          return;
        }

        if (req.body?.confirmed === false) {
          res.status(400).json({
            error: 'Confirme explicitamente a dispensa da etapa antes de concluir.',
            code: 'CONFIRMATION_REQUIRED',
          });
          return;
        }

        const dispensation: VideochamadaStageDispensation = {
          ignored: true,
          reason: cleanReason,
          ignoredById: user.id,
          ignoredByName: user.name,
          ignoredAtIso: sp.iso,
          ignoredAtFormatted: sp.formatted,
        };

        freight.videochamadaDispensa = dispensation;
        if (!Array.isArray(freight.videochamadaDispensasHistorico)) {
          freight.videochamadaDispensasHistorico = [];
        }
        freight.videochamadaDispensasHistorico.unshift({ ...dispensation });

        freight.checklistFechamento.videochamadaRealizada = true;
        freight.checklistFechamento.videochamadaRealizadaPorId = user.id;
        freight.checklistFechamento.videochamadaRealizadaPorNome = user.name;
        freight.checklistFechamento.videochamadaRealizadaEmIso = sp.iso;
        freight.checklistFechamento.videochamadaRealizadaEmFormatado = sp.formatted;

        if (freight.situacaoOperacional === 'RECEBIDO') {
          freight.situacaoOperacional = 'EM_PREPARACAO';
        }
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'DISPENSA_VIDEOCHAMADA',
          summary: `Etapa "Foto de Comprovação da Videochamada" marcada como Ignorado com Justificativa por ${user.name} em ${sp.formatted} no frete ${freight.protocol}.`,
          reason: cleanReason,
        });

        persistFreightAndSubDoc(freight, sub);
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'EXPEDICAO_IGNORAR_VIDEOCHAMADA',
          `Ignorou a etapa de Comprovação da Videochamada no frete ${freight.protocol} em ${sp.formatted}. Justificativa: ${cleanReason}`,
          req.ip
        );

        const payload = {
          ok: true,
          freight: sanitizeFreightForUser(freight, user),
          anexos: sub.anexos,
          historico: sub.historico,
        };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // ACTION 3C: DESFAZER_DISPENSA_VIDEOCHAMADA (Revoga dispensa da videochamada preservando histórico)
      if (action === 'DESFAZER_DISPENSA_VIDEOCHAMADA') {
        const existingDisp = freight.videochamadaDispensa;
        if (!existingDisp || !existingDisp.ignored) {
          res.status(400).json({
            error: 'A etapa de Comprovação da Videochamada não possui dispensa ativa para desfazer.',
            code: 'DISPENSATION_NOT_ACTIVE',
          });
          return;
        }

        const updatedDisp: VideochamadaStageDispensation = {
          ...existingDisp,
          ignored: false,
          undoneAtIso: sp.iso,
          undoneAtFormatted: sp.formatted,
          undoneById: user.id,
          undoneByName: user.name,
        };

        freight.videochamadaDispensa = updatedDisp;
        if (!Array.isArray(freight.videochamadaDispensasHistorico)) {
          freight.videochamadaDispensasHistorico = [];
        }
        freight.videochamadaDispensasHistorico.unshift({ ...updatedDisp });

        const hasPhoto = sub.anexos.some((a) => a.category === 'COMPROVANTE_VIDEOCHAMADA');
        freight.checklistFechamento.videochamadaRealizada = hasPhoto;

        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'REVOGACAO_DISPENSA_VIDEOCHAMADA',
          summary: `Dispensa da etapa "Foto de Comprovação da Videochamada" revogada por ${user.name} em ${sp.formatted} (histórico preservado).`,
          reason: existingDisp.reason,
        });

        persistFreightAndSubDoc(freight, sub);
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'EXPEDICAO_DESFAZER_DISPENSA_VIDEOCHAMADA',
          `Revogou a dispensa da Comprovação da Videochamada no frete ${freight.protocol}.`,
          req.ip
        );

        const payload = {
          ok: true,
          freight: sanitizeFreightForUser(freight, user),
          anexos: sub.anexos,
          historico: sub.historico,
        };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // ACTION 4: LIBERAR_PARA_MONITORAMENTO (Main action of Expedição; also supports legacy CONFIRMAR_FECHAMENTO if operator is provided)
      if (action === 'LIBERAR_PARA_MONITORAMENTO' || action === 'CONFIRMAR_FECHAMENTO') {
        // A fresh click must never reset a freight already released or notify twice.
        if (freight.situacaoOperacional === 'LIBERADO_MONITORAMENTO') {
          if (bodyMonRespId && bodyMonRespId !== freight.monitoramentoResponsavelId) {
            res.status(409).json({error:'Frete já liberado. Use a transferência de responsável para trocar o operador.'});
            return;
          }
          const payload = {ok:true,freight:sanitizeFreightForUser(freight,user),historico:sub.historico};
          storeIdempotentResponse(idemKey,200,payload);
          res.json(payload);
          return;
        }

        const targetMonId = String(
          bodyMonRespId || freight.monitoramentoResponsavelId || ''
        ).trim();

        const missing: string[] = [];
        if (!freight.enderecoColeta || freight.enderecoColeta.trim().length < 3)
          missing.push('Endereço de coleta completo');
        if (!freight.tipoCarga || freight.tipoCarga.trim().length < 2)
          missing.push('Material da carga');
        if (!freight.pesoKg || freight.pesoKg <= 0)
          missing.push('Peso da carga (kg)');
        if (!freight.veiculoNecessario || freight.veiculoNecessario.trim().length < 2)
          missing.push('Tipo de veículo');
        if (!freight.motoristaNome || freight.motoristaNome.trim().length < 3)
          missing.push('Nome do motorista');
        if (!freight.motoristaCpf || String(freight.motoristaCpf).replace(/\D/g, '').length !== 11)
          missing.push('CPF do motorista (11 dígitos)');
        if (!freight.motoristaTelefone || freight.motoristaTelefone.trim().length < 8)
          missing.push('Telefone do motorista');
        if (!freight.transportadorNome || freight.transportadorNome.trim().length < 2)
          missing.push('Transportador / proprietário');
        if (!freight.placaVeiculo || freight.placaVeiculo.trim().length < 6)
          missing.push('Placa do veículo');
        if (!freight.valorContratadoCentavos || freight.valorContratadoCentavos <= 0)
          missing.push('Valor contratado com o motorista');
        if (!freight.condicoesOperacionais || freight.condicoesOperacionais.trim().length < 3)
          missing.push('Condições operacionais: preencha na aba Dados Operacionais (mínimo 3 caracteres)');

        const paymentModeStr = expeditionPaymentMode(
          freight.condicoesPagamento,
          freight.configuracaoPagamento,
          freight.valorContratadoCentavos
        );
        if (!paymentModeStr) {
          missing.push(
            'Condições de pagamento válidas (a soma das parcelas deve corresponder a 100% do valor contratado)'
          );
        }

        syncSubDocCounters(freight, sub);
        const chk = effectiveExpeditionChecklist(freight, sub.anexos);
        if (!chk.motoristaConfirmado)
          missing.push('Verificação: Dados do motorista conferidos');
        if (!chk.veiculoConfirmado)
          missing.push('Verificação: Veículo conferido');
        if (!chk.condicoesConferidas || !chk.documentosConferidos)
          missing.push('Verificação: Condições e documentos conferidos');
        else if (!hasDriverDocumentAttachment(sub.anexos))
          missing.push('Documentos do motorista/veículo: anexe CNH, CRLV ou ANTT na aba Anexos (exigido na etapa Condições e documentos conferidos)');
        if (!hasVideochamadaProofOrDispensation(freight, sub.anexos))
          missing.push(
            'Comprovação da Videochamada: anexe a Foto de Comprovação da Videochamada ou registre dispensa autorizada ("Ignorar Etapa") na aba Verificações'
          );
        const hasOrderCompleted = Boolean(
          freight.ordemCarregamentoNumero && chk.ordemColetaEnviadaMotorista
        );
        const hasPendingOrderSkip = freight.ordemColetaPendente === true;
        if (!hasOrderCompleted && !hasPendingOrderSkip) {
          if (!freight.ordemCarregamentoNumero)
            missing.push('Ordem de coleta gerada (ou clique em "Ignorar por enquanto")');
          if (!chk.ordemColetaEnviadaMotorista)
            missing.push(
              'Verificação: Ordem de coleta enviada ao motorista (ou clique em "Ignorar por enquanto")'
            );
        }

        // CT-e, MDF-e e RPA são responsabilidade do Monitoramento: não bloqueiam a liberação pela Expedição.
        // A Expedição anexa apenas os documentos do motorista e do veículo.

        let monOperator: Employee | undefined;
        if (!targetMonId) {
          missing.push('Operador de Monitoramento responsável');
        } else {
          monOperator = getAllServerUsers().find(
            (u) => u.id === targetMonId && u.approvalStatus === 'APROVADO' && u.active
          );
          if (!monOperator || !canOperateMonitoring(monOperator)) {
            missing.push('Operador de Monitoramento válido e ativo');
          }
        }

        if (missing.length > 0) {
          // Auditoria obrigatória: registrar bloqueio de liberação do frete
          appendHistoryEntry(sub, {
            actorId: user.id,
            actorName: user.name,
            actorSector: 'Expedição',
            eventType: 'BLOQUEIO_LIBERACAO_MONITORAMENTO',
            summary: `Tentativa de liberação para Monitoramento bloqueada por pendências (${missing.length} item(ns)): ${missing.join('; ')}.`,
          });
          persistFreightAndSubDoc(freight, sub);
          appendServerAuditLog(
            user.id,
            user.name,
            user.accessLevel,
            'BLOQUEIO_LIBERACAO_MONITORAMENTO',
            `Bloqueada liberação do frete ${freight.protocol}. Pendências: ${missing.join(' | ')}`,
            req.ip
          );

          res.status(400).json({
            error: `Não é possível liberar para o Monitoramento. Pendências obrigatórias: ${missing.join(', ')}.`,
            code: 'INCOMPLETE_FOR_MONITORAMENTO',
            missingFields: missing,
          });
          return;
        }

        freight.monitoramentoResponsavelId = monOperator!.id;
        freight.monitoramentoResponsavelNome = monOperator!.name;
        freight.situacaoOperacional = 'LIBERADO_MONITORAMENTO';
        freight.situacaoComercial = 'EM_MONITORAMENTO';
        // Voltando de uma correção pedida pelo Monitoramento: retoma a etapa em que o frete estava
        const etapaRetomada = freight.etapaAntesDevolucao;
        freight.situacaoMonitoramento = etapaRetomada || 'NOVO_PARA_CARREGAR';
        freight.etapaAntesDevolucao = undefined;
        freight.liberadoMonitoramentoEm = sp.formatted;
        freight.liberadoMonitoramentoIso = sp.iso;
        freight.liberadoMonitoramentoPorId = user.id;
        freight.liberadoMonitoramentoPorNome = user.name;
        freight.requerReconfirmacaoOperacional = false;
        freight.motivoReconfirmacao = undefined;
        freight.devolvidoParaCorrecao = false;
        freight.motivoDevolucao = undefined;
        if (freight.situacaoFinanceira === 'NAO_INICIADO') {
          freight.situacaoFinanceira = 'PENDENTE_ADIANTAMENTO';
        }
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'LIBERACAO_MONITORAMENTO',
          summary: `Frete ${freight.protocol} ${etapaRetomada ? 'corrigido pela Expedição e devolvido' : 'aprovado e liberado'} para o Monitoramento (${monOperator!.name}) por ${user.name} em ${sp.formatted}.${etapaRetomada ? ` Retoma a etapa em que estava.` : ''} Condição financeira: ${freight.condicoesPagamento || paymentModeStr} (${formatBRLFromCentavos(freight.valorContratadoCentavos)}).`,
        });

        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'LIBERACAO_MONITORAMENTO',
          `Liberou o frete ${freight.protocol} para o Monitoramento (${monOperator!.name}).`,
          req.ip
        );

        // Requirement 2: Se o endereço detalhado de entrega não foi informado na Expedição,
        // registrar pendência operacional automática para o operador de Monitoramento designado
        if (!freight.enderecoEntrega || !freight.enderecoEntrega.trim()) {
          const occId = `occ-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          sub.ocorrencias.push({
            id: occId,
            freightId:freight.id,
            title: 'Endereço detalhado de entrega a confirmar',
            description: `Frete liberado para o destino ${freight.destinoCidadeUf} sem endereço detalhado de descarga. O operador de Monitoramento (${monOperator!.name}) deve contatar o cliente ou destinatário e registrar o endereço exato de entrega.`,
            severity: 'MEDIA',
            createdById: user.id,
            createdByName: user.name,
            createdAtIso: sp.iso,
            createdAtFormatted: sp.formatted,
            resolved: false,
          });
          freight.ocorrenciasAbertasCount = sub.ocorrencias.filter((o) => !o.resolved).length;

          appendHistoryEntry(sub, {
            actorId: user.id,
            actorName: user.name,
            actorSector: 'Expedição',
            eventType: 'OCORRENCIA_CRIADA',
            summary: `Pendência criada para o Monitoramento: Confirmar endereço detalhado de entrega no destino ${freight.destinoCidadeUf}.`,
          });
        }

        persistFreightAndSubDoc(freight, sub);
        syncFinancialDeadlineNotifications(freight.id);

        for(const person of getAllServerUsers().filter(u=>u.active&&u.approvalStatus==='APROVADO'&&u.accessProfile==='FINANCEIRO')) pushFreightNotification({recipientId:person.id,title:`Novo frete ${freight.protocol} — preparar adiantamento`,subtitle:`${freight.cliente} • Motorista: ${freight.motoristaNome||'Não informado'} • Condição: ${freight.condicoesPagamento||'Conferir no frete'}`,dotColor:'blue',targetSection:'financeiro',targetId:freight.id,dedupeKey:`finance-new:${freight.id}`});

        // Requirement 3: Send internal notification to Monitoring Operator:
        // “Novo frete para carregar — #[número] — [origem] → [destino]”
        pushFreightNotification({
          recipientId: monOperator!.id,
          title: etapaRetomada
            ? `Expedição corrigiu — ${freight.protocol}: confira os dados e anexe os documentos`
            : `Novo frete para carregar — ${freight.protocol} — ${freight.origemCidadeUf} → ${freight.destinoCidadeUf}`,
          subtitle: `Cliente: ${freight.cliente} • Motorista: ${freight.motoristaNome} (${freight.placaVeiculo}) • ${etapaRetomada ? 'Corrigido' : 'Liberado'} por ${user.name}`,
          dotColor: etapaRetomada ? 'red' : 'blue',
          targetSection: etapaRetomada ? 'monitora_2xr' : 'fretes_ativos',
          targetId: freight.id,
          dedupeKey: `mon-release:${freight.id}:${freight.revision}`,
        });

        // Also notify Commercial owner that their freight is now in Monitoring
        if (freight.comercialResponsavelId && freight.comercialResponsavelId !== user.id) {
          pushFreightNotification({
            recipientId: freight.comercialResponsavelId,
            title: `Frete ${freight.protocol} liberado para Monitoramento`,
            subtitle: `Preparado por ${user.name} (Expedição) e atribuído ao operador ${monOperator!.name}.`,
            dotColor: 'blue',
            targetSection: 'fretes_comercial',
            targetId: freight.id,
            dedupeKey: `com-mon-release:${freight.id}:${freight.revision}`,
          });
        }

        const payload = {
          ok: true,
          freight: sanitizeFreightForUser(freight, user),
          historico: sub.historico,
        };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // ACTION 4B: ATUALIZAR_CLIENTE (Aba Cliente da Expedição — sem duplicar cadastros)
      if (action === 'ATUALIZAR_CLIENTE') {
        const body = req.body || {};
        const nextCliente =
          body.cliente !== undefined ? String(body.cliente).trim().slice(0, 140) : freight.cliente;
        if (!nextCliente || nextCliente.length < 2) {
          res.status(400).json({
            error: 'Informe a Razão Social / Nome Fantasia do cliente (mínimo 2 caracteres).',
            code: 'INVALID_CLIENT_NAME',
          });
          return;
        }

        freight.cliente = nextCliente;
        if (body.clienteNomeFantasia !== undefined) {
          freight.clienteNomeFantasia =
            String(body.clienteNomeFantasia).trim().slice(0, 140) || undefined;
        }
        if (body.clienteCnpj !== undefined) {
          freight.clienteCnpj = String(body.clienteCnpj).trim().slice(0, 30) || undefined;
        }
        if (body.clienteInscricaoEstadual !== undefined) {
          freight.clienteInscricaoEstadual =
            String(body.clienteInscricaoEstadual).trim().slice(0, 40) || undefined;
        }
        if (body.clienteResponsavel !== undefined) {
          const resp = String(body.clienteResponsavel).trim().slice(0, 100) || undefined;
          freight.clienteResponsavel = resp;
          freight.clienteContato = resp;
        } else if (body.clienteContato !== undefined) {
          const cont = String(body.clienteContato).trim().slice(0, 100) || undefined;
          freight.clienteContato = cont;
          freight.clienteResponsavel = cont;
        }
        if (body.clienteTelefone !== undefined) {
          freight.clienteTelefone = String(body.clienteTelefone).trim().slice(0, 40) || undefined;
        }
        if (body.clienteEmail !== undefined) {
          freight.clienteEmail = String(body.clienteEmail).trim().slice(0, 120) || undefined;
        }
        if (body.clienteEndereco !== undefined) {
          freight.clienteEndereco = String(body.clienteEndereco).trim().slice(0, 300) || undefined;
        }
        if (body.clienteObservacoes !== undefined) {
          freight.clienteObservacoes =
            String(body.clienteObservacoes).trim().slice(0, 1000) || undefined;
        }

        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        propagateCustomerDataAcrossMatchingFreights(freight);

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'ATUALIZACAO_CLIENTE',
          summary: `Dados cadastrais do cliente (${freight.cliente}${freight.clienteCnpj ? ` • ${freight.clienteCnpj}` : ''}) atualizados na Expedição por ${user.name}.`,
        });

        persistFreightAndSubDoc(freight, sub);
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'EXPEDICAO_ATUALIZAR_CLIENTE',
          `Atualizou dados do cliente ${freight.cliente} no frete ${freight.protocol}.`,
          req.ip
        );

        const payload = {
          ok: true,
          freight: sanitizeFreightForUser(freight, user),
          historico: sub.historico,
        };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // ACTION 4C: IGNORAR_DOCUMENTO_OBRIGATORIO (Dispensa individual auditada para CT-e, MDF-e ou RPA)
      if (action === 'IGNORAR_DOCUMENTO_OBRIGATORIO') {
        const rawDocType = String(req.body?.docType || '').trim().toUpperCase() as MandatoryFreightDocType;
        if (!MANDATORY_FREIGHT_DOC_TYPES.includes(rawDocType)) {
          res.status(400).json({
            error: 'Tipo de documento inválido para dispensa. Informe CTE, MDFE ou RPA.',
            code: 'INVALID_MANDATORY_DOC_TYPE',
          });
          return;
        }

        const cleanReason = String(reason || '').trim().slice(0, 500);
        if (cleanReason.length < 3) {
          res.status(400).json({
            error: `Informe uma justificativa obrigatória (mínimo 3 caracteres) para dispensar o documento ${MANDATORY_FREIGHT_DOC_LABELS[rawDocType].short}.`,
            code: 'JUSTIFICATION_REQUIRED',
          });
          return;
        }

        if (req.body?.confirmed === false) {
          res.status(400).json({
            error: 'Confirme explicitamente a dispensa documental antes de concluir.',
            code: 'CONFIRMATION_REQUIRED',
          });
          return;
        }

        const dispensation: MandatoryDocDispensation = {
          docType: rawDocType,
          ignored: true,
          reason: cleanReason,
          ignoredById: user.id,
          ignoredByName: user.name,
          ignoredAtIso: sp.iso,
          ignoredAtFormatted: sp.formatted,
        };

        if (!freight.documentosObrigatoriosDispensas) {
          freight.documentosObrigatoriosDispensas = {};
        }
        freight.documentosObrigatoriosDispensas[rawDocType] = dispensation;

        if (!Array.isArray(freight.documentosObrigatoriosHistorico)) {
          freight.documentosObrigatoriosHistorico = [];
        }
        freight.documentosObrigatoriosHistorico.unshift({ ...dispensation });

        if (freight.situacaoOperacional === 'RECEBIDO') {
          freight.situacaoOperacional = 'EM_PREPARACAO';
        }
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        const docLabel = MANDATORY_FREIGHT_DOC_LABELS[rawDocType].short;
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'DISPENSA_DOCUMENTO_OBRIGATORIO',
          summary: `Documento obrigatório ${docLabel} marcado como IGNORADO (dispensa operacional interna) por ${user.name} em ${sp.formatted}. Alerta: pendência documental mantida para acompanhamento.`,
          reason: cleanReason,
        });

        persistFreightAndSubDoc(freight, sub);
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'EXPEDICAO_IGNORAR_DOCUMENTO_OBRIGATORIO',
          `Dispensou o documento obrigatório ${docLabel} no frete ${freight.protocol} em ${sp.formatted}. Justificativa: ${cleanReason}`,
          req.ip
        );

        const payload = {
          ok: true,
          freight: sanitizeFreightForUser(freight, user),
          anexos: sub.anexos,
          historico: sub.historico,
        };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // ACTION 4D: DESFAZER_DISPENSA_DOCUMENTO (Revoga dispensa preservando histórico)
      if (action === 'DESFAZER_DISPENSA_DOCUMENTO') {
        const rawDocType = String(req.body?.docType || '').trim().toUpperCase() as MandatoryFreightDocType;
        if (!MANDATORY_FREIGHT_DOC_TYPES.includes(rawDocType)) {
          res.status(400).json({
            error: 'Tipo de documento inválido. Informe CTE, MDFE ou RPA.',
            code: 'INVALID_MANDATORY_DOC_TYPE',
          });
          return;
        }

        const existingDisp = freight.documentosObrigatoriosDispensas?.[rawDocType];
        if (!existingDisp || !existingDisp.ignored) {
          res.status(400).json({
            error: `O documento ${MANDATORY_FREIGHT_DOC_LABELS[rawDocType].short} não possui dispensa ativa para desfazer.`,
            code: 'DISPENSATION_NOT_ACTIVE',
          });
          return;
        }

        const updatedDisp: MandatoryDocDispensation = {
          ...existingDisp,
          ignored: false,
          undoneAtIso: sp.iso,
          undoneAtFormatted: sp.formatted,
          undoneById: user.id,
          undoneByName: user.name,
        };

        freight.documentosObrigatoriosDispensas![rawDocType] = updatedDisp;
        if (!Array.isArray(freight.documentosObrigatoriosHistorico)) {
          freight.documentosObrigatoriosHistorico = [];
        }
        freight.documentosObrigatoriosHistorico.unshift({ ...updatedDisp });

        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        const docLabel = MANDATORY_FREIGHT_DOC_LABELS[rawDocType].short;
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'REVOGACAO_DISPENSA_DOCUMENTO',
          summary: `Dispensa do documento obrigatório ${docLabel} desfeita por ${user.name} em ${sp.formatted} (histórico preservado).`,
          reason: existingDisp.reason,
        });

        persistFreightAndSubDoc(freight, sub);
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'EXPEDICAO_DESFAZER_DISPENSA_DOCUMENTO',
          `Desfez a dispensa do documento ${docLabel} no frete ${freight.protocol}.`,
          req.ip
        );

        const payload = {
          ok: true,
          freight: sanitizeFreightForUser(freight, user),
          anexos: sub.anexos,
          historico: sub.historico,
        };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // ACTION 5: ATUALIZAR_PREVISAO
      if (action === 'ATUALIZAR_PREVISAO') {
        if (!dataEntregaPrevistaIso) {
          res.status(400).json({ error: 'Informe a nova data de previsão de entrega.' });
          return;
        }
        const prev = `${formatIsoDateBr(freight.dataEntregaPrevistaIso)} ${freight.janelaEntregaInicio}`;
        freight.dataEntregaPrevistaIso = String(dataEntregaPrevistaIso).slice(0, 10);
        if (janelaEntregaInicio) {
          freight.janelaEntregaInicio = String(janelaEntregaInicio).slice(0, 5);
        }
        if (janelaEntregaFim) {
          freight.janelaEntregaFim = String(janelaEntregaFim).slice(0, 5);
        }
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        const novaPrevisaoBr = formatIsoDateBr(freight.dataEntregaPrevistaIso);
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'ATUALIZACAO_PREVISAO',
          summary: `Previsão de entrega atualizada de ${prev} para ${novaPrevisaoBr} • ${freight.janelaEntregaInicio}.`,
          reason: reason ? String(reason).trim().slice(0, 300) : undefined,
        });

        persistFreightAndSubDoc(freight, sub);
        pushFreightNotification({
          recipientId: freight.comercialResponsavelId,
          title: `Previsão atualizada — Frete ${freight.protocol}`,
          subtitle: `Nova previsão: ${novaPrevisaoBr} às ${freight.janelaEntregaInicio}.`,
          dotColor: 'blue',
          targetSection: 'fretes_comercial',
          targetId: freight.id,
          dedupeKey: `forecast:${freight.id}:${freight.revision}`,
        });

        const payload = { ok: true, freight: sanitizeFreightForUser(freight, user), historico: sub.historico };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // ACTION 6: DEVOLVER_COMERCIAL
      if (action === 'DEVOLVER_COMERCIAL') {
        const cleanReason = String(reason || '').trim();
        if (cleanReason.length < 5) {
          res.status(400).json({
            error: 'Informe o motivo detalhado da devolução ao Comercial (mínimo 5 caracteres).',
            code: 'MISSING_RETURN_REASON',
          });
          return;
        }
        if (
          freight.situacaoOperacional === 'LIBERADO_MONITORAMENTO' ||
          freight.situacaoOperacional === 'CONCLUIDO'
        ) {
          res.status(400).json({
            error: 'Fretes já liberados ao monitoramento ou concluídos não podem ser devolvidos ao Comercial.',
          });
          return;
        }

        freight.devolvidoParaCorrecao = true;
        freight.motivoDevolucao = cleanReason.slice(0, 400);
        freight.situacaoOperacional = 'DEVOLVIDO_CORRECAO';
        freight.situacaoComercial = 'EM_NEGOCIACAO';
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Expedição',
          eventType: 'DEVOLUCAO_COMERCIAL',
          summary: `Frete devolvido ao Comercial por ${user.name} para correção.`,
          reason: freight.motivoDevolucao,
        });

        persistFreightAndSubDoc(freight, sub);
        pushFreightNotification({
          recipientId: freight.comercialResponsavelId || freight.autorId,
          title: `Frete ${freight.protocol} devolvido pela Expedição`,
          subtitle: `Motivo: ${freight.motivoDevolucao}`,
          dotColor: 'red',
          targetSection: 'fretes_comercial',
          targetId: freight.id,
          dedupeKey: `return:${freight.id}:${freight.revision}`,
        });

        const payload = { ok: true, freight: sanitizeFreightForUser(freight, user), historico: sub.historico };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      res.status(400).json({ error: 'Ação operacional da Expedição desconhecida.' });
    }
  );

  // --------------------------------------------------------------------------
  // 10B. OPERADOR DE MONITORAMENTO ACTIONS (FRETES ATIVOS)
  // Requirement 3: Stages, Real Event Time vs Registration Time, Informed Location,
  // Driver Instructions, Return to Expedição, and Finalize Validation
  // --------------------------------------------------------------------------
  app.post(
    '/api/meus-fretes/:freightId/monitoramento-action',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      const canReopen =
        user.accessLevel === 'ADMINISTRADOR' ||
        user.accessLevel === 'DIRETORIA' ||
        hasPagePermission(user, 'fretes_cancelar') ||
        (canOperateMonitoring(user) && freight.monitoramentoResponsavelId === user.id);

      const requestedAction = String((req.body || {}).action || '');
      if (requestedAction === 'REABRIR_FRETE') {
        if (!canReopen) {
          res.status(403).json({
            error:
              'Permissão negada: apenas o Operador responsável, Diretoria ou usuários autorizados podem reabrir este frete.',
            code: 'FORBIDDEN_REOPEN_FREIGHT',
          });
          return;
        }
      } else if (
        user.accessLevel !== 'ADMINISTRADOR' &&
        (!(canOperateMonitoring(user) || canAccessMonitoramentoFreights(user)) ||
          freight.monitoramentoResponsavelId !== user.id)
      ) {
        res.status(403).json({
          error:
            'Permissão negada: apenas o Operador de Monitoramento responsável ou a Gestão pode atualizar o acompanhamento deste frete.',
          code: 'FORBIDDEN_MONITORAMENTO_ACTION',
        });
        return;
      }

      const {
        action,
        targetStage,
        horarioRealEvento,
        observacoes,
        enderecoEntrega,
        ultimaLocalizacaoInformada,
        orientacoesMotorista,
        dataColetaIso,
        janelaColetaInicio,
        dataEntregaPrevistaIso,
        janelaEntregaInicio,
        janelaEntregaFim,
        motivo,
        reason: rawReason,
        baseRevision,
      } = req.body || {};

      const idemKey = checkIdempotency(req, res, user.id);
      if (idemKey === '__HANDLED__') return;

      if (typeof baseRevision === 'number' && baseRevision !== freight.revision) {
        res.status(409).json({
          error: 'Conflito de revisão detectado. Recarregue os dados do frete antes de prosseguir.',
          code: 'REVISION_CONFLICT',
          currentRevision: freight.revision,
          freight: sanitizeFreightForUser(freight, user),
        });
        return;
      }

      const sp = formatSaoPauloDateTime();
      const sub = getOrCreateSubDoc(freight.id);
      const cleanRealTime = String(horarioRealEvento || sp.formatted).trim().slice(0, 60);
      const cleanObs = String(observacoes || rawReason || motivo || '').trim().slice(0, 500);

      // ACTION A: AVANCAR_ETAPA (Monitoring stage transitions)
      if (action === 'AVANCAR_ETAPA') {
        const validStages: MonitoringFreightStatus[] = [
          'NOVO_PARA_CARREGAR',
          'EM_DESLOCAMENTO_COLETA',
          'NO_LOCAL_COLETA',
          'AGUARDANDO_EMISSAO',
          'CARREGADO_EM_TRANSPORTE',
          'NO_LOCAL_ENTREGA',
          'ENTREGUE',
          'FINALIZADO',
        ];
        if (!validStages.includes(targetStage)) {
          res.status(400).json({ error: 'Etapa de monitoramento inválida.' });
          return;
        }

        if (typeof enderecoEntrega === 'string' && enderecoEntrega.trim().length > 0) {
          freight.enderecoEntrega = enderecoEntrega.trim().slice(0, 240);
        }

        const stageLabels: Record<MonitoringFreightStatus, string> = {
          NAO_LIBERADO: 'Não liberado',
          NOVO_PARA_CARREGAR: 'Aguardando ida à coleta',
          EM_DESLOCAMENTO_COLETA: 'Em deslocamento para coleta',
          NO_LOCAL_COLETA: 'No local de coleta',
          AGUARDANDO_EMISSAO: 'Carregado — aguardando emissão de documentos',
          CARREGADO_EM_TRANSPORTE: 'Em transporte (viagem liberada)',
          NO_LOCAL_ENTREGA: 'No local de entrega',
          ENTREGUE: 'Entregue',
          FINALIZADO: 'Finalizado',
          DEVOLVIDO_EXPEDICAO: 'Devolvido à Expedição',
          CANCELADO: 'Cancelado',
        };

        const currentIndex = validStages.indexOf(freight.situacaoMonitoramento || 'NAO_LIBERADO');
        const nextIndex = validStages.indexOf(targetStage);
        if (nextIndex === currentIndex) {
          res.json({ ok: true, freight: sanitizeFreightForUser(freight, user), historico: sub.historico });
          return;
        }
        // REGRA: o frete nunca pula etapa. Só avança para a etapa seguinte, uma de cada vez
        // (para voltar, usa-se reabrir/devolver, que ficam registrados no histórico).
        if (nextIndex !== currentIndex + 1) {
          const proxima = currentIndex >= 0 && currentIndex + 1 < validStages.length ? validStages[currentIndex + 1] : null;
          res.status(409).json({
            error: proxima
              ? `Não é permitido pular etapa. A próxima etapa deste frete é "${stageLabels[proxima]}".`
              : 'Não é permitido pular etapa: transição fora da sequência operacional.',
            code: 'STAGE_SKIP_BLOCKED',
            proximaEtapa: proxima,
          });
          return;
        }
        if (nextIndex >= 3 && (!freight.enderecoEntrega || freight.enderecoEntrega.trim().length < 10)) {
          res.status(400).json({ error: 'Confirme o endereço detalhado de entrega antes de avançar.' });
          return;
        }
        // A Emissão faz CT-e, MDF-e e CIOT a partir da nota fiscal: o arquivo precisa estar anexado
        if (targetStage === 'AGUARDANDO_EMISSAO' && !getOrCreateSubDoc(freight.id).anexos.some((a) => a.category === 'NOTA_FISCAL')) {
          res.status(400).json({ error: 'Anexe a nota fiscal recebida do motorista (foto ou PDF) antes de enviar para a Emissão.', code: 'MISSING_INVOICE_FILE' });
          return;
        }
        // Fluxo: Monitoramento (carregou) ➔ Emissão (CT-e, MDF-e, CIOT) ➔ Monitoramento (viagem).
        // Só sai para "Em transporte" com todos os documentos emitidos ou dispensados.
        if (targetStage === 'CARREGADO_EM_TRANSPORTE') {
          const pendentes = emissionPendingDocs(freight.emissaoDocumentos);
          if (pendentes.length > 0) {
            res.status(409).json({
              error: `Viagem bloqueada: aguardando a Emissão de ${pendentes.map((d) => EMISSION_DOC_LABEL[d]).join(', ')}.`,
              code: 'EMISSION_PENDING',
              pendentes,
            });
            return;
          }
        }
        // Special validation for FINALIZADO:
        // "Para finalizar o monitoramento, exigir confirmação de entrega, comprovante conferido e ausência de pendências impeditivas abertas. Finalizar o monitoramento não altera automaticamente o status de pagamento do Financeiro."
        if (targetStage === 'FINALIZADO') {
          const openImpeditivas = sub.ocorrencias.filter(
            (o) => !o.resolved && o.severity === 'IMPEDITIVA'
          );
          if (openImpeditivas.length > 0) {
            res.status(400).json({
              error: `Não é possível finalizar o monitoramento: existem ${openImpeditivas.length} pendência(s)/ocorrência(s) impeditiva(s) em aberto.`,
              code: 'BLOCKING_OCCURRENCES_OPEN',
            });
            return;
          }

          const deliveryProofs = sub.anexos.filter((a) => isDeliveryProofAttachment(a));
          const verifiedDeliveryProof =
            deliveryProofs.find((a) => a.conferido) ||
            (freight.comprovanteEntregaConferido && freight.comprovanteEntregaAnexoId
              ? sub.anexos.find((a) => a.id === freight.comprovanteEntregaAnexoId && a.conferido)
              : undefined);

          if (!verifiedDeliveryProof) {
            const hasUnverifiedProof = deliveryProofs.length > 0;
            res.status(400).json({
              error: hasUnverifiedProof
                ? 'Finalização bloqueada: o Comprovante de Entrega (canhoto) foi anexado, mas ainda aguarda conferência. Acesse a aba Comprovantes e clique em "Conferir comprovante" antes de finalizar.'
                : 'Finalização recusada: é obrigatório anexar o Comprovante de Entrega (canhoto) e marcá-lo como Conferido na aba Comprovantes antes de finalizar o monitoramento.',
              code: hasUnverifiedProof ? 'UNVERIFIED_DELIVERY_PROOF' : 'MISSING_VERIFIED_DELIVERY_PROOF',
            });
            return;
          }

          freight.situacaoMonitoramento = 'FINALIZADO';
          freight.situacaoOperacional = 'CONCLUIDO';
          freight.situacaoComercial = 'FINALIZADO';
          if (!freight.entregaComprovadaEm) {
            freight.entregaComprovadaEm = cleanRealTime;
          }
          freight.comprovanteEntregaConferido = true;
          freight.comprovanteEntregaAnexoId = verifiedDeliveryProof.id;
          // Financial status remains strictly independent!
        } else {
          freight.situacaoMonitoramento = targetStage;
          freight.situacaoComercial = 'EM_MONITORAMENTO';
          freight.situacaoOperacional = 'LIBERADO_MONITORAMENTO';

          if ((targetStage === 'AGUARDANDO_EMISSAO' || targetStage === 'CARREGADO_EM_TRANSPORTE') && !freight.coletaConfirmadaEm) {
            freight.coletaConfirmadaEm = cleanRealTime;
          }
          if (targetStage === 'AGUARDANDO_EMISSAO') {
            const nfs = String(req.body?.notasFiscais || '').trim().slice(0, 300);
            if (!freight.emissaoDocumentos) {
              freight.emissaoDocumentos = newEmissionRecord({
                iso: sp.iso,
                formatted: sp.formatted,
                byId: user.id,
                byName: user.name,
                modalidade: freight.modalidadeExecucao,
                notasFiscais: nfs,
              });
              // Viagem consolidada: se outro frete da viagem já tem o MDF-e, ele vale para este também
              if (freight.viagemId) {
                for (const sib of freightsIndex.values()) {
                  if (sib.id !== freight.id && sib.viagemId === freight.viagemId && sib.emissaoDocumentos?.docs.MDFE.status === 'EMITIDO') {
                    freight.emissaoDocumentos.docs.MDFE = { ...sib.emissaoDocumentos.docs.MDFE };
                    break;
                  }
                }
              }
            } else if (nfs) {
              freight.emissaoDocumentos.notasFiscais = nfs;
            }
            // Avisa o setor Emissão: frete carregado entrou na fila
            for (const person of getAllServerUsers().filter(
              (u) => u.active && u.approvalStatus === 'APROVADO' && u.accessLevel !== 'ADMINISTRADOR' && hasPagePermission(u, 'emissao_documentos')
            )) {
              pushFreightNotification({
                recipientId: person.id,
                title: `Emitir documentos — ${freight.protocol}`,
                subtitle: `${freight.cliente} • ${freight.origemCidadeUf} → ${freight.destinoCidadeUf} • Placa ${freight.placaVeiculo || '—'}. Caminhão carregado aguardando CT-e, MDF-e e CIOT.`,
                dotColor: 'red',
                targetSection: 'emissao_documentos',
                targetId: freight.id,
                dedupeKey: `emissao-fila:${freight.id}`,
              });
            }
          }
          if (targetStage === 'ENTREGUE') {
            freight.entregaComprovadaEm = cleanRealTime;
          }
        }

        if (ultimaLocalizacaoInformada !== undefined && String(ultimaLocalizacaoInformada).trim()) {
          freight.ultimaLocalizacaoInformada = String(ultimaLocalizacaoInformada).trim().slice(0, 200);
          freight.ultimaLocalizacaoAtualizadaEm = sp.formatted;
          freight.ultimaLocalizacaoAtualizadaPor = user.name;
        }

        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Monitoramento',
          eventType: targetStage === 'FINALIZADO' ? 'CONCLUSAO_OPERACAO' : 'AVANCO_MONITORAMENTO',
          summary: `Etapa de monitoramento atualizada para "${stageLabels[targetStage as MonitoringFreightStatus]}" por ${user.name}. Horário real do evento: ${cleanRealTime}.${cleanObs ? ` Obs: ${cleanObs}` : ''}`,
          horarioRealEvento: cleanRealTime,
          reason: cleanObs || undefined,
        });

        persistFreightAndSubDoc(freight, sub);
        // Carga entregue: quem emitiu (setor Emissão) encerra o MDF-e e dá baixa no CT-e.
        // O Financeiro cuida só dos pagamentos; este aviso não vai para ele.
        if ((targetStage === 'ENTREGUE' || targetStage === 'FINALIZADO') && needsBaixa(freight.emissaoDocumentos, freight.situacaoMonitoramento)) {
          const em = freight.emissaoDocumentos!;
          const recipients = new Set<string>();
          for (const u of getAllServerUsers()) {
            if (!u || !u.active || u.approvalStatus !== 'APROVADO') continue;
            if (u.id === em.responsavelId || (u.accessLevel !== 'ADMINISTRADOR' && hasPagePermission(u, 'emissao_documentos'))) recipients.add(u.id);
          }
          for (const recipientId of recipients) {
            pushFreightNotification({
              recipientId,
              title: `Encerrar MDF-e e dar baixa no CT-e — ${freight.protocol}`,
              subtitle: `Carga entregue para ${freight.cliente || 'Cliente'}. CT-e ${em.docs.CTE.numero || '(dispensado)'} • MDF-e ${em.docs.MDFE.numero || '(dispensado)'}. Registre a baixa em Emissão de Documentos › Baixas pendentes.`,
              dotColor: 'yellow',
              targetSection: 'emissao_documentos',
              targetId: freight.id,
              dedupeKey: `emissao-baixa:${freight.id}:${recipientId}`,
            });
          }
        }
          try {
            syncFinancialDeadlineNotifications(freight.id);
          } catch {
            // ignore notification sync error
          }
          const commercialMilestoneStages: MonitoringFreightStatus[] = [
            // Auditoria 04/12/2026: o vendedor também acompanha o carregamento e a chegada ao destino
            'AGUARDANDO_EMISSAO',
            'NO_LOCAL_ENTREGA',
            'CARREGADO_EM_TRANSPORTE',
            'ENTREGUE',
            'FINALIZADO',
            'DEVOLVIDO_EXPEDICAO',
            'CANCELADO',
          ];
          if (commercialMilestoneStages.includes(targetStage as MonitoringFreightStatus)) pushFreightNotification({
            recipientId: freight.comercialResponsavelId,
            title: `Frete ${freight.protocol} — ${stageLabels[targetStage as MonitoringFreightStatus]}`,
            subtitle: `Atualizado por ${user.name} (Monitoramento) • Horário do evento: ${cleanRealTime}.`,
            dotColor: 'blue',
            targetSection: 'fretes_comercial',
            targetId: freight.id,
            dedupeKey: `monstage:${freight.id}:${targetStage}:${freight.revision}`,
          });

        const payload = {
          ok: true,
          freight: sanitizeFreightForUser(freight, user),
          historico: sub.historico,
        };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // ACTION B: REGISTRAR_LOCALIZACAO_ORIENTACAO (Informed location, driver guidance & forecast update)
      if (action === 'REGISTRAR_LOCALIZACAO_ORIENTACAO') {
        if (req.body.enderecoEntrega !== undefined) {
          const address=String(req.body.enderecoEntrega).trim();
          if(address.length<10 || address.length>240) {res.status(400).json({error:'Informe endereço detalhado de entrega (10 a 240 caracteres).'});return;}
          freight.enderecoEntrega=address;
        }
        const changes: string[] = [];
        if (ultimaLocalizacaoInformada !== undefined) {
          const loc = String(ultimaLocalizacaoInformada).trim().slice(0, 200);
          freight.ultimaLocalizacaoInformada = loc || undefined;
          freight.ultimaLocalizacaoAtualizadaEm = sp.formatted;
          freight.ultimaLocalizacaoAtualizadaPor = user.name;
          if (loc) changes.push(`Localização registrada manualmente: "${loc}"`);
        }
        if (orientacoesMotorista !== undefined) {
          const ori = String(orientacoesMotorista).trim().slice(0, 1000);
          freight.orientacoesMotorista = ori || undefined;
          if (ori) changes.push(`Contato/orientação ao motorista registrado`);
        }
        if (dataColetaIso !== undefined && String(dataColetaIso).trim()) {
          freight.dataColetaIso = String(dataColetaIso).slice(0, 10);
          if (janelaColetaInicio) {
            freight.janelaColetaInicio = String(janelaColetaInicio).slice(0, 5);
          }
          changes.push(`Previsão de coleta: ${formatIsoDateBr(freight.dataColetaIso)} ${freight.janelaColetaInicio}`);
        }
        if (dataEntregaPrevistaIso !== undefined && String(dataEntregaPrevistaIso).trim()) {
          freight.dataEntregaPrevistaIso = String(dataEntregaPrevistaIso).slice(0, 10);
          if (janelaEntregaInicio) {
            freight.janelaEntregaInicio = String(janelaEntregaInicio).slice(0, 5);
          }
          if (janelaEntregaFim) {
            freight.janelaEntregaFim = String(janelaEntregaFim).slice(0, 5);
          }
          changes.push(`Previsão de entrega: ${formatIsoDateBr(freight.dataEntregaPrevistaIso)} ${freight.janelaEntregaInicio}`);
        }

        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Monitoramento',
          eventType: 'REGISTRO_LOCALIZACAO',
          summary:
            changes.length > 0
              ? `Acompanhamento registrado por ${user.name}: ${changes.join(' • ')}.`
              : `Acompanhamento atualizado por ${user.name}.`,
          horarioRealEvento: cleanRealTime,
          reason: cleanObs || undefined,
        });

        persistFreightAndSubDoc(freight, sub);
        const payload = {
          ok: true,
          freight: sanitizeFreightForUser(freight, user),
          historico: sub.historico,
        };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // ACTION C: DEVOLVER_EXPEDICAO ("Devolver à Expedição para correção, com motivo obrigatório")
      if (action === 'DEVOLVER_EXPEDICAO') {
        if (cleanObs.length < 5) {
          res.status(400).json({
            error: 'Informe o motivo obrigatório para devolver o frete à Expedição (mínimo 5 caracteres).',
            code: 'MISSING_RETURN_REASON',
          });
          return;
        }

        const etapaAtual = String(freight.situacaoMonitoramento || '') as MonitoringFreightStatus;
        if (['CARREGADO_EM_TRANSPORTE', 'NO_LOCAL_ENTREGA', 'ENTREGUE', 'FINALIZADO', 'CANCELADO'].includes(etapaAtual)) {
          res.status(400).json({
            error: 'A carga já saiu para viagem (ou o frete foi encerrado): não dá para devolver à Expedição. Registre uma ocorrência.',
            code: 'RETURN_NOT_ALLOWED',
          });
          return;
        }
        // Guarda a etapa: quando a Expedição corrigir e liberar de novo, o frete volta para ela (não recomeça)
        if (['EM_DESLOCAMENTO_COLETA', 'NO_LOCAL_COLETA', 'AGUARDANDO_EMISSAO'].includes(etapaAtual)) freight.etapaAntesDevolucao = etapaAtual;
        else freight.etapaAntesDevolucao = undefined;
        freight.devolvidoParaCorrecao = true;
        freight.motivoDevolucao = cleanObs;
        freight.situacaoOperacional = 'EM_PREPARACAO';
        freight.situacaoMonitoramento = 'DEVOLVIDO_EXPEDICAO';
        freight.situacaoComercial = 'AGUARDANDO_EXPEDICAO';
        freight.chegadaExpedicaoEm = sp.formatted;
        freight.chegadaExpedicaoIso = sp.iso;
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Monitoramento',
          eventType: 'DEVOLUCAO_EXPEDICAO',
          summary: `Frete devolvido pelo Operador de Monitoramento (${user.name}) à Expedição para correção.`,
          reason: cleanObs,
        });

        persistFreightAndSubDoc(freight, sub);

        if (freight.expedicaoResponsavelId) {
          pushFreightNotification({
            recipientId: freight.expedicaoResponsavelId,
            title: `Frete ${freight.protocol} devolvido pelo Monitoramento`,
            subtitle: `Devolvido por ${user.name}. Motivo: ${cleanObs}`,
            dotColor: 'red',
            targetSection: 'fretes_expedicao',
            targetId: freight.id,
            dedupeKey: `mon-ret-exp:${freight.id}:${freight.revision}`,
          });
        }

        const payload = {
          ok: true,
          freight: sanitizeFreightForUser(freight, user),
          historico: sub.historico,
        };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // ACTION C2: DEVOLVER_COMERCIAL — o Monitoramento devolve o frete ao Comercial (dono do frete).
      // Só antes de a carga sair para viagem; depois disso o caminho é registrar ocorrência.
      if (action === 'DEVOLVER_COMERCIAL') {
        if (cleanObs.length < 5) {
          res.status(400).json({
            error: 'Informe o motivo da devolução ao Comercial (mínimo 5 caracteres).',
            code: 'MISSING_RETURN_REASON',
          });
          return;
        }
        const emViagem = ['CARREGADO_EM_TRANSPORTE', 'NO_LOCAL_ENTREGA', 'ENTREGUE', 'FINALIZADO'].includes(String(freight.situacaoMonitoramento || ''));
        if (emViagem || freight.situacaoOperacional === 'CONCLUIDO' || freight.situacaoOperacional === 'CANCELADO') {
          res.status(400).json({
            error: 'A carga já saiu para viagem (ou o frete foi encerrado): não dá para devolver ao Comercial. Registre uma ocorrência.',
            code: 'RETURN_NOT_ALLOWED',
          });
          return;
        }

        freight.devolvidoParaCorrecao = true;
        freight.motivoDevolucao = cleanObs;
        freight.situacaoOperacional = 'DEVOLVIDO_CORRECAO';
        freight.situacaoMonitoramento = 'NAO_LIBERADO';
        freight.situacaoComercial = 'EM_NEGOCIACAO';
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Monitoramento',
          eventType: 'DEVOLUCAO_COMERCIAL',
          summary: `Frete devolvido ao Comercial pelo Monitoramento (${user.name}) para correção.`,
          reason: cleanObs,
        });

        persistFreightAndSubDoc(freight, sub);

        const comercialId = freight.comercialResponsavelId || freight.autorId;
        for (const recipientId of new Set([comercialId, freight.expedicaoResponsavelId].filter(Boolean) as string[])) {
          pushFreightNotification({
            recipientId,
            title: `Frete ${freight.protocol} devolvido pelo Monitoramento`,
            subtitle: `Devolvido ao Comercial por ${user.name}. Motivo: ${cleanObs}`,
            dotColor: 'red',
            targetSection: recipientId === comercialId ? 'fretes_comercial' : 'fretes_expedicao',
            targetId: freight.id,
            dedupeKey: `mon-ret-com:${freight.id}:${freight.revision}:${recipientId}`,
          });
        }

        const payload = {
          ok: true,
          freight: sanitizeFreightForUser(freight, user),
          historico: sub.historico,
        };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // ACTION D: REABRIR_FRETE (Reopen a ENTREGUE or FINALIZADO freight back to active monitoring without altering history)
      if (action === 'REABRIR_FRETE') {
        if (freight.situacaoMonitoramento !== 'FINALIZADO' && freight.situacaoMonitoramento !== 'ENTREGUE') {
          res.status(400).json({
            error: 'Apenas fretes entregues ou finalizados podem ser reabertos.',
            code: 'INVALID_REOPEN_STATE',
          });
          return;
        }
        if (cleanObs.length < 5) {
          res.status(400).json({
            error: 'Informe o motivo obrigatório da reabertura (mínimo 5 caracteres).',
            code: 'MISSING_REOPEN_REASON',
          });
          return;
        }
        const reopenStage: MonitoringFreightStatus =
          freight.situacaoMonitoramento === 'FINALIZADO' && targetStage === 'ENTREGUE'
            ? 'ENTREGUE'
            : 'NO_LOCAL_ENTREGA';
        const prevStatusLabel =
          freight.situacaoMonitoramento === 'FINALIZADO' ? 'Finalizado' : 'Entregue';
        const nextStatusLabel =
          reopenStage === 'ENTREGUE' ? 'Entregue' : 'No local de entrega';

        freight.situacaoMonitoramento = reopenStage;
        freight.situacaoComercial = 'EM_MONITORAMENTO';
        freight.situacaoOperacional = 'LIBERADO_MONITORAMENTO';
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Monitoramento',
          eventType: 'REABERTURA_MONITORAMENTO',
          summary: `Frete reaberto de "${prevStatusLabel}" para "${nextStatusLabel}" por ${user.name}.`,
          horarioRealEvento: cleanRealTime,
          reason: cleanObs,
        });

        persistFreightAndSubDoc(freight, sub);
        appendServerAuditLog(
          user.id,
          user.name,
          user.accessLevel,
          'REABERTURA_FRETE_MONITORAMENTO',
          `Frete ${freight.protocol} reaberto (${prevStatusLabel} -> ${nextStatusLabel}). Motivo: ${cleanObs}`,
          req.ip
        );

        const payload = {
          ok: true,
          freight: sanitizeFreightForUser(freight, user),
          historico: sub.historico,
        };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      res.status(400).json({ error: 'Ação de monitoramento desconhecida.' });
    }
  );

}
