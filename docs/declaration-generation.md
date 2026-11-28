# Generated public declarations

The published TypeScript declarations are emitted from authored TypeScript in
`src/public/`. Source must never import its own public contract back out of a
hand-written `.d.ts`.

## Layout

| Surface | Authored authority | Generated output |
| --- | --- | --- |
| `workbench` (`index.d.ts`) | `src/public/workbench-options.ts` + contract modules | `types/public/*.d.ts` re-exported by the hand-written `index.d.ts` |
| `workbench/client` (`client.d.ts`) | `src/public/client.ts` + `src/public/client-*.ts` | `types/public/client*.d.ts`, copied to root `client.d.ts` |
| `workbench/server` | `src/public/server.ts` + `src/public/server-contracts.ts` + `src/public/server-transport-contracts.ts` + implementation modules | `types/public/server.d.ts`, `types/src/**`, thin `src/server.d.ts` re-export |
| `workbench/annotated-text*` | `src/public/annotated-text-entry.ts`, `annotated-text-coords-entry.ts`, `annotated-text-authoring-entry.ts` | thin generated `annotated-text*.d.ts` re-exports into `types/public/annotated-text-*-entry.d.ts` |

The server entry reaches implementation modules, so their declarations are
emitted under `types/src/**` and shipped. `src/server.d.ts` is generated as a
single `export * from '../types/public/server.js'`; the runtime export still
comes from `src/server.ts` → `build/server.mjs`. A small set of call signatures
that must keep accepting the root `WorkbenchDatabase` shape lives in
`src/public/server-contracts.ts` as declaration-only shims.

Contract vocabulary moved out of the old hand-written declarations lives beside
the entry authorities (`core-contracts.ts`, `entity-contracts.ts`,
`query-contracts.ts`, `annotated-text-contracts.ts`,
`annotated-text-field-contracts.ts`, `sqlite-schema-contracts.ts`). These
restate the public projection; a later slice replaces each restatement with a
reference to the implementation module it mirrors.

## Commands

```sh
pnpm generate:dts          # regenerate types/ and root client.d.ts
pnpm check:dts-fresh       # fail if generated output is stale
pnpm check:dts-parity      # runtime exports + shape parity vs legacy baseline
pnpm check:server-shape    # server declaration shape fidelity + no public any/unknown
pnpm check:annotated-shape # annotated-text declaration shape fidelity + no public any
pnpm check:packed-consumer # pack, extract, and typecheck a consumer
pnpm typecheck             # authored src (server-side libs)
pnpm typecheck:client      # authored client declarations (DOM libs)
```

`check:packed-consumer` runs `npm pack`, extracts only the published files into
a throwaway consumer, and compiles a representative import surface with
`skipLibCheck: false`. It catches files missing from `package.json#files`,
relative imports that resolve to a `.ts` source instead of a shipped `.d.ts`,
and shapes that silently degrade to `any`.

`test/fixtures/legacy-declarations/` holds the pre-generation `index.d.ts`,
`client.d.ts`, `server.d.ts`, and the three `annotated-text*.d.ts` files.
`check:dts-parity` compares the current
surfaces against the index/client baselines declaration by declaration,
resolving named re-exports. Remove a fixture entry from `LEGACY_COMPARISONS`
only when that surface is fully generated; never edit the fixtures to accept
drift. `check:server-shape` compares a curated set of server declarations with
`server.d.ts` and rejects any `any`/broad `unknown` in the generated public
declarations; the packed-consumer gate backstops those assertions with strict
type checks.

## Running the gates in this worktree

The shared worktree's install recorded pnpm's ignored build scripts, so the
pre-run dependency check refuses to start a script. The exact passing invocation
used for these gates is:

```sh
pnpm --config.verify-deps-before-run=false run <script>
# e.g.
pnpm --config.verify-deps-before-run=false run verify:concise
pnpm --config.verify-deps-before-run=false run typecheck
pnpm --config.verify-deps-before-run=false run typecheck:client
pnpm --config.verify-deps-before-run=false run check:packed-consumer
```

A fresh clone with a clean install does not need the override.

## Known flake

`scripts/run-tests.mjs` occasionally reports a `local-outbox` poll timeout while
other work is loading the machine. Re-run the focused file with the same force-exit
flag the runner uses (`node --test --test-force-exit test/local-outbox.test.mjs`)
before treating it as a B1 regression.

## Remaining B1 work

1. Finish the remaining hand-written `index.d.ts` surface (app/server/query
   families, erasure values) and replace contract restatements with references
   to implementation modules.
2. Replace the legacy baseline comparison with the packed-consumer gate as the
   only declaration gate, then update `verify:concise` (B13).

`workbench/server` keeps its runtime-export parity entry in `PAIRS`. Its
baseline fixture is compared by `check:server-shape` rather than
`LEGACY_COMPARISONS`: most generated names legitimately inherit richer
implementation shapes, while the curated declarations and the no-any/no-unknown
rules enforce the public contract that mattered in the hand-written declaration.
The three `workbench/annotated-text*` fixtures are compared in full by
`check:annotated-shape` (108 declarations, exact match) and stay in place as the
baseline for the generated surfaces.
