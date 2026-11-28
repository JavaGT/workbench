import type { DbHandle } from './driver.js';
import { type SearchPlugin, type SearchPluginContext, type SearchPluginHealth, type SearchPluginRegistry, type SearchPluginState, type SearchSourceReader } from './search-plugin.js';
import type { SearchStalenessBridge } from './search-staleness.js';
export declare const SEARCH_RECONCILE_DEFAULT_BATCH_SIZE = 32;
export interface SearchEntityCensus {
    readonly count: number;
    readonly digest: string | null;
}
export type SearchCensus = Readonly<Record<string, SearchEntityCensus>>;
export interface SearchShadowCapabilities {
    beginShadow(ctx: SearchPluginContext): void | Promise<void>;
    indexCensus(ctx: SearchPluginContext): SearchCensus;
    commitShadow(ctx: SearchPluginContext): void | Promise<void>;
    rollbackShadow(ctx: SearchPluginContext): void | Promise<void>;
    abortShadow(ctx: SearchPluginContext): void | Promise<void>;
    sourceCensus?(ctx: SearchPluginContext): SearchCensus;
}
export type SearchShadowPlugin = SearchPlugin & SearchShadowCapabilities;
export declare function hasShadowCapabilities(plugin: SearchPlugin): plugin is SearchShadowPlugin;
export interface SearchParityComparison {
    readonly entity: string;
    readonly sourceCount: number;
    readonly indexCount: number;
    readonly countsMatch: boolean;
    readonly digestMatch: boolean | null;
}
export interface SearchParityReport {
    readonly pluginId: string;
    readonly generation: number;
    readonly fence: number;
    readonly state: SearchPluginState;
    readonly at: string;
    readonly source: SearchCensus;
    readonly index: SearchCensus;
    readonly comparisons: readonly SearchParityComparison[];
    readonly matches: boolean;
}
export interface SearchReconcileFailure {
    readonly sourceResource: string;
    readonly sourceKey: string;
    readonly pluginId: string;
    readonly error: string;
}
export interface SearchReconcileBatchSummary {
    readonly processed: number;
    readonly reconciled: number;
    readonly rebuilt: number;
    readonly retained: number;
    readonly remaining: number;
    readonly failures: readonly SearchReconcileFailure[];
}
export interface SearchShadowRebuildOutcome {
    readonly ok: boolean;
    readonly pluginId: string;
    readonly activated: boolean;
    readonly retired: boolean;
    readonly retryable: boolean;
    readonly fenceAtStart: number;
    readonly generation: number;
    readonly fence: number;
    readonly state: SearchPluginState;
    readonly parity: SearchParityReport | null;
    readonly lastError: string | null;
}
export interface SearchReconcileOptions {
    readonly registry: SearchPluginRegistry;
    readonly staleness: SearchStalenessBridge;
    readonly db?: DbHandle | null;
    readonly writeQueue: {
        run<T>(fn: () => Promise<T> | T): Promise<T>;
    };
    readonly now?: () => string;
    readonly batchSize?: number;
}
export interface SearchReconcileEngine {
    readonly batchSize: number;
    engage(handle: DbHandle | null): void;
    bindWriteQueue(queue: {
        run<T>(fn: () => Promise<T> | T): Promise<T>;
    }): void;
    canShadow(id: string): boolean;
    reconcileBatches(options?: {
        readonly batchSize?: number;
    }): Promise<SearchReconcileBatchSummary>;
    rebuildShadow(id: string): Promise<SearchShadowRebuildOutcome>;
    parity(id: string): SearchParityReport;
    healthOf(id: string): SearchPluginHealth & {
        readonly parity: SearchParityReport | null;
    };
}
export declare function censusOfRows(rows: readonly Record<string, unknown>[]): SearchEntityCensus;
export declare function computeSourceCensus(reader: SearchSourceReader): SearchCensus;
export declare function censusEqual(a: SearchCensus, b: SearchCensus): boolean;
export declare function createSearchReconcileEngine(options: SearchReconcileOptions): SearchReconcileEngine;
