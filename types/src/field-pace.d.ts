interface Coalescer {
    (acc: unknown, event: unknown): unknown;
}
interface SpanEvent {
    seq: number;
}
export interface PaceProfile {
    window: number;
    by: string | null;
}
export interface PaceStrategy {
    coalescers: Readonly<Record<string, Coalescer>>;
    reduceSpan: ((events: SpanEvent[]) => {
        seq: number;
        seqSpan: [number, number];
    }) | null;
    profiles: Readonly<Record<string, PaceProfile>>;
    bounds: {
        allowedBy: readonly string[];
        maxWindow: number;
    };
}
export declare const PACE_STRATEGIES: Readonly<{
    ephemeral: PaceStrategy;
}>;
export declare function resolvePace(kind: string): PaceStrategy;
export interface PaceSelectionInput {
    profile?: string;
    coalesce?: {
        window: number;
        by: string;
    };
}
export declare function validatePaceSelection(kind: string, pace: PaceSelectionInput | null | undefined): PaceProfile;
export {};
