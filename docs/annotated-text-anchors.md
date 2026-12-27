# Geometry anchors for annotated text

Annotated text stores notes on a document's text. Each note is an
annotation, and its text span is an anchor. A **geometry anchor** lets an
annotation point at something that has no text: a time range or moment in
media, or a rectangle on a PDF page.

Terms used below:

- **Family**: one kind of annotation, declared with `annotation(name, options)`.
- **Region edit**: the single write path for annotated text. A caller builds
  a descriptor with `annotatedTextOperation(...).region.build(...)`, and the
  planner applies it in one commit.
- **Witness**: the stored record of a region edit's before and after images.
  Replay compares it as a JSON string, so key order matters.
- **Protector**: a protecting annotation that can hide the annotations it
  covers from some readers.

## Anchor kinds

| kind | shape | rules |
| --- | --- | --- |
| `text-range` | (text spans) | Default. Stored as memberships on the text stream. |
| `time-range` | `{ kind, startMs, endMs }` | Integers. `0 <= startMs < endMs`. |
| `time-moment` | `{ kind, atMs }` | Integer, `atMs >= 0`. Stored with `start_ms = end_ms = atMs`. |
| `page-region` | `{ kind, pageNo, x, y, width, height }` | `pageNo` integer `>= 1`. `x`, `y`, `width`, `height` are in `[0, 1]`, origin top left. `width > 0`, `height > 0`, `x + width <= 1`, `y + height <= 1`. |

Invalid values fail closed with `ValidationError` before any write.

## Declaring a family

```js
annotation('clip', { appliesTo: 'time-range' });
annotation('both', { appliesTo: ['time-range', 'page-region'] });
```

- `appliesTo` is one kind or a list. The stored list is sorted, and repeats
  or unknown kinds are refused.
- A family with `cardinality: 'one'` must include `text-range`.
- A family that holds only geometry kinds cannot use `editOverlap`.

## Writing anchors

Every write goes through a region edit. Transitions are:

- `create` with an optional `anchor`. An anchored create must have `ranges: []`.
- `anchor.set` moves an existing geometry annotation (a "reselect"). The new
  kind must be allowed by the family.
- `remove`.

An empty text edit (`from === to` and `replacement === ''`) is accepted only
when every transition is `anchor.set`, a `create` with an anchor, or `remove`.
A text range change still needs a real text change.

The reducer checks kinds against the family's `appliesTo`. A text family
refuses any geometry anchor, and a geometry family refuses text ranges.

## Storage

- The text stream and the `<prefix>_annotation` table are unchanged.
- `<prefix>_anchor` holds one row per geometry annotation. The row is
  deleted with its annotation.
- The table is created only when a family declares a geometry kind. A
  text-only declaration produces the same DDL as before.

## Reads

- Loading annotation images adds `anchor` only to geometry annotations.
  Text annotations never have the key.
- Snapshot export and recipient reads include `anchor` on geometry
  annotations. A geometry annotation is disclosed unless a denied protector
  covers it. Protecting families cannot declare geometry kinds.
- Admission hooks receive `anchor` in `before` and `after`. A refused commit
  leaves the stored anchor unchanged.

## Creating documents

- `annotatedTextCreateAction` and import accept an empty text block only when
  the document declares a geometry family. Text-only documents still need
  non-empty text.

## Known gaps

- Replace deletes every annotation in the document, anchors included. The
  replace payload cannot carry anchors. This matches how text annotations
  behave on replace.
- Undo of a geometry change is implemented in
  `annotated-text-region-compensation.ts`, but no test covers it yet.
- Native v9 delete and replace history refuses geometry transitions.
- The browser client does not draw anchors.
- `index.d.ts` (owned by another lane) still types `appliesTo` and region
  transitions without anchors. `annotated-text.d.ts` has the new types.
- Scope's own rules stay in Scope: clock basis, duration bounds, and PDF
  text quads.

## Key order rule

Replay compares witness JSON strings. The `anchor` key must stay last in a
witness image, and text images must not carry it. Changing the order breaks
replay of stored events.
