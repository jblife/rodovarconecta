import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { UnifiedFreightRecord } from '../../types/index.ts';
import type {
  FreightDbDriverName,
  FreightQueryPage,
  FreightQueryParams,
  FreightRepositoryStats,
  FreightStorageRepository,
} from './freightRepository.ts';

export const DEFAULT_SHARD_BUCKETS = 256;

export function sanitizeFreightFileId(freightId: string): string {
  return String(freightId || '').replace(/[^a-zA-Z0-9_-]/g, '');
}

/**
 * Calcula deterministicamente um bucket hexadecimal de 2 dígitos (00..ff) via SHA-1,
 * distribuindo 50.000+ arquivos (~200 arquivos por subdiretório) sem gargalos de filesystem.
 */
export function computeFreightShardBucket(freightId: string): string {
  const safeId = sanitizeFreightFileId(freightId) || 'default';
  const digest = crypto.createHash('sha1').update(safeId).digest('hex');
  return digest.slice(0, 2);
}

export function resolveShardedDocPaths(
  storeDir: string,
  freightId: string
): {
  bucket: string;
  bucketDir: string;
  docPath: string;
  subDocPath: string;
  legacyFlatDocPath: string;
  legacyFlatSubDocPath: string;
} {
  const safeId = sanitizeFreightFileId(freightId);
  const bucket = computeFreightShardBucket(safeId);
  const bucketDir = path.join(storeDir, 'shards', bucket);
  return {
    bucket,
    bucketDir,
    docPath: path.join(bucketDir, `${safeId}.json`),
    subDocPath: path.join(bucketDir, `${safeId}.sub.json`),
    legacyFlatDocPath: path.join(storeDir, `${safeId}.json`),
    legacyFlatSubDocPath: path.join(storeDir, `${safeId}.sub.json`),
  };
}

/**
 * Varre tanto o diretório particionado (`shards/<00..ff>/*.json`) quanto arquivos legados na raiz
 * para garantir 100% de retrocompatibilidade sem perda de registros existentes.
 */
export function listAllFreightDocFilePaths(storeDir: string): string[] {
  const seenFileNames = new Set<string>();
  const collectedPaths: string[] = [];

  const shardsRoot = path.join(storeDir, 'shards');
  if (fs.existsSync(shardsRoot)) {
    try {
      const buckets = fs.readdirSync(shardsRoot, { withFileTypes: true });
      for (const entry of buckets) {
        if (!entry.isDirectory()) continue;
        const bucketPath = path.join(shardsRoot, entry.name);
        const files = fs.readdirSync(bucketPath);
        for (const f of files) {
          if (f.endsWith('.json') && !f.endsWith('.sub.json') && !f.startsWith('_')) {
            seenFileNames.add(f);
            collectedPaths.push(path.join(bucketPath, f));
          }
        }
      }
    } catch (err) {
      console.warn('Erro ao listar shards de fretes:', (err as Error).message);
    }
  }

  if (fs.existsSync(storeDir)) {
    try {
      const rootFiles = fs.readdirSync(storeDir);
      for (const f of rootFiles) {
        if (
          f.endsWith('.json') &&
          !f.endsWith('.sub.json') &&
          !f.startsWith('_') &&
          !seenFileNames.has(f)
        ) {
          collectedPaths.push(path.join(storeDir, f));
        }
      }
    } catch (err) {
      console.warn('Erro ao listar diretório legado de fretes:', (err as Error).message);
    }
  }

  return collectedPaths;
}

export class JsonShardedFreightRepository implements FreightStorageRepository {
  public readonly driverName: FreightDbDriverName;
  public readonly shardedBuckets: number = DEFAULT_SHARD_BUCKETS;

  private readonly byIdIndex: Map<string, UnifiedFreightRecord>;
  private readonly byProtocolIndex: Map<string, string>;

  constructor(
    byIdIndex: Map<string, UnifiedFreightRecord>,
    byProtocolIndex: Map<string, string>
  ) {
    const rawDriver = String(process.env.FREIGHT_DB_DRIVER || 'json-sharded').trim().toLowerCase();
    this.driverName =
      rawDriver === 'postgresql' || rawDriver === 'mysql' || rawDriver === 'sql-custom'
        ? (rawDriver as FreightDbDriverName)
        : 'json-sharded';
    this.byIdIndex = byIdIndex;
    this.byProtocolIndex = byProtocolIndex;
  }

  public getShardBucket(freightId: string): string {
    return computeFreightShardBucket(freightId);
  }

  public getById(freightId: string): UnifiedFreightRecord | null {
    return this.byIdIndex.get(freightId) || null;
  }

  public getByProtocol(protocol: string): UnifiedFreightRecord | null {
    const clean = String(protocol || '').trim().toUpperCase();
    const id = this.byProtocolIndex.get(clean);
    if (!id) return null;
    return this.byIdIndex.get(id) || null;
  }

  public queryFreights(
    records: UnifiedFreightRecord[],
    params: FreightQueryParams
  ): FreightQueryPage<UnifiedFreightRecord> {
    const limit = Math.min(200, Math.max(1, Number(params.limit) || 25));
    const totalMatched = records.length;
    const totalPages = Math.max(1, Math.ceil(totalMatched / limit));

    if (params.cursor) {
      const idx = records.findIndex((r) => r.id === params.cursor);
      const start = idx >= 0 ? idx + 1 : 0;
      const items = records.slice(start, start + limit);
      const hasMore = start + items.length < totalMatched;
      const nextCursor = hasMore && items.length > 0 ? items[items.length - 1].id : null;
      const page = Math.floor(start / limit) + 1;
      return {
        items,
        page,
        limit,
        totalMatched,
        totalPages,
        nextCursor,
        hasMore,
      };
    }

    const page = Math.min(totalPages, Math.max(1, Number(params.page) || 1));
    const start = (page - 1) * limit;
    const items = records.slice(start, start + limit);
    const hasMore = start + items.length < totalMatched;
    const nextCursor = hasMore && items.length > 0 ? items[items.length - 1].id : null;

    return {
      items,
      page,
      limit,
      totalMatched,
      totalPages,
      nextCursor,
      hasMore,
    };
  }

  public getStorageStats(): FreightRepositoryStats {
    return {
      driver: this.driverName,
      shardedBuckets: this.shardedBuckets,
      totalIndexedRecords: this.byIdIndex.size,
      supportsServerPagination: true,
      supportsCursorPagination: true,
      schemaBlueprintPath: 'src/server/storage/sqlSchemaBlueprint.sql',
    };
  }
}
