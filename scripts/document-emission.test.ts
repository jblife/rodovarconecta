import test from 'node:test';
import assert from 'node:assert/strict';
import { ciotRequired, needsBaixa, emissionPendingDocs, isEmissionComplete, newEmissionRecord, validateEmissionInput, formatWait } from '../src/lib/documentEmission';
import { hasPagePermission, resolveAccessProfileFromSector } from '../src/lib/permissions';
import { boardStatus } from '../src/lib/tvBoardStatus';

const u = (over: any) => ({ id: 'x', name: 'x', email: '', avatar: '', active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', ...over });
const base = { iso: '2026-12-01T13:00:00.000Z', formatted: '01/12/2026 10:00', byId: 'm1', byName: 'Monitor' };

test('Emissão: terceiro exige CT-e, MDF-e, CIOT e RPA; frota própria dispensa CIOT e RPA', () => {
  const terceiro = newEmissionRecord({ ...base, modalidade: 'TRANSPORTADOR_TERCEIRIZADO' });
  assert.deepEqual(emissionPendingDocs(terceiro), ['CTE', 'MDFE', 'CIOT', 'RPA']);
  const propria = newEmissionRecord({ ...base, modalidade: 'FROTA_PROPRIA' });
  assert.deepEqual(emissionPendingDocs(propria), ['CTE', 'MDFE']);
  assert.equal(propria.docs.CIOT.status, 'DISPENSADO');
  assert.equal(propria.docs.RPA?.status, 'DISPENSADO');
  // Emissão concluída antes do RPA entrar: não volta a ficar pendente
  const antiga: any = { ...terceiro, concluidaEmIso: '2026-12-04T03:26:03.728Z', docs: { CTE: { status: 'EMITIDO', numero: '1' }, MDFE: { status: 'EMITIDO', numero: '2' }, CIOT: { status: 'EMITIDO', numero: '123456789012' } } };
  assert.deepEqual(emissionPendingDocs(antiga), []);
  // Em andamento sem RPA: o RPA fica pendente
  assert.deepEqual(emissionPendingDocs({ ...antiga, concluidaEmIso: undefined }), ['RPA']);
  assert.equal(validateEmissionInput('RPA', { numero: '1919' }), null);
  assert.equal(validateEmissionInput('RPA', { numero: 'SISTEMA' }), null);
  assert.equal(ciotRequired('MOTORISTA_AUTONOMO'), true);
  assert.equal(isEmissionComplete(null), false);
  propria.docs.CTE = { status: 'EMITIDO', numero: '123' };
  propria.docs.MDFE = { status: 'DISPENSADO', motivo: 'Viagem municipal' };
  assert.equal(isEmissionComplete(propria), true);
});

test('Emissão: validação de número, série, chave e CIOT', () => {
  assert.equal(validateEmissionInput('CTE', { numero: '5649', serie: '1' }), null);
  assert.match(validateEmissionInput('CTE', { numero: 'abc' }) || '', /número/);
  assert.match(validateEmissionInput('MDFE', { numero: '10', chave: '123' }) || '', /44 dígitos/);
  assert.equal(validateEmissionInput('MDFE', { numero: '10', chave: '1'.repeat(44) }), null);
  assert.match(validateEmissionInput('CIOT', { numero: '12' }) || '', /CIOT/);
  assert.equal(validateEmissionInput('CIOT', { numero: '123456789012/1234' }), null);
  assert.equal(formatWait(45), '45 min');
  assert.equal(formatWait(95), '1h35');
});

test('Emissão: setor e permissão da página', () => {
  assert.equal(resolveAccessProfileFromSector('Emissão de Documentos'), 'EMISSAO');
  assert.equal(hasPagePermission(u({ department: 'Emissão de Documentos', accessProfile: 'EMISSAO' }) as any, 'emissao_documentos'), true);
  assert.equal(hasPagePermission(u({ department: 'Emissão de Documentos', accessProfile: 'EMISSAO' }) as any, 'fretes_ativos'), true);
  assert.equal(hasPagePermission(u({ department: 'Comercial', accessProfile: 'COMERCIAL' }) as any, 'emissao_documentos'), false);
  assert.equal(hasPagePermission(u({ department: 'Monitoramento', accessProfile: 'MONITORAMENTO' }) as any, 'emissao_documentos'), false);
  assert.equal(hasPagePermission(u({ accessProfile: 'MONITORAMENTO', permissoesPaginas: ['emissao_documentos'] }) as any, 'emissao_documentos'), true);
});

test('Painel TV: frete carregado aguardando documentos', () => {
  const s = boardStatus({ situacao: 'LIBERADO_MONITORAMENTO', monitoramento: 'AGUARDANDO_EMISSAO', ocorrenciasAbertas: 0 });
  assert.equal(s.label, 'Aguardando documentos');
  assert.equal(s.tone, 'pickup');
});

test('Baixa: só depois da entrega, com CT-e ou MDF-e emitido, e uma vez só', () => {
  const e = newEmissionRecord({ ...base, modalidade: 'FROTA_PROPRIA' });
  e.docs.CTE = { status: 'EMITIDO', numero: '10' };
  assert.equal(needsBaixa(e, 'CARREGADO_EM_TRANSPORTE'), false, 'antes da entrega não há baixa');
  e.docs.MDFE = { status: 'EMITIDO', numero: '20' };
  assert.equal(needsBaixa(e, 'CARREGADO_EM_TRANSPORTE'), false);
  assert.equal(needsBaixa(e, 'ENTREGUE'), true);
  assert.equal(needsBaixa(e, 'FINALIZADO'), true);
  e.baixa = { feitaEmIso: base.iso, feitaEmFormatado: base.formatted, feitaPorId: 'emi', feitaPorNome: 'Emissão' };
  assert.equal(needsBaixa(e, 'FINALIZADO'), false, 'baixa já registrada');
  const dispensados = newEmissionRecord({ ...base, modalidade: 'FROTA_PROPRIA' });
  dispensados.docs.CTE = { status: 'DISPENSADO', motivo: 'Sem CT-e' };
  dispensados.docs.MDFE = { status: 'DISPENSADO', motivo: 'Municipal' };
  assert.equal(needsBaixa(dispensados, 'ENTREGUE'), false, 'nada emitido, nada a encerrar');
});
