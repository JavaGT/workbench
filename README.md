# workbench

*Workbench for collaborative, persisted, realtime data.*

workbench is to collaborative, persisted, realtime apps what Express is to
request/response apps. Declare your entities, their authorization, and their
reactions; the framework owns the REST routes, the WebSocket live stream, the
event log, the reducers, optimistic UI, gap recovery, and client sync.

Structurally it is a **small machine** (compile → commit → deliver) wearing a
**known-app coat** (auth product, jobs, blobs, UI). See `AGENTS.md` and
`docs/architecture-map.md`.

## Status

**Implemented.** Minimal, focused runtime dependencies (see
[`AGENTS.md`](AGENTS.md#dependencies)). Bun is the only supported runtime
(≥1.4.5): node-compatible built-ins (`node:http`, `node:crypto`, `node:fs`)
plus native `bun:sqlite`. Suite: `bun run test` (Bun).

## Quick start

**Full guide:** **[docs/quickstart.md](docs/quickstart.md)**

```sh
bun install  # once, from the repo root (also emits build/)

# Minimal Note API (curl)
bun examples/minimal-note.mjs
# → http://127.0.0.1:3456  — POST /notes {"title":"hello"}

# Chat sample (two browser tabs, live sync)
bun projects/chat/server.mjs
# → http://localhost:3000
```

```sh
bun run test             # full suite (Bun)
bun run test:coverage    # suite + coverage gate (85%)
bun run bench            # compile/commit/deliver performance report
```

## Functionality reference

**Public API (what apps import):** **[docs/functionality.md](docs/functionality.md)**

Covers entities and fields, grants, app mount/listen, live client
(`@workbench/client`), and optional seams (auth product, jobs, blobs, effects,
schedule/tick, email).

## Documents

| Document | Job |
| --- | --- |
| **[docs/quickstart.md](docs/quickstart.md)** | **Start here** — prereqs, minimal app, chat sample |
| **[docs/AGENT-QUICKSTART.md](docs/AGENT-QUICKSTART.md)** | **Start here for agents** — entrypoints, invariants, checks, RPI/lane/P0-P1 workflow |
| **[docs/consumer-guide.md](docs/consumer-guide.md)** | **Installed-package guide** — entry points, entities and grants, mount, live client, optimistic rollback, pitfalls |
| **[docs/functionality.md](docs/functionality.md)** | **Public API reference** — intended library functionality for apps |
| **[AGENTS.md](AGENTS.md)** | Binding design values (naming, architecture, auth, live) |
| **[CONTEXT.md](CONTEXT.md)** | Domain glossary (Entity, Grant, Scope handle, Kernel, …) |
| **[docs/architecture-map.md](docs/architecture-map.md)** | Modules mapped to compile / commit / deliver |
| **[docs/semantic-operations.md](docs/semantic-operations.md)** | Required durable programming model: Actions, semantic operations, projections, compensation, snapshots |
| **[docs/durable-history-contract.md](docs/durable-history-contract.md)** | Durable history and collaborative-compensation contract |
| **[docs/performance-benchmarks.md](docs/performance-benchmarks.md)** | Repeatable performance workloads, reports, and regression comparison |
| **[docs/performance-results.md](docs/performance-results.md)** | Latest generated benchmark parameters and runtime reference |
| **[SPEC.md](SPEC.md)** | Long-form specification (some historical roadmap wording remains) |
| **[DECISIONLOG.md](DECISIONLOG.md)** | Pointer to the archived decision ledger (`docs/archive/DECISIONLOG.md`) — grep, never read whole |
| **[docs/adr/](docs/adr/)** | Numbered ADRs for settled seams |
| **[PLANS.md](PLANS.md)** | Pointer to the archived execution ledger (`docs/archive/PLANS.md`) — grep, never read whole |
| **[SCOPE-FINDINGS.md](SCOPE-FINDINGS.md)** | What the shipped Scope app proved |
| **[projects/STRESS-TEST-FINDINGS.md](projects/STRESS-TEST-FINDINGS.md)** | Stress-test app synthesis |

## Package entry points

| Import | Purpose |
| --- | --- |
| `workbench` | Server public API (`build/index.mjs`) |
| `@workbench/client` | Browser SDK (staged from `public/workbench-client.mjs`) |
| `workbench/server` | Server-only helpers for sessions, jobs, blobs, and migrations |
| `@workbench/annotated-text` | Annotated-text plugin (entities, coords, authoring) |

## Consumers

Scope installs these packages as immutable git-SHA tarballs (core, client,
annotated-text — see `docs/package-split.md` and `bun scripts/pack-packages.mjs`);
versions must agree with the lockfile (see Scope's
`scripts/verify-workbench-pin.mjs`). Bump version + changelog on every
public-surface change.

## Examples

| Path | What |
| --- | --- |
| `examples/minimal-note.mjs` | Smallest curl-friendly CRUD app |
| `projects/chat/server.mjs` | Auth + live multi-tab chat |
| `projects/todo-app.mjs` | Todo CRUD demo |
| `projects/*` | Stress-test / exemplar apps |
