import { type OpenedSqliteDatabase } from './sqlite-adapter.js';
import type { DbAdapterConfig, OpenedDatabase, ReadMirrorDescription } from './db-adapter.js';
import type { DbHandle } from './driver.js';
import type { SqliteSchemaDescription } from './sqlite-schema.js';
import type { Migration } from './migrations.js';
import { createSchemaReport } from './schema-report.js';
interface BoundDbAdapter {
    open(): Promise<OpenedDatabase>;
    readMirror(): ReadMirrorDescription;
    isManagedPath?(p: string): boolean;
    readonly root: string | null;
}
export type DatabaseInput = string | DbHandle | DbAdapterConfig | BoundDbAdapter | OpenedSqliteDatabase | null;
export type { BoundDbAdapter };
export interface ResolvedDatabaseInput {
    /** Raw handle (or null for a deferred adapter open); not yet wrapDriver'd. */
    db: DbHandle | null;
    openedDb: OpenedSqliteDatabase | null;
    openedHere: boolean;
    pendingDbAdapter: BoundDbAdapter | null;
    blobRoot: string | null;
    blobStagingRoot: string | null;
}
/**
 * Discriminate the `db` option and resolve the blob-root layout. This is the
 * whole construction guard: a configuration refused here has not opened an
 * adapter, so it cannot strand an OS-backed ownership lock.
 */
export declare function resolveDatabaseInput(db: DatabaseInput, explicitBlobRoot: string | null): ResolvedDatabaseInput;
export interface SchemaBootState {
    /** Flipped once declarations have been resolved (no late entity registration). */
    registryLocked: boolean;
    /** Objects observed before this lifecycle touched the database. */
    schemaBeforeLifecycle: Set<string> | null;
    /** Most recent schema report, exposed by `app.schemaReport()`. */
    latestSchemaReport: ReturnType<typeof createSchemaReport> | null;
}
export interface PrepareAppSchemaInput {
    /** The assembled (deliberately structurally typed) app facade. */
    app: any;
    schema?: SqliteSchemaDescription;
    declaredMigrations: readonly Migration[];
    verifyIntegrityOnBoot: boolean;
    state: SchemaBootState;
}
export declare function observedSchemaObjects(db: {
    prepare(sql: string): {
        all(): Array<Record<string, unknown>>;
    };
}): {
    type: 'table' | 'index' | 'trigger' | 'virtual-table';
    name: string;
}[];
export declare function schemaObjectKey(object: ReturnType<typeof observedSchemaObjects>[number]): string;
/**
 * Run the twelve schema phases against a settled app. Every phase runs at most
 * once behind app.schemaReady (the caller caches the promise); this function is
 * the single boot algorithm for every transport and for headless tests.
 */
export declare function prepareAppSchema({ app, schema, declaredMigrations, verifyIntegrityOnBoot, state, }: PrepareAppSchemaInput): Promise<any>;
