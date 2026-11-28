export type NumericVector = readonly number[] | Float32Array | Float64Array;
export declare function vectorNorm(vector: NumericVector, offset?: number, length?: number): number;
export declare function cosineSimilarityFloat32(query: Float32Array, queryNorm: number, target: Float32Array, targetNorm: number, targetOffset?: number, dimensions?: number): number;
export declare function cosineSimilarity(a: unknown, b: unknown): number;
export declare function nearestVectors<T extends {
    readonly id: string;
    readonly vector: unknown;
}>(entries: readonly T[], query: unknown, limit: number): readonly T[];
export declare const VECTOR_SCAN_YIELD_INTERVAL = 4096;
export declare function nearestVectorsInterruptibly<T extends {
    readonly id: string;
    readonly vector: unknown;
    readonly norm?: number;
}>(entries: readonly T[], query: unknown, limit: number, signal?: AbortSignal, yieldEvery?: number): Promise<readonly T[]>;
export interface ScoredVectorMatch {
    readonly id: string;
    readonly score: number;
}
export declare class Float32VectorSlab {
    readonly dimensions: number;
    private capacity;
    private count;
    private data;
    private norms;
    private keys;
    private scopes;
    private readonly keyToSlot;
    private scopeBuckets;
    private scopeBucketsDirty;
    constructor(dimensions: number, initialCapacity?: number);
    get size(): number;
    private ensureCapacity;
    set(key: string, vector: Float32Array, norm: number, scopeId?: string): void;
    has(key: string): boolean;
    delete(key: string): boolean;
    deleteScope(scopeId: string): number;
    clear(): void;
    private ensureScopeBuckets;
    slotsForScope(scopeId: string): readonly number[];
    boundaryIds(sampleSize?: number): readonly string[];
    validateFinite(): void;
    topKInterruptibly(query: Float32Array, queryNorm: number, limit: number, options?: {
        readonly scopeId?: string;
        readonly allowedKeys?: ReadonlySet<string>;
        readonly signal?: AbortSignal;
        readonly yieldEvery?: number;
    }): Promise<readonly ScoredVectorMatch[]>;
}
export declare function nearest(db: {
    prepare(sql: string): {
        all(): Record<string, unknown>[];
    };
}, entityName: string, fieldName: string, queryVec: unknown, k: number, hydrateFn?: (row: Record<string, unknown>) => unknown): unknown[];
export interface NearestSpec {
    field: string;
    query: unknown;
    k: number;
}
export declare function applyNearest(rows: Record<string, unknown>[], nearest: NearestSpec, _hydrate?: unknown): Record<string, unknown>[];
