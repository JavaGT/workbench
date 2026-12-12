export const EventKind = Object.freeze({
  created: 'created',
  updated: 'updated',
  removed: 'removed',
  fieldSet: 'fieldSet',
  native: 'native',
}         );



const LIFECYCLE_TYPES = new Set([
  EventKind.created,
  EventKind.updated,
  EventKind.removed,
]);
const LIFECYCLE_VERBS = Object.freeze({
  [EventKind.created]: 'create',
  [EventKind.updated]: 'update',
  [EventKind.removed]: 'remove',
}         );
































function assertName(label        , value         )       {
  if (typeof value !== 'string' || value.length === 0 || value.includes('.')) {
    throw new Error(`${label} must be a non-empty dot-free string`);
  }
}









function freezeHandle(parts             )                      {
  const handle                          = { brand: 'event-handle', ...parts };
  Object.defineProperty(handle, 'toString', { value: () => handle.type });
  return Object.freeze(handle)                                  ;
}

export function created(entity        )                      {
  assertName('event entity', entity);
  return freezeHandle({
    entity,
    kind: EventKind.created,
    type: `${entity}.created`,
  });
}

export function updated(entity        )                      {
  assertName('event entity', entity);
  return freezeHandle({
    entity,
    kind: EventKind.updated,
    type: `${entity}.updated`,
  });
}

export function removed(entity        )                      {
  assertName('event entity', entity);
  return freezeHandle({
    entity,
    kind: EventKind.removed,
    type: `${entity}.removed`,
  });
}

export function fieldSet(entity        , field        )                      {
  assertName('event entity', entity);
  assertName('event field', field);
  return freezeHandle({
    entity,
    kind: EventKind.fieldSet,
    field,
    type: `${entity}.${field}.set`,
  });
}

export function native(
  entity        ,
  field        ,
  nativeName        ,
)                      {
  assertName('event entity', entity);
  assertName('event field', field);
  assertName('event native name', nativeName);
  if (nativeName === 'set') return fieldSet(entity, field);
  return freezeHandle({
    entity,
    kind: EventKind.native,
    field,
    nativeName,
    type: `${entity}.${field}.${nativeName}`,
  });
}

function parseEventTypeUncached(type        )                      {
  if (typeof type !== 'string') {
    throw new Error(`event type must be a string, got ${typeof type}`);
  }
  const parts = type.split('.');
  if (parts.length === 2) {
    const [entity, kind] = parts;
    if (LIFECYCLE_TYPES.has(kind                            )) {
      if (kind === EventKind.created) return created(entity);
      if (kind === EventKind.updated) return updated(entity);
      return removed(entity);
    }
  }
  if (parts.length === 3) {
    const [entity, field, nativeName] = parts;
    return native(entity, field, nativeName);
  }
  throw new Error(`invalid event type '${type}'`);
}

/**
 * Bounded memo for parseEventType (issue #208). The commit and delivery loops
 * parse the same small event-type vocabulary once per event per loop, and an
 * uncached parse allocates a frozen handle (defineProperty + freeze) every
 * time. Handles are immutable and identified by their type string, so caching
 * successes is sound. Only successes are cached: invalid input still runs
 * parseEventTypeUncached and throws identically. At capacity the oldest entry
 * (insertion order) is evicted, so a re-parse after eviction returns a fresh
 * but equal handle — identity is not stable across eviction, and no caller
 * relies on handle === (all compare brand/kind/entity/field). Measured
 * 2026-12, lane commit for #208: fresh-string parse ~298 ns/op uncached vs
 * ~63 ns/op cached; parseEventType was ~10% of CPU self time in the
 * profiled commit/live-delivery bench.
 */
const PARSED_EVENT_TYPE_CACHE_LIMIT = 1024;
const parsedEventTypeCache = new Map                             ();

export function parseEventType(type        )                      {
  if (typeof type !== 'string') {
    throw new Error(`event type must be a string, got ${typeof type}`);
  }
  const cached = parsedEventTypeCache.get(type);
  if (cached) return cached;
  const handle = parseEventTypeUncached(type);
  parsedEventTypeCache.set(type, handle);
  if (parsedEventTypeCache.size > PARSED_EVENT_TYPE_CACHE_LIMIT) {
    parsedEventTypeCache.delete(parsedEventTypeCache.keys().next().value          );
  }
  return handle;
}

/** True when an event type string is the terminal `removed` lifecycle event for `entityName`. */
export function isTerminalRemovalEvent(eventType         , entityName        )          {
  try {
    const handle = parseEventType(eventType          );
    return handle.entity === entityName && handle.kind === EventKind.removed;
  } catch {
    return false;
  }
}

export function lifecycleVerb(
  handle                                        ,
)                                             {
  if (!handle || handle.brand !== 'event-handle') return undefined;
  // Native field mutations change an existing entity row just like an update.
  // Routing them through the lifecycle admission keeps field actions on the
  // same row-grant authorization path as PATCH.
  if (handle.kind === EventKind.native) return 'update';
  return LIFECYCLE_VERBS[
    handle.kind
  ];
}
