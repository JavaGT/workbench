export interface ScopeHandle {
    readonly brand: 'scope-handle';
    readonly entity: string;
    readonly id: string;
    readonly key: string;
    toString(): string;
}
/** Build a Scope handle from entity name + row id. */
export declare function scopeOf(entity: string, id: unknown): ScopeHandle;
/** Parse a persisted scope key (`Entity:id`) into a Scope handle. Fail closed. */
export declare function parseScopeKey(key: string): ScopeHandle;
/** Like parseScopeKey, but returns null instead of throwing. */
export declare function tryParseScopeKey(key: string): ScopeHandle | null;
export declare function isScopeHandle(value: unknown): value is ScopeHandle;
