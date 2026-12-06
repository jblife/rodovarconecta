import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCustomer, companyKey, docKey, findDuplicatePairs, nameSimilarity } from '../src/lib/customerIdentity';
import { canonicalCustomer, customerIdentities, groupFreightsByCustomer } from '../src/server/routes/customersRoutes';

const AMBEV = '07.526.557/0001-00';
const f = (over: any) => ({ id: Math.random().toString(36).slice(2), protocol: 'RDV-1', cliente: 'X', situacaoOperacional: 'CONCLUIDO', updatedAtIso: '2026-12-01T10:00:00Z', ...over });

test('cadastro único: nome limpo ignora acento, pontuação e LTDA/S.A.', () => {
  assert.equal(companyKey('Ambev S.A.'), 'AMBEV');
  assert.equal(companyKey('AMBEV SA'), 'AMBEV');
  assert.equal(companyKey('Petroquímica Bahia Ltda.'), 'PETROQUIMICA BAHIA');
  assert.equal(companyKey('Silva & Cia'), 'SILVA');
  assert.equal(docKey('07.526.557/0001-00'), '07526557000100');
  assert.equal(docKey('07.526.557/0001-01'), '', 'dígito errado não vale');
  assert.ok(nameSimilarity('Cerrado Alimentos', 'Cerado Alimentos') >= 0.82, 'erro de digitação');
  assert.ok(nameSimilarity('Ambev', 'Ambev Bebidas') >= 0.82, 'abreviação');
  assert.ok(nameSimilarity('Petroquímica Bahia', 'Aços Nordeste') < 0.5);
  assert.ok(nameSimilarity('Bahia', 'Petroquímica Bahia') < 0.82, 'só a cidade não basta');
  assert.ok(nameSimilarity('Petroquimca Bahia', 'Petroquímica Bahia Química') >= 0.82, 'erro + palavra a mais');
  assert.ok(nameSimilarity('Bahia Transportes', 'Bahia Alimentos Química') < 0.82, 'mesma cidade, empresas diferentes');
});

test('cadastro único: verifica o cliente digitado contra a carteira', () => {
  const carteira = [
    { key: 'doc-07526557000100', nome: 'AMBEV S.A.', doc: '07526557000100' },
    { key: 'nm-cerrado-alimentos', nome: 'Cerrado Alimentos', doc: '' },
  ];
  assert.equal(checkCustomer({ nome: 'qualquer', doc: AMBEV }, carteira).status, 'EXISTENTE');
  assert.equal(checkCustomer({ nome: 'Ambev', doc: '' }, carteira).status, 'EXISTENTE');
  assert.equal(checkCustomer({ nome: 'ambev', doc: '07.526.557/0002-90' }, carteira).status, 'FILIAL');
  const parecido = checkCustomer({ nome: 'Cerado Alimentos Ltda', doc: '' }, carteira);
  assert.equal(parecido.status, 'POSSIVEL_DUPLICADO');
  assert.equal(parecido.candidatos[0].key, 'nm-cerrado-alimentos');
  assert.equal(checkCustomer({ nome: 'Aços Nordeste', doc: '' }, carteira).status, 'NOVO');
  assert.equal(checkCustomer({ nome: 'X', doc: '11.111.111/1111-11' }, carteira).status, 'DOC_INVALIDO');
});

test('cadastro único: agrupa variações, aceita uniões manuais e acha duplicados', () => {
  const fretes = [
    f({ cliente: 'AMBEV S.A.', clienteCnpj: AMBEV }),
    f({ cliente: 'Ambev', clienteCnpj: '' }), // sem CNPJ → liga ao CNPJ pelo nome limpo
    f({ cliente: 'AMBEV SA', clienteCnpj: '07526557000100' }),
    f({ cliente: 'Cerrado Alimentos' }),
    f({ cliente: 'Cerado Alimentos' }),
  ] as any;
  const g = groupFreightsByCustomer(fretes);
  assert.equal(g.get('doc-07526557000100')?.length, 3);
  assert.equal(g.size, 3);
  const pares = findDuplicatePairs(customerIdentities(g));
  assert.equal(pares.length, 1);
  const unido = groupFreightsByCustomer(fretes, [{ de: 'nm-cerado-alimentos', para: 'nm-cerrado-alimentos', por: 'x', em: '' }]);
  assert.equal(unido.size, 2);
  assert.equal(unido.get('nm-cerrado-alimentos')?.length, 2);
});

test('cadastro único: ao salvar o frete, usa o nome oficial e completa o CNPJ', () => {
  const fretes = [f({ cliente: 'AMBEV S.A.', clienteCnpj: AMBEV })] as any;
  assert.deepEqual(canonicalCustomer('ambev', '', fretes), { cliente: 'AMBEV S.A.', clienteCnpj: AMBEV, ligado: true });
  assert.equal(canonicalCustomer('Ambev Bebidas', AMBEV, fretes).cliente, 'AMBEV S.A.');
  assert.equal(canonicalCustomer('Cliente Novo', '', fretes).ligado, false);
});
