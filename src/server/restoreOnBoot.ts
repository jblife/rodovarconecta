/**
 * Aplica uma restauração de backup agendada pela Administração.
 * Este módulo é o PRIMEIRO import do server.ts: roda antes de qualquer outro módulo carregar dados.
 *
 * Passos: renomeia a pasta data/ atual para data-antes-restauracao-<data>, extrai o backup numa pasta
 * nova, copia os segredos do servidor atual (sessão e chave do RH) e troca as pastas. Se algo falhar,
 * a pasta original volta ao lugar e a restauração fica registrada como falha.
 */
import fs from 'node:fs';
import path from 'node:path';
import { backupRoot, backupsDir, extractBackupTo, getPendingRestore, pendingRestoreFile, uploadsRoot, verifyBackupFile } from './adminBackups.ts';
import { resolveDataRoot } from './dataRoot.ts';
import { mergeTreeInto } from './backupMerge.ts';

const SECRETS = ['.session-secret', path.join('rh-external', 'encryption.key')];

async function applyPendingRestore(): Promise<void> {
  const pending = getPendingRestore();
  if (!pending) return;
  const resultFile = path.join(backupsDir(), 'ultima-restauracao.json');
  const archive = path.join(backupsDir(), pending.fileName);
  const root = resolveDataRoot();
  const dataDir = backupRoot();
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
  const staging = path.join(root, `data-restaurando-${stamp}`);
  const previous = path.join(root, `data-antes-restauracao-${stamp}`);
  const record = (ok: boolean, message: string) => {
    try {
      fs.writeFileSync(resultFile, JSON.stringify({ ...pending, ok, message, appliedAtIso: new Date().toISOString(), previousFolder: ok && pending.modo !== 'mesclar' ? previous : null }, null, 2));
    } catch {
      /* sem registro */
    }
  };
  console.log(`[backup] Restauração agendada encontrada: ${pending.fileName}. Aplicando antes de iniciar...`);
  try {
    const check = await verifyBackupFile(archive);
    if (!check.ok) throw new Error(`backup não passou na verificação: ${check.problems.join('; ')}`);
    fs.mkdirSync(staging, { recursive: true });
    const n = await extractBackupTo(archive, staging); // cria staging/data/...
    const restoredData = path.join(staging, 'data');
    if (pending.modo === 'mesclar') {
      // Só traz o que falta: nada que já existe é sobrescrito, arquivos iguais são ignorados
      const skip = (rel: string) => rel.startsWith('logs/') || SECRETS.some((s) => rel === s.split(path.sep).join('/'));
      const d = mergeTreeInto(restoredData, dataDir, skip);
      const restoredUploads = path.join(staging, 'public', 'uploads');
      const u = fs.existsSync(restoredUploads) ? mergeTreeInto(restoredUploads, uploadsRoot()) : null;
      try {
        fs.rmSync(staging, { recursive: true, force: true });
      } catch {
        /* pasta temporária fica */
      }
      fs.rmSync(pendingRestoreFile(), { force: true });
      const novos = d.adicionados + (u?.adicionados || 0);
      const iguais = d.iguais + (u?.iguais || 0);
      const msg =
        novos + d.registros === 0
          ? `Nada a restaurar: os dados atuais já têm tudo o que está no backup (${iguais} arquivos iguais ignorados). Nada foi sobrescrito.`
          : `Restaurado só o que faltava: ${novos} arquivo(s) e ${d.registros} registro(s) que não existiam. ${iguais} arquivo(s) iguais ignorados e ${d.mantidos + d.mesclados} com dados atuais mantidos. Nada foi sobrescrito.`;
      record(true, msg);
      console.log(`[backup] ${msg}`);
      return;
    }
    for (const rel of SECRETS) {
      const src = path.join(dataDir, rel);
      const dst = path.join(restoredData, rel);
      if (fs.existsSync(src) && !fs.existsSync(dst)) {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(src, dst);
      }
    }
    if (fs.existsSync(dataDir)) fs.renameSync(dataDir, previous);
    try {
      fs.renameSync(restoredData, dataDir);
    } catch (err) {
      if (fs.existsSync(previous) && !fs.existsSync(dataDir)) fs.renameSync(previous, dataDir);
      throw err;
    }
    // Imagens e documentos enviados (public/uploads): só troca se o backup os tiver (backups antigos não têm)
    const restoredUploads = path.join(staging, 'public', 'uploads');
    let uploadsNote = '';
    if (fs.existsSync(restoredUploads)) {
      const uploadsDir = uploadsRoot();
      const previousUploads = path.join(path.dirname(uploadsDir), `uploads-antes-restauracao-${stamp}`);
      fs.mkdirSync(path.dirname(uploadsDir), { recursive: true });
      if (fs.existsSync(uploadsDir)) fs.renameSync(uploadsDir, previousUploads);
      try {
        fs.renameSync(restoredUploads, uploadsDir);
        uploadsNote = ` Imagens anteriores em public/${path.basename(previousUploads)}.`;
      } catch (err) {
        if (fs.existsSync(previousUploads) && !fs.existsSync(uploadsDir)) fs.renameSync(previousUploads, uploadsDir);
        console.error(`[backup] Imagens não restauradas: ${(err as Error).message}`);
      }
    }
    try {
      fs.rmSync(staging, { recursive: true, force: true });
    } catch {
      /* pasta temporária vazia fica */
    }
    fs.rmSync(pendingRestoreFile(), { force: true });
    record(true, `Restaurados ${n} arquivos. Dados anteriores guardados em ${path.basename(previous)}.${uploadsNote}`);
    console.log(`[backup] Restauração concluída: ${n} arquivos. Dados anteriores em ${previous}`);
  } catch (err) {
    fs.rmSync(pendingRestoreFile(), { force: true });
    record(false, (err as Error).message);
    console.error(`[backup] Restauração NÃO aplicada: ${(err as Error).message}. O servidor segue com os dados atuais.`);
  }
}

await applyPendingRestore();
