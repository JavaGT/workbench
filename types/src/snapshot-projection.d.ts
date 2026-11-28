import type { DbHandle } from './driver.js';
import type { AuthorizationAdapter } from './authorization-adapter.js';
interface SnapshotFieldDescriptor {
    kind?: string;
    type?: string;
    target?: {
        name?: string;
    } | string | null;
    access?: unknown;
    [key: string]: unknown;
}
interface SnapshotEntity {
    name: string;
    fields: Record<string, SnapshotFieldDescriptor>;
    scopeFilter?(principal: unknown): {
        sql: string;
        params: Record<string, unknown>;
    };
    hydrate?(row: Record<string, unknown>, principal?: unknown): Record<string, unknown> | null | undefined;
}
type ResolveEntity = (name: string, declaration?: unknown) => unknown;
interface RequireRule {
    entity: SnapshotEntity;
    childRef: string;
    fk: string;
}
interface RelationSnapshotEntry {
    key: string;
    kind: 'one' | 'many' | 'keyed' | 'count';
    entity: SnapshotEntity;
    fk: string;
    inverse: boolean;
    selected: readonly string[] | null;
    nested: SnapshotBranch | null;
    order: {
        field: string;
        direction: string;
    } | null;
    require: RequireRule | null;
}
type SnapshotEntry = RelationSnapshotEntry | {
    key: string;
    kind: 'select';
    fields: readonly string[];
    entity?: undefined;
    nested?: undefined;
    fk?: undefined;
    inverse?: undefined;
    selected?: undefined;
    order?: undefined;
    require?: undefined;
} | {
    key: string;
    kind: 'user';
    fk: string;
    entity?: undefined;
    nested?: undefined;
    require?: undefined;
};
interface SnapshotBranch {
    entity: SnapshotEntity;
    entries: readonly SnapshotEntry[];
}
interface TombstoneRule {
    target: SnapshotEntity;
    entity: SnapshotEntity;
    entityId: string;
    scopeId: string | null;
    scopeTarget: SnapshotEntity | null;
    targetScopeId: string | null;
    terminalScope: SnapshotEntity | null;
    kind: string;
    state: string;
    kindValue: string;
    hidden: readonly string[];
}
export interface SnapshotDeclaration {
    anchor: SnapshotEntity;
    output: SnapshotBranch;
    tombstone: TombstoneRule | null;
    tombstones: readonly TombstoneRule[];
}
export declare function compileSnapshots(declarations: unknown, resolveEntity: ResolveEntity, db?: DbHandle | null): Map<string, SnapshotDeclaration>;
interface SnapshotOrder {
    field: string;
    direction: string;
}
export declare function readRows(db: DbHandle, entity: SnapshotEntity, principal: unknown, fk: string, value: unknown, inverse: boolean, order: SnapshotOrder | null, tombstones: readonly TombstoneRule[] | null | undefined): Record<string, unknown>[];
/**
 * #157 targeted branch capture: the same scope-filtered, tombstone-aware,
 * deterministically ordered read as readRows, restricted to explicit row ids —
 * the smallest possible affected-member set. Never reads rows outside the ids.
 */
export declare function readRowsByIds(db: DbHandle, entity: SnapshotEntity, principal: unknown, ids: readonly string[], order: SnapshotOrder | null, tombstones: readonly TombstoneRule[] | null | undefined): Record<string, unknown>[];
export declare function readUser(db: DbHandle, id: unknown, tombstones: readonly TombstoneRule[] | null | undefined): Record<string, unknown> | null;
interface SnapshotNode {
    raw: Record<string, unknown>;
    required?: RequireNode | false | null;
    children: Map<SnapshotEntry, SnapshotNode[]>;
    /**
     * #157 targeted branch capture: true when the recipient's visibility ledger
     * PROVES this exact fragment was delivered before the current journal slice,
     * and nothing in the slice could flip its admission (grant/membership
     * changes force declaration-wide invalidation upstream, so a non-invalidating
     * slice cannot move the grant graph). authorizeSnapshot then skips the
     * per-row admit call but STILL hydrates — projected values must remain
     * byte-identical to a fresh snapshot. Absent on every full-snapshot path.
     */
    ledgerAdmitted?: boolean;
}
interface RequireNode {
    entity: SnapshotEntity;
    raw: Record<string, unknown>;
    children: Map<SnapshotEntry, SnapshotNode[]>;
    /** Same ledger-proven-admission shortcut as SnapshotNode (#157). */
    ledgerAdmitted?: boolean;
}
export declare function captureSnapshot({ db, principal, anchor, id, output, tombstones }: {
    db: DbHandle;
    principal: unknown;
    anchor: SnapshotEntity;
    id: string;
    output: SnapshotBranch;
    tombstones?: readonly TombstoneRule[] | null;
}): SnapshotNode | null;
type SnapshotMayVerb = (entity: unknown, verb: string, row: unknown, principal: unknown) => Promise<boolean>;
export declare function authorizeSnapshot({ principal, anchor, candidate, mayVerb, authorization }: {
    principal: unknown;
    anchor: SnapshotEntity;
    candidate: SnapshotNode;
    mayVerb: SnapshotMayVerb;
    authorization?: AuthorizationAdapter | null;
}): Promise<{
    anchorAllowed: boolean;
    authorized: WeakMap<SnapshotNode, Record<string, unknown>>;
}>;
export declare function projectSnapshot({ anchor, candidate, output, authorized }: {
    anchor: SnapshotEntity;
    candidate: SnapshotNode;
    output: SnapshotBranch;
    authorized: WeakMap<SnapshotNode, Record<string, unknown>>;
}): Record<string, unknown> | null;
export {};
