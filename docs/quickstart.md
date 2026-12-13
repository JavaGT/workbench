# Quickstart

Get a workbench app running in minutes. Bun is the only runtime —
no Node required.

## Prerequisites

| Requirement | Notes |
| --- | --- |
| **Bun 1.4.5+** | Uses node-compatible built-ins (`node:http`, `node:crypto`, `node:fs`) and native `bun:sqlite` |
| This repository | Clone or open the workbench monorepo; the package name is `workbench` |

Install once from the **repository root** (its `prepare` script also
emits `build/` from `src/`, in core pack shape — run `bun run build`
for the full dev build before importing annotated builders from
`workbench` in-repo):

```sh
bun install
```

From the **repository root**, Bun resolves `import … from 'workbench'` to
`build/index.mjs` via `package.json` `exports`.

```sh
cd /path/to/workbench
bun run test   # optional: confirm the suite is green
```

## Option A — Minimal Note API (curl)

A self-contained file: **`examples/minimal-note.mjs`**.

```sh
bun examples/minimal-note.mjs
```

You should see:

```text
minimal-note listening on http://127.0.0.1:3456
```

In another terminal:

```sh
# empty list (or existing notes)
curl -s http://127.0.0.1:3456/notes

# create
curl -s -X POST http://127.0.0.1:3456/notes \
  -H 'content-type: application/json' \
  -d '{"title":"hello"}'

# health
curl -s http://127.0.0.1:3456/health
```

Override the port with `PORT=4000 bun examples/minimal-note.mjs`.

What you just used:

1. **`entity('Note', { title: text(), owner: owner(), grant: owner.only })`** — four lines of declaration  
2. **`workbench({ db })`** — open SQLite; schema is prepared on `app.ready`  
3. **`.mount('/notes', Note).listen(port)`** — REST CRUD + framework defaults  

For a process that does not need HTTP, replace `.listen(port)` with
`await app.start()`. It starts the same schema, mutation, recovery, maintenance,
and clock runtime while leaving `app.httpServer` absent.

Authorization is real: the demo forces a fixed principal so curl is easy. Real
apps call `.auth()` and use session cookies (Option B).

Stop the server with **Ctrl-C**.

## Option B — Chat sample (two browser tabs)

The floor demo from the product design:

```sh
bun projects/chat/server.mjs
```

Open **http://localhost:3000** in two tabs:

1. Create an account, then sign in to it in the other tab
2. Create a chat in one tab  
3. Send a message — it appears live in the other tab  

Details: [`projects/chat/README.md`](../projects/chat/README.md).

What this shows beyond Option A:

- `.auth()` — registration/login/logout, `sid` cookie
- Parent/child entities (`Chat` / `Message` with `inherit`)  
- Map membership field + compiled membership check  
- Static UI + browser SDK at `/workbench.mjs`  
- Live WebSocket sync on `/events`  

## What to read next

| Doc | When |
| --- | --- |
| **[functionality.md](functionality.md)** | Full public API: fields, grants, live client, jobs, blobs, effects, schedule… |
| **[../CONTEXT.md](../CONTEXT.md)** | Domain nouns (Entity, Grant, Scope handle, Kernel…) |
| **[../AGENTS.md](../AGENTS.md)** | Binding design rules (one path, fail closed, known apps) |
| **[architecture-map.md](architecture-map.md)** | Where modules sit on compile / commit / deliver |

## Package entry points

| Import | Path |
| --- | --- |
| `workbench` | Server app API (`build/index.mjs`) |
| `@workbench/client` | Browser SDK (staged from `public/workbench-client.mjs`) — also served as `/workbench.mjs` when listening |
| `workbench/server` | Server-only helpers for sessions, jobs, blobs, and migrations |

## Tests

```sh
bun run test             # full suite (Bun)
bun run test:coverage    # suite + coverage gate (85%)
```
