import type { PrincipalSnapshotPrincipalId, ProjectionSource, ReservedDeclarationSlot, RowRequirement } from './root-parity-2.js';
import type { AnnotatedTextMeasurement, AnnotatedTextStructuralEndpoint } from './annotated-text-entry.js';
import type { AnnotatedTextAnnotation, CensusObjectKind, CensusOwnerKind, MigrationLedgerEntry, PrincipalSnapshotMany, PrincipalSnapshotObject, ProjectionSourceField, ScopeClause, ScopePredicate } from './root-field-contracts.js';
import type { AnyWorkbenchEntity, CommittedEvent, FailureOutcome, Principal, PrincipalType } from './core-contracts.js';
import type { ApplicationHttpCrudVerb, BoundWorkbenchEntity, Capability, EntityIndexDeclaration, EntityRouteBuilder, Gate, WorkbenchEntity } from './entity-contracts.js';
import type { ClaimedPostCommitEffect } from './root-app-contracts.js';
import type { AtomicOperationContext } from '../src/atomic-operations.js';
import type { EntityTier, HistoryVerbMode } from '../src/live-tier.js';
import type { OperationCategory } from '../src/operation.js';
import type { PrincipalSnapshotAccessTrigger } from '../src/principal-snapshot-delivery.js';
export declare const ATOMIC_OPERATION_KINDS: readonly ['setAdd', 'setRemove', 'increment', 'claim', 'acknowledge', 'toggleTo'];
export interface ActionAdmitInput {
    readonly category: 'action';
    readonly principal: Principal;
    readonly requirements: readonly RowRequirement[];
    readonly operation?: OperationCategory | string;
    readonly resourceId?: string | null;
}
export interface AnnotatedTextDocument {
    readonly kind: 'workbench.annotatedText.recipient';
    readonly version: 1 | 2;
    readonly text: string;
    readonly ranges: readonly AnnotatedTextRecipientRange[];
    readonly annotations: readonly AnnotatedTextAnnotation[];
    readonly orphans?: readonly {
        readonly id: string;
        readonly family: string;
        readonly fields: Readonly<Record<string, unknown>>;
        readonly savedQuote: string;
        readonly owner?: string;
    }[];
    readonly measurements?: readonly AnnotatedTextMeasurement[];
    readonly capabilities: readonly string[] | null;
    readonly capabilityHints?: readonly string[];
    readonly restricted?: boolean;
    readonly redactions?: readonly {
        readonly start: number;
        readonly end: number;
        readonly placeholder: string;
    }[];
}
/** One character range in the document text. Half-open absolute UTF-16 offsets. */
export type AnnotatedTextRecipientRange = {
    readonly annotationId: string;
    readonly start: number;
    readonly end: number;
} | {
    readonly annotationId: string;
    readonly start: AnnotatedTextStructuralEndpoint;
    readonly end: AnnotatedTextStructuralEndpoint;
};
/** The blockless recipient document: one continuous text frame plus document-scoped annotation ranges. */
export declare const ApiKey: WorkbenchEntity;
export interface AtomicOperationRegistration {
    /** Any compiled entity handle; the atomic pipeline reads it opaquely. */
    readonly entity: AnyWorkbenchEntity;
    readonly read: (context: AtomicOperationContext) => Readonly<Record<string, unknown>> | Promise<Readonly<Record<string, unknown>>>;
}
export interface AuthorizationAdapterOptions {
    trace?: boolean;
    mayRow?: (entity: unknown, verb: string, row: unknown, principal: Principal) => Promise<boolean>;
    mayVerb?: (entity: unknown, verb: string, row: unknown, principal: Principal) => Promise<boolean>;
    fieldCapabilities?: (entity: unknown, fieldName: string, row: unknown, principal: Principal) => Promise<{
        granted: boolean;
        capabilities: readonly Capability[];
    }>;
}
export interface CensusEntry {
    readonly kind: CensusOwnerKind;
    readonly owner: string;
    readonly objectKind: CensusObjectKind | 'shadow-table';
    readonly name: string;
}
export declare const Credential: WorkbenchEntity;
export declare const DATA_TIERS: readonly ['history', 'live', 'derived', 'operational'];
export declare const DYNAMIC_VALUE_TYPES: readonly ['text', 'number', 'epoch', 'boolean', 'option'];
export type DispatchResult<Event extends CommittedEvent = CommittedEvent> = {
    readonly ok: true;
    readonly events: readonly Event[];
    readonly deduped: boolean;
} | FailureOutcome;
export declare const ENTITY_TIERS: readonly ['history', 'live'];
export interface EntityAdmitInput {
    readonly category: 'entity';
    readonly verb: string;
    readonly principal: Principal;
    readonly entity: unknown;
    readonly row: unknown;
    readonly operation?: OperationCategory | string;
    readonly fieldName?: string;
    readonly capability?: Capability;
    readonly resourceId?: string | null;
}
export type EntityDeclaration<Row extends object> = Readonly<Record<string, unknown>> & {
    routes?: (routes: EntityRouteBuilder, entity: BoundWorkbenchEntity<Row>) => unknown | Promise<unknown>;
    grant?: ScopeClause | ScopePredicate | InheritDirective | GrantDecision | ((context: unknown) => GrantDecision);
    history?: Readonly<{
        create?: HistoryVerbMode;
        update?: HistoryVerbMode;
    }>;
    live?: boolean;
    tier?: EntityTier;
    indexes?: readonly EntityIndexDeclaration<Row>[];
    /** Explicit allowlist of generated CRUD verbs admitted on POST /workbench/actions. */
    applicationHttpActions?: readonly ApplicationHttpCrudVerb[];
};
/** Top-level declaration slots the compiler owns; never row fields. */
export type EntityRowOf<Declaration> = {
    /** Every row carries the primary key, declared or not. */
    readonly id: string;
} & {
    [Key in keyof Declaration as Key extends ReservedDeclarationSlot ? never : Key & string]: DescriptorRowValue<Declaration[Key]>;
};
export declare const FAILURE_CATEGORIES: readonly [
    'invalid-input',
    'denied',
    'unknown-action',
    'not-found',
    'not-acceptable',
    'conflict',
    'internal'
];
export type GrantDecision = {
    readonly granted: true;
    readonly capabilities: readonly Capability[];
} | {
    readonly granted: false;
    readonly reason: unknown;
};
export declare const Inbox: WorkbenchEntity;
export interface InheritDirective {
    readonly inherit: AnyWorkbenchEntity;
    readonly via: string;
}
export declare const Invitation: WorkbenchEntity;
export interface KeyedRateLimitOptions {
    windowMs: number;
    max: number;
    now?: () => number;
}
export interface KeyedRateLimitResult {
    allowed: boolean;
    retryAfterMs: number;
    limit: number;
}
export interface MachinePrincipal extends Principal {
    readonly type: 'system';
    readonly id: string;
    readonly attributes: Readonly<{
        source: string;
        machine: true;
        operations: readonly string[];
    }>;
}
export interface MigrationLedgerState {
    readonly table: '_SchemaMigration';
    readonly appliedVersions: readonly MigrationLedgerEntry[];
    readonly maxVersion: number;
}
export interface OptimisticQueryPage<Row extends Record<string, unknown> = Record<string, unknown>> {
    readonly rows: readonly Row[];
    readonly revision: number;
    readonly membershipUncertain: boolean;
}
export interface PostCommitEffectId {
    readonly scope: string;
    readonly actionId: string;
    readonly file: string;
    readonly operation: string;
    readonly ordinal: number;
}
export interface PostCommitEffectRunner {
    claim(workerId: string): ClaimedPostCommitEffect | null;
    heartbeat(id: PostCommitEffectId, workerId: string, fence: number): boolean;
    complete(id: PostCommitEffectId, workerId: string, fence: number, result: {
        verification: string;
    }): {
        accepted: boolean;
        noop?: boolean;
        verification?: false;
    };
    fail(id: PostCommitEffectId, workerId: string, fence: number, result?: {
        retryAt?: number;
    }): {
        accepted: boolean;
    };
    reconstruct(): {
        inserted: number;
    };
}
export interface PrincipalAdmitInput {
    readonly category: 'principal';
    readonly principal: Principal;
    readonly operation?: OperationCategory | string;
    readonly gate?: Gate;
    readonly resourceId?: string | null;
}
export interface PrincipalSnapshotAccessInput {
    readonly declaration: PrincipalSnapshotDeclaration;
    readonly principal: {
        readonly type: Exclude<PrincipalType, 'anonymous'>;
        readonly id: string;
    };
    readonly trigger: PrincipalSnapshotAccessTrigger;
}
export interface PrincipalSnapshotDeclaration {
    readonly [principalSnapshotDeclarationBrand]: true;
    readonly kind: 'principalSnapshot';
    readonly name: string;
    readonly principalType: Exclude<PrincipalType, 'anonymous'>;
    readonly output: PrincipalSnapshotObject;
    readonly fields: Readonly<Record<string, PrincipalSnapshotMany>>;
}
export type PrincipalSnapshotFilter = {
    readonly [principalSnapshotFilterBrand]: true;
} & ({
    readonly kind: 'and' | 'or';
    readonly terms: readonly PrincipalSnapshotFilter[];
} | {
    readonly kind: 'in';
    readonly field: ProjectionSourceField;
    readonly values: readonly string[];
} | {
    readonly kind: 'isNull';
    readonly field: ProjectionSourceField;
} | {
    readonly kind: 'equal';
    readonly left: ProjectionSourceField;
    readonly right: ProjectionSourceField | PrincipalSnapshotPrincipalId;
} | {
    readonly kind: 'exists';
    readonly source: ProjectionSource;
    readonly principalField: ProjectionSourceField;
    readonly where: PrincipalSnapshotFilter;
});
type DescriptorRowValue<Descriptor> = Descriptor extends {
    readonly __value?: infer Value;
    readonly __mode?: infer Mode;
} ? Mode extends 'optional' ? Value | null | undefined : Value : unknown;
/** The hydrated row shape derived from an entity declaration record. */
declare const principalSnapshotDeclarationBrand: unique symbol;
declare const principalSnapshotFilterBrand: unique symbol;
export {};
