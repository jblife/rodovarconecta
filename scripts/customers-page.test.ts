import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCustomerCard, canViewCustomers, groupFreightsByCustomer } from '../src/server/routes/customersRoutes';

const u = (over: any) => ({ id: 'x', name: 'x', email: '', avatar: '', active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', ...over });
const f = (over: any) => ({
  id: Math.random().toString(36).slice(2),
  protocol: 'RDV-1',
  cliente: 'BRF S.A.',
  origemCidadeUf: 'Salvador/BA',
  destinoCidadeUf: 'Feira de Santana/BA',
  dataColetaIso: '2026-11-20',
  dataEntregaPrevistaIso: '2026-11-21',
  situacaoOperacional: 'CONCLUIDO',
  updatedAtIso: '2026-11-21T10:00:00Z',
  ...over,
});

test('Clientes: mesmo CNPJ ou mesmo nome viram um só cliente', () => {
  const freights = [
    f({ clienteCnpj: '01.838.723/0001-27' }),
    f({ cliente: 'brf s.a', clienteCnpj: '' }), // mesmo nome, sem CNPJ → liga ao CNPJ conhecido
    f({ cliente: 'Atacadão', clienteCnpj: '' }),
    f({ cliente: '', clienteCnpj: '' }), // sem identificação → ignorado
  ] as any;
  const groups = groupFreightsByCustomer(freights);
  assert.equal(groups.size, 2);
  assert.equal(groups.get('doc-01838723000127')?.length, 2);
  assert.ok([...groups.keys()].some((k) => k.startsWith('nm-atacad')));
});

test('Clientes: cartão mostra em rota, última entrega e esconde valores sem permissão', () => {
  const list = [
    f({ id: 'a', protocol: 'RDV-10', situacaoOperacional: 'CONCLUIDO', entregaComprovadaEm: '2026-11-25', valorCobradoClienteCentavos: 500000, clienteContato: 'Maria', clienteTelefone: '71999990000' }),
    f({ id: 'b', protocol: 'RDV-11', situacaoOperacional: 'EM_TRANSPORTE', dataColetaIso: '2026-11-28', situacaoMonitoramento: 'CARREGADO_EM_TRANSPORTE', ocorrenciasAbertasCount: 1, valorCobradoClienteCentavos: 300000 }),
    f({ id: 'c', protocol: 'RDV-12', situacaoOperacional: 'CANCELADO' }),
  ] as any;
  const hidden = buildCustomerCard('doc-1', list, false, new Set());
  assert.equal(hidden.totalFretes, 2, 'cancelado não conta');
  assert.equal(hidden.emAndamento, 1);
  assert.equal(hidden.status, 'EM_ROTA');
  assert.equal(hidden.ultimaEntrega?.protocol, 'RDV-10');
  assert.equal(hidden.ultimoFrete?.protocol, 'RDV-11');
  assert.equal(hidden.ultimoFrete?.monitoramentoLabel, 'Carregado, em viagem');
  assert.equal(hidden.ocorrenciasAbertas, 1);
  assert.equal(hidden.contato, 'Maria');
  assert.equal(hidden.faturamentoCentavos, null);
  assert.equal(hidden.ultimoFrete?.valorCentavos, null);
  const shown = buildCustomerCard('doc-1', list, true, new Set());
  assert.equal(shown.faturamentoCentavos, 800000);
});

test('Clientes: quem trabalha com frete vê a página; RH não', () => {
  for (const p of ['COMERCIAL', 'EXPEDICAO', 'MONITORAMENTO', 'FINANCEIRO']) assert.equal(canViewCustomers(u({ accessProfile: p }) as any), true, p);
  assert.equal(canViewCustomers(u({ accessLevel: 'DIRETORIA' }) as any), true);
  assert.equal(canViewCustomers(u({ accessLevel: 'ADMINISTRADOR' }) as any), true);
  assert.equal(canViewCustomers(u({ accessProfile: 'RH', department: 'Recursos Humanos' }) as any), false);
  assert.equal(canViewCustomers(u({ accessProfile: 'COMERCIAL', active: false }) as any), false);
});
