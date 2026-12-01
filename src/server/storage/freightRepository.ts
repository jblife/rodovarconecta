import type { UnifiedFreightRecord } from '../../types/index.ts';

export type FreightDbDriverName = 'json-sharded' | 'postgresql' | 'mysql' | 'sql-custom';

export interface FreightSubDocumentRecord {
  freightId: string;
  anexos: unknown[];
  comentarios: unknown[];
  ocorrencias: unknown[];
  historico: unknown[];
}

export interface FreightQueryParams {
  page?: number;
  limit?: number;
  cursor?: string | null;
  search?: string;
  area?: string;
  statusFilter?: string;
}

export interface FreightQueryPage<T> {
  items: T[];
  page: number;
  limit: number;
  totalMatched: number;
  totalPages: number;
  nextCursor: string | null;
  hasMore: boolean;
}

export interface FreightRepositoryStats {
  driver: FreightDbDriverName;
  shardedBuckets: number;
  totalIndexedRecords: number;
  supportsServerPagination: boolean;
  supportsCursorPagination: boolean;
  schemaBlueprintPath: string;
}

/**
 * Contrato agnóstico de banco de dados para suportar 50.000+ cadastros de fretes.
 * Permite trocar o driver de persistência (JSON Sharded -> PostgreSQL / MySQL / SQL Server / CockroachDB)
 * sem alterar os fluxos de negócio de Comercial, Expedição, Monitoramento ou Financeiro.
 */
export interface FreightStorageRepository {
  readonly driverName: FreightDbDriverName;
  readonly shardedBuckets: number;
  getShardBucket(freightId: string): string;
  getById(freightId: string): UnifiedFreightRecord | null;
  getByProtocol(protocol: string): UnifiedFreightRecord | null;
  queryFreights(
    records: UnifiedFreightRecord[],
    params: FreightQueryParams
  ): FreightQueryPage<UnifiedFreightRecord>;
  getStorageStats(): FreightRepositoryStats;
}

export function normalizeFreightSearchToken(value?: string | null): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}
