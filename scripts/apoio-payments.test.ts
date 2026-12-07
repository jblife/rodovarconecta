import test from 'node:test';
import assert from 'node:assert/strict';
import { apoioPaymentLegs, sanitizeProg } from '../src/lib/monitora2xr';
import { projectFinancialRecords } from '../src/server/financialProjection';

const quando = '2026-12-10T14:00:00.000Z';

test('Chapa + ajudantes: uma pessoa recebe por todos (total pelas quantidades)', () => {
  const it: any = sanitizeProg({ status: 'AGENDADO', local: 'ENTREGA', quandoIso: quando, quantidade: 2, valorChapaCentavos: 15000, ajudantes: 3, valorAjudanteCentavos: 8000, recebedorNome: 'João Chapa', recebedorPix: '71999990000' }, 'Mon', 'agora');
  assert.equal(it.pagamentoModo, 'UM_RECEBE');
  assert.equal(it.valorCentavos, 2 * 15000 + 3 * 8000);
  const legs = apoioPaymentLegs({ chapa: it });
  assert.equal(legs.length, 1);
  assert.equal(legs[0].favorecido, 'João Chapa');
  assert.equal(legs[0].tipo, 'EQUIPE');
  assert.equal(legs[0].cents, 54000);
});

test('Chapa + ajudantes: cada um recebe o seu valor', () => {
  const it: any = sanitizeProg(
    {
      status: 'CONFIRMADO',
      local: 'ENTREGA',
      quandoIso: quando,
      pagamentoModo: 'CADA_UM',
      recebedores: [
        { id: 'a', nome: 'Carlos', funcao: 'CHAPA', valorCentavos: 20000 },
        { id: 'b', nome: 'Pedro', funcao: 'AJUDANTE', valorCentavos: 9000, pix: 'pedro@pix' },
        { id: 'c', nome: '', funcao: 'AJUDANTE', valorCentavos: 9000 }, // sem nome: ignorado
      ],
    },
    'Mon',
    'agora'
  );
  assert.equal(it.recebedores.length, 2);
  assert.equal(it.valorCentavos, 29000);
  const legs = apoioPaymentLegs({ chapa: it });
  assert.deepEqual(legs.map((l) => [l.key, l.tipo, l.favorecido, l.cents]), [
    ['chapa-a', 'CHAPA', 'Carlos', 20000],
    ['chapa-b', 'AJUDANTE', 'Pedro', 9000],
  ]);
  assert.equal(sanitizeProg({ status: 'SOLICITAR', pagamentoModo: 'CADA_UM', recebedores: [] }, 'Mon', 'agora').hasOwnProperty('error'), true);
});

const freight = (situacao: string, monitora: any): any => ({
  id: 'f-apoio',
  protocol: 'RDV-0900',
  createdAtIso: '2026-12-01T10:00:00.000Z',
  cliente: 'Cliente',
  motoristaNome: 'Motorista',
  origemCidadeUf: 'Salvador/BA',
  destinoCidadeUf: 'Recife/PE',
  valorContratadoCentavos: 500000,
  condicoesPagamento: '70% Adiantamento / 30% Saldo',
  situacaoMonitoramento: situacao,
  monitora,
});

test('Financeiro: chapa e munk só viram pagamento separado quando o frete fica Entregue', () => {
  const chapa: any = sanitizeProg({ status: 'CONCLUIDO', local: 'ENTREGA', quandoIso: quando, pagamentoModo: 'CADA_UM', recebedores: [{ id: 'a', nome: 'Carlos', funcao: 'CHAPA', valorCentavos: 20000 }, { id: 'b', nome: 'Pedro', funcao: 'AJUDANTE', valorCentavos: 9000 }] }, 'Mon', 'agora');
  const munk: any = sanitizeProg({ status: 'CONCLUIDO', local: 'COLETA', quandoIso: quando, fornecedor: 'Munk Bahia', valorCentavos: 150000 }, 'Mon', 'agora');
  const emViagem = projectFinancialRecords(freight('CARREGADO_EM_TRANSPORTE', { chapa, munk }), () => undefined);
  assert.equal(emViagem.length, 1, 'antes da entrega: só o pagamento do motorista');

  const entregue = projectFinancialRecords(freight('ENTREGUE', { chapa, munk }), () => undefined);
  assert.equal(entregue.length, 4);
  const extras = entregue.slice(1);
  assert.deepEqual(extras.map((r) => r.id), ['f-apoio::chapa-a', 'f-apoio::chapa-b', 'f-apoio::munk']);
  const mk = extras[2];
  assert.equal(mk.favorecido, 'Munk Bahia');
  assert.equal(mk.valorTotal, 1500);
  assert.equal(mk.valorAdiantamento, 1500);
  assert.equal(mk.valorSaldo, 0);
  assert.equal(mk.status, 'Pendente Adiantamento');
  assert.equal(mk.pagamentoApoio?.tipo, 'MUNK');
  assert.equal(mk.pagamentoPaiId, 'f-apoio');
  assert.equal(entregue[0].valorTotal, 5000, 'pagamento do motorista não muda');

  // Já pago continua pago; munk cancelado não gera pagamento
  const pago = projectFinancialRecords(freight('ENTREGUE', { chapa, munk: { ...munk, status: 'CANCELADO' } }), (id) => (id === 'f-apoio::chapa-a' ? ({ adiantamentoPago: true, valorAdiantamento: 200 } as any) : undefined));
  assert.equal(pago.length, 3);
  assert.equal(pago[1].status, 'Pago');
});
