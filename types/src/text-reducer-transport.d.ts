interface FieldDescriptor {
    kind?: string;
    type?: string;
}
interface EntityRecord {
    name: string;
    fields?: Record<string, FieldDescriptor>;
}
interface StoredRow {
    id: string | number;
    [field: string]: unknown;
}
export interface TextReducerSeed {
    entity: string;
    id: string;
    field: string;
    reducer: string;
    version: number;
    checkpoint: unknown;
}
export declare function textReducerSeeds(entity: EntityRecord | null | undefined, id: unknown): TextReducerSeed[];
export declare function textReducerCheckpoints(entity: EntityRecord | null | undefined, storedRow: StoredRow | null | undefined): TextReducerSeed[];
interface TransportEvent {
    handle?: {
        kind?: string;
    };
    type?: string;
    data?: {
        id?: unknown;
    };
}
export declare function createdTextReducerSeeds(entity: EntityRecord | null | undefined, event: TransportEvent | null | undefined): TextReducerSeed[] | undefined;
export {};
