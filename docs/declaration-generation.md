# Generated public declarations

The published TypeScript declarations are emitted from authored TypeScript in
`src/public/`. Source must never import its own public contract back out of a
hand-written `.d.ts`.

## Layout

| Surface | Authored authority | Generated output |
| --- | --- | --- |
| `workbench` (`index.d.ts`) | `src/public/workbench-entry.ts` + contract modules + implementation modules | thin generated `index.d.ts` re-export into `types/public/workbench-entry.d.ts` |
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
pnpm check:root-shape      # root declaration shape fidelity + no public any
pnpm check:packed-consumer # pack, extract, and typecheck a consumer
pnpm typecheck             # authored src (server-side libs)
pnpm typecheck:client      # authored client declarations (DOM libs)
```

`check:packed-consumer` runs `npm pack`, extracts only the published files into
a throwaway consumer, and compiles a representative import surface with
`skipLibCheck: false`. It catches files missing from `package.json#files`,
relative imports that resolve to a `.ts` source instead of a shipped `.d.ts`,
and shapes that silently degrade to `any`.

`check:dts-parity` is now runtime-export parity only. Shape fidelity is owned
by `check:root-shape`, `check:server-shape` and `check:annotated-shape`, which
compare generated declarations against saved pre-generation surfaces in
`scripts/shape-baselines/`, reject a public `any`, and are wired into
`verify:concise` alongside the packed-consumer strict typecheck. The temporary
`test/fixtures/legacy-declarations/` directory and `LEGACY_COMPARISONS` were
retired after all B1 surfaces were generated and exact shape parity was proven.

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

## B1 close-out

All root, client, server, and annotated-text declarations are generated from
authored TypeScript. No hand-written `.d.ts` declaration surface remains in the
package. `check:dts-parity` guards runtime export names; the three shape gates
and the packed-consumer gate guard types and shape fidelity.

The root gate compares 501 declarations exactly against the saved root surface
and allowlists six deliberately strengthened names (`FetchAdapterRequest`,
`FetchHandler`, `FetchHandlerOptions`, `BunServerHandlersOptions`,
`BunWebSocketLike`, `WorkbenchApp`) whose legacy shapes contained public `any`.
The server gate compares 24 curated declarations; the annotated-text gate
compares 108 declarations exactly. Remaining work belongs to later lanes
(e.g. replacing contract restatements with implementation references).
