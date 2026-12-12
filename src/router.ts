// Route resolution and building — extracted from app.mjs.
//
// The shared core of the mountable surface factory, route resolution, and
// imperative/CRUD route building. Separated so app.mjs owns assembly only.

import { AsyncLocalStorage } from 'node:async_hooks';

import type { Gate, RouteVerb } from './route-gate.ts';
import { requireUser, isGate } from './route-gate.ts';

// HTTP methods for imperative verbs (`r.get(...)` builds a handler chain).
const IMPERATIVE_VERBS = Object.freeze({
  get: 'GET',
  head: 'HEAD',
  post: 'POST',
  put: 'PUT',
  patch: 'PATCH',
  delete: 'DELETE',
} as const);

// CRUD verbs a resource exposes: HTTP method + path suffix (`:id` binds one row).
const RESOURCE_VERBS = Object.freeze([
  { verb: 'list', method: 'GET', suffix: '' },
  { verb: 'create', method: 'POST', suffix: '' },
  { verb: 'read', method: 'GET', suffix: '/:id' },
  { verb: 'update', method: 'PATCH', suffix: '/:id' },
  { verb: 'remove', method: 'DELETE', suffix: '/:id' },
] as const);

// A handler-chain member: middleware or the final handler. The chain runs with
// `(req, res, next)` and the route layer only requires it to be callable.
export type RouteHandler = (...args: unknown[]) => unknown;

export interface FieldDescriptorLike {
  kind?: string;
  type?: string;
  [key: string]: unknown;
}

// The compiled entity record the router consumes. The entity compiler owns the
// full shape; the router only needs the name, the resolved per-verb route gate,
// the field map (for CRDT text apply routes), and the optional routes thunk.
export interface CompiledEntity {
  name: string;
  gate: Readonly<Record<RouteVerb, Gate>>;
  fields: Readonly<Record<string, FieldDescriptorLike>>;
  routes?: (r: unknown, entity: CompiledEntity) => unknown;
  bind?: (runtime: unknown) => unknown;
  runtime?: unknown;
  [key: string]: unknown;
}

export interface ImperativeRouteRecord {
  method: string;
  path: string;
  gate: Gate;
  handlers: readonly RouteHandler[];
}

export interface AutoLoad {
  param: string;
  entity: CompiledEntity;
  key: string;
}

// Shared route spine { method, path, gate } with a discriminated tail:
// imperative routes carry `handlers`, entity CRUD routes carry { verb, entity }.
export interface RouteRecord {
  method: string;
  path: string;
  gate: Gate;
  handlers?: readonly RouteHandler[];
  verb?: string;
  entity?: CompiledEntity;
  fieldName?: string;
  autoLoad?: AutoLoad;
}

// Join base + suffix into one clean path (no doubled slashes).
function joinPath(base: string, suffix: string): string {
  const joined = `${base}${suffix}`;
  return joined.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1');
}

// Build one imperative route from `r.get(path, ...rest)`: peel leading branded
// gates (last wins; default requireUser()), then at least one handler must remain.
function buildImperativeRoute(method: string, path: string, rest: readonly unknown[]): ImperativeRouteRecord {
  let i = 0;
  let gate: Gate = requireUser();
  let gateDeclared = false;
  while (i < rest.length && isGate(rest[i])) {
    gate = rest[i] as Gate;
    gateDeclared = true;
    i += 1;
  }

  const handlers = rest.slice(i);
  if (handlers.length === 0) {
    const detail = gateDeclared
      ? 'a gate alone is not a route'
      : 'a route must declare at least one handler';
    throw new Error(
      `imperative route ${method} ${path} has no handler — ${detail}. ` +
        `Pass (path, ...gates, handler).`,
    );
  }
  // A handler must be a function; a stray non-function in the chain is a typo.
  for (const handler of handlers) {
    if (typeof handler !== 'function') {
      throw new Error(
        `imperative route ${method} ${path} has a non-function handler. ` +
          `The chain is (...middleware, handler), each a function.`,
      );
    }
  }

  return Object.freeze({ method, path, gate, handlers: Object.freeze(handlers as RouteHandler[]) });
}

// Re-base a resolved route under a parent mount path.
function rebaseRoute(route: RouteRecord, parentBase: string): RouteRecord {
  return Object.freeze({
    ...route,
    path: joinPath(parentBase, route.path),
  });
}

type EntityOf = (value: unknown) => CompiledEntity;

// Mount targets: a bare mountable (resolveRoutes), a blueprint (resolveFor
// per application), or a compiled entity.
interface MountableSubrouter {
  resolveRoutes(): Promise<unknown>;
  declarations: unknown[];
  routes: RouteRecord[];
}

interface MountableResolvable {
  resolveFor(entityOf: EntityOf): Promise<RouteRecord[]>;
}

type MountTarget = MountableSubrouter | MountableResolvable | CompiledEntity;

// One ordered declaration recorded by the fluent mount/use/verb calls. Resolution
// drains these into the concrete `routes` table.
type Declaration =
  | { kind: 'imperative'; route: ImperativeRouteRecord }
  | { kind: 'resource' }
  | { kind: 'handler'; prefix: string; fn: RouteHandler }
  | { kind: 'mount'; path: string; target: MountTarget; autoLoad: AutoLoad | null };

export interface Mountable {
  mergeParams: boolean;
  routes: RouteRecord[];
  declarations: Declaration[];
  mount(path: string, target: unknown): Mountable;
  use(path: string, target: unknown): Mountable;
  resource?(): Mountable;
  get(path: string, ...rest: unknown[]): Mountable;
  head(path: string, ...rest: unknown[]): Mountable;
  post(path: string, ...rest: unknown[]): Mountable;
  put(path: string, ...rest: unknown[]): Mountable;
  patch(path: string, ...rest: unknown[]): Mountable;
  delete(path: string, ...rest: unknown[]): Mountable;
  resolveRoutes(): Promise<RouteRecord[]>;
  _handlers?: { prefix: string; fn: RouteHandler }[];
  [key: string]: unknown;
}

interface MakeMountableOptions {
  mergeParams?: boolean;
  entity?: CompiledEntity | null;
  base?: string;
  entityOf?: EntityOf;
}

// A mountable surface (app, router mini-app, entity `r` builder): recording
// is synchronous, resolution drains declarations into `routes` later (entity
// thunks may be async). `resource()` exists only on the per-entity builder.
function makeMountable({
  mergeParams = false,
  entity = null,
  base = '/',
  entityOf = (value: unknown) => value as CompiledEntity,
}: MakeMountableOptions = {}): Mountable {
  const declarations: Declaration[] = [];
  const routes: RouteRecord[] = [];
  let resolution: Promise<RouteRecord[]> | null = null; // the in-flight/resolved finalization promise (idempotent)
  // Diagnostic label so cycle errors can name this router even when it was
  // created bare (no entity name); unique per surface.
  const routerLabel = `router:${++routerSequence}`;

  // Entity-bound mounts under `:<entityName>Id` auto-load that row as
  // `req.<entityName>` for descendant routes (Doc's `/:docId/shares`).
  function makeAutoLoad(path: string): AutoLoad | null {
    if (!entity || typeof entity.name !== 'string') return null;
    const key = entity.name.toLowerCase();
    const param = `${key}Id`;
    return path.includes(`:${param}`) ? { param, entity, key } : null;
  }

  function recordMount(path: string, target: unknown): Mountable {
    if (resolution) {
      throw new Error('cannot mount after routes are resolved — assemble the app before listen()');
    }
    // Function target: a prefix-intercept handler (Express `use` idiom for
    // third-party routers owning sub-paths); never enters the route table.
    if (typeof target === 'function') {
      declarations.push({ kind: 'handler', prefix: normalizePrefix(path), fn: target as RouteHandler });
      return surface;
    }
    const entityCandidate = target as { bind?: unknown; runtime?: unknown };
    if (typeof entityCandidate.bind === 'function' || entityCandidate.runtime) {
      target = entityOf(target);
    }
    declarations.push({ kind: 'mount', path, target: target as MountTarget, autoLoad: makeAutoLoad(path) });
    return surface;
  }

  // Trim trailing slashes so prefix-intercept matches via startsWith.
  function normalizePrefix(prefix: string): string {
    return prefix.replace(/\/+$/, '') || '/';
  }

  const surface = {
    mergeParams,
    routes,
    declarations,
    mount: recordMount,
    use: recordMount,
    // Diagnostic-only; read by describeMountTarget for cycle-error chains.
    _label: routerLabel,
  } as unknown as Mountable;

  // Per-entity builder only: record the five CRUD verbs for this entity+base.
  if (entity) {
    surface.resource = () => {
      if (resolution) {
        throw new Error('cannot declare routes after resolution');
      }
      declarations.push({ kind: 'resource' });
      return surface;
    };
  }

  // Imperative verb methods: `r.get/post/patch/delete(path, ...gates, handler)`.
  // Each records an imperative declaration; at resolution it becomes a route in
  // the SAME table the entity CRUD routes live in — one routing table,
  // discriminated by tail shape.
  for (const [verb, method] of Object.entries(IMPERATIVE_VERBS)) {
    surface[verb] = (path: string, ...rest: unknown[]) => {
      if (resolution) {
        throw new Error('cannot declare routes after resolution');
      }
      // buildImperativeRoute validates synchronously (a route with no handler is
      // a declaration error and must throw at authoring time, not at resolution).
      declarations.push({ kind: 'imperative', route: buildImperativeRoute(method, path, rest) });
      return surface;
    };
  }

  // Drain declarations into `routes`; idempotent (first call caches resolution).
  surface.resolveRoutes = (): Promise<RouteRecord[]> => {
    if (resolution) return resolution;
    // Re-entry while resolving is caught by the per-chain frames inside
    // resolveMount (this surface is pushed below before its body runs).
    const ancestors = currentFrames();
    // Register before entering the run so the parent frame is the caller's
    // top frame (the surface this resolution is nested under), never itself.
    // (The memo guard above means this body registers exactly once.)
    beginFrame(surface);
    // Keep the ancestor chain local to this asynchronous resolution.
    resolution = RESOLUTION_STACK.run([...ancestors, { target: surface, inv: surface }], async () => {
      try {
        for (const decl of declarations) {
          if (decl.kind === 'imperative') {
            routes.push(rebaseRoute(decl.route, base));
          } else if (decl.kind === 'resource') {
            for (const route of resolveResource(entity!, joinPath(base, ''))) {
              routes.push(route);
            }
          } else if (decl.kind === 'handler') {
            // Prefix-intercept handler; does not enter the matchRoute table.
            (surface._handlers ??= []).push({ prefix: decl.prefix, fn: decl.fn });
          } else if (decl.kind === 'mount') {
            for (const route of await resolveMount(decl.path, decl.target, entityOf)) {
              const rebased = rebaseRoute(route, base);
              // Stamp the entity auto-load onto every descendant route so a
              // handler under `/:docId/shares` finds req.doc regardless of how
              // deeply the child router nests.
              routes.push(decl.autoLoad ? Object.freeze({ ...rebased, autoLoad: decl.autoLoad }) : rebased);
            }
          }
        }
        return routes;
      } finally {
        endFrame(surface);
      }
    });
    return resolution;
  };

  return surface;
}

// Cycle detection: resolution recurses and mountables cache in-flight
// promises, so a circular mount graph would deadlock listen() silently.
// Frames are per root chain (AsyncLocalStorage): concurrent roots never see
// each other's frames, so a shared in-flight child is a legal diamond, not
// a cycle. Memoized bodies run under their first-touch chain, so a cycle
// spanning two roots needs the wait edges below: awaiting an in-flight
// sibling must not close a loop back into the current chain.
let routerSequence = 0; // diagnostic labels for bare routers in cycle errors

interface ResolutionFrame {
  target: unknown;
  inv: object;
}

const RESOLUTION_STACK = new AsyncLocalStorage<readonly ResolutionFrame[]>();

// In-flight invocations by token (surface itself when memoized; fresh token
// per entity/blueprint build). Ended as resolutions settle: no stale state.
const IN_FLIGHT = new Map<object, { waitingOn: Set<object>; children: Set<object>; parent: object | null }>();

function currentFrames(): readonly ResolutionFrame[] {
  return RESOLUTION_STACK.getStore() ?? [];
}

function topFrameInv(): object | null {
  const frames = currentFrames();
  return frames.length > 0 ? frames[frames.length - 1].inv : null;
}

// Register under the current top frame; false if already registered.
function beginFrame(inv: object): boolean {
  if (IN_FLIGHT.has(inv)) return false;
  const parent = topFrameInv();
  IN_FLIGHT.set(inv, { waitingOn: new Set(), children: new Set(), parent });
  if (parent) IN_FLIGHT.get(parent)?.children.add(inv);
  return true;
}

function endFrame(inv: object): void {
  const entry = IN_FLIGHT.get(inv);
  if (!entry) return;
  if (entry.parent) IN_FLIGHT.get(entry.parent)?.children.delete(inv);
  IN_FLIGHT.delete(inv);
}

function linkWait(waiterInv: object | null, targetInv: object): void {
  if (waiterInv) IN_FLIGHT.get(waiterInv)?.waitingOn.add(targetInv);
}

function unlinkWait(waiterInv: object | null, targetInv: object): void {
  if (waiterInv) IN_FLIGHT.get(waiterInv)?.waitingOn.delete(targetInv);
}

function describeMountTarget(target: unknown): string {
  const record = target as { _label?: unknown; name?: unknown } | null | undefined;
  if (typeof record?._label === 'string') return record._label;
  if (typeof record?.name === 'string') return `entity:${record.name}`;
  return 'router';
}

// Cycle error naming the resolving chain down to the re-entered target.
function mountCycleError(target: unknown, path: string): Error {
  const chain = [...currentFrames().map((frame) => frame.target), target].map(describeMountTarget).join(' → ');
  return new Error(
    `circular mount detected: ${chain} — '${describeMountTarget(target)}' at mount path '${path}' is still resolving`,
  );
}

// Throw unless `target` is free in this root chain (not an ancestor in flight).
function assertNotResolving(target: unknown, path: string): void {
  if (target != null && typeof target === 'object' && currentFrames().some((frame) => frame.target === target)) {
    throw mountCycleError(target, path);
  }
}

// Throw if awaiting `targetInv` closes a wait loop into the current chain
// (cross-root cycles are invisible to either chain's frames alone).
function assertWaitAcyclic(targetInv: object, target: unknown, path: string): void {
  const chainInvs = new Set(currentFrames().map((frame) => frame.inv));
  const seen = new Set<object>();
  const pending: object[] = [targetInv];
  while (pending.length > 0) {
    const inv = pending.pop() as object;
    if (seen.has(inv)) continue;
    seen.add(inv);
    const entry = IN_FLIGHT.get(inv);
    if (!entry) continue;
    for (const next of entry.waitingOn) {
      if (chainInvs.has(next)) throw mountCycleError(target, path);
      pending.push(next);
    }
    for (const next of entry.children) {
      if (chainInvs.has(next)) throw mountCycleError(target, path);
      pending.push(next);
    }
  }
}

// Run `run` under a fresh frame for `target`, linked as the waiter's await.
async function runFrame<T>(target: unknown, waiterInv: object | null, run: () => Promise<T>): Promise<T> {
  const inv: object = {};
  beginFrame(inv);
  linkWait(waiterInv, inv);
  try {
    return await RESOLUTION_STACK.run([...currentFrames(), { target, inv }], run);
  } finally {
    unlinkWait(waiterInv, inv);
    endFrame(inv);
  }
}

// Resolve one `mount(path, target)` declaration into a flat list of route records
// based under `path`. A router/entity-builder target (anything with its own
// declarations + resolveRoutes) is finalized recursively and its routes re-based;
// a compiled entity target is wired through a fresh per-entity builder so its
// `routes:(r, Entity)=>...` thunk runs (awaited — it may be async).
async function resolveMount(path: string, target: MountTarget, entityOf: EntityOf): Promise<RouteRecord[]> {
  const waiterInv = topFrameInv();
  if (target && typeof (target as { resolveFor?: unknown }).resolveFor === 'function') {
    assertNotResolving(target, path);
    return runFrame(target, waiterInv, async () => {
      const resolved = await (target as MountableResolvable).resolveFor(entityOf);
      return resolved.map((route) => rebaseRoute(route, path));
    });
  }
  if (target && typeof (target as { resolveRoutes?: unknown }).resolveRoutes === 'function' && Array.isArray((target as { declarations?: unknown }).declarations)) {
    // The sub-router tracks itself inside its own resolveRoutes(); reaching it
    // while it is still resolving means the mount graph loops back through it.
    assertNotResolving(target, path);
    assertWaitAcyclic(target, target, path);
    linkWait(waiterInv, target);
    try {
      await (target as MountableSubrouter).resolveRoutes();
    } finally {
      unlinkWait(waiterInv, target);
    }
    return (target as MountableSubrouter).routes.map((route) => rebaseRoute(route, path));
  }
  // Compiled entity: fresh builder per resolution; track identity on the entity.
  assertNotResolving(target, path);
  return runFrame(target, waiterInv, () => buildEntityRoutes(entityOf(target), path, entityOf));
}

// The five CRUD route records for `entity` at `base`; per-verb gates come
// from the entity declaration (no per-mount override).
function resolveResource(entity: CompiledEntity, base: string): RouteRecord[] {
  const resolvedGate = entity.gate;
  const routes: RouteRecord[] = RESOURCE_VERBS.map(({ verb, method, suffix }) =>
    Object.freeze({
      method,
      path: joinPath(base, suffix),
      verb,
      entity,
      gate: resolvedGate[verb],
    }),
  );
  for (const [fieldName, descriptor] of Object.entries(entity.fields ?? ({} as Record<string, FieldDescriptorLike>))) {
    if (descriptor.kind === 'crdt' && descriptor.type === 'text') {
      routes.push(Object.freeze({
        method: 'POST',
        path: joinPath(base, `/:id/${fieldName}/apply`),
        verb: 'fieldApply',
        fieldName,
        entity,
        gate: resolvedGate.update,
      }));
    }
  }
  return routes;
}

// Wire one entity at `base` through its routes thunk (awaited; may be async),
// or the default `r.resource()` when the entity omits `routes`.
async function buildEntityRoutes(entity: CompiledEntity, base: string, entityOf: EntityOf): Promise<RouteRecord[]> {
  const r = makeMountable({ entity, base, entityOf });
  if (typeof entity.routes === 'function') {
    await entity.routes(r, entity);
  } else {
    r.resource!();
  }
  await r.resolveRoutes();
  return r.routes;
}

export { makeMountable };

// router(opts) — a mini-app mounted bare into a parent app with
// `app.mount(path, router)`. `{ mergeParams: true }` lets a child read a parent
// path param. A router resolves its routes relative to its own base ('/') and is
// re-based when mounted.
export function router(options: any = {}) {
  const mergeParams = options.mergeParams === true;
  const surface = makeMountable({ mergeParams });
  // A router is a reusable declaration blueprint. Each parent application
  // resolves a private instance with that application's entity registry, so a
  // cached route can never retain another application's database-bound facade.
  surface.resolveFor = async (entityOf: any) => {
    const instance = makeMountable({ mergeParams, entityOf });
    instance.declarations.push(...surface.declarations);
    await instance.resolveRoutes();
    return instance.routes;
  };
  return surface;
}

