// Tear property test: one logical SQLite failure, spoken in every driver
// dialect, must normalise to one outcome category (src/outcome.ts).
//
// Dialects: Bun/better-sqlite3 throw code SQLITE_CONSTRAINT_*; node:sqlite
// throws ERR_SQLITE_ERROR with the numeric extended code in errcode
// (2067 UNIQUE, 787 FOREIGN KEY, 275 NOT NULL, 531 CHECK — low byte 19) and
// shares the raw sqlite message. The tear-big trial found Node answering
// 'internal' where Bun answered 'conflict' for the same duplicate-create
// race because only the Bun dialect was recognised.

import assert from 'node:assert/strict';

import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/node';

import { failureFromError } from '../../build/outcome.mjs';

const LOGICAL = [
  { kind: 'unique', message: 'UNIQUE constraint failed: Note.id', bunCode: 'SQLITE_CONSTRAINT_UNIQUE', errcode: 2067, category: 'conflict' },
  { kind: 'primary-key', message: 'UNIQUE constraint failed: Note.id', bunCode: 'SQLITE_CONSTRAINT_PRIMARYKEY', errcode: 1555, category: 'conflict' },
  { kind: 'foreign-key', message: 'FOREIGN KEY constraint failed', bunCode: 'SQLITE_CONSTRAINT_FOREIGNKEY', errcode: 787, category: 'conflict' },
  { kind: 'not-null', message: 'NOT NULL constraint failed: Note.title', bunCode: 'SQLITE_CONSTRAINT_NOTNULL', errcode: 1299, category: 'conflict' },
  { kind: 'check', message: 'CHECK constraint failed: positive', bunCode: 'SQLITE_CONSTRAINT_CHECK', errcode: 275, category: 'conflict' },
  { kind: 'locked', message: 'database is locked', bunCode: 'SQLITE_BUSY', errcode: 5, category: 'internal' },
  { kind: 'missing-table', message: 'no such table: Note', bunCode: 'SQLITE_ERROR', errcode: 1, category: 'internal' },
  { kind: 'generic', message: 'something else broke', bunCode: 'ERR_WHATEVER', errcode: 42, category: 'internal' },
];

const logical = gen.constantFrom(...LOGICAL);

function render(spec, dialect) {
  if (dialect === 'bun') return Object.assign(new Error(spec.message), { code: spec.bunCode });
  if (dialect === 'node-errcode') return Object.assign(new Error(spec.message), { code: 'ERR_SQLITE_ERROR', errcode: spec.errcode });
  // node without errcode: only the shared sqlite message remains.
  return Object.assign(new Error(spec.message), { code: 'ERR_SQLITE_ERROR' });
}

propTest(
  'every driver dialect of the same logical failure maps to the same category',
  property(logical, (spec, cx) => {
    const categories = ['bun', 'node-errcode', 'node-message'].map(
      (dialect) => failureFromError(render(spec, dialect)).category,
    );
    assert.deepEqual(categories, [spec.category, spec.category, spec.category], spec.kind);
    cx.collect(`${spec.kind}=${spec.category}`);
  }),
);

propTest(
  'constraint detection never fires for a bare user error with a sqlite-flavoured message',
  property(gen.string({ minLength: 3, maxLength: 40, charset: 'ascii_printable' }), (noise) => {
    const bare = failureFromError(new Error(`UNIQUE constraint failed: ${noise}`));
    assert.equal(bare.category, 'internal');
    assert.equal(bare.message, 'Internal error.'); // sanitized: no leak of the original text
    const coded = failureFromError(Object.assign(new Error(noise), { code: 'ERR_SQLITE_ERROR', errcode: 0 }));
    assert.equal(coded.category, 'internal');
  }),
);
