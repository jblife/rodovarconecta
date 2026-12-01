import test from 'node:test';
import assert from 'node:assert/strict';
import { canApproveAutorizacaoColeta, canManageFleet, hasPagePermission } from '../src/lib/permissions';
import { expeditionVerificationIssue, hasDriverDocumentAttachment } from '../src/lib/expeditionValidation';
import { buildFreightDeleteSecret, checkFreightDeleteSecret } from '../src/server/freightDeletePassword';
import { computeSectorFlow } from '../src/server/routes/sectorFlowRoutes';

const u = (over: any) => ({ id: 'x', name: 'x', email: '', avatar: '', active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', ...over });

test('Frota: cadastro só Diretoria, Monitoramento e Gerentes', () => {
  assert.equal(canManageFleet(u({ accessProfile: 'EXPEDICAO', department: 'Expedição' }) as any), false);
  assert.equal(canManageFleet(u({ accessProfile: 'COMERCIAL', department: 'Comercial' }) as any), false);
  // Frota própria: cadastro e autorização só Diretoria e Gerência
  assert.equal(canManageFleet(u({ accessProfile: 'MONITORAMENTO', department: 'Monitoramento' }) as any), false);
  assert.equal(canManageFleet(u({ accessLevel: 'DIRETORIA', accessProfile: 'DIRETORIA' }) as any), true);
  assert.equal(canManageFleet(u({ name: 'Luciano', accessProfile: 'COMERCIAL', roleTitle: 'Gerente Comercial' }) as any), true);
  // Gerência é só Luciano e Genivaldo: outro "Gerente" no cargo não cadastra
  assert.equal(canManageFleet(u({ name: 'Fulano', accessProfile: 'COMERCIAL', roleTitle: 'Gerente Comercial' }) as any), false);
});

test('Frota da casa: só Diretoria e Gerentes autorizam', () => {
  assert.equal(canApproveAutorizacaoColeta(u({ accessProfile: 'EXPEDICAO', department: 'Expedição' }) as any), false);
  assert.equal(canApproveAutorizacaoColeta(u({ accessProfile: 'EXPEDICAO', permissoesPaginas: ['autorizacoes_coleta_aprovar'] }) as any), false);
  assert.equal(canApproveAutorizacaoColeta(u({ accessLevel: 'DIRETORIA' }) as any), true);
  assert.equal(canApproveAutorizacaoColeta(u({ name: 'Genivaldo', accessProfile: 'MONITORAMENTO', roleTitle: 'Gerente de Logística', department: 'Logística' }) as any), true);
  assert.equal(hasPagePermission(u({ accessProfile: 'EXPEDICAO' }) as any, 'autorizacoes_coleta_aprovar'), false);
});

test('Expedição: etapa 3 só passa com documento anexado', () => {
  const f: any = { condicoesOperacionais: 'Carga paletizada', valorContratadoCentavos: 100000, condicoesPagamento: '100% no carregamento' };
  const semDoc = expeditionVerificationIssue(f, 'CONDICOES_DOCS', []);
  assert.equal(semDoc?.field, 'exp-driver-docs');
  assert.equal(hasDriverDocumentAttachment([{ category: 'COMPROVANTE_VIDEOCHAMADA' } as any]), false);
  assert.equal(hasDriverDocumentAttachment([{ category: 'DOC_VEICULO_CRLV' } as any]), true);
  const comDoc = expeditionVerificationIssue(f, 'CONDICOES_DOCS', [{ category: 'DOC_MOTORISTA_CNH_RG' } as any]);
  assert.notEqual(comDoc?.field, 'exp-driver-docs');
});

test('Senha padrão de exclusão: guardada só como hash e conferida com segurança', () => {
  const s = buildFreightDeleteSecret('Exclui@2026', 'Admin');
  assert.ok(!JSON.stringify(s).includes('Exclui@2026'));
  assert.equal(checkFreightDeleteSecret(s, 'Exclui@2026'), true);
  assert.equal(checkFreightDeleteSecret(s, 'errada'), false);
  assert.equal(checkFreightDeleteSecret(undefined, 'Exclui@2026'), false);
});

test('Fluxo entre setores: contagens por etapa', () => {
  const s = computeSectorFlow(
    [
      { situacaoOperacional: 'NAO_ENVIADO' },
      { situacaoOperacional: 'DISPONIVEL_FILA' },
      { situacaoOperacional: 'EM_PREPARACAO' },
      { situacaoOperacional: 'DEVOLVIDO_CORRECAO' },
      { situacaoOperacional: 'AGUARDANDO_COLETA', ocorrenciasAbertasCount: 1 },
      { situacaoOperacional: 'EM_TRANSPORTE' },
      { situacaoOperacional: 'CANCELADO' },
    ] as any,
    [
      { valorAdiantamento: 100, valorSaldo: 50, adiantamentoPago: false, saldoPago: false },
      { valorAdiantamento: 100, valorSaldo: 50, adiantamentoPago: true, saldoPago: false },
    ] as any,
    { requisicoesAbertas: 2, autorizacoesPendentes: 1, chamadosRhAbertos: 3 },
    '2026-11-29'
  );
  assert.equal(s.comercial.emNegociacao, 1);
  assert.deepEqual(s.expedicao, { naFila: 1, emPreparacao: 1, devolvidos: 1 });
  assert.deepEqual(s.monitoramento, { aguardandoColeta: 1, emTransporte: 1, ocorrenciasAbertas: 1 });
  assert.equal(s.financeiro.adiantamentosPendentes, 1);
  assert.equal(s.financeiro.saldosPendentes, 1);
  assert.equal(s.financeiro.requisicoesAbertas, 2);
  assert.equal(s.diretoria.autorizacoesPendentes, 1);
  assert.equal(s.rh.chamadosAbertos, 3);
});
