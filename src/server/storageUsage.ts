// Armazenamento: mede tudo o que o sistema guarda no disco, por área, com histórico diário.
import fs from 'node:fs';
import path from 'node:path';
import type { Express } from 'express';
import { resolveDataRoot } from './dataRoot.ts';

export interface StorageCategory {
  id: string;
  nome: string;
  bytes: number;
  arquivos: number;
}
export interface StorageReport {
  geradoEmIso: string;
  totalBytes: number;
  totalArquivos: number;
  categorias: StorageCategory[];
  maiores: { nome: string; area: string; bytes: number }[];
  disco: { livreBytes: number; totalBytes: number } | null;
  historico: { dia: string; bytes: number }[];
}

/** Áreas do sistema → pastas/arquivos dentro de data/ (o resto cai em "Outros dados"). */
const DATA_AREAS: [string, string, RegExp][] = [
  ['banco', 'Banco de dados principal', /^rodovar-server-db\.json/],
  ['fretes', 'Fretes e anexos de frete', /^(freights-store|freight-attachments|road-distances\.json)/],
  ['pagamentos', 'Pagamentos e comprovantes', /^(payment-|receipts)/],
  ['rh', 'RH (fichas, arquivos, contracheques)', /^(rh-|contracheques)/],
  ['centro', 'Centro Logístico e Roteirização', /^(logistics-)/],
  ['mural', 'Mural (anexos, vídeos, notícias)', /^(mural-|news-images)/],
  ['mensagens', 'Mensagens e rede social', /^(direct-messages|social-store)/],
  ['motoristas', 'Motoristas (fotos e cadastro)', /^driver-/],
  ['auditoria', 'Auditoria e registros', /^(auditoria|logs)/],
  ['solicitacoes', 'Solicitações e agenda', /^(requests-|agenda-)/],
];

function walk(target: string, onFile: (file: string, size: number) => void, depth = 0) {
  if (depth > 12) return;
  let st: fs.Stats;
  try {
    st = fs.lstatSync(target);
  } catch {
    return;
  }
  if (st.isSymbolicLink()) return;
  if (st.isFile()) return onFile(target, st.size);
  if (!st.isDirectory()) return;
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(target);
  } catch {
    return;
  }
  for (const e of entries) walk(path.join(target, e), onFile, depth + 1);
}

const historyFile = () => path.join(resolveDataRoot(), 'data', 'storage-history.json');

export function buildStorageReport(roots?: { data: string; uploads: string; backups: string }): StorageReport {
  const base = resolveDataRoot();
  const r = roots || { data: path.join(base, 'data'), uploads: path.join(base, 'public', 'uploads'), backups: process.env.RODOVAR_BACKUP_DIR ? path.resolve(process.env.RODOVAR_BACKUP_DIR) : path.join(base, 'backups') };
  const cats = new Map<string, StorageCategory>();
  const add = (id: string, nome: string, size: number) => {
    const c = cats.get(id) || { id, nome, bytes: 0, arquivos: 0 };
    c.bytes += size;
    c.arquivos += 1;
    cats.set(id, c);
  };
  const big: { nome: string; area: string; bytes: number }[] = [];
  const track = (file: string, area: string, size: number, root: string) => {
    big.push({ nome: path.relative(root, file).split(path.sep).join('/'), area, bytes: size });
    if (big.length > 60) {
      big.sort((a, b) => b.bytes - a.bytes);
      big.length = 30;
    }
  };
  walk(r.data, (file, size) => {
    const top = path.relative(r.data, file).split(path.sep)[0];
    const hit = DATA_AREAS.find(([, , re]) => re.test(top));
    const [id, nome] = hit ? [hit[0], hit[1]] : ['outros', 'Outros dados'];
    add(id, nome, size);
    track(file, nome, size, r.data);
  });
  walk(r.uploads, (file, size) => {
    add('uploads', 'Imagens do sistema (arquivos enviados)', size);
    track(file, 'Uploads', size, r.uploads);
  });
  walk(r.backups, (file, size) => {
    add('backups', 'Backups', size);
    track(file, 'Backups', size, r.backups);
  });
  const categorias = [...cats.values()].sort((a, b) => b.bytes - a.bytes);
  const totalBytes = categorias.reduce((n, c) => n + c.bytes, 0);
  let disco: StorageReport['disco'] = null;
  try {
    const s = (fs as any).statfsSync?.(r.data);
    if (s) disco = { livreBytes: Number(s.bavail) * Number(s.bsize), totalBytes: Number(s.blocks) * Number(s.bsize) };
  } catch {
    /* sem informação do disco */
  }
  return {
    geradoEmIso: new Date().toISOString(),
    totalBytes,
    totalArquivos: categorias.reduce((n, c) => n + c.arquivos, 0),
    categorias,
    maiores: big.sort((a, b) => b.bytes - a.bytes).slice(0, 12),
    disco,
    historico: [],
  };
}

/** Guarda um ponto por dia (últimos 90) para mostrar o crescimento. */
export function recordStorageHistory(report: StorageReport, file = historyFile()): { dia: string; bytes: number }[] {
  let hist: { dia: string; bytes: number }[] = [];
  try {
    hist = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    hist = [];
  }
  const dia = report.geradoEmIso.slice(0, 10);
  hist = hist.filter((h) => h.dia !== dia).concat({ dia, bytes: report.totalBytes }).sort((a, b) => a.dia.localeCompare(b.dia)).slice(-90);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(hist));
  } catch {
    /* histórico é opcional */
  }
  return hist;
}

let cache: { at: number; report: StorageReport } | null = null;
export function registerStorageUsage(app: Express, requireAdmin: any) {
  app.get('/api/admin/armazenamento', requireAdmin, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!cache || Date.now() - cache.at > 60_000 || req.query.atualizar === '1') {
      const report = buildStorageReport();
      report.historico = recordStorageHistory(report);
      cache = { at: Date.now(), report };
    }
    res.json(cache.report);
  });
}
