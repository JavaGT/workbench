export interface FieldDescriptor {
    readonly kind: string;
    readonly type?: string;
    readonly validate?: ((value: unknown) => string | true) | undefined;
    readonly canonicalize?: ((value: unknown) => unknown) | undefined;
    readonly required?: boolean | undefined;
    readonly nullable?: boolean | undefined;
    readonly readonly?: boolean | undefined;
    readonly touch?: boolean | undefined;
    readonly dimensions?: number | undefined;
    readonly cells?: Readonly<Record<string, FieldDescriptor>> | undefined;
    readonly values?: readonly unknown[] | undefined;
    readonly [property: string]: unknown;
}
export interface EntityRecord {
    readonly name: string;
    readonly fields: Readonly<Record<string, FieldDescriptor>>;
}
export declare class ValidationError extends Error {
    failure: unknown;
    constructor(message: string, failureDetails?: unknown);
}
export declare function isPlainObject(value: unknown): value is Record<string, unknown>;
export interface StrategyLaws {
    readonly invertible: boolean;
    readonly coalescible: boolean;
    readonly idempotent: boolean;
    readonly commutativeMerge: boolean;
}
export interface FieldStrategy {
    readonly laws: StrategyLaws;
    readonly validate: (value: unknown, descriptor?: FieldDescriptor) => string | true;
    readonly apply: (previous: unknown, next: unknown) => unknown;
    readonly diff?: (previous: unknown, next: unknown, descriptor?: FieldDescriptor) => unknown | null;
    readonly serialize?: (value: unknown, descriptor?: FieldDescriptor) => unknown;
    readonly deserialize?: (value: unknown, descriptor?: FieldDescriptor) => unknown;
}
export declare const STRATEGIES: Readonly<Record<string, FieldStrategy>>;
export declare const SUPPORTED_FIELD_TYPES: Readonly<Record<string, ReadonlySet<string>>>;
export declare const MODE_ONLY_FIELD_KINDS: ReadonlySet<string>;
export declare const NON_STRATEGY_FIELD_KINDS: ReadonlySet<string>;
export interface StorageShapeDescriptor {
    readonly kind?: string | undefined;
    readonly type?: string | undefined;
    readonly mode?: string | undefined;
    readonly cells?: Readonly<Record<string, unknown>> | undefined;
    readonly nullable?: boolean | undefined;
    readonly optional?: boolean | undefined;
}
export declare function fieldShapeError(descriptor: StorageShapeDescriptor | null | undefined): string | null;
export declare const STORED_FIELD_KINDS: ReadonlySet<string>;
export declare function isMainTableField(descriptor: StorageShapeDescriptor | null | undefined): boolean;
export declare function sqlTypeOf(descriptor: StorageShapeDescriptor): 'INTEGER' | 'REAL' | 'TEXT';
export interface StoredColumn {
    readonly name: string;
    readonly type: 'INTEGER' | 'REAL' | 'TEXT';
}
export declare function storedColumnsOf(fieldName: string, descriptor: StorageShapeDescriptor | null | undefined): readonly StoredColumn[];
export declare function storedValueTsType(descriptor: StorageShapeDescriptor): 'boolean' | 'number' | 'string';
export declare function structCellColumn(fieldName: string, cellName: string): string;
export declare function flattenStruct(fieldName: string, descriptor: FieldDescriptor, value: unknown): Record<string, unknown>;
export declare function resolveStrategy(kind: string): FieldStrategy;
export declare function lawsOf(kind: string): StrategyLaws;
export declare function serializeField(descriptor: FieldDescriptor, value: unknown): unknown;
export declare function deserializeField(descriptor: FieldDescriptor, value: unknown): unknown;
export declare function hashPasswordAsync(plaintext: string): Promise<string>;
export declare function verifyHash(candidate: unknown, stored: unknown): boolean;
export declare function verifyHashAsync(candidate: unknown, stored: unknown): Promise<boolean>;
export declare const verifyAsync: typeof verifyHashAsync;
export declare function validateMaterializedField(entityRecord: EntityRecord, key: string, value: unknown): unknown;
export declare function validateMutation(entityRecord: EntityRecord, payload: Record<string, unknown>): Record<string, unknown>;
