# AGENTS.md

Generic rules governing design decisions in this project. Apply to every change.
These are preferences expressed by the author; treat them as binding direction for
naming, architecture, authorization, data, and live behavior.

## Agent skills

### Issue tracker

Issues and specs live in this repository's GitHub Issues and are managed with `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the canonical Matt Pocock skill labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See `docs/agents/triage-labels.md`.

### Pain journal

While working, append one-line friction notes to `~/.config/opencode/pain-journals/workbench.md` when you encounter them: slow checks, misleading names, missing types, docs that lied, or context you had to reconstruct. Use `- YYYY-MM-DD area one line`; never stop task work to write these, and never record credentials, private payloads, transcripts, or full logs.

### Domain docs

This is a single-context repository. Read `CONTEXT.md` and relevant records under `docs/adr/`. See `docs/agents/domain.md`.

Performance reference: read `docs/performance-results.md` for the latest recorded benchmark parameters and expected runtimes. Treat results without a recorded Git commit as directional measurements from a dirty or otherwise unverified worktree.

Agent entrypoint: `docs/AGENT-QUICKSTART.md` (1-page map). Historical `DECISIONLOG.md` and `PLANS.md` are archived under `docs/archive/` — search with grep, never read whole.

## Development lanes

All Workbench source, test, documentation, and workflow writes go through a managed lane. Create one with `pnpm lanes create <name> --owns <path>...` from the Workbench checkout; the canonical checkout is read-only for authoring. Lanes use literal path ownership, refuse overlaps, record milestones and expiry, enforce committed scope at close, and are closed with `pnpm lanes close <name> --reason "..."`. If ownership must grow, record it with `pnpm lanes extend <name> --owns <path>...` before closing. Never create ad-hoc worktrees or merge a lane silently. A T3 thread launched in its own `.t3/worktrees/...` worktree is already that thread's isolated lane: edit and commit there directly, do not create a second lane, and never move another session into it (one writer per worktree). Read [`docs/agents/lane-delivery.md`](./docs/agents/lane-delivery.md) before dispatching or handing off work. Scope has a separate lane registry; a Scope lane never owns Workbench paths. Heavy checks run through the flow gate (`pnpm verify:concise`, `pnpm flow gate status`, `pnpm flow main-health <sha>`); read [`docs/agents/flow-gate.md`](./docs/agents/flow-gate.md) before polling locks or trusting a commit verdict.

## Naming

- **Be specific.** A name should say what a thing IS, not a generic category it
  belongs to. Avoid vague words (`module`, `item`, `data`, `thing`). Prefer the
  concrete domain noun (`entity`, `document`, `share`).
- **Type-first, mechanism-second.** When a thing has a kind and a modifier, put
  the kind first: `text.crdt`, not `crdt.text`. The reader learns what a thing is
  before how it works. The bare kind (`text`) is the sensible-default mechanism.
- **Distinguish similar but different concepts with distinct names.** Don't reuse
  one word for two related ideas. If two things differ, name them differently
  (e.g. invite-notifications vs email-style messaging are not the same "inbox").
  If they are the same, use one name.
- **Avoid jargon when a plain word works.** `checks` over `predicates`. If a term
  needs explaining before a reader understands it, find one that doesn't.

## Architecture

### The machine (three loops)

Workbench is a **small essential machine** wearing a **known-app coat**. The
machine is three loops — not “whatever files exist under `src/`”:

1. **Compile** — declaration → compiled Entity (handlers, DDL, grants, effects,
   schedules, routes). Author writes shape once; the framework derives runtime.
2. **Commit** — action → authorize → handler → sequenced event on the committed
   log → row projection (+ in-txn effects). One write authority.
3. **Deliver** — post-commit → re-authorize → transport → client **Replay
   decision** → fold. Own echoes and foreign events share the same decision.

Every module either serves one loop, names a **grammar** for one loop (Event
handle, Scope handle, Replay decision), or is coat/ops. If a change invents a
**second machine** (second write path, second auth engine, second fold), reject
it. Coat (passkeys, jobs, blobs, UI kit) is allowed; second machines are not.

Map of modules to loops: `docs/architecture-map.md`.

### Kernel stays thin

- **Kernel** assembles the durable mutation server (handlers, named durable
  variant, admission, write queue) and registers **engaged** post-commit
  consumers. It does not implement Live latch, blob finalize, email, or clocks.
- A new post-commit or clock behavior lives in the **module that owns that seam**
  and contributes a consumer/starter. Declaration-driven engagement, not a
  growing hand-list of special cases inside `kernel.mjs`.

### Source of truth: `src/**/*.ts` is authored, `build/**/*.mjs` is derived

- Agents edit `src/**/*.ts` only. The emitted `.mjs` runtime lives in `build/`,
  regenerated by `scripts/emit-ts.mjs` (`pnpm build`); treat it as untouchable —
  a hand-edit is silently overwritten on the next emit, so `src/` must never
  contain `.mjs` (`test/emit-ts-fresh.test.mjs` fails closed on a stray emitted
  sibling).
- Public package entrypoints (`package.json` `exports`) resolve into `build/`;
  the hand-maintained browser surface stays in `public/`.
- `build/` is uncommitted output (gitignored): `package.json` `prepack` and
  `prepare` regenerate it from `src/` when a tarball is packed or the package
  is installed from git, so consumers always ship fresh emissions and reviews
  never diff generated code. Emit needs devDependencies (`esbuild`, `idb`),
  so git installs must not omit dev deps; registry tarball installs
  never run `prepare`. npm git installs run `prepare` with no config; pnpm git
  installs need an `allowBuilds` entry for workbench or prepare is refused.
  Run `pnpm build` once after a fresh clone before running a single test file
  directly, or any `check:*` script on an `--ignore-scripts` install (check
  scripts read `build/` and never emit). The `.githooks/pre-push` guard
  (`pnpm setup:hooks`, [issue #129](https://github.com/JavaGT/workbench/issues/129)) still
  re-emits and refuses pushes when the committed generated `public/` leaves
  are stale.
- **Bun is the only supported runtime** (`engines.bun >=1.4.5`): no Node
  driver branch, no node:test runner, no Node CI jobs. The `ws` package remains
  as a library running on Bun inside `listen()`'s HTTP-server skin;
  `Bun.serve` hosts use `live-delivery-bun-ws.ts` instead. Adding a second
  runtime back needs a consumer who actually runs it. CI installs use
  standalone pnpm; pnpm may still invoke runner-provided Node for dependency
  lifecycle scripts (e.g. esbuild's postinstall) — no Workbench code, test,
  or typecheck runs on Node.

### Grammar modules are load-bearing

- **Event handle**, **Scope handle**, and **Replay decision** concentrate identity
  and cursor grammar. Do not reintroduce ad-hoc `indexOf(':')` / dotted-string
  parse / hand-rolled dup-gap logic beside them.
- Zero-import browser client may **embed** pure grammar generated from authored
  source. Freshness and behavioral contract tests prevent drift; a hand-maintained
  copy is not allowed. Folds may stay separate; replay decision must not.

### Core rules

- **Use semantic operations and reducer projections.** For a durable change,
  name the user/domain intent, the exact contribution it makes, and the
  deterministic reducer that projects it. A later action compensates,
  transforms, or supersedes that contribution against *current* state; it does
  not broadly restore saved state over unrelated concurrent work. Normal
  collaborative undo/redo follows this rule and is an ordinary durable action.
  Snapshot/bootstrap/resync is allowed for recovery and delivery, but is never
  the semantic definition of a normal collaborative action. Use
  [`docs/semantic-operations.md`](./docs/semantic-operations.md) when designing
  durable state, collaboration, retries, conflicts, or history.
- **Prefer a singular system.** One way to do a thing. Multiple pathways to the
  same goal drift apart, conflict in unexpected ways, and confuse. If a second
  path seems needed, fold it into the first or remove the first — don't run two
  in parallel.
- **A new general mechanism retires the special-case it generalizes, in the same
  change.** When you introduce a more-general mechanism (a registry, a uniform
  evaluator, a single pipeline) that *subsumes* an existing hand-rolled path, you
  migrate the old case onto the new mechanism NOW — you do not leave the old path
  running beside the new one "because it works." A working second path is still a
  second path: its agreement with the new path today is unverified luck, not
  safety, and it is the exact seam where the two drift tomorrow. This OUTRANKS
  "subtract before you add" and "build no further" when they are read as "don't
  touch working code" — minimal-diff is about not adding *unneeded* concepts, never
  an excuse to keep a redundant pathway alive. The larger, riskier migration that
  ends with one mechanism beats the smaller change that ends with two. (Pay the
  cost behind a green test suite: migrate, then prove the suite still passes.)
- **Declaration absorbs imperative wiring.** Behavior should flow from declared
  shape, not hand-written glue. If you're writing wiring (`on`, `emit`, mount
  config) that restates what the declaration already implies, the declaration
  should own it.
- **Subtract before you add.** Before adding a concept, ask what existing concept
  it makes unnecessary. The smallest change that removes ceremony is the target,
  not the floor.
- **The deletion test gates every abstraction.** Delete a candidate abstraction
  and watch the code. If one concept *absorbs* another and the net line count
  drops, it **concentrates** — keep it. If the same code merely *moves into a
  config object* behind a new name, same net count, it **relocates** — reject it.
  A generator's pure half (a derivable schema, a uniform reducer) may concentrate;
  its varying half (a per-entity authorize/handler body) stays hand-written, never
  encoded into a config DSL.
- **Build for the known use cases proactively, but no further.** The foundation
  is built for the `projects/*` stress-test apps up front, not landed
  incrementally as each app stubs its toe. The bar is "a real app in the set needs
  this shape," never "build every conceivable knob" — proactive is not exhaustive.
  Field kinds, offline stores, and auth product features must re-defend this bar.
- **When several known-use-case gaps are all required, sequence and start.** Do
  not ask the user to rank prerequisites that the current port clearly needs.
  Pick the safest small order, implement one bridge at a time behind tests, and
  escalate only real tradeoffs or blockers (for example, two incompatible public
  API shapes), not obvious sequencing choices.
- **Fail closed.** When a default carries a security opinion, the default is the
  restrictive one: auth-on, private-by-default. Allowlists, not denylists.
- **One reconciliation path.** A client event becomes state in exactly one place
  (`ingest` / LiveList fold after **Replay decision**), for the client's own
  echoed events and for foreign live events alike. There is no second "apply"
  path. Optimistic apply is a *visible placeholder*; the fold is what resolves
  it. A dual reconciliation path is the source of "the two clients disagree"
  bugs — structurally forbidden.
- **Persistence is opt-in by engaged seam, not a class field.** An action's class
  (durable, ephemeral, volatile) is *emergent* from which seams it engages, never
  a label it carries. Engage the persistence seam and it is durable; don't and it
  is ephemeral. Reaching a capability means engaging its slot, not setting a flag
  the framework reinterprets.
- **Pipeline variants are named wholes, not orthogonal flags.** Where the dispatch
  pipeline varies (durable vs live), a spec selects a *named, pre-validated
  variant*, never toggles individual stages with independent booleans. Orthogonal
  flags form an incoherent lattice that can half-apply; a named variant cannot.
- **Transports are skins, not authorities.** HTTP and WebSocket present the
  Kernel and Live Delivery; they do not invent a second mutation or auth model.
- **Auth product features are plugins on Principal + routes**, never a parallel
  grant system. Passkeys, TOTP, invitations, membership sugar expand the *coat*;
  they must still resolve through the one check registry and route/row gates.

## Authorization

- **Authorization is always functions** — never magic words, string sentinels, or
  static values. Decisions are computed, not matched.
- **Allowlist over denylist.** Name the capability that grants access, not the
  condition that denies it.
- **No second auth path.** Every transport (REST, live stream, subscriptions) runs
  through the same authorization engine. Live events are re-authorized before
  delivery, not bypassed. This applies *within* the engine too: a capability
  (`owner`, `collaborator`) resolves through ONE check registry evaluated in both
  modes — compiled to SQL for the row-scope filter and run as a boolean at request
  time — never a role-map for one mode plus a separate derived function for the
  other. When a check gains a second mode, route the existing checks through the
  same registry rather than letting the old per-mode handling persist.

## Data & queries

- **No magic strings** for field references, event names, or collection handles.
  Prefer typed handles; derive identifiers from declared shape.
- **Relations are typed foreign keys**, explicit about their target, with
  auto-traversal and population. Opaque sugar that hides the FK target is
  rejected.
- **A collection owned by one side is a field on that entity**, not a standalone
  table, when the relation is genuinely owned by one side.

## Live / sync

- **Fields are reactive primitives** that own their persistence, sync strategy,
  and event emission. Events are derived from field mutations, not hand-emitted.
- **Uniform transport.** Pick one live transport (WebSockets here) and use it
  consistently; don't mix transports per feature.
- **Out-of-band effects are projections over the committed log**, not a new effect
  primitive. An in-transaction effect (`{ mutate, with }`) must be atomic with its
  origin; a webhook, email, or external call must *not* (it leaves the process and
  cannot join the DB transaction), so it runs as a post-commit projection consumer
  — independently durable, retried on its own, never rolling back the origin.

## Defaults

- **Sensible defaults are baked into the framework**, not hand-applied by the app.
  If the app has to mount error handlers, shutdown traps, or the events endpoint,
  that's a leak — the framework owns it.
- **Two default-on layers**: a route gate (auth required) and a row gate (grant).
  Both on by default; opt out explicitly, never implicitly.

## Dependencies

Workbench does not enforce a rigid zero-dependency budget, but every dependency must earn its place under strict scope and craft standards:

- **Do few things well.** Prefer focused, single-purpose libraries over kitchen-sink frameworks or grab-bag utility belts. A dependency should solve one well-bounded, hard problem (protocol framing, WebAuthn/crypto, streaming parsing, SIMD/vector math, statechart lifecycles) with high craft — never pull in an ecosystem.
- **Pay for hard problems, not convenience.** Add a dependency when hand-rolling it would be subtle, spec-heavy, security-sensitive, or a long-term bug magnet (RFC/spec compliance, concurrency/reconnect lifecycles, binary wire codecs, crypto/auth verification, streaming parsers). Do not add a package to save 40 lines of straightforward code.
- **Contained behind one seam — never a second machine.** A dependency must sit cleanly behind an existing Workbench seam (a loop, a coat plugin, or a client protocol). It must not dictate Workbench's architecture, introduce a parallel write/auth/reconciliation path, or leak its own types or concepts across Workbench's public API.
- **Shallow tree, clean boundaries.** Prefer packages with zero or minimal transitive dependencies, native ESM, strong TypeScript types, and stable releases (avoid beta/churning packages in Workbench's runtime). Keep browser-exported entrypoints (`workbench/client`) especially lean; if a browser seam adopts a dependency, bundle or bound its byte footprint rather than forcing heavy runtimes onto consumers.
- **Pass the deletion test.** Adopting a dependency must delete or replace substantial hand-rolled complexity (or measurably move a hot-path bottleneck) — never sit beside a legacy hand-rolled path as a second pathway.

## Product stage

- **This is a beta product.** Build for the long-term best version of the tool; the
  shape may change as much as it needs to in order to get there. Do not default to
  the short-term/least-effort path merely because the long-term move is more work —
  the smallest change that *solves the problem* is the target, never the smallest
  change that *preserves a path that will have to be torn out*.
- **When unsure of the long-term-better move, consult an expensive model**
  (`claude-opus-4-8-expensive` / `openai-gpt-5.5-expensive`) for *direction* before
  defaulting to the minimal path — especially on architecture forks where a wrong
  premise gets ratified by agreement. The consult reports a plan only; the lead
  synthesizes it, verifies its load-bearing claims against the code, and owns the
  decision. Use sparingly.
