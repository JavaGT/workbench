// Declaration parity for the published package surfaces.
//
// Two independent checks:
//
// 1. Runtime → declaration export names. Every value exported at runtime must
//    have a matching declaration; a missing declaration is a public API hole.
//
// 2. Shape parity against the pre-generation baseline. `index.d.ts` and
//    `client.d.ts` used to be hand-written; `types/public/**` are now generated
//    from authored TypeScript. Until the remaining hand-written declarations are
//    migrated, this compares the current surface (resolving named re-exports)
//    against the saved baseline declaration-by-declaration. Any member or
//    signature drift is reported with the declaration name, so drift stays
//    visible instead of silently changing the public contract.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export const PAIRS = Object.freeze([
  { runtime: 'build/index.mjs', dts: 'index.d.ts' },
  { runtime: 'build/server.mjs', dts: 'src/server.d.ts' },
  { runtime: 'public/workbench-client.mjs', dts: 'client.d.ts' },
  { runtime: 'public/workbench-annotated-text-coords.mjs', dts: 'annotated-text-coords.d.ts' },
  { runtime: 'build/annotated-text-public.mjs', dts: 'annotated-text.d.ts' },
  { runtime: 'build/annotated-text-authoring-public.mjs', dts: 'annotated-text-authoring.d.ts' },
]);

// Temporary comparison to the hand-written declarations this slice replaces.
// Remove each entry when its surface is fully generated (B1's second slice).
export const LEGACY_COMPARISONS = Object.freeze([
  { current: 'index.d.ts', legacy: 'test/fixtures/legacy-declarations/index.d.ts' },
  { current: 'client.d.ts', legacy: 'test/fixtures/legacy-declarations/client.d.ts' },
]);

// Blank comments while preserving string literals (a URL like 'https://…'
// inside a type must not look like a comment) and physical line positions.
export function stripComments(source) {
  let out = '';
  let i = 0;
  let state = 'code';
  const n = source.length;
  while (i < n) {
    const c = source[i];
    const d = source[i + 1];
    if (state === 'code') {
      if (c === '/' && d === '/') { out += '  '; i += 2; state = 'line'; continue; }
      if (c === '/' && d === '*') { out += '  '; i += 2; state = 'block'; continue; }
      if (c === "'" || c === '"' || c === '`') { state = c; out += c; i += 1; continue; }
      out += c; i += 1; continue;
    }
    if (state === 'line') {
      if (c === '\n') { out += '\n'; state = 'code'; } else out += ' ';
      i += 1; continue;
    }
    if (state === 'block') {
      if (c === '*' && d === '/') { out += '  '; i += 2; state = 'code'; } else { out += c === '\n' ? '\n' : ' '; i += 1; }
      continue;
    }
    out += c;
    if (c === '\\') { out += d ?? ''; i += 2; continue; }
    if (c === state) state = 'code';
    i += 1;
  }
  return out;
}

// Names a .d.ts file exports: direct declarations, export lists (including
// `export type { … }`), `export default`, and relative `export * from`
// specifiers (returned for the caller to resolve transitively).
export function declaredDtsExports(source) {
  const code = stripComments(source);
  const names = new Set();
  const stars = [];
  const declarationPattern = /^\s*export\s+(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function|const|let|var|class|interface|type|namespace|(?:const\s+)?enum)\s+([A-Za-z_$][\w$]*)/gm;
  for (const match of code.matchAll(declarationPattern)) names.add(match[1]);
  if (/^\s*export\s+default\b/m.test(code)) names.add('default');
  for (const match of code.matchAll(/^\s*export\s+(?:type\s+)?\{([^}]*)\}/gm)) {
    for (const part of match[1].split(',')) {
      const token = part.trim();
      if (!token) continue;
      const aliased = token.match(/^([\w$]+)\s+as\s+([\w$]+)$/);
      if (aliased) names.add(aliased[2]);
      else if (/^[\w$]+$/.test(token)) names.add(token);
    }
  }
  for (const match of code.matchAll(/^\s*export\s+\*\s+from\s*['"]([^'"]+)['"]/gm)) stars.push(match[1]);
  return { names, stars };
}

export function findMissingExports(runtimeNames, declaredNames) {
  return [...runtimeNames].filter((name) => !declaredNames.has(name)).sort();
}

export async function runtimeExportNames(fileUrl) {
  return Object.keys(await import(fileUrl)).sort();
}

export async function checkDtsParity({ base = root, pairs = PAIRS, loadRuntime } = {}) {
  const failures = [];
  const read = (file) => readFileSync(join(base, file), 'utf8');
  const importRuntime = loadRuntime ?? ((runtime) => runtimeExportNames(pathToFileURL(join(base, runtime)).href));
  const results = [];

  for (const { runtime, dts } of pairs) {
    if (!existsSync(join(base, runtime))) {
      failures.push(`${runtime}: runtime module is missing`);
      continue;
    }
    if (!existsSync(join(base, dts))) {
      failures.push(`${dts}: declaration file is missing for runtime module ${runtime}`);
      continue;
    }
    let runtimeNames;
    try {
      runtimeNames = await importRuntime(runtime);
    } catch (error) {
      failures.push(`${runtime}: cannot load runtime module (${error.message})`);
      continue;
    }
    const parsed = declaredDtsExports(read(dts));
    const declared = new Set(parsed.names);

    const seen = new Set();
    const collectStars = (file, specifiers) => {
      for (const spec of specifiers) {
        const withoutExtension = spec.replace(/\.js$/, '');
        const target = normalize(join(dirname(file), withoutExtension.endsWith('.d') ? withoutExtension : `${withoutExtension}.d.ts`));
        if (!spec.startsWith('.') || seen.has(target) || !existsSync(join(base, target))) {
          failures.push(`${dts}: cannot resolve 'export * from ${JSON.stringify(spec)}'`);
          continue;
        }
        seen.add(target);
        const nested = declaredDtsExports(read(target));
        collectStars(target, nested.stars);
        for (const name of nested.names) declared.add(name);
      }
    };
    collectStars(dts, parsed.stars);

    const missing = findMissingExports(runtimeNames, declared);
    for (const name of missing) failures.push(`${runtime}: export '${name}' is missing from ${dts}`);
    results.push({ runtime, dts, runtimeExports: runtimeNames.length, declaredExports: declared.size, missing });
  }
  return { failures, results };
}

// Normalize a declaration to a formatting-independent shape token stream.
// Inline `import('./x.js').Name` references are reduced to `Name`; a named
// import of the same symbol describes the same shape.
export function normalizeShape(source) {
  let text = stripComments(source);
  text = text.replaceAll(/import\s*\(\s*(['"])[^'"]+\1\s*\)\s*\.\s*([A-Za-z_$][\w$]*)/g, '$2');
  text = text.replaceAll(/^\s*export\s+/gm, '');
  text = text.replaceAll(/^\s*declare\s+/gm, '');
  text = text.replaceAll(/\s+/g, ' ');
  text = text.replaceAll(/\s*([{}()[\]<>;,.:?=])\s*/g, '$1');
  text = text.replaceAll(/\s*\|+\s*/g, '|');
  text = text.replaceAll(/\s*&+\s*/g, '&');
  // Formatting-only differences between hand-written and emitted declarations:
  // a trailing member separator, a leading union bar, and trailing type-argument
  // commas describe the same shape.
  text = text.replaceAll(/([:(<,=])\|/g, '$1');
  text = text.replaceAll(/;([}>\])])/g, '$1');
  text = text.replaceAll(/,(>|\)|\]|})/g, '$1');
  return text.trim();
}

function resolveRelativeModule(fromDir, specifier, base = root) {
  if (!specifier.startsWith('.')) return null;
  const withoutExtension = specifier.replace(/\.js$/, '').replace(/\.ts$/, '');
  for (const candidate of [`${withoutExtension}.d.ts`, `${withoutExtension}.ts`, `${withoutExtension}/index.d.ts`]) {
    const target = normalize(join(fromDir, candidate));
    if (existsSync(join(base, target))) return target;
  }
  return null;
}

// Extract every declaration block and named re-export from a declaration file.
function parseDeclarations(file, base = root) {
  const source = readFileSync(join(base, file), 'utf8');
  const lines = source.split('\n');
  const code = stripComments(source).split('\n');
  const starts = [];
  const declarationPattern = /^\s*(export\s+)?(?:declare\s+)?(?:abstract\s+)?(?:interface|type|class|function|const|let|var|enum|namespace)\s+([A-Za-z_$][\w$]*)/;
  for (let index = 0; index < code.length; index += 1) {
    const match = code[index].match(declarationPattern);
    if (match) starts.push({ index, name: match[2], exported: Boolean(match[1]) });
    if (/^\s*export\s+(?:\*|\{)/.test(code[index]) && !/^\s*export\s+default\b/.test(code[index])) {
      // An export list is a declaration boundary; it carries no inline shape.
      starts.push({ index, name: '', exported: false });
    }
    if (/^\s*export\s+default\b/.test(code[index])) {
      // `export default function …` also matches the plain declaration pattern
      // as `function`, so replace that entry with the `default` export name.
      if (starts.length > 0 && starts[starts.length - 1].index === index) starts.pop();
      starts.push({ index, name: 'default', exported: true });
    }
  }
  const blocks = new Map();
  for (let position = 0; position < starts.length; position += 1) {
    const { index, name, exported } = starts[position];
    const end = position + 1 < starts.length ? starts[position + 1].index : lines.length;
    if (!exported) continue;
    const text = normalizeShape(lines.slice(index, end).join('\n'));
    if (text) blocks.set(name, `${blocks.get(name) ?? ''}${blocks.has(name) ? '\n' : ''}${text}`);
  }

  const reexports = [];
  for (let index = 0; index < code.length; index += 1) {
    const match = code[index].match(/^\s*export\s+(?:type\s+)?\{/);
    if (!match) continue;
    let end = index;
    while (end < code.length && !code[end].includes('}')) end += 1;
    const head = lines.slice(index, end + 1).join('\n');
    const specifier = head.match(/from\s*['"]([^'"]+)['"]/)?.[1];
    if (!specifier) { index = end; continue; }
    const names = head.replace(/^\s*export\s+(?:type\s+)?\{/, '').replace(/\}[\s\S]*$/, '');
    reexports.push({
      specifier,
      names: names.split(',').map((token) => token.trim()).filter(Boolean).map((token) => {
        const [imported, exported] = token.split(/\s+as\s+/);
        return { imported: imported.trim(), exported: (exported ?? imported).trim() };
      }),
    });
    index = end;
  }

  const stars = [];
  for (const line of code) {
    const match = line.match(/^\s*export\s+\*\s+from\s*['"]([^'"]+)['"]/);
    if (match) stars.push(match[1]);
  }
  return { file, blocks, reexports, stars };
}

// Build name → normalized shape for a declaration file, resolving relative
// named re-exports and star exports.
export function buildSurface(file, cache = new Map(), seen = new Set(), origin = dirname(file), base = root) {
  if (cache.has(file)) return cache.get(file);
  if (seen.has(file)) return new Map();
  seen.add(file);
  const parsed = parseDeclarations(file, base);
  const surface = new Map(parsed.blocks);
  for (const { specifier, names } of parsed.reexports) {
    const target = resolveRelativeModule(origin, specifier, base);
    if (!target) continue;
    const targetSurface = buildSurface(target, cache, seen, dirname(target), base);
    for (const { imported, exported } of names) {
      if (targetSurface.has(imported)) surface.set(exported, targetSurface.get(imported));
    }
  }
  for (const specifier of parsed.stars) {
    const target = resolveRelativeModule(origin, specifier, base);
    if (!target) continue;
    for (const [name, shape] of buildSurface(target, cache, seen, dirname(target), base)) {
      if (!surface.has(name)) surface.set(name, shape);
    }
  }
  cache.set(file, surface);
  return surface;
}

function firstDifference(left, right) {
  const a = left.split(/([{};,])/);
  const b = right.split(/([{};,])/);
  const limit = Math.min(a.length, b.length);
  for (let index = 0; index < limit; index += 1) {
    if (a[index] !== b[index]) {
      return `expected ${JSON.stringify(a.slice(Math.max(0, index - 3), index + 4).join(''))} but found ${JSON.stringify(b.slice(Math.max(0, index - 3), index + 4).join(''))}`;
    }
  }
  return `expected ${JSON.stringify(left.slice(0, 160))} but found ${JSON.stringify(right.slice(0, 160))}`;
}

export function checkDeclarationShapes({ comparisons = LEGACY_COMPARISONS, base = root } = {}) {
  const failures = [];
  const results = [];
  for (const { current, legacy } of comparisons) {
    if (!existsSync(join(base, current))) {
      failures.push(`${current}: current declaration is missing`);
      continue;
    }
    if (!existsSync(join(base, legacy))) {
      failures.push(`${legacy}: legacy baseline declaration is missing`);
      continue;
    }
    const currentSurface = buildSurface(current, new Map(), new Set(), dirname(current), base);
    // The legacy baseline lived at the package root; resolve its relative
    // imports from there rather than from the fixture directory.
    const legacySurface = buildSurface(legacy, new Map(), new Set(), '.', base);
    let compared = 0;
    for (const name of [...legacySurface.keys()].sort()) {
      if (!currentSurface.has(name)) {
        failures.push(`${current}: export '${name}' disappeared relative to ${legacy}`);
        continue;
      }
      compared += 1;
      const expected = legacySurface.get(name);
      const actual = currentSurface.get(name);
      if (expected !== actual) {
        failures.push(`${current}: shape drift in '${name}' — ${firstDifference(expected, actual)}`);
      }
    }
    for (const name of [...currentSurface.keys()].sort()) {
      if (!legacySurface.has(name)) failures.push(`${current}: new export '${name}' is not in ${legacy}`);
    }
    results.push({ current, legacy, compared });
  }
  return { failures, results };
}

const invokedAsMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedAsMain) {
  const runtime = await checkDtsParity();
  const shapes = checkDeclarationShapes();
  const failures = [...runtime.failures, ...shapes.failures];
  if (failures.length > 0) {
    console.error(`dts-parity: FAIL (${failures.length} violation(s))`);
    for (const failure of failures) console.error(`  ${failure}`);
    process.exit(1);
  }
  const checked = runtime.results.reduce((sum, entry) => sum + entry.runtimeExports, 0);
  const compared = shapes.results.reduce((sum, entry) => sum + entry.compared, 0);
  console.log(
    `dts-parity: ok (${runtime.results.length} surfaces, ${checked} runtime exports, 0 missing; `
    + `${compared} declarations shape-matched against the legacy baseline)`,
  );
}
