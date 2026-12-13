// Supervisor do RODOVAR CONECTA: mantém o servidor sempre no ar.
// - Reinicia sozinho se o processo fechar por erro (espera crescente: 2 s, 4 s, 8 s… até 30 s).
// - Verifica /api/health a cada 20 s; se travar (3 falhas seguidas), encerra e sobe de novo.
// - Ctrl+C encerra de verdade (sem reiniciar). Registro em data/logs/supervisor.log.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 3000);
const logDir = path.join(root, 'data', 'logs');
const logFile = path.join(logDir, 'supervisor.log');
const HEALTH_EVERY = 20_000;
const WARMUP = 60_000;
const MAX_FAILS = 3;

function log(msg) {
  const line = `[${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}] SUPERVISOR ${msg}`;
  console.log(line);
  try {
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(logFile, line + '\n');
    const st = fs.statSync(logFile);
    if (st.size > 5 * 1024 * 1024) fs.renameSync(logFile, logFile + '.old');
  } catch {
    /* log é opcional */
  }
}

let child = null;
let stopping = false;
let backoff = 2000;
let startedAt = 0;
let fails = 0;
let restarts = 0;

function start() {
  startedAt = Date.now();
  fails = 0;
  child = spawn(process.execPath, [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(root, 'scripts', 'start-lan.mjs')], { cwd: root, env: { ...process.env, RODOVAR_SUPERVISOR: '1' }, stdio: 'inherit', windowsHide: true });
  log(`servidor iniciado (pid ${child.pid}, porta ${port}${restarts ? `, reinício nº ${restarts}` : ''})`);
  child.on('exit', (code, signal) => {
    const upFor = Date.now() - startedAt;
    child = null;
    if (stopping) {
      log('servidor encerrado a pedido.');
      process.exit(0);
    }
    if (upFor > 60_000) backoff = 2000;
    log(`servidor fechou (código ${code ?? '—'}${signal ? `, sinal ${signal}` : ''}) após ${Math.round(upFor / 1000)} s. Reiniciando em ${backoff / 1000} s…`);
    // Reinício pedido pelo próprio sistema (ex.: restauração de backup): sobe de novo logo, sem registrar queda
    const planned = path.join(logDir, 'reinicio-planejado.json');
    if (fs.existsSync(planned)) {
      try { fs.rmSync(planned, { force: true }); } catch { /* segue */ }
      log('reinício planejado (restauração de backup). Subindo de novo…');
      restarts++;
      setTimeout(start, 1000);
      return;
    }
    // O servidor lê este arquivo ao subir e avisa os administradores no sino
    try {
      const f = path.join(logDir, 'quedas-pendentes.json');
      const lista = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : [];
      lista.push({ em: new Date().toISOString(), codigo: code ?? null, sinal: signal || null, ligadoPorSegundos: Math.round(upFor / 1000) });
      fs.writeFileSync(f, JSON.stringify(lista.slice(-20)));
    } catch {
      /* aviso é opcional */
    }
    restarts++;
    setTimeout(start, backoff);
    backoff = Math.min(30_000, backoff * 2);
  });
}

async function healthCheck() {
  if (!child || stopping || Date.now() - startedAt < WARMUP) return;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: ctrl.signal, cache: 'no-store' });
    clearTimeout(t);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    if (fails) log('servidor voltou a responder.');
    fails = 0;
  } catch (e) {
    fails++;
    log(`servidor não respondeu (${fails}/${MAX_FAILS}): ${e?.message || e}`);
    if (fails >= MAX_FAILS && child) {
      log('servidor travado — encerrando para reiniciar.');
      const c = child;
      c.kill('SIGTERM');
      setTimeout(() => {
        if (child === c) c.kill('SIGKILL');
      }, 10_000);
      fails = 0;
    }
  }
}

function shutdown(sig) {
  if (stopping) return;
  stopping = true;
  log(`recebido ${sig}: encerrando o servidor sem reiniciar.`);
  if (!child) process.exit(0);
  // No Windows o Ctrl+C já chega ao servidor; aqui só garantimos o encerramento.
  setTimeout(() => {
    try {
      child?.kill('SIGTERM');
    } catch {
      /* já saiu */
    }
  }, 1500);
  setTimeout(() => process.exit(0), 15_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (e) => log(`erro no supervisor (ignorado): ${e?.message || e}`));

setInterval(() => void healthCheck(), HEALTH_EVERY);
log(`supervisor ativo — mantém o servidor da porta ${port} sempre no ar.`);
start();
