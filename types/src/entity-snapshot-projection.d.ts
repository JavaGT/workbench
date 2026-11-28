import './annotated-text-field.ts';
import type { AuthorizationAdapter } from './authorization-adapter.js';
export interface EntityFieldDescriptor {
    kind?: string;
    [key: string]: unknown;
}
export interface EntitySnapshotRecord {
    name?: string;
    fields: Record<string, EntityFieldDescriptor>;
    deserializeRow(row: Record<string, unknown>): Record<string, unknown>;
}
/** True when any declared field kind owns a recipient-snapshot projection. */
export declare function hasSnapshotProjectedFields(entity: EntitySnapshotRecord): boolean;
/** Legacy name retained for callers that still ask about annotated text specifically. */
export declare const hasAnnotatedTextFields: typeof hasSnapshotProjectedFields;
/** The delivery reason declared by the kind that needs a fresh snapshot. */
export declare function snapshotControlReasonFor(entity: EntitySnapshotRecord): string | null;
export interface ProjectSnapshotOptions {
    db: unknown;
    entity: EntitySnapshotRecord;
    row: Record<string, unknown>;
    principal: unknown;
    authoring?: unknown;
    authorization?: AuthorizationAdapter | null;
}
export declare function projectEntitySnapshot({ db, entity, row, principal, authoring, authorization }: ProjectSnapshotOptions): Promise<Record<string, unknown>>;
