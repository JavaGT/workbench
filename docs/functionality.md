# Functionality reference (public app API)

This document describes **shipped, public** library functionality: what you import
from `workbench` and `@workbench/client`, and the major optional seams apps engage
when constructing the app (`workbench({ … })`, `.auth()`, jobs, blobs).

- Domain nouns: **[CONTEXT.md](../CONTEXT.md)**  
- Design rules: **[AGENTS.md](../AGENTS.md)**  
- Module map: **[architecture-map.md](architecture-map.md)**  
- Server-only helpers: `import … from 'workbench/server'`

Package entrypoints (`package.json` `exports`):

| Entrypoint | Runtime file |
| --- | --- |
| `.` (`workbench`) | `build/index.mjs` |
| `@workbench/client` | `workbench-client.mjs` (staged from `public/`) — lean, see below |
| `./server` (`workbench/server`) | `build/server.mjs` |
| `@workbench/annotated-text` | `build/annotated-text-public.mjs` |
| `@workbench/annotated-text/http` | `public/workbench-client-annotated-http.mjs` |
| `@workbench/annotated-text/annotated-text-coords` | `public/workbench-annotated-text-coords.mjs` |
| `@workbench/annotated-text/annotated-text-authoring` | `build/annotated-text-authoring-public.mjs` |

### Installing the packages

Run `bun scripts/pack-packages.mjs` in the Workbench checkout. Copy the
core and client archives from `dist-packages/` into your app's `vendor/`
directory. From the app directory, install the matching versions together.

```sh
bun add ./vendor/workbench-0.1.3.tgz ./vendor/workbench-client-0.1.3.tgz
```

For annotated documents, follow the [three-package install](package-split.md#consumer-install-tarball-pins).

Status: **implemented** (green `bun test` suite). Prefer this guide and running
samples over historical roadmap wording in older SPEC sections.

---

## 1. App assembly

### `workbench(options)` (default export)

Creates a chainable app.

```js
import workbench from 'workbench';

const app = workbench({
  db: 'app.db',              // string path, ':memory:', or DatabaseSync
  // jobs: { sharedSecret: '…' },
  // blobs: { root: '.blobs' },
  // migrations: […],
  // requireEnv: ['MY_KEY'],
  // logRetentionDays: 30,   // optional; disabled by default
});

app.mount('/notes', Note)
  .auth()                    // optional: /auth/* login surface
  .listen(3000);             // or .listen() → config.port (default 3000)

await app.ready;             // the same promise returned by app.start()
```

For a worker, test harness, or command-line program that needs the application
without HTTP, assemble it and call `await app.start()`. Starting headless is a
final transport choice: create a fresh app if HTTP is needed later.

| Option | Purpose |
| --- | --- |
| `db` | Engage SQLite persistence; framework runs entity + framework DDL |
| `schema` | `defineSqliteSchema()` result. It owns each named entity main table; Workbench verifies its exact physical shape, generates only unowned supporting tables, and runs migrations afterward. |
| `jobs` | Engage job-queue substrate (`sharedSecret` required) |
| `blobs` | Blob store root for binary fields / `POST /blobs` |
| `migrations` | Versioned schema migrations at startup |
| `actions` | Explicitly authorized custom actions with in-transaction handlers and projections |
| `requireEnv` | Fail closed at construction if env vars missing |
| `blobReapIntervalMs`, `blobReapTtlMs` | Pending-blob cleanup cadence (> 0) and age (≥ 0) |
| `logRetentionDays`, `logRetentionIntervalMs` | Durable-log age (≥ 0; `0` disables) and cadence (> 0) |

### Chain methods (common)

| Method | Purpose |
| --- | --- |
| `.mount(path, Entity)` | Mount entity CRUD (+ entity `routes`) |
| `.auth(opts?)` | Mount framework `/auth` routes (login, logout, passkey/TOTP when used) |
| `.static(urlPath, dir)` | Serve static files |
| `.use(prefix, handler)` | Imperative middleware/handler mount |
| `.start()` | Start schema, kernel, recovery, maintenance, and clocks without opening HTTP |
| `.listen(port?, opts?)` | Open HTTP + live `/events`; opts include `principalOf`, rate limits, CORS |
| `.onShutdown(name, fn, { timeoutMs }?)` | Register ordered cleanup with a deadline |
| `.shutdown()` | Stop ingress, run cleanup, and drain accepted writes; process signals call it automatically |
| `.ready` | `undefined` before start; then the singular promise identical to `.start()` |

Registered actions are for domain verbs that do not fit generated entity CRUD.
Each declaration requires `authorize`, runs its event-producing `handler` inside
the durable transaction, and may provide synchronous `projections` that commit
atomically with the log, cursor, and action receipt. Handlers return events only;
direct row writes belong in projection consumers.

#### Protected artefact store

A registered action may additionally declare a bounded protected-artefact store:

```js
{
  type: 'observation.commit',
  authorize,
  protectedArtefacts: { tables: ['SpeakerObservation'] },
  handler({ payload, protectedArtefact, now }) {
    protectedArtefact.write('SpeakerObservation', {
      id: payload.observationId, profileId: payload.profileId,
      vector: payload.vector, createdAt: now,
    });
    return {
      events: [{
        type: 'observation.committed', scope,
        data: { observationId: payload.observationId, profileId: payload.profileId },
      }],
      // REQUIRED: the receipt stores this, never the request payload.
      canonicalPayload: { observationId: payload.observationId, profileId: payload.profileId },
    };
  },
}
```

The handler receives a transaction-bound `protectedArtefact` capability
(`write` / `erase`) restricted to exactly the declared application-owned tables.
Protected writes and erasures join the action's own commit: any failure rolls
back the store row together with the log, cursor, projection, and receipt, and a
deduped retry never reruns them. Erasure is a permanent hard `DELETE`; the
payloads never enter `_Log`, receipts, snapshots, live delivery, undo history,
or exports — the event data and the returned `canonicalPayload` (required, so
the receipt's `actionData` cannot carry the request payload) carry only the
non-sensitive IDs and provenance needed to reference each artefact. The
capability cannot reach Workbench package tables or undeclared application
tables (no triggers, foreign keys, views, or temp shadows), closes when the
handler returns, and requires single dispatch plus a durable database. Protected
store tables are ordinary app-declared tables the app keeps out of its snapshot
and export declarations.

Generated `Entity.create` actions accept an optional non-empty text `id`. When
present, that caller-owned id is preserved in the committed event and projected
row; when absent, Workbench generates a UUID. This lets optimistic clients keep
one stable identity without giving them control of readonly ownership fields.

HTTP requests and live `/events` subscriptions both wait for this readiness
promise, so neither can observe a partly prepared schema or authorization engine.

### `router()`

Imperative router for hand-written routes (auth boundaries, custom verbs):

```js
import { router, allowAnonymous } from 'workbench';
const r = router();
r.post('/login', allowAnonymous(), async (req, res) => { /* … */ });
```

### `matchRoute`, `serveStatic`

HTTP utilities for custom servers or static directories (also used by the framework).

### Fetch/Bun serving, failure outcomes, and schema report

| API | Purpose |
| --- | --- |
| `createFetchHandler`, `createBunServerHandlers`, `createBunWebSocketAdapter` | Standard `Request → Promise<Response>` handler and its Bun server/WebSocket adapters — the same HTTP/auth spine, not a second one |
| `FAILURE_CATEGORIES`, `failure`, `failureOutcome`, `forbidden`, `isWorkbenchFailure`, `sanitizeUnexpectedFailure` | Closed failure-category vocabulary; build/recognize a failure outcome, a deliberate 403 denial, and sanitize an unexpected error into one |
| `statusForFailure` | Map a failure to its HTTP status (400/403/404/406/409/500) |
| `createSchemaReport` (`SchemaReport`, `SchemaReportObject`, `SchemaLifecyclePhase`) | Stable machine-readable account of the settled schema (identifiers/lifecycle only; never reads rows) |

---

## 2. Declaring data — `entity` and fields

### `entity(name, declaration)`

Compiles a persisted record type: fields, grant, optional routes, effects,
schedules, membership sugar, create policy.

```js
import { entity, text, boolean, owner, scope, grant, read, write, subscribe } from 'workbench';

const Note = entity('Note', {
  title: text({ required: true }),
  done: boolean({ default: false }),
  owner: owner(),
  grant: () => [
    scope(({ is }) => is.owner()).can(() => grant(read, write, subscribe)),
  ],
});
```

An entity **without a grant is a load-time error** (fail closed).

Every entity lives on a **live-data tier** (S3): the default is `history` —
authoritative current rows + committed event history (undo, catch-up,
recipient projection). A `live` entity (`live: true` or `tier: 'live'`) keeps
current rows + live sync with **no** domain event history or undo; declaring
durable history on a live entity is a compile-time error. `derived` and
`operational` are resource categories (producer + staleness contract), not
entity tiers. `tierOf(entity)` resolves an entity/resource to its tier;
`normalizeTierDeclaration()` validates and resolves a tier declaration.
The tier vocabulary also exports `isDataTier`, `isEntityTier`, `DATA_TIERS`,
`ENTITY_TIERS`, and `TIER_DESCRIPTIONS`, with types `DataTier`, `EntityTier`,
`HistoryMode`, `HistoryVerb`, `HistoryVerbMode`, `ResolvedTier`, and
`TierDeclaration`.

### Field constructors (`workbench` exports)

| Constructor | Kind / role |
| --- | --- |
| `text`, `boolean`, `date`, `number`, `json` | Scalar value fields |
| `ref(Target, opts)` | Typed foreign key (`role` for owner-style checks) |
| `hash()` | One-way password digest + `row.password.verify()` |
| `blob()` | Blob id field (upload via `POST /blobs`, adopt on write) |
| `link` | Share-link style principal field |
| `map`, `list`, `log` | Side-table / collection shapes |
| `ephemeral` | Non-durable live field (e.g. presence strokes) |
| `state` | Finite state with transition effects |
| `computed` / `computed.stored` | Derived values (read-time or stored) |
| `projected` / `projected.async` | Projection / async recompute fields |
| `raster`, `polyline` | Geometry-ish CRDT **replace stubs** (last-write-wins; not text-merge) |
| `vector(dim)` | Embedding vectors + nearest queries |
| `owner()` / `owner.only` | `ref('User', { role: 'owner', readonly: true })` / grant sugar — owner gets [read, write, subscribe, admin] |
| `now` | Deferred “commit-time now” token for schedules/handlers |

`ephemeral(cells, { ttlMs })` expires presence. Each non-empty `.set` is a
heartbeat for that client's entry on that row. After `ttlMs` without one, the
entry is deleted and subscribers receive an ordinary `.set` with empty cells
(`{}`), re-authorised like any other update. An empty `.set` leaves at once.
Entries still stored after a restart get one fresh `ttlMs`. Timers live in one
process. Without `ttlMs`, entries never expire.

Options commonly include `required`, `default`, `readonly`, `validate`, `indexed: 'fts'`.

### Annotated text

Long-form text carrying range annotations (timing/confidence-style measurements
over spans) is declared with the `annotatedText` field family — a richer shape
than the `text` scalar above, compiled onto the same entity/commit machinery:

| API | Purpose |
| --- | --- |
| `annotatedText(...)`, `annotation(...)`, `protectingAnnotation(...)`, `measurement(...)` | Field + annotation-descriptor constructors |
| `annotatedTextClientHandle` | Client handle for an `annotatedText` field (browser store binding) |
| `annotatedTextAction(...)`, `annotatedTextAnnotationAction`, `annotatedTextCreateAction`, `annotatedTextRetireAction` | Build declared actions (edit text, apply/remove annotations, create/retire a document) |
| `annotationAction`, `annotationEntityAction`, `annotationEntityRemoveAction` | Standalone annotation apply/remove actions |
| `registerAnnotatedTextContract`, `registerAnnotatedTextStructuralExtension` | Register the field contract / structural extension with the schema |
| `parseRegionEditDescriptor`, `isRegionEditDescriptor`, `annotatedTextOperation` | Region-edit descriptors and the operation built from them |
| `exportAnnotatedText(...)`, `readAnnotatedTextForRecipient(...)` | Snapshot export and per-recipient (redacted where required) read |

The same family is also published through three package subpaths (see the
entrypoint table at the top):

| Entrypoint | Purpose |
| --- | --- |
| `@workbench/annotated-text` | Alias over the `annotatedText` family above — the same declaration authority, no separate registry (`build/annotated-text-public.mjs`) |
| `@workbench/annotated-text/http` | Typed browser HTTP session subpath: `createAnnotatedTextHttpSession`, `openAnnotatedTextHttpSession`, `projectDocumentRanges` (`public/workbench-client-annotated-http.mjs`) |
| `@workbench/annotated-text/annotated-text-coords` | Coordinate grammar for recipient documents: wire↔display redaction mapping and scalar-bounded edit intervals (`public/workbench-annotated-text-coords.mjs`) |
| `@workbench/annotated-text/annotated-text-authoring` | Server authoring entry: stream/lease/position-frame minting and the blockless continuous-family primitives (`build/annotated-text-authoring-public.mjs`) |

Author edits through the `annotatedText*Action` builders; they return the same
declared-action shape (`{ type, payload }`) as registered actions in §1, so
authorization, sequencing, and delivery follow the one Commit loop.

The four browser-side annotated bindings — `createAnnotatedTextHttpSession`,
`bindAnnotatedTextEditor`, `materializeAnnotatedTextSnapshot`, and
`projectEndpointToOffset` — are part of this family, not of the lean client.
Import them from `@workbench/annotated-text`, or (in a browser served by a
listening app) from `/workbench-annotated.mjs`. See §7.

### Side-table mutation

Map/ordered/log fields mutate via **row handles** on the loaded entity (HTTP
imperative routes or field sub-routes), not as opaque blobs in every PATCH body.

### Atomic live-field operations

Live fields also accept **target-state** atomic operations — the caller names
the known resulting value, never an ambiguous “invert what I last saw outside
the write coordinator”:

| API | Purpose |
| --- | --- |
| `atomicOperation`, `ATOMIC_OPERATION_KINDS` | Operation kind vocabulary (`setAdd`, `setRemove`, `increment`, `claim`, `acknowledge`, `toggleTo`) |
| `setAdd(field, value)`, `setRemove(field, value)`, `increment(field, by?)`, `claim(field, value)`, `acknowledge(field)`, `toggleTo(field, value)` | Builders for each kind |
| `executeAtomicOperation(...)`, `executeAtomicOperations(...)`, `isAtomicOperation(...)` | Apply one operation / a batch atomically; recognize an operation value |
| `AtomicOperation`, `AtomicExecution`, `AtomicOperationContext`, `AtomicOperationHandler`, `AtomicOperationRegistration` | Operation, execution-result, and handler-registration types |

---

## 3. Authorization

### Capabilities — `grant`, `deny`, `read`, `write`, `subscribe`, `admin`

```js
import { grant, deny, read, write, subscribe, admin } from 'workbench';

.can(async ({ is }) => {
  if (await is.owner()) return grant(read, write, subscribe, admin);
  return deny('not authorized');
});
```

The `operations` namespace exports the stable operation-category tokens
(read/subscribe/create/update/delete/execute/search/blob-read/administrative)
every verb and action normalizes onto — compare by identity, never by string.

### Row scope — `scope`, `everyone`, `never`, `anyOf`, `inherit`

| API | Purpose |
| --- | --- |
| `scope(predicate).can(fn)` | SQL-compilable visibility + runtime capabilities |
| `everyone()`, `never()` | Open / closed row filters |
| `anyOf(…checks)` | OR composition of checks |
| `inherit(Parent, { via })` | Child grant follows parent row (typed FK) |

Two default-on layers on every entity request:

1. **Route gate** — auth required unless `allowAnonymous()` / entity `gate`  
2. **Row grant** — SQL scope + `.can` (same engine for REST and live)

### Route gates

| API | Purpose |
| --- | --- |
| `requireUser` | Default gate: authenticated user |
| `allowAnonymous` | Opt out for login/public routes |

### Principals

| API | Purpose |
| --- | --- |
| `principal({ type, id, attributes? })` | Build a principal |
| `anonymous` | Unauthenticated principal |
| `statusOf(principal)` | Read the principal's real status (for audit readers — never an admission input) |
| `collapseForAdmission(principal)` | Two-valued admission collapse: any non-`active` principal becomes `anonymous` before row/field gates (no status oracle) |
| `UnknownPrincipalStatusError` | Thrown for a principal status outside the closed status vocabulary |

Closed kinds include `user`, `anonymous`, `system`, `link`, `apiKey` (and effect-
tagged system principals for in-txn effects).

Operational work (schedule clock dispatch, the job worker, an app's own
operational runtime) runs under an attributable **machine principal** with an
explicit operation allowlist — there is no “internal” grant:

| API | Purpose |
| --- | --- |
| `machinePrincipal({ id, operations })` | Mint a `system` principal admitting exactly the named operations |
| `isMachinePrincipal(...)`, `machineAllows(...)`, `machineOperations(...)` | Recognize a minted machine principal; test / read its allowlist |

A machine principal's type is always `system` — it can never mint or impersonate
a `user` — and admission keys on an unforgeable module brand, not on attributes
a caller could copy. An unknown operation name fails at construction (fail
closed loudly at setup). An operation outside the allowlist is denied.

### Principal snapshots

A **principal snapshot** declaration projects rows for one principal through the
same grant engine, for apps that hand a scoped read model to an external reader:

| API | Purpose |
| --- | --- |
| `principalSnapshot(name, { principalType, output })` | Declare the projection (sources, joins, filters, output shape) |
| `projectionSource(schema, table)`, `projectionSourcePhysical(table, columns)` | Schema / physical source handles the declaration reads from |
| `principalSnapshotScope({ declaration, principal })` | Scope key (`PrincipalSnapshot:<declaration>/<type>/<id>`) binding a snapshot read to one principal |
| `PrincipalSnapshotAuthorize`, `PrincipalSnapshotAccessTrigger`, `PrincipalSnapshotAccessInput` | Authorization/access-trigger input types for snapshot delivery |

### Authorization adapter and authorized rows

| API | Purpose |
| --- | --- |
| `createAuthorizationAdapter(...)` (`AuthorizationAdapter`, `AdmissionDecision`, `AdmissionReasonCode`, `ResourceCategory`) | The one injectable principal → admission seam (REST, route gate, live delivery); a throwing policy fails closed, never a 500 |
| `authorizedRows(resolve)` | Declare the rows a registered action touches: the resolver selects, Workbench's row-grant engine admits — one denied requirement denies the whole action |

### Relational recipient snapshots

| API | Purpose |
| --- | --- |
| `snapshot`, `object`, `one`, `keyed`, `select`, `include`, `orderBy`, `count`, `related`, `user`, `tombstones` | Declared relational snapshot grammar: entities and field handles only — callers cannot smuggle SQL, tables, or callbacks into delivery |

### Membership sugar

```js
import { membership } from 'workbench';
// inside entity declaration:
// membership: { member: { can: [read, subscribe] } }
// or membership(Entity, { … }) after compile
```

### Session helpers (public)

| API | Purpose |
| --- | --- |
| `sessionCookie(token, opts)` | Fail-closed `Set-Cookie` (`sid`) |
| `sessionPrincipalOf(db)` | Cookie → principal (default when `db` engaged) |
| `sessionTokenOf(req)` | Read token from request |
| `apiKeyPrincipalOf(db)` | Bearer API key → principal |
| `parseCookies`, `SESSION_COOKIE` | Cookie parse helpers |

### Framework entities

Shipped from `workbench` (not redeclared by apps):

`User`, `Session`, `Inbox`, `Credential`, `Invitation`, `ApiKey`, `TwoFactor`

### Invitation helpers

`createInvitationApi({ Invitation, db? })` — build the invitation helpers
(create/accept/reject/list for a user) bound to the app's `Invitation` entity.

### Rate limiting

| API | Purpose |
| --- | --- |
| `createKeyedRateLimiter({ windowMs, max, now? })` (`KeyedRateLimiter`, `KeyedRateLimitOptions`, `KeyedRateLimitResult`) | Per-key fixed-window limiter: one bucket per string key, bounded; `check(key)` reports allowed/retry-after |

### Auth product routes

`.auth()` mounts registration/login/logout and related routes (passkeys, TOTP, API keys as
implemented). See `projects/chat` and auth tests for shapes.

### Audit

Security-relevant decisions can be recorded through one audit vocabulary — a
decision *label*, never payload content. Storage is the app adapter's choice:

```js
import { createAuditor, createDenialAuditor } from 'workbench';

const auditor = createAuditor({
  sink, // or sinks: { security, diagnostic }; default is noopAuditSink
  retentionConfig: { security: '12m', diagnostic: '30d' }, // opaque values, passed through
});
auditor.auditSecurity({ principal, operation, resourceCategory, outcome: 'allow' });
auditor.auditDiagnostic({ /* … */ });

const denialAuditor = createDenialAuditor({ auditor /* , windowMs, now, limiter */ });
denialAuditor.auditDenial({ principal, operation, resourceCategory, reasonCode });
```

| API | Purpose |
| --- | --- |
| `createAuditor({ sink?, sinks?, retentionConfig, now?, id? })` | Build the emitters; `auditSecurity` / `auditDiagnostic` return the frozen event |
| `createDenialAuditor({ auditor, windowMs?, now?, limiter? })` | Rate-limited denial emitter: one representative `security` event per (actor, reasonCode) window, the rest suppressed |
| `noopAuditSink`, `isOpaqueId`, `sanitizeOpaqueId` | Default no-op sink; opaque-id validation / canonicalization |
| `OpaqueId`, `Auditor`, `AuditorOptions`, `AuditActor`, `AuditClassification`, `AuditEvent`, `AuditInput`, `AuditOutcome`, `AuditRetention`, `AuditSink`, `AuditMembershipDetail`, `AuditEventDetail`, `RetentionConfig` | Audit event/input/outcome/retention type vocabulary (the two retention classes ride `AuditClassification` / `AuditRetention`) |
| `DenialAuditor`, `DenialAuditorOptions`, `DenialInput` | Denial-emitter types paired with `createDenialAuditor` above |

Two retention classes: `security` (administrative/security decisions, retained)
and `diagnostic` (operational, rotatable). Actor/resource/operation ids are
canonicalized to bounded opaque digests at the emitter boundary, so a token,
alias, filename, or excerpt can never ride the record. Status is an audit
input, not a decision input: the event records the real principal even where
admission collapsed it. Ordinary no-history collaboration mutations are **not**
audit events — they are the committed-log / history tier already; audit never
builds a hidden second history.

---

## 4. Effects, schedule, tick

### In-transaction effects

```js
import { effect, inc, dec, self, many } from 'workbench';

// On entity:
// effects: (Self) => [
//   [Self.created, { mutate: Inbox, with: ({ delta, origin }) => ({ … }) }],
// ]
```

| API | Purpose |
| --- | --- |
| `effect` / pairs on entity | Trigger → mutate target in the **same** txn |
| `inc`, `dec` | RMW operators in `with` templates |
| `self`, `many` | Target origin row or FK collection fan-out |

Effects re-enter the durable pipeline under a bounded **effect principal**.
Target must admit effects. Out-of-band work (email/webhook) is **not** an
in-txn effect — use post-commit seams.

### Time sources

| API | Purpose |
| --- | --- |
| `schedule.at` / `schedule.after` | One-shot deadlines from a date/number field |
| `tick.hz` / `tick.every` | Recurring row-set scans → dispatch |
| `simulate` | Test helper for time-driven paths |

Clock dispatch is unified (`startClockTriggers` internally). Jobs’ lease reaper
is separate (`jobs` option). Deadline triggers are durable one-shots: Workbench
records the exact trigger, row, and due time in the same transaction as the
mutation. If that transaction fails, the deadline remains eligible to retry. A
normal update to the deadline field starts a new generation, so changing away
and later back to the same value can fire again. Removing the row clears its
receipts, and only the current receipt per trigger/row is retained.

Use `while` for the database-searchable condition and `when` for a final,
synchronous check of the current row. Both `when` and a function-form `with`
receive an immutable, deserialized application row; they cannot perform async
work. Workbench generates indexes for deadline fields and fields referenced by
`while`. Give triggers a stable `key` when one verb has more than one trigger;
duplicate identities are rejected while the app starts.

---

## 5. Optional server seams

### Email (post-commit)

```js
import { emailSeam, noopTransport } from 'workbench';

const mail = emailSeam({ transport: async ({ to, subject, body }) => { /* SMTP */ } });
// mail.install(app) before listen — wires app._emailConsumer
// mail.send(app, { to, subject, body }) when jobs engaged
```

Default `noopTransport` logs only. Transport failures never roll back the origin.

### Jobs

```js
const app = workbench({
  db: 'app.db',
  jobs: { sharedSecret: process.env.JOB_SECRET },
});
// Framework intercepts worker HTTP: register / claim / heartbeat / result
// app.jobs.enqueue({ kind, payload })
```

`app.jobs` / `createJobQueue(...)` lifecycle controls:

| API | Purpose |
| --- | --- |
| `requeue(jobId, workerId, { delayMs?, reason? })` | Worker-fenced requeue of a claimed/running job back to `queued` without consuming an attempt; claimable again after `delayMs` (default `backoffMs`), reason recorded on the row and in the `requeued` event |
| `pauseKind(kind, { reason? })`, `resumeKind(kind)`, `isKindPaused(kind)` | Durable per-kind pause: `claim()` and `work()` skip paused kinds until resumed |

### Blobs

```js
const app = workbench({ db: 'app.db', blobs: { root: '.blobs' } });
// POST /blobs (authenticated) → pending id; entity blob fields adopt on write
```

### Email / durable effects / projected.async

Declared on entities or installed as post-commit consumers; they run **after**
commit and must not invent a second write path into entity rows outside the
kernel.

### Read mirror

External readers (a separate process or connection over the writer's database)
open a **read mirror** — a read-only view enforced at two layers, with no write
surface at all:

| API | Purpose |
| --- | --- |
| `openReadMirror(description)` | Open the read-only connection the app/adapter describes (`mode=ro`, `PRAGMA query_only`, plus a query-class rejector) |
| `ReadMirrorError` | Refusal for any write / DDL / mutating-PRAGMA statement (`.code`, `.kind` name the class) |

Even a consumer that bypasses the rejector and opens the connection string
directly stays read-only at the engine. Its types are `ReadMirrorHandle` and
`ReadMirrorStatementKind`.

### Durable history, erasure, post-commit, and operational consumers

| API | Purpose |
| --- | --- |
| `durableHistory({ authorize, actions? })` | Declare undo/redo history: an authorize function plus, per action type, explicit `inverse`/`redo` functions |
| `erasureDirective(...)`, `erasureDirectivePreparation(...)` | Closed, inert package-erasure declaration / its census preparation (identities and digests only) |
| `postCommitEffect({ file, operation, key?, verification, payload? })` | Transactionally declared post-commit work: the descriptor joins the mutation transaction, external I/O never does |
| `defineOperationalEvent(spec)`, `operationalConsumer(consumer)` | Define/validate an operational (post-commit projection) consumer event and consumer |
| `logRetentionReport(db, retentionDays, nowMs?)` (`LogRetentionReport`) | Report what log retention would prune (rows/bytes over `_Log`, receipts, private facts) without pruning |

### Query-scoped reads and query families

A typed, authorized page over one compiled entity — allowlisted operators,
composable filter trees, single-key sort, keyset/bounded-offset pagination,
one atomic read snapshot with a revision token. Invalidation is a
"changed since R" signal; the client refetches. No second write path, auth
engine, or row-patch fold.

| API | Purpose |
| --- | --- |
| `compileQueryContract`, `executeQueryPage`, `acceptQueryPage`, `overlayOptimisticQueryPage`, `readCommittedRevision`, `createQueryInvalidationHub`, `createQueryInvalidationConsumer`, `queryAuthorizationFields`, `withReadSnapshot`, `QueryScopedReadError`, `QueryContentionError` | Compile/execute/accept a query page (plus optimistic overlay), read the committed revision, invalidation hub/consumer, and authorization-field derivation |
| `QUERY_OPERATORS`, `OPERATORS_BY_FIELD_TYPE`, `QUERY_PAGE_SIZE_MIN`, `QUERY_PAGE_SIZE_MAX`, `QUERY_PAGE_SIZE_CEILING`, `QUERY_OFFSET_MAX`, `QUERY_EXPRESSION_MAX_DEPTH`, `QUERY_EXPRESSION_MAX_LEAVES`, `QUERY_REGISTRATION_MAX` | Operator vocabulary and fail-closed bound constants |
| `QueryOperator`, `QueryFieldType`, `QueryDb`, `QuerySnapshotDb`, `QueryEntity`, `QueryFilter`, `QueryFilterTermNode`, `QueryFilterAndNode`, `QueryFilterOrNode`, `QueryFilterNotNode`, `QueryFilterExpression`, `QuerySort`, `QueryContract`, `CompileQueryContractOptions`, `QueryCursor`, `CompiledQuery`, `ExecuteQueryPageOptions`, `QueryPage`, `QueryPageDecision`, `QueryInvalidationKind`, `QueryInvalidationSignal`, `QueryDependency`, `PendingQueryWrite`, `OptimisticQueryPage`, `QueryInvalidationHub` | Scoped-read contract/filter/page/invalidation types |
| `compileQueryFamily`, `executeQueryFamily`, `createQueryFamilyRegistry`, `queryFamilyDependencies`, `registerQueryFamilyInvalidation`, `queryFamilyChangedSince`, `DYNAMIC_VALUE_TYPES` | Registered query families: a host entity plus a typed value catalog; clients name a family and pass host/dynamic predicates — never a query program or SQL |
| `DynamicValueType`, `QueryFamilyDeclaration`, `CompiledQueryFamily`, `QueryDynamicFilter`, `QueryDynamicSort`, `QueryFamilySort`, `QueryFamilyDynamicTermNode`, `QueryFamilyAndNode`, `QueryFamilyOrNode`, `QueryFamilyNotNode`, `QueryFamilyFilterExpression`, `QueryFamilyRequest`, `ExecuteQueryFamilyOptions`, `QueryFamilyRegistry` | Query-family declaration/request/registry types |

### Search plugins (`workbench/server`)

```js
import { createVectorPlugin, createSearchOwnedIndexCapability } from 'workbench/server';
```

| API | Purpose |
| --- | --- |
| `createVectorPlugin(options)` | Model-space-aware persistent `Float32Array` vector-search plugin (derived segments re-authorized per parent row) |
| `createSearchOwnedIndexCapability(...)` | Census-authorized owned-index access for search plugins — plugins receive gated statements, never a database handle |

Search hits are re-authorized before disclosure; plugins are coat on the one
Commit/Deliver machine, not a second read or write authority.

---

## 6. HTTP surface the framework owns

When you `listen`, the framework serves (among other things):

| Path | Purpose |
| --- | --- |
| Entity mounts | CRUD for each `.mount` |
| `GET /health` (+ stats) | Liveness |
| `GET /snapshot/...`, `GET /events-since/...` | Bootstrap / resync |
| `WS /events` | Live subscriptions |
| `POST /blobs` | Blob upload (if blobs engaged) |
| Job worker routes | If jobs engaged |
| `/auth/*` | If `.auth()` |
| `/workbench.mjs` | Browser client SDK (lean surface only, §7) |
| `/workbench-annotated.mjs` | The four annotated browser bindings only (§7); its leaf routes resolve only when the server app has `@workbench/annotated-text` installed |

CSRF: foreign Origin/Referer rejected on mutations; same-origin / non-browser
(no Origin) allowed.

---

## 7. Browser client — `@workbench/client`

The client package is **lean**: it carries no annotated-text bindings, so a
core+client install works (types and runtime) with no annotated package.

```js
import {
  LiveChannel,
  LiveList,
  createLiveStore,
  createScopeLiveStore,
  createAuthClient,
  decodeResult,
} from '@workbench/client';
```

A listening app serves the same lean surface at `/workbench.mjs`:

```js
import { LiveChannel, createLiveStore } from '/workbench.mjs';
```

### The annotated browser entry: `/workbench-annotated.mjs`

Exactly four bindings live outside the lean client:

| Binding | Purpose |
| --- | --- |
| `createAnnotatedTextHttpSession` | Document-bound typed authoring session |
| `bindAnnotatedTextEditor` | Bind a document session to a DOM editor element |
| `materializeAnnotatedTextSnapshot` | Materialize a recipient snapshot into a document |
| `projectEndpointToOffset` | Project a historical-basis endpoint to an offset |

Import them from `/workbench-annotated.mjs` when a listening app serves
them:

```js
import { createAnnotatedTextHttpSession } from '/workbench-annotated.mjs';
```

or from the annotated package root in a bundled or Bun app:

```js
import { createAnnotatedTextHttpSession } from '@workbench/annotated-text';
```

### Core client exports

| Export | Purpose |
| --- | --- |
| `LiveChannel` | One WebSocket to `/events`; subscribe/unsubscribe; reconnect |
| `WorkbenchFailureError` | A correlated live-subscription rejection with a stable `.failure` category and message |
| `LiveList` | One document: snapshot bootstrap → stream; span-aware cursor |
| `createLiveStore` | Factory: CRUD dispatch + optimistic overlay + live lists |
| `createScopeLiveStore` | One validated composite scope snapshot, cursor, optimistic actions, and replay recovery |
| `createAuthClient` | Login/logout helpers against `/auth` |
| `decodeResult` | Shared HTTP result decode |

**One reconciliation path:** live envelopes and resync rows fold through the same
ingest decision (duplicate / next / gap). Optimistic UI is a placeholder until
the committed event folds.

Related: the UI kit previously shipped here was deleted (issues #43/#44); the
client store remains the headless surface.

---

## 8. What is *not* public app API

| Surface | Status |
| --- | --- |
| Unexported `build/*` modules | Framework implementation details |
| `build/kernel.mjs`, `build/pipeline.mjs`, raw DDL helpers | Framework assembly |
| PLANS / DECISIONLOG history | Execution history, not API |
| Sample apps under `projects/*` | Examples, not package exports |

If an app needs an implementation detail, first promote a deliberately supported
export through `workbench` or `workbench/server`.

---

## 9. Minimal end-to-end shape

```js
import workbench, { entity, text, owner } from 'workbench';

const Note = entity('Note', {
  title: text({ required: true }),
  owner: owner(),
  grant: owner.only,
});

workbench({ db: ':memory:' })
  .mount('/notes', Note)
  .listen(0); // tests often use port 0
```

Runnable files:

- **[examples/minimal-note.mjs](../examples/minimal-note.mjs)** — curl CRUD  
- **[projects/chat/server.mjs](../projects/chat/server.mjs)** — auth + live UI  
- **[docs/quickstart.md](quickstart.md)** — step-by-step  

---

## 10. Mental model (three loops)

1. **Compile** — declaration → handlers, DDL, grants  
2. **Commit** — action → sequenced log event → projected row  
3. **Deliver** — post-commit → re-auth → WebSocket / HTTP snapshot → client fold  

Optional features (auth product, jobs, blobs, email) are a **coat** on that
machine — they must not invent a second write or auth path.
