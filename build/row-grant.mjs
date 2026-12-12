// The row grant's RUNTIME half — the second default-on auth layer (SPEC §6).
//
// Two default-on auth layers protect every request. The route GATE (route-gate.mjs)
// decides admission to a route from the request principal. The row GRANT decides,
// per row, what the principal may DO with it. The grant itself has two halves:
//
//   - the SQL scope (scope-sql.mjs / bindReadScope) — which rows are VISIBLE; and
//   - the `.can` capability body — given a visible row, which capabilities
//     (read / write / subscribe / admin) the principal holds on it.
//
// This module runs the `.can` half. It builds the entity's `is` checks bound to a
// concrete { row, principal }, runs the grant clause's `.can` body through the
// await-backstop (resolveDecision), and returns the conferred capability set. The
// HTTP dispatcher calls mayVerb on every admitted verb so a principal who passed
// the route gate still cannot write a row it does not own — no second auth path,
// the grant runs every verb.

import { check, resolveDecision } from './check.mjs';

import { read, write, subscribe, admin } from './grant.mjs';

import { getLog } from './log.mjs';
import { isRuntimeGrantClause } from './scope.mjs';
import { operationCategory } from './operation.mjs';

// Entity declarations are compiled once and their grant thunk is immutable for
// the lifetime of that declaration. Runtime membership overlays replace the
// entity's `grant` property, so the declaration reference is also the cache
// invalidation key. The row-auth path asks for the grant several times while
// admitting one row (inheritance detection, own-can detection, and capability
// evaluation); resolve the thunk once and reuse its clauses across those asks.
// A WeakMap keeps this cache bounded by the entity records themselves.
const GRANT_CLAUSES_CACHE = new WeakMap                                                    ();

// One authorization WALK = one top-level mayRow/rowCapabilities call. The cycle
// guard and the ancestor-row memo are per-call, never module-global: a global
// visited set would reject a later legitimate request, and a stale memo could
// outlive a row change. Passing the same walk down an inherit chain is what makes
// a cycle fail closed (deny) instead of overflowing the stack, and what makes a
// diamond/multi-hop check load each ancestor row at most once.






                                                            



function newAuthzWalk()            {
  return {
    mayRowVisiting: new Set(),
    rowCapsVisiting: new Set(),
    ancestorRows: new Map(),
    contributesVisiting: new Set(),
    contributesMemo: new Map(),
    cycleDetected: false,
  };
}

// Stable per-object identity for records and rows that have no id. Rows WITH an
// id key by that id so two hydrations of the same row share one memo entry; two
// different rows with no id stay distinct via a WeakMap-assigned token.
const IDENTITY_KEYS = new WeakMap                ();
let nextIdentityKey = 1;
function identityKey(value        )         {
  let key = IDENTITY_KEYS.get(value);
  if (key === undefined) {
    key = `o${nextIdentityKey += 1}`;
    IDENTITY_KEYS.set(value, key);
  }
  return key;
}

function rowKey(record              , row         )         {
  const id = (row                                       )?.id;
  const rowPart = row !== null && typeof row === 'object'
    ? (id === null || id === undefined ? identityKey(row) : `id:${String(id)}`)
    : `primitive:${String(row)}`;
  return `${identityKey(record)}\u0000${rowPart}`;
}

// A check-registry entry as the runtime half sees it. `run` is the per-row
// boolean face; `harvest` belongs to the scope compiler (not consumed here).





// A field descriptor's access seam (the field `.can(fn)` body) — same shape as
// field.ts's access, kept local so this module stays decoupled from the
// descriptor constructors.


// The inherit directive (`inherit(Parent, { via })`) as the runtime sees it.
// `childCan` is the optional child capability refinement; `.where(...)` is
// compile-only (harvested into the child's read-scope) and has no runtime half.






// The compiled entity record the row-grant reads: name, the unified check
// registry, the declared fields (for the field `.can` seam), and the runtime
// (needed to resolve an inherit-child's parent entity object).








// The capability decision a grant body confers: granted + the token set (or a
// denial). `is` is the bound check proxy the `.can` body destructured.









// A declaration may resolve to a bare, already-decided `grant(...)`/`deny(...)`
// object instead of a clause array (`grant: () => grant(read, subscribe)`).
// It is a complete capability opinion, not a scope and not an inherit directive.
// Recognize it structurally but narrowly: a boolean `granted` plus an explicit
// capability list for an admission, or `granted: false` with a denial reason.
function bareGrantDecision(value         )                       {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const decision = value                                                 ;
  if (typeof decision.granted !== 'boolean') return null;
  if (decision.granted === true && !Array.isArray(decision.capabilities)) return null;
  return value                 ;
}

// The runtime `.can` body on a clause — a function receiving `{ is, entity }`
// and returning a grant()/deny() decision. The declaration-facing type of a
// clause (scope.ts) types `.can` as the chaining builder; the RUNTIME clause's
// `.can` is this body, so the call site lowers it explicitly.



// Build the `is` proxy the .can body destructures: each entity check, bound to
// this row + principal, wrapped as an awaitable check so `await is.owner()`
// works and an un-awaited use is caught by the backstop. An undeclared role is
// a thrown error (fail closed) rather than a silent false.
function makeIs(entityRecord              , row         , principal         )                              {
  const is                              = {};
  const { runtime } = entityRecord;
  for (const [role, entry] of Object.entries(entityRecord.registry ?? {})) {
    const run = entry.run;
    if (run) {
      is[role] = check(() => run({ entity: row, principal, runtime }), { name: role });
    }
  }
  return is;
}

// Bind `is` checks along the whole inherit chain: each entity's registry
// checks bound to THAT entity's row (child row, parent row, grandparent row…),
// loaded hop by hop through the declared `via` FKs. Collision rule (deterministic):
// overlay root-first, so the NEAREST entity wins a duplicate check name — the
// declaring entity's own check shadows an ancestor's, a nearer ancestor shadows
// a farther one (the prior one-hop own-over-parent overlay, extended per hop).
// Only the checks a body actually names are ever run; binding never auto-runs
// a check. A missing ancestor row/record or a cycle returns null (deny).
function makeChainIs(entityRecord              , row         , principal         )                                     {
  const walk = newAuthzWalk();
  const seen = new Set              ();
  const pairs                                                = [];
  let current               = entityRecord;
  let currentRow          = row;
  while (true) {
    if (seen.has(current)) return null;
    seen.add(current);
    pairs.push({ record: current, row: currentRow });
    const inherited = inheritedGrant(current);
    if (!inherited) break;
    const parentRecord = resolveInheritedParent(current, inherited)                       ;
    if (!parentRecord) return null;
    let parentRow         ;
    try { parentRow = inheritedParentRow(current, currentRow, principal, walk); } catch { return null; }
    if (parentRow == null) return null;
    current = parentRecord;
    currentRow = parentRow;
  }
  const is                              = {};
  for (let index = pairs.length - 1; index >= 0; index -= 1) {
    Object.assign(is, makeIs(pairs[index].record, pairs[index].row, principal));
  }
  return is;
}

// Protecting annotations are authorization subjects of the owning entity,
// resolved through the same chain-bound checks + decision backstop — no
// policy evaluator beside Workbench authorization.
export async function protectingAnnotationCapabilities(
  entityRecord              ,
  row         ,
  annotation         ,
  access         ,
  principal         ,
)                              {
  if (typeof access !== 'function') return { granted: false, capabilities: [] };
  try {
    const accessFn = access                 ;
    const is = makeChainIs(entityRecord, row, principal);
    if (!is) return { granted: false, capabilities: [] };
    let decision                           ;
    await resolveDecision(
      async () => {
        decision = (await accessFn({ is, entity: row, annotation }))                             ;
        return decision?.granted === true;
      },
      [],
      { where: `the protecting annotation access body on entity('${entityRecord.name}')` },
    );
    if (!decision || decision.granted !== true || !Array.isArray(decision.capabilities)) {
      return { granted: false, capabilities: [] };
    }
    return { granted: true, capabilities: decision.capabilities };
  } catch {
    // A throwing access body fails THIS span closed (inline placeholder),
    // mirroring row admission's catch-all deny; the exception text is NOT
    // logged — it can embed row/annotation data.
    getLog().debug('auth', 'protecting annotation access failed; denying span', {
      entity: entityRecord.name,
    });
    return { granted: false, capabilities: [] };
  }
}

// Run the grant clause's `.can` body (through resolveDecision, so an
// un-awaited check fails closed) and return { granted, capabilities }. The
// read-scope already decided visibility; the .can body decides capabilities.
export async function rowCapabilities(
  entityRecord              ,
  row         ,
  principal         ,
  walk            = newAuthzWalk(),
)                       {
  // Cyclic inherit graphs fail closed; the (entity,row) guard tracks only the
  // current stack, so a diamond revisiting an ancestor after return is fine.
  const key = rowKey(entityRecord, row);
  const deny = ()              => ({ granted: false, capabilities: [], is: makeIs(entityRecord, row, principal) });
  if (walk.cycleDetected || walk.rowCapsVisiting.has(key)) {
    walk.cycleDetected = true;
    return deny();
  }
  walk.rowCapsVisiting.add(key);
  try {
    // An inherit-child's grant is an `inherit` directive, not a runtime clause:
    // load the parent row via `via` and run the PARENT's `.can`, exactly as
    // `mayRow` does (D1) — otherwise no-`.can` child fields would read
    // {granted:false} defaults (§6 strong-inherit trap). One resolution path.
    const inherited = inheritedGrant(entityRecord);
    if (inherited) {
      // A child `.can` refines the inherited authority instead of replacing it:
      // run it against the child row and intersect its capabilities with the
      // parent's (a scope-only parent contributes none, so the child decides).
      if (typeof inherited.childCan === 'function') {
        const decision = await inheritChildCapabilities(entityRecord, row, principal, walk);
        return walk.cycleDetected ? deny() : decision;
      }
      const parentRow = inheritedParentRow(entityRecord, row, principal, walk);
      if (!parentRow) return deny();
      const parentRecord = resolveInheritedParent(entityRecord, inherited)                ;
      const decision = await rowCapabilities(parentRecord, parentRow, principal, walk);
      return walk.cycleDetected ? deny() : decision;
    }
    // Resolve through the SAME `grantClauses` the sibling resolvers use
    // (hasOwnCanGrant / inheritedGrant). A grant may be a function (a thunk
    // returning the clause array) OR a bare clause array — `owner.only()` returns
    // the array directly, and the compile half (resolveGrantClauses) already
    // accepts that shape. Resolving it here too is one reconciliation path: the
    // handwritten thunk and the `owner.only()` expansion run the identical code.
    // Inherit directives were handled and returned above.
    const clauses = grantClauses(entityRecord);
    const is = makeIs(entityRecord, row, principal);
    // A bare decision is honored EXACTLY: its granted flag and capability list
    // are the whole authority. `grant(read, subscribe)` never implies write or
    // admin, and a scope-only array is never silently inferred from it.
    const bare = bareGrantDecision(clauses);
    if (bare) {
      return bare.granted
        ? { granted: true, capabilities: bare.capabilities, is }
        : { granted: false, capabilities: [], is };
    }
    // A scope-only grant confers exactly the read-class capabilities. Keeping
    // this here (not just in mayRow) is what makes fieldCapabilities agree: a
    // field with no own `.can` strong-inherits these, so row reads and field
    // reads share one authority while every write stays denied.
    if (isScopeOnlyClauses(clauses)) {
      return { granted: true, capabilities: SCOPE_ONLY_CAPABILITIES, is };
    }
    const clause = Array.isArray(clauses)
      ? clauses.find((c) => isRuntimeGrantClause(c))
      : null;
    if (!clause) return { granted: false, capabilities: [], is };

    // resolveDecision awaits the body once and rejects an escaped (un-awaited)
    // check; here the body returns a grant()/deny() object, not a boolean, so we
    // run the body directly under the same backstop by inspecting its result.
    let decision                           ;
    await resolveDecision(
      async () => {
        decision = await (clause.can                                )({ is, entity: row });
        // hand the backstop a boolean so its thenable-escape check applies to the
        // body's control flow, not to the grant object it returns.
        return decision.granted;
      },
      [],
      { where: `the .can grant body on entity('${entityRecord.name}')` },
    );
    const grantDecision = decision                 ;
    const result = grantDecision.granted
      ? { granted: true, capabilities: grantDecision.capabilities ?? [] }
      : { granted: false, capabilities: [] };
    return { ...result, is };
  } finally {
    walk.rowCapsVisiting.delete(key);
  }
}

// Run a child's `inherit(Parent, { via }).can(fn)` refinement. The parent's
// resolved decision is passed as `defaults` (the same seam field `.can` uses),
// and the resulting capabilities are the INTERSECTION with the parent's — the
// child can only take authority away, never widen it. A scope-only parent
// contributes no capabilities, so the child body is then the capability
// authority over an already scope-visible row. Checks are built from the
// CHILD's registry/row; the parent's are evaluated in rowCapabilities.


// Does this record (or the inherit chain it delegates to) actually CONFER
// capabilities? Distinguishes "scope-only parent, no capability opinion" from
// "parent's .can denied" — a denied parent must never be re-granted by a child
// refinement. A cycle fails closed (no authority contributed).
function contributesCapabilities(record              , walk            = newAuthzWalk())          {
  const key = identityKey(record);
  const cached = walk.contributesMemo.get(key);
  if (cached !== undefined) return cached;
  // A cycle in the inherit graph contributes no authority. `visiting` tracks
  // only the current stack, so a diamond that reaches this record from two
  // branches is resolved once and then served from `memo` (not mistaken for a
  // cycle).
  if (walk.contributesVisiting.has(key)) {
    walk.cycleDetected = true;
    return false;
  }
  walk.contributesVisiting.add(key);
  let result = false;
  try {
    if (hasOwnCanGrant(record)) {
      result = true;
    } else {
      const inherited = inheritedGrant(record);
      if (!inherited) {
        result = false;
      } else if (typeof inherited.childCan === 'function') {
        result = true;
      } else {
        const parent = resolveInheritedParent(record, inherited)                       ;
        result = parent ? contributesCapabilities(parent, walk) : false;
      }
    }
  } finally {
    walk.contributesVisiting.delete(key);
  }
  walk.contributesMemo.set(key, result);
  return result;
}

async function inheritChildCapabilities(
  entityRecord              ,
  row         ,
  principal         ,
  walk            = newAuthzWalk(),
)                       {
  const is = makeIs(entityRecord, row, principal);
  const denied = ()              => ({ granted: false, capabilities: [], is });
  if (walk.cycleDetected) return denied();
  const inherited = inheritedGrant(entityRecord);
  const childCan = inherited?.childCan                              ;
  if (!inherited || typeof childCan !== 'function') return denied();

  const parentRow = inheritedParentRow(entityRecord, row, principal, walk);
  if (!parentRow) return denied();
  const parentRecord = resolveInheritedParent(entityRecord, inherited)                ;
  const parent = await rowCapabilities(parentRecord, parentRow, principal, walk);
  if (walk.cycleDetected) return denied();
  // A parent that has a capability opinion and DENIED stays denied — the child
  // may only narrow, never re-grant. A scope-only parent has no such opinion.
  if (contributesCapabilities(parentRecord, walk) && !parent.granted) return denied();
  if (walk.cycleDetected) return denied();

  let childDecision                           ;
  await resolveDecision(
    async () => {
      childDecision = await childCan({ is, entity: row }, parent);
      return childDecision.granted;
    },
    [],
    { where: `the inherit .can grant body on entity('${entityRecord.name}')` },
  );
  if (!childDecision || childDecision.granted !== true || !Array.isArray(childDecision.capabilities)) return denied();
  const childCapabilities                        = childDecision.capabilities;

  const capabilities = parent.granted
    ? parent.capabilities.filter((capability) => childCapabilities.includes(capability))
    : childCapabilities;
  return { granted: true, capabilities, is };
}

// The capability each CRUD verb requires, derived through the SINGLE
// operation-category normalizer (operation.ts, S5/A1): verb → category → the
// capability that GRANTS it. Reads (list/read) need `read`; mutations
// (create/update/remove) need `write`; live re-authorization needs `subscribe`;
// management (admin) needs `admin`. This is the allowlist: a verb names the
// capability that GRANTS it, never a condition that denies it. Categories with
// no row-grant capability (execute/search/blob-read) and unknown verbs have NO
// entry and therefore fail closed in mayVerb.
const CATEGORY_CAPABILITY                                       = Object.freeze({
  read,
  subscribe,
  create: write,
  update: write,
  delete: write,
  administrative: admin,
});

// The capability a category confers — throwing here means a verb was mapped to
// a category with no row-grant capability, an authoring bug, not a runtime
// denial (the seven verbs below all resolve).
function capabilityFor(verb        )             {
  const category = operationCategory(verb);
  const required = CATEGORY_CAPABILITY[category.operation];
  if (!required) {
    throw new Error(
      `operation '${verb}' maps to category '${category.operation}', which has no ` +
        `row-grant capability (fail closed — likely a missing category→capability entry).`,
    );
  }
  return required;
}

export const VERB_CAPABILITY                                       = Object.freeze({
  list: capabilityFor('list'),
  read: capabilityFor('read'),
  create: capabilityFor('create'),
  update: capabilityFor('update'),
  remove: capabilityFor('remove'),
  subscribe: capabilityFor('subscribe'),
  admin: capabilityFor('admin'),
});

// A scope-only grant (`scope(predicate)` with NO `.can`) declares row VISIBILITY
// through the SQL read-scope and nothing else. It is NOT an implicit CRUD grant:
// the framework must never invent a write capability the author did not confer.
// The ONLY authority such a grant carries is read-class — the row was admitted
// to the result set by its scope, so list/read/subscribe stay coherent with the
// visible set; create/update/remove/admin are denied because no capability
// confers them. These three decision surfaces share this ONE constant:
// `rowCapabilities` (what the row confers), `fieldCapabilities` (which inherits
// it for fields with no own `.can`), and `mayRow` (the transport admission).
const SCOPE_ONLY_CAPABILITIES                        = Object.freeze([read, subscribe]);

// True when the resolved grant is a clause array with a scope predicate but no
// runtime `.can` body. An empty/absent grant is NOT scope-only (it denies); an
// inherit directive is handled by its own recursion before this is consulted.
function isScopeOnlyClauses(clauses         )          {
  return Array.isArray(clauses)
    && !clauses.some((c) => isRuntimeGrantClause(c))
    && clauses.some((c) => c && typeof (c                           ).predicate === 'function');
}

// True iff the entity's grant carries its OWN `.can` body (a scope(...).can(fn)
// clause). Inherit children (grant is an `inherit` directive) and scope-only
// grants have NO own `.can`; mayRow owns those cases before falling through to
// mayVerb for entities with an own runtime capability body.
function grantClauses(entityRecord              )          {
  const declaration = entityRecord.grant;
  const cached = GRANT_CLAUSES_CACHE.get(entityRecord);
  if (cached && cached.declaration === declaration) return cached.clauses;

  // Preserve the existing method-call `this` value for unusual declaration
  // thunks that inspect their entity receiver.
  const clauses = typeof declaration === 'function'
    ? (declaration                                   ).call(entityRecord)
    : declaration;
  GRANT_CLAUSES_CACHE.set(entityRecord, { declaration, clauses });
  return clauses;
}

export function hasOwnCanGrant(entityRecord              )          {
  const grant = grantClauses(entityRecord);
  // A bare decision carries its own capability opinion (even a denial), so an
  // inherit-child refinement must treat it as authority it may narrow, never
  // as a scope-only parent with no opinion of its own.
  return bareGrantDecision(grant) !== null
    || (Array.isArray(grant) && grant.some((c) => isRuntimeGrantClause(c)));
}

export function inheritedGrant(entityRecord              )                          {
  const grant = grantClauses(entityRecord);
  return grant && (grant                         ).inherit ? grant                     : null;
}

// True iff the principal holds the capability `verb` requires on this row. The
// dispatcher calls this on every admitted verb (the row grant runs every verb,
// regardless of the route gate). An unknown verb fails closed.
export async function mayVerb(
  entityRecord              ,
  verb        ,
  row         ,
  principal         ,
)                   {
  const required = VERB_CAPABILITY[verb];
  if (!required) return false;
  const decision = await rowCapabilities(entityRecord, row, principal);
  if (!decision.granted) {
    getLog().debug('auth', `${verb} denied`, { entity: entityRecord.name, id: rowId(row), principal: principalId(principal), verb, reason: 'grant returned no capabilities' });
    return false;
  }
  const allowed = decision.capabilities.includes(required);
  if (!allowed) {
    getLog().debug('auth', `${verb} denied`, { entity: entityRecord.name, id: rowId(row), principal: principalId(principal), verb, reason: `missing ${required.capability}` });
  }
  return allowed;
}

function rowId(row         )          {
  return (row                                              )?.id;
}

function principalId(principal         )          {
  const p = principal                                             ;
  return p?.id ?? 'anon';
}

// The one row-authorization decision every transport consumes (`mayRow` below):
// inherit → recurse into the parent's decision via the FK row; scope-only →
// read-class verbs only (a scope predicate is NOT a CRUD grant); own `.can` →
// mayVerb inside try/catch, fail CLOSED on throw. Callers own the deny rendering
// (403/skip/error) — the decision is uniform. `authz` optionally overrides the
// mayVerb engine (live delivery injects its own; REST uses the default).
function inheritedParentRow(entityRecord              , row         , principal         , walk            )          {
  const inherited = inheritedGrant(entityRecord);
  if (!inherited) return null;
  const parentId = (row                                              )?.[inherited.via];
  if (parentId == null) return null;
  const parentRecord = resolveInheritedParent(entityRecord, inherited);
  if (typeof (parentRecord                                             )?.findById !== 'function') return null;
  // Per-call ancestor memo: a diamond or a multi-hop chain re-uses the first
  // findById result (including a null miss) instead of re-querying the same FK.
  // The key names both the parent record and the FK id; principal is fixed for
  // one walk, so it needs no place in the key.
  const memo = walk?.ancestorRows;
  const key = `${identityKey(parentRecord          )}\u0000${String(parentId)}`;
  if (memo?.has(key)) return memo.get(key);
  const found = (parentRecord                                                             ).findById(String(parentId), principal);
  memo?.set(key, found ?? null);
  return found;
}

function resolveInheritedParent(entityRecord              , inherited                  )          {
  const parent = inherited.inherit;
  const { runtime } = entityRecord;
  return runtime ? (runtime                                              ).entityOf(parent) : parent;
}



export async function mayRow(
  entityRecord              ,
  verb        ,
  row         ,
  principal         ,
  authz            = mayVerb,
  walk            = newAuthzWalk(),
)                   {
  // Cycle guard on the (entity, row) pair currently on the recursion stack.
  // A cyclic inherit graph denies the verb instead of recursing forever; a
  // diamond that revisits an ancestor after it returned is not a cycle because
  // the identity is removed in `finally`.
  const key = rowKey(entityRecord, row);
  if (walk.cycleDetected || walk.mayRowVisiting.has(key)) {
    walk.cycleDetected = true;
    return false;
  }
  walk.mayRowVisiting.add(key);
  try {
    if (entityRecord.grant == null) return false;
    // A bare `grant(...)`/`deny(...)` decision is already resolved: apply its
    // exact capability list to this verb directly, even when a caller injects
    // its own mayVerb — the capability tokens are the one authority.
    const bare = bareGrantDecision(grantClauses(entityRecord));
    if (bare) {
      const required = VERB_CAPABILITY[verb];
      return bare.granted === true && required !== undefined && bare.capabilities.includes(required);
    }
    const inherited = inheritedGrant(entityRecord);
    if (inherited) {
      const parentRow = inheritedParentRow(entityRecord, row, principal, walk);
      if (!parentRow) return false;
      const parentRecord = resolveInheritedParent(entityRecord, inherited)                ;
      const parentAdmitted = await mayRow(parentRecord, verb, parentRow, principal, authz, walk);
      if (walk.cycleDetected || !parentAdmitted) return false;
      // An inherit child with its own `.can` must additionally pass that
      // refinement (its capabilities are already intersected with the
      // parent's); a plain inherit is unchanged — one recursion, no new path.
      if (typeof inherited.childCan === 'function') {
        const decision = await inheritChildCapabilities(entityRecord, row, principal, walk);
        if (walk.cycleDetected || !decision.granted) return false;
        const required = VERB_CAPABILITY[verb];
        return required ? decision.capabilities.includes(required) : false;
      }
      return true;
    }
    if (!hasOwnCanGrant(entityRecord)) {
      // Fail CLOSED on writes: a `scope(predicate)` with no `.can` never
      // silently admits create/update/remove (or admin). It admits only the
      // read-class verbs its read-scope visibility implies, using the SAME
      // capability set rowCapabilities/fieldCapabilities report for this row.
      if (!isScopeOnlyClauses(grantClauses(entityRecord))) return false;
      const required = VERB_CAPABILITY[verb];
      return required ? SCOPE_ONLY_CAPABILITIES.includes(required) : false;
    }
    return await authz(entityRecord, verb, row, principal);
  } catch {
    return false;
  } finally {
    walk.mayRowVisiting.delete(key);
  }
}

// Field-level capability authority (SPEC §6 — one auth engine). A field
// WITHOUT `.can` strong-inherits the row grant (returns `defaults`). A field
// WITH `.can` runs `access({ is }, defaults)`: `is` binds checks along the
// whole inherit chain (makeChainIs, nearest-wins), and when the row chain
// CONTRIBUTES capability authority (own `.can`, bare decision, or an inherit
// refinement — contributesCapabilities), the field decision is INTERSECTED
// with `defaults`: every contributing ancestor refinement must hold, and a
// child field can never regain a capability an ancestor denied. A scope-only
// chain contributes no authority, so the field body alone decides there.
// Principal-absent (null) = trusted query API = bypassed, mirroring `mayVerb`.
export async function fieldCapabilities(
  entityRecord              ,
  fieldName        ,
  row         ,
  principal         ,
)                              {
  const { is: _inheritedIs, ...defaults } = await rowCapabilities(entityRecord, row, principal);
  const access = entityRecord.fields?.[fieldName]?.access;
  if (!access) return defaults;                       // strong-inherit row grant
  const accessFn = access                 ;
  const is = makeChainIs(entityRecord, row, principal);
  if (!is) return { granted: false, capabilities: [] }; // broken/cyclic inherit chain denies
  let decision                           ;
  await resolveDecision(
    async () => {
      decision = (await accessFn({ is, entity: row }, defaults))                 ;
      return decision?.granted === true; // undefined-returning body: backstop sees false, denied below
    },
    [],
    { where: `the field .can body on entity('${entityRecord.name}').${fieldName}` },
  );
  if (!decision || decision.granted !== true || !Array.isArray(decision.capabilities)) {
    return { granted: false, capabilities: [] };
  }
  if (contributesCapabilities(entityRecord)) {
    if (!defaults.granted) return { granted: false, capabilities: [] };
    return { granted: true, capabilities: decision.capabilities.filter((capability) => defaults.capabilities.includes(capability)) };
  }
  return { granted: true, capabilities: decision.capabilities };
}

// True iff the principal holds `capability` (read|write) on this field of this
// row. Runs the field's `.can` pipeline (or the strong-inherited row grant when
// the field has no `.can`).
export async function mayFieldOp(
  entityRecord              ,
  fieldName        ,
  capability            ,
  row         ,
  principal         ,
)                   {
  const decision = await fieldCapabilities(entityRecord, fieldName, row, principal);
  if (!decision.granted) return false;
  return decision.capabilities.includes(capability);
}

// The ONE row-admission decision every admission path asks: given a materialized
// row, does `principal` hold the requested operation on it? The operation is a
// named whole — either a row VERB (mayRow: create/update/remove/read/...) or a
// FIELD operation (mayFieldOp: the `capability` on the named field) — never a
// set of orthogonal flags. An absent row is a denial (fail closed): every
// admission site already treated a missing row as deny, just spelled differently
// (`!row`, `!!row &&`, `!admissionRow ||`, `row &&`), so the helper owns that
// default once. A site that genuinely needs a different absent-row policy (the
// create-history move admits a missing anchor; the remove handler short-circuits
// the Invitation fallback on a missing row) keeps that decision at its own site
// and passes a present row only.




export async function admitRow(request                 )                   {
  const { entity, row, principal } = request;
  if (!row) return false;
  if (request.kind === 'fieldOp') {
    try {
      return await mayFieldOp(entity, request.fieldName, request.capability, row, principal);
    } catch {
      return false; // throwing field body denies at this boundary too
    }
  }
  return mayRow(entity, request.verb, row, principal);
}
