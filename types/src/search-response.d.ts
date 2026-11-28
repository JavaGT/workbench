import type { SearchPluginState } from './search-plugin.js';
export type SearchStaleness = 'fresh' | 'stale' | 'rebuilding';
export declare function searchStalenessOf(state: SearchPluginState): SearchStaleness;
export declare const SEARCH_MAX_RESULTS_CAP = 1000;
export declare const SEARCH_MAX_PAGE_SIZE = 100;
export declare const SEARCH_DEFAULT_LIMIT = 50;
export declare const SEARCH_MAX_WINDOW = 10000;
export declare const MAX_SEARCH_WINDOW = 10000;
export declare const SEARCH_DEFAULT_PAGE_SIZE = 25;
export declare const SEARCH_DEFAULT_TIMEOUT_MS = 5000;
export declare function boundSearchLimit(requested: number | null | undefined, fallback?: number, cap?: number): number;
export interface SearchPageRequest {
    readonly page?: number;
    readonly pageSize?: number;
    readonly limit?: number;
    readonly offset?: number;
}
export declare class SearchWindowValidationError extends RangeError {
    readonly name = "SearchWindowValidationError";
    readonly offset: number;
    readonly limit: number;
    constructor(offset: number, limit: number);
}
export declare function searchPageWindow(request: SearchPageRequest): {
    readonly offset: number;
    readonly limit: number;
};
export type SearchRank = number | string | null | undefined;
export type SearchOrder = 'asc' | 'desc';
export declare function compareSearchRanks(a: SearchRank, b: SearchRank, order?: SearchOrder): number;
export declare function compareSearchKeys(a: string, b: string): number;
export interface SearchTieBreakOptions<THit> {
    readonly rankOf: (hit: THit) => SearchRank;
    readonly keyOf: (hit: THit) => string;
    readonly order?: SearchOrder;
}
export declare function tieBreakSearchHits<THit>(hits: readonly THit[], options: SearchTieBreakOptions<THit>): THit[];
export declare class SearchCancelledError extends Error {
    readonly name = "SearchCancelledError";
    constructor(message?: string);
}
export declare class SearchTimeoutError extends Error {
    readonly name = "SearchTimeoutError";
    constructor(message?: string);
}
export declare class SearchDuplicateKeyError extends Error {
    readonly name = "SearchDuplicateKeyError";
    constructor(message?: string);
}
export type SearchDeadlineOutcome<T> = {
    readonly kind: 'completed';
    readonly value: T;
} | {
    readonly kind: 'cancelled';
} | {
    readonly kind: 'timed-out';
};
export interface SearchDeadlineOptions {
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
}
export declare function searchWithDeadline<T>(run: (signal: AbortSignal) => T | Promise<T>, options?: SearchDeadlineOptions): Promise<SearchDeadlineOutcome<T>>;
export interface SearchResultStamp {
    readonly pluginId: string;
    readonly generation: number;
    readonly staleness: SearchStaleness;
}
export interface SearchResultHit<THit> extends SearchResultStamp {
    readonly key: string;
    readonly rank: SearchRank;
    readonly hit: THit;
    readonly excerpt?: string;
}
export type SearchResponseError = 'denied' | 'policy-error' | 'not-found' | 'error';
export interface SearchResponse<THit> {
    readonly ok: boolean;
    readonly pluginId: string;
    readonly generation: number;
    readonly staleness: SearchStaleness;
    readonly hits: readonly SearchResultHit<THit>[];
    readonly omitted: number;
    readonly cancelled: boolean;
    readonly timedOut: boolean;
    readonly error: SearchResponseError | null;
}
export interface SearchResponseBuild<THit> {
    readonly pluginId: string;
    readonly generation: number;
    readonly staleness: SearchStaleness;
    readonly hits?: readonly {
        readonly key: string;
        readonly rank: SearchRank;
        readonly hit: THit;
        readonly excerpt?: string;
    }[];
    readonly omitted?: number;
    readonly cancelled?: boolean;
    readonly timedOut?: boolean;
    readonly error?: SearchResponseError | null;
    readonly order?: SearchOrder;
}
export declare function buildSearchResponse<THit>(input: SearchResponseBuild<THit>): SearchResponse<THit>;
export declare const HYBRID_SEARCH_DEFAULT_RRF_K = 60;
export interface HybridSearchSourceInput<THit = Readonly<Record<string, unknown>>> {
    readonly pluginId: string;
    readonly hits: readonly THit[];
    readonly keyOf?: (hit: THit) => string;
    readonly weight?: number;
    readonly generation?: number;
    readonly staleness?: SearchStaleness;
}
export interface HybridSearchOptions extends SearchPageRequest {
    readonly k?: number;
}
export interface HybridSearchSourceContribution {
    readonly rank: number;
    readonly contribution: number;
}
export interface HybridSearchHit<THit = Readonly<Record<string, unknown>>> {
    readonly key: string;
    readonly score: number;
    readonly hit: THit;
    readonly excerpt?: string;
    readonly excerptField?: string;
    readonly sources: Readonly<Record<string, HybridSearchSourceContribution>>;
}
export interface HybridSearchResult<THit = Readonly<Record<string, unknown>>> {
    readonly ok: boolean;
    readonly hits: readonly HybridSearchHit<THit>[];
    readonly totalCandidates: number;
    readonly staleness: SearchStaleness;
    readonly k: number;
}
export declare function composeHybridSearch<THit = Readonly<Record<string, unknown>>>(sources: readonly HybridSearchSourceInput<THit>[], options?: HybridSearchOptions): HybridSearchResult<THit>;
