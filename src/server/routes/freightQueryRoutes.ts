// Rotas de fretes extraídas do unifiedFreightEngine.ts (divisão em módulos, nov/2026). Mesma lógica.
import type { Express } from 'express';
import type { FreightRouteContext } from './freightRouteContext.ts';
import { isIsolatedTestEnv, isNeonConfigured, queryMonitoringFreightsFromNeon } from '../../../neon.ts';
import { canAccessComercialFreights, canAccessExpedicaoFreights, canAccessMonitoramentoFreights, canViewFreightTeam } from '../../lib/permissions.ts';
import type { Employee, MonitoringFreightStatus, UnifiedFreightDetailsPayload, UnifiedFreightRecord } from '../../types/index.ts';
import { formatSaoPauloDateTime } from '../saoPauloTime.ts';
import crypto from 'crypto';
import type { Response } from 'express';
import path from 'path';

export function registerFreightQueryRoutes(app: Express, ctx: FreightRouteContext): void {
  const {
    canUserAccessFreightRecord,
    freightStorageRepo,
    freightsIndex,
    loadSubDoc,
    requireApprovedSession,
    sanitizeFreightForUser,
  } = ctx;

  // --------------------------------------------------------------------------
  // 3. LIST / KANBAN QUERY WITH ORIGIN-SCOPED FILTERING, SERVER PAGINATION & ETAG
  //    Supports area = 'COMERCIAL' | 'EXPEDICAO' | 'MONITORAMENTO'
  // --------------------------------------------------------------------------
  app.get('/api/meus-fretes', requireApprovedSession, async (req: any, res: Response) => {
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Vary', 'Authorization, Cookie');

    const user = req.sessionUser as Employee;
    const area = String(req.query.area || 'COMERCIAL').toUpperCase();
    const scope = String(req.query.scope || 'MEUS').toUpperCase(); // 'MEUS' | 'DISPONIVEIS' | 'EQUIPE'
    const viewModeRaw = String(req.query.viewMode || 'ALL').toUpperCase();
    const viewMode: 'ATIVOS' | 'FINALIZADOS' | 'ALL' =
      viewModeRaw === 'ATIVOS' || viewModeRaw === 'FINALIZADOS' ? viewModeRaw : 'ALL';
    const responsavelFilterId = String(req.query.responsavelId || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();
    const periodo = String(req.query.periodo || 'TODOS').toUpperCase(); // 'TODOS' | 'HOJE' | 'SEMANA' | 'MES' | 'ATRASADOS'
    const situacao = String(req.query.situacao || 'TODAS').toUpperCase();
    const includeCanceled = req.query.includeCanceled === 'true' || situacao === 'CANCELADO';
    const cursor = String(req.query.cursor || '').trim();
    const hasExplicitPage = req.query.page !== undefined && req.query.page !== '';
    const page = Math.max(1, Number(req.query.page) || 1);
    const defaultLimit = viewMode === 'ATIVOS' || viewMode === 'FINALIZADOS' ? 12 : 25;
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || defaultLimit));
    const columnLimit = Math.min(25, Math.max(2, Number(req.query.columnLimit) || 10));
    const omitKanban = req.query.omitKanban === 'true';
    const compact = req.query.compact === 'true';
    const checkOnly = req.query.checkOnly === 'true';
    const sinceVersion = req.query.sinceVersion !== undefined ? Number(req.query.sinceVersion) : null;

    // Enforce module permission at origin BEFORE querying DB or reading records
    if (area === 'COMERCIAL') {
      if (!canAccessComercialFreights(user)) {
        res.status(403).json({
          error: 'Acesso negado: você não possui autorização para acessar Meus Fretes — Comercial.',
          code: 'FORBIDDEN_COMERCIAL',
        });
        return;
      }
    } else if (area === 'EXPEDICAO') {
      if (!canAccessExpedicaoFreights(user)) {
        res.status(403).json({
          error: 'Acesso negado: você não possui autorização para acessar Meus Fretes — Expedição.',
          code: 'FORBIDDEN_EXPEDICAO',
        });
        return;
      }
    } else if (area === 'MONITORAMENTO') {
      if (!canAccessMonitoramentoFreights(user)) {
        res.status(403).json({
          error: 'Acesso negado: você não possui autorização para acessar Fretes Ativos — Monitoramento.',
          code: 'FORBIDDEN_MONITORAMENTO',
        });
        return;
      }
    } else {
      res.status(400).json({ error: 'Área inválida. Use COMERCIAL, EXPEDICAO ou MONITORAMENTO.' });
      return;
    }

    // Security check: if user tries to query team scope or another user's ID without explicit team permission -> 403!
    const hasTeamPerm = canViewFreightTeam(user);
    if (
      scope === 'EQUIPE' ||
      (responsavelFilterId && responsavelFilterId !== user.id && responsavelFilterId !== 'TODOS')
    ) {
      if (!hasTeamPerm) {
        res.status(403).json({
          error:
            'Permissão negada: você só pode consultar sua própria carteira/fila individual.',
          code: 'FORBIDDEN_TEAM_QUERY',
        });
        return;
      }
    }

    // ETag & lightweight version sync check to avoid redundant DB queries / payload transfers
    const querySignature = [
      ctx.getFreightsDataVersion(),
      user.id,
      area,
      scope,
      viewMode,
      responsavelFilterId,
      search,
      periodo,
      situacao,
      includeCanceled ? '1' : '0',
      cursor,
      page,
      limit,
      columnLimit,
      omitKanban ? '1' : '0',
      compact ? '1' : '0',
      String(req.query.origemComercial || ''),
      String(req.query.modalidadeExecucao || ''),
      String(req.query.cliente || ''),
      String(req.query.veiculo || ''),
      String(req.query.motorista || ''),
      String(req.query.cte || ''),
      String(req.query.dataIso || ''),
    ].join('|');
    const etag = `W/"fretes-v${ctx.getFreightsDataVersion()}-${crypto
      .createHash('sha1')
      .update(querySignature)
      .digest('hex')
      .slice(0, 12)}"`;
    res.setHeader('ETag', etag);

    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }

    if (checkOnly) {
      if (sinceVersion !== null && sinceVersion === ctx.getFreightsDataVersion()) {
        res.json({ ok: true, unchanged: true, dataVersion: ctx.getFreightsDataVersion() });
        return;
      }
      res.json({ ok: true, unchanged: false, dataVersion: ctx.getFreightsDataVersion() });
      return;
    }

    const nowDate = new Date();
    const todaySp = formatSaoPauloDateTime(nowDate).dateOnlyIso;
    const weekStartDate = new Date(nowDate.getTime() - 7 * 86400000);
    const weekEndDate = new Date(nowDate.getTime() + 7 * 86400000);
    const weekStartIso = formatSaoPauloDateTime(weekStartDate).dateOnlyIso;
    const weekEndIso = formatSaoPauloDateTime(weekEndDate).dateOnlyIso;
    const monthPrefix = todaySp.slice(0, 7);

    const emptyComercialCounters = {
      EM_NEGOCIACAO: 0,
      CONTRATADO: 0,
      AGUARDANDO_EXPEDICAO: 0,
      NA_EXPEDICAO: 0,
      EM_MONITORAMENTO: 0,
      EM_TRANSPORTE: 0,
      FINALIZADO: 0,
      CANCELADO: 0,
    };
    const emptyExpedicaoCounters = {
      RECEBIDO: 0,
      EM_PREPARACAO: 0,
      LIBERADO_MONITORAMENTO: 0,
      AGUARDANDO_FECHAMENTO: 0,
      FECHADO: 0,
      AGUARDANDO_COLETA: 0,
      EM_TRANSPORTE: 0,
      CONCLUIDO: 0,
      COLETAS_HOJE: 0,
      PENDENCIAS: 0,
      CANCELADO: 0,
      DISPONIVEIS_FILA: 0,
    };

    const projectCompactFinalizedRow = (f: any) => ({
      id: f.id,
      protocol: f.protocol,
      empresaMarca: f.empresaMarca,
      cliente: f.cliente,
      motoristaNome: f.motoristaNome || '',
      origemCidadeUf: f.origemCidadeUf,
      destinoCidadeUf: f.destinoCidadeUf,
      dataColetaIso: f.dataColetaIso,
      dataEntregaPrevistaIso: f.dataEntregaPrevistaIso,
      entregaComprovadaEm: f.entregaComprovadaEm,
      situacaoComercial: f.situacaoComercial,
      situacaoOperacional: f.situacaoOperacional,
      situacaoMonitoramento: f.situacaoMonitoramento,
      comprovanteEntregaConferido: Boolean(f.comprovanteEntregaConferido),
      monitoramentoResponsavelId: f.monitoramentoResponsavelId,
      monitoramentoResponsavelNome: f.monitoramentoResponsavelNome,
      updatedAtIso: f.updatedAtIso,
      updatedAtFormatted: f.updatedAtFormatted,
      revision: f.revision,
    });

    // Primary indexed Neon SQL path for MONITORAMENTO active & finalized paginated views
    if (
      area === 'MONITORAMENTO' &&
      (viewMode === 'ATIVOS' || viewMode === 'FINALIZADOS') &&
      !cursor &&
      isNeonConfigured &&
      !isIsolatedTestEnv()
    ) {
      const neonResult = await queryMonitoringFreightsFromNeon({
        scope: scope === 'EQUIPE' ? 'EQUIPE' : 'MEUS',
        userId: user.id,
        isTesteLogin: false,
        responsavelFilterId,
        viewMode,
        search,
        periodo,
        situacao,
        includeCanceled,
        todaySp,
        weekStartIso,
        weekEndIso,
        monthPrefix,
        page,
        limit,
        compact: compact && viewMode === 'FINALIZADOS',
      });

      if (neonResult) {
        const sanitizedNeonItems = neonResult.items.map((item) =>
          compact && viewMode === 'FINALIZADOS'
            ? projectCompactFinalizedRow(item)
            : sanitizeFreightForUser(item as UnifiedFreightRecord, user, false)
        );
        const totalMatched = neonResult.totalMatched;
        const totalPages = Math.max(1, Math.ceil(totalMatched / limit));
        const hasMore = page * limit < totalMatched;
        const nextCursor =
          hasMore && sanitizedNeonItems.length > 0
            ? sanitizedNeonItems[sanitizedNeonItems.length - 1].id
            : null;

        res.json({
          ok: true,
          area,
          scope,
          viewMode,
          page,
          limit,
          totalPages,
          totalMatched,
          items: sanitizedNeonItems,
          nextCursor,
          hasMore,
          dataVersion: ctx.getFreightsDataVersion(),
          comercialCounters: emptyComercialCounters,
          expedicaoCounters: emptyExpedicaoCounters,
          monitoramentoCounters: neonResult.counters,
          kanbanColumns: {},
          serverTimeFormatted: formatSaoPauloDateTime().formatted,
        });
        return;
      }
    }

    const allRecords = Array.from(freightsIndex.values());

    // Step 1: Origin-level ownership filtering (NEVER leak unauthorized records)
    let scopedRecords = allRecords.filter((f) => {
      if (area === 'COMERCIAL') {
        if (scope === 'EQUIPE' && hasTeamPerm) {
          if (responsavelFilterId && responsavelFilterId !== 'TODOS') {
            return f.comercialResponsavelId === responsavelFilterId;
          }
          return true;
        }
        return f.comercialResponsavelId === user.id;
      } else if (area === 'EXPEDICAO') {
        if (f.situacaoOperacional === 'NAO_ENVIADO') return false;
        if (scope === 'DISPONIVEIS') {
          return (
            f.expedicaoResponsavelId === null &&
            f.situacaoOperacional === 'DISPONIVEL_FILA' &&
            ['AGUARDANDO_EXPEDICAO', 'NA_EXPEDICAO'].includes(f.situacaoComercial)
          );
        }
        if (scope === 'EQUIPE' && hasTeamPerm) {
          if (responsavelFilterId && responsavelFilterId !== 'TODOS') {
            return f.expedicaoResponsavelId === responsavelFilterId;
          }
          return f.expedicaoResponsavelId !== null;
        }
        return f.expedicaoResponsavelId === user.id;
      } else {
        // MONITORAMENTO (Fretes Ativos)
        const isReleasedToMon =
          f.situacaoMonitoramento &&
          f.situacaoMonitoramento !== 'NAO_LIBERADO' &&
          f.situacaoMonitoramento !== 'DEVOLVIDO_EXPEDICAO' &&
          f.situacaoMonitoramento !== 'CANCELADO';
        if (!isReleasedToMon && !includeCanceled) return false;

        if (scope === 'EQUIPE' && hasTeamPerm) {
          if (responsavelFilterId && responsavelFilterId !== 'TODOS') {
            return f.monitoramentoResponsavelId === responsavelFilterId;
          }
          return Boolean(f.monitoramentoResponsavelId);
        }
        return f.monitoramentoResponsavelId === user.id;
      }
    });

    const availableToClaimCount =
      area === 'EXPEDICAO'
        ? allRecords.filter(
            (f) =>
              f.expedicaoResponsavelId === null &&
              f.situacaoOperacional === 'DISPONIVEL_FILA' &&
              ['AGUARDANDO_EXPEDICAO', 'NA_EXPEDICAO'].includes(f.situacaoComercial)
          ).length
        : 0;

    const isCanceledFreight = (f: UnifiedFreightRecord): boolean =>
      f.situacaoComercial === 'CANCELADO' ||
      f.situacaoOperacional === 'CANCELADO' ||
      f.situacaoMonitoramento === 'CANCELADO';

    const matchesSearchAndPeriod = (f: UnifiedFreightRecord): boolean => {
      if (search) {
        const hay = [
          f.protocol,
          f.cliente,
          f.origemCidadeUf,
          f.destinoCidadeUf,
          f.motoristaNome || '',
          f.placaVeiculo || '',
          f.placaCarreta || '',
          f.tipoCarga || '',
          f.comercialResponsavelNome || '',
          f.expedicaoResponsavelNome || '',
          f.monitoramentoResponsavelNome || '',
          f.ultimaLocalizacaoInformada || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }

      if (periodo === 'HOJE') {
        return (
          f.dataColetaIso === todaySp ||
          f.dataEntregaPrevistaIso === todaySp ||
          (f.updatedAtIso || '').slice(0, 10) === todaySp
        );
      }
      if (periodo === 'SEMANA') {
        const refDate = f.dataColetaIso || (f.updatedAtIso || '').slice(0, 10);
        return refDate >= weekStartIso && refDate <= weekEndIso;
      }
      if (periodo === 'MES') {
        const refDate = f.dataColetaIso || (f.updatedAtIso || '').slice(0, 10);
        return refDate.slice(0, 7) === monthPrefix;
      }
      if (periodo === 'ATRASADOS') {
        return (
          (f.dataColetaIso < todaySp &&
            !['EM_MONITORAMENTO', 'EM_TRANSPORTE', 'FINALIZADO', 'CANCELADO'].includes(
              f.situacaoComercial
            )) ||
          (f.dataEntregaPrevistaIso < todaySp && f.situacaoComercial !== 'FINALIZADO') ||
          f.devolvidoParaCorrecao ||
          f.requerReconfirmacaoOperacional ||
          f.ocorrenciasAbertasCount > 0
        );
      }
      return true;
    };

    const preCancelScopedRecords = scopedRecords;
    const preCancelFilteredForCounters = preCancelScopedRecords.filter(matchesSearchAndPeriod);

    // Step 2: Filter out canceled unless explicitly requested
    if (!includeCanceled) {
      scopedRecords = scopedRecords.filter((f) => !isCanceledFreight(f));
    }

    const isMonitoringPendingFreight = (f: UnifiedFreightRecord): boolean =>
      !isCanceledFreight(f) && !['ENTREGUE', 'FINALIZADO'].includes(f.situacaoMonitoramento || '');

    // Monitoring scope counters computed BEFORE search/period/viewMode so "Ver Finalizados (N)" & KPI cards reflect full authorized scope
    const monActiveStages: MonitoringFreightStatus[] = [
      'NOVO_PARA_CARREGAR',
      'EM_DESLOCAMENTO_COLETA',
      'NO_LOCAL_COLETA',
      'AGUARDANDO_EMISSAO',
      'CARREGADO_EM_TRANSPORTE',
      'NO_LOCAL_ENTREGA',
    ];
    const monCompletedStages: MonitoringFreightStatus[] = ['ENTREGUE', 'FINALIZADO'];

    const nonCanceledMonScope = preCancelScopedRecords.filter((f) => !isCanceledFreight(f));
    const monScopeNovo = nonCanceledMonScope.filter(
      (f) => f.situacaoMonitoramento === 'NOVO_PARA_CARREGAR'
    ).length;
    const monScopeDesloc = nonCanceledMonScope.filter(
      (f) => f.situacaoMonitoramento === 'EM_DESLOCAMENTO_COLETA'
    ).length;
    const monScopeNoLocalColeta = nonCanceledMonScope.filter(
      (f) => f.situacaoMonitoramento === 'NO_LOCAL_COLETA'
    ).length;
    const monScopeEmissao = nonCanceledMonScope.filter(
      (f) => f.situacaoMonitoramento === 'AGUARDANDO_EMISSAO'
    ).length;
    const monScopeTransporte = nonCanceledMonScope.filter(
      (f) => f.situacaoMonitoramento === 'CARREGADO_EM_TRANSPORTE'
    ).length;
    const monScopeNoLocalEntrega = nonCanceledMonScope.filter(
      (f) => f.situacaoMonitoramento === 'NO_LOCAL_ENTREGA'
    ).length;
    const monScopeEntregue = nonCanceledMonScope.filter(
      (f) => f.situacaoMonitoramento === 'ENTREGUE'
    ).length;
    const monScopeFinalizado = nonCanceledMonScope.filter(
      (f) => f.situacaoMonitoramento === 'FINALIZADO'
    ).length;

    const monitoramentoCounters = {
      NOVO_PARA_CARREGAR: monScopeNovo,
      EM_DESLOCAMENTO_COLETA: monScopeDesloc,
      NO_LOCAL_COLETA: monScopeNoLocalColeta,
      AGUARDANDO_EMISSAO: monScopeEmissao,
      CARREGADO_EM_TRANSPORTE: monScopeTransporte,
      NO_LOCAL_ENTREGA: monScopeNoLocalEntrega,
      ENTREGUE: monScopeEntregue,
      FINALIZADO: monScopeFinalizado,
      COLETAS_HOJE: nonCanceledMonScope.filter(
        (f) =>
          f.dataColetaIso === todaySp &&
          monActiveStages.includes(f.situacaoMonitoramento || 'NAO_LIBERADO')
      ).length,
      PENDENCIAS: nonCanceledMonScope.filter(isMonitoringPendingFreight).length,
      CANCELADO: preCancelScopedRecords.filter(isCanceledFreight).length,
      TOTAL_ATIVOS:
        monScopeNovo +
        monScopeDesloc +
        monScopeEmissao +
        monScopeNoLocalColeta +
        monScopeTransporte +
        monScopeNoLocalEntrega,
      completedCount: monScopeEntregue + monScopeFinalizado,
    };

    // Step 3: Search & Period filters
    scopedRecords = scopedRecords.filter(matchesSearchAndPeriod);

    // Sort newest updated / protocol descending
    scopedRecords.sort((a, b) => {
      if (b.updatedAtIso !== a.updatedAtIso) {
        return b.updatedAtIso.localeCompare(a.updatedAtIso);
      }
      return b.id.localeCompare(a.id);
    });

    // Helper functions to match grouped stages cleanly
    const matchesComercialStage = (f: UnifiedFreightRecord, stage: string): boolean => {
      if (stage === 'AGUARDANDO_EXPEDICAO' || stage === 'NA_EXPEDICAO') {
        return ['AGUARDANDO_EXPEDICAO', 'NA_EXPEDICAO', 'CONTRATADO'].includes(f.situacaoComercial);
      }
      if (stage === 'EM_MONITORAMENTO' || stage === 'EM_TRANSPORTE') {
        return ['EM_MONITORAMENTO', 'EM_TRANSPORTE'].includes(f.situacaoComercial);
      }
      if (stage === 'FINALIZADO' || stage === 'CONCLUIDO') {
        return ['FINALIZADO', 'CONCLUIDO'].includes(f.situacaoComercial as string);
      }
      return f.situacaoComercial === stage;
    };

    const matchesExpedicaoStage = (f: UnifiedFreightRecord, stage: string): boolean => {
      if (stage === 'RECEBIDO') {
        return f.situacaoOperacional === 'RECEBIDO';
      }
      if (stage === 'EM_PREPARACAO' || stage === 'AGUARDANDO_FECHAMENTO') {
        return ['EM_PREPARACAO', 'AGUARDANDO_FECHAMENTO', 'DEVOLVIDO_CORRECAO', 'FECHADO'].includes(
          f.situacaoOperacional
        );
      }
      if (stage === 'LIBERADO_MONITORAMENTO') {
        return ['LIBERADO_MONITORAMENTO', 'AGUARDANDO_COLETA', 'EM_TRANSPORTE', 'CONCLUIDO'].includes(
          f.situacaoOperacional
        );
      }
      return f.situacaoOperacional === stage;
    };

    // Compute counters over authorized records & active search/period filters (excluding canceled from active stages, always counting CANCELADO accurately)
    const activeComercialPool = scopedRecords.filter((f) => !isCanceledFreight(f));
    const comercialCounters = {
      EM_NEGOCIACAO: activeComercialPool.filter((f) => f.situacaoComercial === 'EM_NEGOCIACAO').length,
      CONTRATADO: activeComercialPool.filter((f) => f.situacaoComercial === 'CONTRATADO').length,
      AGUARDANDO_EXPEDICAO: activeComercialPool.filter((f) =>
        matchesComercialStage(f, 'AGUARDANDO_EXPEDICAO')
      ).length,
      NA_EXPEDICAO: activeComercialPool.filter((f) =>
        matchesComercialStage(f, 'AGUARDANDO_EXPEDICAO')
      ).length,
      EM_MONITORAMENTO: activeComercialPool.filter((f) =>
        matchesComercialStage(f, 'EM_MONITORAMENTO')
      ).length,
      EM_TRANSPORTE: activeComercialPool.filter((f) =>
        matchesComercialStage(f, 'EM_MONITORAMENTO')
      ).length,
      FINALIZADO: activeComercialPool.filter((f) => matchesComercialStage(f, 'FINALIZADO')).length,
      CANCELADO: preCancelFilteredForCounters.filter(isCanceledFreight).length,
    };

    // For EXPEDICAO KPI counters, when viewing DISPONIVEIS queue, still summarize operator/team assigned active counters cleanly
    const expedicaoKpiSource =
      area === 'EXPEDICAO' && scope === 'DISPONIVEIS'
        ? allRecords.filter((f) => {
            if (f.situacaoOperacional === 'NAO_ENVIADO') return false;
            if (hasTeamPerm) return f.expedicaoResponsavelId !== null;
            return f.expedicaoResponsavelId === user.id;
          }).filter(matchesSearchAndPeriod)
        : preCancelFilteredForCounters;

    const activeExpedicaoPool = expedicaoKpiSource.filter((f) => !isCanceledFreight(f));
    const expedicaoCounters = {
      RECEBIDO: activeExpedicaoPool.filter((f) => matchesExpedicaoStage(f, 'RECEBIDO')).length,
      EM_PREPARACAO: activeExpedicaoPool.filter((f) => matchesExpedicaoStage(f, 'EM_PREPARACAO')).length,
      LIBERADO_MONITORAMENTO: activeExpedicaoPool.filter((f) =>
        matchesExpedicaoStage(f, 'LIBERADO_MONITORAMENTO')
      ).length,
      AGUARDANDO_FECHAMENTO: activeExpedicaoPool.filter(
        (f) => matchesExpedicaoStage(f, 'RECEBIDO') || matchesExpedicaoStage(f, 'EM_PREPARACAO')
      ).length,
      FECHADO: activeExpedicaoPool.filter((f) =>
        matchesExpedicaoStage(f, 'LIBERADO_MONITORAMENTO')
      ).length,
      AGUARDANDO_COLETA: activeExpedicaoPool.filter(
        (f) => f.situacaoMonitoramento === 'NOVO_PARA_CARREGAR'
      ).length,
      EM_TRANSPORTE: activeExpedicaoPool.filter(
        (f) => f.situacaoMonitoramento === 'CARREGADO_EM_TRANSPORTE'
      ).length,
      CONCLUIDO: activeExpedicaoPool.filter((f) => f.situacaoOperacional === 'CONCLUIDO').length,
      COLETAS_HOJE: activeExpedicaoPool.filter((f) => f.dataColetaIso === todaySp).length,
      PENDENCIAS: activeExpedicaoPool.filter(
        (f) => f.situacaoOperacional !== 'CONCLUIDO'
      ).length,
      CANCELADO: expedicaoKpiSource.filter(isCanceledFreight).length,
      DISPONIVEIS_FILA: availableToClaimCount,
    };

    // Apply viewMode separation for MONITORAMENTO (skip viewMode restriction when specifically viewing PENDENCIAS)
    let filteredList = scopedRecords;
    if (area === 'MONITORAMENTO' && situacao !== 'PENDENCIAS') {
      if (viewMode === 'ATIVOS') {
        filteredList = filteredList.filter((f) =>
          monActiveStages.includes(f.situacaoMonitoramento || 'NAO_LIBERADO')
        );
      } else if (viewMode === 'FINALIZADOS') {
        filteredList = filteredList.filter((f) =>
          monCompletedStages.includes(f.situacaoMonitoramento || 'NAO_LIBERADO')
        );
      }
    }

    // Apply specific status filter if selected
    if (situacao && situacao !== 'TODAS') {
      if (area === 'COMERCIAL') {
        filteredList = filteredList.filter((f) => matchesComercialStage(f, situacao));
      } else if (area === 'EXPEDICAO') {
        filteredList = filteredList.filter((f) => matchesExpedicaoStage(f, situacao));
      } else if (situacao === 'PENDENCIAS') {
        filteredList = filteredList.filter(isMonitoringPendingFreight);
      } else {
        filteredList = filteredList.filter((f) => f.situacaoMonitoramento === situacao);
      }
    }

    // RODOVAR CONECTA 2027: Filtros avançados por origem comercial, modalidade de execução, cliente, veículo, motorista, CT-e e data
    const filterOrigemComercial = String(req.query.origemComercial || '').trim().toUpperCase();
    const filterModalidade = String(req.query.modalidadeExecucao || '').trim().toUpperCase();
    const filterCliente = String(req.query.cliente || '').trim().toLowerCase();
    const filterVeiculo = String(req.query.veiculo || '').trim().toLowerCase();
    const filterMotorista = String(req.query.motorista || '').trim().toLowerCase();
    const filterCte = String(req.query.cte || '').trim().toLowerCase();
    const filterDataIso = String(req.query.dataIso || '').trim().slice(0, 10);

    if (filterOrigemComercial && filterOrigemComercial !== 'TODAS') {
      filteredList = filteredList.filter((f) => {
        const effOrigem = f.origemComercial || (f.fretebrasInfo?.anuncioRef ? 'FRETEBRAS' : 'CLIENTE_DIRETO');
        return effOrigem === filterOrigemComercial;
      });
    }
    if (filterModalidade && filterModalidade !== 'TODAS') {
      filteredList = filteredList.filter((f) => {
        const effMod = f.modalidadeExecucao || (f.veiculoFrotaId ? 'FROTA_PROPRIA' : 'TRANSPORTADOR_TERCEIRIZADO');
        return effMod === filterModalidade;
      });
    }
    if (filterCliente) {
      filteredList = filteredList.filter((f) =>
        `${f.cliente || ''} ${f.clienteNomeFantasia || ''} ${f.clienteCnpj || ''}`.toLowerCase().includes(filterCliente)
      );
    }
    if (filterVeiculo) {
      filteredList = filteredList.filter((f) =>
        `${f.placaVeiculo || ''} ${f.placaCarreta || ''} ${f.veiculoNecessario || ''}`.toLowerCase().includes(filterVeiculo)
      );
    }
    if (filterMotorista) {
      filteredList = filteredList.filter((f) =>
        `${f.motoristaNome || ''} ${f.motoristaCpf || ''}`.toLowerCase().includes(filterMotorista)
      );
    }
    if (filterCte) {
      if (filterCte === 'pendente') {
        filteredList = filteredList.filter(
          (f) => !f.cteControle?.numero && f.documentosObrigatoriosStatus?.CTE !== 'VALIDADO'
        );
      } else if (filterCte === 'vinculado' || filterCte === 'emitido') {
        filteredList = filteredList.filter(
          (f) => Boolean(f.cteControle?.numero) || f.documentosObrigatoriosStatus?.CTE === 'VALIDADO'
        );
      } else {
        filteredList = filteredList.filter((f) =>
          `${f.cteControle?.numero || ''} ${f.cteControle?.chaveAcesso44 || ''} ${f.cteControle?.serie || ''}`
            .toLowerCase()
            .includes(filterCte)
        );
      }
    }
    if (filterDataIso) {
      filteredList = filteredList.filter(
        (f) => f.dataColetaIso === filterDataIso || f.dataEntregaPrevistaIso === filterDataIso
      );
    }

    // Cursor or Page pagination for flat list
    let startIdx = 0;
    if (cursor) {
      const foundIdx = filteredList.findIndex((f) => f.id === cursor);
      if (foundIdx >= 0) startIdx = foundIdx + 1;
    } else if (hasExplicitPage) {
      startIdx = (page - 1) * limit;
    }
    const pageSlice = filteredList.slice(startIdx, startIdx + limit);
    const totalPages = Math.max(1, Math.ceil(filteredList.length / limit));
    const hasMore = startIdx + limit < filteredList.length;
    const nextCursor = hasMore && pageSlice.length > 0 ? pageSlice[pageSlice.length - 1].id : null;

    const isSharedQueue = area === 'EXPEDICAO' && scope === 'DISPONIVEIS';
    const sanitizedItems = pageSlice.map((f) =>
      compact && area === 'MONITORAMENTO' && viewMode === 'FINALIZADOS'
        ? projectCompactFinalizedRow(sanitizeFreightForUser(f, user, isSharedQueue))
        : sanitizeFreightForUser(f, user, isSharedQueue)
    );

    // Build per-column Kanban slices only when requested (omitKanban skips heavy column slicing)
    const kanbanColumns: Record<
      string,
      { items: UnifiedFreightRecord[]; total: number; hasMore: boolean; nextCursor: string | null }
    > = {};

    if (!omitKanban) {
      if (area === 'COMERCIAL') {
        const colKeys = [
          'EM_NEGOCIACAO',
          'AGUARDANDO_EXPEDICAO',
          'EM_MONITORAMENTO',
          'FINALIZADO',
        ];
        for (const col of colKeys) {
          const colAll = filteredList.filter((f) => matchesComercialStage(f, col));
          const colSlice = colAll.slice(0, columnLimit);
          kanbanColumns[col] = {
            items: colSlice.map((f) => sanitizeFreightForUser(f, user, false)),
            total: colAll.length,
            hasMore: colAll.length > columnLimit,
            nextCursor: colAll.length > columnLimit ? colSlice[colSlice.length - 1].id : null,
          };
        }
      } else if (area === 'EXPEDICAO') {
        const colKeys = ['RECEBIDO', 'EM_PREPARACAO', 'LIBERADO_MONITORAMENTO'];
        for (const col of colKeys) {
          const colAll = filteredList.filter((f) => matchesExpedicaoStage(f, col));
          const colSlice = colAll.slice(0, columnLimit);
          kanbanColumns[col] = {
            items: colSlice.map((f) => sanitizeFreightForUser(f, user, isSharedQueue)),
            total: colAll.length,
            hasMore: colAll.length > columnLimit,
            nextCursor: colAll.length > columnLimit ? colSlice[colSlice.length - 1].id : null,
          };
        }
      } else {
        const colKeys: MonitoringFreightStatus[] = [
          'NOVO_PARA_CARREGAR',
          'EM_DESLOCAMENTO_COLETA',
          'NO_LOCAL_COLETA',
          'AGUARDANDO_EMISSAO',
          'CARREGADO_EM_TRANSPORTE',
          'NO_LOCAL_ENTREGA',
          'ENTREGUE',
          'FINALIZADO',
        ];
        for (const col of colKeys) {
          const colAll = filteredList.filter((f) => f.situacaoMonitoramento === col);
          const colSlice = colAll.slice(0, columnLimit);
          kanbanColumns[col] = {
            items: colSlice.map((f) => sanitizeFreightForUser(f, user, false)),
            total: colAll.length,
            hasMore: colAll.length > columnLimit,
            nextCursor: colAll.length > columnLimit ? colSlice[colSlice.length - 1].id : null,
          };
        }
      }
    }

    res.json({
      ok: true,
      area,
      scope,
      viewMode,
      page,
      limit,
      totalPages,
      totalMatched: filteredList.length,
      items: sanitizedItems,
      nextCursor,
      hasMore,
      dataVersion: ctx.getFreightsDataVersion(),
      comercialCounters,
      expedicaoCounters,
      monitoramentoCounters,
      kanbanColumns,
      storageArchitecture: freightStorageRepo.getStorageStats(),
      serverTimeFormatted: formatSaoPauloDateTime().formatted,
    });
  });

  // --------------------------------------------------------------------------
  // 4. GET SINGLE FREIGHT FULL DETAILS (WITH HISTORY, COMMENTS, ATTACHMENTS)
  // --------------------------------------------------------------------------
  app.get('/api/meus-fretes/:freightId', requireApprovedSession, (req: any, res: Response) => {
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Vary', 'Authorization, Cookie');

    const user = req.sessionUser as Employee;
    const freightId = String(req.params.freightId || '');
    const freight = freightsIndex.get(freightId);
    if (!freight) {
      res.status(404).json({ error: 'Frete não encontrado.' });
      return;
    }

    if (!canUserAccessFreightRecord(freight, user)) {
      res.status(403).json({
        error: 'Acesso negado: você não tem permissão para acessar os detalhes deste frete.',
        code: 'FORBIDDEN_FREIGHT_ACCESS',
      });
      return;
    }

    const isSharedQueueItem =
      freight.expedicaoResponsavelId === null &&
      freight.situacaoOperacional === 'DISPONIVEL_FILA' &&
      freight.comercialResponsavelId !== user.id;

    const sub = loadSubDoc(freight.id) || {
      freightId: freight.id,
      anexos: [],
      comentarios: [],
      ocorrencias: [],
      historico: [],
    };

    const payload: UnifiedFreightDetailsPayload = {
      freight: sanitizeFreightForUser(freight, user, isSharedQueueItem),
      anexos: isSharedQueueItem ? [] : sub.anexos,
      comentarios: isSharedQueueItem ? [] : sub.comentarios,
      ocorrencias: isSharedQueueItem ? [] : sub.ocorrencias,
      historico: sub.historico,
    };

    res.json({ ok: true, dataVersion: ctx.getFreightsDataVersion(), ...payload });
  });

}
