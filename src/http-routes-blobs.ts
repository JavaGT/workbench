// Framework-owned blob upload and authorized blob media routes.

import { randomUUID } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import type { Readable } from 'node:stream';

import { sendJson, type HttpResponseLike } from './http-response.ts';
import { rawRow } from './entity/query.ts';
import type { CrudEntity } from './http-crud-dispatch.ts';
import { BodyError, readRawBody } from './http-body.ts';
import { collapseForAdmission, anonymous, type Principal } from './principal.ts';
import {
  createAuthorizationAdapter,
  type AuthorizationAdapter,
  type AuthorizationDb,
  type ResourceEntityLike,
} from './authorization-adapter.ts';
import { mayReadField } from './field-admission.ts';
import { BlobTooLargeError } from './fs-blobs.ts';
import { parseUploadScope } from './blob-quota.ts';
import { admitBlobCaller, handleBlobUploadSessionRoute, rejectBlobUploadError } from './http-routes-blob-uploads.ts';
import { DEFAULT_BLOB_MAX_BYTES, type UploadedBlob } from './blob-store.ts';
import { sendOpaqueBlobDenial, serveAuthorizedBlob } from './authorized-blob-read.ts';
import {
  type FrameworkApp,
  type FrameworkRequest,
  reject,
  routeAuthorization,
  firstHeaderString,
  requestBodyAsyncIterable,
} from './http-routes-shared.ts';

// Framework-owned blob upload endpoint (spec #2, eng-review Walk 1b, #287). NOT
// a mounted route: `POST /blobs` streams the request body directly to the byte
// store's pending slot OUTSIDE the write coordinator (computing md5+sha256 on
// the way past and enforcing `maxBytes` mid-stream), then acquires the write
// coordinator ONLY for the sub-millisecond SQLite metadata INSERT, returning
// { id, md5, sha256, size, mime }. A rolled-back dispatch leaves it pending for
// the reaper. Route-gate fail-closed: anonymous → 401. Returns true when
// handled; false to fall through to matchRoute.
export interface BlobUploadRouteOptions {
  maxBytes?: number;
}

function resolveBlobUploadMaxBytes(
  app: FrameworkApp,
  options?: BlobUploadRouteOptions,
): number {
  const candidates = [options?.maxBytes, app.blobs?.maxBytes, app.blobMaxBytes];
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0) {
      return candidate;
    }
  }
  return DEFAULT_BLOB_MAX_BYTES;
}

export async function handleBlobUploadRoute(
  app: FrameworkApp | null | undefined,
  req: FrameworkRequest,
  res: HttpResponseLike,
  principal: Principal | null | undefined,
  options?: BlobUploadRouteOptions,
): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname.startsWith('/blobs/uploads')) return handleBlobUploadSessionRoute(app, req, res, principal);
  if (url.pathname !== '/blobs' || req.method !== 'POST') return false;
  if (!app || !app.blobs) return false;
  const caller = await admitBlobCaller(app, principal, res);
  if (!caller) return true;
  const owner = { ownerId: String(caller.id), scope: parseUploadScope(url.searchParams.get('scope')) };
  return storeDirectBlob(app, req, res, owner, resolveBlobUploadMaxBytes(app, options));
}

// Single-request upload (POST /blobs). The upload holds its bytes in the quotas
// before it reads the body, and releases the hold once it settles (blob-quota.ts).
async function storeDirectBlob(
  app: FrameworkApp,
  req: FrameworkRequest,
  res: HttpResponseLike,
  owner: { ownerId: string; scope: string | null },
  maxBytes: number,
): Promise<boolean> {
  const rawReq = req.raw ?? req;
  const declaredLengthHeader = firstHeaderString(rawReq.headers['content-length']);
  const declaredLength = declaredLengthHeader ? Number(declaredLengthHeader) : NaN;
  if (Number.isSafeInteger(declaredLength) && declaredLength > maxBytes) {
    try { rawReq.resume?.(); } catch {}
    reject(res, 413, `blob exceeds ${maxBytes} bytes`);
    return true;
  }
  const blobs = app.blobs!;
  let releaseHold: () => void = () => {};
  try {
    releaseHold = blobs.quota?.reserveDirectUpload({
      ...owner,
      bytes: Number.isSafeInteger(declaredLength) ? declaredLength : maxBytes,
    }) ?? releaseHold;
  } catch (error) {
    return rejectBlobUploadError(res, error);
  }
  try {
    return await streamDirectBlob(req, res, blobs, app.writeCoordinator, owner, maxBytes);
  } finally {
    releaseHold();
  }
}

async function streamDirectBlob(
  req: FrameworkRequest,
  res: HttpResponseLike,
  blobs: NonNullable<FrameworkApp['blobs']>,
  coordinator: FrameworkApp['writeCoordinator'],
  owner: { ownerId: string; scope: string | null },
  maxBytes: number,
): Promise<boolean> {
  const rawReq = req.raw ?? req;
  const mime = (firstHeaderString(rawReq.headers['content-type']) || 'application/octet-stream')
    .split(';')[0]
    .trim() || 'application/octet-stream';

  // Streaming upload path (#287): stream chunks directly to disk + hash
  // OUTSIDE app.writeCoordinator.run(...), then acquire the coordinator ONLY
  // for the sub-millisecond SQLite metadata row insert.
  if (typeof blobs.stagePendingStream === 'function' && typeof blobs.recordPending === 'function') {
    const blobId = randomUUID();
    const { stream, drain } = requestBodyAsyncIterable(req);
    let attested: { byteLength: number; sha256: string; md5: string };
    try {
      attested = await blobs.stagePendingStream(blobId, stream, { maxBytes });
    } catch (err) {
      if (err instanceof BlobTooLargeError) {
        drain();
        reject(res, 413, err.message);
        return true;
      }
      if (err instanceof BodyError) {
        reject(res, err.status, err.message);
        return true;
      }
      throw err;
    }
    let meta: UploadedBlob;
    try {
      const register = () => blobs.recordPending!(blobId, attested, { mime, ...owner });
      meta = coordinator ? await coordinator.run(register) : register();
    } catch (err) {
      try { blobs.removePendingSlot?.(blobId); } catch {}
      throw err;
    }
    sendJson(res, 201, meta);
    return true;
  }

  if (typeof blobs.writePendingStream === 'function') {
    const blobId = randomUUID();
    const { stream, drain } = requestBodyAsyncIterable(req);
    let attested: { byteLength: number; sha256: string; md5: string };
    try {
      attested = await blobs.writePendingStream(blobId, stream, {
        maxBytes,
        mime,
        ...(coordinator ? { coordinate: <T>(fn: () => T | Promise<T>) => coordinator.run(fn) } : {}),
      });
    } catch (err) {
      if (err instanceof BlobTooLargeError) {
        drain();
        reject(res, 413, err.message);
        return true;
      }
      if (err instanceof BodyError) {
        reject(res, err.status, err.message);
        return true;
      }
      throw err;
    }
    sendJson(res, 201, {
      id: blobId,
      md5: attested.md5,
      sha256: attested.sha256,
      size: attested.byteLength,
      mime,
    });
    return true;
  }

  // Legacy fallback for minimal test doubles implementing only upload().
  if (typeof blobs.upload !== 'function') return false;
  let bytes: Buffer;
  try {
    bytes = await readRawBody(rawReq as never, maxBytes);
  } catch (err) {
    if (err instanceof BodyError) {
      reject(res, err.status, err.message);
      return true;
    }
    throw err;
  }
  const meta = coordinator
    ? await coordinator.run(() => blobs.upload!({ bytes, mime }))
    : blobs.upload({ bytes, mime });
  sendJson(res, 201, meta);
  return true;
}

// One entry point for GET, HEAD, PATCH and DELETE under /blobs/. The reserved
// `uploads` segment belongs to resumable upload sessions; every other path is an
// authorized blob read.
export function handleBlobRoute(
  app: FrameworkApp | null | undefined,
  req: FrameworkRequest,
  res: HttpResponseLike,
  principal: Principal | null | undefined,
): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname.startsWith('/blobs/uploads')) return handleBlobUploadSessionRoute(app, req, res, principal);
  return handleBlobReadRoute(app, req, res, principal);
}

// Per-app cache of the compiled SQL scopeFilter AuthorizationAdapter used by
// handleBlobReadRoute (`GET`/`HEAD /blobs/:entity/:id/:field`).
const blobReadAdapters = new WeakMap<object, { adapter: AuthorizationAdapter; registered: Set<string> }>();

function getEntityBlobAdapter(app: FrameworkApp, entity: CrudEntity, fieldName: string): {
  adapter: AuthorizationAdapter;
  resourceName: string;
} {
  let entry = blobReadAdapters.get(app);
  if (!entry) {
    entry = {
      adapter: createAuthorizationAdapter({ db: app.db as unknown as AuthorizationDb }),
      registered: new Set<string>(),
    };
    blobReadAdapters.set(app, entry);
  }
  const resourceName = `${entity.name}.${fieldName}`;
  if (!entry.registered.has(resourceName)) {
    const entityLike = entity as unknown as ResourceEntityLike;
    if (entityLike.readScope && entityLike.scopeAst) {
      entry.adapter.registerResource({
        category: 'blob',
        name: resourceName,
        entity: entityLike,
        db: app.db as unknown as AuthorizationDb,
      });
      entry.registered.add(resourceName);
    }
  }
  return { adapter: entry.adapter, resourceName };
}

// Framework-owned authorized blob media route (#287):
// `GET`/`HEAD /blobs/:entity/:id/:field`.
//
// Evaluates the owning entity's compiled SQL `scopeFilter` (including
// `membership()` and `inherit(...)` grants) plus row/field `.can` read
// admission via the single authorization seam, then serves bytes via
// `serveAuthorizedBlob` (`200`, `206 Partial Content`, `416`, `HEAD`,
// `ETag`, `Accept-Ranges: bytes`, `Cache-Control: private, no-store`,
// backpressure-safe streaming via `pumpWebStreamToResponse`). Every denial,
// missing entity/field, missing row, or missing blob fails closed with an
// opaque `403`.
export async function handleBlobReadRoute(
  app: FrameworkApp | null | undefined,
  req: FrameworkRequest,
  res: HttpResponseLike,
  principal?: Principal | null,
): Promise<boolean> {
  const method = (req.method ?? '').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return false;
  const url = new URL(req.url ?? '/', 'http://localhost');
  const seg = url.pathname.split('/').filter(Boolean);
  if (seg.length !== 4 || seg[0] !== 'blobs') return false;
  if (!app || !app.entities || !app.db || !app.blobs) return false;
  const isHead = method === 'HEAD';

  let entityName: string;
  let id: string;
  let fieldName: string;
  try {
    entityName = decodeURIComponent(seg[1]!);
    id = decodeURIComponent(seg[2]!);
    fieldName = decodeURIComponent(seg[3]!);
  } catch {
    sendOpaqueBlobDenial(res, isHead);
    return true;
  }

  const entity = app.entities.get(entityName);
  const descriptor = entity?.fields?.[fieldName] as { blob?: unknown } | undefined;
  if (!entity || !descriptor || descriptor.blob !== true) {
    sendOpaqueBlobDenial(res, isHead);
    return true;
  }

  const blobs = app.blobs;
  if (typeof blobs.stat !== 'function' || typeof blobs.readRangeStream !== 'function') {
    sendOpaqueBlobDenial(res, isHead);
    return true;
  }

  const effectivePrincipal: Principal = principal ?? req.principal ?? anonymous;
  const storedRow = rawRow(app.db, entity.name, id) as Record<string, unknown> | undefined;
  const { adapter: entityBlobAdapter, resourceName } = getEntityBlobAdapter(app, entity, fieldName);
  const appAuthz = routeAuthorization(app);

  // Compose the compiled SQL `blob` scopeFilter admission with row/field read
  // capability admission (`.can` / `inherit(...)` / field access) using AND.
  // A custom `blob` policy on the app adapter is an ADDITIONAL restriction, not
  // an override: an explicit denial wins immediately, but an admitted decision
  // still has to pass the compiled scopeFilter and mayReadField below. Returning
  // an `admitted:true` custom decision directly was a read-bypass seam.
  const routeBlobAuthorize: AuthorizationAdapter = {
    registerResource: (input) => entityBlobAdapter.registerResource(input),
    admit: async (input) => {
      if (input.category !== 'blob') return entityBlobAdapter.admit(input);
      if (appAuthz) {
        const customByField = await appAuthz.admit({ ...input, resourceName: fieldName });
        if (customByField.reasonCode !== 'no-resource' && !customByField.admitted) return customByField;
        const customByQualified = customByField.reasonCode === 'no-resource'
          ? await appAuthz.admit({ ...input, resourceName })
          : null;
        if (customByQualified && customByQualified.reasonCode !== 'no-resource' && !customByQualified.admitted) {
          return customByQualified;
        }
      }
      const scopeDecision = await entityBlobAdapter.admit({
        ...input,
        resourceName,
        entity: entity as unknown as ResourceEntityLike,
        db: app.db as unknown as AuthorizationDb,
      });
      if (!scopeDecision.admitted || !storedRow) return scopeDecision;
      const collapsed = collapseForAdmission(input.principal);
      const materialized = entity.deserializeRow({ ...storedRow });
      const fieldAllowed = await mayReadField(
        entity as never,
        fieldName,
        materialized,
        collapsed,
        appAuthz,
      );
      if (!fieldAllowed) {
        return Object.freeze({
          ...scopeDecision,
          admitted: false,
          reasonCode: 'no-capability' as const,
        });
      }
      return scopeDecision;
    },
  };

  let resolvedBlobId: string | null = null;
  const resolveAdoptedBlobId = (): string | null => {
    if (!storedRow) return null;
    const rawId = storedRow[fieldName];
    return typeof rawId === 'string' && rawId.length > 0 ? rawId : null;
  };

  await serveAuthorizedBlob({
    req,
    res: res as unknown as ServerResponse,
    principal: effectivePrincipal,
    resource: storedRow ?? null,
    field: resourceName,
    authorize: routeBlobAuthorize,
    entity: entity as unknown as ResourceEntityLike,
    db: app.db as unknown as AuthorizationDb,
    stat: () => {
      const blobId = resolveAdoptedBlobId();
      if (!blobId) return null;
      const meta = blobs.stat!(blobId);
      if (!meta || meta.status !== 'adopted') return null;
      // Confirm the final byte slot exists without reading bytes into RAM so
      // HEAD also fails closed with opaque 403 when bytes are missing on disk.
      if (typeof blobs.readRange === 'function') {
        blobs.readRange(blobId, [0, 0]);
      }
      resolvedBlobId = blobId;
      return { size: meta.size, mime: meta.mime, sha256: meta.sha256 };
    },
    readStream: (range, options): Readable => {
      const blobId = resolvedBlobId ?? resolveAdoptedBlobId();
      if (!blobId) throw new Error('blob not found');
      return blobs.readRangeStream!(blobId, range, options);
    },
  });
  return true;
}
