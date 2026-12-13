import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mergeJsonValue, mergeTreeInto } from '../src/server/backupMerge';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rodovar-merge-'));
const put = (dir: string, rel: string, data: unknown) => {
  const f = path.join(dir, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
};
const read = (dir: string, rel: string) => JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8'));

test('Restauração sem duplicar: só entra o que falta, nada é sobrescrito', () => {
  const atual = tmp();
  const backup = tmp();
  try {
    // Usuários: Ana mudou o nome depois do backup; Bia foi perdida; Caio é novo
    put(atual, 'rodovar-server-db.json', { users: [{ id: 'ana', name: 'Ana Nova' }, { id: 'caio', name: 'Caio' }], config: { tema: 'escuro' } });
    put(backup, 'rodovar-server-db.json', { users: [{ id: 'ana', name: 'Ana Antiga' }, { id: 'bia', name: 'Bia' }], config: { tema: 'claro', idioma: 'pt' } });
    // Frete idêntico nos dois lados
    put(atual, 'freights-store/shards/a/f1.json', { id: 'f1', protocolo: 'RDV-001' });
    put(backup, 'freights-store/shards/a/f1.json', { id: 'f1', protocolo: 'RDV-001' });
    // Frete que só existe no backup
    put(backup, 'freights-store/shards/b/f2.json', { id: 'f2', protocolo: 'RDV-002' });
    // Contador: o backup tem número maior, para não repetir protocolo
    put(atual, 'freights-store/_sequence.json', { nextSeq: 3 });
    put(backup, 'freights-store/_sequence.json', { nextSeq: 7 });
    // Arquivo não-JSON diferente: fica o atual
    put(atual, 'logo.txt', 'atual');
    put(backup, 'logo.txt', 'antigo');
    // Logs não são restaurados
    put(backup, 'logs/supervisor.log', 'x');

    const st = mergeTreeInto(backup, atual, (rel) => rel.startsWith('logs/'));

    const db = read(atual, 'rodovar-server-db.json');
    assert.deepEqual(db.users.map((u: any) => u.id), ['ana', 'caio', 'bia'], 'Bia volta, sem repetir Ana');
    assert.equal(db.users[0].name, 'Ana Nova', 'registro existente não é sobrescrito');
    assert.equal(db.config.tema, 'escuro', 'valor atual mantido');
    assert.equal(db.config.idioma, 'pt', 'chave que faltava entra');
    assert.equal(read(atual, 'freights-store/shards/b/f2.json').protocolo, 'RDV-002');
    assert.equal(read(atual, 'freights-store/_sequence.json').nextSeq, 7);
    assert.equal(fs.readFileSync(path.join(atual, 'logo.txt'), 'utf8'), 'atual');
    assert.equal(fs.existsSync(path.join(atual, 'logs/supervisor.log')), false);
    assert.equal(st.iguais, 1);
    assert.equal(st.adicionados, 1);
    assert.ok(st.registros >= 2);

    // Rodar de novo não muda nada (idempotente: nunca duplica)
    const antes = fs.readFileSync(path.join(atual, 'rodovar-server-db.json'), 'utf8');
    const st2 = mergeTreeInto(backup, atual, (rel) => rel.startsWith('logs/'));
    assert.equal(fs.readFileSync(path.join(atual, 'rodovar-server-db.json'), 'utf8'), antes);
    assert.equal(st2.registros, 0);
    assert.equal(st2.adicionados, 0);
  } finally {
    fs.rmSync(atual, { recursive: true, force: true });
    fs.rmSync(backup, { recursive: true, force: true });
  }
});

test('Restauração sem duplicar: listas sem id e valores comuns ficam como estão', () => {
  const r = mergeJsonValue({ tags: ['a'], total: 5 }, { tags: ['a', 'b'], total: 9 });
  assert.deepEqual(r.value, { tags: ['a'], total: 5 });
  assert.equal(r.added, 0);
});
