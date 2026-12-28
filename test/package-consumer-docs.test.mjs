// Checks that docs/consumer-guide.md matches the installed package.
//
// It checks four things:
//   1. The guide is in the list of files `npm pack` would ship.
//   2. Every named import in the guide's js blocks exists in the package
//      export it names (workbench, workbench/server, @workbench/client).
//   3. Every js block parses.
//   4. Every relative link in the guide points at a file that ships.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const GUIDE = 'docs/consumer-guide.md';
const MAX_GUIDE_LINES = 149;

const readJson = (file) => JSON.parse(readFileSync(resolve(ROOT, file), 'utf8'));
const guideText = readFileSync(resolve(ROOT, GUIDE), 'utf8');

// Each specifier the guide may import from, and the manifest whose export it is.
const PACKAGE_EXPORTS = {
  workbench: { manifest: 'package.json', exportKey: '.' },
  'workbench/server': { manifest: 'package.json', exportKey: './server' },
  '@workbench/client': { manifest: 'package.client.json', exportKey: '.' },
};

// Resolve an export key to the repo file it is built from.
// Client files are staged from public/ at pack time, so map them there.
function exportFile(specifier) {
  const entry = PACKAGE_EXPORTS[specifier];
  assert.ok(entry, `guide imports unknown specifier ${specifier}`);
  const manifest = readJson(entry.manifest);
  const target = manifest.exports?.[entry.exportKey]?.default;
  assert.ok(target, `${entry.manifest} has no default export for ${entry.exportKey}`);
  if (entry.manifest === 'package.client.json') return resolve(ROOT, 'public', basename(target));
  return resolve(ROOT, target);
}

let cachedPacked = null;
function packedFiles() {
  if (cachedPacked) return cachedPacked;
  const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120_000,
  });
  cachedPacked = new Set(JSON.parse(out)[0].files.map((file) => file.path));
  return cachedPacked;
}

function jsBlocks(markdown) {
  return [...markdown.matchAll(/```js\n([\s\S]*?)```/g)].map((match) => match[1]);
}

// Pull each import statement: its source specifier and the names it takes.
function importsIn(code) {
  const found = [];
  for (const match of code.matchAll(/import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g)) {
    const [, clause, specifier] = match;
    const names = [];
    const braces = clause.match(/\{([^}]*)\}/);
    const head = clause.replace(/\{[^}]*\}/, '').replace(/,/g, ' ').trim();
    if (head) names.push('default');
    if (braces) {
      for (const part of braces[1].split(',')) {
        const name = part.trim().split(/\s+as\s+/)[0];
        if (name) names.push(name);
      }
    }
    found.push({ specifier, names });
  }
  return found;
}

function parses(code) {
  try {
    new globalThis.Bun.Transpiler({ loader: 'js' }).transformSync(code);
    return null;
  } catch (err) {
    return err.message;
  }
}

test('the guide is short enough to read in one pass', () => {
  const lines = guideText.split('\n').length;
  assert.ok(lines <= MAX_GUIDE_LINES, `guide has ${lines} lines; limit is ${MAX_GUIDE_LINES}`);
});

test('the guide is in the packed file list', () => {
  assert.ok(packedFiles().has(GUIDE), `npm pack does not ship ${GUIDE}`);
});

test('every js block in the guide parses', () => {
  const blocks = jsBlocks(guideText);
  assert.ok(blocks.length >= 4, 'guide should contain several js examples');
  blocks.forEach((code, index) => {
    const error = parses(code);
    assert.equal(error, null, `js block ${index + 1} does not parse: ${error}`);
  });
});

test('calibration: the parse check rejects broken js', () => {
  assert.notEqual(parses('const = ;'), null);
});

test('every named import in the guide exists in its package export', async () => {
  const checked = [];
  for (const code of jsBlocks(guideText)) {
    for (const { specifier, names } of importsIn(code)) {
      const file = exportFile(specifier);
      assert.ok(existsSync(file), `${specifier} resolves to missing file ${relative(ROOT, file)}`);
      const mod = await import(pathToFileURL(file).href);
      for (const name of names) {
        const exists = name === 'default' ? 'default' in mod : name in mod;
        assert.ok(exists, `import ${name} from '${specifier}' is not exported by ${relative(ROOT, file)}`);
        checked.push(`${specifier}:${name}`);
      }
    }
  }
  assert.ok(checked.length >= 8, `expected several imports in the guide, found ${checked.length}`);
});

test('every relative link in the guide resolves to a file that ships', () => {
  const shipped = packedFiles();
  const guideDir = dirname(resolve(ROOT, GUIDE));
  const links = [...guideText.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]);
  const relativeLinks = links.filter((link) => !/^(https?:|mailto:|#)/.test(link));
  assert.ok(relativeLinks.length >= 2, 'guide should link to the README and CHANGELOG');
  for (const link of relativeLinks) {
    const path = link.split('#')[0];
    const target = relative(ROOT, resolve(guideDir, path));
    assert.ok(existsSync(resolve(ROOT, target)), `link ${link} points at a missing file`);
    assert.ok(shipped.has(target), `link ${link} points at ${target}, which is not in the package`);
  }
});
