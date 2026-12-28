# Workbench consumer guide

For a developer or coding agent who installed the `workbench` package in an
app. Runtime: Bun `>=1.4.5`. Quick start and version notes: [README.md](../README.md)
and [CHANGELOG.md](../CHANGELOG.md).

## Install

Install the core package and the browser client at the same version. The
browser client is its own package, `@workbench/client`, and is not in the core
tarball. Build tarballs with `bun scripts/pack-packages.mjs` (in `dist-packages/`).

## Entry points

| Import | What you get |
| --- | --- |
| `workbench` | Default `workbench()` app factory, `entity`, field constructors (`text`, `number`, `boolean`, `ref`, `owner`), `grant`, `deny`, `read`, `write`, `subscribe`, `scope`, `everyone`, `principal`. |
| `workbench/server` | Server-only helpers: sessions, jobs, blobs, migrations, live delivery. |
| `@workbench/client` | Browser SDK: `LiveChannel`, `createLiveStore`, `createScopeLiveStore`, `LiveList`, `createAuthClient`, `decodeResult`. |

Do not import from `build/` paths. Those files are generated.

## 1. Declare an entity and its grant

```js
import workbench, { entity, text, owner, scope, grant, read, write, subscribe } from 'workbench';

const Note = entity('Note', {
  title: text({ required: true }),
  owner: owner(),
  grant: () => [
    scope(({ is }) => is.owner()).can(() => grant(read, write, subscribe)),
  ],
});
```

- `scope(predicate)` picks the rows. `.can(fn)` returns the rights for them.
- Return `grant(...)` to allow, or `deny('reason')` to refuse.
- `everyone()` matches all rows. Pair it with a `.can` that limits writes.
- Always declare a grant. The current code only logs a warning at compile time
  rather than rejecting the entity.

## 2. Mount and serve

```js
const app = workbench({ db: 'app.db' })   // a path, ':memory:', or a DatabaseSync
  .mount('/notes', Note);

app.listen(3000);
await app.ready;
```

- `.mount(path, Entity)` creates REST routes such as `POST /notes` and
  `GET /notes/:id`, and a live feed at `/events`.
- Every request needs a signed-in user unless the route uses `allowAnonymous()`.
- `.auth()` adds the `/auth/*` login routes.
- `GET /workbench.mjs` serves the browser client from the app.
- For a worker or test, call `await app.start()` and skip `listen`.
- `app.listen(port, { principalOf })` maps each connection to a principal.

## 3. Read and write on the server

```js
import { principal } from 'workbench';

const alice = principal({ type: 'user', id: 'alice' });
const notes = app.entity(Note);
const mine = await notes.findAllFor(alice);
const one = await notes.findByIdFor(noteId, alice);

const result = await app.dispatch({
  actionId: 'create-note-1',   // give each action its own id
  type: 'Note.create',
  payload: { id: 'n1', title: 'Hello' },
  principal: alice,
});
result.ok;                     // true when the write committed
```

- `findAllFor` and `findByIdFor` apply the grant. Use them in request handlers.
- `findAll` and `findById` skip the grant. Use them only in trusted internal code.

## 4. Live client

```js
import { LiveChannel, createLiveStore } from '@workbench/client';

const origin = 'http://localhost:3000';
const store = createLiveStore({
  baseUrl: origin,
  name: 'Note',           // the entity name
  path: '/notes',         // the mount path
  channel: new LiveChannel(origin),
});

const list = store.subscribe('n1');  // one row, kept live
await list.ready;
list.state;                          // the row, or null
```

Store methods: `create(payload)`, `update(id, patch)`, `remove(id)`,
`listFor(id)`, `overlayFor(id)`, `overlayStatusFor(id)`, `onChange(cb)`, `close()`.

## 5. Optimistic writes and rollback

A store write shows at once in `overlayFor(id)`, then goes to the server.

```js
const result = await store.update('n1', { title: 'Renamed' });
if (!result.ok) {
  result.status;            // 'failed-rolled-back'
  result.failure.category;  // e.g. 'denied'
  result.failure.message;   // e.g. 'forbidden'
}
```

- When the server accepts the write, the committed event replaces the overlay.
- When the server refuses it, the overlay is removed and `list.state` shows the
  last committed row again.
- A write to a row that does not exist is also refused and rolled back.
- Branch on `result.failure.category`. Do not parse the message text.

## 6. Live stream facts

- A channel can subscribe only to rows that exist. A subscribe to a missing id
  fails with a `denied` failure.
- A `remove` ends the feed for that row. The subscriber gets `Note.removed` and
  nothing more for that id.
- A later create of the same id is not delivered to a subscriber that held the
  removed row. Do not reuse a removed id. Use a new id instead.
- A live per-row store cannot learn about rows it did not subscribe to. Create
  the row, read it over HTTP, then subscribe to it.
- To learn the state of a row that came back, read it again over HTTP.

## 7. Common pitfalls

- **Missing grant.** Always declare a grant. The current code only logs a warning at compile time rather than rejecting the entity.
- **Unscoped reads in handlers.** `findAll()` returns every row. Use `findAllFor`.
- **Wrong import path.** Server helpers come from `workbench/server`. The browser
  SDK comes from `@workbench/client`.
- **Name mismatch.** `name` and `path` in `createLiveStore` must match the entity
  name and the mount path.
- **Reading too early.** Await `list.ready` before reading `list.state`.
- **Version skew.** Install core and client at the same version.
- **Editing generated files.** Do not edit files under `build/`. Install overwrites them.
