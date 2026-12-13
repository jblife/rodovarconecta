import test from 'node:test';
import assert from 'node:assert/strict';
import { replayHeaders } from '../src/lib/offlineSync';

test('reenvio da fila offline usa só o token CSRF atual, nunca o guardado', () => {
  const guardado = { 'content-type': 'application/json', 'x-csrf-token': 'TOKEN-VELHO', 'x-idempotency-key': 'off-abc' };
  const atual = { 'X-CSRF-Token': 'TOKEN-NOVO' };
  const h = replayHeaders(guardado, atual);
  assert.equal(h['x-csrf-token'], 'TOKEN-NOVO');
  assert.equal(Object.keys(h).filter((k) => k.toLowerCase() === 'x-csrf-token').length, 1);
  assert.equal(h['x-idempotency-key'], 'off-abc');
  assert.equal(h['content-type'], 'application/json');
  assert.equal(h['x-rodovar-offline-replay'], '1');
});

test('sem login novo, o token velho não é reaproveitado', () => {
  const h = replayHeaders({ 'x-csrf-token': 'TOKEN-VELHO', 'x-idempotency-key': 'off-1' }, {});
  assert.equal(h['x-csrf-token'], undefined);
  assert.equal(h['x-idempotency-key'], 'off-1');
});
