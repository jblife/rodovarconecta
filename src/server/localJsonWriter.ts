import fs from 'node:fs';
import path from 'node:path';

/**
 * Gravação de arquivos JSON locais sem travar o servidor.
 *
 * Antes, cada alteração regravava o arquivo inteiro de forma síncrona (e, em alguns módulos,
 * sem arquivo temporário, arriscando corromper o JSON se o processo caísse no meio).
 * Agora: alterações próximas são agrupadas (debounce), a gravação é assíncrona, em série por
 * arquivo e atômica (arquivo temporário + rename). O conteúdo é lido no momento da gravação,
 * então sempre vai o estado mais recente. No encerramento do processo, flushAllJsonFileWritesSync()
 * grava o que estiver pendente.
 */
type JsonSource = unknown | (() => unknown);
interface PendingEntry {
  source: JsonSource;
  dirty: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  chain: Promise<void>;
  mode?: number;
}

const DEBOUNCE_MS = 250;
const entries = new Map<string, PendingEntry>();
let tmpSequence = 0;

function resolveSource(source: JsonSource): unknown {
  return typeof source === 'function' ? (source as () => unknown)() : source;
}

async function writeNow(filePath: string, entry: PendingEntry): Promise<void> {
  if (!entry.dirty) return;
  entry.dirty = false;
  try {
    const payload = JSON.stringify(resolveSource(entry.source));
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp-${process.pid}-${++tmpSequence}`;
    await fs.promises.writeFile(tmp, payload, { encoding: 'utf8', mode: entry.mode });
    await fs.promises.rename(tmp, filePath);
  } catch (err) {
    entry.dirty = true; // nova tentativa na próxima gravação
    console.warn(`Falha ao gravar ${path.basename(filePath)}:`, (err as Error).message);
  }
}

/** Agenda a gravação do arquivo. `source` pode ser o objeto ou uma função que o devolve. */
export function scheduleJsonFileWrite(filePath: string, source: JsonSource, options: { mode?: number } = {}): void {
  let entry = entries.get(filePath);
  if (!entry) {
    entry = { source, dirty: false, timer: null, chain: Promise.resolve(), mode: options.mode };
    entries.set(filePath, entry);
  }
  entry.source = source;
  entry.dirty = true;
  if (options.mode !== undefined) entry.mode = options.mode;
  // Testes automatizados leem os arquivos logo após cada operação: grava na hora.
  if (process.env.NODE_TEST_CONTEXT) {
    flushAllJsonFileWritesSync();
    return;
  }
  if (entry.timer) return;
  const target = entry;
  target.timer = setTimeout(() => {
    target.timer = null;
    target.chain = target.chain.then(() => writeNow(filePath, target));
  }, DEBOUNCE_MS);
  target.timer.unref?.();
}

/** Grava imediatamente (assíncrono) o arquivo indicado, se houver alteração pendente. */
export async function flushJsonFileWrite(filePath: string): Promise<void> {
  const entry = entries.get(filePath);
  if (!entry) return;
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
  entry.chain = entry.chain.then(() => writeNow(filePath, entry));
  await entry.chain;
}

/** Grava de forma síncrona tudo o que estiver pendente (usado no encerramento do processo). */
export function flushAllJsonFileWritesSync(): void {
  for (const [filePath, entry] of entries) {
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    if (!entry.dirty) continue;
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tmp = `${filePath}.tmp-sync-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(resolveSource(entry.source)), { encoding: 'utf8', mode: entry.mode });
      fs.renameSync(tmp, filePath);
      entry.dirty = false;
    } catch (err) {
      console.warn(`Falha ao gravar ${path.basename(filePath)} no encerramento:`, (err as Error).message);
    }
  }
}
