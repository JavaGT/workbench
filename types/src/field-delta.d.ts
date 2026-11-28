import type { EventIdentityHandle } from './event-handle.js';
import type { EntityRecord } from './field-strategy.js';
export interface DeltaDiagnostics {
    (context: {
        entity: string;
        field: string;
        type: string | undefined;
    }): void;
}
export interface DeltaCommittedEvent {
    handle?: EventIdentityHandle;
    data?: Record<string, unknown> | null;
}
export interface DeltaProjector {
    project(entityRecord: EntityRecord, id: unknown, row: unknown, committedEvent?: DeltaCommittedEvent | null): Record<string, unknown> | undefined;
    clear(): void;
}
export declare function computeDelta(entityRecord: EntityRecord, prevRow: unknown, nextRow: unknown, changedFieldNames: string[] | null | undefined, { diagnostics }?: {
    diagnostics?: DeltaDiagnostics | null;
}): Record<string, unknown>;
export declare function createDeltaProjector({ maxScopes, diagnostics, }?: {
    maxScopes?: number;
    diagnostics?: DeltaDiagnostics | null;
}): DeltaProjector;
