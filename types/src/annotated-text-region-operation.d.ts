import { type RegionPlan } from './annotated-text-region-plan.js';
import type { RegionEditDescriptor } from './annotated-text-region-descriptor.js';
import type { DeleteFact } from './annotated-text-delete-history.js';
export interface AnnotatedTextRegionBuildInput {
    readonly id: string;
    readonly from: number;
    readonly to: number;
    readonly replacement: string;
    readonly transitions: readonly unknown[];
    /** Optional immutable wording check used by server-side review commits. */
    readonly expectedText?: string;
}
export interface AnnotatedTextOperationRegion {
    (descriptor: unknown): RegionEditDescriptor;
    readonly build: (db: DbHandle, input: AnnotatedTextRegionBuildInput) => RegionEditDescriptor;
}
export interface AnnotatedTextOperationHandle {
    readonly __brand: 'annotatedTextOperation';
    readonly entity: string;
    readonly field: string;
    /**
     * Bind a raw region descriptor to this declared operation. Validation of the
     * descriptor grammar happens here (browser-safe); the transaction-bound
     * planner re-validates identity/digest staleness against live state later.
     */
    readonly region: AnnotatedTextOperationRegion;
}
interface Statement {
    run(...args: unknown[]): {
        changes: number;
    };
    get(...args: unknown[]): any;
    all(...args: unknown[]): any[];
}
interface DbHandle {
    prepare(sql: string): Statement;
    exec(sql: string): unknown;
}
export interface AdmittedRegionPlan {
    readonly plan: RegionPlan;
    readonly envelope: Readonly<Record<string, unknown>>;
    /**
     * Single-use admission capability for the pipeline-copied append (Finding 3
     * round 2). Opaque nonce minted by constructV16RegionEvent; consumed
     * exactly once by committed-log and bound to canonical bytes + document.
     */
    readonly v16Capability: {
        nonce: string;
    };
    readonly contribution: DeleteFact | null;
    readonly entity: string;
    readonly field: string;
    readonly documentId: string;
    readonly owningScope: string;
}
export interface CompiledRegionFieldPolicy {
    readonly entity: string;
    readonly field: string;
    readonly handle: AnnotatedTextOperationHandle;
    /**
     * Transaction-bound admission + planning. Runs ONLY inside the coordinated
     * write transaction owned by the dispatch's `app.db`. Re-reads the canonical
     * family, affected closure, owning row/scope, and field grant; rejects a
     * descriptor bound to a foreign DB handle / coordinator identity.
     */
    readonly admitAndPlan: (dbInTxn: DbHandle, descriptor: unknown, principal: {
        type?: string;
        id?: string;
    }, owners: {
        scope: string;
        actionId?: string;
    }) => Promise<AdmittedRegionPlan>;
}
/**
 * Declare a closed annotated-text composition capability bound to one
 * entity/field handle. `Entity` carries the compiled `fields`; `field` is the
 * annotatedText field handle. Returns an inert handle used in a registered
 * action's `operations` declaration.
 */
export declare function annotatedTextOperation<E extends {
    name: string;
    fields?: Record<string, any>;
}>(Entity: E, field: {
    fieldName: string;
}): AnnotatedTextOperationHandle;
/**
 * Compile a declared `annotatedTextOperation` handle into a transaction-bound
 * field policy at application assembly. Rejects a handle bound to an unknown
 * entity/field and binds the admission to the app's DB identity.
 */
export declare function compileRegionFieldPolicy(handle: AnnotatedTextOperationHandle, entities: ReadonlyMap<string, any>, appDb: unknown): CompiledRegionFieldPolicy;
export {};
