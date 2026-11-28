import { type SearchPlugin, type SearchPluginContext } from './search-plugin.js';
import { type SearchShadowCapabilities } from './search-reconcile.js';
import type { AuthorizationAdapter } from './authorization-adapter.js';
import type { EntityRecord } from './row-grant.js';
export type VectorPluginValidationCode = 'dimension-mismatch' | 'non-finite-value' | 'model-space-mismatch' | 'unauthorized-source-ownership' | 'invalid-vector' | 'invalid-derived-segment';
export declare class VectorPluginValidationError extends Error {
    readonly code: VectorPluginValidationCode;
    constructor(code: VectorPluginValidationCode, message: string);
}
export interface VectorModelSpace {
    readonly model: string;
    readonly dimensions: number;
    readonly spaceId?: string;
}
export interface VectorParentSource {
    readonly entity: string;
    readonly field: string;
    readonly revisionField: string;
    readonly projectField: string;
    readonly parentRevisionField: string;
    readonly parentProjectField: string;
    readonly owns?: (row: Readonly<Record<string, unknown>>) => boolean;
    readonly segmentIdField?: string;
}
export interface VectorPluginSource {
    readonly entity: string;
    readonly vector: string;
    readonly model: string;
    readonly scopeField?: string;
    readonly owns: (row: Readonly<Record<string, unknown>>) => boolean;
    readonly parent?: VectorParentSource;
}
export interface VectorPluginOptions {
    readonly id: string;
    readonly version: string;
    readonly source: VectorPluginSource;
    readonly modelSpace: VectorModelSpace;
    readonly admission?: {
        readonly entity: EntityRecord;
        readonly adapter: AuthorizationAdapter;
    };
    readonly unsafeAllowUnauthorizedSearch?: boolean;
}
export interface VectorSearchQuery {
    readonly model: string;
    readonly vector: readonly number[] | Float32Array;
    readonly scope?: string | Readonly<Record<string, unknown>>;
    readonly scopeId?: string;
}
export type VectorGenerationStatus = 'staging' | 'ready' | 'active';
export interface VectorGenerationManifest {
    readonly generation: 0 | 1;
    readonly generationId: string;
    readonly model: string;
    readonly dimensions: number;
    readonly spaceId: string;
    readonly status: VectorGenerationStatus;
    readonly expectedCount: number;
    readonly indexedCount: number;
    readonly cursor: string | null;
}
export interface VectorStageGenerationOptions {
    readonly expectedCount?: number;
    readonly maxBatches?: number;
    readonly signal?: AbortSignal;
}
export interface VectorPluginHealth {
    readonly generationIdentity: string;
    readonly modelSpace: VectorModelSpace;
    readonly activeSpace: VectorModelSpace;
    readonly vectors: number;
    readonly staging?: VectorGenerationManifest | null;
}
export interface VectorPlugin extends SearchPlugin, SearchShadowCapabilities {
    readonly generationIdentity: string;
    readonly modelSpace: VectorModelSpace;
    readonly parentSource?: VectorParentSource;
    validateSourceRow(row: Readonly<Record<string, unknown>>): void;
    setModelSpace(modelSpace: VectorModelSpace): void;
    stageGeneration(ctx: SearchPluginContext, options?: VectorStageGenerationOptions): Promise<VectorGenerationManifest>;
    activateGeneration(ctx: SearchPluginContext, generation?: 0 | 1): Promise<VectorGenerationManifest>;
    generationManifest(ctx: SearchPluginContext, generation?: 0 | 1): VectorGenerationManifest | null;
    health(ctx: SearchPluginContext): VectorPluginHealth;
}
export declare function createVectorPlugin(options: VectorPluginOptions): VectorPlugin;
