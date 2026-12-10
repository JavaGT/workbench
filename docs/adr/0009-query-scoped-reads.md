# Query-scoped reads are a Workbench-owned read contract

Status: accepted (#225)

Workbench serves filtered, sorted, paginated Entity pages to light clients
through one typed query contract. Authorization, revision semantics, and
reconciliation stay inside the three loops — compiled grants, the commit
lifecycle, and live delivery. This is not a second machine: not a second write
path, not a second auth engine, and not a second fold.

## Context

Scope list screens currently ingest a full-project snapshot and filter on the
client. Measured cost is 18.6 MiB @50k artefacts / 37.2 MiB @100k, with tens of
MB of client heap. Filtering CPU is not the bottleneck; **how much data the
client receives and retains** is. Owner direction (Scope #3023, Workbench #225):
query-scoped reads become the default list-read path, advancing Workbench rather
than adding a parallel HTTP read API.

Astra's consultation (ticket comment, 2026-09-13) and the step-1 boundary
inspection (same ticket) pin the constraints:

- Runtime ownership (auth, query definitions, revision, reconciliation) is
  Workbench's. Transport may mix HTTP fetch with a live "changed" announcement
  if both implement this contract.
- `readRows` / `readRowsByIds` already apply compiled `scopeFilter` SQL and a
  deterministic `ORDER BY <field>, id ASC` tie-break. Pagination, operators, a
  per-result revision token, and query-scoped invalidation are missing.
- Collection subscriptions (`collection-subscription.ts`) deliver row-level
  patches. Astra's initial comparison prefers **invalidation plus bounded
  refetch**; row patches wait for evidence that refetch is too expensive.
- `_CommittedRevision.actions` is the commit-lifecycle token already fenced
  with composite snapshots. Per-scope `_Cursor` and `_LiveRevision` remain live
  replay positions, not query-page provenance.

## Decision

### 1. Typed query contract

A query names one compiled Entity and a **typed filter grammar** over declared
fields. Operators are allowlisted **per field type**, not a global soup:

| Type | Operators |
| --- | --- |
| text | `eq`, `in`, `contains`, `isEmpty`, `isNotEmpty` |
| number, date, epoch | `eq`, `in`, `gt` / `gte` / `lt` / `lte`, `isEmpty`, `isNotEmpty` |
| boolean | `eq`, `isEmpty`, `isNotEmpty` |
| ref, option | `eq`, `in`, `isEmpty`, `isNotEmpty` |

Unknown operators, unknown fields, type-mismatched values, functions, and SQL
fragments fail closed at compile and at execution. Filters AND together. Sort
is **one declared field** plus a unique tie-break of `id ASC` (the existing
`readRows` order). Page size is bounded (1–100) and is part of the query
identity. The page token is a **keyset cursor** `{ queryIdentity, sortValue, id }`
bound to that contract's identity. A cursor from a different contract is
rejected. Page tokens are never authorization.

**Null and empty:** `eq` / range / `in` / `contains` reject `null` at compile.
`isEmpty` / `isNotEmpty` are the empty operators and do not take a value. On a
declared column, empty means SQL NULL (and, for text, `''`). On a dynamic
field (query family), empty means no non-empty **authorized** element row.
Stored NULL sort keys still traverse (SQLite orders NULLs first in ASC, last
in DESC).

**Date predicates:** `date()` fields are stored as INTEGER epoch millis. A
filter value may be a finite number (millis) or an ISO-8601 string, which is
converted to millis before binding. Invalid strings fail closed.

Historical pagination (a page at a past revision) is out of scope: SQLite cannot
reconstruct old rows from a revision token. Every page is read at the current
commit revision.

### 2. Revision token

Every response carries `revision`, read from `_CommittedRevision.actions` — the
same counter the commit loop already bumps in the write transaction. Execution
reads the token before and after the SELECT (the existing snapshot fence) and
retries on contention so rows and revision come from one consistent read. A
bigint revision converts to number only when `Number.isSafeInteger` holds;
otherwise the read fails closed.

This token means **"this page was read consistently at revision R"**, not "every
visible panel on the client represents R". Cross-panel atomic consistency is
**not required**: each result carries its own revision, and the client shows a
visible updating state while a panel refetches.

### 3. Invalidation subscriptions and bounded refetch

A client registers a query's **declared dependencies**: entity, filter and sort
fields, **authorization fields harvested from the compiled grant AST** (`scopeAst`)
plus declared `owner` / `projectId` columns, and a **Scope handle** (project)
that notices must match. After commit, a post-commit consumer notices matching
events (create/remove always; update when a dependency *or authorization* field
is touched) and records `max(existing, notice)` — a stale/out-of-order notice
is ignored. Events without a matching `scope` do not signal (no cross-project
timing leak). A row-scoped event (`Note:id`) matches the registered project
only when `event.data[scopeField]` is present and equals the scope id; omitting
that cell does **not** signal. That is a stale client (the page may be wrong
until the next matching notice or resync), not a cross-project leak. An
explicit `scopeField` that is empty or not a declared field fails closed at
registration (`QueryScopedReadError`); it must not skip the scope predicate.

The client-facing seam returns a **signal**, never a row patch:

- `unchanged` — still valid at revision R
- `changed` — membership, order, or aggregate may have moved; **refetch the
  page**
- `resync` — reconnect, unknown-to-this-principal registration, a fetch that
  predates registration (missed-change window), or a gap the in-memory hub
  cannot prove; refetch
- `denied` — this principal's registration is still held but the compiled grant
  now refuses them (revocation)

Registration is authorized through the compiled grant: `scopeFilter` must not
be constant-false, and the principal must currently see at least one row in the
registered scope. Delivery re-checks the grant. Registration ids are namespaced
by principal so an unknown id is not an existence oracle (foreign and missing
both return `resync`). Phase 1 caps in-process registrations at 32 per hub;
excess `register()` fails closed. There is no LRU eviction — a silent drop
would miss invalidations.

Phase 1 notices are in-process. A process restart drops registrations, which is
why reconnect is `resync`. A durable invalidation ledger is not introduced until
reconnect-across-restart has a measured need. Empty-scope subscribe (zero
visible rows at register time) is out of phase 1.

### 4. Authorization

Organisation membership never grants project data. Machine principals act
through capabilities. Query execution applies the entity's compiled
`scopeFilter` (the Grant row-scope half) on every page, including the page
addressed by a cursor. Subscription registration and every `changedSince`
delivery run that same grant: constant-false (`never()`) fails closed;
revocation of an existing registration returns `denied`. A stolen or reused
page token does not admit another principal's rows.

Revocation stops future signals (`denied`) and the next execute returns only
what the current grant allows (often empty). Runtime-held client cache clearing
is the consumer's job; Workbench does not invent a second cache authority.

### 5. Optimistic reconciliation

Mutations still go through the one action pipeline. The client may keep a
**bounded optimistic overlay** on the current page:

- Safe: preview field writes on rows already in the page when the pending
  fields are not filter/sort/membership fields.
- Uncertain: create, remove, or a write that touches a dependency field. The
  overlay does not guess membership or order; it marks the page
  `membershipUncertain` until the echoed commit invalidates and the refetch
  lands.

Optimistic apply stays a visible placeholder. The query page is not a second
fold. An acknowledged write must not disappear under an older page:
`acceptQueryPage` rejects `incoming.revision < held.revision`.

### 6. One filter, two projections

The typed filter grammar is declared once and compiled once. `compileQueryContract`
normalizes it to a tree of terms, and the SQL compiler is the only leaf
compiler. `compileQueryRowFilter` projects that **same normalized tree** into a
JavaScript decision over rows a caller already holds, so a client or an overlay
can ask the server's question without a database.

This is not a second grammar and not a second authorization path: it re-decides
nothing about which fields, operators or values are legal, and it reuses the
three-valued reference implementation the authorization scope established
(`scope-sql.ts`: `sqlNull`, `sqliteEqual`, `UNEVALUABLE`) together with the SQL
compiler's own value binding and field typing.

Four verdicts carry the semantics, and the distinction between the last two is
load-bearing:

| Verdict | Meaning | Effect at the top | Under `not` |
| --- | --- | --- | --- |
| `true` / `false` | the database decides | keep / drop | inverted |
| SQL NULL | a comparison against a NULL cell | drop | **true**, via the compiler's `COALESCE(..., 0)` |
| unevaluable | the row omits a filtered field | uncertain | still uncertain |

An unevaluable row is never flippable into membership, which is what makes the
`decide` verdict safe for an overlay: `uncertain` must fall back to a bounded
refetch rather than being treated as a drop.

The grammar admits range operators only on `number`, `date` and `epoch` fields,
so a text-to-text ordering comparison cannot be expressed through this contract
today. The projection still compares text as BINARY (code point) order rather
than JavaScript's UTF-16 order, so a caller reusing it over a dynamic column
does not silently inherit a different collation.

`test/query-filter-agreement.test.mjs` holds the two projections together: one
seeded corpus, every operator and boolean shape, and for each case the ids the
SQL page keeps must equal the ids the row filter keeps. The corpus carries the
cells where a naive predicate diverges — NULL versus empty text, numeric text,
LIKE metacharacters in needle and cell, ASCII-only case folding, astral
ordering, and a text cell in a date column.

## Module

`src/query-scoped-read.ts` — contract compiler, authorized page execution,
revision fence, invalidation hub, stale-page rejection, bounded optimistic
overlay. It reuses compiled grants and `_CommittedRevision`; it does not add a
write path or a second auth engine.

`entity/query.ts` (`findAll`) remains the in-process ambient finder. Collection
subscriptions remain the row-patch experiment. Neither is this contract.

`src/query-family.ts` — **registered query families** over a host entity plus a
typed value catalog and element rows (Scope-style dynamic properties). Clients
name a registered family and pass validated host and dynamic predicates, or a
bounded AND/OR/NOT tree that mixes both. There is no free-form client query
program and no raw SQL. Execution reuses compiled host/catalog/element grants,
the revision fence, keyset or bounded offset pagination, counts, and
invalidation signals. A request may sort by one declared host field or one
dynamic property value, with the same deterministic `id ASC` tie-break.

`src/query-row-filter.ts` — the JavaScript projection of a compiled contract's
filter (§6). It reads the compiled tree; it does not parse or validate one.

## Resolved decisions (owner, 2026-09-13)

1. **Live-list behaviour.** Workbench delivers `changed` signals and bounded
   refetch. Jump-on-edit is a **client-contract** choice: reading lists
   (library, quotes) stay and signal; small active contexts (Studio-style)
   may jump. The server does not encode jump.
2. **Cross-panel consistency.** Per-result consistency with a visible updating
   state. No cross-panel one-revision atomicity.
3. **Query vocabulary.** Typed filter grammar over declared fields, with
   registered query families for dynamic field references (`eq`, `in`, range,
   `contains`, `isEmpty` / `isNotEmpty`). No free-form client query programs.
4. **Acceptance case.** iPhone-class WebKit and Pixel-class Chromium, artefacts
   library browse/filter workflow; Playwright harness plus one real-device
   check before release. (Measurement lives in Scope; this ADR records the
   gate.)
5. **Change delivery.** Bounded refetch. Row-level patches only if later
   measurements justify them.
6. **Invalidation registration cap.** 32 slots per client (one hub per client
   connection), failing closed — confirmed. A live family subscription occupies
   **three** slots (host, catalog, elements) and is registered atomically: if
   those three would exceed the cap, none are stored. Author-declared family
   *definitions* (the compile-time registry) are a small set and are not this
   cap.

## Grouped/aggregate contract

`compileQueryAggregate` and `executeQueryAggregate` extend the same authorized
query contract rather than adding a second read machine:

- Filters reuse the existing flat/AND/OR/NOT grammar and compiled `scopeFilter`.
- `groupBy` accepts at most four declared scalar dimensions; an empty list
  produces one totals row.
- Measures are closed and typed: `count`, `countDistinct`, `sum`, `avg`, `min`
  and `max`. Numeric measures reject non-numeric fields; aliases must be safe,
  case-insensitively unique and distinct from dimensions. Emitted identifiers
  and aliases are quoted, so reserved SQL words remain valid typed names.
- At most four sort keys may reference a dimension or measure alias. Remaining
  dimensions are appended ascending as a deterministic tie-break.
- Results are bounded to 500 rows and offset 100,000, optionally include the
  total group count, and carry the same `_CommittedRevision.actions` token as
  row pages. Rows, totals and revision are read in one SQLite snapshot.
- Execute revalidates the compiled value through the same compiler (identity
  must match), mirroring the row path: a fabricated `CompiledQueryAggregate`
  cannot widen bounds or inject SQL through ops/directions.
- Empty-set semantics are SQL semantics: an ungrouped aggregate over zero
  authorized rows yields one row with `count = 0` and `sum`/`avg`/`min`/`max`
  = NULL; `countDistinct` ignores NULLs. Dimension and measure values are raw
  stored cells (booleans as 0/1, dates as epoch ms), not row-page hydrated
  values — callers needing hydration compose above this contract.
- No raw SQL, free-form query program, service account or direct-SQL exception
  is introduced.

The aggregate surface is a root library (server-side) contract;
Browser/HTTP client exposure remains later work and does not weaken the
server-side grant-checked capability.

The executable analytics corpus in `test/unified-query-contract.test.mjs`
proves code×speaker matrices, distinct-turn coverage, grouped co-occurrence,
media range aggregates plus authorized overlap reads, secondary sort,
cross-principal isolation, fail-closed validation and snapshot consistency.

## Real-query capability matrix

Surveyed 2026-11-29 (B5) against real Scope query forms; Workbench coverage
re-verified against current main. **Covered** = the typed contract expresses
the semantics. **Partial** = grammar covers a subset; modeling/wiring or
another ticket must finish it. **Gap** = no typed contract exists yet; the
named dependency must land before the legacy form can collapse. Nothing below
authorizes a service-account or direct-SQL exception.

| # | Real form | Workbench coverage | Status / next owner |
| --- | --- | --- | --- |
| 1 | Saved table views (columns, sorts, filters, pins persisted) | Query subset maps to `QueryContract`; view storage/pins are presentation metadata. Secondary sort is not a row-page feature. | **Partial.** View storage stays app-side; parity owns the rest. |
| 2 | Ordinary DataTable lists (search→contains, facets→eq/OR groups, one sort, totals) | Scalar filters, boolean trees, one host-field sort, keyset/offset paging, counts, revision, compiled-grant auth (`src/query-scoped-read.ts`). `unassigned` maps to `isEmpty`, never a sentinel equality. | **Partial.** Grouped/secondary-sort needs go to the aggregate contract; app parity untouched here. |
| 3 | Dynamic property families (every property a column/facet/sort) | Mixed host/dynamic AND/OR/NOT, multiple dynamic predicates, one dynamic-property sort, counts, element-level grants (`src/query-family.ts`). Family pages return host rows, not dynamic property columns. | **Partial.** Typed catalog/element entities + projection are app modeling work. |
| 4 | Insights quote/span boolean + facet queries | Boolean grammar covered; Quote/Span rows, membership, derived fields and per-code rail counts are not declared scalar fields here. | **Partial.** Model rows app-side; grouped facet counts via aggregate contract. |
| 5 | Project analytics DTO (frequencies, co-occurrence, matrices, coverage) | Row pages give counts only. The grouped/aggregate contract (dimensions, typed measures, totals, revision) covers the primitive shape. | **Partial.** Aggregate primitives cover the shape; the analytics DTO/corpus port remains app work. |
| 6 | Index-status grouped reads (counts by modality/status) | Bounded entity lists are ordinary queries; grouped counts are the aggregate contract. Readiness semantics are app/product state. | **Partial.** Grouped counts covered; typed search/index seams own the rest. |
| 7 | Passage FTS with structured filters | Separate FTS/vector/hybrid search contracts exist (`src/fts5-plugin.ts`, `src/vector-plugin.ts`, `src/search-plugin.ts`), but structured field predicates inside candidate selection, shared revision/counts/invalidation are not unified with query pages. | **Partial.** Choose one index path; define field-predicate consumption. |
| 8 | Hybrid/semantic/visual search with grouped hits | Search plugins do not provide this query/result vocabulary (hybrid ranking, grouped output, truncation disclosure). | **Gap.** Preserve legacy path until parity is proven. |
| 9 | Derived-vector bridge (raw vector in project scope, revocation, fencing) | Vector ranking + candidate predicates + pagination covered as search; domain filters, grouped output and a shared query revision identity are not. | **Partial.** Keep search distinct until the unified contract is proven. |

Executable proofs: `test/unified-query-contract.test.mjs` (row pages, families,
aggregate matrices, fail-closed boundaries) and
`test/w5-query-search-vector.test.mjs` (search scope vs structured filters).

## Deferred (not owner-blocking)

- Empty-scope subscribe (zero visible rows at register time).
- Typed structured predicates inside FTS/vector candidate selection; the
  current search plugins expose narrower query-specific filter shapes.

## Consequences

- List screens can load a page without a full-project snapshot.
- Scope integration (pin bump, surface migration) is a later phase; this ADR
  does not change Scope.
- Invalidation storms, unindexed dynamic queries, and cache growth remain
  tracked risks; page size, operator set, per-client invalidation cap, and
  refetch stay bounded rather than introducing incremental result maintenance.
  Element rows in a family join are re-authorized with the element's compiled
  grant so a foreign-owned value cannot change another principal's membership.
