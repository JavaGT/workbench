# Handoff: JavaGT/workbench#73 — client fold/reconciliation redesign

Continue implementing #73 in `/Users/server/Development/workbench`. Ticket: `gh issue view 73 --repo JavaGT/workbench`. Design: Scope ADR 0025 item 2 (`wiki/decisions/0025-anchored-annotation-ranges.md`).

## What changed so far (NOT committed)

Only two files are this ticket's work. **Do not commit the other dirty files** — they belong to other agents (#79 auth/principal, #80 sqlite adapter, examples, test-results).

1. `public/workbench-annotated-text-continuous.mjs`
   - Added `insertAnchorForOffset` + `textOperationForOffsetEdit` (client copies of the server primitives) so optimistic/draft paint can advance a family from an offset edit.
   - Still missing: `applyOffsetTextEdit` (compose delete+insert). Snapshot already imports it.

2. `public/workbench-annotated-text-snapshot.mjs`
   - `materializeRecipientRanges` v2 now **returns anchored endpoints** (no `projectEndpointToOffset`).
   - Added `isOffsetRange`, `resolveRangeOffsets`, `resolveRangesOffsets`, `familyMatchingText`, `shiftOffsetRangesOverEdit`, `shiftOffsetRangesOverText`.
   - **Broken / incomplete:** still imports `applyOffsetTextEdit` (undefined). `projectPendingAnnotatedTextDocument` still calls `projectRangesOverEdit`. Old `projectRangesOverEdit` / `projectRangesOverText` still exported.

No tests updated. No gates run for this work.

## Design decisions (locked in)

- **Keep anchors on `document.ranges` for v2.** Do not collapse to offsets at materialize, fold, optimistic, or queued view. Resolve at point of use via `projectEndpointToOffset(family, endpoint)`.
- **v1 / redacted stays offset-only.** `shiftOffsetRangesOverEdit` / `shiftOffsetRangesOverText` only move numeric ranges; anchored ranges pass through unchanged.
- **Do not mutate `familyReplica` on optimistic/draft.** `applyTextOperation` returns a new family. Paint/optimistic advance a *copy*.
- **Expose `session.family`** so the editor and tests can resolve. Redacted sessions have `family === null`.
- **Fold collapse check** (`range.start >= range.end` in `applyAnnotatedTextFoldDispositions`) must resolve endpoints first — objects are not comparable.
- **`applyAnnotatedTextFoldDispositions` authority is unchanged** (server still decides delete-vs-orphan).
- Remove public `projectRangesOverEdit` / `projectRangesOverText` once callers are gone.

## Remaining work (in this order)

1. Add `applyOffsetTextEdit(family, from, to, text)` in `public/workbench-annotated-text-continuous.mjs` (delete then insert; unique 32-hex actors per op; do not mutate input family).
2. Finish snapshot: `projectPendingAnnotatedTextDocument` keeps v2 anchors, shifts v1 offsets only. Delete `projectRangesOverEdit` / `projectRangesOverText`.
3. Fold (`public/workbench-client.mjs` `foldAnnotatedTextDocument` ~3571): drop `projectRangesOverText`; keep `currentDocument.ranges`. Resolve inside dispositions collapse check. Queued view (~3671): keep anchors; shift offset-form only. Expose `get family()`.
4. Editor `paintDisplay` (`public/workbench-annotated-text-editor.mjs` ~839): resolve via `session.family` advanced by draft (`applyOffsetTextEdit`); if no family, `shiftOffsetRangesOverEdit`.
5. Types: `AnnotatedTextRange` in `annotated-text-coords.d.ts` becomes the anchored|offset union (mirror `AnnotatedTextRecipientRange` in `index.d.ts:635`). Add `family` to `AnnotatedTextHttpSession` in `client.d.ts`.
6. Drop coords re-exports (`public/workbench-annotated-text-coords.mjs:19-20`). Update `test/annotated-text-coords-parity.test.mjs`, `test/public-contract.test.mjs`, `type-test/public-api.ts`.
7. Update offset-readers:
   - `test/annotated-text-anchored-wire.test.mjs` materialize test currently expects `{ start: 6, end: 11 }`.
   - `test/annotated-doc-demo-smoke.test.mjs` (`range.start` as number after reconcile).
   - `test/annotated-text-fold-disposition.test.mjs` optimistic `range.start >= range.end`.
8. Add focused tests (ticket AC): fold resolves anchors through edits; optimistic splice; draft paint; redacted offset-only unchanged.
9. Gates: `node scripts/emit-ts.mjs --print`, `node --test test/emit-ts-fresh.test.mjs`, `node scripts/run-tests.mjs`, `pnpm lint`, `pnpm typecheck`. Commit only this ticket's files. Do not push. Do not touch `/Users/server/Development/scope`.

## Suggested skills

- `implement` — finish the remaining seams and tests.
- `code-review` — after gates, review against ADR 0025 item 2 + ticket AC.
