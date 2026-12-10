// fs-blobs.mjs — the default byte-store plugin: blob bytes on node:fs.
//
// blob-store.mjs fuses three concerns — byte storage, metadata rows (the
// BlobStore table), and the pending→adopt→finalize lifecycle. Only the BYTE
// half should swap (deployment reality for a photos app is S3-compatible
// storage); lifecycle + metadata are framework invariants. This module is the
// narrow seam: it owns the bytes, nothing else. A future `s3Blobs({...})`
// implements the same interface.
//
// THE BYTE-STORE INTERFACE (what blob-store.mjs delegates to). Each method's
// guarantee is part of the contract — any conforming implementation must keep
// it, because the lifecycle around it depends on these semantics:
//
//   writePending(id, bytes)
//     Write `bytes` to the pending slot for `id`. Must be atomic enough that a
//     crash mid-write leaves NO partial final blob (a torn pending write is
//     fine — the reaper sweeps it; a torn FINAL write is not). `bytes` is a
//     Buffer (callers normalize strings). Synchronous here; may be async in
//     other implementations (the only call site is the /blobs upload HTTP
//     handler, already async — see app.mjs/serve.mjs).
//
//   finalizePending(id)
//     Promote the pending slot to the final slot. The durability MUST of this
//     call is scoped by `capabilities.durability`: on a `durable` backend,
//     after this returns the bytes MUST survive a process restart (an adopted
//     blob's final bytes are the product of a committed dispatch). An
//     `ephemeral` backend (memoryBlobs) conforms STRUCTURALLY — atomic
//     promotion, idempotence, readable final bytes — and documents that its
//     bytes live only in the owning process; losing them at a process boundary
//     is the declared price of `ephemeral`. Idempotent: if there is no pending
//     slot (already finalized, or never uploaded), it is a no-op — the reaper
//     and the post-commit finalize consumer both rely on this (they swallow the
//     missing-pending case rather than treating it as an error).
//
//   readRange(id, [start, end])
//     Return the FINAL-slot bytes in `[start, end)` as a Buffer. There is NO
//     fallback to the pending slot (S6/A4): an unclaimed blob id must never
//     serve bytes — pending bytes are readable ONLY through the uploader's
//     claim (src/pending-blob.mjs), via readPending below. `end` clamps to the
//     byte length; `Infinity` (or an absent/null `end`) is the accepted EOF
//     sentinel — an open-ended range reads to EOF. `start` stays strictly
//     validated: negative / non-finite / inverted bounds are rejected cleanly
//     (→ throw), never passed to the underlying store to misbehave with. A
//     slot with no bytes throws BlobSlotNotFoundError (the contract's typed
//     missing-slot signal — message is backend-specific, never matched on).
//
//   readPending(id, [start, end])
//     Return the PENDING-slot bytes in `[start, end)` as a Buffer. This is the
//     ONLY path to pending bytes; its only caller is the pending-blob claim
//     machinery after its durable state transition selected a claimed
//     generation — a claim is the admission, there is no generic pending read.
//     Same strict bounds as readRange and the same missing-slot signal
//     (BlobSlotNotFoundError).
//
//   readRangeStream(id, [start, end], { signal })
//     Stream the FINAL-slot range `[start, end)` as a Node Readable, for large
//     media. Cancellable: an AbortSignal abort destroys the stream instead of
//     delivering the rest. Same strict bounds as readRange. A conforming
//     backend may serve the whole range as one chunk (memory) or stream it
//     from real storage (fs); the guarantee is the same bytes + cancellation.
//
//   writePendingStream(id, bytes, { maxBytes })
//     Stream `bytes` (an AsyncIterable<Uint8Array>) into the pending slot
//     WITHOUT materializing the whole payload (#738 W2): chunks flow to
//     storage under natural backpressure while md5/sha256 are computed on the
//     way past. Resolves with the attested byteLength + digests of EXACTLY
//     what landed. `maxBytes` (when given) aborts MID-STREAM once exceeded. A
//     failed/aborted write removes the torn pending slot (best-effort; residue
//     is reaper-benign) — only a COMPLETED write leaves a pending slot, and
//     only finalizePending ever creates a final slot, so a torn write can
//     never become readable final bytes. Every chunk must be a Uint8Array.
//
//   remove(id, { pending })
//     Delete the pending (`pending: true`) or final (`pending: false`) slot.
//     Idempotent: a missing slot is a no-op (ENOENT swallowed) — the reaper
//     sweeps slots that may already be gone, and a rolled-back dispatch's
//     pending file is reaped without racing a concurrent finalize.
//
//   exists(id, { pending })
//     True iff the pending / final slot has bytes. Used by the reaper to
//     reconcile (an adopted blob whose pending slot still exists needs
//     finalizing) and by tests.
//
//   freeBytes()
//     OPTIONAL (S6/A5 low-disk guard): free bytes on the backend's storage, or
//     null when the backend cannot declare it. A `durable` backend implements
//     it; `ephemeral` (memory) omits it. The blob store's upload guard fails
//     closed when a durable backend cannot declare free space.
//
//   listPendingSlots()
//     OPTIONAL: enumerate the pending slot directory as { id, filename,
//     modifiedAtMs } entries. Only REGULAR FILES whose names parse as a
//     pending slot in this backend's live layout are returned; an unreadable
//     directory yields NO entries (a sweep fails closed, never guesses).
//     The blob reaper uses it to find row-less torn pending files (#132);
//     memory omits it — its pending slots cannot outlive the process.
//
//   pathFor(id, { pending }) — RETIRED from the portable contract (S6/A2)
//     The physical path of a slot. No longer part of `ByteStore`: the surface
//     consumed by application code and the /blobs route must not use a physical
//     path to authorize, read, or locate bytes (an S3 implementation has no
//     path). It survives only as the test/debug-only introspection handle on
//     the CONCRETE fsBlobs/memoryBlobs stores (ByteStoreTestDebugHandle), so
//     tests can assert on the filesystem. Callers that must be
//     driver-portable do not use it.
//
//   capabilities
//     A queryable, honest declaration of what this backend guarantees:
//     durability (durable | ephemeral), atomicPromotion, rangeSupport,
//     deleteVerification (a verified backend throws on a failed remove — it
//     never reports an erasure that did not happen, #16), and a consistency
//     tag. Callers (createBlobStore) surface it; a backend must not overstate
//     it. fsBlobs declares durable + atomic + range + verified.
//
// SYNC / ASYNC: every method here is synchronous because node:fs sync APIs are
// the right tool for blob-sized writes under the single-writer discipline, and
// because `adopt` (which does NOT touch bytes — it runs the metadata UPDATE in
// the caller's transaction) must stay synchronous to live inside a BEGIN/COMMIT
// bracket with no await. The byte call sites that COULD be async (the /blobs
// upload handler, the post-commit finalize consumer, the reaper under
// writeQueue) are async at their own layer; an async implementation is a
// conforming interface as long as `adopt`-adjacent byte ops are not awaited
// inside a metadata transaction. The interface therefore permits async
// implementations; fsBlobs itself returns sync functions.

import {
  mkdirSync,
  writeFileSync,
  unlinkSync,
  openSync,
  linkSync,
  readSync,
  closeSync,
  existsSync,
  statSync,
  statfsSync,
  readdirSync,
  createReadStream,
  createWriteStream,
  fsyncSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import type { Dirent } from 'node:fs';
import { BlobSlotNotFoundError, BlobTooLargeError, abortError, validateBlobRange } from './blob-slot-contract.ts';

export { BlobSlotNotFoundError, BlobTooLargeError, abortError, validateBlobRange };

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export interface FsBlobSlotOptions {
  pending?: boolean;
}

// ─── capability declaration ────────────────────────────────────────────────

// Durability of a byte store: `durable` bytes survive a process restart;
// `ephemeral` bytes live only within the owning process.
export type ByteStoreDurability = 'durable' | 'ephemeral';

// Consistency tag a backend declares for its byte storage. `single-node-strong`
// is the only tag shipped; multi-node backends would declare a different one.
export type ByteStoreConsistency = 'single-node-strong';

// A backend's closed, queryable declaration of what it guarantees. A backend
// must declare honestly — lifecycle code and callers can branch on it.
export interface ByteStoreCapabilities {
  readonly durability: ByteStoreDurability;
  readonly atomicPromotion: boolean;
  readonly rangeSupport: boolean;
  readonly deleteVerification: boolean;
  readonly consistency: ByteStoreConsistency;
}

// ─── the byte-store contract ────────────────────────────────────────────────
// Each method's guarantee is PART OF THE TYPE: any conforming implementation
// must keep it, because the lifecycle in blob-store.ts depends on these
// semantics. See the module header for the narrative version.

// One pending slot found by listPendingSlots: the blob id it stages, the
// filename it lives under, and its last-modified instant (epoch ms). The
// reaper deletes a slot only when it is older than the abandoned-upload TTL
// AND no durable row references its id — the byte store merely enumerates.
export interface PendingSlotEntry {
  readonly id: string;
  readonly filename: string;
  readonly modifiedAtMs: number;
}

export interface ByteStore {
  /** Queryable, honest capability declaration. A backend must not overstate it. */
  readonly capabilities: ByteStoreCapabilities;

  /**
   * Write `bytes` to the pending slot for `id`. Atomic enough that a crash
   * mid-write leaves NO partial FINAL blob — a torn pending write is fine (the
   * reaper sweeps it); a torn final write is not. Callers normalize strings to
   * Buffers before calling.
   */
  writePending(id: string, bytes: Uint8Array): void;

  /**
   * Stream `bytes` into the pending slot WITHOUT materializing the whole
   * payload (#738 W2): chunks flow to storage under natural backpressure while
   * md5/sha256 are computed on the way past. Resolves with the attested
   * byteLength + digests of EXACTLY what landed — the values a conforming
   * caller records as its digest attestation. `maxBytes`, when given, aborts
   * MID-STREAM once exceeded (the typed `BlobTooLargeError`); every chunk must
   * be a Uint8Array (TypeError). A failed or aborted write removes the torn
   * pending slot (best-effort; residue is reaper-benign) — only a COMPLETED
   * write leaves a pending slot behind.
   */
  writePendingStream(
    id: string,
    bytes: AsyncIterable<Uint8Array>,
    options?: { maxBytes?: number },
  ): Promise<{ byteLength: number; sha256: string; md5: string }>;

  /**
   * Promote the pending slot to the final slot. The durability MUST is scoped
   * by `capabilities.durability`: on a `durable` backend, after this returns
   * the bytes MUST survive a process restart (an adopted blob's final bytes are
   * the product of a committed dispatch). An `ephemeral` backend (memoryBlobs)
   * conforms structurally — atomic promotion, idempotence, readable final
   * bytes — and documents that its bytes live only in the owning process;
   * losing them at a process boundary is the declared price of `ephemeral`.
   * Idempotent only for the already-finalized case (final slot exists,
   * pending gone). Both slots missing throws `BlobSlotNotFoundError`:
   * succeeding there would adopt bytes that never landed (e.g. a pending
   * slot reaped mid-stream) — the post-commit consumer and boot sweep
   * surface that as a failed finalize instead of a silent empty blob.
   */
  finalizePending(id: string): string;

  /**
   * Return the FINAL-slot bytes in `[start, end)` as a Buffer. There is NO
   * fallback to the pending slot (S6/A4): an unclaimed blob id must never
   * serve bytes. `end` clamps to the byte length; `Infinity` (or an
   * absent/null `end`) is the accepted EOF sentinel — an open-ended range
   * reads to EOF. `start` stays strictly validated: negative / non-finite /
   * inverted bounds throw, never handed to the underlying store to misbehave
   * with. A slot with no bytes throws `BlobSlotNotFoundError` (message is
   * backend-specific — consumers branch on the type, never the text).
   */
  readRange(id: string, range?: [start?: number, end?: number]): Buffer;

  /**
   * Return the PENDING-slot bytes in `[start, end)` as a Buffer. The ONLY path
   * to pending bytes — its only caller is the pending-blob claim machinery
   * after its durable state transition selected a claimed generation. A claim
   * is the admission; there is no generic pending read. Same strict bounds as
   * readRange, and the same missing-slot signal (`BlobSlotNotFoundError`).
   */
  readPending(id: string, range?: [start?: number, end?: number]): Buffer;

  /**
   * Stream the FINAL-slot range `[start, end)` as a Node Readable, for large
   * media. Cancellable: an AbortSignal abort destroys the stream instead of
   * delivering the rest. Same strict bounds as readRange. A conforming backend
   * may serve the range as one chunk (memory) or stream it from real storage
   * (fs); the guarantee is the same bytes + cancellation.
   */
  readRangeStream(
    id: string,
    range?: [start?: number, end?: number],
    options?: { signal?: AbortSignal },
  ): Readable;

  /**
   * Stream the PENDING-slot range `[start, end)` as a Node Readable — the
   * streaming counterpart of readPending for large-media downloads in the
   * claimed window (#738 W1). Its only caller is the pending-blob claim
   * machinery after its durable state transition selected a claimed generation;
   * there is no generic pending stream. Same strict bounds as readPending; a
   * missing pending slot throws the typed `BlobSlotNotFoundError` BEFORE any
   * stream exists (so a claim-gated caller can collapse it before piping).
   * Cancellable via an AbortSignal exactly like readRangeStream.
   */
  readPendingStream(
    id: string,
    range?: [start?: number, end?: number],
    options?: { signal?: AbortSignal },
  ): Readable;

  /**
   * Delete the pending (`pending: true`) or final (`pending: false`) slot.
   * Idempotent: a missing slot is a no-op (ENOENT-equivalent swallowed). Any
   * OTHER failure MUST throw — a delete-verification-capable backend never
   * reports success for an erasure that did not happen (#16).
   */
  remove(id: string, options: { pending: boolean }): void;

  /**
   * True iff the pending / final slot has bytes. Used by the reaper to
   * reconcile (an adopted blob whose pending slot still exists needs
   * finalizing) and by tests.
   */
  exists(id: string, options: { pending: boolean }): boolean;

  /**
   * OPTIONAL: return the stored byte length of a pending or final slot without
   * reading its bytes into memory, or `null` when the slot does not exist.
   */
  statSlot?(id: string, options?: FsBlobSlotOptions): { size: number } | null;

  /**
   * OPTIONAL: default upload byte cap configured on this byte store.
   */
  readonly maxBytes?: number;

  /**
   * The free bytes available to this process on the backend's storage, or
   * `null` when the backend cannot declare it (S6/A5 low-disk guard). A
   * `durable` backend is expected to implement it — the upload guard refuses
   * new uploads when free space falls below the configured headroom, and
   * FAILS CLOSED when a durable backend cannot declare free space at all.
   * An `ephemeral` backend (memoryBlobs) has no disk to guard and returns
   * `null` (or omits the member).
   */
  freeBytes?(): number | null;

  /**
   * OPTIONAL: enumerate this backend's pending slots as
   * `{ id, filename, modifiedAtMs }` entries, for the reaper's row-less
   * torn-file sweep (#132). Only regular files whose names parse as a
   * pending slot in this backend's live layout are returned; backends
   * whose pending slots cannot outlive the process (memory) omit it.
   */
  listPendingSlots?(): readonly PendingSlotEntry[];
}

// TEST/DEBUG-ONLY introspection handle — pathFor was RETIRED from the portable
// ByteStore surface (S6/A2): no production caller may use a physical path to
// authorize, read, or locate bytes. It survives only on the concrete
// fsBlobs/memoryBlobs stores so tests can assert on the filesystem. An S3
// implementation has no path; it may return a synthetic key or throw if called.
export interface ByteStoreTestDebugHandle {
  pathFor(id: string, options?: FsBlobSlotOptions): string;
}

/** True when a byte store still exposes the retired test/debug path handle. */
export function hasPathFor(store: ByteStore): store is ByteStore & ByteStoreTestDebugHandle {
  return typeof (store as unknown as { pathFor?: unknown }).pathFor === 'function';
}

function safeId(id: unknown): void {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    throw new Error('invalid blob id');
  }
}

export interface FsBlobsOptions {
  /**
   * Root for FINAL slots: `<root>/<id>`. For the framework-managed default
   * (S6/A2) this is the owned directory's `blobs/` subdirectory; for a
   * back-compat explicit `blobs: { root }` it is the caller's own root.
   */
  root: string;
  /**
   * Root for PENDING slots (the S1/A2 managed `staging/` vocabulary). Only the
   * framework-managed default sets it; an explicit root omits it and keeps the
   * legacy single-root `<root>/<id>.pending` layout so existing deployments
   * keep their on-disk files.
   */
  stagingRoot?: string;
  /**
   * Optional default maximum upload size in bytes for streaming uploads.
   */
  maxBytes?: number;
  /**
   * File-sync seam (default `fsyncSync`). Pending bytes are synced before
   * digests are attested so the `durability: 'durable'` claim survives an
   * OS crash, not just a process restart. Injectable for tests.
   */
  syncFile?: (fd: number) => void;
}

export function fsBlobs({ root, stagingRoot, maxBytes: defaultMaxBytes, syncFile = fsyncSync }: FsBlobsOptions): ByteStore & ByteStoreTestDebugHandle {
  if (defaultMaxBytes !== undefined && (!Number.isFinite(defaultMaxBytes) || defaultMaxBytes < 0)) {
    throw new Error('invalid maxBytes');
  }
  mkdirSync(root, { recursive: true });
  if (stagingRoot) mkdirSync(stagingRoot, { recursive: true });

  const capabilities: ByteStoreCapabilities = {
    durability: 'durable',
    atomicPromotion: true,
    rangeSupport: true,
    deleteVerification: true,
    consistency: 'single-node-strong',
  };

  // Final slots live at <root>/<id>. Pending slots stage at <stagingRoot>/<id>
  // when a staging root is given (the managed layout: blobs/ + staging/ siblings
  // under the owned directory), or at <root>/<id>.pending otherwise (the legacy
  // back-compat layout for explicit roots).
  function pathFor(id: string, { pending }: FsBlobSlotOptions = {}): string {
    if (pending) return stagingRoot ? path.join(stagingRoot, id) : path.join(root, id + '.pending');
    return path.join(root, id);
  }

  function syncSlotFile(slotPath: string): void {
    const fd = openSync(slotPath, 'r');
    try { syncFile(fd); } finally { closeSync(fd); }
  }

  function syncDirectory(dir: string): void {
    // Link/unlink metadata durability: without a directory sync the promote
    // can vanish on OS crash while the DB claims the blob. Platforms that
    // cannot fsync directories (ENOTSUP/EINVAL) degrade best-effort.
    let fd: number;
    try { fd = openSync(dir, 'r'); } catch { return; }
    try { fsyncSync(fd); } catch (err) {
      const code = (err as { code?: string }).code;
      if (code !== 'ENOTSUP' && code !== 'EINVAL' && code !== 'EISDIR') throw err;
    } finally { closeSync(fd); }
  }

  function writePending(id: string, bytes: Uint8Array): void {
    safeId(id);
    if (existsSync(pathFor(id, { pending: true })) || existsSync(pathFor(id))) {
      throw new Error(`blob id '${id}' already exists`);
    }
    writeFileSync(pathFor(id, { pending: true }), bytes, { flag: 'wx' });
    syncSlotFile(pathFor(id, { pending: true }));
  }

  // The streaming pending-slot write (#738 W2). One shared pipeline: the
  // source iterable feeds a metering Transform that (a) hashes each chunk on
  // the way past and (b) aborts MID-STREAM once maxBytes is exceeded. fs
  // backpressure bounds in-flight memory to the pipe buffer — the payload is
  // never materialized as one whole buffer. On any failure the torn pending
  // file is removed (best-effort; residue is reaper-benign), so only a
  // COMPLETED write leaves a pending slot.
  async function writePendingStream(
    id: string,
    bytes: AsyncIterable<Uint8Array>,
    { maxBytes }: { maxBytes?: number } = {},
  ): Promise<{ byteLength: number; sha256: string; md5: string }> {
    safeId(id);
    if (maxBytes !== undefined && (!Number.isFinite(maxBytes) || maxBytes < 0)) {
      throw new Error('invalid maxBytes');
    }
    const md5Hash = createHash('md5');
    const sha256Hash = createHash('sha256');
    let byteLength = 0;
    const filePath = pathFor(id, { pending: true });
    let openedByThisWrite = false;
    let outputFd: number | undefined;
    try {
      // Reserve the slot synchronously so collision cleanup can never remove
      // bytes owned by another invocation.
      outputFd = openSync(filePath, 'wx');
      openedByThisWrite = true;
      const output = createWriteStream(filePath, { fd: outputFd, autoClose: true });
      await pipeline(
        Readable.from(bytes),
        async function* meter(source) {
          for await (const chunk of source) {
            if (!(chunk instanceof Uint8Array)) throw new TypeError('streamed blob chunk must be Uint8Array');
            const size = byteLength + chunk.length;
            if (maxBytes !== undefined && size > maxBytes) throw new BlobTooLargeError(maxBytes, size);
            byteLength = size;
            md5Hash.update(chunk);
            sha256Hash.update(chunk);
            yield chunk;
          }
        },
        output,
      );
    } catch (error) {
      // Torn pending slot: remove it so no readable partial slot survives the
      // failure (the reaper treats residue as benign either way).
      if (openedByThisWrite) {
        try { unlinkSync(filePath); } catch {}
      } else if (outputFd !== undefined) {
        try { closeSync(outputFd); } catch {}
      }
      throw error;
    }
    // The slot must still BE there with exactly the attested size: the
    // orphan reaper can unlink a row-less pending file mid-stream (slow
    // upload past TTL), leaving the writer hashing bytes on a dead inode.
    // Attesting digests for bytes that never landed is silent data loss.
    let onDisk: number;
    try {
      onDisk = statSync(filePath).size;
    } catch {
      throw new Error(`pending blob slot for '${id}' vanished during streaming write`);
    }
    if (onDisk !== byteLength) {
      try { unlinkSync(filePath); } catch {}
      throw new Error(`pending blob slot for '${id}' is truncated: attested ${byteLength} bytes, found ${onDisk}`);
    }
    syncSlotFile(filePath);
    return { byteLength, sha256: sha256Hash.digest('hex'), md5: md5Hash.digest('hex') };
  }

  function finalizePending(id: string): string {
    safeId(id);
    const pendingPath = pathFor(id, { pending: true });
    const finalPath = pathFor(id);
    if (existsSync(finalPath)) {
      if (existsSync(pendingPath)) throw new Error(`blob id '${id}' has conflicting pending and final slots`);
      return finalPath;
    }
    // Neither slot: the upload never landed (or its pending slot was reaped
    // mid-stream). Succeeding here would adopt a blob with no bytes — the
    // caller attests digests for content that does not exist. Fail loudly;
    // the idempotent re-finalize case is the final-exists branch above.
    if (!existsSync(pendingPath)) throw new BlobSlotNotFoundError();
    // link+unlink promotes without rename's overwrite semantics. A final slot
    // can never be replaced by a later upload generation.
    linkSync(pendingPath, finalPath);
    unlinkSync(pendingPath);
    syncSlotFile(finalPath);
    syncDirectory(root);
    if (stagingRoot) syncDirectory(stagingRoot);
    return finalPath;
  }

  function resolveFinalSlot(id: string): string {
    const finalPath = pathFor(id);
    if (!existsSync(finalPath)) throw new BlobSlotNotFoundError();
    return finalPath;
  }

  function readSlot(filePath: string, range: [start?: number, end?: number]): Buffer {
    const fileSize = statSync(filePath).size;
    const { start: startValue, length } = validateBlobRange(fileSize, range);
    if (length === 0) return Buffer.alloc(0);
    const buffer = Buffer.alloc(length);
    const fd = openSync(filePath, 'r');
    try {
      readSync(fd, buffer, 0, length, startValue);
    } finally {
      // sync fds are raw OS descriptors Node will NOT GC — close deterministically.
      closeSync(fd);
    }
    return buffer;
  }

  function readRange(id: string, range?: [start?: number, end?: number]): Buffer {
    safeId(id);
    return readSlot(resolveFinalSlot(id), range ?? []);
  }

  function readPending(id: string, range?: [start?: number, end?: number]): Buffer {
    safeId(id);
    const pendingPath = pathFor(id, { pending: true });
    if (!existsSync(pendingPath)) throw new BlobSlotNotFoundError();
    return readSlot(pendingPath, range ?? []);
  }

  // The streaming final-slot read. createReadStream uses an INCLUSIVE `end`, so
  // the half-open range's exclusive end is lowered by one; an empty range (or
  // an already-aborted signal) yields a stream that errors instead of reading.
  function readRangeStream(
    id: string,
    range?: [start?: number, end?: number],
    { signal }: { signal?: AbortSignal } = {},
  ): Readable {
    safeId(id);
    const filePath = resolveFinalSlot(id);
    const fileSize = statSync(filePath).size;
    const { start: startValue, end: endValue, length } = validateBlobRange(fileSize, range ?? []);
    if (length === 0) return Readable.from([]);
    if (signal?.aborted) {
      const stream = Readable.from([]);
      stream.destroy(abortError());
      return stream;
    }
    return createReadStream(filePath, { start: startValue, end: endValue - 1, signal });
  }

  // The streaming pending-slot read (#738 W1): identical shape to
  // readRangeStream over the PENDING slot. The typed missing-slot check runs
  // BEFORE any stream is created, so a claim-gated caller sees
  // BlobSlotNotFoundError synchronously — never a stream that errors later.
  function readPendingStream(
    id: string,
    range?: [start?: number, end?: number],
    { signal }: { signal?: AbortSignal } = {},
  ): Readable {
    safeId(id);
    const filePath = pathFor(id, { pending: true });
    if (!existsSync(filePath)) throw new BlobSlotNotFoundError();
    const fileSize = statSync(filePath).size;
    const { start: startValue, end: endValue, length } = validateBlobRange(fileSize, range ?? []);
    if (length === 0) return Readable.from([]);
    if (signal?.aborted) {
      const stream = Readable.from([]);
      stream.destroy(abortError());
      return stream;
    }
    return createReadStream(filePath, { start: startValue, end: endValue - 1, signal });
  }

  function remove(id: string, { pending }: { pending: boolean } = { pending: false }): void {
    safeId(id);
    const filePath = pathFor(id, { pending });
    try {
      unlinkSync(filePath);
    } catch (err) {
      // Idempotent: a slot that is already gone is a no-op.
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  }

  function exists(id: string, { pending }: { pending: boolean } = { pending: false }): boolean {
    safeId(id);
    return existsSync(pathFor(id, { pending }));
  }

  function statSlot(id: string, { pending }: FsBlobSlotOptions = {}): { size: number } | null {
    safeId(id);
    try {
      return { size: statSync(pathFor(id, { pending })).size };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  // Enumerate the pending slot directory for this store's ONE live pending
  // layout (stagingRoot/<id> when a staging root is given, else the legacy
  // <root>/<id>.pending): a store instance serves exactly one layout, so
  // its reaper (#132) sweeps exactly that layout's files. Fail closed: an
  // unreadable directory yields no candidates, and non-regular files or
  // unparseable names are skipped — never returned for deletion.
  function listPendingSlots(): PendingSlotEntry[] {
    const pendingDir = stagingRoot ?? root;
    let dirents: Dirent[];
    try {
      dirents = readdirSync(pendingDir, { withFileTypes: true });
    } catch {
      return [];
    }
    const slots: PendingSlotEntry[] = [];
    for (const dirent of dirents) {
      if (!dirent.isFile()) continue;
      const filename = dirent.name;
      const id = stagingRoot ? filename : filename.endsWith('.pending') ? filename.slice(0, -'.pending'.length) : '';
      if (!ID_PATTERN.test(id)) continue;
      let modifiedAtMs: number;
      try {
        modifiedAtMs = statSync(path.join(pendingDir, filename)).mtimeMs;
      } catch {
        continue;
      }
      if (Number.isFinite(modifiedAtMs)) slots.push({ id, filename, modifiedAtMs });
    }
    return slots;
  }

  // Free bytes on the filesystem holding the final slots, via statfs (bavail ×
  // frsize = bytes available to this process). Throws never — an unreadable
  // statfs returns null so the caller can fail closed.
  function freeBytes(): number | null {
    try {
      const stat = statfsSync(root);
      return stat.bavail * stat.frsize;
    } catch {
      return null;
    }
  }

  return {
    capabilities,
    ...(defaultMaxBytes !== undefined ? { maxBytes: defaultMaxBytes } : {}),
    writePending,
    writePendingStream,
    finalizePending,
    readRange,
    readPending,
    readRangeStream,
    readPendingStream,
    remove,
    exists,
    statSlot,
    listPendingSlots,
    freeBytes,
    pathFor,
  };
}
