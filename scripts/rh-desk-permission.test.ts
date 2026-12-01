import test from 'node:test';
import assert from 'node:assert/strict';
import { hasPagePermission } from '../src/lib/permissions';
import { canManageCorporateDocuments } from '../src/server/routes/corporateDocumentsRoutes';

const u = (over: any) => ({ id: 'x', name: 'x', email: '', avatar: '', active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', ...over });

test('Atendimento RH: só o perfil RH acessa', () => {
  assert.equal(hasPagePermission(u({ accessProfile: 'RH', department: 'Recursos Humanos', roleTitle: 'Analista de RH' }), 'atendimento_rh'), true);
  assert.equal(hasPagePermission(u({ department: 'Recursos Humanos', roleTitle: 'Assistente' }), 'atendimento_rh'), true, 'RH pelo setor');
  assert.equal(hasPagePermission(u({ accessLevel: 'ADMINISTRADOR', department: 'Administrativo', roleTitle: 'Admin' }), 'atendimento_rh'), false);
  assert.equal(hasPagePermission(u({ accessLevel: 'DIRETORIA', department: 'Diretoria', roleTitle: 'Diretor' }), 'atendimento_rh'), false);
  assert.equal(hasPagePermission(u({ accessProfile: 'FINANCEIRO', department: 'Financeiro', roleTitle: 'Analista' }), 'atendimento_rh'), false);
  assert.equal(hasPagePermission(u({ accessProfile: 'RH', active: false }), 'atendimento_rh'), false, 'conta inativa');
});

test('Documentos da empresa: só Administrador e Diretoria gerenciam', () => {
  assert.equal(canManageCorporateDocuments({ accessLevel: 'ADMINISTRADOR' }), true);
  assert.equal(canManageCorporateDocuments({ accessLevel: 'DIRETORIA' }), true);
  assert.equal(canManageCorporateDocuments({ accessLevel: 'FUNCIONARIO', accessProfile: 'DIRETORIA' }), true);
  assert.equal(canManageCorporateDocuments({ accessLevel: 'FUNCIONARIO', accessProfile: 'RH' }), false);
  assert.equal(canManageCorporateDocuments(undefined), false);
});
