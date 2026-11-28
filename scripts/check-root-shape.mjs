// Shape-fidelity gate for the generated root `workbench` declaration.
//
// The root index.d.ts is a thin re-export of src/public/workbench-entry.ts.
// This gate compares every exported declaration with the saved pre-generation
// root surface, then enforces that the generated public declarations contain
// no `any`. A small allowlist covers shapes deliberately strengthened during
// generation (typed Fetch/Bun request and server slots, typed app actions).

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSurface, stripComments } from './check-dts-parity.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const current = 'index.d.ts';
const baseline = 'scripts/shape-baselines/index.d.ts';

// Stronger-than-legacy shapes: same names and inputs, but no public `any`.
const STRENGTHENED = Object.freeze([
  'BunServerHandlersOptions',
  'BunWebSocketLike',
  'FetchAdapterRequest',
  'FetchHandler',
  'FetchHandlerOptions',
  'WorkbenchApp',
]);

function generatedPublicDeclarations() {
  const files = [
    'index.d.ts',
    'types/public/workbench-entry.d.ts',
    'types/public/root-contracts.d.ts',
    'types/public/root-field-contracts.d.ts',
    'types/public/root-app-contracts.d.ts',
    'types/public/server-transport-contracts.d.ts',
  ];
  const publicDir = join(root, 'types/public');
  if (existsSync(publicDir)) {
    for (const file of readdirSync(publicDir)) {
      if (/^root-parity-\d+\.d\.ts$/.test(file)) files.push(`types/public/${file}`);
    }
  }
  return files;
}

export function checkRootShape() {
  const failures = [];
  if (!existsSync(join(root, current)) || !existsSync(join(root, baseline))) {
    return { failures: [`${current} or ${baseline} is missing`], compared: 0 };
  }
  const actual = buildSurface(current, new Map(), new Set(), '.', root);
  const expected = buildSurface(baseline, new Map(), new Set(), '.', root);
  let compared = 0;
  for (const name of [...expected.keys()].sort()) {
    if (!actual.has(name)) {
      failures.push(`${current}: export '${name}' disappeared relative to ${baseline}`);
      continue;
    }
    if (STRENGTHENED.includes(name)) continue;
    compared += 1;
    if (actual.get(name) !== expected.get(name)) failures.push(`${current}: shape drift in '${name}'`);
  }
  for (const name of [...actual.keys()].sort()) {
    if (!expected.has(name)) failures.push(`${current}: new export '${name}' is not in ${baseline}`);
  }

  // All generated public declarations must be free of `any`, including the
  // strengthened shapes that are excluded from exact comparison above.
  let publicSource = '';
  for (const file of generatedPublicDeclarations()) publicSource += `${readFileSync(file, 'utf8')}\n`;
  const publicCode = stripComments(publicSource);
  if (/\bany\b/.test(publicCode)) failures.push('generated public declarations contain a public `any`');
  const forbidden = [
    { label: '`server?: any`', pattern: /server\s*\?\s*:\s*any\b/ },
    { label: 'listener `any[]`', pattern: /\b(?:listener|args)\s*:\s*(?:\.\.\.)?\s*any\s*\[\s*\]/ },
  ];
  for (const { label, pattern } of forbidden) {
    if (pattern.test(publicCode)) failures.push(`root surface still contains ${label}`);
  }
  const required = [
    { label: 'typed Fetch server', pattern: /server\s*\?\s*:\s*FetchHandlerServer/ },
    { label: 'typed listener args', pattern: /listener\s*:\s*\(\s*\.\.\.args\s*:\s*unknown\s*\[\s*\]\s*\)\s*=>\s*void/ },
  ];
  for (const { label, pattern } of required) {
    if (!pattern.test(publicCode)) failures.push(`root surface lost ${label}`);
  }
  return { failures, compared, strengthened: STRENGTHENED.length };
}

const invokedAsMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedAsMain) {
  const { failures, compared, strengthened } = checkRootShape();
  if (failures.length > 0) {
    console.error(`check-root-shape: FAIL (${failures.length} violation(s))`);
    for (const failure of failures) console.error(`  ${failure}`);
    process.exit(1);
  }
  console.log(`check-root-shape: ok (${compared} exact legacy shapes, ${strengthened} strengthened shapes, no public any)`);
}
