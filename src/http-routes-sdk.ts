// Framework-owned browser SDK endpoint, served from public/ and build/.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { HttpResponseLike } from './http-response.ts';
import { type FrameworkApp, type FrameworkRequest, reject } from './http-routes-shared.ts';

// Framework-owned browser SDK endpoint: `GET /workbench.mjs` serves the client
// side of the /events live protocol. Resolved relative to the repo root (this
// module sits one directory deep in both src/ and build/, and import.meta.url
// resolves to the emitted copy in build/), never process.cwd(). Only engaged
// when a db is present (the live kernel is running); a db-less app has no live
// protocol and falls through. Returns true when handled; false to fall through.
// The two emitted annotated-text leaves are served from build/; the browser
// SDK surface is hand-maintained under public/.
const root = dirname(dirname(fileURLToPath(import.meta.url)));

// Split packages: SDK leaves live in @workbench/client /
// @workbench/annotated-text tarballs, not in core's public/. Resolve
// package-locally first (in-repo dev layout), then via the owning
// package's exports. Unresolvable keeps the local path so the read
// fails loudly, exactly as a missing file did before the split.
function resolveSdkFile(localPath: string, specifier: string): string {
  if (existsSync(localPath)) return localPath;
  try {
    const resolved = (import.meta as { resolve?: (specifier: string) => string }).resolve?.(specifier);
    if (resolved) return fileURLToPath(resolved);
  } catch { /* fall through to local path */ }
  return localPath;
}
function readSdkFile(path: string): string | null {
  let body: string;
  try {
    body = readFileSync(path, 'utf8');
  } catch {
    return null;
  }
  // Packaged leaves import each other by bare package specifier; a
  // browser cannot resolve those. Serve-time translation maps them
  // back onto this route's flat URL namespace; fallthrough (false)
  // at the call site keeps missing-package installs a clean 404.
  return body
    .replaceAll('@workbench/client/', '/')
    .replaceAll('@workbench/annotated-text/', '/');
}

const CLIENT_SDK_LOCAL = existsSync(join(root, 'public', 'workbench-client.mjs'));
const CLIENT_SDK_PATH = resolveSdkFile(join(root, 'public', 'workbench-client.mjs'), '@workbench/client/workbench-client.mjs');
const ANNOTATED_TEXT_SDK_PATH = resolveSdkFile(join(root, 'build', 'annotated-text.mjs'), '@workbench/annotated-text/build/annotated-text.mjs');
const TEXT_EDIT_SDK_PATH = resolveSdkFile(join(root, 'public', 'workbench-text-edit.mjs'), '@workbench/client/workbench-text-edit.mjs');
const ANNOTATED_TEXT_SNAPSHOT_SDK_PATH = resolveSdkFile(join(root, 'public', 'workbench-annotated-text-snapshot.mjs'), '@workbench/annotated-text/workbench-annotated-text-snapshot.mjs');
const ANNOTATED_TEXT_SNAPSHOT_INTERNAL_SDK_PATH = resolveSdkFile(join(root, 'public', 'workbench-annotated-text-snapshot-internal.mjs'), '@workbench/annotated-text/workbench-annotated-text-snapshot-internal.mjs');
const ANNOTATED_TEXT_REDACTION_COORDS_SDK_PATH = resolveSdkFile(join(root, 'public', 'workbench-annotated-text-redaction-coords.mjs'), '@workbench/annotated-text/workbench-annotated-text-redaction-coords.mjs');
const ANNOTATED_TEXT_ACTION_SDK_PATH = resolveSdkFile(join(root, 'build', 'annotated-text-action-builder.mjs'), '@workbench/annotated-text/build/annotated-text-action-builder.mjs');
const ANNOTATED_TEXT_EDITOR_SDK_PATH = resolveSdkFile(join(root, 'public', 'workbench-annotated-text-editor.mjs'), '@workbench/annotated-text/workbench-annotated-text-editor.mjs');
const ANNOTATED_TEXT_EDITOR_DOM_SDK_PATH = resolveSdkFile(join(root, 'public', 'workbench-annotated-text-editor-dom.mjs'), '@workbench/annotated-text/workbench-annotated-text-editor-dom.mjs');
const ANNOTATED_TEXT_CONTINUOUS_SDK_PATH = resolveSdkFile(join(root, 'public', 'workbench-annotated-text-continuous.mjs'), '@workbench/annotated-text/workbench-annotated-text-continuous.mjs');
const ANNOTATED_TEXT_LOST_ANCHOR_SDK_PATH = resolveSdkFile(join(root, 'public', 'workbench-annotated-text-lost-anchor.mjs'), '@workbench/annotated-text/workbench-annotated-text-lost-anchor.mjs');
const UI_BINDINGS_SDK_PATH = resolveSdkFile(join(root, 'public', 'workbench-ui-bindings.mjs'), '@workbench/client/workbench-ui-bindings.mjs');

// The split browser SDK modules. The barrel at /workbench.mjs imports these by
// exact relative path; each is served from public/ under the same strict
// allowlist. The names are closed (never derived from req.url), so a path like
// /workbench-client-../../etc/passwd cannot resolve to an arbitrary file.
const CLIENT_SDK_SPLIT_FILES = Object.freeze([
  'workbench-client-annotated-http-ops-1.mjs',
  'workbench-client-annotated-http-ops-2.mjs',
  'workbench-client-annotated-http-ops-3.mjs',
  'workbench-client-annotated-http.mjs',
  'workbench-client-auth.mjs',
  'workbench-client-core.mjs',
  'workbench-client-delivery-http.mjs',
  'workbench-client-delivery-ops-1.mjs',
  'workbench-client-delivery-ops-2.mjs',
  'workbench-client-delivery-ops-3.mjs',
  'workbench-client-delivery-ops-4.mjs',
  'workbench-client-delivery-ops-5.mjs',
  'workbench-client-delivery.mjs',
  'workbench-client-errors.mjs',
  'workbench-client-live-channel.mjs',
  'workbench-client-live-list-methods-1.mjs',
  'workbench-client-live-list-methods-2.mjs',
  'workbench-client-live-list.mjs',
  'workbench-client-live-store-ops-1.mjs',
  'workbench-client-live-store-ops-2.mjs',
  'workbench-client-live-store-ops-3.mjs',
  'workbench-client-live-store.mjs',
  'workbench-client-live-sync-methods.mjs',
  'workbench-client-live-sync.mjs',
  'workbench-client-replica.mjs',
  'workbench-client-scope-store.mjs',
  'workbench-client-vendor-idb.mjs',
  'workbench-client-vendor-msgpackr.mjs',
  'workbench-client-vendor-xstate.mjs',
]);
const CLIENT_SDK_SPLIT_PATHS = new Map(
  CLIENT_SDK_SPLIT_FILES.map((file) => {
    const specifier = file.startsWith('workbench-client-annotated-')
      ? `@workbench/annotated-text/${file}`
      : `@workbench/client/${file}`;
    return [`/${file}`, resolveSdkFile(join(root, 'public', file), specifier)];
  }),
);

export function handleClientSdkRoute(
  app: FrameworkApp | null | undefined,
  req: FrameworkRequest,
  res: HttpResponseLike,
): boolean {
  if (req.method !== 'GET') return false;
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname === '/workbench-annotated-text.mjs') {
    if (!app || !app.db) return false;
    const body = readSdkFile(ANNOTATED_TEXT_SDK_PATH);
    if (body === null) return false;
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'content-length': Buffer.byteLength(body) });
    res.end(body);
    return true;
  }
  if (url.pathname === '/workbench-text-edit.mjs') {
    if (!app || !app.db) return false;
    const body = readSdkFile(TEXT_EDIT_SDK_PATH);
    if (body === null) return false;
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'content-length': Buffer.byteLength(body) });
    res.end(body);
    return true;
  }
  if (url.pathname === '/workbench-annotated-text-snapshot.mjs') {
    if (!app || !app.db) return false;
    const body = readSdkFile(ANNOTATED_TEXT_SNAPSHOT_SDK_PATH);
    if (body === null) return false;
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'content-length': Buffer.byteLength(body) });
    res.end(body);
    return true;
  }
  if (url.pathname === '/workbench-annotated-text-continuous.mjs') {
    if (!app || !app.db) return false;
    // Browser port of the blockless continuous family (issue #33). Its imports
    // already name the browser SDK paths (./workbench-annotated-text.mjs,
    // ./workbench-annotated-text-family.mjs), so no rewrite is needed.
    const body = readSdkFile(ANNOTATED_TEXT_CONTINUOUS_SDK_PATH);
    if (body === null) return false;
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'content-length': Buffer.byteLength(body) });
    res.end(body);
    return true;
  }
  if (url.pathname === '/workbench-annotated-text-lost-anchor.mjs') {
    if (!app || !app.db) return false;
    // Lost-anchor error leaf imported by the continuous leaf; served under
    // the same allowlist so browser import graphs resolve transitively.
    const body = readSdkFile(ANNOTATED_TEXT_LOST_ANCHOR_SDK_PATH);
    if (body === null) return false;
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'content-length': Buffer.byteLength(body) });
    res.end(body);
    return true;
  }
  if (url.pathname === '/workbench-annotated-text-snapshot-internal.mjs') {
    if (!app || !app.db) return false;
    const body = readSdkFile(ANNOTATED_TEXT_SNAPSHOT_INTERNAL_SDK_PATH);
    if (body === null) return false;
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'content-length': Buffer.byteLength(body) });
    res.end(body);
    return true;
  }
  if (url.pathname === '/workbench-annotated-text-redaction-coords.mjs') {
    if (!app || !app.db) return false;
    const body = readSdkFile(ANNOTATED_TEXT_REDACTION_COORDS_SDK_PATH);
    if (body === null) return false;
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'content-length': Buffer.byteLength(body) });
    res.end(body);
    return true;
  }
  if (url.pathname === '/workbench-annotated-text-action.mjs') {
    if (!app || !app.db) return false;
    const body = readSdkFile(ANNOTATED_TEXT_ACTION_SDK_PATH);
    if (body === null) return false;
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'content-length': Buffer.byteLength(body) });
    res.end(body);
    return true;
  }
  if (url.pathname === '/workbench-annotated-text-editor.mjs') {
    if (!app || !app.db) return false;
    const body = readSdkFile(ANNOTATED_TEXT_EDITOR_SDK_PATH);
    if (body === null) return false;
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'content-length': Buffer.byteLength(body) });
    res.end(body);
    return true;
  }
  if (url.pathname === '/workbench-annotated-text-editor-dom.mjs') {
    if (!app || !app.db) return false;
    const body = readSdkFile(ANNOTATED_TEXT_EDITOR_DOM_SDK_PATH);
    if (body === null) return false;
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'content-length': Buffer.byteLength(body) });
    res.end(body);
    return true;
  }
  if (url.pathname === '/workbench-ui-bindings.mjs') {
    if (!app || !app.db) return false;
    const body = readSdkFile(UI_BINDINGS_SDK_PATH);
    if (body === null) return false;
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'content-length': Buffer.byteLength(body) });
    res.end(body);
    return true;
  }
  const splitPath = CLIENT_SDK_SPLIT_PATHS.get(url.pathname);
  if (splitPath !== undefined) {
    if (!app || !app.db) return false;
    const body = readSdkFile(splitPath);
    if (body === null) return false;
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'content-length': Buffer.byteLength(body) });
    res.end(body);
    return true;
  }
  if (url.pathname !== '/workbench.mjs') return false;
  if (!app || !app.db) return false;
  const sdkBody = readSdkFile(CLIENT_SDK_PATH);
  if (sdkBody === null) {
    reject(res, 404, 'not found');
    return true;
  }
  // Packaged barrel omits the annotated bindings (they live in the
  // annotated package); re-append them against served leaf URLs.
  const body = CLIENT_SDK_LOCAL ? sdkBody : sdkBody + "\n" + [
    "export { bindAnnotatedTextEditor } from '/workbench-annotated-text-editor.mjs';",
    "export { createAnnotatedTextHttpSession } from '/workbench-client-annotated-http.mjs';",
    "export { materializeAnnotatedTextSnapshot } from '/workbench-annotated-text-snapshot.mjs';",
    "export { projectEndpointToOffset } from '/workbench-annotated-text-continuous.mjs';",
  ].join('\n') + '\n';
  res.writeHead(200, {
    'content-type': 'text/javascript; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
  return true;
}
