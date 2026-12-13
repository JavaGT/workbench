import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
    typecheck(consumer);
    checkServedModules(consumer, true);
  } finally {
    rmSync(consumer, { recursive: true, force: true });
  }
});

function typecheck(consumer) {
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
}

test('the core and browser archives work together without annotated text', () => {
  const consumer = mkdtempSync(join(tmpdir(), 'workbench-basic-client-'));
  try {
    const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    const dist = join(consumer, 'vendor');
    execFileSync(process.execPath, ['scripts/pack-packages.mjs', '--destination', dist], { cwd: root });
    writeFileSync(join(consumer, 'package.json'), '{"type":"module"}');
    execFileSync(process.execPath, ['add', `./vendor/workbench-${version}.tgz`, `./vendor/workbench-client-${version}.tgz`], { cwd: consumer, stdio: 'pipe' });
    assert.equal(existsSync(join(consumer, 'node_modules/@workbench/annotated-text')), false);
    writeFileSync(join(consumer, 'public-api.ts'), `
      import { entity, text } from 'workbench';
      import * as client from '@workbench/client';
      import { strict as assert } from 'node:assert';
      assert.equal(typeof entity, 'function');
      assert.equal(typeof text, 'function');
      assert.equal(typeof client.createLiveStore, 'function');
      assert.equal(typeof client.createAuthClient({ baseUrl: 'https://example.test' }).login, 'function');
      // @ts-expect-error editor bindings require the annotated package
      assert.equal(client.bindAnnotatedTextEditor, undefined);
    `);
    typecheck(consumer);
    execFileSync(process.execPath, ['public-api.ts'], { cwd: consumer });
    checkServedModules(consumer, false);
  } finally {
    rmSync(consumer, { recursive: true, force: true });
  }
});

function checkServedModules(consumer, annotated) {
  writeFileSync(join(consumer, 'served.mjs'), `
    import assert from 'node:assert/strict';
    import { handleClientSdkRoute } from 'workbench/build/http-routes-sdk.mjs';
    const paths = new Set(['/workbench.mjs']);
    if (${annotated}) paths.add('/workbench-annotated.mjs');
    for (const url of paths) {
      let body;
      const response = {
        writeHead(status) { assert.equal(status, 200, url); },
        end(text) { body = text; },
      };
      assert.equal(handleClientSdkRoute({ db: {} }, { method: 'GET', url }, response), true, url);
      for (const [, specifier] of body.matchAll(/(?:from|import)\\s*['"]([^'"]+\\.mjs)['"]/g)) {
        assert.match(specifier, /^\\.?\\//, specifier);
        paths.add(new URL(specifier, 'https://example.test' + url).pathname);
      }
    }
    assert.ok(paths.has('/workbench-annotated-text.mjs'));
    assert.equal(paths.has('/workbench-annotated-text-editor.mjs'), ${annotated});
  `);
  execFileSync(process.execPath, ['served.mjs'], { cwd: consumer, stdio: 'inherit' });
}
