// HTTP routes for resumable blob uploads (engine: blob-resumable.ts).
//   POST   /blobs/uploads                 open a session (JSON body)
//   GET    /blobs/uploads/:id             read a session the caller owns
//   PATCH  /blobs/uploads/:id             append one chunk at Upload-Offset
//   POST   /blobs/uploads/:id/finalize    register the blob (safe to repeat)
//   DELETE /blobs/uploads/:id             abort (safe to repeat)
// Every route passes the gate that POST /blobs uses. A session that belongs to
// another caller gets the same 404 as a session that does not exist.

import { sendJson, type HttpResponseLike } from './http-response.ts';
import { BodyError, readRawBody } from './http-body.ts';
import { collapseForAdmission, type Principal } from './principal.ts';
import { requireUser } from './route-gate.ts';
import { BlobUploadError } from './blob-quota.ts';
import { MAX_UPLOAD_CHUNK_BYTES, type CreateUploadSessionInput, type ResumableUploads } from './blob-resumable.ts';
import {
  DEFAULT_QUERY_AUTHORIZATION,
  admitQueryGate,
  firstHeaderString,
  readJsonObjectBody,
  reject,
  routeAuthorization,
  type FrameworkApp,
  type FrameworkRequest,
} from './http-routes-shared.ts';

/**
 * The route gate shared by every blob upload route. Returns the caller, or null
 * after answering 401. A principal without an id never counts as a user.
 */
export async function admitBlobCaller(
  app: FrameworkApp,
  principal: Principal | null | undefined,
  res: HttpResponseLike,
): Promise<Principal | null> {
  if (!principal || principal.id == null) {
    reject(res, 401, 'unauthorized');
    return null;
  }
  const authorization = routeAuthorization(app) ?? DEFAULT_QUERY_AUTHORIZATION;
  if (!await admitQueryGate(authorization, requireUser(), collapseForAdmission(principal))) {
    reject(res, 401, 'unauthorized');
    return null;
  }
  return principal;
}

/** Replies unless the client has already gone. Writing to a closed response only logs a warning. */
function rejectIfConnected(rawReq: unknown, res: HttpResponseLike, status: number, message: string): true {
  const gone = (rawReq as { destroyed?: boolean }).destroyed || (res as { destroyed?: boolean }).destroyed;
  if (!gone) reject(res, status, message);
  return true;
}

/** Answers a refused upload with its HTTP status. Any other error is rethrown. */
export function rejectBlobUploadError(res: HttpResponseLike, error: unknown): true {
  if (!(error instanceof BlobUploadError)) throw error;
  reject(res, error.status, error.message, error.details);
  return true;
}

export async function handleBlobUploadSessionRoute(
  app: FrameworkApp | null | undefined,
  req: FrameworkRequest,
  res: HttpResponseLike,
  principal: Principal | null | undefined,
): Promise<boolean> {
  if (!app?.blobs) return false;
  const url = new URL(req.url ?? '/', 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);
  const method = req.method ?? 'GET';
  const sessionId = parts[2] ?? '';
  const isCreate = parts.length === 2 && method === 'POST';
  const isFinalize = parts.length === 4 && parts[3] === 'finalize' && method === 'POST';
  const isSession = parts.length === 3 && ['GET', 'PATCH', 'DELETE'].includes(method);
  if (!isCreate && !isFinalize && !isSession) {
    reject(res, 404, 'not found');
    return true;
  }
  const caller = await admitBlobCaller(app, principal, res);
  if (!caller) return true;

  const ownerId = String(caller.id);
  // workbench() always builds the upload engine on the store; a double without it gets 501.
  const blobs = app.blobs as ResumableUploads;
  if (typeof blobs.createUploadSession !== 'function') {
    reject(res, 501, 'Resumable uploads are not available on this blob store.');
    return true;
  }
  const coordinator = app.writeCoordinator;
  const coordinate = <T>(fn: () => T | Promise<T>): Promise<T> =>
    coordinator ? coordinator.run(fn) : Promise.resolve().then(fn);
  const rawReq = req.raw ?? req;
  try {
    if (isCreate) {
      const body = await readJsonObjectBody(req, res);
      if (!body) return true;
      const input: CreateUploadSessionInput = {
        ownerId,
        scope: url.searchParams.get('scope') || null,
        filename: body.filename as string,
        contentType: body.contentType as string | undefined,
        expectedSize: body.expectedSize as number,
        expectedSha256: body.expectedSha256 as string | null | undefined,
      };
      sendJson(res, 201, await blobs.createUploadSession(input, { coordinate }));
      return true;
    }
    if (isFinalize) {
      sendJson(res, 200, await blobs.finalizeUploadSession(sessionId, ownerId, { coordinate }));
      return true;
    }
    if (method === 'GET') {
      sendJson(res, 200, blobs.getUploadSession(sessionId, ownerId));
      return true;
    }
    if (method === 'DELETE') {
      sendJson(res, 200, await blobs.abortUploadSession(sessionId, ownerId, { coordinate }));
      return true;
    }
    const offsetHeader = firstHeaderString(rawReq.headers['upload-offset']);
    const offset = /^\d+$/.test(offsetHeader) ? Number(offsetHeader) : NaN;
    if (!Number.isSafeInteger(offset)) {
      try { rawReq.resume?.(); } catch {}
      reject(res, 400, 'Upload-Offset header must be a whole number of bytes.');
      return true;
    }
    let bytes: Buffer;
    try {
      bytes = await readRawBody(rawReq as never, MAX_UPLOAD_CHUNK_BYTES);
    } catch (error) {
      // Nothing was written, so the client resumes at receivedBytes.
      if (error instanceof BodyError) return rejectIfConnected(rawReq, res, error.status, error.message);
      return rejectIfConnected(rawReq, res, 400, 'The chunk did not arrive in full. Ask the session for receivedBytes and resend.');
    }
    sendJson(res, 200, await blobs.appendUploadChunk({ id: sessionId, ownerId, offset, bytes }, { coordinate }));
    return true;
  } catch (error) {
    if (error instanceof BodyError) return rejectIfConnected(rawReq, res, error.status, error.message);
    return rejectBlobUploadError(res, error);
  }
}
