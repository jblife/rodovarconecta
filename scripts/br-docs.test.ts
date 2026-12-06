import test from 'node:test';
import assert from 'node:assert/strict';
import { checkDoc, firstInvalidDoc, formatCPF, formatPhoneBR, isValidCEP, isValidCNPJ, isValidCPF, isValidPhoneBR, isValidPixKey, isValidPlaca } from '../src/lib/brDocs';

test('Documentos: aceita reais e recusa inventados', () => {
  assert.equal(isValidCPF('529.982.247-25'), true);
  assert.equal(isValidCPF('123.456.789-01'), false);
  assert.equal(isValidCPF('111.111.111-11'), false);
  assert.equal(isValidCNPJ('11.222.333/0001-81'), true);
  assert.equal(isValidCNPJ('12.345.678/0001-90'), false);
  assert.equal(isValidCNPJ('00.000.000/0000-00'), false);
  assert.equal(isValidPhoneBR('(71) 98765-4321'), true);
  assert.equal(isValidPhoneBR('+55 71 98765-4321'), true);
  assert.equal(isValidPhoneBR('(71) 3333-4444'), true);
  assert.equal(isValidPhoneBR('(20) 98765-4321'), false, 'DDD 20 não existe');
  assert.equal(isValidPhoneBR('(71) 88765-4321'), false, 'celular começa com 9');
  assert.equal(isValidPhoneBR('11999999999'), false, 'número repetido');
  assert.equal(isValidCEP('40015-970'), true);
  assert.equal(isValidCEP('00000-000'), false);
  assert.equal(isValidPlaca('ABC1D23'), true);
  assert.equal(isValidPlaca('ABC-1234'), true);
  assert.equal(isValidPlaca('AB12345'), false);
  assert.equal(isValidPixKey('CPF/CNPJ', '529.982.247-25'), true);
  assert.equal(isValidPixKey('CPF/CNPJ', '1212012312'), false);
  assert.equal(isValidPixKey('E-mail', 'motorista@gmail.com'), true);
  assert.equal(isValidPixKey('Celular', '71987654321'), true);
});

test('Máscaras, mensagens e checagem do servidor', () => {
  assert.equal(formatCPF('52998224725'), '529.982.247-25');
  assert.equal(formatPhoneBR('71987654321'), '(71) 98765-4321');
  assert.match(checkDoc('cpf', '123').message, /inválido/);
  assert.equal(firstInvalidDoc([{ label: 'CPF', kind: 'cpf', value: '' }]), null, 'vazio é aceito');
  assert.match(firstInvalidDoc([{ label: 'CPF do motorista', kind: 'cpf', value: '12345678901' }]) || '', /CPF do motorista inválido/);
});
