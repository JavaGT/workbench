# Architecture map — modules by loop

Binding philosophy lives in `AGENTS.md` (three loops, machine vs coat, thin
Kernel, grammar modules). Domain nouns live in `CONTEXT.md`. This file maps
**code** onto that mental model so agents and humans navigate by loop, not by
alphabetical `src/` listing.

Status: living map. Update when a seam moves. Do not invent modules here that
do not exist.

> Module names below live in `build/**/*.mjs`, emitted from the typed
> `src/**/*.ts` sources (edit `src/`, never `build/`).

## Compile loop

Declaration → compiled Entity (handlers, DDL, auth, effects, schedules, routes).

The normal `src/entity/compile.ts` compiler is the canonical/default Entity
path, including its built-in CRUD handlers (`entity/crud.mjs`).

| Module | Role |
| --- | --- |
| `entity/compile.mjs` | Orchestrates compile |
| `entity/crud.mjs` | Lifecycle action handlers |
| `entity/projection.mjs` | Entity-as-projection consumer |
| `entity/query.mjs` | Ambient find/query surface |
| `field.mjs` | Field constructors |
| `field-strategy.mjs` | Kind → validate/apply/diff |
| `side-table-strategy.mjs` | map / ordered / log / ephemeral |
| `field-laws.mjs` | Undoability vocabulary |
| `grant.mjs` / `scope.mjs` | Grant declaration surface |
| `scope-sql.mjs` / `check.mjs` / `registry.mjs` / `authz.mjs` | Check registry + SQL harvest |
| `row-grant.mjs` | Runtime mayRow / mayVerb / mayFieldOp |
| `route-gate.mjs` | Route admission gates |
| `owner.mjs` | Auth sugar over the same engine |
| `effect-compiler.mjs` | In-txn effects compile + execute |
| `schedule.mjs` (constructors) | schedule/tick declaration |
| `ddl.mjs` | Table generation |
| `event-handle.mjs` | Event type grammar |
| `principal.mjs` | Closed principal kinds |

## Commit loop

Action → authorize → handler → `_Log` append → projection (+ in-txn effects).

| Module | Role |
| --- | --- |
| `pipeline.mjs` | `createServer`, durable variant, `createClient` |
| `kernel.mjs` | Thin Compile/Commit assembly + engaged consumers |
| `protected-artefact-store.mjs` | Transaction-bound write/erase authority over declared protected app tables |
| `application-table-guard.mjs` | Shared table-safety guard for erasure + protected-artefact capabilities |
| `application-runtime.mjs` | Singular headless/HTTP start, recovery, maintenance, clocks |
| `committed-log.mjs` / `cursor.mjs` / `durable-history.mjs` | Log, seq storage, authorized history reads + session undo cursors |
| `scope-handle.mjs` | Scope key grammar |
| `write-queue.mjs` | The one collaborative writer — Single-writer serialization. `run` admits in FIFO order under bounded wait/depth (503 when starved or full); a nested `run` from the active owner joins that turn instead of queueing, so re-entry never interleaves. `close` stops admitting any new outer `run` (503) and resolves only once the turn already in flight — nested re-entry included — has released; the owner inside that turn stays admitted, so a write already underway finishes rather than failing mid-transaction |
| `driver.mjs` / `sqlite-driver.mjs` / `migrations.mjs` | SQLite engagement + cross-runtime Node/Bun driver seam |
| `blob-lifecycle.mjs` (in-txn adopt) | Blob adopt atomic with commit |
| `post-commit-effects.mjs` (declaration) | Immutable private fact + ordered external-work declarations atomic with commit |
| `action-authorization.mjs` | Multi-row action admission through existing row grants/check registry |
| `entity/annotated-text-native-history.mjs` | Native delete/replace provenance and before/after annotation witness facts |
| `entity/annotated-text-native-compensation.mjs` | Current-state CAS and replay-safe v16 compensation planning for native delete/replace |

## Deliver loop

Post-commit → re-auth → wire → client Replay decision → fold.

| Module | Role |
| --- | --- |
| `query-scoped-read.mjs` | Authorized query pages over compiled grants (`scopeFilter` + keyset) with `_CommittedRevision` tokens and invalidation/refetch signals — not a second auth or write path (ADR-0009, #225) |
| `query-family.mjs` | Registered query families over host + typed value catalog/elements; clients name a family and pass a validated field id (ADR-0009 phase 2) |
| `query-row-filter.mjs` | The JavaScript projection of a compiled contract's filter: same normalized tree, same three-valued rules, for rows a caller already holds (ADR-0009 §6) |
| `live-delivery.mjs` | Framework WebSocket seam `createWebSocketLiveDelivery` → `{ count, close, createConsumer, wake }` (stateful delta/reducer envelopes) |
| `live-delivery-public.mjs` | Transport-neutral committed seam `createOwnedLiveDelivery` (public `createLiveDelivery` via `./server`) — stateless recipient envelopes |
| `live-connection.mjs` / `live-admission.mjs` / `live-fanout.mjs` | Private impl of the seam (conn / subscribe auth / subscription registry — delivery itself is the core's) |
| `websocket.mjs` | Framing |
| `field-delta.mjs` / `field-pace.mjs` | Delta + pace |
| `live-delivery-ephemeral.mjs` | Named ephemeral-cells delivery variant (`ephemeral-cells` spec, per-subscription pace gate, seq-span accounting) on the shared core |
| `replay-decision.mjs` | Pure dup/next/gap (also embedded in client) |
| `public/workbench-client-delivery.mjs` | One client recovery/fold session; snapshot, catch-up, replay, receipt fences and revocation |
| `public/workbench-client-outbox.mjs` | One logical mutation coordinator over the two existing durable lanes; owns no third queue |
| `public/workbench-local-outbox.mjs` | Action/CRUD lane over local-log rows; Web Locks elect one sender, per-scope chains preserve order |
| `public/workbench-client-text-outbox.mjs` | CRDT-text lane over replica reservations; transactional counters serialize tabs without a text leader |
| `projected-async.mjs` / `durable-effects.mjs` / `email-seam.mjs` | Other post-commit consumers |
| `blob-lifecycle.mjs` (finalize consumer) | Post-commit blob rename |
| `schedule.mjs` (`startClockTriggers`) | Time → dispatch (feeds commit) |
| `public/workbench-client.mjs` | LiveChannel / LiveList / store |

## HTTP presentation (skin on compile + commit)

Not a fourth loop — transport over the machine.

| Module | Role |
| --- | --- |
| `app.mjs` | Two-phase declaration plus singular `start()` / transport selection |
| `app-schema-boot.mjs` | Focused sibling of `app.mjs`: DB-input discrimination (path/adapter/raw node+bun handle) and the twelve-phase schema boot lifecycle that settles and validates the census before traffic |
| `serve.mjs` | HTTP server, CSRF, live transport attachment |
| `http-crud-dispatch.mjs` | CRUD → kernel.dispatch |
| `http-framework-routes.mjs` | snapshot / events-since / blobs / jobs / SDK |
| `http-body.mjs` / `http-response*.mjs` / `http-route-match.mjs` / `http-handler-chain.mjs` | Leaf HTTP utilities |
| `middleware.mjs` / `rate-limit.mjs` / `lifecycle.mjs` / `config.mjs` | HTTP policy and process shutdown |

One deliberate exception: `app.use(prefix, fn)` prefix intercepts (router.ts
`kind: 'handler'`, serve.mjs intercept chain) run before `matchRoute`, so
neither default-on auth layer applies — no route gate (`requireUser`), no row
grant (`mayRow`/`mayVerb`). The handler receives the principal
(`principalOf(req)`) but admission is entirely the app author's job: this is
the intentional app-author escape hatch, not a silent default-on gap. CSRF and
security headers still apply — both run earlier in serve.mjs's `handle()`.

## Coat (known-app seams on the machine)

Auth product lives under **`src/auth/`** (directory packaging, S3). Compile-loop
authorization (`authz.mjs`, `scope-sql`, `row-grant`) stays outside this folder.

| Module | Role |
| --- | --- |
| `auth/entities.mjs` / `auth/routes.mjs` / `auth/session.mjs` | User, Session, login routes, cookie principal |
| `auth/passkey.mjs` / `auth/totp.mjs` / `auth/invitation.mjs` | Auth product |
| `auth/membership.mjs` | Two-plane membership sugar |
| `auth/adoption.mjs` | `adoptAuthData`: move an app's accounts, sessions, invitations and memberships in ([docs/auth-adoption.md](auth-adoption.md)) |
| `auth/registration.mjs` / `auth/invitation-ref.mjs` / `auth/invitation-routes.mjs` | Invite-only sign-up; invitation lookup and email binding; invitation HTTP routes |
| `auth/auth-rate-limit.mjs` | Sign-in, sign-up and reset attempt windows (address, identity, account) |
| `job-queue.mjs` | Worker claim/lease board |
| `post-commit-effects.mjs` (runner) | Fenced app-owned claim/complete/fail for declared external work; never executes I/O |
| `blob-store.mjs` | Blob bytes |
| `blob-quota.mjs` | Blob byte and concurrency limits: stored bytes, open sessions, single uploads in flight ([resumable blobs](resumable-blobs.md)) |
| `blob-resumable.mjs` | Resumable upload sessions: staging file, offset-checked chunks, finalize, abort, expiry ([resumable blobs](resumable-blobs.md)) |
| `http-routes-blob-uploads.mjs` | `/blobs/uploads` routes and the gate every blob upload route shares |
| `public/workbench-local-*.mjs` | Local log / cross-tab (**demand-gated** — S6) |

## Annotated text (field kind across loops)

Product-facing contract: [`annotated-text.md`](./annotated-text.md).
Public wire vs internal durable versions:
[`annotated-text-public-v9-operated-lattice.md`](./annotated-text-public-v9-operated-lattice.md).
RGA grammar: [`adr/0005-annotated-text-kernel.md`](./adr/0005-annotated-text-kernel.md).

| Module | Role |
| --- | --- |
| `annotated-text.mjs` / `annotated-text-family.mjs` / `annotated-text-continuous.mjs` | RGA grammar, run/piece-aware reducer, compact checkpoints, continuous endpoint projection |
| `annotated-text-operated-event.mjs` | Sole operated-envelope grammar and version gate: v14 (live authoring) and v16 (composed region actions) only; retired v13/v15 reject fail-closed (#315) |
| `annotated-text-crud.mjs` | Compile/Commit-loop CRUD handlers for import, v9 operations, history compensation, retirement erasure, and declared annotation actions (extracted from `entity/crud.mjs`) |
| `annotated-text-projection.mjs` | Commit-loop projection reducer for initialization, imported-range seeding, operated events, incremental membership sync, retirement, and removal cleanup (extracted from `entity/projection.mjs`) |
| `annotated-text-admit.mjs` / `annotated-text-admission.mjs` | Commit-loop v9 authoring admission, stale visible plain-insert rebase, and application-owned annotation delta/wording admission |
| `annotated-text-snapshot.mjs` / `annotated-text-recipient-projection.mjs` / `annotated-text-fold-envelope.mjs` | Deliver-loop protector-only visibility checks, shared visible snapshot projection cache, redaction projection, and live v5 fold envelopes |

Three near-identical names are intentionally distinct stages, not synonyms:

- **Operated event** (`CanonicalOperatedEvent`, normalized by `normalizeOperatedEvent`):
  the durable envelope grammar and sole version gate — the committed fact that
  reducers replay. Envelope construction lives only there.
- **Region operation** (`annotatedTextOperation` / `AnnotatedTextOperationHandle`,
  descriptor kind `region.edit`): the author-declared request capability bound to
  one Entity.field. The descriptor is inert data until transaction-bound
  `admitAndPlan` validates it inside the write transaction.
- **Region compensation** (`planRegionCompensation`): the history-move planner that
  builds the inverse of a target region edit against *current* state (undo/redo)
  and emits a fresh operated event via `planRegionEdit` + `constructV16RegionEvent`;
  an unsafe target becomes a whole-compound noop, never a partial rewrite. Its
  generated history action type ends in `.compensate`, and its receipt private-fact
  envelope kind is `workbench.compound-compensation` (paired with
  `workbench.compound-origin` for the original dispatch) — neither is a document event.

They are not unified because unifying them would blur `CONTEXT.md`'s Action/Event
line: an operation is a request that may still be denied, an operated event is the
fact after commit, and a compensation is a later new action/event — it never edits
the original operated event.

## Structural rules of thumb

1. Prefer navigating by **loop**, not by file prefix count.
2. New code: name which loop it serves before writing it.
3. If it does not serve a loop and is not coat/ops/grammar — deletion-test it.
4. Do not “deepen” HTTP leaves or further split Entity without a clearer
   runtime story (parked; see DECISIONLOG).
