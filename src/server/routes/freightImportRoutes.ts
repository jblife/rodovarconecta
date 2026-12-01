// Rotas de fretes extraídas do unifiedFreightEngine.ts (divisão em módulos, nov/2026). Mesma lógica.
import type { Express } from 'express';
import type { FreightRouteContext } from './freightRouteContext.ts';
import { isIsolatedTestEnv, isNeonConfigured, sql } from '../../../neon.ts';
import { computeMandatoryDocumentsStatus, formatBRLFromCentavos } from '../../lib/expeditionValidation.ts';
import { canAccessComercialFreights, canAccessExpedicaoFreights, canAccessFinanceiroFreights } from '../../lib/permissions.ts';
import type { Employee, FreightCteControl, FreightCteFiscalStatus, FreightExecutionModality, OperationalUnit, OwnFleetTripCosts, UnifiedFreightRecord } from '../../types/index.ts';
import { checkCteDuplicityAcrossFreights, parseCteXmlContent, registerLogisticsHubRoutes } from '../logisticsHubEngine.ts';
import { formatSaoPauloDateTime } from '../saoPauloTime.ts';
import type { Response } from 'express';
import type { FreightSubDocument } from '../unifiedFreightEngine.ts';

export function registerFreightImportRoutes(app: Express, ctx: FreightRouteContext): void {
  const {
    allocateNextProtocol,
    appendHistoryEntry,
    appendServerAuditLog,
    canUserAccessFreightRecord,
    freightSubDocs,
    freightsIndex,
    getOrCreateSubDoc,
    persistFreightAndSubDoc,
    requireApprovedSession,
    sanitizeFreightForUser,
  } = ctx;

  // -------------------------------------------------------------------------
  // RESTORE FREIGHTS FROM JSON BACKUP (3.2-PRO)
  // -------------------------------------------------------------------------
  app.post(
    '/api/admin/restore-freights-json-backup',
    requireApprovedSession,
    async (req: any, res: Response): Promise<void> => {
      const user = req.sessionUser as Employee;
      if (!user || user.id !== 'emp-admin-master') {
        res.status(403).json({ error: 'Acesso restrito ao Administrador Master.' });
        return;
      }

      const backupData = req.body as any;
      if (!backupData || typeof backupData !== 'object') {
        res.status(400).json({ error: 'Payload JSON inválido.' });
        return;
      }

      const schemaVersion = backupData.schema_version || backupData.schemaVersion;
      if (schemaVersion !== '3.2-PRO') {
        res.status(400).json({ error: `Versão de schema incompatível: ${schemaVersion}. Esperado "3.2-PRO".` });
        return;
      }

      const entregas = backupData.entregas || backupData.freights;
      if (!Array.isArray(entregas)) {
        res.status(400).json({ error: 'Coleção de entregas/fretes não encontrada no arquivo JSON.' });
        return;
      }

      const checkOnly = Boolean(backupData.checkOnly);
      const currentCount = freightsIndex.size;

      const identifiers: string[] = [];
      const inconsistencies: string[] = [];
      let validCount = 0;

      for (const [idx, item] of entregas.entries()) {
        if (!item || typeof item !== 'object') {
          inconsistencies.push(`Item #${idx + 1}: objeto inválido`);
          continue;
        }
        const tracking = item.trackingCode || item.protocol || item.id || `Item #${idx + 1}`;
        const st = String(item.status || '').toLowerCase();
        identifiers.push(String(tracking));

        if (st !== 'coletando' && st !== 'em_transito') {
          inconsistencies.push(`Frete ${tracking}: status "${item.status}" (deve ser coletando ou em_trânsito)`);
        } else {
          validCount++;
        }
      }

      if (checkOnly) {
        res.json({
          ok: true,
          preview: {
            schemaVersion,
            totalFound: entregas.length,
            validCount,
            identifiers: identifiers.slice(0, 25),
            inconsistencies,
            currentRecordsToDelete: currentCount,
          },
        });
        return;
      }

      // Safety backup of current freights
      const safetyBackup = {
        timestamp: new Date().toISOString(),
        freights: Array.from(freightsIndex.values()),
      };

      try {
        freightsIndex.clear();
        freightSubDocs.clear();

        if (isNeonConfigured && !isIsolatedTestEnv() && sql) {
          await sql`DELETE FROM rodovar_fretes`;
        }

        let importedCount = 0;
        for (const item of entregas) {
          const st = String(item.status || '').toLowerCase();
          if (st !== 'coletando' && st !== 'em_transito') continue;

          const id = String(item.id || `ent-${Math.random().toString(36).substring(2, 11)}`);
          const trackingCode = String(item.trackingCode || item.protocol || `RDV${Math.floor(1000 + Math.random() * 9000)}`);
          const cliente = String(item.cliente || 'CLIENTE GERAL');
          const motorista = String(item.motorista || item.motoristaNome || 'MOTORISTA GERAL');
          const origem = String(item.origem || 'Origem');
          const destino = String(item.destino || 'Destino');
          const freteEmpresa = Number(item.frete_empresa || item.valorFreteEmpresa) || 0;
          const freteMotorista = Number(item.frete_motorista || item.valorFreteMotorista) || 0;
          const dataColeta = item.data_coleta ? String(item.data_coleta).slice(0, 10) : new Date().toISOString().slice(0, 10);
          const observacoes = String(item.observacoes || '');
          const historico = Array.isArray(item.historico) ? item.historico : [
            {
              id: 'evt-' + Math.random().toString(36).substring(2, 9),
              timestamp: new Date().toISOString(),
              usuario: 'master',
              usuarionome: 'Administrador Master',
              cargo: 'Master',
              descricao: 'Restaurado via Backup JSON 3.2-PRO'
            }
          ];

          const situacaoMonitoramento = st === 'coletando' ? 'NOVO_PARA_CARREGAR' : 'CARREGADO_EM_TRANSPORTE';

          const newFreight: UnifiedFreightRecord = {
            id,
            protocol: trackingCode,
            empresaMarca: 'RODOVAR',
            unidadeOperacional: 'BA - Salvador' as OperationalUnit,
            cliente,
            clienteContato: item.tel_cliente || undefined,
            origemCidadeUf: origem,
            enderecoColeta: origem,
            destinoCidadeUf: destino,
            enderecoEntrega: destino,
            tipoCarga: 'Carga Geral',
            pesoKg: 0,
            volumes: 1,
            veiculoNecessario: 'Carreta / Truck',
            dataColetaIso: dataColeta,
            janelaColetaInicio: '08:00',
            janelaColetaFim: '18:00',
            dataEntregaPrevistaIso: item.prazo ? String(item.prazo).slice(0, 10) : dataColeta,
            janelaEntregaInicio: '08:00',
            janelaEntregaFim: '18:00',
            comercialResponsavelId: item.userId || 'col-master',
            comercialResponsavelNome: item.vendedor || 'Administrador Master',
            expedicaoResponsavelId: 'col-master',
            expedicaoResponsavelNome: 'Administrador Master',
            monitoramentoResponsavelId: 'col-master',
            monitoramentoResponsavelNome: 'Administrador Master',
            valorCobradoClienteCentavos: Math.round(freteEmpresa * 100),
            valorContratadoCentavos: Math.round(freteMotorista * 100),
            condicoesComerciais: 'Restaurado via Backup 3.2-PRO',
            condicoesOperacionais: 'Restaurado via Backup 3.2-PRO',
            observacoes,
            motoristaNome: motorista,
            motoristaTelefone: item.tel_motorista || undefined,
            favorecidoPagamento: item.favorecidoPix || undefined,
            chavePix: item.chavePix || undefined,
            bancoPagamento: item.bancoPix || undefined,
            devolvidoParaCorrecao: false,
            requerReconfirmacaoOperacional: false,
            comprovanteEntregaConferido: false,
            situacaoComercial: 'EM_MONITORAMENTO',
            situacaoOperacional: 'LIBERADO_MONITORAMENTO',
            situacaoMonitoramento,
            situacaoFinanceira: 'PENDENTE',
            checklistFechamento: { motoristaConfirmado: true, veiculoConfirmado: true, condicoesConferidas: true, documentosConferidos: true, videochamadaRealizada: true, ordemColetaEnviadaMotorista: true },
            anexosCount: 0,
            comentariosCount: 0,
            ocorrenciasAbertasCount: 0,
            ocorrenciasImpeditivasCount: 0,
            checklistConcluidosCount: 6,
            autorId: item.userId || 'col-master',
            autorNome: item.vendedor || 'Administrador Master',
            createdAtIso: item.created_at || new Date().toISOString(),
            createdAtFormatted: 'Agora',
            updatedAtIso: new Date().toISOString(),
            updatedAtFormatted: 'Agora',
            revision: 1,
          };

          const subDoc: FreightSubDocument = {
            freightId: id,
            anexos: [],
            comentarios: [],
            ocorrencias: [],
            historico: historico.map((h: any) => ({
              id: h.id || 'evt-' + Math.random().toString(36).substring(2, 9),
              freightId: id,
              timestamp: h.timestamp || new Date().toISOString(),
              usuarioId: h.usuario || 'master',
              usuarioNome: h.usuarionome || 'Administrador Master',
              cargo: h.cargo || 'Master',
              descricao: h.descricao || 'Restaurado via Backup',
            })),
          };

          freightsIndex.set(id, newFreight);
          freightSubDocs.set(id, subDoc);
          persistFreightAndSubDoc(newFreight, subDoc);
          importedCount++;
        }

        ctx.bumpFreightsDataVersion();
        res.json({
          ok: true,
          importedCount,
          message: `✓ Restaurados ${importedCount} fretes com sucesso (schema 3.2-PRO).`,
        });
      } catch (err) {
        console.error('Error restoring freights backup:', err);
        // Rollback
        freightsIndex.clear();
        freightSubDocs.clear();
        for (const f of safetyBackup.freights) {
          freightsIndex.set(f.id, f);
        }
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Falha na transação de restauração de fretes.',
          code: 'RESTORE_TRANSACTION_FAILED',
        });
      }
    }
  );

  // --------------------------------------------------------------------------
  // 2027-A. CONTROLE DE CT-e COM NUMERAÇÃO, IMPORTAÇÃO DE XML E BLOQUEIO DE DUPLICIDADE
  // --------------------------------------------------------------------------
  app.post(
    '/api/meus-fretes/:freightId/cte',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      if (
        !canUserAccessFreightRecord(freight, user) &&
        !canAccessExpedicaoFreights(user) &&
        !canAccessFinanceiroFreights(user)
      ) {
        res.status(403).json({ error: 'Sem permissão para atualizar o controle de CT-e deste frete.' });
        return;
      }

      const body = req.body || {};
      const sp = formatSaoPauloDateTime();
      let numero = String(body.numero || '').replace(/\D/g, '').trim();
      let serie = String(body.serie || '1').trim() || '1';
      let chaveAcesso44 = String(body.chaveAcesso44 || '').replace(/\D/g, '').trim();
      let dataEmissaoIso = String(body.dataEmissaoIso || '').trim().slice(0, 10);
      let emitenteNome = String(body.emitenteNome || '').trim().slice(0, 160);
      let emitenteCnpj = String(body.emitenteCnpj || '').replace(/\D/g, '').slice(0, 14);
      let statusFiscal: FreightCteFiscalStatus = (
        ['PENDENTE', 'VINCULADO', 'XML_IMPORTADO', 'VALIDADO_INTERNAMENTE'].includes(body.statusFiscal)
          ? body.statusFiscal
          : 'PENDENTE'
      ) as FreightCteFiscalStatus;
      let xmlFileName = body.xmlFileName ? String(body.xmlFileName).slice(0, 180) : freight.cteControle?.xmlFileName;
      const dacteFileName = body.dacteFileName
        ? String(body.dacteFileName).slice(0, 180)
        : freight.cteControle?.dacteFileName;

      // Se recebeu conteúdo XML, parsear automaticamente os campos válidos do CT-e
      if (typeof body.xmlContent === 'string' && body.xmlContent.trim().length > 0) {
        const parsed = parseCteXmlContent(body.xmlContent);
        if (!parsed.valid || !parsed.extracted) {
          res.status(400).json({
            error: parsed.error || 'XML do CT-e inválido.',
            code: 'INVALID_CTE_XML',
          });
          return;
        }
        numero = parsed.extracted.numero;
        serie = parsed.extracted.serie;
        chaveAcesso44 = parsed.extracted.chaveAcesso44 || chaveAcesso44;
        dataEmissaoIso = parsed.extracted.dataEmissaoIso || dataEmissaoIso;
        emitenteNome = parsed.extracted.emitenteNome || emitenteNome;
        emitenteCnpj = parsed.extracted.emitenteCnpj || emitenteCnpj;
        statusFiscal = 'XML_IMPORTADO';
        xmlFileName = xmlFileName || `CTe_${numero}_Serie_${serie}.xml`;
      }

      if (chaveAcesso44 && chaveAcesso44.length !== 44) {
        res.status(400).json({
          error: `A chave de acesso do CT-e deve conter exatamente 44 dígitos numéricos (informado: ${chaveAcesso44.length}).`,
          code: 'INVALID_CTE_KEY_LENGTH',
        });
        return;
      }

      // Verificar duplicidade de número/série/emitente e chave de acesso em outros fretes
      if (numero || chaveAcesso44) {
        const dup = checkCteDuplicityAcrossFreights(
          Array.from(freightsIndex.values()),
          freight.id,
          { numero, serie, chaveAcesso44, emitenteCnpj }
        );
        if (dup.duplicate) {
          res.status(409).json({
            error: dup.reason || 'Número ou chave de acesso do CT-e já cadastrado em outro frete.',
            code: 'DUPLICATE_CTE_NUMBER',
            conflictingProtocol: dup.conflictingProtocol,
          });
          return;
        }
        if (statusFiscal === 'PENDENTE') {
          statusFiscal = 'VINCULADO';
        }
      }

      const nextCte: FreightCteControl = {
        numero: numero || undefined,
        serie: numero ? serie : undefined,
        chaveAcesso44: chaveAcesso44 || undefined,
        dataEmissaoIso: dataEmissaoIso || undefined,
        emitenteNome: emitenteNome || undefined,
        emitenteCnpj: emitenteCnpj || undefined,
        statusFiscal,
        xmlAnexoId: body.xmlAnexoId || freight.cteControle?.xmlAnexoId,
        xmlFileName,
        dacteAnexoId: body.dacteAnexoId || freight.cteControle?.dacteAnexoId,
        dacteFileName,
        ultimaAtualizacaoEm: sp.formatted,
        atualizadoPorId: user.id,
        atualizadoPorNome: user.name,
        observacoes:
          body.observacoes !== undefined
            ? String(body.observacoes || '').trim().slice(0, 500) || undefined
            : freight.cteControle?.observacoes,
      };

      freight.cteControle = nextCte;
      const sub = getOrCreateSubDoc(freight.id);
      freight.documentosObrigatoriosStatus = computeMandatoryDocumentsStatus(freight, sub.anexos);
      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;

      appendHistoryEntry(sub, {
        actorId: user.id,
        actorName: user.name,
        actorSector: user.department || 'Expedição',
        eventType: 'ATUALIZACAO_CTE',
        summary:
          statusFiscal === 'PENDENTE'
            ? `CT-e mantido como PENDENTE para vinculação posterior por ${user.name}.`
            : `Controle de CT-e atualizado por ${user.name}: Nº ${nextCte.numero || '—'} / Série ${nextCte.serie || '1'} • Status: ${statusFiscal}${nextCte.chaveAcesso44 ? ` • Chave ${nextCte.chaveAcesso44.slice(0, 12)}...` : ''}.`,
      });

      persistFreightAndSubDoc(freight, sub);
      appendServerAuditLog(
        user.id,
        user.name,
        user.accessLevel,
        'ATUALIZACAO_CONTROLE_CTE',
        `Frete ${freight.protocol}: CT-e Nº ${nextCte.numero || 'PENDENTE'} (Série ${nextCte.serie || '—'}) • Status ${statusFiscal}.`,
        req.ip
      );

      res.json({
        ok: true,
        freight: sanitizeFreightForUser(freight, user),
        cteControle: nextCte,
        historico: sub.historico,
      });
    }
  );

  // --------------------------------------------------------------------------
  // 2027-B. CUSTOS OPERACIONAIS DA FROTA PRÓPRIA (SEPARADO DO FRETE TERCEIRO)
  // --------------------------------------------------------------------------
  app.put(
    '/api/meus-fretes/:freightId/frota-custos',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      const freightId = String(req.params.freightId || '');
      const freight = freightsIndex.get(freightId);
      if (!freight) {
        res.status(404).json({ error: 'Frete não encontrado.' });
        return;
      }

      if (
        !canUserAccessFreightRecord(freight, user) &&
        !canAccessExpedicaoFreights(user) &&
        !canAccessFinanceiroFreights(user)
      ) {
        res.status(403).json({ error: 'Sem permissão para lançar custos da frota própria.' });
        return;
      }

      const body = req.body || {};
      const combustivelCentavos = Math.max(0, Math.round(Number(body.combustivelCentavos) || 0));
      const pedagioCentavos = Math.max(0, Math.round(Number(body.pedagioCentavos) || 0));
      const despesasOperacionaisCentavos = Math.max(
        0,
        Math.round(Number(body.despesasOperacionaisCentavos) || 0)
      );
      const kmPercorridos = Math.max(0, Math.round(Number(body.kmPercorridos) || 0));
      const custoEstimadoCentavos = Math.max(
        0,
        Math.round(
          Number(body.custoEstimadoCentavos) ||
            combustivelCentavos + pedagioCentavos + despesasOperacionaisCentavos
        )
      );
      const custoRealizadoCentavos =
        body.custoRealizadoCentavos !== undefined
          ? Math.max(0, Math.round(Number(body.custoRealizadoCentavos) || 0))
          : combustivelCentavos + pedagioCentavos + despesasOperacionaisCentavos;

      const sp = formatSaoPauloDateTime();
      const custos: OwnFleetTripCosts = {
        combustivelCentavos,
        pedagioCentavos,
        despesasOperacionaisCentavos,
        kmPercorridos,
        custoEstimadoCentavos,
        custoRealizadoCentavos,
        observacoes: String(body.observacoes || '').trim().slice(0, 500) || undefined,
        atualizadoEm: sp.formatted,
        atualizadoPorId: user.id,
        atualizadoPorNome: user.name,
      };

      freight.custosFrotaPropria = custos;
      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;

      const sub = getOrCreateSubDoc(freight.id);
      appendHistoryEntry(sub, {
        actorId: user.id,
        actorName: user.name,
        actorSector: user.department || 'Operacional',
        eventType: 'CUSTO_FROTA_PROPRIA',
        summary: `Custos operacionais de frota própria atualizados por ${user.name}: Realizado ${formatBRLFromCentavos(custoRealizadoCentavos)} (${kmPercorridos} km • Combustível ${formatBRLFromCentavos(combustivelCentavos)} • Pedágio ${formatBRLFromCentavos(pedagioCentavos)}).`,
      });

      persistFreightAndSubDoc(freight, sub);
      appendServerAuditLog(
        user.id,
        user.name,
        user.accessLevel,
        'CUSTO_FROTA_PROPRIA',
        `Frete ${freight.protocol}: Custos frota própria R$ ${(custoRealizadoCentavos / 100).toFixed(2)} (${kmPercorridos} km).`,
        req.ip
      );

      res.json({
        ok: true,
        freight: sanitizeFreightForUser(freight, user),
        custosFrotaPropria: custos,
        historico: sub.historico,
      });
    }
  );

  // --------------------------------------------------------------------------
  // 2027-C. IMPORTAÇÃO AUTORIZADA DE ARQUIVO FRETEBRAS (JSON OU CSV)
  // --------------------------------------------------------------------------
  app.post(
    '/api/meus-fretes/import-fretebras',
    requireApprovedSession,
    (req: any, res: Response) => {
      const user = req.sessionUser as Employee;
      if (!canAccessComercialFreights(user)) {
        res.status(403).json({
          error: 'Apenas usuários autorizados do Comercial podem importar fretes da FreteBras.',
        });
        return;
      }

      const body = req.body || {};
      const rows = Array.isArray(body.rows) ? body.rows : [];
      const fileName = String(body.fileName || 'importacao-fretebras.csv').slice(0, 140);
      if (rows.length === 0) {
        res.status(400).json({ error: 'Nenhum registro válido encontrado no arquivo enviado.' });
        return;
      }

      const sp = formatSaoPauloDateTime();
      const created: UnifiedFreightRecord[] = [];
      const validModalities: FreightExecutionModality[] = [
        'FROTA_PROPRIA',
        'TRANSPORTADOR_TERCEIRIZADO',
        'MOTORISTA_AUTONOMO',
        'VEICULO_CONTRATADO',
      ];

      for (const item of rows.slice(0, 50)) {
        const cliente = String(item.cliente || '').trim();
        const origem = String(item.origemCidadeUf || item.origem || '').trim();
        const destino = String(item.destinoCidadeUf || item.destino || '').trim();
        if (!cliente || !origem || !destino) continue;

        const protocol = allocateNextProtocol();
        const id = `frete-${protocol.replace('#', '')}-${Date.now().toString(36)}-${Math.random()
          .toString(36)
          .slice(2, 5)}`;
        const modalidade: FreightExecutionModality = validModalities.includes(item.modalidadeExecucao)
          ? item.modalidadeExecucao
          : 'TRANSPORTADOR_TERCEIRIZADO';

        const valorCobrado = Math.max(0, Math.round(Number(item.valorCobradoClienteCentavos) || 0));
        const valorContratado = Math.max(0, Math.round(Number(item.valorContratadoCentavos) || 0));
        const dataColetaIso = String(item.dataColetaIso || sp.dateOnlyIso).slice(0, 10);

        const newFreight: UnifiedFreightRecord = {
          id,
          protocol,
          empresaMarca: 'RODOVAR',
          unidadeOperacional: 'BA - Salvador',
          origemComercial: 'FRETEBRAS',
          modalidadeExecucao: modalidade,
          fretebrasInfo: {
            anuncioRef: String(item.anuncioRef || item.fretebrasAnuncioRef || '').trim() || undefined,
            linkOrigem: String(item.linkOrigem || item.fretebrasLinkOrigem || '').trim() || undefined,
            dataContratacaoIso: String(item.dataContratacaoIso || sp.dateOnlyIso).slice(0, 10),
            modalidadeTransporte: modalidade,
            statusIntegracao: 'ARQUIVO_IMPORTADO',
            importadoDeArquivo: fileName,
          },
          cteControle: {
            statusFiscal: 'PENDENTE',
            ultimaAtualizacaoEm: sp.formatted,
            atualizadoPorId: user.id,
            atualizadoPorNome: user.name,
          },
          cliente: cliente.slice(0, 140),
          origemCidadeUf: origem.slice(0, 100),
          enderecoColeta: String(item.enderecoColeta || origem).slice(0, 240),
          destinoCidadeUf: destino.slice(0, 100),
          enderecoEntrega: String(item.enderecoEntrega || destino).slice(0, 240),
          tipoCarga: String(item.tipoCarga || 'Carga Geral').slice(0, 120),
          pesoKg: Math.max(0, Number(item.pesoKg) || 0),
          volumes: Math.max(0, Math.round(Number(item.volumes) || 1)),
          veiculoNecessario: String(item.veiculoNecessario || 'Carreta Sider').slice(0, 100),
          dataColetaIso,
          janelaColetaInicio: '08:00',
          janelaColetaFim: '18:00',
          dataEntregaPrevistaIso: String(item.dataEntregaPrevistaIso || dataColetaIso).slice(0, 10),
          janelaEntregaInicio: '08:00',
          janelaEntregaFim: '18:00',
          comercialResponsavelId: user.id,
          comercialResponsavelNome: user.name,
          expedicaoResponsavelId: null,
          expedicaoResponsavelNome: null,
          monitoramentoResponsavelId: null,
          monitoramentoResponsavelNome: null,
          valorCobradoClienteCentavos: valorCobrado,
          valorContratadoCentavos: valorContratado,
          motoristaNome: String(item.motoristaNome || '').trim() || undefined,
          placaVeiculo: String(item.placaVeiculo || '').trim().toUpperCase() || undefined,
          condicoesComerciais: String(item.observacoes || `Importado de arquivo autorizado FreteBras (${fileName}).`),
          condicoesOperacionais: '',
          devolvidoParaCorrecao: false,
          requerReconfirmacaoOperacional: false,
          comprovanteEntregaConferido: false,
          situacaoComercial: 'EM_NEGOCIACAO',
          situacaoOperacional: 'NAO_ENVIADO',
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
          summary: `Frete ${protocol} [FRETEBRAS • ${modalidade}] importado via arquivo autorizado "${fileName}" por ${user.name}.`,
        });

        persistFreightAndSubDoc(newFreight, sub);
        created.push(sanitizeFreightForUser(newFreight, user));
      }

      appendServerAuditLog(
        user.id,
        user.name,
        user.accessLevel,
        'IMPORTACAO_ARQUIVO_FRETEBRAS',
        `Importou ${created.length} frete(s) via arquivo autorizado "${fileName}".`,
        req.ip
      );

      res.status(201).json({
        ok: true,
        importedCount: created.length,
        freights: created,
      });
    }
  );

  // --------------------------------------------------------------------------
  // 2027-D. REGISTRAR ROTAS DA CENTRAL LOGÍSTICA 2027 (FROTA, AUTORIZAÇÕES, ROTEIRIZAÇÃO)
  // --------------------------------------------------------------------------
  registerLogisticsHubRoutes({
    app,
    requireApprovedSession,
    getAllFreights: () => Array.from(freightsIndex.values()),
    getFreightById: (id) => freightsIndex.get(id),
    saveFreight: (freight, historyEntry) => {
      const sp = formatSaoPauloDateTime();
      freight.updatedAtIso = sp.iso;
      freight.updatedAtFormatted = sp.formatted;
      freight.revision += 1;
      const sub = getOrCreateSubDoc(freight.id);
      if (historyEntry) {
        appendHistoryEntry(sub, historyEntry);
      }
      persistFreightAndSubDoc(freight, sub);
    },
    appendServerAuditLog,
  });
}
