import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

test('the packed package typechecks a strict consumer without ambient shims', () => {
  const consumer = mkdtempSync(join(tmpdir(), 'workbench-public-types-'));
  try {
    // Bun-native pack+install (no npm on PATH required); see
    // public-contract.test.mjs for why the last stdout line is the path.
    const packOut = execFileSync(
      process.execPath,
      ['pm', 'pack', '--destination', consumer, '--quiet'],
      { cwd: root, encoding: 'utf8' },
    );
    const tarball = join(consumer, packOut.trim().split('\n').pop().split('/').pop());
    execFileSync(
      process.execPath,
      ['add', tarball],
      { cwd: consumer, stdio: 'pipe' },
    );
    copyFileSync(join(root, 'type-test/public-api.ts'), join(consumer, 'public-api.ts'));
    writeFileSync(join(consumer, 'tsconfig.json'), JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        skipLibCheck: false,
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        target: 'ES2022',
        lib: ['ES2022', 'DOM'],
        types: ['node'],
        typeRoots: [join(root, 'node_modules/@types')],
      },
      files: ['public-api.ts'],
    }));

    let failure = null;
    try {
      execFileSync(
        process.execPath,
        [join(root, 'node_modules/typescript/bin/tsc'), '--project', join(consumer, 'tsconfig.json')],
        { cwd: consumer, encoding: 'utf8', stdio: 'pipe' },
      );
    } catch (error) {
      failure = error;
    }
    assert.equal(failure, null, failure?.stdout || failure?.stderr || 'typecheck failed');
  } finally {
    rmSync(consumer, { recursive: true, force: true });
  }
});
