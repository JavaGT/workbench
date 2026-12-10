// blob-store.mjs — durable blob storage with pending/adopted lifecycle.
//
// WRITE-COORDINATOR RED-LINE (S1/A5): blob METADATA writes enter through the
// platform write coordinator (write-queue.ts) via the CALLER'S coordinated
// transaction — never a transaction this module opens itself. `adopt` takes a
// db/txn handle and runs its UPDATE in that (already coordinated) transaction;
// `upload` is invoked from callers inside a coordinator turn (the /blobs HTTP
// route wraps it in .run; the pending-blob staged write is already inside
// .run), and `discard`/`discardPending`/`reap` are likewise called only from
// coordinated framework paths (pending-blob lifecycle, the blob reaper sweep).
// This module issues no BEGIN/COMMIT/ROLLBACK and owns no transaction control
// of its own.
//
// Upload writes atomically to a pending slot with computed hashes, then records
// a 'pending' row. Caller adopts in their txn (status → 'adopted'), then
// finalizes out-of-band (promote pending → final) via the cursor-backed
// blob-finalize consumer (blob-lifecycle.mjs) — crash recovery for a missed
// finalize replays from committed events, not from a reaper scan. The reaper
// here sweeps orphans/danglers and row-less torn pending files (#132): bytes
// with no committed-event trail to replay from (an abandoned upload, or bytes
// a removed row no longer references).
//
// This module fuses METADATA (the BlobStore table) + LIFECYCLE (the
// pending→adopt→finalize state machine, the reaper's orphan/dangler sweep).
// The BYTE storage — where the bytes physically live — is delegated to an
// injected byte store (`bytes`), defaulting to fsBlobs (seam-review §2.2). Only
// the byte half is swappable; lifecycle + metadata are framework invariants.
//
// S6/A5 (workbench#94) adds: GENERATION REPLACEMENT (replace stages new bytes,
// switchReplacement atomically switches the owning reference inside the
// caller's coordinated turn, a failed switch leaves the old generation readable
// and authoritative, and the reaper reclaims a replaced generation only once it
// is unreferenced AND the named 'replaced-generation' retention elapsed);
// DURABLE CLEANUP STATE (a failed byte deletion is recorded on the row —
// cleanupError/cleanupAttempts — retried by the next sweep, and never reported
// complete until the pending slot, final slot, and metadata row are verified
// gone); RECYCLE ROUTING (replaced and dangling generations are binned through
// the S1/A6 recycle seam BEFORE live bytes are removed, so retained backups
// move their copies into the recoverable bin); and the LOW-DISK GUARD (new
// uploads are refused below a configurable free-disk headroom, fail closed).
//
// `workbench({ blobs: { root } })` constructs fsBlobs internally (back-compat —
// an explicit root, refused on overlap with the owned directory);
// `workbench({ blobs: byteStore })` accepts any conforming byte-store object
// (the deployment reality for a photos app is S3-compatible storage — a future
// `s3Blobs({...})` implements the same interface). With NO blobs config, a
// file-mode app's byte store roots under the owned directory's managed
// `blobs/` + `staging/` pair (S6/A2 relocation — inside the owned directory
// when one exists, beside the db file otherwise; a relative database path
// makes the owned directory cwd-relative, so the root can be cwd-relative in
// that case). A memory database uses the in-memory fake store (S6/A1).

import { createHash, randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { BlobSlotNotFoundError, fsBlobs, hasPathFor, type ByteStore, type ByteStoreCapabilities, type PendingSlotEntry } from './fs-blobs.ts';
import type { BlobCensus } from './blob-census.ts';
import type { DbHandle } from './driver.ts';
import { isReferenced, prepareReferenceQueries } from './blob-reference-queries.ts';
import { getLog } from './log.ts';

/** Default maximum upload size in bytes for streaming uploads (50 MiB). */
export const DEFAULT_BLOB_MAX_BYTES = 50 * 1024 * 1024;

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function safeId(id: unknown): void {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    throw new Error('invalid blob id');
  }
}

export interface BlobUploadOptions {
  bytes: string | Uint8Array;
  mime?: string;
  id?: string;
}

export interface UploadedBlob {
  id: string;
  md5: string;
  sha256: string;
  size: number;
  mime: string | null;
}

export interface BlobStoreRow {
  id: string;
  status: string;
  md5: string;
  sha256: string;
  size: number;
  mime: string | null;
  createdAt: string;
  /** The generation id that replaced this generation (status 'replaced'). */
  replacedBy?: string | null;
  /** ISO instant the owning reference switched to the replacement generation. */
  replacedAt?: string | null;
  /** Durable cleanup state: last failure message while removing this generation's bytes. */
  cleanupError?: string | null;
  /** Durable cleanup state: how many byte-removal attempts failed so far. */
  cleanupAttempts?: number;
}

/**
 * The S1/A6 recycle seam consumed by the reaper (S6/A5). When present, a
 * replaced/dangling generation is routed to the recycling bin BEFORE its live
 * bytes are removed, so every retained backup holding the generation moves its
 * copy into the recoverable bin (bin() is idempotent per generation). The
 * concrete implementation is the S6/A6 `RecycleBlobSeam`-backed recycle
 * manager; `createRecycleManager({ blobs })` in src/backup/recycle.ts satisfies
 * this shape.
 */
export interface BlobRecycleSeam {
  bin(deletion: { generations: readonly string[] }): Promise<unknown>;
}

export interface BlobReapOptions {
  ttl: number;
  /** Compiled blob-reference census (S6/A3) — the refcount sweep's ONLY column source. */
  census: BlobCensus;
  /**
   * Replaced-generation retention in ms (named policy 'replaced-generation',
   * S6/A5). A replaced generation is reclaimed only when the owning reference
   * switched away AND this retention window has elapsed. Absent or 0 → the
   * sweep never reclaims replaced generations (fail closed: retention must
   * explicitly permit).
   */
  replacedRetentionMs?: number;
  /** S1/A6 recycle seam (see BlobRecycleSeam). Optional; without it the reaper removes live bytes but never routes backup copies to the bin. */
  recycle?: BlobRecycleSeam;
}

export interface BlobStore {
  safeId(id: unknown): void;
  upload(options?: BlobUploadOptions): UploadedBlob;
  adopt(dbOrTxn: Pick<DbHandle, 'prepare'>, id: string): { adopted: number };
  finalize(id: string): string;
  /**
   * FINAL-slot bytes only (S6/A4): an unclaimed blob id never serves bytes.
   * Pending bytes are reachable ONLY through the pending-blob claim machinery
   * (readPending), never through this generic read.
   */
  readRange(id: string, range?: [start?: number, end?: number]): Buffer;
  /**
   * Pending-slot bytes, reachable ONLY through the pending-blob claim
   * machinery after its durable state transition selected a claimed
   * generation. Not an application escape hatch.
   */
  readPending(id: string, range?: [start?: number, end?: number]): Buffer;
  /**
   * Stream a FINAL-slot range as a Node Readable (large media), cancellable via
   * an AbortSignal. Same strict bounds as readRange.
   */
  readRangeStream(id: string, range?: [start?: number, end?: number], options?: { signal?: AbortSignal }): Readable;
  /**
   * Stream a PENDING-slot write WITHOUT materializing the bytes (#738 W2):
   * chunks flow to the byte store under natural backpressure while md5/sha256
   * are computed on the way past. Resolves with the attested byteLength +
   * digests of EXACTLY what landed; `maxBytes` aborts MID-STREAM (the typed
   * `BlobTooLargeError`) and no readable pending slot survives a failed or
   * aborted write. When `coordinate` is supplied, ONLY the SQLite metadata
   * insert runs inside it so streaming disk I/O never holds the write queue.
   */
  writePendingStream(
    id: string,
    bytes: AsyncIterable<Uint8Array>,
    options?: {
      maxBytes?: number;
      mime?: string;
      coordinate?: <T>(fn: () => T | Promise<T>) => Promise<T>;
    },
  ): Promise<{ byteLength: number; sha256: string; md5: string }>;
  /**
   * Stream bytes into the pending byte-store slot WITHOUT touching SQLite.
   * Callers pair this with {@link BlobStore.recordPending} inside the write
   * coordinator and {@link BlobStore.removePendingSlot} if metadata registration
   * fails or aborts, so large streaming uploads never hold the write queue.
   */
  stagePendingStream(
    id: string,
    bytes: AsyncIterable<Uint8Array>,
    options?: { maxBytes?: number },
  ): Promise<{ byteLength: number; sha256: string; md5: string }>;
  /**
   * Record the 'pending' BlobStore metadata row for bytes already staged via
   * {@link BlobStore.stagePendingStream}. Must be invoked inside the caller's
   * write-coordinator turn.
   */
  recordPending(
    id: string,
    attested: { byteLength: number; sha256: string; md5: string },
    options?: { mime?: string | null },
  ): UploadedBlob;
  /**
   * Remove ONLY the pending byte-store slot (no SQLite mutation). Used to
   * clean up staged bytes when a coordinated metadata insert fails or aborts.
   */
  removePendingSlot(id: string): void;
  /** Configured default upload byte cap (defaults to 50 MiB). */
  readonly maxBytes: number;
  /**
   * Stream a PENDING-slot range as a Node Readable (large media), cancellable
   * via an AbortSignal (#738 W1). Same strict bounds and missing-slot signal
   * (BlobSlotNotFoundError) as readPending; the ONLY caller is the pending-blob
   * claim machinery after its durable state transition selected a claimed
   * generation.
   */
  readPendingStream(id: string, range?: [start?: number, end?: number], options?: { signal?: AbortSignal }): Readable;
  discardPending(id: string): void;
  discard(id: string): void;
  /**
   * Generation replacement (S6/A5): stage NEW bytes for an existing adopted
   * generation, validate the previous generation (exists, adopted, readable),
   * then switch atomically via switchReplacement in the caller's coordinated
   * turn. A failure at any point (stage, validation, adopt, or switch) leaves
   * the old generation readable and authoritative — nothing is reaped until
   * the switch committed and the named 'replaced-generation' retention elapsed.
   */
  replace(previousId: string, options: BlobUploadOptions): BlobReplacementStage;
  /**
   * Atomically switch the generation inside the CALLER'S transaction: the
   * replacement generation is adopted (pending → adopted) AND the previous
   * generation is marked 'replaced' (with its replacement + switch instant
   * recorded). One metadata pair in the caller's turn — a failed switch throws
   * and rolls back, leaving the old generation authoritative.
   *
   * OWNING-REFERENCE INVARIANT: the switch pair AND the caller's UPDATE of the
   * owning reference to the new generation id MUST share this same coordinated
   * transaction — all three commit together or roll back together, so the new
   * generation can never be authoritative-but-unreferenced and the old one can
   * never be marked replaced while still referenced.
   */
  switchReplacement(dbOrTxn: Pick<DbHandle, 'prepare'>, previousId: string, newId: string): BlobSwitchResult;
  reap(options: BlobReapOptions): Promise<{ orphans: number; danglers: number }>;
  stat(id: string): BlobStoreRow | undefined;
  /** Durable cleanup state for one generation (S6/A5), or undefined when the row is gone / never failed. */
  cleanupState(id: string): BlobCleanupState | undefined;
  /** Ids currently carrying durable cleanup state (a failed byte deletion awaiting retry). */
  pendingCleanups(): readonly string[];
  /** The injected byte store's honest capability declaration, surfaced. */
  readonly capabilities: ByteStoreCapabilities;
}

export interface BlobReplacementStage {
  /** The new generation id (staged as 'pending', switchable via switchReplacement). */
  id: string;
  /** The generation this staged replacement replaces. */
  previousId: string;
  md5: string;
  sha256: string;
  size: number;
  mime: string | null;
}

export interface BlobSwitchResult {
  /** 1 when the replacement generation transitioned pending → adopted. */
  adopted: number;
  /** 1 when the previous generation transitioned adopted → replaced. */
  replaced: number;
}

export interface BlobCleanupState {
  id: string;
  status: string;
  replacedBy: string | null;
  replacedAt: string | null;
  cleanupError: string | null;
  cleanupAttempts: number;
}

// The retired `pathFor` (S6/A2), kept ONLY behind this explicit internal/test
// handle: absent from the portable BlobStore surface, present on the concrete
// store only when the underlying byte store exposes a path key (fs path or
// memory synthetic key). No production caller may use it to authorize, read, or
// locate bytes.
export interface BlobStoreInternalHandle {
  _pathFor?(id: string, options?: { pending?: boolean }): string;
}

export interface BlobStoreOptions {
  root?: string;
  /**
   * Managed staging root for pending slots (S6/A2). Only the framework-managed
   * default (the owned directory's `blobs/` + `staging/` pair) sets it; an
   * explicit root omits it and keeps the legacy single-root layout.
   */
  stagingRoot?: string;
  db: DbHandle;
  bytes?: ByteStore;
  /**
   * Low-disk guard (S6/A5): the minimum free bytes a durable byte store must
   * declare before a new upload is accepted. 0 (the store-level default)
   * disables the guard here — the application's `maintenanceDefaults` policy
   * supplies the real headroom. Fail-closed: a durable byte store that cannot
   * declare free space refuses uploads.
   */
  lowDiskHeadroomBytes?: number;
  /**
   * Maximum streaming upload size in bytes (defaults to 50 MiB). Enforced
   * mid-stream by stagePendingStream / writePendingStream and POST /blobs.
   */
  maxBytes?: number;
}

// The failure a durable byte store throws when free space is below (or
// unknowable against) the configured headroom — fail closed before a new
// upload compromises database durability (#27).
export const BLOB_STORAGE_UNDER_DISK_LIMIT = 'BLOB_STORAGE_UNDER_DISK_LIMIT';

function lowDiskError(): Error & { code: string } {
  return Object.assign(new Error(BLOB_STORAGE_UNDER_DISK_LIMIT), { code: BLOB_STORAGE_UNDER_DISK_LIMIT });
}

export function createBlobStore({ root, stagingRoot, db, bytes, lowDiskHeadroomBytes = 0, maxBytes }: BlobStoreOptions): BlobStore {
  // The byte store owns where bytes live (node:fs by default; S3 later). It is
  // the ONLY seam for byte storage — every read/write/remove/finalize goes
  // through it. `root` is accepted for back-compat (`blobs: { root }`): when no
  // byte store is injected, fsBlobs({ root }) is the default. `bytes` may also
  // be passed directly as `root`'s replacement once a caller hands a store in.
  const store: ByteStore = bytes
    ?? fsBlobs(stagingRoot ? { root: root as string, stagingRoot } : { root: root as string });
  const configuredMaxBytes = maxBytes ?? store.maxBytes ?? DEFAULT_BLOB_MAX_BYTES;
  if (!Number.isFinite(configuredMaxBytes) || configuredMaxBytes < 0) {
    throw new Error('invalid maxBytes');
  }
  const { writePending, writePendingStream, finalizePending, readRange, readPending, readRangeStream, readPendingStream, remove, exists } = store;

  // The low-disk guard (#27): before accepting a NEW upload, a durable byte
  // store must declare free space at or above the configured headroom — else
  // the upload is refused (fail closed) so disk headroom can never compromise
  // database durability. An ephemeral store (memoryBlobs) has no disk to guard.
  // A durable store that cannot declare free space refuses uploads: the guard
  // never guesses, and a backend that cannot prove headroom cannot prove a
  // durable commit either.
  function assertDiskHeadroom(): void {
    if (store.capabilities.durability !== 'durable' || lowDiskHeadroomBytes <= 0) return;
    const freeBytes = typeof (store as { freeBytes?: () => number | null }).freeBytes === 'function'
      ? (store as { freeBytes: () => number | null }).freeBytes()
      : null;
    if (freeBytes === null || freeBytes < lowDiskHeadroomBytes) throw lowDiskError();
  }

  // The metadata half shared by both upload paths: one 'pending' BlobStore row
  // for bytes that already landed (or, for upload, were just written).
  function recordPendingRow(blobId: string, attested: { byteLength: number; md5: string; sha256: string }, mime: string | null): void {
    db.prepare(
      'INSERT INTO BlobStore (id, status, md5, sha256, size, mime, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(blobId, 'pending', attested.md5, attested.sha256, attested.byteLength, mime, new Date().toISOString());
  }

  function upload({ bytes: uploadBytes, mime, id }: BlobUploadOptions = { bytes: undefined as never }) {
    assertDiskHeadroom();
    let blobId = id ?? randomUUID();
    safeId(blobId);

    if (typeof uploadBytes === 'string') {
      uploadBytes = Buffer.from(uploadBytes);
    }

    const md5Hash = createHash('md5');
    const sha256Hash = createHash('sha256');
    md5Hash.update(uploadBytes);
    sha256Hash.update(uploadBytes);
    const md5 = md5Hash.digest('hex');
    const sha256 = sha256Hash.digest('hex');

    writePending(blobId, uploadBytes);
    try {
      recordPendingRow(blobId, { byteLength: uploadBytes.length, md5, sha256 }, mime ?? null);
    } catch (error) {
      // This invocation created the slot, so remove only its uncommitted bytes.
      try { if (exists(blobId, { pending: true })) remove(blobId, { pending: true }); } catch {}
      throw error;
    }

    return { id: blobId, md5, sha256, size: uploadBytes.length, mime: mime ?? null };
  }

  // adopt runs the metadata UPDATE in the CALLER'S transaction. It touches NO
  // bytes — the in-txn part of the lifecycle is metadata-only, so it can live
  // inside a BEGIN IMMEDIATE…COMMIT bracket with no await (an async byte store
  // would break that; adopt deliberately does not delegate).
  function adopt(dbOrTxn: Pick<DbHandle, 'prepare'>, id: string): { adopted: number } {
    safeId(id);
    const stmt = dbOrTxn.prepare('UPDATE BlobStore SET status = ? WHERE id = ? AND status = ?');
    const { changes } = stmt.run('adopted', id, 'pending');
    return { adopted: changes };
  }

  // finalize promotes the pending slot to the final slot via the byte store,
  // post-commit. Idempotent for the already-finalized case (final slot
  // present) so the post-commit finalize consumer and its boot-time recovery
  // sweep can both call it without racing each other; both-slots-missing
  // throws BlobSlotNotFoundError instead of adopting a blob with no bytes.
  function finalize(id: string): string {
    safeId(id);
    return finalizePending(id);
  }

  function readRangeBytes(id: string, range?: [start?: number, end?: number]): Buffer {
    safeId(id);
    return readRange(id, range);
  }

  // Pending-slot reads funnel to the byte store, but the ONLY production caller
  // is the pending-blob claim machinery (its durable state transition has
  // already selected a claimed generation). Not an application escape hatch —
  // the /blobs upload route returns the id, and that alone never admits a read.
  function readPendingBytes(id: string, range?: [start?: number, end?: number]): Buffer {
    safeId(id);
    return readPending(id, range);
  }

  function readRangeStreamBytes(id: string, range?: [start?: number, end?: number], options?: { signal?: AbortSignal }): Readable {
    safeId(id);
    return readRangeStream(id, range, options);
  }

  // Pending-slot stream read (#738 W1): funnels to the byte store exactly like
  // readPendingBytes — the ONLY production caller is the pending-blob claim
  // machinery (its durable state transition has already selected a claimed
  // generation). Not an application escape hatch.
  function readPendingStreamBytes(id: string, range?: [start?: number, end?: number], options?: { signal?: AbortSignal }): Readable {
    safeId(id);
    return readPendingStream(id, range, options);
  }

  // Stream bytes into the pending byte-store slot WITHOUT touching SQLite:
  // callers invoke this OUTSIDE the write coordinator so multi-hundred-MB
  // uploads never stall concurrent database writes.
  async function stagePendingStreamBytes(
    id: string,
    bytes: AsyncIterable<Uint8Array>,
    { maxBytes: limit }: { maxBytes?: number } = {},
  ): Promise<{ byteLength: number; sha256: string; md5: string }> {
    safeId(id);
    assertDiskHeadroom();
    const effectiveLimit = limit !== undefined ? limit : configuredMaxBytes;
    return await writePendingStream(id, bytes, { maxBytes: effectiveLimit });
  }

  // Record the 'pending' BlobStore metadata row for bytes already staged via
  // stagePendingStreamBytes. Must run inside the caller's write-coordinator turn.
  function recordPending(
    id: string,
    attested: { byteLength: number; sha256: string; md5: string },
    { mime = null }: { mime?: string | null } = {},
  ): UploadedBlob {
    safeId(id);
    const normalizedMime = mime ?? null;
    recordPendingRow(id, attested, normalizedMime);
    return { id, md5: attested.md5, sha256: attested.sha256, size: attested.byteLength, mime: normalizedMime };
  }

  // Remove ONLY the pending byte-store slot (no SQLite mutation), for cleaning
  // up staged bytes if a coordinated metadata insert fails or aborts.
  function removePendingSlot(id: string): void {
    safeId(id);
    if (exists(id, { pending: true })) remove(id, { pending: true });
  }

  // Pending-slot stream write (#738 W2): id validation + the same low-disk
  // guard as upload (a streamed payload lands on disk too), then straight to
  // the byte store — hash-while-write, mid-stream maxBytes abort. On success
  // it records the generation's 'pending' metadata row from the ATTESTED
  // values (the same row upload writes), optionally inside `coordinate` so
  // streaming I/O never holds the write queue.
  async function writePendingStreamBytes(
    id: string,
    bytes: AsyncIterable<Uint8Array>,
    {
      mime,
      coordinate,
      ...limits
    }: {
      maxBytes?: number;
      mime?: string;
      coordinate?: <T>(fn: () => T | Promise<T>) => Promise<T>;
    } = {},
  ) {
    const attested = await stagePendingStreamBytes(id, bytes, limits);
    const register = () => recordPending(id, attested, { mime });
    try {
      if (coordinate) await coordinate(register);
      else register();
    } catch (error) {
      try { removePendingSlot(id); } catch {}
      throw error;
    }
    return attested;
  }

  // Pending-blob lifecycle owns removal of staged generations. This is not an
  // application escape hatch: only the package lifecycle invokes it after its
  // durable state transition has selected an unclaimed generation. Verified
  // (S6/A5 #3): the metadata row is deleted only once the pending slot is
  // confirmed gone, so a failed removal is never reported complete.
  function discardPending(id: string): void {
    safeId(id);
    if (exists(id, { pending: true })) remove(id, { pending: true });
    if (exists(id, { pending: true })) throw new Error('pending blob bytes could not be removed');
    db.prepare('DELETE FROM BlobStore WHERE id = ? AND status = ?').run(id, 'pending');
  }

  // Pending-blob deletion is package-owned. Remove both locations because a
  // deletion request may race finalization and either slot may be present.
  // Verified: the row is deleted only after pending AND final slots are
  // confirmed gone — a failed byte deletion keeps the row (durable state) and
  // is never reported complete.
  function discard(id: string): void {
    safeId(id);
    if (exists(id, { pending: true })) remove(id, { pending: true });
    if (exists(id, { pending: false })) remove(id, { pending: false });
    if (exists(id, { pending: true }) || exists(id, { pending: false })) {
      throw new Error('blob bytes could not be removed');
    }
    db.prepare('DELETE FROM BlobStore WHERE id = ?').run(id);
  }

  // Stage NEW bytes for an existing adopted generation (S6/A5 #1). The old
  // generation must be adopted AND readable — a failed validation (missing,
  // not adopted, unreadable, or a failed staging write) throws before anything
  // switched, leaving the old generation readable and authoritative. Validates
  // via stored metadata, slot stat, and bounded 1-byte probes so multi-hundred-MB
  // blobs are never buffered whole into RAM. The staged replacement is a normal
  // 'pending' generation the caller switches into the owning reference via
  // switchReplacement inside their coordinated txn.
  function replace(previousId: string, options: BlobUploadOptions): BlobReplacementStage {
    safeId(previousId);
    const previous = db.prepare('SELECT status, size FROM BlobStore WHERE id = ?').get(previousId) as { status?: string; size?: number } | undefined;
    if (!previous) throw new Error(`replaced generation '${previousId}' does not exist`);
    if (previous.status !== 'adopted') {
      throw new Error(`replaced generation '${previousId}' is '${previous.status}', not adopted — refusing to stage a replacement`);
    }
    try {
      if (!exists(previousId, { pending: false })) {
        throw new BlobSlotNotFoundError();
      }
      const expectedSize = typeof previous.size === 'number' && Number.isInteger(previous.size) && previous.size >= 0
        ? previous.size
        : null;
      if (typeof store.statSlot === 'function') {
        const slotStat = store.statSlot(previousId, { pending: false });
        if (!slotStat) throw new BlobSlotNotFoundError();
        if (expectedSize !== null && slotStat.size !== expectedSize) {
          throw new Error(`blob size mismatch (expected ${expectedSize}, found ${slotStat.size})`);
        }
      }
      // Bounded readability probe: never read the entire blob into RAM.
      if (expectedSize === 0) {
        readRangeBytes(previousId, [0, 0]);
      } else {
        const head = readRangeBytes(previousId, [0, 1]);
        if (expectedSize !== null && expectedSize > 0 && head.length !== 1) {
          throw new Error('blob is truncated');
        }
        if (expectedSize !== null && expectedSize > 1) {
          const tail = readRangeBytes(previousId, [expectedSize - 1, expectedSize]);
          if (tail.length !== 1) throw new Error('blob is truncated');
        }
      }
    } catch (error) {
      throw new Error(
        `replaced generation '${previousId}' is unreadable — refusing to stage a replacement: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const staged = upload(options);
    return { id: staged.id, previousId, md5: staged.md5, sha256: staged.sha256, size: staged.size, mime: staged.mime };
  }

  // Atomically switch the generation inside the CALLER'S coordinated turn:
  // the staged replacement is adopted and the previous generation is marked
  // 'replaced' (recording the replacement + switch instant) in ONE metadata
  // pair. A failed transition (replacement not pending, previous not adopted)
  // THROWS — the caller's transaction rolls back and the old generation stays
  // readable and authoritative. Post-commit, the blob-finalize consumer
  // finalizes the replacement's bytes and the reaper reclaims the replaced
  // generation only once it is unreferenced and the named 'replaced-generation'
  // retention has elapsed.
  //
  // OWNING-REFERENCE INVARIANT (S6/A5): the switch is only ONE of the THREE
  // statements that make a replacement real — (1) this pair (adopt the new
  // generation, mark the previous 'replaced') plus (2) the caller's UPDATE of
  // the owning reference row to the new generation id. All three MUST run in
  // the SAME caller-coordinated transaction: a committed switch without the
  // owning-reference update leaves the new generation authoritative in
  // BlobStore but unreferenced by the app row (a future sweep could reap it
  // and the old generation once retention elapses); a committed owning-reference
  // update without the switch leaves the old generation authoritative but
  // unreferenced. Inside one txn, COMMIT lands all three and ROLLBACK undoes
  // all three — the pair and the owning-reference write can never drift.
  function switchReplacement(dbOrTxn: Pick<DbHandle, 'prepare'>, previousId: string, newId: string): BlobSwitchResult {
    safeId(previousId);
    safeId(newId);
    const now = new Date().toISOString();
    const adopted = dbOrTxn.prepare('UPDATE BlobStore SET status = ? WHERE id = ? AND status = ?').run('adopted', newId, 'pending');
    const replaced = dbOrTxn.prepare('UPDATE BlobStore SET status = ?, replacedBy = ?, replacedAt = ? WHERE id = ? AND status = ?')
      .run('replaced', newId, now, previousId, 'adopted');
    if (adopted.changes !== 1) {
      throw new Error(`replacement generation '${newId}' is not staged as pending — the switch cannot commit`);
    }
    if (replaced.changes !== 1) {
      throw new Error(`previous generation '${previousId}' is not an adopted generation — the switch cannot commit`);
    }
    return { adopted: adopted.changes, replaced: replaced.changes };
  }

  // Record a failed byte deletion durably on the row (S6/A5 #3): the row
  // survives with its cleanup state so the next sweep retries it. It is never
  // reported complete until the removal verifies — the row is deleted only by
  // a successful, verified reap.
  function recordCleanupFailure(id: string, error: unknown): void {
    db.prepare('UPDATE BlobStore SET cleanupError = ?, cleanupAttempts = cleanupAttempts + 1 WHERE id = ?')
      .run(String((error as { message?: unknown })?.message ?? error), id);
  }

  // The one verified removal path for the reaper. With a recycle seam, the
  // generation is routed to the S1/A6 bin BEFORE any live byte is removed (a
  // bin failure keeps the generation durable — never a silently-kept backup
  // copy). Removal is explicit + verified: each slot that exists is removed,
  // and the metadata row is deleted only when BOTH slots are confirmed gone
  // AND the DELETE itself is confirmed to have removed the row (affected rows
  // + a follow-up existence check) — cleanup is never reported complete
  // against a row that is still there (e.g. a re-inserting trigger).
  async function attemptReap(id: string, { bin = true, recycle: seam }: { bin?: boolean; recycle?: BlobRecycleSeam } = {}): Promise<'reaped' | 'retained'> {
    if (bin && seam) {
      try {
        await seam.bin({ generations: [id] });
      } catch (error) {
        recordCleanupFailure(id, error);
        return 'retained';
      }
    }
    try {
      if (exists(id, { pending: true })) remove(id, { pending: true });
      if (exists(id, { pending: false })) remove(id, { pending: false });
      if (exists(id, { pending: true }) || exists(id, { pending: false })) {
        throw new Error('blob bytes could not be removed');
      }
      const { changes } = db.prepare('DELETE FROM BlobStore WHERE id = ?').run(id);
      if (changes !== 1 || db.prepare('SELECT 1 FROM BlobStore WHERE id = ?').get(id)) {
        throw new Error('blob metadata row could not be removed');
      }
      return 'reaped';
    } catch (error) {
      recordCleanupFailure(id, error);
      return 'retained';
    }
  }

  async function reap({ ttl, census, replacedRetentionMs, recycle }: BlobReapOptions): Promise<{ orphans: number; danglers: number }> {
    const now = Date.now();
    let orphans = 0;
    let danglers = 0;

    // The reference existence queries are compiled ONCE per sweep and shared by
    // the cleanup-retry, refcount, and replaced sweeps (a declared table that
    // is not (yet) provisioned holds no rows and so references nothing — the
    // same discipline as the pre-#94 reaper).
    const referenceQueries = prepareReferenceQueries(db, census);

    // ONE eligibility gate, shared by the durable-cleanup retry and the three
    // fresh sweeps (S6/A5): a row is reapable only when its STATUS's own rule
    // says so — a stale, unowned 'pending' (orphan); an unreferenced,
    // unowned 'adopted' (dangler); an unreferenced, unowned 'replaced' whose
    // retention window elapsed. A row that fails its status's rule is skipped.
    function reapKind(
      row: { id: string; status: string; createdAt: string; replacedAt: string | null },
    ): 'orphan' | 'dangler' | 'replaced' | 'skip' {
      if (row.status === 'pending') {
        if (db.prepare('SELECT 1 FROM _PendingBlob WHERE blobId = ?').get(row.id)) return 'skip';
        const createdAt = Date.parse(row.createdAt);
        if (!Number.isFinite(createdAt) || now - createdAt < ttl) return 'skip';
        return 'orphan';
      }
      if (isReferenced(referenceQueries, row.id)) return 'skip';
      if (row.status === 'adopted') {
        if (db.prepare("SELECT 1 FROM _PendingBlob WHERE blobId = ? AND status IN ('claimed', 'finalized', 'recovery-failed', 'delete-requested')").get(row.id)) return 'skip';
        return 'dangler';
      }
      if (row.status === 'replaced') {
        if (replacedRetentionMs == null || replacedRetentionMs <= 0) return 'skip';
        if (db.prepare('SELECT 1 FROM _PendingBlob WHERE blobId = ?').get(row.id)) return 'skip';
        if (!row.replacedAt || Number.isNaN(Date.parse(row.replacedAt))) return 'skip';
        if (now - Date.parse(row.replacedAt) < replacedRetentionMs) return 'skip';
        return 'replaced';
      }
      return 'skip';
    }

    // 0. Durable-cleanup retry sweep: rows carrying a previously-failed byte
    // deletion are retried — but ONLY after REVALIDATION against the same
    // eligibility rules the fresh sweeps below apply. A row re-referenced,
    // re-owned by the pending-blob pipeline, or moved back inside a retention
    // window since the failed reap is never deleted by a blind retry. Recycle
    // is re-emitted (bin() is idempotent per generation), removal is verified,
    // and only a fully-verified reap deletes the row — cleanup is never
    // reported complete until then.
    const cleanupRows = db.prepare(
      'SELECT id, status, createdAt, replacedAt FROM BlobStore WHERE cleanupError IS NOT NULL',
    ).all() as Array<{ id: string; status: string; createdAt: string; replacedAt: string | null }>;
    for (const row of cleanupRows) {
      if (reapKind(row) === 'skip') continue;
      await attemptReap(row.id, { recycle });
    }

    // 1. Orphan sweep: stale pending blobs (uploaded, never adopted by any
    // committed dispatch — no committed event exists to recover them from).
    // Never routed to the recycle bin: an abandoned upload was never adopted,
    // never censused, and so never reached a backup.
    const staleDate = new Date(now - ttl).toISOString();
    const pendingRows = db.prepare(
      'SELECT id, status, createdAt, replacedAt FROM BlobStore WHERE status = ? AND createdAt < ?',
    ).all('pending', staleDate) as Array<{ id: string; status: string; createdAt: string; replacedAt: string | null }>;
    for (const row of pendingRows) {
      if (reapKind(row) !== 'orphan') continue;
      if (await attemptReap(row.id, { bin: false, recycle }) === 'reaped') orphans++;
    }

    // 2. Refcount sweep: adopted blobs with no references, driven by the
    // COMPILED census (S6/A3) — no runtime scan derives blob columns anymore.
    // Each reference's existence query is prepared once per sweep; a declared
    // table that is not (yet) provisioned holds no rows and so references
    // nothing (skipped after one catalog check). Matching content hashes never
    // merge ownership (#7): every id is checked against its own references.
    const adoptedForRefcount = db.prepare(
      'SELECT id, status, createdAt, replacedAt FROM BlobStore WHERE status = ?',
    ).all('adopted') as Array<{ id: string; status: string; createdAt: string; replacedAt: string | null }>;
    for (const row of adoptedForRefcount) {
      if (reapKind(row) !== 'dangler') continue;
      if (await attemptReap(row.id, { recycle }) === 'reaped') danglers++;
    }

    // 3. Replaced-generation sweep (S6/A5 #1/#2): a generation the owning
    // reference switched away from is reclaimed ONLY when it is unreferenced
    // AND the named 'replaced-generation' retention window has elapsed.
    // Absent/zero retention refuses the reap (fail closed: retention must
    // explicitly permit). A generation with a live _PendingBlob lifecycle row
    // is owned by the pending-blob pipeline and skipped here.
    if (replacedRetentionMs != null && replacedRetentionMs > 0) {
      const replacedRows = db.prepare(
        'SELECT id, status, createdAt, replacedAt FROM BlobStore WHERE status = ?',
      ).all('replaced') as Array<{ id: string; status: string; createdAt: string; replacedAt: string | null }>;
      for (const row of replacedRows) {
        if (reapKind(row) !== 'replaced') continue;
        if (await attemptReap(row.id, { recycle }) === 'reaped') danglers++;
      }
    }

    // 4. Row-less pending-slot sweep (#132): a torn staged write whose
    // best-effort unlink failed leaves a pending file NO row references —
    // the row sweeps above cannot see it (they key on BlobStore rows).
    // Enumerate pending slots via the byte-store seam (absent on memory,
    // which skips this step) and delete only files BOTH older than `ttl`
    // and row-less, via the one remove() path, verified before logging.
    // Fail closed per entry (row, young/future mtime, failed removal).
    let pendingSlots: readonly PendingSlotEntry[] = [];
    try { pendingSlots = store.listPendingSlots?.() ?? []; } catch { pendingSlots = []; }
    for (const slot of pendingSlots) {
      if (!Number.isFinite(slot.modifiedAtMs) || now - slot.modifiedAtMs < ttl) continue;
      try {
        if (db.prepare('SELECT 1 FROM BlobStore WHERE id = ?').get(slot.id)) continue;
        if (db.prepare('SELECT 1 FROM _PendingBlob WHERE blobId = ?').get(slot.id)) continue;
        remove(slot.id, { pending: true });
        if (exists(slot.id, { pending: true })) continue;
        getLog().debug('system', 'swept orphaned pending blob file', { filename: slot.filename, id: slot.id });
      } catch {
        continue;
      }
    }

    return { orphans, danglers };
  }

  // stat surfaces the row's FULL metadata (S6/A5): replacement state
  // (replacedBy/replacedAt) and durable cleanup state (cleanupError/
  // cleanupAttempts) are visible here so ops + tests can inspect a generation's
  // lifecycle without a second call.
  function stat(id: string): BlobStoreRow | undefined {
    safeId(id);
    const row = db.prepare(
      'SELECT id, status, md5, sha256, size, mime, createdAt, replacedBy, replacedAt, cleanupError, cleanupAttempts FROM BlobStore WHERE id = ?',
    ).get(id) as BlobStoreRow | undefined;
    return row;
  }

  // Durable cleanup state observability (S6/A5 #3): undefined when the row is
  // gone or never failed; otherwise the row's current cleanup/replacement
  // record. Ops and tests use this to confirm a deletion was retried and never
  // reported complete before verification.
  function cleanupState(id: string): BlobCleanupState | undefined {
    safeId(id);
    const row = db.prepare(
      'SELECT id, status, replacedBy, replacedAt, cleanupError, cleanupAttempts FROM BlobStore WHERE id = ?',
    ).get(id) as BlobCleanupState | undefined;
    if (!row) return undefined;
    return {
      id: row.id,
      status: row.status,
      replacedBy: row.replacedBy ?? null,
      replacedAt: row.replacedAt ?? null,
      cleanupError: row.cleanupError ?? null,
      cleanupAttempts: row.cleanupAttempts ?? 0,
    };
  }

  function pendingCleanups(): readonly string[] {
    return (db.prepare('SELECT id FROM BlobStore WHERE cleanupError IS NOT NULL').all() as Array<{ id: string }>).map((row) => row.id);
  }

  const internalHandle: BlobStoreInternalHandle = {};
  if (hasPathFor(store)) internalHandle._pathFor = store.pathFor;

  return {
    safeId,
    upload,
    adopt,
    finalize,
    readRange: readRangeBytes,
    readPending: readPendingBytes,
    readRangeStream: readRangeStreamBytes,
    writePendingStream: writePendingStreamBytes,
    stagePendingStream: stagePendingStreamBytes,
    recordPending,
    removePendingSlot,
    readPendingStream: readPendingStreamBytes,
    maxBytes: configuredMaxBytes,
    discardPending,
    discard,
    replace,
    switchReplacement,
    reap,
    stat,
    cleanupState,
    pendingCleanups,
    capabilities: store.capabilities,
    ...internalHandle,
  };
}
