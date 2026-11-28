import type { DbHandle } from './driver.js';
import type { SearchPlugin } from './search-plugin.js';
export type ProjectPurgeDisposition = {
    readonly kind: 'project-purge-root';
    readonly projectKey: string;
} | {
    readonly kind: 'project-purge-dependent';
    readonly parent: string;
    readonly foreignKey: string;
} | {
    readonly kind: 'retained';
    readonly reason: string;
} | {
    readonly kind: 'schema-only';
};
export type ProjectPurgePlan = Readonly<{
    pluginId: string;
    objects: readonly Readonly<{
        name: string;
        disposition: ProjectPurgeDisposition;
        sql: string;
    }>[];
}>;
export type ProjectPurgeCounts = Readonly<Record<string, Readonly<Record<string, number>>>>;
export declare function compileProjectPurgePlan(plugin: SearchPlugin): ProjectPurgePlan;
export declare function executeProjectPurgePlans(db: DbHandle, plans: readonly ProjectPurgePlan[], projectId: string): ProjectPurgeCounts;
export interface OwnedResourcesCapability {
    readonly purgeProject: (projectId: string) => ProjectPurgeCounts;
    readonly close: () => void;
}
export declare function ownedResourcesCapability(db: DbHandle, plans: readonly ProjectPurgePlan[]): OwnedResourcesCapability;
