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
import { transformSync } from 'esbuild';
import { emit } from './emit-ts.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const destArg = process.argv.indexOf('--destination');
const distDir = destArg === -1
  ? join(root, 'dist-packages')
  : resolve(process.argv[destArg + 1]);
const stagingRoot = join(distDir, '.staging');
const buildRoot = join(root, 'build');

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

// Pack-time minification (staged .mjs + core-only build/). Dev emit stays
// unminified (scripts/emit-ts.mjs untouched) so check:emit-fresh and local
// debugging read live build/ output; .d.ts hover docs are never touched.
function minifyMjs(code) {
  return transformSync(code, {
    loader: 'js', format: 'esm', target: 'esnext', minify: true, logLevel: 'silent',
  }).code;
}

function minifyTree(dir, { skipAnnotated = false } = {}, relDir = '') {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, name.name);
    const rel = relDir ? `${relDir}/${name.name}` : name.name;
    if (name.isDirectory()) { minifyTree(p, { skipAnnotated }, rel); continue; }
    if (!name.name.endsWith('.mjs')) continue;
    // Never minify the root build/field.mjs: its oneOf validator arrow
    // source text is hashed into v16 declaration fingerprints via
    // Function.prototype.toString (declarationFieldShape), so minifying
    // it breaks replay of pre-upgrade and dev-vs-packed events.
    if (rel === 'field.mjs') continue;
    // Vendor leaves are already bundled+minified by emit; re-minifying a
    // bundle gains nothing and only risks changing bundled output.
    if (/-vendor-/.test(name.name)) continue;
    if (skipAnnotated && name.name.startsWith('annotated-')) continue;
    writeFileSync(p, minifyMjs(readFileSync(p, 'utf8')));
  }
}

// The RGA grammar + family validator are authored once in src/ and ship
// for real only in @workbench/client (dependency-free). The annotated
// package re-exports them so its ./build/*.mjs deep-import contract and
// every relative internal import resolve to the single client copy
// (one TextRebootstrapRequiredError identity across both packages).
const GRAMMAR_SHIMS = {
  'annotated-text.mjs': '@workbench/client/workbench-annotated-text-grammar.mjs',
  'annotated-text-family.mjs': '@workbench/client/workbench-annotated-text-family.mjs',
};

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


// Staged-core rewrite: drop import/export lines referencing annotated
// modules, and filter builder names out of ./field.mjs statements
// (packaged core field.mjs no longer exports them; the definitions
// live in the annotated package).
function rewriteCoreContent(content) {
  let out = content.split('\n')
    .filter((line) => !/^\s*(?:import|export)\b[^\n]*['"][^'"\n]*annotated-/.test(line))
    .join('\n');
  out = out.replace(/(import|export)\s*\{([^}]*)\}\s*from\s*(['"])(\.\.?\/field\.mjs)\3/g, (m, kw, names, quote, spec) => {
    const parts = names.split(',').map((s) => s.trim()).filter(Boolean);
    const kept = parts.filter((n) => !ANNOTATED_BUILDER_NAMES.has(n.split(' as ')[0].trim()));
    if (kept.length === parts.length) return m;
    if (!kept.length) return '';
    return `${kw} { ${kept.join(', ')} } from ${quote}${spec}${quote};`;
  });
  return out;
}

// Remove annotated-only value declarations from staged core index.d.ts
// (plain `export function annotatedText<...>` lines carry no specifier
// for the line filter to match). Types/interfaces for annotated shapes
// stay: they are erased at runtime and referenced by remaining decls.
function stripAnnotatedValueDeclarations(text) {
  const targets = new Set([
    'annotatedText', 'annotatedTextClientHandle', 'AnnotatedTextClientEntityHandle',
    'annotatedTextAction', 'annotatedTextAnnotationAction', 'annotatedTextCreateAction',
    'annotatedTextOperation', 'annotatedTextPosition', 'annotatedTextRetireAction',
    'annotation', 'annotationAction', 'annotationEntityAction', 'annotationEntityRemoveAction',
    'exportAnnotatedText', 'isRegionEditDescriptor', 'measurement', 'parseRegionEditDescriptor',
    'protectingAnnotation', 'readAnnotatedTextForRecipient',
    'registerAnnotatedTextContract', 'registerAnnotatedTextStructuralExtension',
  ]);
  const lines = text.split('\n');
  const out = [];
  let skipping = null;
  for (const line of lines) {
    if (skipping !== null) {
      skipping.depth += (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0);
      if ((skipping.depth <= 0 && line.trimEnd().endsWith(';')) || line.trim() === '}') skipping = null;
      continue;
    }
    const m = line.match(/^export\s+(?:declare\s+)?(?:function|const|let|var|class|interface|type)\s+([A-Za-z_$][\w$]*)/);
    if (m && targets.has(m[1])) {
      const depth = (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0);
      if (!(depth === 0 && line.trimEnd().endsWith(';'))) skipping = { depth };
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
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
{
  const rootVersion = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
  for (const tpl of ['package.client.json', 'package.annotated-text.json']) {
    const v = JSON.parse(readFileSync(join(root, tpl), 'utf8')).version;
    if (v !== rootVersion) throw new Error(`package version drift: ${tpl} is ${v}, root is ${rootVersion}`);
  }
}
if (process.argv.includes('--core-only')) {
  // Root `bun pm pack` path: rewrite the emitted core entries in place
  // (build/ is gitignored output, regenerated by every emit) so a plain
  // root pack produces the same valid core tarball as staging.
  for (const rel of ['index.mjs', 'field.mjs', 'internal.mjs']) {
    const p = join(buildRoot, rel);
    if (!existsSync(p)) continue;
    const rewritten = rewriteCoreContent(readFileSync(p, 'utf8'));
    const leftover = rewritten.split('\n').filter((line) => /^\s*(?:import|export)\b[^\n]*['"][^'"\n]*annotated-/.test(line));
    if (leftover.length) throw new Error(`core-only prep: ${rel} still references annotated modules: ${leftover[0].trim().slice(0, 100)}`);
    writeFileSync(p, rewritten);
  }
  // Pack-time minification of the core build in place (annotated modules
  // stay unminified: they ship only via the annotated package, which
  // minifies its own staged copies). Dev emit re-expands build/ on the
  // next `pnpm build`.
  minifyTree(buildRoot, { skipAnnotated: true });
  console.log('core-only prep done');
  process.exit(0);
}
rmSync(stagingRoot, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });

// --- @workbench/client staging ---
const clientStage = join(stagingRoot, 'client');
mkdirSync(clientStage, { recursive: true });
copyFileSync(join(root, 'package.client.json'), join(clientStage, 'package.json'));
{
  const clientDts = readFileSync(join(root, 'client.d.ts'), 'utf8');
  const blockStart = clientDts.indexOf('// materializeAnnotatedTextSnapshot — browser snapshot materialization');
  if (blockStart === -1) throw new Error('Missing annotated section in client.d.ts');
  const staged = clientDts.slice(0, blockStart)
    .replaceAll("'./index.js'", "'workbench'")
    .replaceAll("'./index.d.ts'", "'workbench'");
  writeFileSync(join(clientStage, 'client.d.ts'), staged);
}
for (const name of readdirSync(join(root, 'public'))) {
  if (!name.endsWith('.mjs')) continue;
  const isClientLeaf = name.startsWith('workbench-client') && !name.startsWith('workbench-client-annotated-');
  const isSharedLeaf = name === 'workbench-ui-bindings.mjs' || name === 'workbench-text-edit.mjs' || name.startsWith('workbench-local-') || name === 'workbench-annotated-text.mjs';
  if (!isClientLeaf && !isSharedLeaf) continue;
  const contents = readFileSync(join(root, 'public', name), 'utf8');
  const remaining = contents.split('\n').filter((line) => /^\s*(?:import|export)\b[^\n]*['"]\.[^'"]*annotated-/.test(line) && !line.includes("'./workbench-annotated-text.mjs'"));
  // The grammar stub is overwritten with the grammar rewrite below.
  if (remaining.length && name !== 'workbench-annotated-text.mjs') {
    throw new Error(`staged client leaf ${name} still references annotated modules: ${remaining[0].trim().slice(0, 100)}`);
  }
  mkdirSync(clientStage, { recursive: true });
  writeFileSync(join(clientStage, name), contents);
}

// Grammar copies for client-side text ops (text-edit, live-store): the
// RGA grammar + family validator ship flat (for real) in the client
// package. The annotated package stages re-export shims to these copies
// (see GRAMMAR_SHIMS), so both packages share one grammar instance.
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
for (const name of ['annotated-text.d.ts', 'annotated-text-http.d.ts', 'annotated-text-coords.d.ts', 'annotated-text-authoring.d.ts']) {
  // Type re-exports point back at the core package by name (the staged
  // package has no local index.d.ts; consumers resolve via workbench).
  const dts = readFileSync(join(root, name), 'utf8').replaceAll("'./index.js'", "'workbench'").replaceAll("'./index.d.ts'", "'workbench'").replaceAll("'./client.js'", "'@workbench/client'");
  writeFileSync(join(annStage, name), dts);
}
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
    const shimTarget = GRAMMAR_SHIMS[rel];
    if (shimTarget) {
      writeFileSync(dest, `export * from '${shimTarget}';\n`);
      continue;
    }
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
  if (Array.isArray(manifest.sideEffects)) {
    manifest.sideEffects = manifest.sideEffects.filter((e) => !String(e).includes('annotated'));
  }
  // Local path dependencies (file:…) cannot resolve from a consumer tarball
  // unpacked elsewhere. Ship them as optional peers and load lazily so the
  // core package still imports when the local dep is not installed.
  for (const [name, spec] of Object.entries(manifest.dependencies ?? {})) {
    if (typeof spec !== 'string' || !spec.startsWith('file:')) continue;
    delete manifest.dependencies[name];
    manifest.peerDependencies = { ...(manifest.peerDependencies ?? {}), [name]: '*' };
    manifest.peerDependenciesMeta = { ...(manifest.peerDependenciesMeta ?? {}), [name]: { optional: true } };
  }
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
    writeFileSync(dest, rewriteCoreContent(readFileSync(src, 'utf8')));
  }
}
stageCoreBuild('');
{
  const dts = stripAnnotatedValueDeclarations(readFileSync(join(root, 'index.d.ts'), 'utf8').split('\n')
    .filter((line) => !/^\s*(?:import|export)\b[^\n]*['"][^'"]*annotated-/.test(line))
    .join('\n'));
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

// Self-check: every value declaration in the staged core index.d.ts must
// exist in the staged core runtime entry. Types/interfaces are exempt
// (erased at runtime); a declared-but-absent value would typecheck for
// consumers and then crash at import time.
{
  const runtimeNames = new Set();
  const runtimeText = readFileSync(join(coreStage, 'build', 'index.mjs'), 'utf8');
  for (const m of runtimeText.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (let part of m[1].split(',')) {
      part = part.trim();
      if (part) runtimeNames.add(part.split(/\s+as\s+/).pop().trim());
    }
  }
  for (const m of runtimeText.matchAll(/export\s+(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) {
    runtimeNames.add(m[1]);
  }
  for (const m of runtimeText.matchAll(/export\s+\*\s+as\s+([A-Za-z_$][\w$]*)/g)) {
    runtimeNames.add(m[1]);
  }
  if (/export\s+default\b/.test(runtimeText)) runtimeNames.add('default');
  const declaredNames = new Set();
  const dtsText = readFileSync(join(coreStage, 'index.d.ts'), 'utf8');
  for (const m of dtsText.matchAll(/^export\s+(?:declare\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) {
    declaredNames.add(m[1]);
  }
  for (const m of dtsText.matchAll(/^export\s*\{([^}]*)\}(?=\s*(?:from|;|$))/gm)) {
    for (let part of m[1].split(',')) {
      part = part.trim();
      if (!part || part.startsWith('type ')) continue;
      declaredNames.add(part.split(/\s+as\s+/).pop().trim());
    }
  }
  const phantom = [...declaredNames].filter((name) => !runtimeNames.has(name));
  if (phantom.length) {
    throw new Error(`staged core index.d.ts declares values absent from the runtime entry:\n${phantom.sort().join('\n')}`);
  }
}

// Minify every staged .mjs after all rewrites/shims (vendor leaves
// already minified at emit). .d.ts files are copied verbatim above and
// keep their hover docs.
minifyTree(join(coreStage, 'build'));
minifyTree(clientStage);
minifyTree(annStage);

// --- pack all three ---
pack(coreStage, 'workbench (core)');
pack(clientStage, '@workbench/client');
pack(annStage, '@workbench/annotated-text');
console.log(`tarballs in ${distDir}`);
