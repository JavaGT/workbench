// Byte and slot limits for blob uploads. This module owns the arithmetic. An
// upload holds room in one of three places before it may write:
//   - committed: bytes already in the BlobStore table;
//   - open: the declared size of each open upload session;
//   - in flight: single-request uploads still streaming (memory only).
// Every new claim is checked against all three in one synchronous step, so two
// concurrent uploads cannot both pass a limit.

import type { DbHandle } from './driver.ts';

export interface BlobQuotaLimits {
  /** Largest single file in bytes. Defaults to the blob store's maxBytes (50 MiB). */
  maxFileBytes?: number;
  /** Bytes all owners and scopes may hold together. Unset means no limit. */
  maxTotalBytes?: number;
  /** Bytes one scope (for example one project) may hold. Unset means no limit. */
  maxScopeBytes?: number;
  /** Bytes one owner may hold across all scopes. Unset means no limit. */
  maxOwnerBytes?: number;
  /** Upload sessions and single-request uploads one owner may run at once. Unset means no limit. */
  maxConcurrentUploads?: number;
  /** Milliseconds an open upload session may wait for finalize or abort. Defaults to 24 hours. */
  sessionTtlMs?: number;
}

// Scope keys name a project or other group of uploads. Keep them to plain
// characters so they are safe in URLs and in the BlobStore.scope column.
const SCOPE_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;

/** Reads an optional scope key. Empty or missing means no scope. */
export function parseUploadScope(value: string | null | undefined): string | null {
  if (value == null || value === '') return null;
  if (!SCOPE_PATTERN.test(value)) throw new BlobUploadError(400, 'scope has characters that are not allowed.');
  return value;
}

/** A refused upload. `status` is the HTTP status the route sends. */
export class BlobUploadError extends Error {
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(status: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'BlobUploadError';
    this.status = status;
    this.details = details;
  }
}

/** What one upload asks to hold: its owner, its optional scope, and its size. */
export interface UploadClaim {
  ownerId: string;
  scope: string | null;
  bytes: number;
}

export interface BlobQuota {
  readonly limits: Readonly<BlobQuotaLimits>;
  /** Throws BlobUploadError (413 for bytes, 429 for concurrency) unless the claim fits. */
  assertRoom(claim: UploadClaim): void;
  /**
   * Checks the claim and holds it for a single-request upload. Call the returned
   * release function once the upload settles, whether it succeeded or not.
   */
  reserveDirectUpload(claim: UploadClaim): () => void;
}

interface UsageTotals {
  total: number;
  owner: number;
  scope: number;
  openCount: number;
}

const USAGE_SQL = `
  SELECT
    (SELECT COALESCE(SUM(size), 0) FROM BlobStore) AS committedTotal,
    (SELECT COALESCE(SUM(size), 0) FROM BlobStore WHERE ownerId = ?) AS committedOwner,
    (SELECT COALESCE(SUM(size), 0) FROM BlobStore WHERE scope = ?) AS committedScope,
    (SELECT COALESCE(SUM(expectedSize), 0) FROM _BlobUploadSession WHERE status = 'open') AS openTotal,
    (SELECT COALESCE(SUM(expectedSize), 0) FROM _BlobUploadSession WHERE status = 'open' AND ownerId = ?) AS openOwner,
    (SELECT COALESCE(SUM(expectedSize), 0) FROM _BlobUploadSession WHERE status = 'open' AND scope = ?) AS openScope,
    (SELECT COUNT(*) FROM _BlobUploadSession WHERE status = 'open' AND ownerId = ?) AS openCount
`;

function checkBytes(limit: 'total' | 'owner' | 'scope', usedBytes: number, limitBytes: number | undefined, requestedBytes: number): void {
  if (limitBytes === undefined || usedBytes + requestedBytes <= limitBytes) return;
  throw new BlobUploadError(413, `This upload would go over the ${limit} storage limit.`, {
    limit,
    limitBytes,
    usedBytes,
    requestedBytes,
  });
}

export function createBlobQuota({
  db,
  limits,
  defaultMaxFileBytes,
}: {
  db: DbHandle;
  limits: BlobQuotaLimits;
  defaultMaxFileBytes: number;
}): BlobQuota {
  const frozenLimits = Object.freeze({ ...limits });
  const directClaims = new Set<UploadClaim>();

  function usageFor(claim: UploadClaim): UsageTotals {
    // Prepared per call: the store is built before its DDL runs, and the
    // upload session table may not exist yet at that point.
    const row = db.prepare(USAGE_SQL).get(claim.ownerId, claim.scope, claim.ownerId, claim.scope, claim.ownerId) as {
      committedTotal: number;
      committedOwner: number;
      committedScope: number;
      openTotal: number;
      openOwner: number;
      openScope: number;
      openCount: number;
    };
    const held = { total: 0, owner: 0, scope: 0, ownerCount: 0 };
    for (const other of directClaims) {
      held.total += other.bytes;
      if (other.ownerId === claim.ownerId) {
        held.owner += other.bytes;
        held.ownerCount += 1;
      }
      if (other.scope === claim.scope) held.scope += other.bytes;
    }
    return {
      total: row.committedTotal + row.openTotal + held.total,
      owner: row.committedOwner + row.openOwner + held.owner,
      scope: row.committedScope + row.openScope + held.scope,
      openCount: row.openCount + held.ownerCount,
    };
  }

  function assertRoom(claim: UploadClaim): void {
    const maxFileBytes = frozenLimits.maxFileBytes ?? defaultMaxFileBytes;
    if (claim.bytes > maxFileBytes) {
      throw new BlobUploadError(413, `File is larger than the ${maxFileBytes}-byte limit.`, {
        limit: 'file',
        limitBytes: maxFileBytes,
        requestedBytes: claim.bytes,
      });
    }
    const usage = usageFor(claim);
    if (frozenLimits.maxConcurrentUploads !== undefined && usage.openCount + 1 > frozenLimits.maxConcurrentUploads) {
      throw new BlobUploadError(429, 'Too many uploads are running for this owner. Finish or cancel one, then try again.', {
        limit: 'concurrency',
        limitCount: frozenLimits.maxConcurrentUploads,
      });
    }
    checkBytes('total', usage.total, frozenLimits.maxTotalBytes, claim.bytes);
    checkBytes('owner', usage.owner, frozenLimits.maxOwnerBytes, claim.bytes);
    if (claim.scope !== null) checkBytes('scope', usage.scope, frozenLimits.maxScopeBytes, claim.bytes);
  }

  function reserveDirectUpload(claim: UploadClaim): () => void {
    assertRoom(claim);
    const held: UploadClaim = { ...claim };
    directClaims.add(held);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      directClaims.delete(held);
    };
  }

  return { limits: frozenLimits, assertRoom, reserveDirectUpload };
}
