// Agreement between the two projections of one query filter (ADR-0009).
//
// `compileQueryContract` compiles a filter to SQL, and `compileQueryRowFilter`
// repeats the same decision in JavaScript. If they ever disagree, a client that
// filters what it already holds shows rows the server would not send, or hides
// rows it would. This suite pins them together over one seeded corpus: every
// case runs the real SQL page and the row filter over the same stored rows and
// requires the same ids.
//
// The corpus deliberately carries the cells where SQL and JavaScript diverge if
// either side is naive: NULL versus empty text, numeric text ('1' versus 1),
// LIKE metacharacters in both needle and cell, ASCII versus non-ASCII case
// folding, astral characters whose UTF-16 order disagrees with code point
// order, and a text cell in a date column (storage-class ordering).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { text, number, date, boolean, ref, grant, read, subscribe, scope } from '../build/index.mjs';
import { entity, generateDDL, generateFrameworkDDL } from '../build/internal.mjs';
import { principal } from '../build/principal.mjs';
import {
  compileQueryContract,
  executeQueryPage,
} from '../build/query-scoped-read.mjs';
import { compileQueryRowFilter } from '../build/query-row-filter.mjs';

const alice = principal({ type: 'user', id: 'alice' });

function makeNote() {
  return entity('Note', {
    body: text(),
    status: text(),
    rank: number(),
    due: date(),
    flag: boolean(),
    owner: ref('User', { role: 'owner', readonly: true }),
    grant: () => [scope(({ is }) => is.owner()).can(() => grant(read, subscribe))],
  });
}

const DAY = '2026-01-01';
const DAY_MS = Date.parse(DAY);

// [id, body, status, rank, due, flag]
const CORPUS = [
  ['n01', 'alpha', 'open', 1, DAY_MS, 1],
  ['n02', '', 'open', 2, null, 0],
  ['n03', null, null, null, null, null],
  ['n04', '50', 'closed', 50, Date.parse('2025-06-30'), 1],
  ['n05', 'éclair', 'Open', 1.5, null, 0],
  ['n06', 'İstanbul', 'open', -3, null, 1],
  ['n07', '𐍈astral', 'closed', 7, DAY_MS, 0],
  ['n08', '100%_off', 'open', 100, '', 1],
  ['n09', 'a_b', 'open', 0, null, 0],
  ['n10', 'Zebra', 'zebra', 2, null, 1],
  ['n11', 'ffi', 'open', 3, null, 1],
  ['n12', '1', '1', 1, null, 0],
];

function setup() {
  const db = new DatabaseSync(':memory:');
  const Note = makeNote();
  for (const sql of generateFrameworkDDL()) db.exec(sql);
  for (const sql of generateDDL(Note)) db.exec(sql);
  const insert = db.prepare('INSERT INTO Note (id, body, status, rank, due, flag, owner) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const [id, body, status, rank, due, flag] of CORPUS) insert.run(id, body, status, rank, due, flag, 'alice');
  return { db, Note };
}

function compile(Note, declaration) {
  return compileQueryContract({
    entity: Note.name,
    ...declaration,
    sort: { field: 'id', direction: 'asc' },
    pageSize: 100,
  }, Note);
}

function sqlIds(db, Note, compiled) {
  const page = executeQueryPage(db, Note, alice, compiled, { hydrate: false });
  assert.equal(page.hasMore, false, 'the corpus must fit one page');
  return page.rows.map((row) => String(row.id)).sort();
}

function predicateIds(db, Note, compiled) {
  const filter = compileQueryRowFilter(compiled, Note);
  const rows = db.prepare('SELECT * FROM Note').all();
  return rows.filter((row) => filter.matches(row)).map((row) => String(row.id)).sort();
}

function assertAgreement(db, Note, declaration, label) {
  const compiled = compile(Note, declaration);
  assert.deepEqual(
    predicateIds(db, Note, compiled),
    sqlIds(db, Note, compiled),
    `${label}: the row filter must keep exactly the rows the SQL page keeps`,
  );
  return compiled;
}

// Every declaration below is a case the two projections must agree on.
const CASES = [
  ['eq text', { filters: [{ field: 'body', op: 'eq', value: 'alpha' }] }],
  ['eq text numeric-looking cell', { filters: [{ field: 'body', op: 'eq', value: '1' }] }],
  ['eq text case sensitivity', { filters: [{ field: 'body', op: 'eq', value: 'zebra' }] }],
  ['eq text empty', { filters: [{ field: 'body', op: 'eq', value: '' }] }],
  ['eq number', { filters: [{ field: 'rank', op: 'eq', value: 1 }] }],
  ['eq number fractional', { filters: [{ field: 'rank', op: 'eq', value: 1.5 }] }],
  ['eq boolean true', { filters: [{ field: 'flag', op: 'eq', value: true }] }],
  ['eq boolean false', { filters: [{ field: 'flag', op: 'eq', value: false }] }],
  ['eq date iso', { filters: [{ field: 'due', op: 'eq', value: DAY }] }],
  ['eq date millis', { filters: [{ field: 'due', op: 'eq', value: DAY_MS }] }],
  ['in text', { filters: [{ field: 'status', op: 'in', value: ['open', 'closed'] }] }],
  ['in number', { filters: [{ field: 'rank', op: 'in', value: [1, 2, 0] }] }],
  ['gt number', { filters: [{ field: 'rank', op: 'gt', value: 1 }] }],
  ['gte number', { filters: [{ field: 'rank', op: 'gte', value: 1 }] }],
  ['lt number negative bound', { filters: [{ field: 'rank', op: 'lt', value: 0 }] }],
  ['lte number', { filters: [{ field: 'rank', op: 'lte', value: 2 }] }],
  ['gt date', { filters: [{ field: 'due', op: 'gt', value: '2025-06-30' }] }],
  ['contains ascii lowercase', { filters: [{ field: 'body', op: 'contains', value: 'a' }] }],
  ['contains ascii uppercase needle', { filters: [{ field: 'body', op: 'contains', value: 'A' }] }],
  ['contains non-ascii needle', { filters: [{ field: 'body', op: 'contains', value: 'é' }] }],
  ['contains non-ascii uppercase needle', { filters: [{ field: 'body', op: 'contains', value: 'É' }] }],
  ['contains percent', { filters: [{ field: 'body', op: 'contains', value: '%' }] }],
  ['contains underscore', { filters: [{ field: 'body', op: 'contains', value: '_' }] }],
  ['contains astral', { filters: [{ field: 'body', op: 'contains', value: '𐍈' }] }],
  ['isEmpty text', { filters: [{ field: 'body', op: 'isEmpty' }] }],
  ['isNotEmpty text', { filters: [{ field: 'body', op: 'isNotEmpty' }] }],
  ['isEmpty text case only', { filters: [{ field: 'status', op: 'isEmpty' }] }],
  ['isEmpty number', { filters: [{ field: 'rank', op: 'isEmpty' }] }],
  ['isNotEmpty number', { filters: [{ field: 'rank', op: 'isNotEmpty' }] }],
  ['isEmpty date with empty text cell', { filters: [{ field: 'due', op: 'isEmpty' }] }],
  ['isEmpty boolean', { filters: [{ field: 'flag', op: 'isEmpty' }] }],
  ['two filters and together', {
    filters: [{ field: 'status', op: 'eq', value: 'open' }, { field: 'rank', op: 'gte', value: 1 }],
  }],
  ['not over equalling term', {
    where: { kind: 'not', child: { kind: 'term', field: 'status', op: 'eq', value: 'open' } },
  }],
  ['not over null-heavy field', {
    where: { kind: 'not', child: { kind: 'term', field: 'due', op: 'eq', value: DAY } },
  }],
  ['and with null-heavy branch', {
    where: {
      kind: 'and',
      children: [
        { kind: 'term', field: 'status', op: 'eq', value: 'open' },
        { kind: 'term', field: 'due', op: 'gt', value: '2020-01-01' },
      ],
    },
  }],
  ['or across null branches', {
    where: {
      kind: 'or',
      children: [
        { kind: 'term', field: 'body', op: 'isEmpty' },
        { kind: 'term', field: 'rank', op: 'lt', value: 0 },
      ],
    },
  }],
  ['not of and', {
    where: {
      kind: 'not',
      child: {
        kind: 'and',
        children: [
          { kind: 'term', field: 'status', op: 'eq', value: 'open' },
          { kind: 'term', field: 'flag', op: 'eq', value: true },
        ],
      },
    },
  }],
  ['nested or inside and', {
    where: {
      kind: 'and',
      children: [
        { kind: 'term', field: 'rank', op: 'isNotEmpty' },
        {
          kind: 'or',
          children: [
            { kind: 'term', field: 'body', op: 'contains', value: 'a' },
            { kind: 'term', field: 'status', op: 'eq', value: 'closed' },
          ],
        },
      ],
    },
  }],
];

test('row filter agrees with the SQL page for every operator and shape', () => {
  const { db, Note } = setup();
  try {
    for (const [label, declaration] of CASES) {
      assertAgreement(db, Note, declaration, label);
    }
  } finally {
    db.close();
  }
});

test('row filter reports the fields its decision reads', () => {
  const { db, Note } = setup();
  try {
    const flat = compile(Note, {
      filters: [{ field: 'status', op: 'eq', value: 'open' }, { field: 'rank', op: 'gt', value: 1 }],
    });
    assert.deepEqual(compileQueryRowFilter(flat, Note).fields, ['rank', 'status']);

    const nested = compile(Note, {
      where: {
        kind: 'or',
        children: [
          { kind: 'term', field: 'body', op: 'contains', value: 'a' },
          { kind: 'not', child: { kind: 'term', field: 'due', op: 'isEmpty' } },
        ],
      },
    });
    assert.deepEqual(compileQueryRowFilter(nested, Note).fields, ['body', 'due']);
  } finally {
    db.close();
  }
});

test('row filter refuses to decide a row that omits a filtered field', () => {
  const { db, Note } = setup();
  try {
    const compiled = compile(Note, { filters: [{ field: 'status', op: 'eq', value: 'open' }] });
    const filter = compileQueryRowFilter(compiled, Note);

    // The SQL path always returns every column, so a row without one is a
    // caller-supplied partial row: it can neither keep nor drop, and an
    // enclosing `not` must not flip that silence into membership.
    assert.equal(filter.decide({ id: 'partial' }), 'uncertain');
    assert.equal(filter.matches({ id: 'partial' }), false);

    const negated = compileQueryRowFilter(compile(Note, {
      where: { kind: 'not', child: { kind: 'term', field: 'status', op: 'eq', value: 'open' } },
    }), Note);
    assert.equal(negated.decide({ id: 'partial' }), 'uncertain');
    assert.equal(negated.matches({ id: 'partial' }), false);

    // A present NULL cell is decided by the database, not left open: the SQL
    // path always has the column, so `status = 'open'` is NULL there and `not`
    // inverts it through the compiler's COALESCE.
    assert.equal(filter.decide({ id: 'nulled', status: null }), 'drop');
    assert.equal(negated.decide({ id: 'nulled', status: null }), 'keep');
    assert.equal(negated.matches({ id: 'nulled', status: null }), true);

    assert.equal(filter.decide({ id: 'n01', status: 'open' }), 'keep');
    assert.equal(filter.decide({ id: 'n04', status: 'closed' }), 'drop');
  } finally {
    db.close();
  }
});

test('row filter reads a hydrated row the way the stored row decides', () => {
  const { db, Note } = setup();
  try {
    const compiled = compile(Note, { filters: [{ field: 'due', op: 'eq', value: DAY }] });
    const filter = compileQueryRowFilter(compiled, Note);
    assert.equal(filter.matches({ id: 'hydrated', due: new Date(DAY_MS) }), true);
    assert.equal(filter.matches({ id: 'stored', due: DAY_MS }), true);
    assert.equal(filter.matches({ id: 'other', due: new Date(DAY_MS + 86_400_000) }), false);

    const flagged = compileQueryRowFilter(
      compile(Note, { filters: [{ field: 'flag', op: 'eq', value: true }] }),
      Note,
    );
    assert.equal(flagged.matches({ id: 'hydrated', flag: true }), true);
    assert.equal(flagged.matches({ id: 'stored', flag: 1 }), true);
    assert.equal(flagged.matches({ id: 'off', flag: false }), false);
  } finally {
    db.close();
  }
});
