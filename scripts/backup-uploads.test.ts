import test from 'node:test';
import assert from 'node:assert/strict';
import { isBackupPath } from '../src/server/adminBackups';

test('backup guarda dados e as imagens/documentos enviados, e recusa caminhos perigosos', () => {
  assert.equal(isBackupPath('data/rodovar-server-db.json'), true);
  assert.equal(isBackupPath('data/driver-photos/abc.jpg'), true);
  assert.equal(isBackupPath('public/uploads/avatar-1.jpg'), true);
  assert.equal(isBackupPath('public/uploads/documents/manual.pdf'), true);
  assert.equal(isBackupPath('public/assets/logo.png'), false);
  assert.equal(isBackupPath('src/server.ts'), false);
  assert.equal(isBackupPath('/etc/passwd'), false);
  assert.equal(isBackupPath('data/../server.ts'), false);
});
