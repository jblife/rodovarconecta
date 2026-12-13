/**
 * Restauração "sem duplicar": traz do backup só o que falta nos dados atuais.
 *
 * Para cada arquivo do backup:
 *  - não existe hoje            → é copiado (registro que tinha sumido volta);
 *  - existe e é idêntico         → ignorado;
 *  - existe e é diferente (.json) → os registros (itens com "id" ou chaves) que faltam são acrescentados;
 *                                   o que já existe NUNCA é sobrescrito;
 *  - existe e é diferente (outro) → fica o atual (nada é sobrescrito).
 * Contadores de numeração (seq/next/contador…) ficam com o maior valor, para nunca repetir protocolo.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface MergeStats {
  adicionados: number; // arquivos que não existiam
  iguais: number; // arquivos idênticos (ignorados)
  mesclados: number; // .json que receberam registros que faltavam
  registros: number; // total de registros acrescentados nesses .json
  mantidos: number; // diferentes e sem nada a acrescentar: ficou o atual
}

const COUNTER_KEY = /(seq|sequence|next|counter|contador|ultimo|ultima|last)/i;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const idOf = (v: unknown): string | null => {
  if (!isObj(v)) return null;
  const id = v.id ?? v._id ?? v.key;
  return typeof id === 'string' || typeof id === 'number' ? String(id) : null;
};

/** Acrescenta em `cur` o que falta, vindo de `bak`. Devolve quantos registros entraram. Nunca troca um valor existente. */
export function mergeJsonValue(cur: unknown, bak: unknown, depth = 0): { value: unknown; added: number } {
  if (depth > 6) return { value: cur, added: 0 };
  if (Array.isArray(cur) && Array.isArray(bak)) {
    // Só listas de registros com id: as demais (textos, números) ficam como estão
    const curIds = new Set(cur.map(idOf).filter((x): x is string => x !== null));
    if (!cur.length && !bak.length) return { value: cur, added: 0 };
    const allHaveIds = bak.length > 0 && bak.every((x) => idOf(x) !== null) && cur.every((x) => idOf(x) !== null);
    if (!allHaveIds) return { value: cur, added: 0 };
    const extra = bak.filter((x) => !curIds.has(idOf(x) as string));
    return extra.length ? { value: [...cur, ...extra], added: extra.length } : { value: cur, added: 0 };
  }
  if (isObj(cur) && isObj(bak)) {
    let added = 0;
    let out: Record<string, unknown> | null = null;
    for (const [k, bv] of Object.entries(bak)) {
      if (!(k in cur)) {
        out ||= { ...cur };
        out[k] = bv;
        added++;
        continue;
      }
      const cv = cur[k];
      if (typeof cv === 'number' && typeof bv === 'number') {
        if (bv > cv && COUNTER_KEY.test(k)) {
          out ||= { ...cur };
          out[k] = bv;
        }
        continue;
      }
      // Registro que existe nos dois (mesmo id/chave): fica o atual inteiro
      if (idOf(cv) !== null) continue;
      if ((Array.isArray(cv) && Array.isArray(bv)) || (isObj(cv) && isObj(bv))) {
        const r = mergeJsonValue(cv, bv, depth + 1);
        if (r.added || r.value !== cv) {
          out ||= { ...cur };
          out[k] = r.value;
          added += r.added;
        }
      }
    }
    return { value: out || cur, added };
  }
  return { value: cur, added: 0 };
}

function writeAtomic(file: string, data: Buffer | string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.mesclando-${process.pid}`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

function* walk(dir: string): Generator<string> {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(abs);
    else if (e.isFile()) yield abs;
  }
}

/** Mescla a pasta `srcDir` (vinda do backup) dentro de `dstDir` (dados atuais). `skip` recebe o caminho relativo. */
export function mergeTreeInto(srcDir: string, dstDir: string, skip: (rel: string) => boolean = () => false): MergeStats {
  const st: MergeStats = { adicionados: 0, iguais: 0, mesclados: 0, registros: 0, mantidos: 0 };
  for (const abs of walk(srcDir)) {
    const rel = path.relative(srcDir, abs);
    if (skip(rel.split(path.sep).join('/'))) continue;
    const dst = path.join(dstDir, rel);
    const bak = fs.readFileSync(abs);
    if (!fs.existsSync(dst)) {
      writeAtomic(dst, bak);
      st.adicionados++;
      continue;
    }
    const cur = fs.readFileSync(dst);
    if (cur.equals(bak)) {
      st.iguais++;
      continue;
    }
    if (rel.toLowerCase().endsWith('.json')) {
      try {
        const cj = JSON.parse(cur.toString('utf8'));
        const bj = JSON.parse(bak.toString('utf8'));
        const r = mergeJsonValue(cj, bj);
        if (r.value !== cj) {
          const txt = cur.toString('utf8');
          writeAtomic(dst, /\n\s/.test(txt.slice(0, 200)) ? JSON.stringify(r.value, null, 2) : JSON.stringify(r.value));
          st.mesclados++;
          st.registros += r.added;
          continue;
        }
      } catch {
        /* JSON inválido em um dos lados: fica o atual */
      }
    }
    st.mantidos++;
  }
  return st;
}
