// Rotas de fretes extraídas do unifiedFreightEngine.ts (divisão em módulos, nov/2026). Mesma lógica.
import { firstInvalidDoc } from '../../lib/brDocs.ts';
import { carrierGroupCanonical } from './carrierGroupsRoutes.ts';
import { applyFreightExtras } from '../../lib/freightExtrasServer.ts';
import { canonicalCustomer } from './customersRoutes.ts';
import { getUnifiedFreightsSnapshot } from '../unifiedFreightEngine.ts';
import { defaultUnitName, isKnownUnitName } from './unitsRoutes.ts';
import type { Express } from 'express';
import type { FreightRouteContext } from './freightRouteContext.ts';
import { canAccessComercialFreights, canAccessExpedicaoFreights, canViewFreightTeam } from '../../lib/permissions.ts';
import type { CarrierBrand, Employee, FreightCommercialOrigin, FreightExecutionModality, FreteBrasExternalInfo, OperationalUnit, UnifiedFreightRecord } from '../../types/index.ts';
import { formatSaoPauloDateTime } from '../saoPauloTime.ts';
import type { Response } from 'express';
import type { FreightSubDocument } from '../unifiedFreightEngine.ts';

export function registerFreightCommercialRoutes(app: Express, ctx: FreightRouteContext): void {
  const {
    activeFreightLocks,
    allocateNextProtocol,
    appendHistoryEntry,
    appendServerAuditLog,
    checkIdempotency,
    computePendingForExpedicao,
    evaluateFreightMarginAlert,
    freightsIndex,
    getAllServerUsers,
    getOrCreateSubDoc,
    persistFreightAndSubDoc,
    pushFreightNotification,
    requireApprovedSession,
    sanitizeFreightForUser,
    storeIdempotentResponse,
  } = ctx;

  // --------------------------------------------------------------------------
  // 5. CREATE NEW FREIGHT (COMERCIAL) — SUPPORTS DRAFT OR IMMEDIATE CONFIRM & SEND
  // --------------------------------------------------------------------------
  app.post('/api/meus-fretes', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canAccessComercialFreights(user)) {
      res.status(403).json({
        error: 'Apenas profissionais autorizados do Comercial podem criar negociações de frete.',
        code: 'FORBIDDEN_CREATE_FREIGHT',
      });
      return;
    }

    const idemKey = checkIdempotency(req, res, user.id);
    if (idemKey === '__HANDLED__') return;

    const body = req.body || {};
    // Documento do cliente precisa ser válido (CPF ou CNPJ)
    {
      const docErr = firstInvalidDoc([{ label: 'CPF/CNPJ do cliente', kind: 'cpfCnpj', value: body.clienteCnpj }]);
      if (docErr) {
        res.status(400).json({ error: docErr, code: 'INVALID_DOCUMENT' });
        return;
      }
    }
    // Cadastro único: liga ao cliente que já existe (nome oficial e CNPJ), sem criar outro
    const canon = canonicalCustomer(String(body.cliente || '').trim(), String(body.clienteCnpj || '').trim(), getUnifiedFreightsSnapshot());
    body.clienteCnpj = canon.clienteCnpj;
    const cliente = canon.cliente.trim();
    const origemCidadeUf = String(body.origemCidadeUf || '').trim();
    const destinoCidadeUf = String(body.destinoCidadeUf || '').trim();
    const confirmAndSendToExpedicao = Boolean(body.confirmAndSendToExpedicao);

    if (!cliente || cliente.length < 2) {
      res.status(400).json({ error: 'Informe o nome do cliente (mínimo 2 caracteres).' });
      return;
    }
    if (!origemCidadeUf || !destinoCidadeUf) {
      res.status(400).json({ error: 'Informe a cidade/UF de origem e de destino.' });
      return;
    }

    const sp = formatSaoPauloDateTime();
    const valorCobradoCentavos = Math.max(
      0,
      Math.round(Number(body.valorCobradoClienteCentavos) || 0)
    );
    const valorContratadoCentavos = Math.max(
      0,
      Math.round(Number(body.valorContratadoCentavos) || 0)
    );

    const enderecoColeta = String(body.enderecoColeta || '').trim().slice(0, 240);
    const enderecoEntrega = String(body.enderecoEntrega || '').trim().slice(0, 240);
    const tipoCarga = String(body.tipoCarga || '').trim().slice(0, 120);
    const dataColetaIso = String(body.dataColetaIso ?? sp.dateOnlyIso).trim().slice(0, 10);

    // If confirming & sending immediately, validate minimum contracting data (never requiring driver or detailed delivery address if not yet informed)
    let assignedExpUser: Employee | undefined;
    if (confirmAndSendToExpedicao) {
      const missing: string[] = [];
      if (!cliente || cliente.length < 2) missing.push('Cliente');
      if (!origemCidadeUf || !destinoCidadeUf) missing.push('Cidade/UF de origem e destino');
      if (!enderecoColeta || enderecoColeta.length < 3) missing.push('Endereço de coleta');
      if (!tipoCarga || tipoCarga.length < 2) missing.push('Material / informações da carga');
      if (!dataColetaIso) missing.push('Data de coleta combinada');
      if (!valorCobradoCentavos || valorCobradoCentavos <= 0)
        missing.push('Valor fechado com o cliente');

      if (missing.length > 0) {
        res.status(400).json({
          error: `Para confirmar a contratação e enviar à Expedição, informe os dados mínimos: ${missing.join(', ')}.`,
          code: 'INCOMPLETE_FOR_EXPEDICAO',
          missingFields: missing,
        });
        return;
      }

      const targetExpId = String(body.expedicaoResponsavelId || '').trim();
      if (targetExpId) {
        const candidate = getAllServerUsers().find(
          (u) =>
            u.id === targetExpId &&
            u.approvalStatus === 'APROVADO' &&
            u.active &&
            u.accessLevel !== 'ADMINISTRADOR'
        );
        if (!candidate || !canAccessExpedicaoFreights(candidate)) {
          res.status(400).json({
            error: 'O funcionário selecionado não possui autorização ativa para a Expedição.',
            code: 'INVALID_EXPEDICAO_ASSIGNEE',
          });
          return;
        }
        assignedExpUser = candidate;
      }
    }

    const rawBrand = String(body.empresaMarca || 'RODOVAR').trim();
    if (rawBrand === 'AXD') {
      res.status(400).json({
        error: 'A empresa AXD foi descontinuada para novas operações. Selecione RODOVAR ou VL TRANSPORTES.',
        code: 'DISCONTINUED_COMPANY_BRAND',
      });
      return;
    }

    const protocol = allocateNextProtocol();
    const id = `frete-${protocol.replace('#', '')}-${Date.now().toString(36)}`;

    const validOrigins: FreightCommercialOrigin[] = [
      'FRETEBRAS',
      'CLIENTE_DIRETO',
      'CONTRATO',
      'OUTRAS_ORIGENS',
    ];
    const origemComercial: FreightCommercialOrigin = validOrigins.includes(body.origemComercial)
      ? body.origemComercial
      : body.fretebrasInfo?.anuncioRef
      ? 'FRETEBRAS'
      : 'CLIENTE_DIRETO';

    const validModalities: FreightExecutionModality[] = [
      'FROTA_PROPRIA',
      'TRANSPORTADOR_TERCEIRIZADO',
      'MOTORISTA_AUTONOMO',
      'VEICULO_CONTRATADO',
    ];
    const modalidadeExecucao: FreightExecutionModality = validModalities.includes(
      body.modalidadeExecucao
    )
      ? body.modalidadeExecucao
      : body.veiculoFrotaId
      ? 'FROTA_PROPRIA'
      : 'TRANSPORTADOR_TERCEIRIZADO';

    const fretebrasInfo: FreteBrasExternalInfo | undefined =
      origemComercial === 'FRETEBRAS' || body.fretebrasInfo
        ? {
            anuncioRef: String(body.fretebrasInfo?.anuncioRef || body.fretebrasAnuncioRef || '')
              .trim()
              .slice(0, 120) || undefined,
            linkOrigem: String(body.fretebrasInfo?.linkOrigem || body.fretebrasLinkOrigem || '')
              .trim()
              .slice(0, 400) || undefined,
            dataContratacaoIso:
              String(body.fretebrasInfo?.dataContratacaoIso || dataColetaIso).slice(0, 10) ||
              undefined,
            modalidadeTransporte: modalidadeExecucao,
            statusIntegracao: body.fretebrasInfo?.importadoDeArquivo
              ? 'ARQUIVO_IMPORTADO'
              : 'MANUAL',
            importadoDeArquivo: body.fretebrasInfo?.importadoDeArquivo
              ? String(body.fretebrasInfo.importadoDeArquivo).slice(0, 160)
              : undefined,
          }
        : undefined;

    const newFreight: UnifiedFreightRecord = {
      id,
      protocol,
      empresaMarca: (carrierGroupCanonical(rawBrand) || 'RODOVAR') as CarrierBrand,
      unidadeOperacional: (isKnownUnitName(body.unidadeOperacional)
        ? body.unidadeOperacional
        : defaultUnitName()) as OperationalUnit,
      origemComercial,
      modalidadeExecucao,
      fretebrasInfo,
      veiculoFrotaId: body.veiculoFrotaId ? String(body.veiculoFrotaId).trim() : undefined,
      cteControle: {
        statusFiscal: 'PENDENTE',
        ultimaAtualizacaoEm: sp.formatted,
        atualizadoPorId: user.id,
        atualizadoPorNome: user.name,
      },
      cliente: cliente.slice(0, 140),
      clienteCnpj: String(body.clienteCnpj || '').trim().slice(0, 30) || undefined,
      clienteContato: String(body.clienteContato || '').trim().slice(0, 80) || undefined,
      origemCidadeUf: origemCidadeUf.slice(0, 100),
      enderecoColeta,
      destinoCidadeUf: destinoCidadeUf.slice(0, 100),
      enderecoEntrega,
      instrucoesColetaEntrega:
        String(body.instrucoesColetaEntrega || '').trim().slice(0, 1000) || undefined,
      tipoCarga,
      ...applyFreightExtras({}, body),
      // Vínculo com a Proposta de Frete (botão "Gerar frete")
      propostaId: String(body.propostaId || '').trim().slice(0, 60) || undefined,
      propostaNumero: String(body.propostaNumero || '').trim().slice(0, 30) || undefined,
      numeroOrcamento: String(body.propostaNumero || body.numeroOrcamento || '').trim().slice(0, 60) || undefined,
      propostaValorMercadoriaCentavos: Math.max(0, Math.round(Number(body.propostaValorMercadoriaCentavos) || 0)) || undefined,
      valorMercadoriaCentavos: Math.max(0, Math.round(Number(body.propostaValorMercadoriaCentavos || body.valorMercadoriaCentavos) || 0)) || undefined,
      pesoKg: Math.max(0, Number(body.pesoKg) || 0),
      volumes: Math.max(0, Math.round(Number(body.volumes) || 0)),
      veiculoNecessario: String(body.veiculoNecessario || '').trim().slice(0, 100),
      dataColetaIso,
      janelaColetaInicio: String(body.janelaColetaInicio ?? '08:00').trim().slice(0, 5),
      janelaColetaFim: String(body.janelaColetaFim ?? '12:00').trim().slice(0, 5),
      dataEntregaPrevistaIso: String(body.dataEntregaPrevistaIso ?? sp.dateOnlyIso).trim().slice(0, 10),
      janelaEntregaInicio: String(body.janelaEntregaInicio ?? '14:00').trim().slice(0, 5),
      janelaEntregaFim: String(body.janelaEntregaFim ?? '18:00').trim().slice(0, 5),
      comercialResponsavelId: user.id,
      comercialResponsavelNome: user.name,
      chegadaExpedicaoEm: confirmAndSendToExpedicao ? sp.formatted : undefined,
      chegadaExpedicaoIso: confirmAndSendToExpedicao ? sp.iso : undefined,
      expedicaoResponsavelId: confirmAndSendToExpedicao && assignedExpUser ? assignedExpUser.id : null,
      expedicaoResponsavelNome:
        confirmAndSendToExpedicao && assignedExpUser ? assignedExpUser.name : null,
      monitoramentoResponsavelId: null,
      monitoramentoResponsavelNome: null,
      valorCobradoClienteCentavos: valorCobradoCentavos,
      valorContratadoCentavos,
      condicoesComerciais: String(body.condicoesComerciais || '').trim().slice(0, 1000),
      condicoesOperacionais: String(body.condicoesOperacionais || '').trim().slice(0, 1000),
      condicoesPagamento: String(body.condicoesPagamento || '').trim().slice(0, 600) || undefined,
      observacoes: String(body.observacoes || '').trim().slice(0, 1000) || undefined,
      comercialScriptRef: String(body.comercialScriptRef || '').trim().slice(0, 120) || undefined,
      motoristaNome: String(body.motoristaNome || '').trim().slice(0, 120) || undefined,
      motoristaCpf: String(body.motoristaCpf || '').trim().slice(0, 20) || undefined,
      motoristaTelefone: String(body.motoristaTelefone || '').trim().slice(0, 30) || undefined,
      emergenciaNome: String(body.emergenciaNome || '').trim().slice(0, 120) || undefined,
      emergenciaTelefone: String(body.emergenciaTelefone || '').trim().slice(0, 30) || undefined,
      placaVeiculo: String(body.placaVeiculo || '').trim().toUpperCase().slice(0, 12) || undefined,
      favorecidoPagamento: String(body.favorecidoPagamento || '').trim().slice(0, 140) || undefined,
      tipoChavePix: String(body.tipoChavePix || '').trim().slice(0, 40) || undefined,
      chavePix: String(body.chavePix || '').trim().slice(0, 140) || undefined,
      bancoPagamento: String(body.bancoPagamento || '').trim().slice(0, 100) || undefined,
      devolvidoParaCorrecao: false,
      requerReconfirmacaoOperacional: false,
      comprovanteEntregaConferido: false,
      situacaoComercial: confirmAndSendToExpedicao ? 'AGUARDANDO_EXPEDICAO' : 'EM_NEGOCIACAO',
      situacaoOperacional: confirmAndSendToExpedicao
        ? assignedExpUser
          ? 'RECEBIDO'
          : 'DISPONIVEL_FILA'
        : 'NAO_ENVIADO',
      situacaoMonitoramento: 'NAO_LIBERADO',
      situacaoFinanceira: 'NAO_INICIADO',
      checklistFechamento: {
        motoristaConfirmado: false,
        veiculoConfirmado: false,
        condicoesConferidas: false,
        documentosConferidos: false,
        videochamadaRealizada: false,
        ordemColetaEnviadaMotorista: false,
      },
      anexosCount: 0,
      comentariosCount: 0,
      ocorrenciasAbertasCount: 0,
      ocorrenciasImpeditivasCount: 0,
      checklistConcluidosCount: 0,
      autorId: user.id,
      autorNome: user.name,
      createdAtIso: sp.iso,
      createdAtFormatted: sp.formatted,
      updatedAtIso: sp.iso,
      updatedAtFormatted: sp.formatted,
      revision: 1,
    };

    const sub: FreightSubDocument = {
      freightId: id,
      anexos: [],
      comentarios: [],
      ocorrencias: [],
      historico: [],
    };
    appendHistoryEntry(sub, {
      actorId: user.id,
      actorName: user.name,
      actorSector: 'Comercial',
      eventType: 'CRIACAO',
      summary: confirmAndSendToExpedicao
        ? `Frete ${protocol} [${origemComercial} • ${modalidadeExecucao}] contratado com ${newFreight.cliente} (${newFreight.origemCidadeUf} → ${newFreight.destinoCidadeUf}) e enviado à Expedição.`
        : `Frete ${protocol} [${origemComercial} • ${modalidadeExecucao}] salvo em rascunho/negociação para o cliente ${newFreight.cliente} (${newFreight.origemCidadeUf} → ${newFreight.destinoCidadeUf}).`,
    });

    if (confirmAndSendToExpedicao) {
      if (assignedExpUser) {
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Comercial',
          eventType: 'ENVIO_EXPEDICAO',
          summary: `Contratação confirmada e frete atribuído na Expedição para ${assignedExpUser.name}.`,
          newResponsibleName: assignedExpUser.name,
        });
        pushFreightNotification({
          recipientId: assignedExpUser.id,
          title: `Novo Frete ${protocol} recebido na Expedição`,
          subtitle: `${newFreight.cliente} • ${newFreight.origemCidadeUf} → ${newFreight.destinoCidadeUf} (Comercial: ${user.name})`,
          dotColor: 'blue',
          targetSection: 'fretes_expedicao',
          targetId: newFreight.id,
          dedupeKey: `assign:${newFreight.id}:1`,
        });
      } else {
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Comercial',
          eventType: 'ENVIO_EXPEDICAO',
          summary: 'Contratação confirmada e frete enviado para a fila compartilhada da Expedição.',
        });
        const expOperators = getAllServerUsers().filter(
          (u) =>
            u.approvalStatus === 'APROVADO' &&
            u.active &&
            u.accessLevel !== 'ADMINISTRADOR' &&
            canAccessExpedicaoFreights(u)
        );
        for (const op of expOperators) {
          pushFreightNotification({
            recipientId: op.id,
            title: `Frete ${protocol} disponível na fila da Expedição`,
            subtitle: `${newFreight.cliente} • ${newFreight.origemCidadeUf} → ${newFreight.destinoCidadeUf}`,
            dotColor: 'blue',
            targetSection: 'fretes_expedicao',
            targetId: newFreight.id,
            dedupeKey: `avail:${newFreight.id}:${op.id}`,
          });
        }
      }
    }

    evaluateFreightMarginAlert(newFreight, user, req.ip);
    persistFreightAndSubDoc(newFreight, sub);
    appendServerAuditLog(
      user.id,
      user.name,
      user.accessLevel,
      'CRIACAO_FRETE_COMERCIAL',
      `Criou frete ${protocol} para ${newFreight.cliente}.`,
      req.ip
    );

    const responsePayload = {
      ok: true,
      freight: sanitizeFreightForUser(newFreight, user),
    };
    storeIdempotentResponse(idemKey, 201, responsePayload);
    res.status(201).json(responsePayload);
  });

  // --------------------------------------------------------------------------
  // 6. EDIT COMMERCIAL DATA (WITH POST-TRANSFER REASON & RECONFIRMATION GUARD)
  // --------------------------------------------------------------------------
  app.put(
    ['/api/meus-fretes/:freightId/comercial', '/api/meus-fretes/:freightId/commercial'],
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      const isOwnerOrManager =
        freight.comercialResponsavelId === user.id || canViewFreightTeam(user);
      if (!canAccessComercialFreights(user) || !isOwnerOrManager) {
        res.status(403).json({
          error: 'Permissão negada: você só pode editar negociações sob sua responsabilidade comercial.',
          code: 'FORBIDDEN_EDIT_COMERCIAL',
        });
        return;
      }

      if (freight.situacaoComercial === 'CONCLUIDO' || freight.situacaoComercial === 'FINALIZADO' || freight.situacaoComercial === 'CANCELADO') {
        res.status(409).json({
          error: 'Fretes concluídos ou cancelados não podem ter condições comerciais alteradas.',
          code: 'TERMINAL_STATE_LOCKED',
        });
        return;
      }

      const body = req.body || {};
      // Documento do cliente precisa ser válido (CPF ou CNPJ)
      {
        const docErr = firstInvalidDoc([{ label: 'CPF/CNPJ do cliente', kind: 'cpfCnpj', value: body.clienteCnpj }]);
        if (docErr) {
          res.status(400).json({ error: docErr, code: 'INVALID_DOCUMENT' });
          return;
        }
      }
      if (typeof body.baseRevision === 'number' && body.baseRevision !== freight.revision) {
        res.status(409).json({
          error:
            'Conflito de edição concorrente: este frete foi atualizado por outro usuário. Recarregue os dados antes de salvar.',
          code: 'REVISION_CONFLICT',
          currentRevision: freight.revision,
          freight: sanitizeFreightForUser(freight, user),
        });
        return;
      }

      const idemKey = checkIdempotency(req, res, user.id);
      if (idemKey === '__HANDLED__') return;

      const wasSentToNextStage = freight.situacaoOperacional !== 'NAO_ENVIADO';
      const changedRelevantFields: string[] = [];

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
      if (body.fretebrasInfo && typeof body.fretebrasInfo === 'object') {
        freight.fretebrasInfo = {
          ...(freight.fretebrasInfo || {}),
          anuncioRef:
            body.fretebrasInfo.anuncioRef !== undefined
              ? String(body.fretebrasInfo.anuncioRef || '').trim().slice(0, 120) || undefined
              : freight.fretebrasInfo?.anuncioRef,
          linkOrigem:
            body.fretebrasInfo.linkOrigem !== undefined
              ? String(body.fretebrasInfo.linkOrigem || '').trim().slice(0, 400) || undefined
              : freight.fretebrasInfo?.linkOrigem,
          dataContratacaoIso:
            body.fretebrasInfo.dataContratacaoIso !== undefined
              ? String(body.fretebrasInfo.dataContratacaoIso || '').slice(0, 10) || undefined
              : freight.fretebrasInfo?.dataContratacaoIso,
          modalidadeTransporte: freight.modalidadeExecucao,
          statusIntegracao: body.fretebrasInfo.statusIntegracao || freight.fretebrasInfo?.statusIntegracao || 'MANUAL',
        };
      }
      if (body.veiculoFrotaId !== undefined) {
        freight.veiculoFrotaId = body.veiculoFrotaId ? String(body.veiculoFrotaId).trim() : undefined;
      }

      if (body.origemCidadeUf !== undefined && String(body.origemCidadeUf).trim() !== freight.origemCidadeUf) {
        changedRelevantFields.push(`Origem (${freight.origemCidadeUf} → ${String(body.origemCidadeUf).trim()})`);
        freight.origemCidadeUf = String(body.origemCidadeUf).trim().slice(0, 100);
      }
      if (body.destinoCidadeUf !== undefined && String(body.destinoCidadeUf).trim() !== freight.destinoCidadeUf) {
        changedRelevantFields.push(`Destino (${freight.destinoCidadeUf} → ${String(body.destinoCidadeUf).trim()})`);
        freight.destinoCidadeUf = String(body.destinoCidadeUf).trim().slice(0, 100);
      }
      if (body.enderecoColeta !== undefined && String(body.enderecoColeta).trim() !== freight.enderecoColeta) {
        changedRelevantFields.push('Endereço de coleta');
        freight.enderecoColeta = String(body.enderecoColeta).trim().slice(0, 240);
      }
      if (body.enderecoEntrega !== undefined && String(body.enderecoEntrega).trim() !== freight.enderecoEntrega) {
        changedRelevantFields.push('Endereço de entrega');
        freight.enderecoEntrega = String(body.enderecoEntrega).trim().slice(0, 240);
      }
      if (body.instrucoesColetaEntrega !== undefined) {
        freight.instrucoesColetaEntrega =
          String(body.instrucoesColetaEntrega).trim().slice(0, 1000) || undefined;
      }
      // Entregas/coletas adicionais, valores por entrega, chapas/ajudantes, descarga e modo do RPA
      Object.assign(freight, applyFreightExtras(freight, body));
      if (body.tipoCarga !== undefined && String(body.tipoCarga).trim() !== freight.tipoCarga) {
        changedRelevantFields.push(`Carga (${freight.tipoCarga} → ${String(body.tipoCarga).trim()})`);
        freight.tipoCarga = String(body.tipoCarga).trim().slice(0, 120);
      }
      if (body.pesoKg !== undefined && Number(body.pesoKg) !== freight.pesoKg) {
        changedRelevantFields.push(`Peso (${freight.pesoKg}kg → ${Number(body.pesoKg)}kg)`);
        freight.pesoKg = Math.max(0, Number(body.pesoKg) || 0);
      }
      if (body.volumes !== undefined && Number(body.volumes) !== freight.volumes) {
        changedRelevantFields.push(`Volumes (${freight.volumes} → ${Number(body.volumes)})`);
        freight.volumes = Math.max(0, Math.round(Number(body.volumes) || 0));
      }
      if (
        body.veiculoNecessario !== undefined &&
        String(body.veiculoNecessario).trim() !== freight.veiculoNecessario
      ) {
        changedRelevantFields.push(`Veículo (${freight.veiculoNecessario} → ${String(body.veiculoNecessario).trim()})`);
        freight.veiculoNecessario = String(body.veiculoNecessario).trim().slice(0, 100);
      }
      if (body.dataColetaIso !== undefined && String(body.dataColetaIso).slice(0, 10) !== freight.dataColetaIso) {
        changedRelevantFields.push(`Data de coleta (${freight.dataColetaIso} → ${String(body.dataColetaIso).slice(0, 10)})`);
        freight.dataColetaIso = String(body.dataColetaIso).slice(0, 10);
      }
      if (
        body.janelaColetaInicio !== undefined &&
        String(body.janelaColetaInicio).slice(0, 5) !== freight.janelaColetaInicio
      ) {
        changedRelevantFields.push('Janela de coleta');
        freight.janelaColetaInicio = String(body.janelaColetaInicio).slice(0, 5);
      }
      if (
        body.janelaColetaFim !== undefined &&
        String(body.janelaColetaFim).slice(0, 5) !== freight.janelaColetaFim
      ) {
        freight.janelaColetaFim = String(body.janelaColetaFim).slice(0, 5);
      }
      if (
        body.dataEntregaPrevistaIso !== undefined &&
        String(body.dataEntregaPrevistaIso).slice(0, 10) !== freight.dataEntregaPrevistaIso
      ) {
        changedRelevantFields.push(`Data prevista de entrega (${freight.dataEntregaPrevistaIso} → ${String(body.dataEntregaPrevistaIso).slice(0, 10)})`);
        freight.dataEntregaPrevistaIso = String(body.dataEntregaPrevistaIso).slice(0, 10);
      }
      if (
        body.janelaEntregaInicio !== undefined &&
        String(body.janelaEntregaInicio).slice(0, 5) !== freight.janelaEntregaInicio
      ) {
        freight.janelaEntregaInicio = String(body.janelaEntregaInicio).slice(0, 5);
      }
      if (body.janelaEntregaFim !== undefined) {
        freight.janelaEntregaFim = String(body.janelaEntregaFim).slice(0, 5);
      }
      if (
        body.valorCobradoClienteCentavos !== undefined &&
        Math.round(Number(body.valorCobradoClienteCentavos)) !== freight.valorCobradoClienteCentavos
      ) {
        changedRelevantFields.push('Valor comercial');
        freight.valorCobradoClienteCentavos = Math.max(
          0,
          Math.round(Number(body.valorCobradoClienteCentavos) || 0)
        );
      }

      if (body.cliente !== undefined && String(body.cliente).trim().length >= 2) {
        freight.cliente = String(body.cliente).trim().slice(0, 140);
      }
      if (body.clienteCnpj !== undefined) {
        freight.clienteCnpj = String(body.clienteCnpj).trim().slice(0, 30) || undefined;
      }
      if (body.clienteContato !== undefined) {
        freight.clienteContato = String(body.clienteContato).trim().slice(0, 80) || undefined;
      }
      if (body.empresaMarca !== undefined) {
        if (String(body.empresaMarca).trim() === 'AXD') {
          res.status(400).json({
            error: 'A empresa AXD foi descontinuada para novas operações. Selecione RODOVAR ou VL TRANSPORTES.',
            code: 'DISCONTINUED_COMPANY_BRAND',
          });
          return;
        }
        const canonicalBrand = carrierGroupCanonical(body.empresaMarca);
        if (canonicalBrand) {
          freight.empresaMarca = canonicalBrand as CarrierBrand;
        }
      }
      if (
        body.unidadeOperacional &&
        isKnownUnitName(body.unidadeOperacional)
      ) {
        freight.unidadeOperacional = body.unidadeOperacional;
      }
      if (body.condicoesComerciais !== undefined) {
        freight.condicoesComerciais = String(body.condicoesComerciais).trim().slice(0, 1000);
      }
      if (body.condicoesOperacionais !== undefined) {
        freight.condicoesOperacionais = String(body.condicoesOperacionais).trim().slice(0, 1000);
      }
      if (body.observacoes !== undefined) {
        freight.observacoes = String(body.observacoes).trim().slice(0, 1000) || undefined;
      }

      const sp = formatSaoPauloDateTime();
      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;

      const sub = getOrCreateSubDoc(freight.id);
      const editReason = String(body.reason || body.motivo || '').trim();

      // Requirement 6: "Alterações em endereço, motorista, veículo, condições ou datas após transferência de etapa exigem motivo, registro no histórico e notificação ao responsável atual."
      if (wasSentToNextStage && changedRelevantFields.length > 0) {
        const wasReleased = freight.situacaoOperacional === 'LIBERADO_MONITORAMENTO';
        if (wasReleased) {
          freight.requerReconfirmacaoOperacional = true;
          freight.motivoReconfirmacao = `Alteração comercial pós-liberação (${changedRelevantFields.join(', ')})`;
        }
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Comercial',
          eventType: 'ALTERACAO_RELEVANTE_POS_FECHAMENTO',
          summary: `Alteração comercial relevante após envio (${changedRelevantFields.join(', ')}).`,
          reason: editReason || 'Ajuste solicitado pelo cliente',
        });
        if (freight.expedicaoResponsavelId) {
          pushFreightNotification({
            recipientId: freight.expedicaoResponsavelId,
            title: `Dados atualizados no Frete ${freight.protocol}`,
            subtitle: `${user.name} alterou (${changedRelevantFields.join(', ')}). Confira os dados na Expedição.`,
            dotColor: 'red',
            targetSection: 'fretes_expedicao',
            targetId: freight.id,
            dedupeKey: `reconfirm:exp:${freight.id}:${freight.revision}`,
          });
        }
        if (freight.monitoramentoResponsavelId) {
          pushFreightNotification({
            recipientId: freight.monitoramentoResponsavelId,
            title: `Alteração no Frete ${freight.protocol}`,
            subtitle: `${user.name} (Comercial) alterou (${changedRelevantFields.join(', ')}).`,
            dotColor: 'red',
            targetSection: 'fretes_ativos',
            targetId: freight.id,
            dedupeKey: `reconfirm:mon:${freight.id}:${freight.revision}`,
          });
        }
      } else {
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Comercial',
          eventType: 'EDICAO_COMERCIAL',
          summary: `Dados comerciais atualizados por ${user.name} (Rev. #${freight.revision}).`,
          reason: editReason || undefined,
        });
      }

      evaluateFreightMarginAlert(freight, user, req.ip);
      persistFreightAndSubDoc(freight, sub);
      const responsePayload = {
        ok: true,
        reconfirmationTriggered: Boolean(wasSentToNextStage && changedRelevantFields.length > 0),
        freight: sanitizeFreightForUser(freight, user),
      };
      storeIdempotentResponse(idemKey, 200, responsePayload);
      res.json(responsePayload);
    }
  );

  // --------------------------------------------------------------------------
  // 7. COMMERCIAL STAGE TRANSITIONS (CONFIRM CONTRACT & SEND TO EXPEDIÇÃO)
  // --------------------------------------------------------------------------
  app.post(
    [
      '/api/meus-fretes/:freightId/comercial-transition',
      '/api/meus-fretes/:freightId/commercial-transition',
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

      const isOwnerOrManager =
        freight.comercialResponsavelId === user.id || canViewFreightTeam(user);
      if (!canAccessComercialFreights(user) || !isOwnerOrManager) {
        res.status(403).json({
          error: 'Permissão negada para alterar a etapa comercial deste frete.',
          code: 'FORBIDDEN_COMERCIAL_TRANSITION',
        });
        return;
      }

      const { targetStatus, expedicaoResponsavelId, baseRevision } = req.body || {};

      if (typeof baseRevision === 'number' && baseRevision !== freight.revision) {
        res.status(409).json({
          error:
            'Conflito de revisão: este frete foi atualizado em outra sessão. Recarregue antes de prosseguir.',
          code: 'REVISION_CONFLICT',
          currentRevision: freight.revision,
          freight: sanitizeFreightForUser(freight, user),
        });
        return;
      }

      // Commercial tracks progress of its freights but does not execute monitoring or finalization stages
      if (
        targetStatus === 'EM_MONITORAMENTO' ||
        targetStatus === 'EM_TRANSPORTE' ||
        targetStatus === 'CONCLUIDO' ||
        targetStatus === 'FINALIZADO'
      ) {
        res.status(403).json({
          error:
            'Operação bloqueada: o Comercial acompanha o progresso dos seus fretes, mas não executa etapas de liberação ou monitoramento.',
          code: 'FORBIDDEN_OPERATIONAL_SIMULATION',
        });
        return;
      }

      const idemKey = checkIdempotency(req, res, user.id);
      if (idemKey === '__HANDLED__') return;

      const sp = formatSaoPauloDateTime();
      const sub = getOrCreateSubDoc(freight.id);

      if (targetStatus === 'EM_NEGOCIACAO') {
        if (!['CONTRATADO', 'EM_NEGOCIACAO'].includes(freight.situacaoComercial)) {
          res.status(400).json({
            error: 'Fretes já enviados à Expedição ou em monitoramento não podem retornar diretamente para rascunho sem devolução.',
          });
          return;
        }
        freight.situacaoComercial = 'EM_NEGOCIACAO';
        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;
        appendHistoryEntry(sub, {
          actorId: user.id,
          actorName: user.name,
          actorSector: 'Comercial',
          eventType: 'EDICAO_COMERCIAL',
          summary: 'Frete mantido na etapa "Em negociação".',
        });
        persistFreightAndSubDoc(freight, sub);
        const payload = { ok: true, freight: sanitizeFreightForUser(freight, user) };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      // Confirmar contratação e enviar à Expedição (supports both AGUARDANDO_EXPEDICAO and legacy NA_EXPEDICAO / CONTRATADO)
      if (
        targetStatus === 'AGUARDANDO_EXPEDICAO' ||
        targetStatus === 'NA_EXPEDICAO' ||
        targetStatus === 'CONTRATADO'
      ) {
        // Validate minimum contracting fields (Requirement 1: "Validar os dados mínimos da contratação e indicar informações que a Expedição precisa completar. Não exigir dados do motorista nesta etapa.")
        const missing: string[] = [];
        if (!freight.cliente || freight.cliente.trim().length < 2) missing.push('Cliente');
        if (!freight.origemCidadeUf || !freight.destinoCidadeUf)
          missing.push('Rota (Cidade/UF de origem e destino)');
        if (!freight.enderecoColeta || freight.enderecoColeta.trim().length < 3)
          missing.push('Endereço de coleta');
        if (!freight.tipoCarga || freight.tipoCarga.trim().length < 2)
          missing.push('Material e informações da carga');
        if (!freight.dataColetaIso) missing.push('Data de coleta combinada');
        if (!freight.valorCobradoClienteCentavos || freight.valorCobradoClienteCentavos <= 0)
          missing.push('Valor fechado com o cliente');

        if (missing.length > 0) {
          res.status(400).json({
            error: `Não é possível confirmar contratação e enviar à Expedição. Informe os dados mínimos: ${missing.join(', ')}.`,
            code: 'INCOMPLETE_FOR_EXPEDICAO',
            missingFields: missing,
          });
          return;
        }

        const wasReturned = freight.devolvidoParaCorrecao;
        let assignedExpUser: Employee | undefined;
        const targetExpId =
          expedicaoResponsavelId !== undefined
            ? String(expedicaoResponsavelId || '').trim()
            : freight.expedicaoResponsavelId || '';

        if (targetExpId) {
          const candidate = getAllServerUsers().find(
            (u) =>
              u.id === targetExpId &&
              u.approvalStatus === 'APROVADO' &&
              u.active &&
              u.accessLevel !== 'ADMINISTRADOR'
          );
          if (!candidate || !canAccessExpedicaoFreights(candidate)) {
            res.status(400).json({
              error: 'O funcionário selecionado não possui autorização ativa para a Expedição.',
              code: 'INVALID_EXPEDICAO_ASSIGNEE',
            });
            return;
          }
          assignedExpUser = candidate;
        }

        freight.situacaoComercial = 'AGUARDANDO_EXPEDICAO';
        freight.chegadaExpedicaoEm = sp.formatted;
        freight.chegadaExpedicaoIso = sp.iso;
        freight.devolvidoParaCorrecao = false;
        freight.motivoDevolucao = undefined;

        const pendingForExp = computePendingForExpedicao(freight);
        const pendingNote =
          pendingForExp.length > 0
            ? ` Pendências para a Expedição completar: ${pendingForExp.join(', ')}.`
            : '';

        if (assignedExpUser) {
          freight.expedicaoResponsavelId = assignedExpUser.id;
          freight.expedicaoResponsavelNome = assignedExpUser.name;
          freight.situacaoOperacional = 'RECEBIDO';

          appendHistoryEntry(sub, {
            actorId: user.id,
            actorName: user.name,
            actorSector: 'Comercial',
            eventType: wasReturned ? 'REENVIO_EXPEDICAO' : 'ENVIO_EXPEDICAO',
            summary: wasReturned
              ? `Frete corrigido pelo Comercial e reenviado à Expedição para ${assignedExpUser.name}.${pendingNote}`
              : `Contratação confirmada por ${user.name} e enviada à Expedição (${assignedExpUser.name}).${pendingNote}`,
            newResponsibleName: assignedExpUser.name,
          });

          pushFreightNotification({
            recipientId: assignedExpUser.id,
            title: wasReturned
              ? `Frete ${freight.protocol} corrigido e reenviado`
              : `Novo Frete ${freight.protocol} atribuído à sua fila da Expedição`,
            subtitle: `${freight.cliente} • ${freight.origemCidadeUf} → ${freight.destinoCidadeUf} (Comercial: ${user.name})`,
            dotColor: 'blue',
            targetSection: 'fretes_expedicao',
            targetId: freight.id,
            dedupeKey: `assign:${freight.id}:${freight.revision + 1}`,
          });
        } else {
          freight.expedicaoResponsavelId = null;
          freight.expedicaoResponsavelNome = null;
          freight.situacaoOperacional = 'DISPONIVEL_FILA';

          appendHistoryEntry(sub, {
            actorId: user.id,
            actorName: user.name,
            actorSector: 'Comercial',
            eventType: wasReturned ? 'REENVIO_EXPEDICAO' : 'ENVIO_EXPEDICAO',
            summary: `Contratação confirmada por ${user.name} e enviada para a fila compartilhada da Expedição.${pendingNote}`,
          });

          const expOperators = getAllServerUsers().filter(
            (u) =>
              u.approvalStatus === 'APROVADO' &&
              u.active &&
              u.accessLevel !== 'ADMINISTRADOR' &&
              canAccessExpedicaoFreights(u)
          );
          for (const op of expOperators) {
            pushFreightNotification({
              recipientId: op.id,
              title: `Frete ${freight.protocol} disponível para assumir na Expedição`,
              subtitle: `${freight.cliente} • ${freight.origemCidadeUf} → ${freight.destinoCidadeUf}`,
              dotColor: 'blue',
              targetSection: 'fretes_expedicao',
              targetId: freight.id,
              dedupeKey: `avail:${freight.id}:${op.id}`,
            });
          }
        }

        freight.updatedAtIso = sp.iso;
        freight.updatedAtFormatted = sp.formatted;
        freight.revision += 1;

        persistFreightAndSubDoc(freight, sub);
        const payload = { ok: true, freight: sanitizeFreightForUser(freight, user) };
        storeIdempotentResponse(idemKey, 200, payload);
        res.json(payload);
        return;
      }

      res.status(400).json({ error: 'Etapa comercial de destino inválida.' });
    }
  );

  // --------------------------------------------------------------------------
  // 8. ATOMIC CLAIM FROM "DISPONÍVEIS PARA ASSUMIR" (EXPEDIÇÃO)
  // --------------------------------------------------------------------------
  app.post('/api/meus-fretes/:freightId/claim', requireApprovedSession, (req: any, res: Response) => {
    const user = req.sessionUser as Employee;
    if (!canAccessExpedicaoFreights(user)) {
      res.status(403).json({
        error: 'Apenas operadores autorizados da Expedição podem assumir fretes da fila.',
        code: 'FORBIDDEN_EXPEDICAO_CLAIM',
      });
      return;
    }

    const freightId = String(req.params.freightId || '');
    if (activeFreightLocks.has(freightId)) {
      res.status(409).json({
        error: 'Este frete está sendo processado simultaneamente por outro operador.',
        code: 'CONCURRENT_LOCK_CONFLICT',
      });
      return;
    }

    activeFreightLocks.add(freightId);
    try {
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      if (
        freight.expedicaoResponsavelId !== null ||
        freight.situacaoOperacional !== 'DISPONIVEL_FILA'
      ) {
        res.status(409).json({
          error: `Este frete já foi assumido por ${freight.expedicaoResponsavelNome || 'outro operador da Expedição'} e não está mais disponível na fila.`,
          code: 'ALREADY_CLAIMED',
          claimedBy: freight.expedicaoResponsavelNome,
        });
        return;
      }

      const sp = formatSaoPauloDateTime();
      freight.expedicaoResponsavelId = user.id;
      freight.expedicaoResponsavelNome = user.name;
      freight.situacaoOperacional = 'RECEBIDO';
      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;

      const sub = getOrCreateSubDoc(freight.id);
      appendHistoryEntry(sub, {
        actorId: user.id,
        actorName: user.name,
        actorSector: 'Expedição',
        eventType: 'ASSUMIR_FILA',
        summary: `Frete assumido na fila da Expedição por ${user.name}.`,
        newResponsibleName: user.name,
      });

      persistFreightAndSubDoc(freight, sub);

      pushFreightNotification({
        recipientId: freight.comercialResponsavelId,
        title: `Frete ${freight.protocol} assumido na Expedição`,
        subtitle: `${user.name} assumiu a preparação operacional do frete (${freight.cliente}).`,
        dotColor: 'blue',
        targetSection: 'fretes_comercial',
        targetId: freight.id,
        dedupeKey: `claimed:${freight.id}:${user.id}`,
      });

      res.json({
        ok: true,
        freight: sanitizeFreightForUser(freight, user),
      });
    } finally {
      activeFreightLocks.delete(freightId);
    }
  });

}
