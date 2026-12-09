// The external-write witness, against a real second connection.
//
// These cases are the whole point of the module, so they use the file system
// rather than a mock: two connections on one database file, which is exactly the
// situation a maintenance script creates. The properties that matter are that a
// foreign commit is seen exactly once, that the framework's own commits on the
// witnessed connection are never reported as foreign, and that boot does not
// announce what it found.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { createExternalWriteWitness } from '../build/external-write-witness.mjs';

function withDatabase(run) {
  const directory = mkdtempSync(join(tmpdir(), 'workbench-witness-'));
  const file = join(directory, 'app.db');
  const owner = new DatabaseSync(file);
  const foreign = new DatabaseSync(file);
  try {
    // WAL is what the adapter engages, and it is the mode where a second
    // connection is most likely to write while the owner holds the file.
    owner.exec('PRAGMA journal_mode = WAL');
    owner.exec('CREATE TABLE Note (id TEXT PRIMARY KEY, body TEXT)');
    run({ owner, foreign });
  } finally {
    foreign.close();
    owner.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

test('a commit by another connection moves the witness', () => {
  withDatabase(({ owner, foreign }) => {
    const witness = createExternalWriteWitness(owner);

    // Boot is the baseline: what is already in the file is not news.
    assert.deepEqual(witness.observe(), { changed: false, generation: witness.generation });

    foreign.exec("INSERT INTO Note (id, body) VALUES ('n1', 'written elsewhere')");

    const afterForeignWrite = witness.observe();
    assert.equal(afterForeignWrite.changed, true, 'a foreign commit must be reported');

    // Exactly once: sampling again without another commit is not a second change.
    assert.deepEqual(witness.observe(), { changed: false, generation: afterForeignWrite.generation });
  });
});

test('the witnessed connection\'s own commits are never foreign', () => {
  withDatabase(({ owner }) => {
    const witness = createExternalWriteWitness(owner);
    witness.observe();

    // The framework's own writes go through this connection. If the witness
    // reported them, every commit would resync every subscriber.
    owner.exec("INSERT INTO Note (id, body) VALUES ('n1', 'written here')");
    assert.equal(witness.observe().changed, false);

    owner.exec("UPDATE Note SET body = 'updated here' WHERE id = 'n1'");
    assert.equal(witness.observe().changed, false);
  });
});

test('a foreign update and a foreign delete both move the witness', () => {
  withDatabase(({ owner, foreign }) => {
    owner.exec("INSERT INTO Note (id, body) VALUES ('n1', 'seed')");
    const witness = createExternalWriteWitness(owner);
    witness.observe();

    foreign.exec("UPDATE Note SET body = 'changed elsewhere' WHERE id = 'n1'");
    assert.equal(witness.observe().changed, true);

    foreign.exec("DELETE FROM Note WHERE id = 'n1'");
    assert.equal(witness.observe().changed, true);
  });
});

test('acknowledge adopts the current generation without announcing it', () => {
  withDatabase(({ owner, foreign }) => {
    const witness = createExternalWriteWitness(owner);
    witness.observe();

    foreign.exec("INSERT INTO Note (id, body) VALUES ('n1', 'reconciled by hand')");
    const before = witness.generation;

    // A caller that has just reconciled the affected state itself must not make
    // subscribers resync for a change it already resolved.
    witness.acknowledge();
    assert.notEqual(witness.generation, before, 'acknowledge must adopt the newer generation');
    assert.equal(witness.observe().changed, false);
  });
});

test('the witness refuses to report a generation it cannot read', () => {
  // A witness that silently reads NaN would compare equal to itself forever and
  // stop witnessing. It fails loudly at the first sample instead.
  assert.throws(
    () => createExternalWriteWitness({ prepare: () => ({ get: () => ({ data_version: 'not-a-number' }) }) }),
    /did not return an integer generation/,
  );
});
