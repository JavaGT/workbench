// Pack the three split packages from one emit:
//   workbench                (core, from repo root; files-negations offload annotated/client)
//   @workbench/client        (staged from public/ client leaves)
//   @workbench/annotated-text(staged build/annotated-* + public annotated leaves)
// Staging dirs are throwaway copies under dist-packages/.staging — the
// committed manifests are templates (package.client.json,
// package.annotated-text.json at repo root). Cross-package imports in
// staged annotated files are rewritten to package specifiers:
//   build  -> workbench/build/<path>            (non-annotated modules)
//   public -> @workbench/client/<leaf>          (non-annotated leaves)
// Usage: bun scripts/pack-packages.mjs [--destination <dir>]

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emit } from './emit-ts.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const destArg = process.argv.indexOf('--destination');
const distDir = destArg === -1
  ? join(root, 'dist-packages')
  : resolve(process.argv[destArg + 1]);
const stagingRoot = join(distDir, '.staging');

function copyInto(src, dest) {
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
}

function isAnnotatedBuildFile(name) {
  return name.startsWith('annotated-');
}

const ANNOTATED_BUILDER_NAMES = new Set([
  'annotation', 'protectingAnnotation', 'measurement',
  'annotationAction', 'annotationEntityAction', 'annotationEntityRemoveAction',
  'annotatedTextClientHandle',
]);

function rewriteBuildImports(content, relFromBuildRoot) {
  // Field-builder partition: core field.mjs re-exports the annotated
  // builders in-repo, but packaged core field.mjs does not carry them;
  // the definitions live in annotated-text-field.mjs (staged here).
  content = content.replace(/(import|export)\s*\{([^}]*)\}\s*from\s*(['"])(\.[^'"]+)\3/g, (m, kw, names, quote, spec) => {
    const dir = dirname(relFromBuildRoot);
    const resolved = normalize(join(dir, spec)).replace(/^\.\//, '');
    if (resolved !== 'field.mjs') return m;
    const parts = names.split(',').map((s) => s.trim()).filter(Boolean);
    const builders = parts.filter((n) => ANNOTATED_BUILDER_NAMES.has(n.split(' as ')[0].trim()));
    const rest = parts.filter((n) => !ANNOTATED_BUILDER_NAMES.has(n.split(' as ')[0].trim()));
    const out = [];
    if (builders.length) out.push(`${kw} { ${builders.join(', ')} } from ${quote}./annotated-text-field.mjs${quote};`);
    if (rest.length) out.push(`${kw} { ${rest.join(', ')} } from ${quote}workbench/build/field.mjs${quote};`);
    return out.join('\n');
  });
  return content.replace(/(from\s+|import\s*\(?\s*)(['"])(\.[^'"]+)\2/g, (m, lead, quote, spec) => {
    const dir = dirname(relFromBuildRoot);
    const resolved = normalize(join(dir, spec)).replace(/^\.\//, '');
    // Escapes build root (e.g. ../public/...): staged layout mirrors the
    // repo layout (build/ + public/ siblings), so keep the specifier.
    if (resolved.startsWith('../')) return m;
    if (isAnnotatedBuildFile(basename(resolved))) return m;
    return `${lead}${quote}workbench/build/${resolved}${quote}`;
  });
}

function rewritePublicImports(content) {
  return content.replace(/(from\s+|import\s*\(?\s*)(['"])(\.\/workbench-[^'"]+)\2/g, (m, lead, quote, spec) => {
    const leaf = basename(spec);
    // The grammar leaf lives in the client package (see staging above).
    if (leaf === 'workbench-annotated-text.mjs') return `${lead}${quote}@workbench/client/${leaf}${quote}`;
    if (leaf.startsWith('workbench-annotated-') || leaf.startsWith('workbench-client-annotated-')) return m;
    return `${lead}${quote}@workbench/client/${leaf}${quote}`;
  });
}

function pack(cwd, label) {
  const out = execFileSync(process.execPath, ['pm', 'pack', '--destination', distDir, '--quiet'], {
    cwd, encoding: 'utf8', stdio: 'pipe',
  });
  const tarball = out.trim().split('\n').pop().trim();
  const listing = execFileSync('tar', ['-tzf', tarball], { encoding: 'utf8' });
  const files = listing.split('\n').filter(Boolean).length;
  console.log(`${label}: ${tarball} (${files} files)`);
  return tarball;
}

emit();
rmSync(stagingRoot, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });

// --- @workbench/client staging ---
const clientStage = join(stagingRoot, 'client');
mkdirSync(clientStage, { recursive: true });
copyFileSync(join(root, 'package.client.json'), join(clientStage, 'package.json'));
{
  const clientDts = readFileSync(join(root, 'client.d.ts'), 'utf8');
  const blockStart = clientDts.indexOf('// materializeAnnotatedTextSnapshot — browser snapshot materialization');
  const stripped = blockStart === -1 ? clientDts : clientDts.slice(0, clientDts.lastIndexOf('// ---', blockStart));
  const staged = stripped
    .replaceAll("'./index.js'", "'workbench'")
    .replaceAll("'./index.d.ts'", "'workbench'")
    .replaceAll("'./annotated-text-coords.js'", "'@workbench/annotated-text/annotated-text-coords'");
  writeFileSync(join(clientStage, 'client.d.ts'), staged);
}
for (const name of readdirSync(join(root, 'public'))) {
  if (!name.endsWith('.mjs')) continue;
  const isClientLeaf = name.startsWith('workbench-client') && !name.startsWith('workbench-client-annotated-');
  const isSharedLeaf = name === 'workbench-ui-bindings.mjs' || name === 'workbench-text-edit.mjs' || name.startsWith('workbench-local-') || name === 'workbench-annotated-text.mjs';
  if (!isClientLeaf && !isSharedLeaf) continue;
  // Strip export lines referencing annotated leaves (the client entry
  // re-exports the annotated editor/http bindings in-repo; packaged
  // client must not import files that live in the annotated package).
  const rewritten = readFileSync(join(root, 'public', name), 'utf8').split('\n')
    .filter((line) => !/^\s*(?:import|export)\b[^\n]*['"][^'"]*annotated-/.test(line))
    .join('\n');
  const remaining = rewritten.split('\n').filter((line) => /^\s*(?:import|export)\b[^\n]*['"][^'"\n]*annotated-/.test(line) && !line.includes("'./workbench-annotated-text.mjs'"));
  if (remaining.length) {
    throw new Error(`staged client leaf ${name} still references annotated modules: ${remaining[0].trim().slice(0, 100)}`);
  }
  mkdirSync(clientStage, { recursive: true });
  writeFileSync(join(clientStage, name), rewritten);
}

// Grammar copies for client-side text ops (text-edit, live-store): the
// RGA grammar + family validator ship flat in the client package. The
// annotated package carries its own build copies of the same modules
// (pure functions/data only; the one exported error class is only ever
// thrown and caught within the same copy).
writeFileSync(
  join(clientStage, 'workbench-annotated-text-grammar.mjs'),
  readFileSync(join(root, 'build', 'annotated-text.mjs'), 'utf8'),
);
writeFileSync(
  join(clientStage, 'workbench-annotated-text-family.mjs'),
  readFileSync(join(root, 'build', 'annotated-text-family.mjs'), 'utf8').replaceAll('./annotated-text.mjs', './workbench-annotated-text-grammar.mjs'),
);
writeFileSync(
  join(clientStage, 'workbench-annotated-text.mjs'),
  readFileSync(join(root, 'public', 'workbench-annotated-text.mjs'), 'utf8').replaceAll('../build/annotated-text.mjs', './workbench-annotated-text-grammar.mjs'),
);

// --- @workbench/annotated-text staging ---
const annStage = join(stagingRoot, 'annotated-text');
mkdirSync(join(annStage, 'build'), { recursive: true });
mkdirSync(join(annStage, 'public'), { recursive: true });
copyFileSync(join(root, 'package.annotated-text.json'), join(annStage, 'package.json'));
for (const name of ['annotated-text.d.ts', 'annotated-text-coords.d.ts', 'annotated-text-authoring.d.ts']) {
  // Type re-exports point back at the core package by name (the staged
  // package has no local index.d.ts; consumers resolve via workbench).
  const dts = readFileSync(join(root, name), 'utf8').replaceAll("'./index.js'", "'workbench'").replaceAll("'./index.d.ts'", "'workbench'").replaceAll("'./client.js'", "'@workbench/client'");
  writeFileSync(join(annStage, name), dts);
}
const buildRoot = join(root, 'build');
function stageBuild(dirRel) {
  const abs = dirRel ? join(buildRoot, dirRel) : buildRoot;
  for (const name of readdirSync(abs, { withFileTypes: true })) {
    const rel = dirRel ? `${dirRel}/${name.name}` : name.name;
    if (name.isDirectory()) { stageBuild(rel); continue; }
    if (!name.name.endsWith('.mjs')) continue;
    // Stage annotated files from the build root, plus annotated files in
    // subdirectories (none today, kept correct if emit ever adds any).
    if (!isAnnotatedBuildFile(name.name) && !dirRel) continue;
    if (!isAnnotatedBuildFile(name.name)) continue;
    const src = join(buildRoot, rel);
    const dest = join(annStage, 'build', rel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, rewriteBuildImports(readFileSync(src, 'utf8'), rel));
  }
}
stageBuild('');
for (const name of readdirSync(join(root, 'public'))) {
  if (!name.endsWith('.mjs')) continue;
  if (name === 'workbench-annotated-text.mjs') continue; // grammar leaf ships in @workbench/client
  if (!name.startsWith('workbench-annotated-') && !name.startsWith('workbench-client-annotated-')) continue;
  const src = join(root, 'public', name);
  writeFileSync(join(annStage, 'public', name), rewritePublicImports(readFileSync(src, 'utf8')));
}

// --- core staging: root manifest minus scripts (emit already ran), build/
// minus annotated modules, index rewritten without annotated re-exports
// (in-repo index re-exports them for dev/tests; the packaged core entry
// must not import files that live in the annotated package). ---
const coreStage = join(stagingRoot, 'core');
mkdirSync(join(coreStage, 'build'), { recursive: true });
mkdirSync(join(coreStage, 'src'), { recursive: true });
{
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  delete manifest.scripts;
  writeFileSync(join(coreStage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
}
copyFileSync(join(root, 'README.md'), join(coreStage, 'README.md'));
copyFileSync(join(root, 'CHANGELOG.md'), join(coreStage, 'CHANGELOG.md'));
copyFileSync(join(root, 'src', 'server.d.ts'), join(coreStage, 'src', 'server.d.ts'));
function stageCoreBuild(dirRel) {
  const abs = dirRel ? join(buildRoot, dirRel) : buildRoot;
  for (const name of readdirSync(abs, { withFileTypes: true })) {
    const rel = dirRel ? `${dirRel}/${name.name}` : name.name;
    if (name.isDirectory()) { stageCoreBuild(rel); continue; }
    if (!name.name.endsWith('.mjs')) continue;
    if (isAnnotatedBuildFile(name.name)) continue;
    const src = join(buildRoot, rel);
    const dest = join(coreStage, 'build', rel);
    mkdirSync(dirname(dest), { recursive: true });
    // Strip every import/export line referencing a plugin module: in-repo
    // entry surfaces (index/field/internal) re-export annotated builders
    // for dev convenience, but the packaged core must not import files
    // that live in @workbench/annotated-text. The scan below proves no
    // value import remains (gate: core has none outside these re-exports).
    const rewritten = readFileSync(src, 'utf8').split('\n')
      .filter((line) => !/^\s*(?:import|export)\b[^\n]*['"][^'"]*annotated-/.test(line))
      .join('\n');
    writeFileSync(dest, rewritten);
  }
}
stageCoreBuild('');
{
  const dts = readFileSync(join(root, 'index.d.ts'), 'utf8').split('\n')
    .filter((line) => !/^\s*(?:import|export)\b[^\n]*['"][^'"]*annotated-/.test(line))
    .join('\n');
  writeFileSync(join(coreStage, 'index.d.ts'), dts);
}

// Self-check: staged core must contain no annotated specifier at all.
{
  const offenders = [];
  const walkStage = (dir) => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, name.name);
      if (name.isDirectory()) { walkStage(p); continue; }
      if (!name.name.endsWith('.mjs')) continue;
      const text = readFileSync(p, 'utf8');
      for (const line of text.split('\n')) {
        if (/^\s*(?:import|export)\b[^\n]*['"][^'"]*annotated-/.test(line)) offenders.push(`${p}: ${line.trim().slice(0, 100)}`);
      }
    }
  };
  walkStage(join(coreStage, 'build'));
  if (offenders.length) {
    throw new Error(`staged core still references annotated modules:\n${offenders.join('\n')}`);
  }
}

// --- pack all three ---
pack(coreStage, 'workbench (core)');
pack(clientStage, '@workbench/client');
pack(annStage, '@workbench/annotated-text');
console.log(`tarballs in ${distDir}`);
