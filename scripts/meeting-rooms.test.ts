import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PARTICIPANTES, podeCriarReuniao, podeVerSala, sanitizeSala } from '../src/server/meetingRooms';
import { videoBudget } from '../src/components/reuniao/useMeetingCall';
import { hasPagePermission } from '../src/lib/permissions';

const criador = { id: 'dir', name: 'Diretor Teste' };
const ids = new Set(['dir', 'a', 'b', 'c', ...Array.from({ length: 12 }, (_, i) => `p${i}`)]);
const fretes = [{ id: 'f1', protocolo: 'RDV-001', cliente: 'Cliente X', rota: 'Salvador/BA → Recife/PE' }];

test('Sala de Reunião: cria com participantes válidos, fretes e clientes', () => {
  const s: any = sanitizeSala({ titulo: 'Atraso RDV-001', tipo: 'DIRETORIA_EXPEDICAO', participantes: ['a', 'b', 'dir', 'x-inexistente', 'a'], fretes: ['f1', 'nao-existe'], clientes: ['Cliente X', ''] }, criador, ids, fretes);
  assert.equal(s.tipo, 'DIRETORIA_EXPEDICAO');
  assert.deepEqual(s.participantes, ['a', 'b']);
  assert.equal(s.fretes.length, 1);
  assert.equal(s.fretes[0].protocolo, 'RDV-001');
  assert.deepEqual(s.clientes, ['Cliente X']);
  assert.equal(s.criadorId, 'dir');
});

test('Sala de Reunião: no máximo 10 pessoas, título e participante obrigatórios', () => {
  const muitos = Array.from({ length: 10 }, (_, i) => `p${i}`);
  assert.ok('erro' in sanitizeSala({ titulo: 'Geral', participantes: muitos }, criador, ids, []));
  assert.ok(!('erro' in sanitizeSala({ titulo: 'Geral', participantes: muitos.slice(0, MAX_PARTICIPANTES - 1) }, criador, ids, [])));
  assert.ok('erro' in sanitizeSala({ titulo: 'x', participantes: ['a'] }, criador, ids, []));
  assert.ok('erro' in sanitizeSala({ titulo: 'Sem gente', participantes: [] }, criador, ids, []));
  assert.equal((sanitizeSala({ titulo: 'Tipo estranho', tipo: 'HACK', participantes: ['a'] }, criador, ids, []) as any).tipo, 'GERAL');
});

test('Sala de Reunião: só convidados, quem criou e o Administrador veem a sala', () => {
  const s: any = sanitizeSala({ titulo: 'Comercial', participantes: ['a'] }, criador, ids, []);
  assert.equal(podeVerSala(s, { id: 'a' }), true);
  assert.equal(podeVerSala(s, { id: 'dir' }), true);
  assert.equal(podeVerSala(s, { id: 'b' }), false);
  assert.equal(podeVerSala(s, { id: 'b', accessLevel: 'ADMINISTRADOR' }), true);
  assert.equal(podeCriarReuniao({ id: 'z', accessLevel: 'FUNCIONARIO', accessProfile: 'COMERCIAL' }), false);
  assert.equal(podeCriarReuniao({ id: 'z', accessLevel: 'DIRETORIA' }), true);
});

test('Sala de Reunião: página liberada para todos menos a conta Painel TV', () => {
  const base: any = { id: 'u', name: 'U', active: true, approvalStatus: 'APROVADO', accessLevel: 'FUNCIONARIO', department: 'Comercial', roleTitle: 'Comercial', accessProfile: 'COMERCIAL' };
  assert.equal(hasPagePermission(base, 'sala_reuniao'), true);
  assert.equal(hasPagePermission({ ...base, accessProfile: 'PAINEL_TV' }, 'sala_reuniao'), false);
});

test('Sala de Reunião: vídeo mais leve quanto mais gente na sala', () => {
  assert.ok(videoBudget(2).maxBitrate > videoBudget(5).maxBitrate);
  assert.ok(videoBudget(5).maxBitrate > videoBudget(10).maxBitrate);
  // 10 pessoas: cada um envia 9 vídeos de ~170 kbps (~1,5 Mbps de subida)
  assert.ok(videoBudget(10).maxBitrate * 9 <= 1_600_000);
});

test('Figurinhas RODOVAR: código vira figurinha só quando é a mensagem inteira', async () => {
  const { stickerOf, stickerPreview, stickerToken, RODOVAR_STICKERS } = await import('../src/lib/rodovarStickers');
  assert.equal(stickerOf(stickerToken('caminho'))?.label, 'Carga a caminho!');
  assert.equal(stickerOf('olha [[fig:caminho]]'), null);
  assert.equal(stickerOf('[[fig:nao-existe]]'), null);
  assert.equal(stickerPreview('[[fig:entregue]]'), '✅ Figurinha: Entregue!');
  assert.equal(stickerPreview('texto normal'), 'texto normal');
  assert.equal(new Set(RODOVAR_STICKERS.map((s) => s.id)).size, RODOVAR_STICKERS.length);
});
