// Shape-fidelity gate for the generated annotated-text declaration surfaces.
//
// The three subpath declarations are thin generated re-exports of authored
// TypeScript entries. This gate compares every exported declaration against the
// saved pre-generation baseline and rejects any `any` leaking into the
// generated public declarations. It complements `check:dts-parity`, which only
// checks runtime export names for these entrypoints.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSurface, stripComments } from './check-dts-parity.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const SURFACES = Object.freeze([
  { current: 'annotated-text.d.ts', legacy: 'test/fixtures/legacy-declarations/annotated-text.d.ts' },
  { current: 'annotated-text-coords.d.ts', legacy: 'test/fixtures/legacy-declarations/annotated-text-coords.d.ts' },
  { current: 'annotated-text-authoring.d.ts', legacy: 'test/fixtures/legacy-declarations/annotated-text-authoring.d.ts' },
]);

// Generated public declarations for these entries (plus the authored contract
// modules they re-export from). None may contain a bare `any`.
const PUBLIC_DECLARATIONS = Object.freeze([
  'annotated-text.d.ts',
  'annotated-text-coords.d.ts',
  'annotated-text-authoring.d.ts',
  'types/public/annotated-text-entry.d.ts',
  'types/public/annotated-text-coords-entry.d.ts',
  'types/public/annotated-text-authoring-entry.d.ts',
  'types/public/annotated-text-contracts.d.ts',
  'types/public/annotated-text-field-contracts.d.ts',
  'types/public/client-annotated-text.d.ts',
]);

export function checkAnnotatedShape() {
  const failures = [];
  let compared = 0;
  for (const { current, legacy } of SURFACES) {
    if (!existsSync(join(root, current)) || !existsSync(join(root, legacy))) {
      failures.push(`${current} or ${legacy} is missing`);
      continue;
    }
    // The legacy fixtures were originally package-root declarations, so both
    // surfaces resolve their relative imports from the package root.
    const actual = buildSurface(current, new Map(), new Set(), '.', root);
    const expected = buildSurface(legacy, new Map(), new Set(), '.', root);
    for (const name of [...expected.keys()].sort()) {
      if (!actual.has(name)) {
        failures.push(`${current}: export '${name}' disappeared relative to ${legacy}`);
        continue;
      }
      compared += 1;
      if (actual.get(name) !== expected.get(name)) failures.push(`${current}: shape drift in '${name}'`);
    }
    for (const name of [...actual.keys()].sort()) {
      if (!expected.has(name)) failures.push(`${current}: new export '${name}' is not in ${legacy}`);
    }
  }

  let source = '';
  for (const file of PUBLIC_DECLARATIONS) {
    if (!existsSync(join(root, file))) {
      failures.push(`${file}: generated public declaration is missing`);
      continue;
    }
    source += `${readFileSync(join(root, file), 'utf8')}\n`;
  }
  const forbidden = /\bany\b/;
  if (forbidden.test(stripComments(source))) failures.push('generated annotated-text declarations contain a public `any`');
  return { failures, compared };
}

const invokedAsMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedAsMain) {
  const { failures, compared } = checkAnnotatedShape();
  if (failures.length > 0) {
    console.error(`check-annotated-shape: FAIL (${failures.length} violation(s))`);
    for (const failure of failures) console.error(`  ${failure}`);
    process.exit(1);
  }
  console.log(`check-annotated-shape: ok (${compared} declarations match the legacy baseline, no public any)`);
}
