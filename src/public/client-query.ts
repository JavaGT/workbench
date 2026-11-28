// Authored public declaration authority for the `workbench/client` entry point.
//
// Split from the formerly hand-written root `client.d.ts`. `scripts/generate-dts.mjs`
// emits the published declaration from this module graph. A later B1 slice
// replaces the restatements with references to the browser implementation.

import type { QueryContract, QueryCursor, QueryFamilyRequest, QueryInvalidationSignal, QueryPage, QueryPageDecision } from './query-contracts.ts';

export interface QueryClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof globalThis.fetch;
  /** Maximum number of recently executed pages retained by the bounded LRU. */
  cacheSize?: number;
  /**
   * Maximum number of query-identity revision fences held for stale-page
   * rejection. Defaults to `cacheSize` when given, otherwise 256. Eviction is
   * least-recently-used so a long-lived session cannot leak identities.
   */
  maxHeldRevisions?: number;
}

export interface QueryRequestOptions {
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** Binds the fetched page to a registered query invalidation for refetch. */
  invalidationId?: string;
}

export interface QueryInvalidationRegistrationInput {
  readonly id: string;
  readonly scope: string;
  readonly entity?: string;
  readonly family?: string;
  readonly fields?: readonly string[];
  readonly scopeField?: string;
}

export interface QueryInvalidationPollInput {
  readonly id: string;
  readonly entity?: string;
  readonly family?: string;
  readonly sinceRevision: number;
}

export interface QueryInvalidationWatchOptions extends QueryInvalidationPollInput {
  readonly intervalMs?: number;
  readonly onChanged?: (signal: QueryInvalidationSignal, pages: readonly QueryPage[]) => void | Promise<void>;
  readonly onError?: (error: unknown) => void;
  readonly signal?: AbortSignal;
}

/**
 * The `POST /query/:entity` request body: an ordinary query contract with the
 * entity lifted into the URL path, plus the pagination/count options the read
 * page accepts.
 */
export interface QueryEntityRequest extends Omit<QueryContract, 'entity'> {
  readonly entity?: string;
  readonly cursor?: QueryCursor | null;
  readonly offset?: number;
  readonly includeCount?: boolean;
  readonly includeTotal?: boolean;
  readonly hydrate?: boolean;
}

export type QuerySearchMode = 'fts' | 'vector' | 'hybrid';

export interface QuerySearchSource {
  readonly index?: string;
  readonly pluginId?: string;
  readonly query?: unknown;
}

export interface QuerySearchRequest {
  readonly mode?: QuerySearchMode;
  readonly index?: string;
  /** FTS query text, or a plugin-shaped query object. */
  readonly query?: unknown;
  /** The vector query (paired with `model` when `query` is not an object). */
  readonly vector?: readonly number[] | Float32Array;
  readonly model?: string;
  readonly limit?: number;
  readonly offset?: number;
  readonly scopeId?: string;
  readonly scope?: string | Readonly<Record<string, unknown>>;
  readonly sources?: {
    readonly fts?: string | QuerySearchSource;
    readonly vector?: string | QuerySearchSource;
  };
  readonly weights?: { readonly fts?: number; readonly vector?: number };
  readonly k?: number;
}

export interface QuerySearchHit {
  readonly key?: string;
  readonly rank?: number;
  readonly score?: number;
  readonly id?: string;
  readonly [field: string]: unknown;
}

/** The standard search response body: hits plus the registry-derived staleness. */
export interface QuerySearchResponse {
  readonly ok: boolean;
  readonly mode?: QuerySearchMode;
  readonly index?: string;
  readonly generation?: number;
  readonly staleness?: 'fresh' | 'stale' | 'rebuilding';
  readonly hits: readonly QuerySearchHit[];
  readonly totalCandidates?: number;
  readonly k?: number;
  readonly cancelled?: boolean;
  readonly timedOut?: boolean;
  readonly truncated?: boolean;
  readonly error?: string;
}

export interface QueryClient {
  queryEntity<Row extends Record<string, unknown> = Record<string, unknown>>(
    entity: string,
    request: QueryEntityRequest,
    opts?: QueryRequestOptions,
  ): Promise<QueryPage<Row>>;
  queryFamily<Row extends Record<string, unknown> = Record<string, unknown>>(
    name: string,
    request: QueryFamilyRequest,
    opts?: QueryRequestOptions,
  ): Promise<QueryPage<Row>>;
  search(request: QuerySearchRequest, opts?: QueryRequestOptions): Promise<QuerySearchResponse>;

  /** Pure revision comparison: 'reject-stale' when the page predates a held page. */
  acceptQueryPage(page: QueryPage): QueryPageDecision;
  /** The last executed page for an identical request, or undefined. */
  getCachedQueryPage(
    kind: 'entity' | 'family',
    name: string,
    request: QueryEntityRequest | QueryFamilyRequest,
  ): QueryPage | undefined;
  clearQueryCache(): void;
  /** Refetch cached pages (optionally only those bound to one invalidation id). */
  refreshCachedQueryPages(invalidationId?: string): Promise<QueryPage[]>;

  registerQueryInvalidation(
    input: QueryInvalidationRegistrationInput,
    opts?: QueryRequestOptions,
  ): Promise<{ ok: true; revision: number }>;
  changedSince(
    input: QueryInvalidationPollInput,
    opts?: QueryRequestOptions,
  ): Promise<QueryInvalidationSignal>;
  unregisterQueryInvalidation(
    input: { id: string },
    opts?: QueryRequestOptions,
  ): Promise<{ ok: true; revision: number }>;
  /** Returns a stop function; polling is opt-in and bounded to one timer. */
  watchQueryInvalidation(options: QueryInvalidationWatchOptions): () => void;
}

export declare function createQueryClient(options?: QueryClientOptions): QueryClient;

// ---------------------------------------------------------------------------
// materializeAnnotatedTextSnapshot — browser snapshot materialization
// ---------------------------------------------------------------------------
