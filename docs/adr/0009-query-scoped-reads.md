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

## B5 real-query capability matrix (2026-11-29)

**Evidence basis.** Workbench `bc0fa29ac4c75991cb32451b0aa57f74fa5ea73e`
and the read-only Scope checkout at `7e6689a342b65a4d6640b5f96fbd0bfffe75ad0e`.
The Scope checkout has 50 dirty paths, so the `scope2/...` citations below
record the observed working tree, not a clean release. The executable proofs use
synthetic Workbench fixtures; no Scope payload or production data is copied.

**Status meanings.** **Covered** means the existing typed Workbench contract can
express the required query semantics. **Partial** means the grammar covers a
subset but Scope modeling/wiring or another Workbench ticket must finish it.
**Gap** means no typed Workbench read contract exists and the named dependency
must land before the legacy form can be collapsed.

| # | Real Scope form | Required semantics and source | Workbench coverage at B5 | Status / next owner |
| --- | --- | --- | --- | --- |
| 1 | Saved table views and local query state | Views persist columns, primary/secondary sort, filters, query text, boolean expression and pins in table preferences; applying a view resets paging (`scope2/src/state/types.ts:85-111`, `scope2/src/features/tables/slice.ts:87-128`). | The query subset maps to `QueryContract`; names, columns, pins and view ids remain presentation metadata. Secondary sort is not part of the row-page contract. | **Partial.** Keep view storage in Scope; E2/G4 own query parity. |
| 2 | Ordinary DataTable list queries | Search becomes `contains`; facet terms become `eq`; multi-value facets become OR groups; an explicit AND/OR/NOT expression shadows flat state (`scope2/src/lib/query-request.ts:18-27,88-104`, `scope2/src/lib/query-to-sql.ts:54-84,117-139`). Requests carry one sort and offset/limit; results add `filteredTotal`, authorized `total` and `hasMore` (`scope2/backend/contract/access-and-query.ts:270-287`, `scope2/backend/repository/methods-rows.ts:68-98`). The ten table schemas are projects, artefacts, transcripts, turns, speakers, codes, cases, notes, jobs and members, each with a required membership/project scope (`scope2/backend/table-sql-schemas.ts:30-221`). | Scalar filters, boolean trees, one host-field sort, keyset/offset paging, counts, revision and compiled-grant authorization are covered (`src/public/query-contracts.ts:50-75`). `unassigned` maps to `isEmpty`/SQL NULL, not a sentinel equality (`scope2/backend/table-sql-schemas.ts:95-98`). Secondary, computed and relation-derived sorts are absent from row pages; B21 aggregate sort covers grouped analytics. | **Partial.** E2 owns Scope row-page parity; E4 owns aggregate parity. |
| 3 | Dynamic artefact/speaker property families | Every artefact property can be a column/sort; facets are limited to kind/date/location. Date is numeric and search includes property values (`scope2/src/components/screens/corpus.tsx:152-235`). Physical values are one TEXT column keyed by host + property name; speaker property storage exists but has no equivalent query surface in this corpus (`scope2/backend/schema.ts:37-42,208-213`). | Mixed host/dynamic AND/OR/NOT, multiple dynamic predicates, one dynamic-property sort, counts and element-level grants are covered (`src/public/query-contracts.ts:128-146`). Family pages return host rows, not dynamic property columns. | **Partial.** C3/E1 must declare typed catalog/element entities, grants and projection. |
| 4 | Insights quote/span boolean and facet queries | Search spans quote text, artefact name, display speaker and code labels; code all/any, artefact and speaker facets combine through a recursive AND/OR/NOT grammar (`scope2/src/lib/insight-query.ts:23-30`, `scope2/src/lib/insight-query-expression.ts:2-7`, `scope2/src/lib/insight-rows.ts:87-150`). | The boolean and grouped-count grammars are covered, but Quote/Span host rows, quote-code membership, speaker overrides and derived search fields are not declared scalar fields or family counts. | **Partial.** C3/E1 model the rows; E2 owns query parity. |
| 5 | Project analytics/grouped aggregate DTO | Totals, per-code text/media/artefact/speaker frequencies, co-occurrence, code×speaker/case matrices, coverage and ratios are produced in one project transaction (`scope2/backend/repository/analytics.ts:31-88,135-310`). | B21 now provides typed dimensions, count/count-distinct/sum/avg/min/max measures, deterministic secondary sort, totals and revision provenance under the compiled grant. Scope's DTO and corpus is not yet ported. | **Partial — B21 landed;** E4 ports the analytics corpus. No service-account or direct-SQL exception. |
| 6 | Multimodal index-status grouped read | Active/staging generation, readiness, provider availability/reason, modality counts, stale-source count and the latest 20 indexing jobs (`scope2/backend/multimodal-index/status.ts:20-35,37-136`). | The bounded jobs list is an ordinary entity query; readiness and `GROUP BY modality` counts are not. | **Gap — B21** for grouped status; B17/B23 own typed search/index seams. |
| 7 | Passage FTS search | Literal quoted terms combined by FTS5 AND; project/code/case/`includeUncoded` filters; rank then passage id; bounded limit; each hit carries its projected source revision (`scope2/backend/passage-search/filter.ts:17-25,42-95`, `scope2/backend/passage-search/effects.ts:88-135`). | Workbench has a separate FTS/vector/hybrid search contract (`src/public/client-query.ts:66-129`), but not Scope's code/case/uncoded predicates combined with query revision, counts and invalidation. The FTS plugin accepts only its configured scope predicate. | **Partial — B6.** Choose one index path and define field-predicate consumption. |
| 8 | Multimodal hybrid/semantic/visual search | Text/image/similar-segment input, hybrid/lexical/semantic modes, modality/artefact/code/speaker/case filters, context neighbors, neighbour bonus, grouped hits and paging. Responses disclose effective/degraded mode, readiness, total groups and truncation (`scope2/backend/contract/multimodal.ts:128-160`, `scope2/backend/multimodal-search/validation.ts:77-147`, `scope2/backend/multimodal-search/service.ts:199-281`). | Separate Workbench search plugins do not provide this query/result vocabulary. Image input, similar-to exclusion, modality quotas, context expansion and grouped output are outside query/family. | **Gap — B6/B23.** Preserve the legacy path until parity is proven. |
| 9 | Workbench derived-vector search bridge | Model/dimensions/optional space identity + raw vector within a project scope, with membership revocation, parent-revision fencing and purge (`scope2/backend/workbench-runtime.ts:216-251`, `scope2/backend/workbench-vector.test.ts:205-230`). | Vector ranking, exact-match candidate predicates, current-parent admission and pagination are covered as search. Domain filters, grouped output and a shared query revision/invalidation identity are not. | **Partial — B6.** Keep search distinct until the unified contract is proven. |

### Scope-side gaps exposed by the matrix

- `executeWorkbenchTableQuery` is an adapter helper, not the production table
  read path. It lacks transcripts, turns and members, does not accept/inject the
  current `projectId`, and silently substitutes a default for unknown sort fields
  (`scope2/backend/workbench-query.ts:25-81,110-160`).
- Scope's expression grammar is recursive without depth/leaf/flat-filter caps
  (`scope2/src/lib/insight-query-expression.ts:2-7,139-153`), while Workbench
  enforces those bounds (`src/query-scoped-read.ts:37-45`). A saved/user expression
  can therefore compile in Scope and then fail at the Workbench boundary.
- One TEXT property-value column cannot satisfy the family contract's typed
  text/number/epoch/boolean/option columns, and family pages do not project the
  dynamic property columns the current tables display.

### Retirement decision and executable proof

B5 removed **no legacy query form**, and B21 removes none. The covered subsets
may be collapsed only after the Scope entities, grants, families and parity
corpus exist. Scope's analytics DTO remains E4; derived Insights fields remain
C3/E1/E2; multimodal filters remain B6/B23. None are silently downgraded to
client filtering or direct SQL.

The proof suites are:

- `test/unified-query-contract.test.mjs` — saved-list paging, a distinct Insights
  boolean shape, dynamic DataTable predicates/sort, and the fail-closed row-page
  boundary that routes grouping, facets, aggregates and secondary sort to B21.
- `test/w5-query-search-vector.test.mjs` — current-row search admission, FTS scope
  versus extra structured filters, and selective vector equality predicates
  applied before pagination.
- The focused query suite passes 82/82 on the B5 candidate.

## B21 grouped/aggregate contract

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
- No raw SQL, free-form query program, service account or direct-SQL exception
  is introduced.

B21 exposes the root library surface used by server-side Scope adapters.
Browser/HTTP client exposure remains E2/G4 work after the stale declaration lane
handoff; it does not weaken the server-side grant-checked capability.

The executable analytics corpus in `test/unified-query-contract.test.mjs`
proves code×speaker matrices, distinct-turn coverage, grouped co-occurrence,
media range aggregates plus authorized overlap reads, secondary sort,
cross-principal isolation, fail-closed validation and snapshot consistency.

## Still deferred

- Empty-scope subscribe (zero visible rows at register time).
- Scope analytics DTO/corpus port (E4); the B21 aggregate primitives are landed.
- Typed structured predicates inside FTS/vector candidate selection (B6); the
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
