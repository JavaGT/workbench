// blob-slot-contract.mjs — the pure byte-store contract primitives shared by
// every conforming backend (fsBlobs, memoryBlobs, a future S3 store): the
// typed slot errors, the stream-abort error shape, and range validation.
// No backend state lives here — these are the guarantees every backend
// speaks, extracted from fs-blobs.ts so the fs backend module stays within
// its file-size ratchet. fs-blobs.ts re-exports them; existing importers
// (memory-blobs.ts, tests) keep their paths.

// The contract's typed MISSING-SLOT signal. A conforming backend MUST throw an
// instance of this (never a bare Error) when a read targets a slot that has no
// bytes — the pending-blob claim machinery distinguishes "the pending slot is
// gone, read the final slot" from "the bytes failed to read" by this TYPE,
// never by a message string: a conforming backend phrases its message however
// it likes (ENOENT-style, S3 "NoSuchKey", …). Callers must never treat any
// other error as a missing slot.
export class BlobSlotNotFoundError extends Error {
  constructor(message = 'blob not found') {
    super(message);
    this.name = 'BlobSlotNotFoundError';
  }
}

// The typed signal writePendingStream throws when the streamed payload exceeds
// `maxBytes` — raised MID-STREAM (the write aborts as soon as the bound is
// crossed, never after buffering the whole payload). Carries both the limit
// and the byte count received when the abort fired. Consumers branch on this
// TYPE, never on a message string, exactly like BlobSlotNotFoundError.
export class BlobTooLargeError extends Error {
  readonly limit: number;
  readonly received: number;
  constructor(limit: number, received?: number) {
    super(received === undefined ? `blob exceeds ${limit} bytes` : `blob exceeds ${limit} bytes (received ${received})`);
    this.name = 'BlobTooLargeError';
    this.limit = limit;
    this.received = received ?? limit;
  }
}

// The error a cancelled stream surfaces, shaped like Node's AbortError (name
// 'AbortError', message 'The operation was aborted') so callers and tests treat
// cancellation uniformly whether the backend is fs or memory.
export function abortError(): Error {
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}

// Range validation shared by every byte read (buffered and streaming) across
// conforming backends, so the strict-bound guarantees are ONE code path. Reads
// reject negative / non-finite / non-integer / inverted bounds cleanly (→
// throw) rather than handing a bogus position to the underlying store; the
// upper bound clamps to the byte length, so `null`/`undefined` end (and
// open-ended → EOF via Infinity) mean "to the end". Infinity stays an EOF
// sentinel ONLY for `end` — an Infinity `start` is rejected.
export function validateBlobRange(
  size: number,
  [start, end]: [start?: number, end?: number],
): { start: number; end: number; length: number } {
  const startValue = start ?? 0;
  if (!Number.isFinite(startValue) || startValue < 0 || !Number.isInteger(startValue)) {
    throw new Error('invalid blob range: start');
  }
  const endValue = end == null ? size : Math.min(end, size);
  if (!Number.isFinite(endValue) || endValue < 0 || !Number.isInteger(endValue)) {
    throw new Error('invalid blob range: end');
  }
  if (endValue < startValue) {
    throw new Error('invalid blob range: end < start');
  }
  return { start: startValue, end: endValue, length: endValue - startValue };
}
