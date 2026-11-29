export type SeqSpan = readonly [number, number];
export type ReplayDecision = {
    readonly kind: 'duplicate';
} | {
    readonly kind: 'gap';
} | {
    readonly kind: 'next';
    readonly cursor: number;
};
/** Normalize a seq or [lo, hi] span to a [lo, hi] pair. */
export declare function normalizeSeqSpan(seqOrSpan: number | readonly [number, number] | number[]): SeqSpan;
/**
 * Decide how an incoming event relates to the local Seq cursor.
 *
 * @param cursor - last applied sequence (0 before any event)
 * @param seqOrSpan - event seq or [lo, hi] span
 *
 * Defensive cursor coercion: a falsy cursor (`undefined`, `null`, `NaN`, `0`)
 * is treated as 0 via `Number(cursor) || 0`, so a missing or poisoned local
 * cursor falls back to "expected seq 1" — every finite event is a `duplicate`
 * rather than crashing. This coercion is load-bearing (the generated browser
 * block shares it; the SDK contract test checks it). NOTE: `Infinity` is truthy
 * and is NOT coerced — an `Infinity` cursor makes every finite event a
 * `duplicate` indefinitely. That is a poisoned-cursor hazard, not a supported
 * recovery path; callers must never persist an `Infinity` cursor. The contract
 * test does not bless `Infinity` as expected behavior (it would freeze replay
 * recovery).
 */
export declare function decideReplay(cursor: number, seqOrSpan: number | readonly [number, number] | number[]): ReplayDecision;
