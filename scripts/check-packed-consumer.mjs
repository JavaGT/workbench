// Packed-consumer typecheck.
//
// Packs the package with npm, extracts only the published files into a throwaway
// consumer, and typechecks a small import surface with `skipLibCheck: false`.
// This is the gate that catches declarations which only work in-repo: files
// missing from `package.json#files`, relative imports that resolve to `.ts`
// instead of a shipped `.d.ts`, and shapes that silently degrade to `any`.
//
// Usage:
//   node scripts/check-packed-consumer.mjs
//   node scripts/check-packed-consumer.mjs --keep   # keep the temp consumer

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const keep = process.argv.includes('--keep') || process.env.WORKBENCH_PACKED_CONSUMER_KEEP === '1';

const CONSUMER_SOURCE = `// Representative import surface for the four public entry points.
import workbench from 'workbench';
import type {
  AnyWorkbenchEntity,
  Principal,
  QueryPage,
  RegisteredAction,
  WorkbenchApp,
  WorkbenchDatabase,
  WorkbenchOptions,
} from 'workbench';
import {
  LiveChannel,
  LiveList,
  createLiveStore,
  createQueryClient,
  createScopeLiveStore,
  materializeAnnotatedTextSnapshot,
} from 'workbench/client';
import type {
  LiveDeliverySession,
  QueryClient,
  WsEnvelope,
} from 'workbench/client';
import {
  createBunServerHandlers,
  createFetchHandler,
  createHistoryReader,
  createJobQueue,
  createLiveDelivery,
  createSearchPluginRegistry,
  createVectorPlugin,
  defineSqliteSchema,
  emailSeam,
  readCommittedCursor,
  sessionCookie,
} from 'workbench/server';
import type {
  EmailSeam,
  FetchHandler,
  HistoryReader,
  JobQueue,
  LiveDelivery,
  OperationalConsumerAdmin,
  PendingBlobStager,
  SearchPlugin,
  SqliteSchemaResult,
  SqliteStorageDescription,
  UserPrincipal,
  VectorPlugin,
} from 'workbench/server';
import { annotatedText } from 'workbench/annotated-text';
import type { AnnotatedTextOptions } from 'workbench/annotated-text';
import { wireToDisplayPosition } from 'workbench/annotated-text-coords';
import type { AnnotatedTextRange } from 'workbench/annotated-text-coords';
import { hashClientNonce } from 'workbench/annotated-text-authoring';

const options: WorkbenchOptions = { db: 'memory:packed-consumer' };
const app: WorkbenchApp = workbench(options);
const schema: SqliteSchemaResult = defineSqliteSchema({ name: 'consumer', tables: [] });
const position = wireToDisplayPosition({ offset: 1 });
const range: AnnotatedTextRange = { annotationId: 'a', start: 0, end: 1 };

void [
  app,
  schema,
  position,
  range,
  LiveChannel,
  LiveList,
  createLiveStore,
  createQueryClient,
  createScopeLiveStore,
  materializeAnnotatedTextSnapshot,
  createFetchHandler,
  createSearchPluginRegistry,
  createBunServerHandlers,
  createHistoryReader,
  createJobQueue,
  createLiveDelivery,
  createVectorPlugin,
  emailSeam,
  readCommittedCursor,
  sessionCookie,
  annotatedText,
  hashClientNonce,
];

export type PackedConsumerSurface = [
  AnyWorkbenchEntity,
  Principal,
  QueryPage,
  RegisteredAction,
  WorkbenchDatabase,
  LiveDeliverySession<Record<string, unknown>>,
  QueryClient,
  WsEnvelope,
  SearchPlugin,
  AnnotatedTextOptions,
  // workbench/server: generated public entry plus implementation graph.
  UserPrincipal,
  LiveDelivery,
  FetchHandler,
  SqliteStorageDescription,
  JobQueue,
  EmailSeam,
  VectorPlugin,
  HistoryReader,
  OperationalConsumerAdmin,
  PendingBlobStager,
];
`;

function run(command, args, options = {}) {
  return spawnSync(command, args, { cwd: root, encoding: 'utf8', ...options });
}

const work = mkdtempSync(join(tmpdir(), 'workbench-packed-consumer-'));
const packDir = join(work, 'pack');
mkdirSync(packDir, { recursive: true });

try {
  const packed = run('npm', ['pack', '--json', '--pack-destination', packDir]);
  if (packed.status !== 0) {
    console.error(`check-packed-consumer: npm pack failed\n${packed.stderr || packed.stdout}`);
    process.exit(1);
  }
  let filename;
  try {
    filename = JSON.parse(packed.stdout)[0]?.filename;
  } catch {
    filename = null;
  }
  if (!filename) {
    console.error(`check-packed-consumer: could not read npm pack output\n${packed.stdout}`);
    process.exit(1);
  }

  const consumer = join(work, 'consumer');
  const packageRoot = join(consumer, 'node_modules', 'workbench');
  mkdirSync(packageRoot, { recursive: true });
  const extracted = spawnSync('tar', ['-xzf', join(packDir, filename), '-C', packageRoot, '--strip-components=1'], { encoding: 'utf8' });
  if (extracted.status !== 0) {
    console.error(`check-packed-consumer: could not extract ${filename}\n${extracted.stderr}`);
    process.exit(1);
  }

  writeFileSync(join(consumer, 'package.json'), JSON.stringify({ name: 'packed-consumer', private: true, type: 'module' }, null, 2));
  writeFileSync(join(consumer, 'consumer.ts'), CONSUMER_SOURCE);
  writeFileSync(join(consumer, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2024',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      lib: ['ES2024', 'DOM', 'DOM.Iterable'],
      strict: true,
      noEmit: true,
      skipLibCheck: false,
      types: ['node'],
      typeRoots: [join(root, 'node_modules', '@types')],
    },
    files: ['consumer.ts'],
  }, null, 2));

  const tsc = join(root, 'node_modules', '.bin', 'tsc');
  if (!existsSync(tsc)) {
    console.error('check-packed-consumer: TypeScript is not installed; run `pnpm install` first');
    process.exit(1);
  }
  const typecheck = spawnSync(tsc, ['-p', join(consumer, 'tsconfig.json')], { cwd: consumer, encoding: 'utf8' });
  const output = `${typecheck.stdout ?? ''}${typecheck.stderr ?? ''}`.trim();
  if (typecheck.status !== 0) {
    console.error('check-packed-consumer: FAIL (published declarations do not typecheck for a consumer)');
    console.error(output.split('\n').slice(0, 80).join('\n'));
    if (!keep) console.error('Re-run with --keep to inspect the extracted package.');
    process.exit(1);
  }
  console.log(`check-packed-consumer: ok (${filename} typechecks with skipLibCheck: false)`);
} finally {
  if (keep) console.log(`check-packed-consumer: kept ${work}`);
  else rmSync(work, { recursive: true, force: true });
}
