import { type DbHandle } from './driver.js';
import type { AnchorPatchPlan } from './composite-patch-plan.js';
export declare function compositeChangeTableDDL(): string;
export declare function compositeChangeCursorTableDDL(): string;
export declare function compositeChangeIndexDDL(): string;
export declare function compositeJournalDDL(): string[];
export type CompositeChangeReason = 'create' | 'update' | 'remove' | 'reparent' | 'order' | 'tombstone' | 'invalidate';
export interface CompositeAffected {
    /** Compiler-assigned stable branch identity ('anchor' or a dot-joined relation path). */
    readonly branch: string;
    readonly entity: string;
    readonly id: string;
    readonly reason: CompositeChangeReason;
}
export interface CompositeChangeInput {
    readonly scope: string;
    readonly declaration: string;
    readonly actionId: string;
    readonly eventRefs: readonly {
        readonly scope: string;
        readonly seq: number;
    }[];
    readonly affected: readonly CompositeAffected[];
    /** true: the affected scopes cannot be proven — receivers must fully resync. */
    readonly invalidating?: boolean;
}
export interface StoredCompositeChange {
    readonly scope: string;
    readonly seq: number;
    readonly declaration: string;
    readonly actionId: string;
    readonly eventRefs: readonly {
        readonly scope: string;
        readonly seq: number;
    }[];
    readonly affected: readonly CompositeAffected[];
    readonly invalidating: boolean;
}
interface RowEvidence {
    /** Pre-image rows by entity name and row id, captured in-txn before projection. */
    readonly before: ReadonlyMap<string, ReadonlyMap<string, Record<string, unknown>>>;
    /** Post-image rows by entity name and row id, read in-txn after projection. */
    readonly after: ReadonlyMap<string, ReadonlyMap<string, Record<string, unknown>>>;
}
export interface DeclaredRoutingFact {
    readonly declaration?: string;
    readonly branch?: string;
    readonly entity?: string;
    readonly id?: string;
    readonly scope?: string;
    readonly reason?: 'create' | 'update' | 'remove' | 'reparent' | 'order';
    readonly invalidating?: boolean;
}
interface RouterEvent {
    readonly type: string;
    readonly scope: string;
    readonly seq: number;
    readonly actionId: string;
    readonly data?: Record<string, unknown>;
    /** Declared (entity,id) routing facts from the action's private fact seam. */
    readonly declaredRoutingFacts?: readonly DeclaredRoutingFact[];
    /** true when the changed entity is a declared authorization dependency. */
    readonly authorizationSensitive?: boolean;
}
/**
 * Route one finalized committed event into per-composite-scope change entries,
 * using the compiled plan and in-transaction before/after evidence only.
 *
 * Invalidate-by-default (#122 cross-exam 1): an event whose type cannot be
 * classified, or whose scope handle cannot be parsed, produces a
 * declaration-wide invalidating entry for every declared composite on that
 * scope's entity — NEVER silence. The only silent outcome is an event whose
 * entity provably appears nowhere (scope entity unknown to ALL declarations),
 * which cannot affect any subscriber of any declaration.
 */
export declare function routeCompositeEvent(db: DbHandle, plans: ReadonlyMap<string, AnchorPatchPlan>, event: RouterEvent, evidence: RowEvidence): CompositeChangeInput[];
/**
 * Record composite change entries inside the caller's open transaction,
 * immediately after the action's events are appended. Atomic with _Log and
 * _ActionReceipt: the per-scope counter bump and every entry commit together
 * or not at all (design §3).
 */
export declare function recordCompositeChanges(db: DbHandle, inputs: readonly CompositeChangeInput[], committedAt: string): void;
/**
 * Retained composite changes for one scope with seq > after, ordered by seq.
 * At most `limit` rows are returned — a result of exactly `limit` rows means
 * the caller must treat the slice as OVERFLOWING and fall back to a snapshot
 * rather than materialize an unbounded replay (cross-exam 7). Catch-up replays
 * THESE rows, never raw _Log rows (design §10).
 */
export declare function readCompositeChangesSince(db: DbHandle, scope: string, after: number, limit?: number): StoredCompositeChange[];
/**
 * Declaration-wide invalidating entries (stored under scope '') affecting the
 * given declaration above `after`. These apply to EVERY composite scope of the
 * declaration — per-scope catch-up must merge them into its slice.
 */
export declare function readDeclarationWideChangesSince(db: DbHandle, declaration: string, after: number): StoredCompositeChange[];
/** Oldest retained composite seq for a scope, or null when none exist. */
export declare function minCompositeSeq(db: DbHandle, scope: string): number | null;
/** Current declaration-wide sequence (global wide-invalidation counter). */
export declare function currentDeclarationWideSeq(db: DbHandle): number;
/** Current composite sequence for a scope (the `composite` cursor component). */
export declare function currentCompositeSeq(db: DbHandle, scope: string): number;
/**
 * Journal retention follows _Log retention exactly: receipts may reference
 * either journal, so both must fall back to snapshot recovery together
 * (design §14, Retention).
 */
export declare function pruneCompositeChanges(db: DbHandle, cutoffIso: string): void;
export {};
