// Carregado antes de cada arquivo de teste: os testes NUNCA gravam na pasta data/ real do projeto.
// Cada processo de teste ganha uma pasta temporária própria (o teste pode trocar por outra antes de carregar o motor).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (!process.env.RODOVAR_DATA_ROOT) process.env.RODOVAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'rodovar-test-'));
process.env.RODOVAR_DISABLE_GEOCODE = '1';
