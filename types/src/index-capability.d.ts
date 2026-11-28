import { type DbHandle } from './driver.js';
import type { CensusEntry } from './schema-census.js';
import type { SearchOwnedIndex } from './search-plugin.js';
export interface SearchIndexStatement {
    readonly sql: string;
    readonly params?: readonly unknown[];
}
export interface SearchIndexAuthorizerHandle extends DbHandle {
    setAuthorizer(callback: ((actionCode: number, arg1: string | null, arg2: string | null, dbName: string | null, triggerOrView: string | null) => number) | null): void;
    enableLoadExtension?(allow: boolean): void;
}
export interface SearchOwnedIndexCapabilityOptions {
    readonly db: SearchIndexAuthorizerHandle;
    readonly census: ReadonlyMap<string, CensusEntry>;
    readonly writeCoordinator: {
        run<T>(fn: () => T | Promise<T>): Promise<T>;
    };
    readonly fenceOf: (pluginId: string) => number;
    readonly maxStatements?: number;
    readonly maxRows?: number;
}
export declare function createSearchOwnedIndexCapability(options: SearchOwnedIndexCapabilityOptions): (pluginId: string) => SearchOwnedIndex;
