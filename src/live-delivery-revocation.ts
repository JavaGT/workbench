// Revocation wake keys + exactly-once scope-publish dedup for live delivery
// subscriptions (extracted from live-delivery-core; the core keeps owning the
// subscription registry, this leaf owns only the pure key/match grammar and
// the bounded publish-once bookkeeping).

import type { Principal } from './principal.ts';
import { principalKeyOf } from './principal.ts';
import type { RevocationResourceScope } from './live-fanout.ts';

// The canonical key a subscription keys a revocation event on — a distinct
// wake set entry per distinct revocation (category-prefixed so an entity
// scope and a principal key that happen to share a spelling never collapse).
export function revocationKeyOf(resourceScope: RevocationResourceScope): string {
  return resourceScope.category === 'entity'
    ? `entity:${resourceScope.key}`
    : `principal:${resourceScope.key}`;
}

// Does a subscription fall inside a published revocation's resource scope?
// entity scope ⇒ its scope key equals the key; principal scope ⇒ its
// principal's key equals the key.
export function revocationMatchesSub(sub: { readonly principal: Principal; readonly scope: string }, resourceScope: RevocationResourceScope): boolean {
  if (resourceScope.category === 'entity') return sub.scope === resourceScope.key;
  return principalKeyOf(sub.principal) === resourceScope.key;
}

export interface ScopeRevocationPublisher {
  // Publish an entity-scope revocation exactly once per (scope, lastSeq)
  // state; concurrent deliveries of the same invalidation share the key and
  // only the first publishes. A later invalidation (new events) gets a new
  // key and publishes again.
  publish(scope: string, lastSeq: number | null): void;
  // A successful reauthorization means the grant exists again: the scope's
  // old invalidation keys are stale and must not suppress a FUTURE
  // invalidation.
  prune(scope: string): void;
  clear(): void;
}

const PUBLISHED_REVOCATION_MAX_ENTRIES = 128;

export function createScopeRevocationPublisher(revokeScope: (scope: string) => void): ScopeRevocationPublisher {
  const published = new Map<string, true>();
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
