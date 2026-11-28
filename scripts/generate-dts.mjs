// Emit the published TypeScript declarations from authored source modules.
//
// The public contract is authored in `src/public/**/*.ts` (real TypeScript,
// typechecked with the rest of `src/`) and emitted here into `types/` as the
// `.d.ts` the package ships. This replaces the old direction where source
// imported its own contract back out of a hand-written root `index.d.ts`.
//
// Usage:
//   node scripts/generate-dts.mjs           # write types/
//   node scripts/generate-dts.mjs --check   # fail if types/ is stale
//
// The emit uses the repository's existing TypeScript compiler (the `typescript`
// devDependency); no extra dependency is added.

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outRoot = join(root, 'types');

// Entry modules that are part of the published declaration surface. TypeScript
// follows their imports and emits a declaration for each reached authored module.
export const DECLARATION_ENTRIES = Object.freeze([
  'src/public/workbench-options.ts',
  'src/public/client.ts',
]);

// Generated declarations that belong at the package root (the package `types`
// entry points). Their relative imports are re-pointed at `types/public/`.
const ROOT_OUTPUTS = Object.freeze([
  { source: 'public/client.d.ts', target: 'client.d.ts' },
]);

const tsc = join(root, 'node_modules', '.bin', 'tsc');
if (!existsSync(tsc)) {
  console.error('generate-dts: TypeScript is not installed; run `pnpm install` first');
  process.exit(1);
}

// Declaration emit retains `.ts` relative specifiers in this TypeScript version.
// Published declarations must point at `.js` so consumers resolve the emitted
// declaration file.
function toDeclaration(source) {
  return source
    .replaceAll(/\bfrom(\s*)(['"])(\.\.?\/[^'"]+)\.ts\2/g, 'from$1$2$3.js$2')
    .replaceAll(/\bimport(\s*\(\s*)(['"])(\.\.?\/[^'"]+)\.ts\2(\s*\))/g, 'import$1$2$3.js$2$4');
}

function generate() {
  const work = mkdtempSync(join(tmpdir(), 'workbench-dts-'));
  const configPath = join(work, 'tsconfig.json');
  const config = {
    compilerOptions: {
      target: 'ES2024',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      lib: ['ES2024', 'DOM', 'DOM.Iterable'],
      strict: true,
      declaration: true,
      emitDeclarationOnly: true,
      outDir: join(work, 'out'),
      rootDir: root,
      skipLibCheck: true,
      allowImportingTsExtensions: true,
      verbatimModuleSyntax: true,
      types: ['node'],
      typeRoots: [join(root, 'node_modules', '@types')],
    },
    files: DECLARATION_ENTRIES.map((entry) => join(root, entry)),
  };
  writeFileSync(configPath, JSON.stringify(config, null, 2));

  const result = spawnSync(tsc, ['-p', configPath], { cwd: root, encoding: 'utf8' });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  if (result.status !== 0) {
    rmSync(work, { recursive: true, force: true });
    console.error(`generate-dts: declaration emit failed\n${output}`);
    process.exit(1);
  }

  const emitted = new Map();
  const outRootDir = join(work, 'out');
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.d.ts')) {
        emitted.set(relative(outRootDir, path).replaceAll('\\', '/'), toDeclaration(readFileSync(path, 'utf8')));
      }
    }
  };
  walk(outRootDir);
  rmSync(work, { recursive: true, force: true });

  if (emitted.size === 0) {
    console.error('generate-dts: declaration emit produced no files');
    process.exit(1);
  }
  for (const file of emitted.keys()) {
    if (!file.startsWith('src/public/')) {
      console.error(`generate-dts: refusing to publish an unexpected declaration '${file}'`);
      process.exit(1);
    }
  }
  // Published paths mirror the authored module name without the `src/` prefix.
  const types = new Map([...emitted].map(([file, source]) => [file.replace(/^src\//, ''), source]));
  const roots = new Map();
  for (const { source, target } of ROOT_OUTPUTS) {
    const emittedSource = types.get(source);
    if (!emittedSource) {
      console.error(`generate-dts: expected emitted declaration '${source}' for root '${target}'`);
      process.exit(1);
    }
    roots.set(target, emittedSource.replaceAll(/(\bfrom\s*)(['"])\.\/([^'"]+)\.js\2/g, "$1$2./types/public/$3.js$2"));
  }
  return { types, roots };
}

function currentFiles() {
  const files = new Map();
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.d.ts')) files.set(relative(outRoot, path).replaceAll('\\', '/'), readFileSync(path, 'utf8'));
    }
  };
  walk(outRoot);
  return files;
}

export function checkDeclarations() {
  const { types, roots } = generate();
  const actual = currentFiles();
  const failures = [];
  for (const [file, source] of types) {
    if (!actual.has(file)) failures.push(`types/${file}: missing generated declaration`);
    else if (actual.get(file) !== source) failures.push(`types/${file}: stale generated declaration`);
  }
  for (const file of actual.keys()) {
    if (!types.has(file)) failures.push(`types/${file}: generated declaration has no authored source`);
  }
  for (const [file, source] of roots) {
    const path = join(root, file);
    if (!existsSync(path)) failures.push(`${file}: missing generated declaration`);
    else if (readFileSync(path, 'utf8') !== source) failures.push(`${file}: stale generated declaration`);
  }
  return { failures, files: types.size, roots: roots.size };
}

export function writeDeclarations() {
  const { types, roots } = generate();
  rmSync(outRoot, { recursive: true, force: true });
  let written = 0;
  for (const [file, source] of types) {
    const path = join(outRoot, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, source);
    written += 1;
  }
  for (const [file, source] of roots) {
    writeFileSync(join(root, file), source);
    written += 1;
  }
  return written;
}

const invokedAsMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedAsMain) {
  if (process.argv.includes('--check')) {
    const result = checkDeclarations();
    if (result.failures.length > 0) {
      console.error(`generate-dts: FAIL (${result.failures.length} stale declaration(s))`);
      for (const failure of result.failures) console.error(`  ${failure}`);
      console.error('Run `pnpm generate:dts` and commit the result.');
      process.exit(1);
    }
    console.log(`generate-dts: ok (${result.files} generated declarations match types/, ${result.roots} root declaration(s))`);
  } else {
    const written = writeDeclarations();
    console.log(`generate-dts: wrote ${written} declaration(s) to types/`);
  }
}
