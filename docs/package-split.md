# Package split: core / browser client / annotated-text

Status: design + probes landed 2026-12-13. Implementation follows in
milestones on this lane. Owner direction: three packages, pinned apart.
Scope is the realistic consumer; the split must keep its import surface
working through the new package names (Scope migrates in its own lane
after these commits exist).

## Packages

| Package | Contents | Depends on |
| --- | --- | --- |
| `workbench` (root, core server) | build/** except annotated files, public/** except client/annotated leaves, index.d.ts, client.d.ts, src/server.d.ts | runtime deps as today |
| `@workbench/client` | staged public client leaves (workbench-client*.mjs minus annotated-http, workbench-ui-bindings, vendor bundles, workbench-text-edit), client.d.ts | nothing (zero-import) |
| `@workbench/annotated-text` | staged build/annotated-*.mjs + build/annotated-text-*.mjs, public/workbench-annotated-*.mjs, annotated-text*.d.ts | `workbench`, `@workbench/client` |

Auth stays inside core (`workbench/server` entry), registered via the
auth seam exactly as today. The split changes packaging, not runtime
wiring: core still resolves the registry, the annotated assembly still
registers from the annotated entry.

## Packaging mechanics (probed 2026-12-13)

- Core exclusion works with npm `files` negations: adding
  `!build/annotated-*.mjs` + `!build/annotated-text-*.mjs` (and the
  public/d.ts equivalents) to a scratch copy packed 286 files with
  ZERO annotated build files (vs 318 today). Proven, then reverted
  in scratch.
- Per-package tarballs are STAGED at pack time by
  `scripts/pack-packages.mjs`: emit once (prepack), copy filtered
  file sets into temp staging dirs with committed manifests
  (`client/package.json`, `annotated-text/package.json` templates),
  `npm pack` each. No committed copies, no second source tree.
- Core serving of client SDK files: `http-routes-sdk` currently reads
  `package-root/public/...` via import.meta. After the split it must
  resolve `@workbench/client` files via `import.meta.resolve`
  (probed working in Bun for subpath exports), falling back to the
  package-local `public/` layout for in-repo development.

## Milestones

1. This design doc + probes (done).
2. Manifests + pack script + root `files` negations; pack proof:
   three tarballs from one commit; scratch consumer installs all
   three, imports every entry, boots a core-only app, and confirms
   annotated entry is absent from core tarball.
3. SDK serving resolution via import.meta.resolve with local fallback;
   serve/client suites green.
4. Docs (README/quickstart/functionality package tables), changelog.
5. Full verify gate (local checks are the proof standard), PR.

## Scope migration (separate Scope lane, after this merges)

Scope imports `workbench`, `workbench/server`, `workbench/client`,
`workbench/annotated-text*`. New specifiers: `workbench`,
`workbench/server` (unchanged), `@workbench/client`,
`@workbench/annotated-text` (+ subpaths). Its pin script moves from
one git-SHA tarball to three pins from the same commit.

## Consumer install (tarball pins)

Packages are not published to a registry; consumers pin git-SHA
tarballs from `bun scripts/pack-packages.mjs`. The annotated
tarball depends on `workbench` + `@workbench/client` by version,
so install with overrides mapping both names to the local
tarball files (Bun shown; pnpm `overrides` equivalent):

```json
{
  "overrides": {
    "workbench": "file:./vendor/workbench-0.1.3.tgz",
    "@workbench/client": "file:./vendor/workbench-client-0.1.3.tgz"
  }
}
```

Then `bun add ./vendor/workbench-annotated-text-0.1.3.tgz`.
For apps without annotated text, [install just the core and client](functionality.md#installing-the-packages).
The server serves the client at `/workbench.mjs`. Move editor, snapshot,
coordinate and annotated session imports to `/workbench-annotated.mjs`.
The deep `./build/*.mjs` core export is a deliberate compat
surface for the annotated package's internal imports; treat it
as public API.
