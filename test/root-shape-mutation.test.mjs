import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { checkRootShape } from '../scripts/check-root-shape.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function fixture() {
  const base = mkdtempSync(join(tmpdir(), 'workbench-root-shape-'));
  cpSync(join(root, 'types'), join(base, 'types'), { recursive: true });
  mkdirSync(join(base, 'src'));
  mkdirSync(join(base, 'scripts', 'shape-baselines'), { recursive: true });
  cpSync(join(root, 'src', 'server.d.ts'), join(base, 'src', 'server.d.ts'));
  cpSync(join(root, 'scripts', 'shape-baselines', 'index.d.ts'), join(base, 'scripts', 'shape-baselines', 'index.d.ts'));
  for (const file of readdirSync(root)) {
    if (file.endsWith('.d.ts')) cpSync(join(root, file), join(base, file));
  }
  return base;
}

function mutateAndCheck(base, file, line, fragment) {
  const path = join(base, file);
  const original = readFileSync(path, 'utf8');
  const lines = original.split('\n');
  const target = lines.findIndex((candidate) => candidate.includes(line));
  assert.notEqual(target, -1, `mutation target not found in ${file}: ${line}`);
  try {
    lines.splice(target, 1);
    writeFileSync(path, `${lines.join('\n')}\n`);
    const result = checkRootShape({ base });
    assert.ok(result.failures.length > 0, `removing '${line}' must fail the root shape gate`);
    assert.ok(
      result.failures.some((failure) => failure.includes(fragment)),
      `expected failure about '${fragment}', got: ${result.failures.join('; ')}`,
    );
  } finally {
    writeFileSync(path, original);
  }
  assert.deepEqual(checkRootShape({ base }).failures, [], `fixture must be clean after restoring ${file}`);
}

test('root shape gate detects removal of WorkbenchApp.listen(port, callback) overload', () => {
  const base = fixture();
  try {
    mutateAndCheck(
      base,
      'types/public/root-app-contracts.d.ts',
      'listen(port: number, callback?: () => void): this;',
      'listen(port:number,callback?:()=>void):this',
    );
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('root shape gate detects removal of BunWebSocketLike.getBufferedAmount', () => {
  const base = fixture();
  try {
    mutateAndCheck(
      base,
      'types/public/server-transport-contracts.d.ts',
      'getBufferedAmount?(): number;',
      'getBufferedAmount',
    );
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
