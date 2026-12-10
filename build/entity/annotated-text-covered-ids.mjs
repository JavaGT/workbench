// The single "which annotations cover this UTF-16 window" predicate.
//
// Four region paths used to each walk memberships and project endpoints: the
// planner, the compound and native compensation planners, and the new-region
// emitter. They agreed only by convention; this module makes the agreement
// structural so a descriptor's `expectedCoveredAnnotationIds` and the live
// validation of that descriptor are computed by the same code over the same
// annotation set.

import { projectEndpointToOffset,                           } from '../annotated-text-continuous.mjs';

export function coveredAnnotationIds(
  images                                                                                     ,
  family                      ,
  from        ,
  to        ,
)           {
  const ids = new Set        ();
  for (const image of images) {
    for (const membership of image.memberships) {
      // projectEndpointToOffset validates the structural endpoint; a malformed
      // stored membership fails closed instead of silently losing coverage.
      const start = projectEndpointToOffset(family, membership.start                                                 );
      const end = projectEndpointToOffset(family, membership.end                                                 );
      if (Math.min(end, to) - Math.max(start, from) > 0) {
        ids.add(image.id);
        break;
      }
    }
  }
  return [...ids].sort();
}
