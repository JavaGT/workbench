// The single "which annotations cover this UTF-16 window" predicate.
//
// Four region paths used to each walk memberships and project endpoints: the
// planner, the compound and native compensation planners, and the new-region
// emitter. They agreed only by convention; this module makes the agreement
// structural so a descriptor's `expectedCoveredAnnotationIds` and the live
// validation of that descriptor are computed by the same code over the same
// annotation set.

import { projectEndpointToOffset,                           } from '../annotated-text-continuous.mjs';
import { AnnotatedTextLostAnchorError } from './annotated-text-lost-anchor.mjs';

export function coveredAnnotationIds(
  images                                                                                     ,
  family                      ,
  from        ,
  to        ,
)           {
  const ids = new Set        ();
  for (const image of images) {
    for (const membership of image.memberships) {
      // A genuinely lost anchor (basis no longer dominated) means this
      // membership cannot cover the window — degrade to not-covered so
      // planners mismatch into a durable noop instead of throwing out of
      // the handler (the compound planner's typed-guard pattern). Other
      // projection failures are internal bugs and keep throwing.
      let start        ;
      let end        ;
      try {
        start = projectEndpointToOffset(family, membership.start                                                 );
        end = projectEndpointToOffset(family, membership.end                                                 );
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
