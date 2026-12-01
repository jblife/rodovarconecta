import test from 'node:test';
import assert from 'node:assert/strict';
import { pruneModuleNotifications } from '../src/server/notificationPrune';

test('Avisos por módulo: no máximo 100 por pessoa, mais novos primeiro', () => {
  const now = Date.now();
  const list = Array.from({ length: 250 }, (_, i) => ({
    id: `n${i}`,
    recipientId: i % 2 ? 'ana' : 'bruno',
    createdAtIso: new Date(now - i * 1000).toISOString(),
    read: false,
  }));
  const kept = pruneModuleNotifications(list);
  assert.equal(kept.filter((n) => n.recipientId === 'ana').length, 100);
  assert.equal(kept.filter((n) => n.recipientId === 'bruno').length, 100);
  assert.equal(kept[0].id, 'n0', 'o mais recente fica');
});

test('Avisos por módulo: lidos com mais de 90 dias saem; não lidos antigos ficam', () => {
  const old = new Date(Date.now() - 120 * 86_400_000).toISOString();
  const list = [
    { id: 'lido-antigo', recipientId: 'ana', createdAtIso: old, read: true },
    { id: 'nao-lido-antigo', recipientId: 'ana', createdAtIso: old, read: false },
    { id: 'recente', recipientId: 'ana', createdAtIso: new Date().toISOString(), read: true },
  ];
  const ids = pruneModuleNotifications(list).map((n) => n.id).sort();
  assert.deepEqual(ids, ['nao-lido-antigo', 'recente']);
});

test('Avisos por módulo: lista pequena é devolvida sem cópia', () => {
  const list = [{ id: 'a', recipientId: 'x', createdAtIso: new Date().toISOString() }];
  assert.equal(pruneModuleNotifications(list), list);
});
