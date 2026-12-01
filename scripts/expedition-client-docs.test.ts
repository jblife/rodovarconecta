import assert from 'node:assert/strict';
import {
  classifyMandatoryDocumentByFileName,
  computeMandatoryDocumentsStatus,
  getMissingMandatoryDocumentsErrors,
} from '../src/lib/expeditionValidation.ts';
import type { UnifiedFreightAttachment, UnifiedFreightRecord } from '../src/types/index.ts';
// Senha de teste vem do ambiente (nunca fixa no código). Ex.: RODOVAR_TEST_PASSWORD='...' npx tsx <script>
// A parte de integração cria fretes de teste num portal em execução: só roda quando a senha e o
// endereço do portal de TESTE são informados (nunca use o portal de produção).
const TEST_PASSWORD = String(process.env.RODOVAR_TEST_PASSWORD || '');


const BASE_URL = process.env.RODOVAR_TEST_BASE || 'http://localhost:3000';

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 15; i++) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Servidor não respondeu em http://localhost:3000/api/health');
}

async function runTests() {
  console.log('1. Testando classificação automática de arquivos (CT-e, MDF-e, RPA) e rejeição de ambiguidades...');

  assert.equal(classifyMandatoryDocumentByFileName('cte_0842.pdf'), 'CTE');
  assert.equal(classifyMandatoryDocumentByFileName('CT-E - Frete 0842.pdf'), 'CTE');
  assert.equal(classifyMandatoryDocumentByFileName('CTe_Rodovar_2027.png'), 'CTE');
  assert.equal(classifyMandatoryDocumentByFileName('Conhecimento de Transporte Eletrônico 123.pdf'), 'CTE');
  assert.equal(classifyMandatoryDocumentByFileName('conhecimento-de-transporte-ass.jpg'), 'CTE');

  assert.equal(classifyMandatoryDocumentByFileName('mdfe_bahia.pdf'), 'MDFE');
  assert.equal(classifyMandatoryDocumentByFileName('MDF-E_9921.pdf'), 'MDFE');
  assert.equal(classifyMandatoryDocumentByFileName('Manifesto de Carga 0842.pdf'), 'MDFE');
  assert.equal(classifyMandatoryDocumentByFileName('MANIFESTO_ELETRONICO.webp'), 'MDFE');

  assert.equal(classifyMandatoryDocumentByFileName('rpa_motorista_carlos.pdf'), 'RPA');
  assert.equal(classifyMandatoryDocumentByFileName('Recibo de Pagamento Autônomo - João.pdf'), 'RPA');
  assert.equal(classifyMandatoryDocumentByFileName('recibo-de-pagamento-autonomo.png'), 'RPA');

  assert.equal(classifyMandatoryDocumentByFileName('cte_e_mdfe_juntos.pdf'), null);
  assert.equal(classifyMandatoryDocumentByFileName('manifesto_rpa_motorista.pdf'), null);
  assert.equal(classifyMandatoryDocumentByFileName('cnh_motorista.pdf'), null);
  assert.equal(classifyMandatoryDocumentByFileName('comprovante_entrega_canhoto.jpg'), null);
  console.log('   ✓ Classificação preliminar por nome e bloqueio de ambiguidades validados.');

  console.log('2. Testando cálculo de status (PENDENTE, ANEXADO, VALIDADO, IGNORADO) e bloqueio de liberação...');
  const mockFreight: Partial<UnifiedFreightRecord> = {
    id: 'frete-test-1',
    protocol: '#9999',
    documentosObrigatoriosDispensas: {},
  };

  let statuses = computeMandatoryDocumentsStatus(mockFreight, []);
  assert.deepEqual(statuses, { CTE: 'PENDENTE', MDFE: 'PENDENTE', RPA: 'PENDENTE' });
  let errors = getMissingMandatoryDocumentsErrors(mockFreight, []);
  assert.equal(errors.length, 3);

  const anexos: UnifiedFreightAttachment[] = [
    {
      id: 'att-1',
      freightId: 'frete-test-1',
      category: 'CTE',
      label: 'CT-e',
      fileName: 'CT-E_9999.pdf',
      storageName: 'fdoc-1.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1024,
      sizeLabel: '1 KB',
      conferido: false,
      uploadedById: 'u1',
      uploadedByName: 'Operador',
      uploadedAtIso: new Date().toISOString(),
      uploadedAtFormatted: '21/11/2026 10:00',
    },
  ];
  statuses = computeMandatoryDocumentsStatus(mockFreight, anexos);
  assert.equal(statuses.CTE, 'ANEXADO');
  errors = getMissingMandatoryDocumentsErrors(mockFreight, anexos);
  assert.equal(errors.length, 3);
  assert.ok(errors[0].includes('aguardando validação: CT-e'));

  anexos[0].conferido = true;
  statuses = computeMandatoryDocumentsStatus(mockFreight, anexos);
  assert.equal(statuses.CTE, 'VALIDADO');
  errors = getMissingMandatoryDocumentsErrors(mockFreight, anexos);
  assert.equal(errors.length, 2);
  console.log('   ✓ Cálculo unitário de status validado.');

  if (!TEST_PASSWORD) {
    console.log('3. Integração HTTP pulada: defina RODOVAR_TEST_PASSWORD (e RODOVAR_TEST_BASE) de um portal de teste para executá-la.');
    console.log('TESTES UNITÁRIOS CONCLUÍDOS COM SUCESSO.');
    return;
  }
  console.log('3. Testando integração real via API HTTP (Cliente, Anexos, Dispensa Auditada e Regra de Liberação)...');
  await waitForServer();

  // Login as administrador@rodovar.com.br
  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identifier: 'administrador@rodovar.com.br',
      password: TEST_PASSWORD,
    }),
  });
  const loginJson: any = await loginRes.json();
  assert.equal(loginRes.status, 200, `Login falhou: ${JSON.stringify(loginJson)}`);
  const sessionId = loginJson.sessionId;
  const csrfToken = loginJson.csrfToken;
  const authHeaders = (key: string) => ({
    'Content-Type': 'application/json',
    'X-Rodovar-Session': sessionId,
    'X-CSRF-Token': csrfToken,
    'X-Idempotency-Key': `test-key-${key}-${Date.now()}-${Math.random()}`,
  });

  let opsRes = await fetch(`${BASE_URL}/api/meus-fretes/operators`, {
    headers: { 'X-Rodovar-Session': sessionId },
  });
  let opsJson: any = await opsRes.json();
  if (!opsJson?.monitoramentoOperators?.length) {
    await fetch(`${BASE_URL}/api/admin/users/emp-teste-logistica`, {
      method: 'PUT',
      headers: authHeaders('ensure-mon-op'),
      body: JSON.stringify({
        roleTitle: 'Gerente de Logística e Expedição',
      }),
    });
    opsRes = await fetch(`${BASE_URL}/api/meus-fretes/operators`, {
      headers: { 'X-Rodovar-Session': sessionId },
    });
    opsJson = await opsRes.json();
  }
  const userId =
    opsJson?.monitoramentoOperators?.[0]?.id ||
    opsJson?.expedicaoOperators?.[0]?.id ||
    loginJson.user.id;

  // Create freight
  const createRes = await fetch(`${BASE_URL}/api/meus-fretes`, {
    method: 'POST',
    headers: authHeaders('create'),
    body: JSON.stringify({
      empresaMarca: 'RODOVAR',
      unidadeOperacional: 'BA - Salvador',
      cliente: 'INDÚSTRIA METALÚRGICA BAHIA LTDA',
      clienteCnpj: '12.345.678/0001-90',
      clienteContato: 'Roberto Silva',
      origemCidadeUf: 'Salvador/BA',
      enderecoColeta: 'Av. Industrial, 1500 - CIA Sul',
      destinoCidadeUf: 'Guarulhos/SP',
      enderecoEntrega: 'Rod. Presidente Dutra, Km 218',
      tipoCarga: 'Bobinas de Aço',
      pesoKg: 24500,
      volumes: 12,
      veiculoNecessario: 'Carreta Sider',
      dataColetaIso: '2026-11-25',
      valorCobradoClienteCentavos: 1250000,
      valorContratadoCentavos: 980000,
      condicoesComerciais: 'Frete CIF, descarga agendada às 08h.',
      condicoesOperacionais: 'Lona e cintas novas obrigatórias.',
      confirmAndSendToExpedicao: true,
    }),
  });
  const createJson: any = await createRes.json();
  assert.equal(createRes.status, 201, `Create freight falhou: ${JSON.stringify(createJson)}`);
  const freightId = createJson.freight.id;

  // Claim freight in Expedição if in DISPONIVEL_FILA
  if (createJson.freight.situacaoOperacional === 'DISPONIVEL_FILA') {
    const claimRes = await fetch(`${BASE_URL}/api/meus-fretes/${freightId}/claim`, {
      method: 'POST',
      headers: authHeaders('claim'),
    });
    assert.equal(claimRes.status, 200);
  }

  // Test Aba Cliente update (ATUALIZAR_CLIENTE) & persistence
  const clientRes = await fetch(`${BASE_URL}/api/meus-fretes/${freightId}/expedicao-action`, {
    method: 'POST',
    headers: authHeaders('client-upd'),
    body: JSON.stringify({
      action: 'ATUALIZAR_CLIENTE',
      cliente: 'INDÚSTRIA METALÚRGICA BAHIA LTDA',
      clienteNomeFantasia: 'METALBAHIA',
      clienteCnpj: '12.345.678/0001-90',
      clienteInscricaoEstadual: '104.559.221',
      clienteResponsavel: 'Roberto Silva (Gerente Logístico)',
      clienteTelefone: '(71) 99888-7766',
      clienteEmail: 'logistica@metalbahia.com.br',
      clienteEndereco: 'Av. Industrial, 1500 - CIA Sul, Simões Filho/BA - CEP 43700-000',
      clienteObservacoes: 'Cliente exige CT-e e MDF-e antes da saída do pátio.',
    }),
  });
  const clientJson: any = await clientRes.json();
  assert.equal(clientRes.status, 200, `ATUALIZAR_CLIENTE falhou: ${JSON.stringify(clientJson)}`);
  assert.equal(clientJson.freight.clienteNomeFantasia, 'METALBAHIA');
  assert.equal(clientJson.freight.clienteInscricaoEstadual, '104.559.221');
  assert.equal(clientJson.freight.clienteEmail, 'logistica@metalbahia.com.br');
  console.log('   ✓ Aba Cliente atualizada e persistida no backend.');

  // Fill complete operational data and 5 verifications (with collection order skipped via IGNORAR_ORDEM_COLETA)
  const opRes = await fetch(`${BASE_URL}/api/meus-fretes/${freightId}/operational`, {
    method: 'PUT',
    headers: authHeaders('op-upd'),
    body: JSON.stringify({
      enderecoColeta: 'Av. Industrial, 1500 - CIA Sul',
      tipoCarga: 'Bobinas de Aço',
      pesoKg: 24500,
      volumes: 12,
      veiculoNecessario: 'Carreta Sider',
      motoristaNome: 'José Carlos Pereira',
      motoristaCpf: '123.456.789-01',
      motoristaTelefone: '(71) 99123-4567',
      transportadorNome: 'JC Transportes Rodoviários',
      placaVeiculo: 'ABC1D23',
      valorContratadoCentavos: 980000,
      condicoesOperacionais: 'Lona e cintas novas obrigatórias.',
      condicoesPagamento: '70% Adiantamento / 30% Saldo na Entrega',
      monitoramentoResponsavelId: userId,
      checklistFechamento: {
        motoristaConfirmado: true,
        veiculoConfirmado: true,
        condicoesConferidas: true,
        documentosConferidos: true,
        videochamadaRealizada: true,
        ordemColetaEnviadaMotorista: false,
      },
    }),
  });
  assert.equal(opRes.status, 200);

  const skipOrderRes = await fetch(`${BASE_URL}/api/meus-fretes/${freightId}/expedicao-action`, {
    method: 'POST',
    headers: authHeaders('skip-order'),
    body: JSON.stringify({
      action: 'IGNORAR_ORDEM_COLETA',
      motivo: 'Ordem emitida no pátio',
    }),
  });
  assert.equal(skipOrderRes.status, 200);

  // Regra atual: CT-e, MDF-e e RPA são do Monitoramento e NÃO bloqueiam a liberação pela Expedição.
  // Usa uma chave de idempotência própria e não depende do resultado final (outros itens podem faltar),
  // apenas garante que nenhum desses documentos aparece como pendência da Expedição.
  const releaseWithoutDocsRes = await fetch(`${BASE_URL}/api/meus-fretes/${freightId}/expedicao-action`, {
    method: 'POST',
    headers: authHeaders('release-without-docs'),
    body: JSON.stringify({
      action: 'LIBERAR_PARA_MONITORAMENTO',
      monitoramentoResponsavelId: userId,
    }),
  });
  const releaseWithoutDocsJson: any = await releaseWithoutDocsRes.json();
  const missingWithoutDocs: string[] = releaseWithoutDocsJson.missingFields || [];
  assert.ok(
    !missingWithoutDocs.some((m) => /CT-e|MDF-e|RPA/.test(m)),
    `CT-e/MDF-e/RPA não podem bloquear a Expedição: ${JSON.stringify(missingWithoutDocs)}`
  );
  console.log('   ✓ Liberação da Expedição não exige CT-e, MDF-e e RPA (ficam com o Monitoramento).');

  // Upload CT-e PDF (auto-classified from filename "CT-E_0842_RODOVAR.pdf" even if category passed as OUTRO)
  const minimalPdfBase64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n').toString('base64');
  const uploadCteRes = await fetch(`${BASE_URL}/api/meus-fretes/${freightId}/attachments`, {
    method: 'POST',
    headers: authHeaders('upload-cte'),
    body: JSON.stringify({
      fileName: 'CT-E_0842_RODOVAR.pdf',
      category: 'OUTRO',
      dataUrl: `data:application/pdf;base64,${minimalPdfBase64}`,
    }),
  });
  const uploadCteJson: any = await uploadCteRes.json();
  assert.equal(uploadCteRes.status, 201, `Upload CT-e falhou: ${JSON.stringify(uploadCteJson)}`);
  assert.equal(uploadCteJson.attachment.category, 'CTE', 'Deveria auto-classificar como CTE pelo nome');
  assert.equal(uploadCteJson.freight.documentosObrigatoriosStatus.CTE, 'ANEXADO');
  const cteAttId = uploadCteJson.attachment.id;

  // Validate CT-e -> status changes to VALIDADO
  const verifyCteRes = await fetch(
    `${BASE_URL}/api/meus-fretes/${freightId}/attachments/${cteAttId}/verify`,
    {
      method: 'POST',
      headers: authHeaders('verify-cte'),
      body: JSON.stringify({ conferido: true }),
    }
  );
  const verifyCteJson: any = await verifyCteRes.json();
  assert.equal(verifyCteRes.status, 200);
  assert.equal(verifyCteJson.freight.documentosObrigatoriosStatus.CTE, 'VALIDADO');
  console.log('   ✓ Upload, auto-classificação e validação do CT-e concluídos.');

  // Upload MDF-e with generic name, then manually reclassify to MDFE and validate
  const uploadMdfeRes = await fetch(`${BASE_URL}/api/meus-fretes/${freightId}/attachments`, {
    method: 'POST',
    headers: authHeaders('upload-mdfe'),
    body: JSON.stringify({
      fileName: 'documento_fiscal_02.pdf',
      category: 'OUTRO',
      dataUrl: `data:application/pdf;base64,${minimalPdfBase64}`,
    }),
  });
  const uploadMdfeJson: any = await uploadMdfeRes.json();
  assert.equal(uploadMdfeRes.status, 201);
  assert.equal(uploadMdfeJson.attachment.category, 'OUTRO');
  const mdfeAttId = uploadMdfeJson.attachment.id;

  // Reclassify manually to MDFE and mark conferido: true
  const reclassMdfeRes = await fetch(
    `${BASE_URL}/api/meus-fretes/${freightId}/attachments/${mdfeAttId}/verify`,
    {
      method: 'POST',
      headers: authHeaders('reclass-mdfe'),
      body: JSON.stringify({ category: 'MDFE', label: 'MDF-e', conferido: true }),
    }
  );
  const reclassMdfeJson: any = await reclassMdfeRes.json();
  assert.equal(reclassMdfeRes.status, 200);
  assert.equal(reclassMdfeJson.attachment.category, 'MDFE');
  assert.equal(reclassMdfeJson.freight.documentosObrigatoriosStatus.MDFE, 'VALIDADO');
  console.log('   ✓ Reclassificação manual e validação do MDF-e concluídas.');

  // Test "Ignorar" RPA without justification -> MUST FAIL (400)
  const badIgnoreRes = await fetch(`${BASE_URL}/api/meus-fretes/${freightId}/expedicao-action`, {
    method: 'POST',
    headers: authHeaders('bad-ignore'),
    body: JSON.stringify({
      action: 'IGNORAR_DOCUMENTO_OBRIGATORIO',
      docType: 'RPA',
      motivo: '',
    }),
  });
  assert.equal(badIgnoreRes.status, 400, 'Dispensa sem justificativa deve ser bloqueada');

  // Test "Ignorar" RPA with justification -> status becomes IGNORADO
  const ignoreRpaRes = await fetch(`${BASE_URL}/api/meus-fretes/${freightId}/expedicao-action`, {
    method: 'POST',
    headers: authHeaders('ignore-rpa'),
    body: JSON.stringify({
      action: 'IGNORAR_DOCUMENTO_OBRIGATORIO',
      docType: 'RPA',
      motivo: 'Transportadora PJ contratada mediante CT-e próprio, sem incidência de RPA.',
      confirmed: true,
    }),
  });
  const ignoreRpaJson: any = await ignoreRpaRes.json();
  assert.equal(ignoreRpaRes.status, 200);
  assert.equal(ignoreRpaJson.freight.documentosObrigatoriosStatus.RPA, 'IGNORADO');
  assert.equal(ignoreRpaJson.freight.pendenciaDocumentalIgnorada, true);
  assert.equal(
    ignoreRpaJson.freight.documentosObrigatoriosDispensas.RPA.reason,
    'Transportadora PJ contratada mediante CT-e próprio, sem incidência de RPA.'
  );

  // Test Undo dispensation ("Desfazer dispensa") -> status returns to PENDENTE and history is preserved
  const undoRpaRes = await fetch(`${BASE_URL}/api/meus-fretes/${freightId}/expedicao-action`, {
    method: 'POST',
    headers: authHeaders('undo-rpa'),
    body: JSON.stringify({
      action: 'DESFAZER_DISPENSA_DOCUMENTO',
      docType: 'RPA',
    }),
  });
  const undoRpaJson: any = await undoRpaRes.json();
  assert.equal(undoRpaRes.status, 200);
  assert.equal(undoRpaJson.freight.documentosObrigatoriosStatus.RPA, 'PENDENTE');
  assert.ok(undoRpaJson.freight.documentosObrigatoriosHistorico.length >= 2);

  // Re-apply dispensation for RPA so we can test release with authorized dispensation
  const reIgnoreRpaRes = await fetch(`${BASE_URL}/api/meus-fretes/${freightId}/expedicao-action`, {
    method: 'POST',
    headers: authHeaders('reignore-rpa'),
    body: JSON.stringify({
      action: 'IGNORAR_DOCUMENTO_OBRIGATORIO',
      docType: 'RPA',
      motivo: 'Motorista PJ com emissão de NF-e de serviço.',
      confirmed: true,
    }),
  });
  assert.equal(reIgnoreRpaRes.status, 200);
  console.log('   ✓ Dispensa auditada (Ignorar), bloqueio sem justificativa e Desfazer Dispensa validados.');

  // Now release to Monitoramento -> MUST SUCCEED (200)
  const releaseRes = await fetch(`${BASE_URL}/api/meus-fretes/${freightId}/expedicao-action`, {
    method: 'POST',
    headers: authHeaders('release-ok'),
    body: JSON.stringify({
      action: 'LIBERAR_PARA_MONITORAMENTO',
      monitoramentoResponsavelId: userId,
    }),
  });
  const releaseJson: any = await releaseRes.json();
  assert.equal(releaseRes.status, 200, `Liberação falhou: ${JSON.stringify(releaseJson)}`);
  assert.equal(releaseJson.freight.situacaoOperacional, 'LIBERADO_MONITORAMENTO');
  console.log('   ✓ Liberação para Monitoramento concluída com CT-e/MDF-e validados e RPA dispensado.');

  // Verify persistence on fresh GET details (simulating page reload)
  const detailRes = await fetch(`${BASE_URL}/api/meus-fretes/${freightId}`, {
    headers: { 'X-Rodovar-Session': sessionId },
  });
  const detailJson: any = await detailRes.json();
  assert.equal(detailRes.status, 200);
  assert.equal(detailJson.freight.clienteNomeFantasia, 'METALBAHIA');
  assert.deepEqual(detailJson.freight.documentosObrigatoriosStatus, {
    CTE: 'VALIDADO',
    MDFE: 'VALIDADO',
    RPA: 'IGNORADO',
  });
  assert.equal(detailJson.freight.pendenciaDocumentalIgnorada, true);
  console.log('   ✓ Persistência após recarregar os dados do frete confirmada.');

  // Cleanup test freight attachments and record
  await fetch(`${BASE_URL}/api/meus-fretes/${freightId}/attachments/${cteAttId}`, {
    method: 'DELETE',
    headers: authHeaders('del-cte'),
  });
  await fetch(`${BASE_URL}/api/meus-fretes/${freightId}/attachments/${mdfeAttId}`, {
    method: 'DELETE',
    headers: authHeaders('del-mdfe'),
  });

  console.log('TODOS OS TESTES (UNITÁRIOS E INTEGRAÇÃO HTTP) CONCLUÍDOS COM SUCESSO.');
}

runTests().catch((err) => {
  console.error('Falha nos testes:', err);
  process.exit(1);
});
