import { type DbHandle } from './driver.js';
import { type SearchChangeKind, type SearchPluginRegistry } from './search-plugin.js';
import type { Principal } from './principal.js';
import { type RevocationResourceScope } from './live-fanout.js';
export type SearchStalenessKind = 'source-change' | 'revocation' | 'erasure';
export declare const SEARCH_STALENESS_PRIORITY_ORDINARY = 0;
export declare const SEARCH_STALENESS_PRIORITY_HIGH = 1;
export type SearchStalenessPriority = 'ordinary' | 'high';
export interface SearchSourceChangeInput {
    readonly entity: string;
    readonly rowId: string;
    readonly kind: SearchChangeKind;
    readonly data?: Readonly<Record<string, unknown>>;
    readonly committedAt: string;
    readonly tier?: 'history' | 'live';
    readonly priority?: SearchStalenessPriority;
    readonly erasure?: boolean;
}
export interface SearchStalenessNotice {
    readonly recorded: boolean;
    readonly priority: SearchStalenessPriority;
    readonly affected: number;
}
export interface SearchStalenessAffected {
    readonly pluginId: string;
    readonly stalenessKey: string;
}
export interface SearchStalenessRecord {
    readonly sourceResource: string;
    readonly sourceKey: string;
    readonly kind: SearchStalenessKind;
    readonly priority: number;
    readonly affected: readonly SearchStalenessAffected[];
    readonly tier: 'history' | 'live' | null;
    readonly changedAt: string;
    readonly committedAt: string;
}
export interface SearchDrainSummary {
    readonly processed: number;
    readonly reconciled: number;
    readonly rebuilt: number;
    readonly retained: number;
    readonly failures: readonly {
        readonly sourceResource: string;
        readonly sourceKey: string;
        readonly pluginId: string;
        readonly error: string;
    }[];
}
export interface SearchStalenessTrigger {
    readonly pluginId: string;
    readonly version: string;
    readonly name: string;
    readonly ddl: readonly string[];
}
export interface SearchStalenessBridge {
    readonly tableName: string;
    engage(db: DbHandle): void;
    bindWriteQueue(writeQueue: {
        run<T>(fn: () => Promise<T> | T): Promise<T>;
    } | null): void;
    pending(): readonly SearchStalenessRecord[];
    pendingPage(limit: number): readonly SearchStalenessRecord[];
    pendingCount(): number;
    notifySourceChange(input: SearchSourceChangeInput): SearchStalenessNotice;
    onRevocation(principal: Principal, resourceScope: RevocationResourceScope): void;
    drain(): Promise<SearchDrainSummary>;
    triggerCensus(): readonly SearchStalenessTrigger[];
    stalenessDdl(): string;
}
export interface SearchStalenessBridgeOptions {
    readonly registry: SearchPluginRegistry;
    readonly now?: () => string;
    readonly tableName?: string;
    readonly writeQueue?: {
        run<T>(fn: () => Promise<T> | T): Promise<T>;
    } | null;
}
export declare const SEARCH_STALENESS_CURSOR = "search.staleness";
export declare function searchStalenessDdl(tableName?: string): string;
export declare function createSearchStalenessBridge(options: SearchStalenessBridgeOptions): SearchStalenessBridge;
export declare function createSearchStalenessConsumer(bridge: Pick<SearchStalenessBridge, 'notifySourceChange'>): (events: readonly unknown[], context?: {
    db?: DbHandle;
}) => Promise<void>;
export declare function reconcileSearchStaleness(db: DbHandle, bridge: Pick<SearchStalenessBridge, 'notifySourceChange'>): Promise<{
    recorded: number;
    blocked: number;
}>;
