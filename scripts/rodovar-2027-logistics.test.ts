/**
 * RODOVAR CONECTA 2027 — Automated Verification Suite
 * Validates:
 * 1. Dual independent classification (Origem Comercial vs Modalidade de Execução)
 * 2. CT-e XML parser + duplicate detection (44-digit access key & emitente+serie+numero)
 * 3. Mandatory document validation (RPA auto-exempt for FROTA_PROPRIA; CT-e reflects XML import)
 * 4. Real last-freight date calculation (zero fake prefill)
 * 5. Intelligent routing calculation, conflict validation (capacity, height, ZMRC, maintenance), and optimization
 * 6. RBAC permission helpers for Roteirização, Frota Rodovar, and Autorizações de Coleta approval
 */
import assert from 'node:assert/strict';
import {
  parseCteXmlContent,
  checkCteDuplicityAcrossFreights,
  computeOperationalDatesSummaryForEntity,
  evaluateIntelligentRoute,
  optimizeRouteStopSequence,
} from '../src/server/logisticsHubEngine';
import {
  computeMandatoryDocumentsStatus,
  getMissingMandatoryDocumentsErrors,
} from '../src/lib/expeditionValidation';
import {
  canAccessRoteirizacao,
  canAccessFrotaRodovar,
  canAccessAutorizacoesColeta,
  canApproveAutorizacaoColeta,
} from '../src/lib/permissions';
import type {
  Employee,
  RodovarFleetVehicle,
  RouteStopItem,
  UnifiedFreightRecord,
} from '../src/types';

function makeBaseFreight(overrides: Partial<UnifiedFreightRecord> = {}): UnifiedFreightRecord {
  return {
    id: 'fr-test-1',
    protocol: 'RDV-900',
    revision: 1,
    createdAtIso: '2026-11-10T09:00:00.000Z',
    updatedAtIso: '2026-11-10T09:00:00.000Z',
    empresaMarca: 'RODOVAR',
    unidadeOperacional: 'BA - Salvador',
    origemComercial: 'FRETEBRAS',
    modalidadeExecucao: 'FROTA_PROPRIA',
    comercialResponsavelId: 'u-com',
    comercialResponsavelNome: 'Comercial Teste',
    expedicaoResponsavelId: 'u-exp',
    expedicaoResponsavelNome: 'Expedição Teste',
    monitoramentoResponsavelId: 'u-mon',
    monitoramentoResponsavelNome: 'Monitoramento Teste',
    cliente: 'CLIENTE INDUSTRIAL TESTE LTDA',
    origemCidadeUf: 'Salvador - BA',
    enderecoColeta: 'Rodovia BR-324, Km 12',
    destinoCidadeUf: 'Guarulhos - SP',
    enderecoEntrega: 'Av. Presidente Dutra, Km 215',
    tipoCarga: 'Bobinas Metálicas',
    pesoKg: 12000,
    volumes: 10,
    veiculoNecessario: 'Truck Sider',
    dataColetaIso: '2026-11-12',
    janelaColetaInicio: '08:00',
    janelaColetaFim: '12:00',
    dataEntregaPrevistaIso: '2026-11-15',
    janelaEntregaInicio: '08:00',
    janelaEntregaFim: '17:00',
    valorContratadoCentavos: 850000,
    condicoesComerciais: 'Frete dedicado',
    condicoesOperacionais: 'Lona e cintas',
    situacaoComercial: 'EM_MONITORAMENTO',
    situacaoOperacional: 'LIBERADO_MONITORAMENTO',
    situacaoMonitoramento: 'CARREGADO_EM_TRANSPORTE',
    situacaoFinanceira: 'NAO_INICIADO',
    checklistFechamento: {
      motoristaConfirmado: true,
      veiculoConfirmado: true,
      condicoesConferidas: true,
      documentosConferidos: true,
      videochamadaRealizada: true,
      ordemColetaEnviadaMotorista: true,
    },
    checklistConcluidosCount: 5,
    requerReconfirmacaoOperacional: false,
    devolvidoParaCorrecao: false,
    anexosCount: 0,
    ocorrenciasAbertasCount: 0,
    ocorrenciasImpeditivasCount: 0,
    comentariosCount: 0,
    comprovanteEntregaConferido: false,
    autorId: 'u-com',
    autorNome: 'Comercial Teste',
    createdAtFormatted: '10/11/2026 09:00',
    updatedAtFormatted: '10/11/2026 09:00',
    ...overrides,
  };
}

function runTests() {
  console.log('Running RODOVAR CONECTA 2027 Logistics Verification Suite...');

  // 1. CT-e XML Parsing
  const sampleXml = `
    <cteProc>
      <CTe>
        <infCte Id="CTe29261112345678000199570010000456781000012345">
          <ide>
            <serie>1</serie>
            <nCT>45678</nCT>
            <dhEmi>2026-11-18T14:30:00-03:00</dhEmi>
          </ide>
          <emit>
            <CNPJ>12345678000199</CNPJ>
            <xNome>RODOVAR LOGISTICA E TRANSPORTES LTDA</xNome>
          </emit>
        </infCte>
      </CTe>
    </cteProc>
  `;
  const parsed = parseCteXmlContent(sampleXml);
  assert.equal(parsed.valid, true, 'Valid CT-e XML should parse');
  assert.ok(parsed.extracted, 'Extracted payload must be present');
  assert.equal(parsed.extracted?.numero, '45678');
  assert.equal(parsed.extracted?.serie, '1');
  assert.equal(parsed.extracted?.chaveAcesso44, '29261112345678000199570010000456781000012345');
  assert.equal(parsed.extracted?.emitenteCnpj, '12345678000199');
  assert.equal(parsed.extracted?.emitenteNome, 'RODOVAR LOGISTICA E TRANSPORTES LTDA');
  assert.equal(parsed.extracted?.dataEmissaoIso, '2026-11-18');

  const invalidXml = parseCteXmlContent('not xml content');
  assert.equal(invalidXml.valid, false, 'Invalid XML must fail cleanly');

  // 2. CT-e Duplicity Detection (key and emitter+series+number)
  const existingFreight = makeBaseFreight({
    id: 'fr-existing',
    protocol: 'RDV-101',
    cteControle: {
      numero: '45678',
      serie: '1',
      chaveAcesso44: '29261112345678000199570010000456781000012345',
      emitenteCnpj: '12.345.678/0001-99',
      emitenteNome: 'RODOVAR LOGISTICA E TRANSPORTES LTDA',
      statusFiscal: 'XML_IMPORTADO',
      ultimaAtualizacaoEm: '2026-11-18T15:00:00.000Z',
    },
  });

  const dupByKey = checkCteDuplicityAcrossFreights([existingFreight], 'fr-new', {
    chaveAcesso44: '29261112345678000199570010000456781000012345',
  });
  assert.equal(dupByKey.duplicate, true, 'Duplicate 44-digit CT-e key must be blocked');

  const dupByNumSeriesEmitter = checkCteDuplicityAcrossFreights([existingFreight], 'fr-new', {
    numero: '45678',
    serie: '1',
    emitenteCnpj: '12345678000199',
  });
  assert.equal(
    dupByNumSeriesEmitter.duplicate,
    true,
    'Duplicate emitter+series+number must be blocked'
  );

  const nonDupDifferentEmitter = checkCteDuplicityAcrossFreights([existingFreight], 'fr-new', {
    numero: '45678',
    serie: '1',
    emitenteCnpj: '99888777000166',
  });
  assert.equal(
    nonDupDifferentEmitter.duplicate,
    false,
    'Same number with different emitter should be allowed'
  );

  const sameFreightUpdate = checkCteDuplicityAcrossFreights([existingFreight], 'fr-existing', {
    chaveAcesso44: '29261112345678000199570010000456781000012345',
  });
  assert.equal(sameFreightUpdate.duplicate, false, 'Updating same freight must not self-conflict');

  // 3. Mandatory Documents Validation: RPA auto-exempt for FROTA_PROPRIA + CT-e XML reflects VALIDADO
  const ownFleetFreight = makeBaseFreight({
    origemComercial: 'FRETEBRAS',
    modalidadeExecucao: 'FROTA_PROPRIA',
    cteControle: {
      numero: '45678',
      serie: '1',
      statusFiscal: 'XML_IMPORTADO',
      ultimaAtualizacaoEm: '2026-11-18T15:00:00.000Z',
    },
  });
  const docsOwnFleet = computeMandatoryDocumentsStatus(ownFleetFreight, []);
  assert.equal(docsOwnFleet.CTE, 'VALIDADO', 'CT-e with XML_IMPORTADO should count as VALIDADO');
  assert.equal(docsOwnFleet.RPA, 'IGNORADO', 'RPA must be auto-exempt for FROTA_PROPRIA');
  assert.equal(docsOwnFleet.MDFE, 'PENDENTE', 'MDF-e still required unless attached/dispensed');

  const missingOwnFleet = getMissingMandatoryDocumentsErrors(ownFleetFreight, []);
  assert.equal(missingOwnFleet.length, 1, 'Only MDF-e should be reported as missing');
  assert.ok(missingOwnFleet[0].includes('MDF-e'));

  const thirdPartyFreight = makeBaseFreight({
    origemComercial: 'FRETEBRAS',
    modalidadeExecucao: 'TRANSPORTADOR_TERCEIRIZADO',
  });
  const docsThirdParty = computeMandatoryDocumentsStatus(thirdPartyFreight, []);
  assert.equal(docsThirdParty.RPA, 'PENDENTE', 'RPA must remain PENDENTE for third-party carrier');

  // 4. Real Last-Freight Date Calculation (no fake prefill)
  const freightsHistory: UnifiedFreightRecord[] = [
    makeBaseFreight({
      id: 'f-done-1',
      protocol: 'RDV-010',
      placaVeiculo: 'RDV-1A01',
      motoristaNome: 'Carlos Silva',
      dataColetaIso: '2026-10-05',
      dataEntregaPrevistaIso: '2026-10-08',
      situacaoMonitoramento: 'FINALIZADO',
      updatedAtIso: '2026-10-08T18:20:00.000Z',
    }),
    makeBaseFreight({
      id: 'f-done-2',
      protocol: 'RDV-022',
      placaVeiculo: 'RDV-1A01',
      motoristaNome: 'Carlos Silva',
      dataColetaIso: '2026-11-01',
      dataEntregaPrevistaIso: '2026-11-04',
      situacaoMonitoramento: 'ENTREGUE',
      updatedAtIso: '2026-11-04T16:40:00.000Z',
    }),
    makeBaseFreight({
      id: 'f-active-3',
      protocol: 'RDV-035',
      placaVeiculo: 'RDV-1A01',
      motoristaNome: 'Carlos Silva',
      dataColetaIso: '2026-11-22',
      dataEntregaPrevistaIso: '2026-11-25',
      situacaoMonitoramento: 'CARREGADO_EM_TRANSPORTE',
      updatedAtIso: '2026-11-22T10:00:00.000Z',
    }),
  ];

  const summary = computeOperationalDatesSummaryForEntity(freightsHistory, {
    placaVeiculo: 'RDV1A01',
  });
  assert.equal(summary.totalViagensConcluidas, 2);
  assert.equal(summary.ultimoFreteProtocol, 'RDV-022');
  assert.equal(summary.ultimoFreteDataIso, '2026-11-04');
  assert.equal(summary.ultimaColetaDataIso, '2026-11-22');
  assert.equal(summary.dataPrevistaConclusaoIso, '2026-11-25');

  const emptySummary = computeOperationalDatesSummaryForEntity(freightsHistory, {
    placaVeiculo: 'ZZZ-9999',
  });
  assert.equal(emptySummary.totalViagensConcluidas, 0);
  assert.equal(
    emptySummary.ultimoFreteDataIso,
    undefined,
    'Must not fabricate last freight date when no completed trips exist'
  );

  // 5. Intelligent Routing Evaluation + Conflict Detection + Optimization
  const vehicleMaint: RodovarFleetVehicle = {
    id: 'veh-maint',
    codigoInterno: 'FROTA-99',
    placa: 'RDV-9Z99',
    modelo: 'VW Constellation 24.280',
    tipoVeiculo: 'Truck Baú',
    tipoCarroceria: 'Baú Seco',
    capacidadeKg: 10000,
    capacidadeVolumeM3: 45,
    alturaMetros: 4.5, // exceeds 4.40m Brazilian legal truck height
    larguraMetros: 2.5,
    comprimentoMetros: 8.5,
    eixos: 3,
    motoristaResponsavelNome: 'Carlos Silva',
    statusOperacional: 'MANUTENCAO',
    quilometragemAtualKm: 120000,
    unidadeBase: 'SP - Guarulhos',
    documentos: [],
    historicoManutencao: [],
    updatedAtIso: '2026-11-01T00:00:00.000Z',
    updatedAtFormatted: '01/11/2026 00:00',
  };

  const stops: RouteStopItem[] = [
    {
      id: 'st-1',
      ordem: 1,
      tipo: 'ORIGEM_COLETA',
      clienteNome: 'Cliente A',
      endereco: 'Av. Industrial, 100 - Centro',
      cidadeUf: 'São Paulo - SP',
      pesoKg: 6000,
      volumes: 20,
      latitude: 0,
      longitude: 0,
    },
    {
      id: 'st-2',
      ordem: 2,
      tipo: 'COLETA_ADICIONAL',
      clienteNome: 'Cliente B',
      endereco: 'Rua Central, 200',
      cidadeUf: 'Campinas - SP',
      pesoKg: 5500,
      volumes: 15,
      latitude: 0,
      longitude: 0,
    },
    {
      id: 'st-3',
      ordem: 3,
      tipo: 'ENTREGA_FINAL',
      clienteNome: 'Cliente Final',
      endereco: 'Rodovia BR-324, Km 10',
      cidadeUf: 'Salvador - BA',
      pesoKg: 11500,
      volumes: 35,
      latitude: 0,
      longitude: 0,
    },
  ];

  const evaluation = evaluateIntelligentRoute({
    dataOperacaoIso: '2026-11-23',
    horarioSaidaPrevisto: '08:00',
    modalidadeExecucao: 'FROTA_PROPRIA',
    veiculoFrotaId: vehicleMaint.id,
    placaVeiculo: vehicleMaint.placa,
    modeloVeiculo: vehicleMaint.modelo,
    tipoCarroceria: vehicleMaint.tipoCarroceria,
    capacidadeMaxKg: vehicleMaint.capacidadeKg,
    capacidadeMaxM3: vehicleMaint.capacidadeVolumeM3,
    alturaVeiculoMetros: vehicleMaint.alturaMetros,
    eixosVeiculo: vehicleMaint.eixos,
    motoristaNome: vehicleMaint.motoristaResponsavelNome,
    paradas: stops,
    pesoTotalCargaKg: 11500, // exceeds 10000 kg capacity
    volumesTotais: 35,
    volumeTotalM3: 50, // exceeds 45 m³ capacity
    allFleetVehicles: [vehicleMaint],
    allExistingRoutes: [],
  });

  assert.ok(evaluation.distanciaTotalKm > 1500, 'Distance SP->BA should be realistic (> 1500km)');
  assert.ok(
    evaluation.custoOperacionalTotalEstimadoCentavos > 0,
    'Total estimated operational cost must be positive'
  );
  const conflictCategories = evaluation.alertasConflito.map((c) => c.categoria);
  assert.ok(
    conflictCategories.includes('VEICULO_INDISPONIVEL'),
    'Maintenance vehicle conflict expected'
  );
  assert.ok(conflictCategories.includes('CAPACIDADE_PESO'), 'Weight overload conflict expected');
  assert.ok(conflictCategories.includes('CAPACIDADE_VOLUME'), 'Volume overload conflict expected');
  assert.ok(conflictCategories.includes('DIMENSAO_ALTURA'), 'Height limit conflict expected');
  assert.ok(
    conflictCategories.includes('RESTRICAO_CAMINHAO'),
    'ZMRC urban truck restriction alert expected for São Paulo'
  );

  const optimized = optimizeRouteStopSequence(stops);
  assert.equal(optimized.length, 3);
  assert.equal(optimized[0].ordem, 1);

  // 6. RBAC Permission Checks
  const adminUser = {
    id: 'u-adm',
    name: 'Admin',
    email: 'adm@rodovar.com',
    roleTitle: 'Admin',
    department: 'Administrativo',
    accessLevel: 'ADMINISTRADOR',
    avatar: '',
    approvalStatus: 'APROVADO',
    phoneExt: '',
    joinedAt: '',
    active: true,
  } as Employee;

  const expedicaoUser = {
    ...adminUser,
    id: 'u-exp',
    department: 'Expedição',
    accessLevel: 'FUNCIONARIO',
    accessProfile: 'EXPEDICAO',
  } as Employee;

  const comercialUser = {
    ...adminUser,
    id: 'u-com',
    department: 'Comercial',
    accessLevel: 'FUNCIONARIO',
    accessProfile: 'COMERCIAL',
  } as Employee;

  assert.equal(canAccessRoteirizacao(expedicaoUser), true);
  // Páginas padrão (29/11/2026): Frota e Autorizações só com liberação manual para Expedição e Comercial
  assert.equal(canAccessFrotaRodovar(expedicaoUser), false);
  assert.equal(canAccessAutorizacoesColeta(comercialUser), false);
  // Regra atual: só Diretoria e Gerentes autorizam a frota da casa
  assert.equal(canApproveAutorizacaoColeta(expedicaoUser), false);
  assert.equal(canApproveAutorizacaoColeta(adminUser), false);
  assert.equal(canApproveAutorizacaoColeta({ ...expedicaoUser, name: 'Genivaldo', roleTitle: 'Gerente de Logística', department: 'Logística' } as Employee), true);
  // Gerência é só Luciano e Genivaldo
  assert.equal(canApproveAutorizacaoColeta({ ...expedicaoUser, name: 'Outro Colaborador', roleTitle: 'Gerente de Logística', department: 'Logística' } as Employee), false);
  assert.equal(
    canApproveAutorizacaoColeta(comercialUser),
    false,
    'Commercial operator without approval role must NOT approve own-fleet collection authorizations'
  );

  console.log('ALL RODOVAR CONECTA 2027 TESTS PASSED!');
}

runTests();
