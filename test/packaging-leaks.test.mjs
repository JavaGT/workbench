import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { text } from '../build/field.mjs';
import { regionDeclarationFingerprint } from '../build/annotated-text-region-reducer.mjs';

// Wave 1B packaging regressions: the nested entity annotated modules must
// stay out of the root tarball, the annotated package must ship grammar
// shims (not second copies), pack-time minification must shrink the staged
// grammar copy in @workbench/client, and build/field.mjs must stay
// unminified so v16 oneOf declaration fingerprints remain stable.
const root = fileURLToPath(new URL('..', import.meta.url));

test('root manifest excludes nested entity annotated modules from the tarball', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.ok(
    manifest.files.includes('!build/entity/annotated-*.mjs'),
    'package.json files must negate build/entity/annotated-*.mjs (nested annotated modules ship only via @workbench/annotated-text)',
  );
});

test('staged annotated grammar files are client shims and the client copy is minified', () => {
  const dist = mkdtempSync(join(tmpdir(), 'workbench-packaging-leaks-'));
  try {
    execFileSync(process.execPath, ['scripts/pack-packages.mjs', '--destination', dist], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
    const staging = join(dist, '.staging');
    const grammarShim = readFileSync(join(staging, 'annotated-text', 'build', 'annotated-text.mjs'), 'utf8');
    const familyShim = readFileSync(join(staging, 'annotated-text', 'build', 'annotated-text-family.mjs'), 'utf8');
    assert.match(grammarShim, /export\s*\*\s*from\s*['"]@workbench\/client\/workbench-annotated-text-grammar\.mjs['"]/);
    assert.match(familyShim, /export\s*\*\s*from\s*['"]@workbench\/client\/workbench-annotated-text-family\.mjs['"]/);
    assert.ok(Buffer.byteLength(grammarShim) < 200, `grammar shim must stay tiny, got ${Buffer.byteLength(grammarShim)} B`);
    assert.ok(Buffer.byteLength(familyShim) < 200, `family shim must stay tiny, got ${Buffer.byteLength(familyShim)} B`);

    const clientGrammarSize = statSync(join(staging, 'client', 'workbench-annotated-text-grammar.mjs')).size;
    const devGrammarSize = statSync(join(root, 'build', 'annotated-text.mjs')).size;
    assert.ok(clientGrammarSize > 10_000, `client grammar must remain the real copy, got ${clientGrammarSize} B`);
    assert.ok(clientGrammarSize < devGrammarSize, `client grammar must be pack-time minified (staged ${clientGrammarSize} B must be < unminified build/ ${devGrammarSize} B)`);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test('packed core field.mjs keeps the v16 oneOf declaration fingerprint stable', async () => {
  // build/field.mjs is excluded from pack-time minification: its oneOf
  // validator arrow source text is hashed into stored v16 declaration
  // fingerprints (Function.prototype.toString), so a minified packed copy
  // would change the fingerprint and break replay of pre-upgrade events.
  const dist = mkdtempSync(join(tmpdir(), 'workbench-packaging-leaks-'));
  try {
    execFileSync(process.execPath, ['scripts/pack-packages.mjs', '--destination', dist], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
    const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
    const unpack = join(dist, 'unpacked-core');
    mkdirSync(unpack, { recursive: true });
    execFileSync('tar', ['-xzf', join(dist, `workbench-${version}.tgz`), '-C', unpack], { encoding: 'utf8', stdio: 'pipe' });
    const packedField = await import(pathToFileURL(join(unpack, 'package', 'build', 'field.mjs')).href);
    const declaration = (field) => [{ annotationName: 'status-note', fields: { status: field.text({ oneOf: ['open', 'closed'] }) } }];
    const devFingerprint = regionDeclarationFingerprint(declaration({ text }));
    const packedFingerprint = regionDeclarationFingerprint(declaration(packedField));
    assert.equal(packedFingerprint, devFingerprint, 'packed field.mjs oneOf validator source must fingerprint identically to the dev build');
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test('staged grammar shim shares one TextRebootstrapRequiredError identity with the client copy', async () => {
  const dist = mkdtempSync(join(tmpdir(), 'workbench-packaging-leaks-'));
  try {
    execFileSync(process.execPath, ['scripts/pack-packages.mjs', '--destination', dist], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
    const staging = join(dist, '.staging');
    // Resolve the shim's @workbench/client specifier against the staged
    // client package, mirroring the installed layout.
    mkdirSync(join(dist, 'node_modules', '@workbench'), { recursive: true });
    symlinkSync(join(staging, 'client'), join(dist, 'node_modules', '@workbench', 'client'), 'dir');
    const annotated = await import(pathToFileURL(join(staging, 'annotated-text', 'build', 'annotated-text.mjs')).href);
    // Import the client copy through the same node_modules resolution the
    // shim uses, so both loads share one URL (one module instance).
    const client = await import(pathToFileURL(join(dist, 'node_modules', '@workbench', 'client', 'workbench-annotated-text-grammar.mjs')).href);
    assert.ok(typeof annotated.TextRebootstrapRequiredError === 'function', 'annotated grammar shim must re-export TextRebootstrapRequiredError');
    assert.equal(annotated.TextRebootstrapRequiredError, client.TextRebootstrapRequiredError, 'grammar shim must resolve to the single client copy (one error identity)');
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test('staged annotated-text ./http subpath resolves to the browser leaf with shared declarations', () => {
  const dist = mkdtempSync(join(tmpdir(), 'workbench-packaging-http-'));
  try {
    execFileSync(process.execPath, ['scripts/pack-packages.mjs', '--destination', dist], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
    const staging = join(dist, '.staging');
    const annotatedStage = join(staging, 'annotated-text');
    const manifest = JSON.parse(readFileSync(join(annotatedStage, 'package.json'), 'utf8'));
    assert.deepEqual(manifest.exports['./http'], {
      types: './annotated-text-http.d.ts',
      default: './public/workbench-client-annotated-http.mjs',
    });
    assert.ok(manifest.files.includes('annotated-text-http.d.ts'), 'staged manifest must ship the ./http declarations');
    const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
    const annotatedFiles = execFileSync('tar', ['-tzf', join(dist, `workbench-annotated-text-${version}.tgz`)], { encoding: 'utf8' }).split('\n');
    assert.ok(annotatedFiles.includes('package/annotated-text-http.d.ts'), 'annotated-text tarball must ship the ./http declarations');
    const coreFiles = execFileSync('tar', ['-tzf', join(dist, `workbench-${version}.tgz`)], { encoding: 'utf8' }).split('\n');
    assert.equal(coreFiles.some((file) => file.endsWith('/annotated-text-http.d.ts')), false, 'core tarball must not ship annotated-text declarations');
    const httpDts = readFileSync(join(annotatedStage, 'annotated-text-http.d.ts'), 'utf8');
    assert.match(httpDts, /from\s+['"]\.\/annotated-text\.js['"]/, './http declarations must reuse annotated-text.d.ts');
    assert.doesNotMatch(
      httpDts,
      /export\s+(?:declare\s+)?(?:function|const|interface|type|class)\s+(?:openAnnotatedTextHttpSession|projectDocumentRanges|AnnotatedTextHttpSessionConfig|AnnotatedTextHttpSession)\b/,
      './http declarations must not declare parallel signatures',
    );

    const consumer = join(dist, 'consumer');
    mkdirSync(join(consumer, 'node_modules', '@workbench'), { recursive: true });
    mkdirSync(join(dist, 'node_modules', '@workbench'), { recursive: true });
    symlinkSync(annotatedStage, join(consumer, 'node_modules', '@workbench', 'annotated-text'), 'dir');
    // The staged browser leaf resolves its @workbench/client dependency from
    // the staging parent, and import needs no root workbench package.
    symlinkSync(join(staging, 'client'), join(dist, 'node_modules', '@workbench', 'client'), 'dir');
    writeFileSync(join(consumer, 'package.json'), '{"type":"module"}\n');
    writeFileSync(join(consumer, 'resolve-http.mjs'), `
      import assert from 'node:assert/strict';
      const resolved = import.meta.resolve('@workbench/annotated-text/http');
      assert.ok(resolved.endsWith('/public/workbench-client-annotated-http.mjs'), resolved);
      const http = await import('@workbench/annotated-text/http');
      assert.deepEqual(Object.keys(http).sort(), ['createAnnotatedTextHttpSession', 'openAnnotatedTextHttpSession', 'projectDocumentRanges']);
      assert.deepEqual(http.projectDocumentRanges(null, null), []);
    `);
    execFileSync(process.execPath, ['resolve-http.mjs'], { cwd: consumer, encoding: 'utf8', stdio: 'pipe' });

    symlinkSync(join(staging, 'core'), join(dist, 'node_modules', 'workbench'), 'dir');
    writeFileSync(join(consumer, 'http-types.ts'), `
      import {
        createAnnotatedTextHttpSession,
        openAnnotatedTextHttpSession,
        projectDocumentRanges,
        type AnnotatedTextHttpSession,
        type AnnotatedTextHttpSessionConfig,
      } from '@workbench/annotated-text/http';
      const config: AnnotatedTextHttpSessionConfig = {
        baseUrl: 'https://example.test',
        context: { entityName: 'HttpDoc', fieldName: 'body', documentId: 'doc-1' },
      };
      const open: (config: AnnotatedTextHttpSessionConfig) => Promise<AnnotatedTextHttpSession> = openAnnotatedTextHttpSession;
      const ranges: ReadonlyArray<{ readonly annotationId: string; readonly start: number; readonly end: number; readonly text: string }> = projectDocumentRanges(null, null);
      // @ts-expect-error baseUrl is required
      const invalid: AnnotatedTextHttpSessionConfig = { context: { entityName: 'HttpDoc', fieldName: 'body', documentId: 'doc-1' } };
      void [createAnnotatedTextHttpSession, config, open, ranges, invalid];
    `);
    writeFileSync(join(consumer, 'tsconfig.json'), JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        skipLibCheck: false,
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        target: 'ES2022',
        lib: ['ES2022', 'DOM'],
        types: ['node'],
        typeRoots: [join(root, 'node_modules/@types')],
      },
      files: ['http-types.ts'],
    }));
    let failure = null;
    try {
      execFileSync(
        process.execPath,
        [join(root, 'node_modules/typescript/bin/tsc'), '--project', join(consumer, 'tsconfig.json')],
        { cwd: consumer, encoding: 'utf8', stdio: 'pipe' },
      );
    } catch (error) {
      failure = error;
    }
    assert.equal(failure, null, failure?.stdout || failure?.stderr || 'typecheck failed');
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test('packed core index.d.ts declares no value the packed runtime does not export', () => {
  const dist = mkdtempSync(join(tmpdir(), 'workbench-packaging-leaks-'));
  try {
    execFileSync(process.execPath, ['scripts/pack-packages.mjs', '--destination', dist], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
    const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
    const unpack = join(dist, 'unpacked-core');
    mkdirSync(unpack, { recursive: true });
    execFileSync('tar', ['-xzf', join(dist, `workbench-${version}.tgz`), '-C', unpack], { encoding: 'utf8', stdio: 'pipe' });
    const pkg = join(unpack, 'package');
    const runtimeNames = new Set();
    const runtimeText = readFileSync(join(pkg, 'build', 'index.mjs'), 'utf8');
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
    const dtsText = readFileSync(join(pkg, 'index.d.ts'), 'utf8');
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
    assert.deepEqual(phantom, [], 'packed core types must not promise values the packed runtime strips (annotated-text values ship via @workbench/annotated-text)');
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
