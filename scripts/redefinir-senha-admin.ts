// Redefine a senha do Administrador direto no arquivo da base, neste computador.
// Uso (com o servidor PARADO): npm run senha-admin
// A senha é digitada aqui, escondida, e nunca aparece na tela nem em arquivo; só o hash é gravado.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';

const DB = path.join(process.cwd(), 'data', 'rodovar-server-db.json');
const ADMIN_ID = 'emp-admin-master';

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    let value = '';
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (ch: string) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n') {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (c === '\u0003') {
          process.stdout.write('\nCancelado.\n');
          process.exit(1);
        }
        if (c === '\u007f' || c === '\b') {
          if (value) {
            value = value.slice(0, -1);
            process.stdout.write('\b \b');
          }
        } else if (c >= ' ') {
          value += c;
          process.stdout.write('*');
        }
      }
    };
    stdin.on('data', onData);
  });
}

const portInUse = (port: number) =>
  new Promise<boolean>((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => (s.destroy(), resolve(true)));
    s.once('error', () => resolve(false));
  });

function policyError(p: string): string {
  if (p.length < 8) return 'A senha precisa ter no mínimo 8 caracteres.';
  if (p.length > 128) return 'A senha pode ter no máximo 128 caracteres.';
  if (/^(.)\1+$/.test(p)) return 'A senha não pode ser só um caractere repetido.';
  if (!/[a-zA-Z]/.test(p) || !/\d/.test(p)) return 'Use letras e números.';
  return '';
}

async function main() {
  if (await portInUse(Number(process.env.PORT || 3001))) {
    console.error('O servidor ainda está ligado. Pare o servidor (Ctrl+C na aba dele) e rode de novo.');
    process.exit(1);
  }
  const db = JSON.parse(fs.readFileSync(DB, 'utf8'));
  const admin = (db.users || []).find((u: any) => u.id === ADMIN_ID);
  if (!admin) {
    console.error('Administrador não encontrado na base.');
    process.exit(1);
  }
  console.log(`\nNova senha para ${admin.login}`);
  let pass = '';
  for (;;) {
    pass = await askHidden('Digite a nova senha: ');
    const err = policyError(pass);
    if (err) {
      console.log(err);
      continue;
    }
    if ((await askHidden('Repita a nova senha: ')) !== pass) {
      console.log('As duas senhas não são iguais. Tente de novo.');
      continue;
    }
    break;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  fs.mkdirSync('backups', { recursive: true });
  fs.copyFileSync(DB, path.join('backups', `rodovar-server-db-antes-senha-admin-${stamp}.json`));

  const salt = crypto.randomBytes(16).toString('hex');
  admin.passwordHash = crypto.scryptSync(pass, Buffer.from(salt, 'hex'), 64).toString('hex');
  admin.passwordSalt = salt;
  admin.mustChangePassword = false;
  admin.active = true;
  admin.approvalStatus = 'APROVADO';
  // Desbloqueia o login (tentativas erradas) e encerra as sessões antigas do Administrador
  for (const k of Object.keys(db.loginLocks || {})) if (k.startsWith(`user:${ADMIN_ID}`)) delete db.loginLocks[k];
  for (const [sid, s] of Object.entries<any>(db.sessions || {})) if (s?.userId === ADMIN_ID) delete db.sessions[sid];

  const tmp = DB + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB);
  console.log('\nSenha do Administrador redefinida e login desbloqueado. Já pode ligar o servidor de novo.');
}

main().catch((e) => {
  console.error('Erro:', e?.message || e);
  process.exit(1);
});
