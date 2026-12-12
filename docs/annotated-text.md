# Annotated text

This is the product contract for Workbench's `annotatedText` field. It
describes what an application author, editor, and recipient can rely on. The
implementation may evolve, but it must preserve the public behavior and
security rules below.

## What it provides

An annotated-text field is one continuous collaborative document. It combines:

- editable Unicode text;
- overlapping, nested annotations over text ranges;
- optional measurements derived from declared measurement extensions;
- document-scoped history and authoring sessions; and
- recipient-specific visibility, including confidential ranges.

The document is attached to an owning entity and project. Its declaration
supplies the schema, annotation families, measurement families, capabilities,
and related-entity actions. The declaration is compiled with the rest of the
application; it is not a second runtime registry or a browser-only feature.

## Declaring a field

An application declares the document and its families in the normal field
grammar:

```ts
const Transcript = entity('Transcript', {
  project: ref('Project'),
  owner: ref('User', { role: 'owner' }),
  body: annotatedText({
    project: 'project',
    owner: 'owner',
    annotations: [
      annotation('comment'),
      protectingAnnotation('private', {
        protects: 'comment',
        placeholder: '[Restricted]',
        access: async ({ is }) => (await is.owner()) ? grant(read) : grant(),
      }),
    ],
    measurements: [measurement('words')],
  }),
});
```

Annotation and measurement names are declaration-owned identifiers. Applications
do not supply internal operation versions, database IDs, checkpoints, or
author identities in ordinary editing calls. Related-entity annotation actions
are declared actions; Workbench validates their relation, project, author, and
capability at startup and performs the related row and annotation change as one
authorized settlement. See [related-entity annotation authoring](./adr/0007-related-entity-annotation-authoring.md).

## Creating a document from an import

Document creation takes one authorized create action whose annotated-text
payload is the ratified create-import shape. Its core is exactly
`{ version: 1, blocks }`:

```ts
{
  version: 1,
  blocks: [
    {
      text: 'Hello world',
      // optional: values for declared block fields
      fields: { speakerName: 'Ada' },
      // optional: one payload per declared measurement family
      measurements: [{ family: 'words', payload: { count: 2 } }],
    },
  ],
  // optional companion: initial annotation ranges
  ranges: [
    { annotationId: 's1', family: 'speakers', start: 0, end: 5, fields: { speaker: 'u1' } },
  ],
}
```

`version` is exactly `1`. `blocks` is a non-empty array; each `text` is
well-formed, non-empty Unicode, `fields` satisfy the declared block fields
(defaults and nullable/optional rules apply), and `measurements` are validated
by their declared measurement extension. Unknown keys and duplicate measurement
families are rejected.

`ranges` is an optional companion that seeds the document's initial annotations.
Its `start`/`end` are half-open offsets over the **concatenated source block
texts** (the strings joined without their newline separators); Workbench
translates them into document-absolute offsets when it materializes the import.
`annotationId` is application-supplied and unique within the import, `family`
must be declared, and `fields` are validated exactly like block fields. An
import with no `ranges` creates a plain text document.

The import shape is the public creation grammar. Workbench compiles it into its
internal operated event and annotation rows inside the same authorized
transaction; applications never construct checkpoints, RGA elements, or
internal event versions to create a document.

## Editing a document

The browser uses a document-bound session created with
`createAnnotatedTextHttpSession`. The session bootstraps an authorized
recipient document, then exposes typed operations:

- `insert({ at, text })` and `delete({ from, to })`;
- `replace({ from, to, text })`;
- `paste({ at, text, annotation })`, which inserts text and one fresh
  annotation as one operation;
- `applyAnnotation` and `removeAnnotation`;
- declared `applyAnnotationAction` and `removeAnnotationEntity` actions; and
- `reconnect`, `subscribe`, and `close` for the session lifecycle.

Positions are absolute UTF-16 offsets in the one continuous text plus a
`left`/`right` affinity. A position at the middle of a surrogate pair is
invalid. An editor may use the public editor binding, but it must submit
through the document session rather than dispatching raw events.

Server-side `annotatedTextAction` commands use the v9 token grammar
(`{ positionToken, offset, affinity }`); build positions with the validating
`annotatedTextPosition` constructor. A same-token start after its end is
rejected at build time. This is a different grammar from the legacy v1
thread action (`annotatedTextAnnotationAction`), which takes raw
`from`/`to` offsets plus an opaque `basis` string — do not mix the two.

Each accepted edit is authorized against the current document and project,
committed once, and eventually confirmed by authoritative delivery. The
session's `status`, `ready`, document updates, and recovery behavior provide
its lifecycle signal.
The delivered fold or snapshot is what settles an optimistic edit. Callers
that need a retry to reuse the same semantic operation must supply the same
`mutationId`; when it is omitted, the client mints a new one.

## What recipients receive

There are two deliberately different recipient shapes. The server projection
is the wire envelope; the browser materializer turns that envelope into the
client document view. They must not be treated as one merged object.

### Wire recipient projection

The package-owned wire envelope contains the recipient projection:

```ts
{
  kind: 'workbench.annotatedText.recipient',
  version,
  text,
  ranges,
  annotations,
  measurements,
  capabilityHints,
  orphans,
  // only when at least one range was redacted:
  redactions,
}
```

`capabilityHints` is the server-side, recipient-specific list of granted
capability names. It is not the client document's `capabilities` property.
`redactions` is omitted when empty. A whole-document denial instead produces a
restricted wire projection with `restricted: true`, empty text and
collections, and no authoring hints; it does not disclose a redaction's
content or shape.

The current model is blockless: `text` is one string and offset-form `ranges`
use document-absolute UTF-16 offsets. Annotation records contain only the
fields allowed to that recipient. An emptied annotation may be retained as an
`orphan` with its saved quote when the declaration's orphan policy calls for
retention. Measurement payloads are validated by their declared extension
before they are published.

Fully visible, anchored wire projections may use version 3 and include
`points` and `frontiers`, which intern the structural range endpoints. These
are package-owned wire/recovery fields consumed by the materializer, not
application-authored operation data or a second public state model. Offset or
redacted projections use the applicable non-anchored wire version. Treat
`version` and field presence as a schema boundary; do not guess a wire shape or
construct these fields yourself.

#### Version map and deprecations

Several independent version numbers exist; none implies another:

| Surface | Version | Notes |
|---|---|---|
| Canonical document | 1 | `workbench.annotatedText.canonical` |
| Recipient wire | 1 | Offset ranges; the only redacted/restricted form emitted |
| Recipient wire | 2 | Structural-endpoint object ranges; read-legacy (the producer no longer emits it; the materializer still accepts it) |
| Recipient wire | 3 | Compact tuple ranges plus `points`/`frontiers`; fully-visible anchored only |
| Operation payload (`annotatedTextAction`) | 9 | |
| Region edit descriptor | 10 | `parseRegionEditDescriptor` |
| Authoring binding / structural-extension spec / measurement validation input / create source | 1 | Each is its own v1 |

Deprecation policy: a shape marked `@deprecated` (currently only the legacy
unified `AnnotatedTextRecipientDocument` name) may be removed only in a
breaking change with a changelog entry and migration note; there is no fixed
removal window — consumers pin a commit SHA (see `CHANGELOG.md`). The
internal canonical adapter `projectAnnotatedTextForRecipient` is a retained
deprecated shim: new code uses `projectAnnotatedTextRecipient` with a minted
recipient source. The authoring `AuthoringDatabase.prepare` seam is not
deprecated: `issueAuthoringBinding` requires that minimal structural handle
(a Bun/Node SQLite shaped `{ prepare, exec }` satisfies it).

### Client materialized document

`materializeAnnotatedTextSnapshot` converts wire `capabilityHints` into the
client-facing `capabilities` array. The materialized document therefore has
`capabilities: string[]` for an ordinary recipient, or `capabilities: null`
when `restricted: true`. It carries `restricted` only for that restricted
view, and carries `redactions` only when the wire projection has non-empty
redactions. The materialized client view does not expose wire
`capabilityHints`, `points`, or `frontiers`; applications should use this
typed view and its coordinate helpers rather than the wire envelope.

## Confidential ranges

`protectingAnnotation` defines a server-enforced confidentiality boundary.
For each recipient, Workbench re-authorizes the active protecting annotations
and projects the result before delivery:

- an allowed recipient sees the underlying text;
- a denied range has its text removed and receives the declared placeholder
  metadata in `redactions`, at the projected position;
- overlapping denied ranges form one union, so their boundaries and nesting do
  not leak;
- measurement collections are withheld from a redacted recipient unless the
  measurement extension declares a collection-level `projectForRecipient`
  hook returning the complete recipient record list — IDs, count, and
  payloads are all chosen by the hook (or `undefined` to withhold the family's
  collection). Canonical payloads can embed hidden text, and canonical IDs
  and counts can encode hidden content, so none of them carry into a redacted
  projection. The hook receives the canonical measurements: extension code
  is a trusted server-side disclosure boundary, and the hook decides what to
  disclose. Fully-visible recipients receive measurements unchanged and
  never invoke the hook; and
- an ordinary annotation fully inside a redaction may show through at the
  zero-width marker per its family's `showThrough` declaration
  (`'hideFields'` by default: marker and record kept, fields stripped;
  `'marker'`: fields kept; `'hide'`: dropped). The protector's identity and
  protected-target structure are never exposed.

The denied text, its length, and the denied span's shape never reach an
unauthorized client. A placeholder is a non-editable gap: unauthorized edits
attach to visible neighbors and cannot insert into the hidden content.
Protection is re-evaluated after edits, undo, redo, and recovery. The client
never folds confidential content.

This is fail-closed behavior. Missing, stale, duplicate, foreign, or malformed
protection decisions reject the projection rather than producing a broader
view. The detailed decision is [ADR 0008](./adr/0008-inline-confidential-spans.md).

## Authorization and ownership

Access is checked through Workbench's normal route and row grant engine. The
document's project is the owning scope; organization membership alone does not
grant access. A related-entity annotation action requires both document
authoring permission and the declared related-entity write permission.

Authorization is performed again for retries and live delivery. Revocation
therefore prevents a replay or a new snapshot from becoming an access bypass.
The recipient projection is the confidentiality boundary, not a client-side
filter.

### Application commit admission

`workbench({ annotatedTextAdmission: { families, admit } })` registers a
transaction-bound guard for annotation changes the framework cannot judge alone.
Inside the committing transaction, after projection and before the receipt,
Workbench loads the registered families' stored images before and after the
commit and calls `admit(change)` for every created, removed, or changed
annotation. `change.before` and `change.after` carry the annotation id, family,
declared fields, range memberships, and protected edges; one side is null for a
create or removal.

`families` limits the snapshot to the families the application owns;
unregistered families are never loaded. `includeWording` is an off-by-default
privacy and performance opt-in: when true, each image also carries the exact
visible UTF-16 slice of its active ranges. Interior text edits that leave
structural memberships unchanged only reach the hook when wording is included;
applications that do not need that signal should leave it off so confidential
text is not copied into the admission image.

The hook covers generated `.operation` and `.compensate` actions, declared
annotation actions, composed registered actions, undo/redo, and document
create/removal. Returning `false`, a typed `WorkbenchFailure`, or a
`{ ok: false, failure }` outcome refuses the whole commit with no `_Log` row,
annotation row, or `_ActionReceipt`. Throwing a typed failure (an error carrying
a `WorkbenchFailure`) is recognized the same way, so a domain validation,
conflict, or denial keeps its category and message instead of collapsing into a
generic internal error. Returns of `void`/`undefined`/`true` admit, and a thrown
plain `Error` keeps the existing sanitized-internal behavior.

## History and recovery

The session exposes the shared `history` surface for `undo` and `redo` where
the declaration makes an operation eligible. These are durable compensating
actions against the original contribution, not restoration of an old whole
document. They preserve unrelated concurrent work and never reveal protected
text. The general history contract is
[durable-history-contract.md](./durable-history-contract.md). Its
compensation and one-reconciliation rules are grounded in
[semantic-operations.md](./semantic-operations.md).

Initial load, reconnect, cursor gaps, stale authoring positions, and
non-foldable changes recover through an authorized recipient snapshot. During
recovery, incoming delivery is queued and then passed through the same ingest
and fold decision. There is one reconciliation path for optimistic echoes and
foreign events; applications must not add a second local reducer or persistence
path.

Recovery may replace the recipient's current materialized view, but it is not
the meaning of an edit, undo, redo, or conflict resolution. A recovery failure
stays pending/revoked or retries with backoff rather than exposing an
unprojected canonical document.

## Stable public behavior vs internal details

The following are public contract:

- the declaration and typed session operations;
- continuous UTF-16 positions with affinity;
- immutable recipient snapshots and their access-filtered fields;
- server-side protection, placeholder redaction, and fail-closed authorization;
- one authoritative commit/delivery/reconciliation path; and
- snapshot recovery for gaps and changes that cannot be safely folded.

The following are implementation or deployment details, not application API:

- the RGA element identities, causal frontiers, tombstones, and child ordering;
- authoring stream, lease, position, mutation, receipt, and projection tokens;
- the internal durable `operated` event and its admitted version;
- fold envelope versions and the exact resync reason strings; and
- database checkpoints, private provenance, and migration/reset procedures.

The current internal boundary is recorded in
[the operated-version note](./annotated-text-public-v9-operated-lattice.md)
and [ADR 0005](./adr/0005-annotated-text-kernel.md). Those documents are
authoritative for implementation and recovery mechanics; they do not turn
internal versions into a public constructor or payload option.

## Performance and operational expectations

Annotated text is benchmarked as a family of compile, import, snapshot,
serialization, materialization, declaration-action, and composite-resync
workloads. The recorded numbers and machine parameters live in
[performance-results.md](./performance-results.md). They are evidence for
regression gates, not a promise that every workload is constant-time: the
latest composite-resync record explicitly reports initial and forced-fallback
latency/RSS gates that are not all met.

Applications should therefore treat snapshot size and recipient count as
operational inputs, use the session's recovery behavior, and avoid assuming
that an internal fold is always available. A fold is an optimization for an
eligible fully visible recipient; correctness is preserved by projected
snapshot recovery.

## Source and executable checks

The declaration and runtime authority lives under `src/annotated-text-*.ts`
and `src/composite-patch-*.ts`; emitted `build/` files are derived. Focused
behavior is covered by tests including:

- [HTTP session lifecycle](../test/annotated-text-http-session.test.mjs);
- [recipient projection and redaction](../test/annotated-text-recipient-projection.test.mjs);
- [continuous text and ranges](../test/annotated-text-continuous.test.mjs);
- [collaborative history](../test/annotated-text-collaborative-undo.test.mjs); and
- [composite recovery contract](../test/annotated-text-composite-resync-contract.test.mjs).

These tests are executable evidence for this contract. When a public behavior
changes, update this document and the relevant declaration/types/tests in the
same change; do not copy internal wire details into a second product spec.
