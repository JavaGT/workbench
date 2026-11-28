import type { EventIdentityHandle } from '../event-handle.js';
import type { DbHandle } from '../driver.js';
import { MAP_SIDE_TABLE_STRATEGY } from './map.js';
import { ORDERED_SIDE_TABLE_STRATEGY } from './ordered.js';
import { LOG_SIDE_TABLE_STRATEGY } from './log.js';
import { EPHEMERAL_SIDE_TABLE_STRATEGY } from './ephemeral.js';
import { FTS_STRATEGY } from '../fts-strategy.js';
export { authorizeFieldOp, mapMutationAction, } from './shared.js';
export interface FieldDescriptor {
    kind: string;
    type?: string;
    indexed?: string;
    roles?: readonly string[];
    entry?: Readonly<Record<string, FieldDescriptor>>;
    of?: Readonly<{
        kind?: string;
        type?: string;
        target?: unknown;
    }>;
    [key: string]: unknown;
}
export type FieldEntries = [string, FieldDescriptor][];
export interface StrategyPrincipal {
    id?: unknown;
    [key: string]: unknown;
}
export interface EntityHandle {
    name: string;
    hydrate(row: Record<string, unknown>, principal?: unknown): unknown;
}
export interface FieldEvent {
    type: string;
    scope?: string;
    seq?: number;
    data?: Record<string, unknown> | null;
}
export interface DispatchResult {
    ok: boolean;
    failure?: unknown;
    events?: readonly FieldEvent[];
}
export interface Dispatch {
    (input: {
        actionId: string;
        type: string;
        payload: unknown;
        principal?: unknown;
        scope?: string;
    }): Promise<DispatchResult>;
}
export interface SideTableHandleInput {
    record: unknown;
    entityName: string;
    fieldName: string;
    descriptor: FieldDescriptor;
    row: Readonly<Record<string, unknown>>;
    principal: StrategyPrincipal | null | undefined;
    dispatch: Dispatch;
    db: DbHandle;
    entityOf: (value: unknown) => EntityHandle | null | undefined;
}
export interface ProjectionEvent {
    data?: Record<string, unknown>;
}
export interface SideTableProjectionInput {
    entityName: string;
    fieldEntries: FieldEntries;
    handle: EventIdentityHandle;
    event: ProjectionEvent;
    db: DbHandle;
}
export type MutateHandlerInput = {
    payload: Record<string, unknown> | null | undefined;
};
export interface SideTableStrategy {
    matches(descriptor: FieldDescriptor): boolean;
    handle?(input: SideTableHandleInput): unknown;
    eventTypes(entityName: string, fieldEntries: FieldEntries): string[];
    mutateHandlers(entityName: string, fieldEntries: FieldEntries): Record<string, (input: MutateHandlerInput) => unknown>;
    projectionApply(input: SideTableProjectionInput): boolean;
    ddl(entityName: string, fieldName: string, descriptor: FieldDescriptor): string | null;
}
export interface SideTableStrategyEntry {
    strategy: SideTableStrategy;
    fields: FieldEntries;
}
export declare function collectSideTableStrategies(fields: Record<string, FieldDescriptor>): SideTableStrategyEntry[];
export declare function sideTableDDL(entity: {
    name: string;
}, fieldName: string, descriptor: FieldDescriptor): string | null;
export type FieldKindRow = Record<string, unknown>;
export interface FieldKindEntity {
    readonly name: string;
    readonly fields: Readonly<Record<string, FieldDescriptor>>;
}
export interface FieldKindEventHandle {
    entity?: string;
    field?: string;
    kind?: string;
    nativeName?: string;
}
export interface FieldKindOperationContext {
    readonly handle: FieldKindEventHandle;
    readonly eventScope?: string;
    readonly directScope?: string;
}
export interface FieldKindDeltaContext {
    readonly scopeAnchored: boolean;
    readonly isOperationEvent: boolean;
    readonly ephemeralField: string | null;
    readonly entityHasContributedKind: boolean;
}
export interface FieldKindSnapshotEntity extends FieldKindEntity {
    deserializeRow(row: FieldKindRow): FieldKindRow;
}
export interface FieldKindSnapshotContext {
    readonly db: unknown;
    readonly entity: FieldKindSnapshotEntity;
    readonly row: FieldKindRow;
    readonly principal: unknown;
    readonly fieldName: string;
    readonly descriptor: FieldDescriptor;
    readonly authoring?: unknown;
}
export interface FieldKindContribution {
    /** The declared field kind this contribution owns. */
    readonly kind: string;
    /** Compile-time validation of every field of this kind in one entity. */
    validateEntityFields?(entity: string, fields: Readonly<Record<string, FieldDescriptor>>): void;
    /** This kind is not replayable through conditional create history. */
    readonly blocksConditionalCreateHistory?: boolean;
    /** Owning scope for an entity's lifecycle event, or null to use the default. */
    resolveEntityEventScope?(entity: FieldKindEntity, field: FieldDescriptor, payload: FieldKindRow): string | null;
    /** Why a plain update payload may not set a field of this kind, or null when allowed. */
    rejectsPlainUpdate?(field: FieldDescriptor): string | null;
    /** Redacted value for an unreadable recipient row field of this kind. */
    projectRowField?(field: FieldDescriptor, fieldName: string, row: FieldKindRow, principal: unknown): unknown;
    /** Mark a compiled entity projection as participating in this kind. */
    markEntityProjection?(projection: object, fields: Readonly<Record<string, FieldDescriptor>>): void;
    /** Project a readable field into a recipient snapshot. Returns its value. */
    snapshotField?(context: FieldKindSnapshotContext): Promise<unknown> | unknown;
    /** Whether an event is this kind's native operation event. */
    isOperationEvent?(context: FieldKindOperationContext): boolean;
    /** Whether this kind requires the delta projection to be skipped. */
    suppressesDelta?(context: FieldKindDeltaContext): boolean;
    /** Delivery reason a generic layer emits when this kind needs a fresh snapshot. */
    readonly snapshotControlReason?: string;
}
export declare var FIELD_KIND_CONTRIBUTIONS: readonly FieldKindContribution[];
export declare function registerFieldKindContribution(contribution: FieldKindContribution): void;
export declare function fieldKindContribution(kind: unknown): FieldKindContribution | undefined;
/** The delivery reason declared by the kind owning any field of `fields`, if any. */
export declare function fieldKindSnapshotControlReason(fields: Readonly<Record<string, any>> | null | undefined): string | null;
/** True when any declared field of `fields` is owned by a kind contributing `feature`. */
export declare function hasFieldKindFeature(fields: Readonly<Record<string, any>> | null | undefined, feature: keyof FieldKindContribution): boolean;
export declare function validateFieldKindEntities(entity: string, fields: Readonly<Record<string, FieldDescriptor>>): void;
export declare function resolveFieldKindEventScope(entity: FieldKindEntity, payload: FieldKindRow): string | null;
export declare function markFieldKindProjections(projection: object, fields: Readonly<Record<string, FieldDescriptor>>): void;
export declare function isFieldKindOperationEvent(fields: Readonly<Record<string, any>> | null | undefined, context: FieldKindOperationContext): boolean;
export declare function suppressesFieldKindDelta(context: FieldKindDeltaContext): boolean;
export { MAP_SIDE_TABLE_STRATEGY, ORDERED_SIDE_TABLE_STRATEGY, LOG_SIDE_TABLE_STRATEGY, EPHEMERAL_SIDE_TABLE_STRATEGY, FTS_STRATEGY };
