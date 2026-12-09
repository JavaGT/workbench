// The bootstrap pair: one scope's authorized row and the committed position it
// corresponds to, read as one fact.
//
// A client that bootstraps asks two questions at once — "what are the rows?" and
// "from which sequence number do I tune in?" — and the answers are only useful
// together. Read them apart and a commit can land in the gap: the snapshot is
// older than the cursor, so the change between them is never delivered and the
// client believes it is current. That is the failure this module exists to
// prevent, and it was previously held off by nothing but an await-free block.
//
// `withReadSnapshot` is the same fence the query page uses: a SAVEPOINT-scoped
// read snapshot, so the row, the stored row and the scope cursor all come from
// one point in the log. It is deliberately synchronous — the caller must read
// and finish before any authorization `await`, because holding a read
// transaction across an await starves the single writer.
//
// Reading the stored row through the caller's compiled `scopeFilter` keeps the
// pair authorized the same way every other read is; this adds no grant path.

import { readSeq, type CursorDatabase } from './cursor.ts';
import { withReadSnapshot, type QuerySnapshotDb } from './query-scoped-read.ts';

/**
 * The connection was mid-write-transaction, so no consistent read snapshot was
 * available. The caller answers the retryable contention path; it must not fall
 * back to an inline read, which would assemble the pair from uncommitted rows.
 */
export class SnapshotContendedError extends Error {
  constructor() {
    super('snapshot read contended with an open write transaction');
    this.name = 'SnapshotContendedError';
  }
}

export interface SnapshotPositionInput<Row> {
  readonly db: QuerySnapshotDb;
  readonly entityName: string;
  /** The entity's compiled read scope, from `entity.scopeFilter(principal)`. */
  readonly scopeFilter: { readonly sql: string; readonly params: Record<string, unknown> };
  readonly id: string;
  /** The scope whose committed position fences this snapshot. */
  readonly scopeKey: string;
  /** Reads the authorized row itself; run inside the fence, so it must not await. */
  readonly readRow: () => Row;
}

export interface SnapshotPosition<Row> {
  readonly row: Row;
  readonly storedRow: Record<string, unknown> | undefined;
  /** The scope's committed sequence number at the instant of the read. */
  readonly lastSeq: number;
}

export function readSnapshotPosition<Row>(
  input: SnapshotPositionInput<Row>,
): SnapshotPosition<Row> {
  if (input.db.isTransaction === true) throw new SnapshotContendedError();
  return withReadSnapshot(input.db, () => {
    const row = input.readRow();
    const storedRow = input.db
      .prepare(`SELECT * FROM ${input.entityName} AS t0 WHERE ${input.scopeFilter.sql} AND t0.id = :id`)
      .get({ ...input.scopeFilter.params, id: input.id }) as Record<string, unknown> | undefined;
    return { row, storedRow: storedRow ?? undefined, lastSeq: readSeq(input.db as unknown as CursorDatabase, input.scopeKey) };
  });
}
