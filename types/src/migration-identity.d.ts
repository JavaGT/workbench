/** Case-folds a migration namespace: `Scope` and `scope` are one namespace. */
export declare function foldedMigrationNamespace(namespace: string): string;
/**
 * The identity of one ledger row: the folded namespace plus its version, joined
 * by NUL so no namespace/version pair can collide with another pair.
 */
export declare function migrationIdentityKey(namespace: string, version: number): string;
