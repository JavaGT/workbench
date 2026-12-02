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

import { readSeq,                     } from './cursor.mjs';
import { withReadSnapshot,                      } from './query-scoped-read.mjs';




















export function readSnapshotPosition     (
  input                            ,
)                        {
  return withReadSnapshot(input.db, () => {
    const row = input.readRow();
    const storedRow = input.db
      .prepare(`SELECT * FROM ${input.entityName} AS t0 WHERE ${input.scopeFilter.sql} AND t0.id = :id`)
      .get({ ...input.scopeFilter.params, id: input.id })                                       ;
    return { row, storedRow: storedRow ?? undefined, lastSeq: readSeq(input.db                             , input.scopeKey) };
  });
}
