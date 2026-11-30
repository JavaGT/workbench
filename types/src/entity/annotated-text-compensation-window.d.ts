import { type ContinuousTextFamily } from '../annotated-text-continuous.js';
import type { CanonicalOperatedEvent, CanonicalRegionEdit } from '../annotated-text-operated-event.js';
interface TargetInsert {
    opId: readonly [string, number];
    text: string;
    anchor: unknown;
}
/** Extract the target's inserted text + opId from its operated text operations. */
export declare function targetInsertFromEvent(event: CanonicalRegionEdit): TargetInsert | null;
/**
 * A v16 `text.kind: 'none'` target changed no text (its replacement equalled the
 * covered text). It has no insert scalars to locate, so neither planner may
 * mistake it for a delete-only gap. Both reverse it over its recorded region.
 */
export declare function targetTextNoopWindow(target: CanonicalOperatedEvent): {
    from: number;
    to: number;
} | null;
/**
 * Locate the live scalars of the target's inserted run in the CURRENT family,
 * in RGA order. Returns the UTF-16 [from, to) window they occupy, or null when
 * any of the target's elements were deleted/absent (collaborator interference)
 * — which makes the inverse unsafe and the whole move a noop.
 *
 * The walk stays aligned with the family's TEXT materialization: tombstones
 * (deleted elements) contribute NOTHING to offsets, exactly like
 * `materializeText`, so a live target preceded by a deleted collaborator scalar
 * resolves to the same window the text slice verification uses (MAJOR 3).
 */
export declare function liveInsertWindow(family: ContinuousTextFamily, opId: readonly [string, number], text: string): {
    from: number;
    to: number;
} | null;
export {};
