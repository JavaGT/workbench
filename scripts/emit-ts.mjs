// Emit runtime .mjs modules from typed src/**/*.ts sources into build/.
// Note: esbuild strips comments and normalizes quotes in emitted files,
// so tests must never assert on comment text in build/ or public/ leaves.
// Types are stripped with esbuild's TypeScript transform (already a
// devDependency), so this emitter runs on Bun — the only supported
// runtime — with no Node-only APIs. The published package ships plain
// .mjs while .ts remains the editable source of truth.
// build/ is kept an exact image of the .ts tree WITHOUT a full wipe first:
// stale files (no matching .ts) are deleted and only changed files are
// rewritten, so a concurrent process importing from build/ (e.g. the node
// test suite) never sees a missing module during the emit.
//
// The blockless browser leaves under public/ are emitted from the same src/
// sources (issue #316): the browser port of the continuous family and its
// structural-endpoint grammar are generated, not hand-copied, so the client
// automatically inherits reducer/projection speedups. Relative `.ts` imports
// are rewritten to their public `./workbench-*.mjs` browser paths.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync, transformSync } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcRoot = join(root, 'src');
const buildRoot = join(root, 'build');
const publicRoot = join(root, 'public');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (
      name.endsWith('.ts')
      && !name.endsWith('.d.ts')
      && !name.endsWith('.d.mts')
    ) out.push(path);
  }
  return out;
}

// Rewrite every relative `.ts` module specifier (static import/export and
// dynamic import) through `mapSpecifier`. `spec` is the path without `.ts`.
function rewriteImports(source, mapSpecifier) {
  return source.replaceAll(
    /(\bfrom\s*|\bimport\s*\(?\s*)(['"])(\.\.?\/[^'"]+)\.ts\2/g,
    (_match, lead, quote, spec) => `${lead}${quote}${mapSpecifier(spec)}${quote}`,
  );
}

function stripTypes(source) {
  return transformSync(source, {
    loader: 'ts',
    // No `format`: esbuild's default preserves the source's inline
    // `export function`/`export const` declarations. `format: 'esm'`
    // would normalize them into a bottom export list, breaking the
    // structural source assertions in the test suite for no gain.
    // esnext: transform syntax only (drop types), never lower JS features,
    // so emitted code stays the author's JS on a modern Bun runtime.
    target: 'esnext',
    logLevel: 'silent',
  }).code;
}

function toRuntime(source, mapSpecifier = (spec) => `${spec}.mjs`) {
  const stripped = stripTypes(source);
  // Esbuild output can carry trailing whitespace on lines where type-only
  // constructs were removed (git's --check flags them). The src tree has no
  // trailing whitespace, so trimming every line is semantically safe — no
  // template-literal content changes.
  return rewriteImports(stripped.replaceAll(/[ \t]+$/gm, ''), mapSpecifier);
}

// Browser leaves emitted from src/. `annotated-text.ts` and
// `annotated-text-family.ts` resolve to the served `./workbench-*.mjs` URLs.
function browserSpecifier(spec) {
  return `./workbench-${spec.split('/').pop()}.mjs`;
}

// Extract a top-level `export function <name>(...) { ... }` declaration from a
// module source, brace-matched while ignoring braces inside strings, template
// literals, and comments.
function extractExportedFunction(source, name) {
  // Esbuild may drop the inline `export` keyword (export lists are kept),
  // so match the declaration with or without it.
  const needle = `function ${name}(`;
  let start = -1;
  for (let at = source.indexOf(needle); at !== -1; at = source.indexOf(needle, at + 1)) {
    const lineStart = source.lastIndexOf('\n', at) + 1;
    const prefix = source.slice(lineStart, at);
    if (prefix === '' || prefix === 'export ') { start = lineStart; break; }
  }
  if (start === -1) throw new Error(`emit-ts: ${name} is not exported by source`);
  let depth = 0;
  let mode = 'code';
  let index = start;
  for (; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (mode === 'code') {
      if (char === "'") mode = 'single';
      else if (char === '"') mode = 'double';
      else if (char === '`') mode = 'template';
      else if (char === '/' && next === '/') { mode = 'line'; index += 1; }
      else if (char === '/' && next === '*') { mode = 'block'; index += 1; }
      else if (char === '{') depth += 1;
      else if (char === '}') {
        depth -= 1;
        if (depth === 0) return source.slice(start, index + 1);
      }
    } else if (mode === 'single' || mode === 'double') {
      if (char === '\\') index += 1;
      else if ((mode === 'single' && char === "'") || (mode === 'double' && char === '"')) mode = 'code';
    } else if (mode === 'template') {
      if (char === '\\') index += 1;
      else if (char === '`') mode = 'code';
    } else if (mode === 'line') {
      if (char === '\n') mode = 'code';
    } else if (mode === 'block' && char === '*' && next === '/') {
      mode = 'code';
      index += 1;
    }
  }
  throw new Error(`emit-ts: unbalanced braces in ${name}`);
}

// The browser has exactly one served annotated-text dependency
// (`./workbench-annotated-text.mjs`, from build/annotated-text.mjs). The
// structural-endpoint validator lives in `annotated-text-family.ts` server
// side, so it is derived from that source and inlined here rather than
// introducing a second served module that the framework's SDK route does not
// expose. Deriving it (rather than hand-copying) keeps the browser bound to the
// single server-side grammar.
function structuralEndpointValidator() {
  const familySource = stripTypes(
    readFileSync(join(srcRoot, 'annotated-text-family.ts'), 'utf8'),
  ).replaceAll(/[ \t]+$/gm, '');
  const body = extractExportedFunction(familySource, 'assertStructuralEndpoint')
    .replace(/^export\s+/, '');
  return `
// Generated from src/annotated-text-family.ts (browser inlining — see
// scripts/emit-ts.mjs). Keeps the browser module on the single served
// annotated-text dependency.
${body}
`;
}

// The browser surface applies an absolute splice by composing the pure
// operation builders from the continuous source. Kept generated (not a second
// hand-maintained module) so the client's `applyOffsetTextEdit` follows the
// emitted continuous implementation.
const CONTINUOUS_BROWSER_ADAPTER = `
// Browser session adapter (generated by scripts/emit-ts.mjs). The continuous
// source exposes pure operation builders; the browser applies a splice by
// composing an optional delete and an optional insert.
let offsetEditActor = 0;
function nextOffsetEditActor() {
  offsetEditActor += 1;
  return offsetEditActor.toString(16).padStart(32, '0');
}
export function applyOffsetTextEdit(family, from, to, text) {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to < from) {
    throw new Error('annotated text continuous: applyOffsetTextEdit requires a forward [from, to) interval');
  }
  let next = family;
  if (from < to) {
    next = applyTextOperation(next, textOperationForOffsetEdit(
      next, { kind: 'text.delete', from: { offset: from }, to: { offset: to } },
      nextOffsetEditActor(), textFamilyMaxLamport(next) + 1,
    ));
  }
  if (typeof text === 'string' && text.length > 0) {
    next = applyTextOperation(next, textOperationForOffsetEdit(
      next, { kind: 'text.insert', at: { offset: from, affinity: 'right' }, text },
      nextOffsetEditActor(), textFamilyMaxLamport(next) + 1,
    ));
  }
  return next;
}
`;

const FAMILY_VALUE_IMPORT = /import\s*\{[^}]*\}\s*from\s*(['"])\.\/annotated-text-family\.ts\1\s*;?\n?/;

const publicTargets = [
  {
    source: 'entity/annotated-text-lost-anchor.ts',
    target: 'workbench-annotated-text-lost-anchor.mjs',
  },
  {
    source: 'annotated-text-continuous.ts',
    target: 'workbench-annotated-text-continuous.mjs',
    // Drop the family value import; its endpoint validator is inlined below so
    // the browser needs only the served annotated-text module.
    transformSource: (source) => source.replace(FAMILY_VALUE_IMPORT, ''),
    inlineStructuralEndpoint: true,
    adapter: CONTINUOUS_BROWSER_ADAPTER,
  },
];

// The replay grammar is authored once in src/ and embedded in the hand-maintained
// client core as a generated zero-import block. Keeping the fragment in the
// emitter's exact-image plan makes stale or hand-edited copies fail freshness.
const CLIENT_GRAMMAR_TARGET = Object.freeze({
  source: 'replay-decision.ts',
  target: 'workbench-client-core.mjs',
  begin: '// --- BEGIN GENERATED from src/replay-decision.ts (generated by scripts/emit-ts.mjs; zero-import) ---',
  end: '// --- END GENERATED from src/replay-decision.ts ---',
});

function generatedClientGrammar() {
  const grammar = toRuntime(
    readFileSync(join(srcRoot, CLIENT_GRAMMAR_TARGET.source), 'utf8'),
  ).trimEnd();
  const targetPath = join(publicRoot, CLIENT_GRAMMAR_TARGET.target);
  const target = readFileSync(targetPath, 'utf8');
  const beginAt = target.indexOf(CLIENT_GRAMMAR_TARGET.begin);
  const endAt = target.indexOf(CLIENT_GRAMMAR_TARGET.end, beginAt + CLIENT_GRAMMAR_TARGET.begin.length);
  if (beginAt === -1 || endAt === -1) {
    throw new Error(`emit-ts: ${CLIENT_GRAMMAR_TARGET.target} is missing its generated replay-grammar markers`);
  }
  if (
    target.indexOf(CLIENT_GRAMMAR_TARGET.begin, beginAt + 1) !== -1
    || target.indexOf(CLIENT_GRAMMAR_TARGET.end, endAt + 1) !== -1
  ) {
    throw new Error(`emit-ts: ${CLIENT_GRAMMAR_TARGET.target} has duplicate generated replay-grammar markers`);
  }
  return target.slice(0, beginAt)
    + `${CLIENT_GRAMMAR_TARGET.begin}\n${grammar}\n${CLIENT_GRAMMAR_TARGET.end}`
    + target.slice(endAt + CLIENT_GRAMMAR_TARGET.end.length);
}

// Pre-bundled browser ESM vendor leaves (consumed by public/workbench-*.mjs so
// Workbench consumers never need to install or run a bundler).
const browserVendorTargets = [
  {
    target: 'workbench-client-vendor-idb.mjs',
    entrySource: "export { openDB } from 'idb';\n",
  },
  {
    target: 'workbench-client-vendor-msgpackr.mjs',
    entrySource: "export { Unpackr } from 'msgpackr/unpack';\n",
  },
  {
    target: 'workbench-client-vendor-xstate.mjs',
    entrySource: "export { createActor, createMachine } from 'xstate';\n",
  },
];

function bundleBrowserVendor(entrySource) {
  const result = buildSync({
    stdin: { contents: entrySource, resolveDir: root, loader: 'js' },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2024',
    minify: true,
    treeShaking: true,
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const code = result.outputFiles[0].text.replace(/\n+$/, '\n');
  return `// Generated by scripts/emit-ts.mjs — pre-bundled browser ESM (do not hand-edit).\n${code}`;
}

// The exact image this script produces, relative to build/ and public/
// respectively. Exported so `test/emit-ts-fresh.test.mjs` asserts freshness
// against the emit's own logic instead of re-implementing it.
export function emitPlan() {
  const sources = walk(srcRoot);
  const expected = new Map(sources.map((tsPath) => [
    relative(srcRoot, tsPath).replace(/\.ts$/, '.mjs'),
    toRuntime(readFileSync(tsPath, 'utf8')),
  ]));

  const expectedPublic = new Map([
    [CLIENT_GRAMMAR_TARGET.target, generatedClientGrammar()],
    ...publicTargets.map(({
      source, target, transformSource, inlineStructuralEndpoint, adapter,
    }) => {
      const raw = readFileSync(join(srcRoot, source), 'utf8');
      const prepared = transformSource ? transformSource(raw) : raw;
      const emitted = toRuntime(prepared, browserSpecifier).replace(/\n+$/, '\n');
      const generated = `${inlineStructuralEndpoint ? structuralEndpointValidator() : ''}${adapter ?? ''}`;
      return [target, `${emitted}${generated}`];
    }),
    ...browserVendorTargets.map(({ target, entrySource }) => [
      target,
      bundleBrowserVendor(entrySource),
    ]),
  ]);

  return { expected, expectedPublic };
}

function emittedFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) emittedFiles(path, out);
    else if (name.endsWith('.mjs')) out.push(relative(buildRoot, path).replaceAll('\\', '/'));
  }
  return out;
}

// Fail closed without writing. The canonical test and pre-push paths run this
// before emit so stale committed output cannot be silently repaired.
export function checkEmissions() {
  const { expected, expectedPublic } = emitPlan();
  const failures = [];
  const built = emittedFiles(buildRoot);
  const builtSet = new Set(built);
  for (const rel of expected.keys()) {
    if (!builtSet.has(rel)) failures.push(`build/${rel}: missing emitted module`);
    else if (readFileSync(join(buildRoot, rel), 'utf8') !== expected.get(rel)) {
      failures.push(`build/${rel}: stale emitted module`);
    }
  }
  for (const rel of built) {
    if (!expected.has(rel)) failures.push(`build/${rel}: emitted module has no authored source`);
  }
  for (const [rel, want] of expectedPublic) {
    const path = join(publicRoot, rel);
    if (!existsSync(path)) failures.push(`public/${rel}: missing generated module`);
    else if (readFileSync(path, 'utf8') !== want) failures.push(`public/${rel}: stale generated module`);
  }
  return { failures, buildFiles: expected.size, publicFiles: expectedPublic.size };
}

// Delete anything in build/ that has no matching .ts source (exact image),
// pruning directories emptied by the sweep.
function sweepStale(dir, expected) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      sweepStale(path, expected);
      if (readdirSync(path).length === 0) rmSync(path, { recursive: true, force: true });
    } else if (!expected.has(relative(buildRoot, path))) {
      rmSync(path);
    }
  }
}

export function emit() {
  const { expected, expectedPublic } = emitPlan();
  if (existsSync(buildRoot)) {
    sweepStale(buildRoot, expected);
  } else {
    mkdirSync(buildRoot, { recursive: true });
  }

  let written = 0;
  const writeIfChanged = (path, emitted) => {
    if (existsSync(path) && readFileSync(path, 'utf8') === emitted) return;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, emitted);
    written += 1;
    if (process.env.WORKBENCH_EMIT_VERBOSE === '1') {
      console.log(`emit ${relative(root, path)}`);
    }
  };

  for (const [rel, emitted] of expected) {
    writeIfChanged(join(buildRoot, rel), emitted);
  }
  for (const [rel, emitted] of expectedPublic) {
    writeIfChanged(join(publicRoot, rel), emitted);
  }
  return written;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const result = checkEmissions();
    if (result.failures.length > 0) {
      console.error(`emit-ts: FAIL (${result.failures.length} stale or missing emission(s))`);
      for (const failure of result.failures) console.error(`  ${failure}`);
      process.exit(1);
    }
    console.log(`emit-ts: fresh (${result.buildFiles} build modules, ${result.publicFiles} generated public modules)`);
  } else {
    const written = emit();
    if (process.argv.includes('--print')) {
      console.log(`emitted ${written} module(s)`);
    }
  }
}
