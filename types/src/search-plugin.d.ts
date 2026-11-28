import { type HybridSearchResult } from './search-response.js';
export { composeHybridSearch, HYBRID_SEARCH_DEFAULT_RRF_K, type HybridSearchHit, type HybridSearchOptions, type HybridSearchResult, type HybridSearchSourceContribution, type HybridSearchSourceInput, } from './search-response.js';
import type { Principal } from './principal.js';
import { type ProjectPurgePlan } from './owned-resource-purge.js';
export declare const SUPPORTED_SEARCH_PLUGIN_CONTRACT_VERSION = 2;
export type SearchPluginState = 'building' | 'ready' | 'stale' | 'failed';
export type SearchOwnedObjectKind = 'table' | 'index' | 'trigger' | 'virtual-table';
export type SearchPluginCounts = Readonly<Record<string, number>>;
export interface SearchOwnedObject {
    readonly kind: SearchOwnedObjectKind;
    readonly name: string;
    readonly ddl: readonly string[];
    readonly metadata?: Readonly<Record<string, unknown>>;
    readonly disposition: import('./owned-resource-purge.js').ProjectPurgeDisposition;
}
export interface SearchSourceInterest {
    readonly entity: string;
    readonly fields?: Readonly<Record<string, unknown>>;
    readonly scope?: (ctx: {
        is: unknown;
        fields: unknown;
    }) => unknown;
}
export type SearchChangeKind = 'created' | 'updated' | 'removed';
export interface SearchChange {
    readonly entity: string;
    readonly rowId: string;
    readonly kind: SearchChangeKind;
    readonly data?: Readonly<Record<string, unknown>>;
}
export interface SearchRevocationTarget {
    readonly kind: 'revocation' | 'erasure';
    readonly entity: string;
    readonly rowId?: string;
    readonly scopeId?: string;
}
export interface SearchRequest {
    readonly query: unknown;
    readonly entity?: string;
    readonly principal?: Principal;
    readonly scope?: string | Readonly<Record<string, unknown>>;
    readonly scopeId?: string;
    readonly limit?: number;
    readonly offset?: number;
    readonly signal?: AbortSignal;
}
export interface SearchMaterializeResult {
    readonly counts?: SearchPluginCounts;
}
export interface SearchPluginSearchResult {
    readonly hits: readonly unknown[];
    readonly truncated?: boolean;
}
export interface SearchSourceHandle {
    prepare(sql: string): {
        all(...params: unknown[]): Record<string, unknown>[];
        get(...params: unknown[]): Record<string, unknown> | undefined;
    };
}
export interface SearchRetryInfo {
    readonly message: string;
    readonly at: string;
    readonly attempt: number;
    readonly retryable: boolean;
}
export interface SearchPluginHealth {
    readonly id: string;
    readonly version: string;
    readonly generation: number;
    readonly fence: number;
    readonly state: SearchPluginState;
    readonly counts: SearchPluginCounts;
    readonly lastError: SearchRetryInfo | null;
}
export interface SearchPluginContext {
    readonly id: string;
    readonly version: string;
    readonly reader: SearchSourceReader;
    readonly index: SearchOwnedIndex;
    readonly generation: number;
    readonly fence: number;
    readonly state?: SearchPluginState;
}
export interface SearchOwnedIndex {
    readonly bound?: boolean;
    query(request: {
        readonly sql: string;
        readonly params?: readonly unknown[];
    }): readonly Record<string, unknown>[];
    write(request: {
        readonly expectedFence: number;
        readonly statements: readonly {
            readonly sql: string;
            readonly params?: readonly unknown[];
        }[];
    }): Promise<{
        readonly changes: number;
    }>;
    clear?(request: {
        readonly expectedFence: number;
        readonly table: string;
    }): Promise<{
        readonly changes: number;
    }>;
}
export interface SearchSourceReader {
    readonly plugin: string;
    readonly writeCapable: false;
    readonly interests: readonly SearchSourceInterest[];
    sources(): readonly string[];
    rows(entity: string, options?: {
        readonly ids?: readonly string[];
        readonly limit?: number;
        readonly afterId?: string;
        readonly order?: 'asc' | 'desc';
    }): readonly Record<string, unknown>[];
    row(entity: string, id: string): Record<string, unknown> | undefined;
    count?(entity: string): number;
}
export interface SearchLifecycleOutcome {
    readonly ok: boolean;
    readonly generation: number;
    readonly fence: number;
    readonly state: SearchPluginState;
    readonly counts: SearchPluginCounts;
    readonly lastError: SearchRetryInfo | null;
    readonly result: SearchMaterializeResult | null;
}
export interface SearchSearchOutcome {
    readonly ok: boolean;
    readonly generation: number;
    readonly fence: number;
    readonly state: SearchPluginState;
    readonly counts: SearchPluginCounts;
    readonly result: {
        readonly hits: readonly unknown[];
        readonly generation: number;
        readonly fence: number;
        readonly state: SearchPluginState;
        readonly truncated?: boolean;
    } | null;
    readonly lastError: SearchRetryInfo | null;
    readonly cancelled: boolean;
    readonly timedOut: boolean;
}
export interface SearchNotification {
    readonly invalidated: boolean;
    readonly stalenessKey: string | null;
}
export interface SearchPluginCensusEntry {
    readonly source: string;
    readonly sql: string;
}
export interface SearchPluginCensusObject extends SearchOwnedObject {
    readonly owner: string;
    readonly version: string;
}
export interface SearchPluginCensus {
    readonly entries: readonly SearchPluginCensusEntry[];
    readonly objects: readonly SearchPluginCensusObject[];
}
export interface SearchPlugin {
    readonly contractVersion: number;
    readonly id: string;
    readonly version: string;
    readonly ownedObjects: readonly SearchOwnedObject[];
    readonly sourceInterests: readonly SearchSourceInterest[];
    readonly generationIdentity?: string;
    stalenessKey(change: SearchChange): string | null;
    prepare(ctx: SearchPluginContext): void | Promise<void>;
    validate(ctx: SearchPluginContext): void | Promise<void>;
    reconcile(ctx: SearchPluginContext, changes: readonly SearchChange[]): SearchMaterializeResult | Promise<SearchMaterializeResult>;
    rebuild(ctx: SearchPluginContext): SearchMaterializeResult | Promise<SearchMaterializeResult>;
    revoke?(ctx: SearchPluginContext, target: SearchRevocationTarget): SearchMaterializeResult | Promise<SearchMaterializeResult>;
    search(ctx: SearchPluginContext, request: SearchRequest): SearchPluginSearchResult | Promise<SearchPluginSearchResult>;
    health?(ctx: SearchPluginContext): unknown;
}
export interface SearchPluginRegistryOptions {
    now?: () => string;
    searchTimeoutMs?: number;
}
export interface SearchPluginRegistry {
    readonly size: number;
    register(plugin: SearchPlugin): void;
    has(id: string): boolean;
    get(id: string): SearchPlugin | undefined;
    ids(): readonly string[];
    census(): SearchPluginCensus;
    stateOf(id: string): SearchPluginHealth;
    healthOf(id: string): SearchPluginHealth & {
        readonly plugin: unknown;
    };
    bindSource(handle: SearchSourceHandle | null): void;
    bindIndex(index: ((id: string) => SearchOwnedIndex) | null): void;
    ownedIndex(id: string): SearchOwnedIndex;
    sourceReader(id: string): SearchSourceReader;
    notifyChange(id: string, change: SearchChange): SearchNotification;
    prepare(id: string): Promise<SearchLifecycleOutcome>;
    validate(id: string): Promise<SearchLifecycleOutcome>;
    reconcile(id: string, changes: readonly SearchChange[]): Promise<SearchLifecycleOutcome>;
    rebuild(id: string): Promise<SearchLifecycleOutcome>;
    revoke(id: string, target: SearchRevocationTarget): Promise<SearchLifecycleOutcome>;
    search(id: string, request: SearchRequest): Promise<SearchSearchOutcome>;
    purgePlans(): readonly ProjectPurgePlan[];
}
export declare const SEARCH_STALENESS_LEDGER_TABLE = "_SearchStaleness";
export interface CompiledScope {
    readonly sql: string;
    readonly args: readonly unknown[];
}
export declare function createSearchSourceReader(handle: SearchSourceHandle | null, { plugin, interests }: {
    plugin: string;
    interests: readonly SearchSourceInterest[];
}): SearchSourceReader;
export declare function createSearchPluginRegistry(options?: SearchPluginRegistryOptions): SearchPluginRegistry;
export interface HybridPluginBranchRequest {
    readonly pluginId: string;
    readonly query: unknown;
    readonly weight?: number;
    readonly limit?: number;
}
export interface HybridPluginSearchRequest {
    readonly registry: SearchPluginRegistry;
    readonly principal: Principal;
    readonly fts: HybridPluginBranchRequest;
    readonly vector: HybridPluginBranchRequest;
    readonly scope?: string | Readonly<Record<string, unknown>>;
    readonly scopeId?: string;
    readonly k?: number;
    readonly limit?: number;
    readonly offset?: number;
    readonly page?: number;
    readonly pageSize?: number;
    readonly signal?: AbortSignal;
}
export interface HybridPluginSearchOutcome extends HybridSearchResult<Readonly<Record<string, unknown>>> {
    readonly cancelled: boolean;
    readonly timedOut: boolean;
    readonly truncated: boolean;
    readonly outcomes: {
        readonly fts: SearchSearchOutcome;
        readonly vector: SearchSearchOutcome;
    };
}
export declare function hybridSearch(request: HybridPluginSearchRequest): Promise<HybridPluginSearchOutcome>;
