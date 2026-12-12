# Annotated Text T8 — Measurement Structural Adapters

> Superseded (issue #33): annotated text is now **blockless continuous text**.
> The block-based adapter contract below — `validate`/`partition`/`combine`
> over `blockText` and `utf16Offset`, built for atomic split/merge — is
> historical: there are no blocks to split or merge. Current measurements are
> plain opaque payloads `{id, family, formatVersion, payload}` with no blockId
> and no offsets (see `src/annotated-text-recipient-projection.ts`).

## Status

[IMPLEMENTED — TERRA APPROVED 2026-07-25] T8 establishes the structural adapter contract and declaration-time validation but does not attach runtime actions or Scope integration.

## Delivery Cutover

- `registerAnnotatedTextStructuralExtension(name, spec)` is exported from both `workbench` and `workbench/annotated-text` as the supported consumer registry for structural measurement adapters. Each spec is a frozen plain object with `{version: 1, validate}` plus any subset of the optional callbacks `{edit, partition, combine, projectForRecipient}` (validate-only extensions are legal). Every callback present is made frozen at registration and must be a named direct synchronous function; async, bound, and proxied callbacks are rejected.
- The structural adapter name must match a registered semantic contract of kind `'measurement'`. Declaration validation enforces a dual check: the extension name must resolve in the semantic `contractRegistry` (with kind `'measurement'`) **and** in the `structuralExtensions` registry. An extension with a semantic contract but no structural adapter, or a structural adapter but no semantic contract, is rejected at compile time.
- Measurement declarations with `extension: null` are rejected at compile time. An extension is mandatory for every measurement.
- No lifecycle, family history, or Scope changes are introduced at T8. The adapter registry exists for T4 atomic split/merge orchestration.

## Structural Adapter Contract

```js
import {
  registerAnnotatedTextContract,
  registerAnnotatedTextStructuralExtension,
} from 'workbench/annotated-text';

registerAnnotatedTextContract('myExt', Object.freeze({ kind: 'measurement' }));
registerAnnotatedTextStructuralExtension('myExt', Object.freeze({
  version: 1,
  validate: function validate(input) { /* synchronous, frozen input */ },
  edit: function edit(input) { /* synchronous, frozen input */ },
  partition: function partition(input) { /* synchronous, frozen input */ },
  combine: function combine(input) { /* synchronous, frozen input */ },
}));
```

### Required Keys

| Key         | Value                       |
|-------------|-----------------------------|
| `version`   | `1` (exact)                 |
| `validate`  | Named synchronous function (required; invoked on publish/import)  |
| `edit`      | Named synchronous function (optional; reserved, not invoked)  |
| `partition` | Named synchronous function (optional; reserved, not invoked)  |
| `combine`   | Named synchronous function (optional; reserved, not invoked)  |
| `projectForRecipient` | Named synchronous function (optional; invoked under redaction)  |

### Rejection Rules

- `version !== 1` → `requires version exactly 1`
- Unknown, or missing required (`version`/`validate`), or symbolic key → `must have exactly version and validate as required own properties (edit, partition, combine, and projectForRecipient optional; no other properties allowed)`
- Non-enumerable or accessor required key → `must be an enumerable own data property`
- Unnamed function → `must be a named function`
- Async, bound, or proxied callback → `must be a direct synchronous function`
- Non-function value → `requires a named '...' function`
- Unfrozen spec → `requires a frozen spec object`
- Duplicate name → `already registered`
- Invalid identifier → `not a valid identifier`

## Declaration Dual Validation

Measurement declarations at compile time require:

1. `extension` must be non-null (not `null`)
2. `extension` must name a registered semantic contract of kind `'measurement'`
3. `extension` must name a registered structural adapter

If any check fails, the declaration is rejected with an error message identifying the `measurements.<name>.extension` path.

## Runtime Contract

Adapters receive frozen inputs and opaque JSON payloads packed in the `measurement` payload column.

- `validate({ version: 1, formatVersion, blockText, payload })` returns `undefined` or throws.
- `partition({ version: 1, formatVersion, blockText, utf16Offset, payload })` returns `{ version: 1, leftPayload, rightPayload }`.
- `combine({ version: 1, formatVersion, blockText, left, right })` returns `{ version: 1, payload }`; each non-null side is `{ blockText, payload }`.
- `edit`, `partition`, and `combine` remain reserved optional callbacks, but are not currently invoked by the runtime (validate-only extensions are legal; authors must not be forced to write dead hooks). Their named public input/result aliases are `unknown` for edit; consumers must not depend on their input shapes or result behavior until a supported contract is introduced (wiring them in or removing them is a follow-up breaking decision).
- `projectForRecipient({ version: 1, family, measurements, text, redactions })` is a collection-level hook invoked once per measurement family only when a recipient projection contains a redaction. `measurements` are that family's canonical measurements — payloads included — so extension code is a trusted server-side disclosure boundary: the hook must return the complete recipient record list (`{ id, family, formatVersion, payload }` records with IDs, count, and payloads chosen by the hook, all strict JSON), or `undefined` to withhold the family's whole collection. Canonical IDs, counts, and payloads never carry into a redacted projection on their own. Without this hook, the collection is withheld from redacted recipients (fail closed); fully-visible recipients receive canonical records unchanged and never invoke the hook.

## Runtime

`resolveDeclarationMeasurementExtension(descriptor)` returns the registered structural spec for a measurement descriptor, or `null` if the descriptor is not a measurement kind or the extension is not registered.
