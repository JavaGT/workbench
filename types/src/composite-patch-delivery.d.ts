import type { ScopeHandle } from './scope-handle.js';
import type { AnchorPatchPlan } from './composite-patch-plan.js';
import type { CompositeCursorV1, CompositePatchEnvelopeV1 } from './composite-patch-envelope.js';
import type { ProjectionLedger } from './projection-token.js';
import type { DbHandle } from './driver.js';
import type { Principal } from './principal.js';
/** The unadvertised capability string servers accept during rollout step 1. */
export declare const SNAPSHOT_PATCH_CAPABILITY = "snapshot-patch/v1";
export interface CompositePatchDeliveryOptions {
    db: DbHandle;
    /** Compiled composite declarations (name -> declaration), as live-delivery-public holds them. */
    composites: ReadonlyMap<string, unknown>;
    mayVerb: unknown;
    authorization: unknown;
    includeActionId: boolean;
}
export interface PatchBootstrapResult {
    kind: 'snapshot' | 'revoked' | 'retry';
    snapshot?: unknown;
    cursor?: CompositeCursorV1 | number | Readonly<{
        anchor: number;
        aggregate: number;
    }>;
    projectionToken?: string;
    protocol?: typeof SNAPSHOT_PATCH_CAPABILITY;
    reason?: string;
}
export declare function parseRequestedCapabilities(capabilities: unknown): {
    patchCapable: boolean;
};
export declare function createCompositePatchDelivery({ db, composites, mayVerb, authorization, includeActionId }: CompositePatchDeliveryOptions): CompositePatchDelivery | null;
export declare class CompositePatchDelivery {
    private readonly db;
    private readonly composites;
    private readonly plans;
    private readonly ledger;
    private readonly mayVerb;
    private readonly authorization;
    private readonly includeActionId;
    private readonly maxCatchupChanges;
    /** Consecutive fallback outcomes — reset on any successful projection. */
    private fallbackStreak;
    private backpressureWarned;
    /** Declaration-wide invalidation watermark captured for each minted token (#282). */
    private readonly wideSeqByToken;
    constructor(db: DbHandle, composites: ReadonlyMap<string, unknown>, plans: ReadonlyMap<string, AnchorPatchPlan>, ledger: ProjectionLedger, mayVerb: unknown, authorization: unknown, includeActionId: boolean, maxCatchupChanges?: number);
    private recordWideSeq;
    planFor(scopeHandle: ScopeHandle): AnchorPatchPlan | null;
    /**
     * Bootstrap for a patch-capable recipient: run the host's ordinary snapshot
     * result through the SAME capture/authorize/project seam (the caller supplies
     * its already-authorized snapshot value), then register the visibility
     * ledger and mint the first token.
     */
    bootstrapFromSnapshot({ principal, scope, snapshotValue, anchorCursor }: {
        principal: Principal;
        scope: string;
        /** The authorized+projected snapshot object the ordinary path produced. */
        snapshotValue: Record<string, unknown>;
        /** The owning scope's _Cursor fence the snapshot was captured at. */
        anchorCursor: number;
    }): Promise<PatchBootstrapResult>;
    /**
     * Catch-up for a patch-capable recipient: validate token + cursor, replay
     * the journal slice into ONE coalesced patch envelope, rotate the token.
     *
     * Bounded (cross-exam 7): reads at most `maxChanges` journal rows; overflow
     * falls back to a snapshot rather than materializing an unbounded slice.
     * Retry-symmetric (cross-exam 8): the projector's stable-fence check is
     * retried up to `attempts` times — the same bounded discipline
     * aggregateSnapshot uses — before any fallback.
     */
    catchupWithPatches(input: {
        principal: Principal;
        scope: string;
        after: CompositeCursorV1;
        projectionToken: string;
    }): Promise<{
        kind: 'catchup';
        envelopes: CompositePatchEnvelopeV1[];
        cursor: CompositeCursorV1;
    } | {
        kind: 'snapshot-fallback';
        reason: string;
    } | {
        kind: 'revoked';
    }>;
    close(): void;
}
