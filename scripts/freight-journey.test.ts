import test from 'node:test';
import assert from 'node:assert/strict';
import { freightJourney, monStageLabel } from '../src/lib/freightJourney';

test('Etapas com nomes claros', () => {
  assert.equal(monStageLabel('NOVO_PARA_CARREGAR'), 'Aguardando ida à coleta');
  assert.equal(monStageLabel('AGUARDANDO_EMISSAO'), 'Carregado, aguardando documentos');
  assert.equal(monStageLabel('ENTREGUE'), 'Entregue, falta o canhoto');
});

test('Linha do tempo: onde está, próximo passo e quem cuida', () => {
  const novo = freightJourney({ situacaoComercial: 'EM_MONITORAMENTO', situacaoOperacional: 'LIBERADO_MONITORAMENTO', situacaoMonitoramento: 'NOVO_PARA_CARREGAR', situacaoFinanceira: 'PENDENTE_ADIANTAMENTO', comercialResponsavelNome: 'Ana', expedicaoResponsavelNome: 'Bia', monitoramentoResponsavelNome: 'Jairo' });
  assert.equal(novo.atual, 2);
  assert.deepEqual(novo.passos.map((p) => p.estado), ['feito', 'feito', 'agora', 'pendente', 'pendente', 'pendente']);
  assert.match(novo.agora, /ainda não saiu para buscar a carga/);
  assert.match(novo.proximo, /Indo para a coleta/);
  assert.equal(novo.quem, 'Jairo');
  const exp = freightJourney({ situacaoComercial: 'AGUARDANDO_EXPEDICAO', situacaoOperacional: 'DISPONIVEL_FILA', situacaoMonitoramento: 'NAO_LIBERADO' });
  assert.equal(exp.atual, 1);
  assert.match(exp.proximo, /assumir/);
  const docs = freightJourney({ situacaoMonitoramento: 'AGUARDANDO_EMISSAO', emissaoDocumentos: { responsavelNome: 'Emília' } });
  assert.equal(docs.atual, 3);
  assert.equal(docs.quem, 'Emília');
  const pronto = freightJourney({ situacaoMonitoramento: 'AGUARDANDO_EMISSAO', monitoramentoResponsavelNome: 'Jairo', emissaoDocumentos: { responsavelNome: 'Emília', docs: { CTE: { status: 'EMITIDO', numero: '1' }, MDFE: { status: 'EMITIDO', numero: '2' }, CIOT: { status: 'DISPENSADO', motivo: 'Frota própria' }, RPA: { status: 'DISPENSADO', motivo: 'Frota própria' } } } as any });
  assert.equal(pronto.quem, 'Jairo');
  assert.match(pronto.proximo, /Em viagem/);
  const fin = freightJourney({ situacaoMonitoramento: 'FINALIZADO', situacaoFinanceira: 'ADIANTAMENTO_PAGO' });
  assert.equal(fin.atual, 5);
  assert.equal(freightJourney({ situacaoMonitoramento: 'FINALIZADO', situacaoFinanceira: 'PAGO' }).atual, 6);
  const canc = freightJourney({ situacaoComercial: 'CANCELADO', situacaoMonitoramento: 'CANCELADO' });
  assert.match(canc.agora, /cancelado/);
});
