import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

// Wave 1B packaging regressions: the nested entity annotated modules must
// stay out of the root tarball, the annotated package must ship grammar
// shims (not second copies), and pack-time minification must shrink the
// staged grammar copy in @workbench/client.
const root = fileURLToPath(new URL('..', import.meta.url));

test('root manifest excludes nested entity annotated modules from the tarball', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.ok(
    manifest.files.includes('!build/entity/annotated-*.mjs'),
    'package.json files must negate build/entity/annotated-*.mjs (nested annotated modules ship only via @workbench/annotated-text)',
  );
});

test('staged annotated grammar files are client shims and the client copy is minified', () => {
  const dist = mkdtempSync(join(tmpdir(), 'workbench-packaging-leaks-'));
  try {
    execFileSync(process.execPath, ['scripts/pack-packages.mjs', '--destination', dist], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
    const staging = join(dist, '.staging');
    const grammarShim = readFileSync(join(staging, 'annotated-text', 'build', 'annotated-text.mjs'), 'utf8');
    const familyShim = readFileSync(join(staging, 'annotated-text', 'build', 'annotated-text-family.mjs'), 'utf8');
    assert.match(grammarShim, /export\s*\*\s*from\s*['"]@workbench\/client\/workbench-annotated-text-grammar\.mjs['"]/);
    assert.match(familyShim, /export\s*\*\s*from\s*['"]@workbench\/client\/workbench-annotated-text-family\.mjs['"]/);
    assert.ok(Buffer.byteLength(grammarShim) < 200, `grammar shim must stay tiny, got ${Buffer.byteLength(grammarShim)} B`);
    assert.ok(Buffer.byteLength(familyShim) < 200, `family shim must stay tiny, got ${Buffer.byteLength(familyShim)} B`);

    const clientGrammarSize = statSync(join(staging, 'client', 'workbench-annotated-text-grammar.mjs')).size;
    assert.ok(clientGrammarSize > 10_000, `client grammar must remain the real copy, got ${clientGrammarSize} B`);
    assert.ok(clientGrammarSize < 30_000, `client grammar must be pack-time minified (unminified is 44,283 B), got ${clientGrammarSize} B`);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
