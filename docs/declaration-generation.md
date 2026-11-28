# Generated public declarations

The published TypeScript declarations are emitted from authored TypeScript in
`src/public/`. Source must never import its own public contract back out of a
hand-written `.d.ts`.

## Layout

| Surface | Authored authority | Generated output |
| --- | --- | --- |
| `workbench` (`index.d.ts`) | `src/public/workbench-options.ts` + contract modules | `types/public/*.d.ts` re-exported by the hand-written `index.d.ts` |
| `workbench/client` (`client.d.ts`) | `src/public/client.ts` + `src/public/client-*.ts` | `types/public/client*.d.ts`, copied to root `client.d.ts` |
| `workbench/server` | still hand-written `src/server.d.ts` | next slice |
| `workbench/annotated-text*` | still hand-written `annotated-text*.d.ts` | next slice |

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
pnpm check:packed-consumer # pack, extract, and typecheck a consumer
pnpm typecheck             # authored src (server-side libs)
pnpm typecheck:client      # authored client declarations (DOM libs)
```

`check:packed-consumer` runs `npm pack`, extracts only the published files into
a throwaway consumer, and compiles a representative import surface with
`skipLibCheck: false`. It catches files missing from `package.json#files`,
relative imports that resolve to a `.ts` source instead of a shipped `.d.ts`,
and shapes that silently degrade to `any`.

`test/fixtures/legacy-declarations/` holds the pre-generation `index.d.ts` and
`client.d.ts`. `check:dts-parity` compares the current surfaces against those
baselines declaration by declaration, resolving named re-exports. Remove a
fixture entry from `LEGACY_COMPARISONS` only when that surface is fully
generated; never edit the fixtures to accept drift.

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

1. `src/server.d.ts` is still a hand-written declaration inside `src/` that
   imports `../index.d.ts`. Generate it from `src/server.ts` and the
   implementation modules.
2. Generate `annotated-text.d.ts`, `annotated-text-coords.d.ts` and
   `annotated-text-authoring.d.ts` from authored sources; `annotated-text.d.ts`
   currently re-exports from `index`.
3. Finish the remaining hand-written `index.d.ts` surface (app/server/query
   families, erasure values) and replace contract restatements with references
   to implementation modules.
4. Replace the legacy baseline comparison with the packed-consumer gate as the
   only declaration gate, then update `verify:concise` (B13).
