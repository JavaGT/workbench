import { type Capability } from './grant.js';
import type { Principal } from './principal.js';
import type { EntityRecord } from './row-grant.js';
import { type Gate } from './route-gate.js';
import type { AuthorizationAdapter, AdmissionReasonCode, AuthorizationDb, ResourceEntityLike } from './authorization-adapter.js';
import type { SearchRank, SearchResultHit, SearchStaleness } from './search-response.js';
export interface SearchAdmission {
    readonly admitted: boolean;
    readonly reasonCode: AdmissionReasonCode | null;
}
export interface SearchResourceRegistration {
    readonly pluginId: string;
    readonly scope: (ctx: {
        is: unknown;
        fields: unknown;
    }) => unknown;
    readonly fields?: Readonly<Record<string, unknown>>;
    readonly checks?: Readonly<Record<string, (ctx: unknown) => boolean>>;
    readonly db?: AuthorizationDb;
    readonly table?: string;
    readonly entity?: ResourceEntityLike;
    readonly entityName?: string;
    readonly registry?: Readonly<Record<string, unknown>>;
    readonly allowRowScopeFallback?: boolean;
}
export interface SearchSourceRegistry {
    readonly size: number;
    readonly adapter: AuthorizationAdapter;
    register(input: SearchResourceRegistration): void;
    has(pluginId: string): boolean;
    ids(): readonly string[];
}
export declare function createSearchSourceRegistry(adapter: AuthorizationAdapter): SearchSourceRegistry;
export declare function admitSearchSourceScope(adapter: AuthorizationAdapter, registry: SearchSourceRegistry, input: {
    readonly pluginId: string;
    readonly principal: Principal;
    readonly gate?: Gate;
}): Promise<SearchAdmission>;
export declare function admitSearchResult(adapter: AuthorizationAdapter, input: {
    readonly pluginId: string;
    readonly principal: Principal;
    readonly row: Record<string, unknown>;
}): Promise<SearchAdmission>;
export declare function admitSearchExcerpt(adapter: AuthorizationAdapter, input: {
    readonly entity: EntityRecord;
    readonly row: Record<string, unknown>;
    readonly fieldName: string;
    readonly principal: Principal;
    readonly capability?: Capability;
}): Promise<SearchAdmission>;
export interface SearchCandidate<THit> {
    readonly hit: THit;
    readonly key: string;
    readonly rank: SearchRank;
    readonly row: Record<string, unknown> | null;
    readonly excerpt?: {
        readonly entity: EntityRecord;
        readonly fieldName: string;
        readonly text: string;
    };
}
export interface SearchHitAdmission<THit> {
    readonly hits: readonly SearchResultHit<THit>[];
    readonly omitted: number;
}
export declare function admitSearchHits<THit>(adapter: AuthorizationAdapter, input: {
    readonly pluginId: string;
    readonly generation: number;
    readonly staleness: SearchStaleness;
    readonly principal: Principal;
    readonly candidates: readonly SearchCandidate<THit>[];
}): Promise<SearchHitAdmission<THit>>;
