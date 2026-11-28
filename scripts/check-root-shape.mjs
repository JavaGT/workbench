// Shape-fidelity gate for the generated root `workbench` declaration.
//
// The root index.d.ts is a thin re-export of src/public/workbench-entry.ts.
// This gate compares every exported declaration with the saved pre-generation
// root surface. Six declarations are deliberately strengthened (public `any`
// replaced with real types); for those it compares every legacy member/input
// after normalizing only the intentional substitutions, and additionally
// requires the strengthened additions. A public `any` anywhere in the
// generated surface is rejected.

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

// Only the intentional `any` -> typed substitutions are normalized away.
// Every other character (and therefore every member or input) must match.
function normalizeStrengthened(name, shape) {
  if (name === 'FetchAdapterRequest') return shape.replaceAll('...args:unknown[]', '...args:any[]');
  if (name === 'FetchHandler') return shape.replace('server?:FetchHandlerServer|null', 'server?:any');
  if (name === 'FetchHandlerOptions') {
    return shape.replace('server?:FetchHandlerServer|null', 'server?:{requestIP?(request:Request):{address?:string}|null|undefined}|null');
  }
  if (name === 'BunServerHandlersOptions') {
    return shape
      .replace('(name:string)=>LiveDeliveryEntity|undefined|null', '(name:string)=>any')
      .replace('(entity:LiveDeliveryEntity,verb:string,row:Record<string,unknown>,principal:Principal)', '(entity:any,verb:string,row:any,principal:Principal)');
  }
  if (name === 'WorkbenchApp') {
    return shape.replace('RegisteredAction<unknown,RegisteredProjection>', 'RegisteredAction<any,RegisteredProjection>');
  }
  return shape;
}

// Additions to strengthened shapes that must stay present. Removal of either
// one is a public degradation even though the legacy baseline did not have it.
const REQUIRED_ADDITIONS = Object.freeze({
  BunWebSocketLike: ['getBufferedAmount?():number'],
  FetchAdapterRequest: ['readonly readableEnded:boolean', 'pause():FetchAdapterRequest', 'resume():FetchAdapterRequest', 'destroy(error?:Error):FetchAdapterRequest'],
});

// Split a normalized interface/type shape into top-level members. A type alias
// such as FetchHandler is a single member.
function members(shape) {
  const open = shape.indexOf('{');
  const close = shape.lastIndexOf('}');
  const body = open >= 0 && close > open ? shape.slice(open + 1, close) : shape;
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index];
    if ('{[<('.includes(char)) depth += 1;
    else if ('}]>)'.includes(char)) depth -= 1;
    else if (char === ';' && depth <= 1) {
      const part = body.slice(start, index).trim();
      if (part) parts.push(part);
      start = index + 1;
    }
  }
  const tail = body.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function generatedPublicDeclarations(base) {
  const files = [
    'index.d.ts',
    'types/public/workbench-entry.d.ts',
    'types/public/root-contracts.d.ts',
    'types/public/root-field-contracts.d.ts',
    'types/public/root-app-contracts.d.ts',
    'types/public/server-transport-contracts.d.ts',
  ];
  const publicDir = join(base, 'types/public');
  if (existsSync(publicDir)) {
    for (const file of readdirSync(publicDir)) {
      if (/^root-parity-\d+\.d\.ts$/.test(file)) files.push(`types/public/${file}`);
    }
  }
  return files;
}

export function checkRootShape({ base = root } = {}) {
  const failures = [];
  if (!existsSync(join(base, current)) || !existsSync(join(base, baseline))) {
    return { failures: [`${current} or ${baseline} is missing`], compared: 0 };
  }
  const actual = buildSurface(current, new Map(), new Set(), '.', base);
  const expected = buildSurface(baseline, new Map(), new Set(), '.', base);
  let compared = 0;
  let strengthenedMembers = 0;
  for (const name of [...expected.keys()].sort()) {
    if (!actual.has(name)) {
      failures.push(`${current}: export '${name}' disappeared relative to ${baseline}`);
      continue;
    }
    if (STRENGTHENED.includes(name)) {
      const legacy = normalizeStrengthened(name, expected.get(name));
      const generated = normalizeStrengthened(name, actual.get(name));
      for (const member of members(legacy)) {
        strengthenedMembers += 1;
        if (!generated.includes(member)) failures.push(`${current}: ${name} lost legacy member '${member}'`);
      }
      for (const addition of REQUIRED_ADDITIONS[name] ?? []) {
        strengthenedMembers += 1;
        if (!generated.includes(addition)) failures.push(`${current}: ${name} lost required member '${addition}'`);
      }
      continue;
    }
    compared += 1;
    if (actual.get(name) !== expected.get(name)) failures.push(`${current}: shape drift in '${name}'`);
  }
  for (const name of [...actual.keys()].sort()) {
    if (!expected.has(name)) failures.push(`${current}: new export '${name}' is not in ${baseline}`);
  }

  // All generated public declarations must be free of `any`, including the
  // strengthened shapes that are excluded from exact comparison above.
  let publicSource = '';
  for (const file of generatedPublicDeclarations(base)) {
    const path = join(base, file);
    if (!existsSync(path)) {
      failures.push(`${file}: generated public declaration is missing`);
      continue;
    }
    publicSource += `${readFileSync(path, 'utf8')}\n`;
  }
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
    { label: 'WorkbenchApp.listen overloads', pattern: /listen\(port:\s*number,\s*callback\?:\s*\(\s*\)\s*=>\s*void\):\s*this/ },
    { label: 'BunWebSocketLike.getBufferedAmount', pattern: /getBufferedAmount\?\(\):\s*number/ },
  ];
  for (const { label, pattern } of required) {
    if (!pattern.test(publicCode)) failures.push(`root surface lost ${label}`);
  }
  return { failures, compared, strengthened: STRENGTHENED.length, strengthenedMembers };
}

const invokedAsMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedAsMain) {
  const { failures, compared, strengthened, strengthenedMembers } = checkRootShape();
  if (failures.length > 0) {
    console.error(`check-root-shape: FAIL (${failures.length} violation(s))`);
    for (const failure of failures) console.error(`  ${failure}`);
    process.exit(1);
  }
  console.log(`check-root-shape: ok (${compared} exact legacy shapes, ${strengthened} strengthened surfaces with ${strengthenedMembers} checked members, no public any)`);
}
