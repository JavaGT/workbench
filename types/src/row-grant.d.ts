import type { CheckFnFunc } from './check.js';
import type { Capability } from './grant.js';
interface AuthzWalk {
    readonly mayRowVisiting: Set<string>;
    readonly rowCapsVisiting: Set<string>;
    readonly ancestorRows: Map<string, unknown>;
    readonly contributesVisiting: Set<string>;
    readonly contributesMemo: Map<string, boolean>;
    /** Once ANY guard sees a revisit, the whole walk denies — fail closed. */
    cycleDetected: boolean;
}
interface CheckEntry {
    run?: (ctx: {
        entity: unknown;
        principal: unknown;
        runtime: unknown;
    }) => unknown;
    harvest?: unknown;
}
interface InheritDirective {
    readonly inherit: unknown;
    readonly via: string;
    readonly childCan?: unknown;
}
export interface EntityRecord {
    name: string;
    grant?: unknown;
    registry?: Record<string, CheckEntry>;
    fields?: Record<string, {
        access?: unknown;
    }>;
    runtime?: unknown;
}
export interface CapabilityDecision {
    granted: boolean;
    capabilities: readonly Capability[];
}
interface RowDecision extends CapabilityDecision {
    is: Record<string, CheckFnFunc>;
}
export declare function protectingAnnotationCapabilities(entityRecord: EntityRecord, row: unknown, annotation: unknown, access: unknown, principal: unknown): Promise<CapabilityDecision>;
export declare function rowCapabilities(entityRecord: EntityRecord, row: unknown, principal: unknown, walk?: AuthzWalk): Promise<RowDecision>;
export declare const VERB_CAPABILITY: Readonly<Record<string, Capability>>;
export declare function hasOwnCanGrant(entityRecord: EntityRecord): boolean;
export declare function inheritedGrant(entityRecord: EntityRecord): InheritDirective | null;
export declare function mayVerb(entityRecord: EntityRecord, verb: string, row: unknown, principal: unknown): Promise<boolean>;
type MayVerbFn = (entityRecord: EntityRecord, verb: string, row: unknown, principal: unknown) => Promise<boolean>;
export declare function mayRow(entityRecord: EntityRecord, verb: string, row: unknown, principal: unknown, authz?: MayVerbFn, walk?: AuthzWalk): Promise<boolean>;
export declare function fieldCapabilities(entityRecord: EntityRecord, fieldName: string, row: unknown, principal: unknown): Promise<CapabilityDecision>;
export declare function mayFieldOp(entityRecord: EntityRecord, fieldName: string, capability: Capability, row: unknown, principal: unknown): Promise<boolean>;
export type AdmitRowRequest = {
    kind: 'verb';
    entity: EntityRecord;
    row: unknown;
    principal: unknown;
    verb: string;
} | {
    kind: 'fieldOp';
    entity: EntityRecord;
    row: unknown;
    principal: unknown;
    fieldName: string;
    capability: Capability;
};
export declare function admitRow(request: AdmitRowRequest): Promise<boolean>;
export {};
