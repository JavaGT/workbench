// Detection of commits made by another connection to the same database file.
//
// Workbench has exactly one durable write authority: every durable write goes
// through the write coordinator over the writer connection (AGENTS.md, "one
// machine"). That authority is complete *inside* the process. It is blind to a
// second process — a maintenance script, an import, a background job holding its
// own connection — writing the same SQLite file. Those rows commit to the
// database with no `_Log` event, no `_Cursor` advance and no `_LiveRevision`
// bump, so catch-up sees nothing to send and connected clients keep showing the
// values they last received. The staleness is silent, which is the real defect:
// nothing in the tree compares observed database state with committed state.
//
// This module is the missing observation, and deliberately nothing more. SQLite
// already tracks it: `PRAGMA data_version` changes when *another* connection
// commits to the database, and does not change for commits made on the
// connection that reads it. So a sample that moves is proof of a write the
// framework did not perform, and a sample that stays put is proof there was
// none — with no triggers, no polling of row contents, no second write path and
// no `BEGIN`/`COMMIT` of its own.
//
// It is an oracle, not an authority. It cannot say which rows changed or which
// scope they belong to: `data_version` is a whole-database counter. The caller
// therefore translates a change into the Deliver loop's existing vocabulary (a
// resync for the subscribed scopes), so clients re-bootstrap through the one
// authorized snapshot path and re-authorize on the way. Nothing here synthesizes
// events, folds rows or widens authorization — inventing a change event would be
// the second machine AGENTS.md rejects.

export interface WitnessDatabase {
  prepare(sql: string): { get(...args: unknown[]): unknown };
}

export interface ExternalWriteObservation {
  /** A commit by another connection landed since the previous sample. */
  readonly changed: boolean;
  /** The database's `data_version` as of this sample. */
  readonly generation: number;
}

export interface ExternalWriteWitness {
  /** The `data_version` observed by the most recent sample. */
  readonly generation: number;
  /**
   * Sample the database's `data_version`.
   *
   * The first call establishes the baseline and reports `changed: false`:
   * whatever committed before the process started is not news, and reporting it
   * would resync every subscriber at boot.
   */
  observe(): ExternalWriteObservation;
  /**
   * Adopt the current `data_version` as the baseline without reporting a change.
   *
   * For a caller that has just read the affected state itself — a boot-time
   * reconciliation, or a maintenance pass that ran under the coordinator — so a
   * known write is not announced twice.
   */
  acknowledge(): void;
}

function readDataVersion(db: WitnessDatabase): number {
  // `PRAGMA data_version` has no parameters and returns one row whose single
  // column is named `data_version` on both node:sqlite and bun:sqlite. Read it
  // positionally so a driver renaming the column cannot silently yield NaN,
  // which would read as "unchanged" forever — a witness that silently stops
  // witnessing is worse than no witness.
  const row = db.prepare('PRAGMA data_version').get();
  const value = row && typeof row === 'object'
    ? Object.values(row as Record<string, unknown>)[0]
    : row;
  const generation = Number(value);
  if (!Number.isSafeInteger(generation)) {
    throw new Error('PRAGMA data_version did not return an integer generation.');
  }
  return generation;
}

/**
 * Create a witness over the connection that owns durable writes.
 *
 * Pass the same handle the write coordinator uses. A second connection created
 * by the caller would report the framework's own commits as foreign, because
 * `data_version` is per connection.
 */
export function createExternalWriteWitness(db: WitnessDatabase): ExternalWriteWitness {
  let generation = readDataVersion(db);
  return {
    get generation() {
      return generation;
    },
    observe(): ExternalWriteObservation {
      const current = readDataVersion(db);
      const changed = current !== generation;
      generation = current;
      return { changed, generation };
    },
    acknowledge(): void {
      generation = readDataVersion(db);
    },
  };
}
