// Revocation wake keys + exactly-once scope-publish dedup for live delivery
// subscriptions (extracted from live-delivery-core; the core keeps owning the
// subscription registry, this leaf owns only the pure key/match grammar and
// the bounded publish-once bookkeeping).


import { principalKeyOf } from './principal.mjs';


// The canonical key a subscription keys a revocation event on — a distinct
// wake set entry per distinct revocation (category-prefixed so an entity
// scope and a principal key that happen to share a spelling never collapse).
export function revocationKeyOf(resourceScope                         )         {
  return resourceScope.category === 'entity'
    ? `entity:${resourceScope.key}`
    : `principal:${resourceScope.key}`;
}

// Does a subscription fall inside a published revocation's resource scope?
// entity scope ⇒ its scope key equals the key; principal scope ⇒ its
// principal's key equals the key.
export function revocationMatchesSub(sub                                                           , resourceScope                         )          {
  if (resourceScope.category === 'entity') return sub.scope === resourceScope.key;
  return principalKeyOf(sub.principal) === resourceScope.key;
}














const PUBLISHED_REVOCATION_MAX_ENTRIES = 128;

export function createScopeRevocationPublisher(revokeScope                         )                           {
  const published = new Map              ();
  return {
    publish(scope, lastSeq) {
      const dedupKey = lastSeq === null ? scope : `${scope}\u0000${lastSeq}`;
      if (published.has(dedupKey)) return;
      published.set(dedupKey, true);
      // Map iteration order is insertion order, so the oldest key is evicted
      // first. A scope revoked with no surviving subscriber cannot leak its key.
      if (published.size > PUBLISHED_REVOCATION_MAX_ENTRIES) {
        const oldest = published.keys().next().value;
        if (oldest !== undefined) published.delete(oldest);
      }
      revokeScope(scope);
    },
    prune(scope) {
      if (published.has(scope)) published.delete(scope);
      const prefix = `${scope}\u0000`;
      for (const key of [...published.keys()]) {
        if (key.startsWith(prefix)) published.delete(key);
      }
    },
    clear() {
      published.clear();
    },
  };
}
