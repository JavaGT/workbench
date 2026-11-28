import type { CompositeCursorV1 } from './composite-patch-envelope.js';
export interface LedgerEntry {
    readonly token: string;
    readonly holderKey: string;
    readonly scope: string;
    /** Declaration-version hash the projected state was produced against. */
    readonly planVersion: string;
    readonly cursor: CompositeCursorV1;
    /** Proven-received fragments: branchId -> entity -> Set<id>. */
    readonly visible: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>;
    /**
     * Proven keyed-ancestor addresses (#157): compositeFragmentAddressKey ->
     * keyed member ids above the fragment's own relation. Lets a later removal
     * under a keyed ancestor patch exactly instead of falling back to a full
     * snapshot. Empty for legacy entries; absence degrades to the old
     * fail-closed behavior, never to a guessed path.
     */
    readonly addresses?: ReadonlyMap<string, readonly string[]>;
}
export interface ProjectionLedger {
    /**
     * Register a freshly projected state (bootstrap or accepted patch) and mint
     * its opaque token. Each registration appends to the holder's retained
     * predecessor chain; older entries stay resolvable until the chain bound,
     * TTL, or global capacity evicts them.
     */
    register(input: {
        principal: unknown;
        scope: string;
        planVersion: string;
        cursor: CompositeCursorV1;
        visible: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>;
        /** Keyed-ancestor addresses of the projected fragments (#157). */
        addresses?: ReadonlyMap<string, readonly string[]>;
    }): {
        projectionToken: string;
    };
    /**
     * Resolve a presented token. Returns the entry only when it exists, is
     * unexpired, and matches principal/scope/planVersion/cursor exactly.
     */
    resolve(input: {
        token: string;
        principal: unknown;
        scope: string;
        planVersion: string;
        cursor: CompositeCursorV1;
    }): LedgerEntry | null;
    clear(): void;
    size(): number;
}
interface LedgerOptions {
    /** Global insertion-order capacity across all holders. */
    maxEntries?: number;
    ttlMs?: number;
    /** Retained predecessor entries per (principal, scope, planVersion). */
    chainLength?: number;
    now?: () => number;
}
export declare function createProjectionLedger({ maxEntries, ttlMs, chainLength, now }?: LedgerOptions): ProjectionLedger;
export {};
