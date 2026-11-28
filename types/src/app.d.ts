import { maintenanceDefaults } from './application-runtime.js';
import { type DatabaseInput } from './app-schema-boot.js';
import type { ByteStore } from './fs-blobs.js';
import type { JobQueueOptions } from './job-queue.js';
import type { CreateLogOptions } from './log.js';
import type { SchemaMaintenanceStep } from './schema-maintenance.js';
import type { DerivedResource } from './derived-resource.js';
import type { SqliteSchemaDescription } from './sqlite-schema.js';
import type { Migration } from './migrations.js';
import { type QueryFamilyRegistry } from './query-family.js';
/**
 * The minimal registry `POST /search` executes (issue #312). The framework's
 * own `searchPlugins` registry satisfies `search(id, request)`; a custom
 * registry may additionally provide `hybridSearch(request)` for fused
 * retrieval. `has`/`ids` let the route distinguish an unknown index (404) from
 * a bad payload (400) before executing.
 */
export interface SearchRegistry {
    search(index: string, request: any): any;
    hybridSearch?(request: any): any;
    has?(index: string): boolean;
    ids?(): readonly string[];
}
interface WorkbenchOptions {
    db?: DatabaseInput;
    schema?: SqliteSchemaDescription;
    entities?: readonly unknown[];
    actions?: readonly unknown[];
    /**
     * Registered query families (issue #312). `POST /query-families/:name` runs
     * the family's compiled host/catalog/element grants over the same
     * authorization engine as the REST layer. A family may also be registered
     * after construction through the chainable `app.queryFamily(declaration)`.
     */
    queryFamilies?: QueryFamilyRegistry;
    /**
     * The search registry the framework's `POST /search` route executes (issue
     * #312). Defaults to the app's own `searchPlugins` registry; an app may supply
     * a custom registry with `search`/`hybridSearch`. The chainable
     * `app.search(registry)` overrides it after construction.
     */
    search?: SearchRegistry;
    blobs?: ByteStore | {
        root?: string;
    };
    requireEnv?: readonly string[];
    migrations?: readonly Migration[];
    maintenanceSteps?: readonly SchemaMaintenanceStep[];
    derivedResources?: readonly DerivedResource[];
    jobs?: Omit<Partial<JobQueueOptions>, 'db'> & Pick<JobQueueOptions, 'sharedSecret'>;
    log?: CreateLogOptions;
    port?: number;
    env?: string;
    session?: {
        durationMs?: number;
    };
    viewsDir?: string;
    resolveScope?: (scope: string) => {
        entity: string;
        id: string | number;
    } | null | Promise<{
        entity: string;
        id: string | number;
    } | null>;
    scopeSnapshot?: (scope: string, principal: unknown, anchor: {
        entity: string;
        id: string;
        row: Record<string, unknown>;
    }) => unknown | Promise<unknown>;
    history?: unknown;
    blobReapIntervalMs?: number;
    blobReapTtlMs?: number;
    logRetentionDays?: number;
    logRetentionIntervalMs?: number;
    resultDataRetentionDays?: number;
    payloadCompressionMinBytes?: number;
    blobRetention?: Partial<typeof maintenanceDefaults.blobRetention>;
    blobLowDiskHeadroomBytes?: number;
    operationalConsumers?: readonly unknown[];
    blobLifecycle?: unknown;
    blobRecycle?: {
        root: string;
    };
    annotatedTextAdmission?: import('./annotated-text-admission.js').AnnotatedTextAdmissionDeclaration;
    /**
     * Run full per-table `PRAGMA integrity_check(table)` over every settled
     * census relation during cold boot. Defaults to `false` to avoid O(DB size)
     * full-table scans on every startup; `PRAGMA foreign_key_check` and the
     * adapter's fail-closed `PRAGMA quick_check` at open still run by default.
     */
    verifyIntegrityOnBoot?: boolean;
}
export declare function router(options?: any): import("./router.js").Mountable;
export default function workbench({ db, schema, entities, actions, queryFamilies, search, blobs: blobOpts, requireEnv, migrations, maintenanceSteps, derivedResources, jobs: jobOpts, log: logOpts, port, env, session, viewsDir, resolveScope, scopeSnapshot, history, blobReapIntervalMs, blobReapTtlMs, logRetentionDays, logRetentionIntervalMs, resultDataRetentionDays, payloadCompressionMinBytes, blobRetention, blobLowDiskHeadroomBytes, operationalConsumers, blobLifecycle, blobRecycle, annotatedTextAdmission, verifyIntegrityOnBoot, }?: WorkbenchOptions): any;
export {};
