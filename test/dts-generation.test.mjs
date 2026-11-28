import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { checkDeclarations } from '../scripts/generate-dts.mjs';
import { checkDeclarationShapes } from '../scripts/check-dts-parity.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('generated public declarations are fresh', () => {
  const result = checkDeclarations();
  assert.deepEqual(result.failures, []);
  assert.ok(result.files >= 4, 'expected the option contract and its contract modules');
  assert.ok(result.roots >= 1, 'expected the generated root client declaration');
});

test('generate-dts --check is wired as a script that exits 0', () => {
  const output = execFileSync(process.execPath, [join(root, 'scripts/generate-dts.mjs'), '--check'], { cwd: root, encoding: 'utf8' });
  assert.match(output, /^generate-dts: ok/m);
});

test('published declarations shape-match the legacy baseline', () => {
  const result = checkDeclarationShapes();
  assert.deepEqual(result.failures, []);
  assert.ok(result.results.length >= 2);
});

test('the client declaration is generated at the package root', () => {
  const client = readFileSync(join(root, 'client.d.ts'), 'utf8');
  assert.match(client, /from '\.\/types\/public\/client-live-channel\.js'/);
  assert.match(client, /LiveChannel/);
  assert.match(client, /QueryFamilyRequest/);
  const generated = readFileSync(join(root, 'types', 'public', 'client.d.ts'), 'utf8');
  assert.match(generated, /from '\.\/client-live-channel\.js'/);
});

test('the option contract is authored in src and imported by app.ts', () => {
  const app = readFileSync(join(root, 'src', 'app.ts'), 'utf8');
  assert.match(app, /from '\.\/public\/workbench-options\.ts'/);
  assert.doesNotMatch(app, /from '\.\.\/index\.d\.ts'/);
  const generated = readFileSync(join(root, 'types', 'public', 'workbench-options.d.ts'), 'utf8');
  assert.match(generated, /export interface WorkbenchOptions/);
  assert.match(generated, /annotatedTextAdmission\?: AnnotatedTextAdmissionDeclaration/);
});
