// Resumable upload sessions. A client opens a session with the file's size,
// sends bytes at explicit offsets, and finalizes once every byte has landed.
// Bytes wait in a staging file under <blob root>/.resumable-uploads/. Finalize
// copies them into the blob store through its pending-slot seam, then records
// the same 'pending' BlobStore row a single POST /blobs would create.
//
// The session row in _BlobUploadSession is the only lifecycle record. An 'open'
// session holds its declared size against the quotas and one concurrency slot.
// Finalize, abort, and expiry each change the status, which frees both.
// Operations on one session run one at a time (an in-process lock), and every
// metadata change goes through the caller's write coordinator.

import { randomUUID } from 'node:crypto';
import { createReadStream, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { open, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { DbHandle } from './driver.ts';
import { BlobUploadError, type BlobQuota } from './blob-quota.ts';
import type { BlobStore, UploadedBlob } from './blob-store.ts';

/** Folder under the blob root that holds staging files for upload sessions. */
export const RESUMABLE_UPLOAD_DIRECTORY = '.resumable-uploads';
/** Largest body one PATCH may carry. Larger files are sent as several chunks. */
export const MAX_UPLOAD_CHUNK_BYTES = 16 * 1024 * 1024;

const DEFAULT_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const SCOPE_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const MEDIA_TYPE_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;
const DEFAULT_CONTENT_TYPE = 'application/octet-stream';

export type UploadSessionStatus = 'open' | 'finalized' | 'aborted' | 'expired';

export interface UploadSessionView {
  id: string;
  ownerId: string;
  scope: string | null;
  filename: string;
  contentType: string;
  expectedSize: number;
  receivedBytes: number;
  expectedSha256: string | null;
  /** 'expired' is reported for an open session past its expiresAt, before the reaper marks it. */
  status: UploadSessionStatus;
  blobId: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

export interface CreateUploadSessionInput {
  ownerId: string;
  scope?: string | null;
  filename: string;
  contentType?: string;
  expectedSize: number;
  expectedSha256?: string | null;
}

export interface AppendUploadChunkInput {
  id: string;
  ownerId: string;
  /** Byte position where this chunk starts. Must equal the session's receivedBytes. */
  offset: number;
  bytes: Buffer;
}

/** Runs a metadata change in the write coordinator (or directly when none is given). */
export type Coordinate = <T>(fn: () => T | Promise<T>) => Promise<T>;

export interface UploadSessionOptions {
  coordinate?: Coordinate;
}

export interface ResumableUploads {
  createUploadSession(input: CreateUploadSessionInput, options?: UploadSessionOptions): Promise<UploadSessionView>;
  /** Reads a session the owner made. Any other owner gets the same 404 as a missing session. */
  getUploadSession(id: string, ownerId: string): UploadSessionView;
  appendUploadChunk(input: AppendUploadChunkInput, options?: UploadSessionOptions): Promise<UploadSessionView>;
  finalizeUploadSession(id: string, ownerId: string, options?: UploadSessionOptions): Promise<UploadedBlob>;
  abortUploadSession(id: string, ownerId: string, options?: UploadSessionOptions): Promise<UploadSessionView>;
  reapExpiredUploadSessions(options?: UploadSessionOptions): Promise<{ expired: number; removedFiles: number }>;
}

type BlobWriter = Pick<BlobStore, 'stagePendingStream' | 'recordPending' | 'removePendingSlot' | 'discardPending' | 'stat'>;

interface SessionRow {
  id: string;
  ownerId: string;
  scope: string | null;
  filename: string;
  contentType: string;
  expectedSize: number;
  receivedBytes: number;
  expectedSha256: string | null;
  status: UploadSessionStatus;
  blobId: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

const SELECT_SESSION = `SELECT id, ownerId, scope, filename, contentType, expectedSize, receivedBytes,
  expectedSha256, status, blobId, createdAt, updatedAt, expiresAt FROM _BlobUploadSession WHERE id = ?`;

const runDirect: Coordinate = (fn) => Promise.resolve().then(fn);

function parseCreateInput(input: CreateUploadSessionInput) {
  const filename = typeof input.filename === 'string' ? input.filename.trim() : '';
  if (filename === '' || filename === '.' || filename === '..' || /[\\/\0]/.test(filename)) {
    throw new BlobUploadError(400, 'A safe file name is required.');
  }
  if (new TextEncoder().encode(filename).byteLength > 255) {
    throw new BlobUploadError(400, 'File name is longer than 255 bytes.');
  }
  if (input.contentType !== undefined && typeof input.contentType !== 'string') {
    throw new BlobUploadError(400, 'contentType must be a string.');
  }
  const contentType = (input.contentType ?? DEFAULT_CONTENT_TYPE).split(';')[0]!.trim().toLowerCase() || DEFAULT_CONTENT_TYPE;
  if (!MEDIA_TYPE_PATTERN.test(contentType)) throw new BlobUploadError(400, 'contentType must be a media type such as image/png.');
  if (!Number.isSafeInteger(input.expectedSize) || input.expectedSize < 0) {
    throw new BlobUploadError(400, 'expectedSize must be a whole number of bytes.');
  }
  if (input.expectedSha256 != null && typeof input.expectedSha256 !== 'string') {
    throw new BlobUploadError(400, 'expectedSha256 must be a string.');
  }
  const expectedSha256 = input.expectedSha256 == null ? null : input.expectedSha256.toLowerCase();
  if (expectedSha256 !== null && !SHA256_PATTERN.test(expectedSha256)) {
    throw new BlobUploadError(400, 'expectedSha256 must be 64 hex characters.');
  }
  const scope = input.scope == null || input.scope === '' ? null : input.scope;
  if (scope !== null && !SCOPE_PATTERN.test(scope)) throw new BlobUploadError(400, 'scope has characters that are not allowed.');
  if (typeof input.ownerId !== 'string' || input.ownerId === '') throw new BlobUploadError(401, 'An owner is required.');
  return { ownerId: input.ownerId, scope, filename, contentType, expectedSize: input.expectedSize, expectedSha256 };
}

function readRange(path: string, bytes: number): Readable {
  return bytes === 0 ? Readable.from([]) : createReadStream(path, { start: 0, end: bytes - 1 });
}

async function writeAt(path: string, offset: number, bytes: Buffer): Promise<void> {
  const handle = await open(path, 'r+');
  try {
    const { size } = await handle.stat();
    if (size < offset) throw new Error('staging file is shorter than its recorded bytes');
    // Bytes past the recorded offset come from a write that failed before its
    // metadata commit. Dropping them keeps the file equal to receivedBytes.
    if (size > offset) await handle.truncate(offset);
    const { bytesWritten } = await handle.write(bytes, 0, bytes.length, offset);
    if (bytesWritten !== bytes.length) throw new Error('short write to staging file');
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export function createResumableUploads({
  db,
  stagingDir,
  quota,
  blobs,
}: {
  db: DbHandle;
  /** Null when the store has no file root; every session call then refuses with 501. */
  stagingDir: string | null;
  quota: BlobQuota;
  blobs: BlobWriter;
}): ResumableUploads {
  const ttlMs = quota.limits.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
  const locks = new Map<string, Promise<void>>();
  if (stagingDir) mkdirSync(stagingDir, { recursive: true });

  const nowIso = (): string => new Date().toISOString();

  function requireStagingDir(): string {
    if (!stagingDir) throw new BlobUploadError(501, 'Resumable uploads need a file-backed blob root.');
    return stagingDir;
  }

  function stagingPathFor(id: string): string {
    return join(requireStagingDir(), id);
  }

  function withSessionLock<T>(id: string, work: () => Promise<T>): Promise<T> {
    const previous = locks.get(id) ?? Promise.resolve();
    const run = previous.then(work);
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    locks.set(id, settled);
    void settled.then(() => {
      if (locks.get(id) === settled) locks.delete(id);
    });
    return run;
  }

  function loadSession(id: string): SessionRow | undefined {
    if (!ID_PATTERN.test(id)) return undefined;
    return db.prepare(SELECT_SESSION).get(id) as SessionRow | undefined;
  }

  function loadOwned(id: string, ownerId: string): SessionRow {
    const row = loadSession(id);
    if (!row || row.ownerId !== ownerId) throw new BlobUploadError(404, 'Upload session not found.');
    return row;
  }

  function toView(row: SessionRow): UploadSessionView {
    const expired = row.status === 'open' && row.expiresAt <= nowIso();
    return { ...row, status: expired ? 'expired' : row.status };
  }

  function closedError(row: SessionRow): BlobUploadError {
    if (row.status === 'expired' || (row.status === 'open' && row.expiresAt <= nowIso())) {
      return new BlobUploadError(410, 'Upload session has expired. Start a new upload.');
    }
    return new BlobUploadError(409, `Upload session is ${row.status}.`);
  }

  async function removeStagingFile(id: string): Promise<void> {
    await rm(stagingPathFor(id), { force: true }).catch(() => undefined);
  }

  // Caller holds the session lock.
  async function markExpired(row: SessionRow, coordinate: Coordinate): Promise<void> {
    await coordinate(() => {
      db.prepare("UPDATE _BlobUploadSession SET status = 'expired', updatedAt = ? WHERE id = ? AND status = 'open'").run(nowIso(), row.id);
    });
    await removeStagingFile(row.id);
  }

  async function createUploadSession(input: CreateUploadSessionInput, { coordinate = runDirect } = {}): Promise<UploadSessionView> {
    const parsed = parseCreateInput(input);
    requireStagingDir();
    return coordinate(() => {
      quota.assertRoom({ ownerId: parsed.ownerId, scope: parsed.scope, bytes: parsed.expectedSize });
      const id = randomUUID();
      const stamp = nowIso();
      const path = stagingPathFor(id);
      writeFileSync(path, '', { flag: 'wx' });
      try {
        db.prepare(
          `INSERT INTO _BlobUploadSession (id, ownerId, scope, filename, contentType, expectedSize, receivedBytes,
             expectedSha256, status, blobId, createdAt, updatedAt, expiresAt)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'open', NULL, ?, ?, ?)`,
        ).run(
          id,
          parsed.ownerId,
          parsed.scope,
          parsed.filename,
          parsed.contentType,
          parsed.expectedSize,
          parsed.expectedSha256,
          stamp,
          stamp,
          new Date(Date.now() + ttlMs).toISOString(),
        );
      } catch (error) {
        rmSync(path, { force: true });
        throw error;
      }
      return toView(loadSession(id)!);
    });
  }

  function getUploadSession(id: string, ownerId: string): UploadSessionView {
    return toView(loadOwned(id, ownerId));
  }

  async function appendUploadChunk(
    { id, ownerId, offset, bytes }: AppendUploadChunkInput,
    { coordinate = runDirect } = {},
  ): Promise<UploadSessionView> {
    return withSessionLock(id, async () => {
      const session = loadOwned(id, ownerId);
      if (session.status !== 'open' || session.expiresAt <= nowIso()) {
        if (session.status === 'open') await markExpired(session, coordinate);
        throw closedError(session);
      }
      if (offset !== session.receivedBytes) {
        throw new BlobUploadError(409, 'Upload-Offset does not match the bytes already received.', {
          receivedBytes: session.receivedBytes,
        });
      }
      if (bytes.length === 0) throw new BlobUploadError(400, 'A chunk must not be empty.');
      if (bytes.length > MAX_UPLOAD_CHUNK_BYTES) {
        throw new BlobUploadError(413, `A chunk must be at most ${MAX_UPLOAD_CHUNK_BYTES} bytes.`);
      }
      if (offset + bytes.length > session.expectedSize) {
        throw new BlobUploadError(413, 'This chunk runs past the declared file size.', {
          expectedSize: session.expectedSize,
          receivedBytes: session.receivedBytes,
        });
      }
      await writeAt(stagingPathFor(id), offset, bytes);
      return coordinate(() => {
        db.prepare("UPDATE _BlobUploadSession SET receivedBytes = ?, updatedAt = ? WHERE id = ? AND status = 'open'").run(
          offset + bytes.length,
          nowIso(),
          id,
        );
        return toView(loadSession(id)!);
      });
    });
  }

  async function finalizeUploadSession(id: string, ownerId: string, { coordinate = runDirect } = {}): Promise<UploadedBlob> {
    return withSessionLock(id, async () => {
      const session = loadOwned(id, ownerId);
      if (session.status === 'finalized') return storedBlob(session.blobId!);
      if (session.status !== 'open' || session.expiresAt <= nowIso()) {
        if (session.status === 'open') await markExpired(session, coordinate);
        throw closedError(session);
      }
      if (session.receivedBytes !== session.expectedSize) {
        throw new BlobUploadError(409, 'Upload is incomplete.', {
          receivedBytes: session.receivedBytes,
          expectedSize: session.expectedSize,
        });
      }
      const blobId = randomUUID();
      const attested = await blobs.stagePendingStream(blobId, readRange(stagingPathFor(id), session.expectedSize), {
        maxBytes: session.expectedSize,
      });
      if (attested.byteLength !== session.expectedSize) {
        discardSlot(blobId);
        throw new BlobUploadError(409, 'Staging file is shorter than the recorded upload.', {
          receivedBytes: attested.byteLength,
          expectedSize: session.expectedSize,
        });
      }
      if (session.expectedSha256 !== null && attested.sha256 !== session.expectedSha256) {
        discardSlot(blobId);
        throw new BlobUploadError(422, 'Upload checksum does not match expectedSha256.', {
          expectedSha256: session.expectedSha256,
          sha256: attested.sha256,
        });
      }
      let uploaded: UploadedBlob;
      try {
        uploaded = await coordinate(() => {
          const blob = blobs.recordPending(blobId, attested, {
            mime: session.contentType,
            ownerId: session.ownerId,
            scope: session.scope,
          });
          const { changes } = db.prepare(
            "UPDATE _BlobUploadSession SET status = 'finalized', blobId = ?, updatedAt = ? WHERE id = ? AND status = 'open'",
          ).run(blobId, nowIso(), id);
          if (changes !== 1) throw new BlobUploadError(409, 'Upload session changed while finalizing.');
          return blob;
        });
      } catch (error) {
        discardSlot(blobId);
        throw error;
      }
      await removeStagingFile(id);
      return uploaded;
    });
  }

  // Removes the staged bytes and any 'pending' row for a blob that will not be
  // registered. If the removal itself fails, the pending reaper clears the rest.
  function discardSlot(blobId: string): void {
    try {
      blobs.discardPending(blobId);
    } catch {
      // Left for the pending reaper (row-less torn slot).
    }
  }

  function storedBlob(blobId: string): UploadedBlob {
    const row = blobs.stat(blobId);
    if (!row) throw new BlobUploadError(410, 'The finalized blob is no longer stored.');
    return { id: row.id, md5: row.md5, sha256: row.sha256, size: row.size, mime: row.mime };
  }

  async function abortUploadSession(id: string, ownerId: string, { coordinate = runDirect } = {}): Promise<UploadSessionView> {
    return withSessionLock(id, async () => {
      const session = loadOwned(id, ownerId);
      if (session.status === 'finalized') throw new BlobUploadError(409, 'Upload is already finalized and cannot be aborted.');
      if (session.status === 'open') {
        await coordinate(() => {
          db.prepare("UPDATE _BlobUploadSession SET status = 'aborted', updatedAt = ? WHERE id = ? AND status = 'open'").run(nowIso(), id);
        });
        await removeStagingFile(id);
      }
      return toView(loadSession(id)!);
    });
  }

  async function removeStrayStagingFiles(): Promise<number> {
    if (!stagingDir) return 0;
    let removed = 0;
    for (const name of await readdir(stagingDir)) {
      if (!ID_PATTERN.test(name)) continue;
      await withSessionLock(name, async () => {
        const session = loadSession(name);
        if (session?.status === 'open') return;
        const present = await stat(join(stagingDir, name)).then(() => true, () => false);
        if (!present) return;
        await removeStagingFile(name);
        removed += 1;
      });
    }
    return removed;
  }

  async function reapExpiredUploadSessions({ coordinate = runDirect } = {}): Promise<{ expired: number; removedFiles: number }> {
    if (!stagingDir) return { expired: 0, removedFiles: 0 };
    const stamp = nowIso();
    const due = db.prepare("SELECT id FROM _BlobUploadSession WHERE status = 'open' AND expiresAt <= ?").all(stamp) as { id: string }[];
    let expired = 0;
    for (const { id } of due) {
      await withSessionLock(id, async () => {
        const session = loadSession(id);
        if (session?.status === 'open' && session.expiresAt <= stamp) {
          await markExpired(session, coordinate);
          expired += 1;
        }
      });
    }
    return { expired, removedFiles: await removeStrayStagingFiles() };
  }

  return {
    createUploadSession,
    getUploadSession,
    appendUploadChunk,
    finalizeUploadSession,
    abortUploadSession,
    reapExpiredUploadSessions,
  };
}
