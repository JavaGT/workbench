// The single "which annotations cover this UTF-16 window" predicate.
//
// Four region paths used to each walk memberships and project endpoints: the
// planner, the compound and native compensation planners, and the new-region
// emitter. They agreed only by convention; this module makes the agreement
// structural so a descriptor's `expectedCoveredAnnotationIds` and the live
// validation of that descriptor are computed by the same code over the same
// annotation set.

import { projectEndpointToOffset, type ContinuousTextFamily } from '../annotated-text-continuous.ts';
import { AnnotatedTextLostAnchorError } from './annotated-text-lost-anchor.ts';

export function coveredAnnotationIds(
  images: readonly { id: string; memberships: readonly { start: unknown; end: unknown }[] }[],
  family: ContinuousTextFamily,
  from: number,
  to: number,
): string[] {
  const ids = new Set<string>();
  for (const image of images) {
    for (const membership of image.memberships) {
      // A genuinely lost anchor (basis no longer dominated) means this
      // membership cannot cover the window — degrade to not-covered so
      // planners mismatch into a durable noop instead of throwing out of
      // the handler (the compound planner's typed-guard pattern). Other
      // projection failures are internal bugs and keep throwing.
      let start: number;
      let end: number;
      try {
        start = projectEndpointToOffset(family, membership.start as Parameters<typeof projectEndpointToOffset>[1]);
        end = projectEndpointToOffset(family, membership.end as Parameters<typeof projectEndpointToOffset>[1]);
      } catch (error) {
        if (error instanceof AnnotatedTextLostAnchorError) continue;
        throw error;
      }
      if (Math.min(end, to) - Math.max(start, from) > 0) {
        ids.add(image.id);
        break;
      }
    }
  }
  return [...ids].sort();
}
