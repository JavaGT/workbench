export type DataTier = 'history' | 'live' | 'derived' | 'operational';
export type EntityTier = 'history' | 'live';
export type HistoryMode = 'full' | 'conditional';
export type HistoryVerb = 'create' | 'update';
export type HistoryVerbMode = 'conditional' | 'full' | 'none';
export declare const DATA_TIERS: readonly DataTier[];
export declare const ENTITY_TIERS: readonly EntityTier[];
export declare const TIER_DESCRIPTIONS: Readonly<Record<DataTier, string>>;
export declare function isDataTier(value: unknown): value is DataTier;
export declare function isEntityTier(value: unknown): value is EntityTier;
export interface TierDeclaration {
    history?: Partial<Record<HistoryVerb, HistoryVerbMode>>;
    live?: boolean;
    tier?: DataTier;
}
export interface ResolvedTier {
    readonly tier: DataTier;
    readonly historyMode?: HistoryMode;
}
export declare function normalizeTierDeclaration(declaration?: TierDeclaration, label?: string): ResolvedTier;
export declare function tierOf(resource: unknown): DataTier;
