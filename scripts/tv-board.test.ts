import test from 'node:test';
import assert from 'node:assert/strict';
import { boardStatus } from '../src/lib/tvBoardStatus';
import { hasPagePermission } from '../src/lib/permissions';

const u = (over: any) => ({ id: 'x', name: 'x', email: '', avatar: '', active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', ...over });

test('Painel TV: status em destaque e progresso da viagem', () => {
  assert.deepEqual(boardStatus({ situacao: 'CONCLUIDO', monitoramento: 'FINALIZADO', ocorrenciasAbertas: 0 }), { tone: 'done', label: 'Entregue', progress: 100 });
  const viagem = boardStatus({ situacao: 'EM_TRANSPORTE', monitoramento: 'CARREGADO_EM_TRANSPORTE', ocorrenciasAbertas: 0 });
  assert.equal(viagem.tone, 'route');
  assert.equal(viagem.label, 'Em viagem');
  assert.ok(viagem.progress >= 55 && viagem.progress < 100);
  assert.equal(boardStatus({ situacao: 'AGUARDANDO_COLETA', monitoramento: 'EM_DESLOCAMENTO_COLETA', ocorrenciasAbertas: 0 }).label, 'Indo coletar');
  assert.equal(boardStatus({ situacao: 'EM_TRANSPORTE', monitoramento: 'CARREGADO_EM_TRANSPORTE', ocorrenciasAbertas: 2 }).tone, 'alert');
  assert.equal(boardStatus({ situacao: 'EM_PREPARACAO', monitoramento: 'NAO_LIBERADO', ocorrenciasAbertas: 1 }).tone, 'prep', 'ocorrência só alerta depois de liberado');
  assert.equal(boardStatus({ situacao: 'NAO_ENVIADO', monitoramento: '', ocorrenciasAbertas: 0 }).label, 'Em negociação');
});

test('Painel TV: mesmas pessoas da página Clientes', () => {
  assert.equal(hasPagePermission(u({ accessProfile: 'MONITORAMENTO' }) as any, 'painel_tv'), false, 'Painel TV só com liberação manual');
  assert.equal(hasPagePermission(u({ accessLevel: 'DIRETORIA' }) as any, 'painel_tv'), false, 'nem a Diretoria tem por padrão');
  assert.equal(hasPagePermission(u({ accessProfile: 'FINANCEIRO' }) as any, 'painel_tv'), false);
  assert.equal(hasPagePermission(u({ name: 'Luciano', roleTitle: 'Gerente de Logística', department: 'Logística' }) as any, 'painel_tv'), false);
  assert.equal(hasPagePermission(u({ accessLevel: 'DIRETORIA', permissoesPaginas: ['inicio', 'painel_tv'] }) as any, 'painel_tv'), true, 'liberação manual');
  assert.equal(hasPagePermission(u({ accessProfile: 'RH', department: 'Recursos Humanos' }) as any, 'painel_tv'), false);
});

test('Painel TV: oficina MANUTENÇÃO para veículo quebrado, em manutenção ou parado', async () => {
  const { fleetWorkshopStatus, occurrenceWorkshopStatus, normalizePlate } = await import('../src/lib/tvWorkshop');
  assert.equal(fleetWorkshopStatus('QUEBRADO'), 'QUEBRADO');
  assert.equal(fleetWorkshopStatus('MANUTENCAO'), 'MANUTENCAO');
  assert.equal(fleetWorkshopStatus('INDISPONIVEL'), 'PARADO');
  assert.equal(fleetWorkshopStatus('EM_TRANSITO'), null, 'quem está rodando continua na estrada');
  assert.equal(fleetWorkshopStatus('DISPONIVEL'), null);
  assert.equal(occurrenceWorkshopStatus(['Caminhão quebrou na BR-116']), 'QUEBRADO');
  assert.equal(occurrenceWorkshopStatus(['Pane elétrica, aguardando guincho']), 'QUEBRADO');
  assert.equal(occurrenceWorkshopStatus(['Veículo em manutenção preventiva']), 'MANUTENCAO');
  assert.equal(occurrenceWorkshopStatus(['Veículo parado no posto fiscal']), 'PARADO');
  assert.equal(occurrenceWorkshopStatus(['Cliente não recebeu a mercadoria', 'Motorista atrasado']), null);
  assert.equal(normalizePlate('abc-1d23'), 'ABC1D23');
  const quebrado = boardStatus({ situacao: 'EM_TRANSPORTE', monitoramento: 'CARREGADO_EM_TRANSPORTE', ocorrenciasAbertas: 1, veiculoStatus: 'QUEBRADO' });
  assert.equal(quebrado.tone, 'alert');
  assert.equal(quebrado.label, 'Veículo quebrado');
  assert.equal(boardStatus({ situacao: 'EM_TRANSPORTE', monitoramento: 'CARREGADO_EM_TRANSPORTE', ocorrenciasAbertas: 0, veiculoStatus: 'MANUTENCAO' }).label, 'Em manutenção');
  assert.equal(boardStatus({ situacao: 'CONCLUIDO', monitoramento: 'FINALIZADO', ocorrenciasAbertas: 0, veiculoStatus: 'QUEBRADO' }).label, 'Entregue', 'frete entregue não volta para a oficina');
});
