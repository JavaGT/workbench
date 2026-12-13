import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

test('the packed package typechecks a strict consumer without ambient shims', () => {
  const consumer = mkdtempSync(join(tmpdir(), 'workbench-public-types-'));
  try {
    // Three-tarball pack + overrides install; see public-contract.test.mjs.
    const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
    const dist = join(consumer, 'dist');
    execFileSync(process.execPath, ['scripts/pack-packages.mjs', '--destination', dist], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
    writeFileSync(join(consumer, 'package.json'), JSON.stringify({
      type: 'module',
      overrides: {
        workbench: `file:${join(dist, `workbench-${version}.tgz`)}`,
        '@workbench/client': `file:${join(dist, `workbench-client-${version}.tgz`)}`,
      },
    }) + '\n');
    execFileSync(
      process.execPath,
      ['add', join(dist, `workbench-annotated-text-${version}.tgz`)],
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
