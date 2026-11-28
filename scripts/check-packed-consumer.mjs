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
  AuthorizationAdapter,
  Principal,
  QueryPage,
  RegisteredAction,
  WorkbenchApp,
  WorkbenchClock,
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
  assertNoFrameworkTableSql,
  createBlobStore,
  declaredBlobField,
  defineSqliteSchema,
  emailSeam,
  noopTransport,
  parseCookies,
  readCommittedCursor,
  sessionCookie,
} from 'workbench/server';
import type {
  BunServerHandlers,
  BunServerHandlersOptions,
  EmailMessage,
  EmailSeam,
  EmailTransport,
  FetchAdapterRequest,
  FetchHandler,
  FetchHandlerOptions,
  HistoryReader,
  JobQueue,
  LiveDelivery,
  OperationalConsumerAdmin,
  PendingBlobClaim,
  PendingBlobKey,
  PendingBlobStager,
  ReceiptMetadata,
  SearchPlugin,
  SqliteSchemaResult,
  SqliteStorageDescription,
  StagedPendingBlob,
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

// Typed assertions: these fail if a public server declaration degrades to
// any/unknown or drops a runtime-supported input. @ts-expect-error lines
// fail when an invalid call compiles (the signature widened to any).
declare const db: WorkbenchDatabase;
declare const principal: Principal;
declare const adapter: AuthorizationAdapter;
declare const clock: WorkbenchClock;
declare const rateLimiter: ReturnType<typeof import('workbench').createKeyedRateLimiter>;
declare const request: Request;
declare const claim: PendingBlobClaim;
declare const stagedBlob: StagedPendingBlob;
declare const history: HistoryReader;

const cookies: Record<string, string> = parseCookies();
const fetchOptions: FetchHandlerOptions = {
  principalOf: (incoming: FetchAdapterRequest): Principal => {
    const url: string = incoming.url;
    void url;
    return principal;
  },
  db,
  rateLimiter,
  cors: { origins: ['https://example.test'] },
  authorization: adapter,
  trustedProxies: false,
  server: { requestIP: () => null },
};
const fetchHandler: FetchHandler = createFetchHandler(app, fetchOptions);
const fetchResponse: Promise<Response> = fetchHandler(request, { requestIP: () => null });

const bunOptions: BunServerHandlersOptions = {
  principalOf: async (incoming: FetchAdapterRequest): Promise<Principal> => {
    const raw: FetchAdapterRequest = incoming.raw;
    void raw;
    return principal;
  },
  fetchOptions,
  authorization: adapter,
};
const bunHandlers: BunServerHandlers = createBunServerHandlers(app, bunOptions);
const bunResponse: Promise<Response | undefined> = bunHandlers.fetch(request, { upgrade: () => true });

const emailTransport: EmailTransport = async (msg: EmailMessage) => { void msg.to; };
const email: EmailSeam = emailSeam({ transport: emailTransport });
const noop: EmailTransport = noopTransport;
const claimKey: PendingBlobKey = claim.pendingKey;
const stagedKey: PendingBlobKey = stagedBlob.pendingKey;

const queue: JobQueue = createJobQueue({ db, sharedSecret: 'secret', clock });
const blobStore = createBlobStore({ db, lowDiskHeadroomBytes: 1024, maxBytes: 4096 });
const live: LiveDelivery = createLiveDelivery({ db, entities: new Map(), mayVerb: () => true, authorization: adapter });
const receiptRef = history.readReceipt({ scope: 's', actionId: 'a', principal }).then((receipt) => {
  if (!receipt) return;
  const ref: { scope: string; seq: number } = receipt.eventRefs[0];
  void ref;
});
const historyEvents = history.readCommittedHistory({ scope: 's', principal }).then((result) => {
  const first: Record<string, unknown> | undefined = result.events[0];
  void first;
});

void [cookies, fetchResponse, bunResponse, email, noop, claimKey, stagedKey, queue, blobStore, live, receiptRef, historyEvents];

// @ts-expect-error createFetchHandler requires a WorkbenchApp, not any object
createFetchHandler({ notAnApp: true });
// @ts-expect-error principalOf sees a FetchAdapterRequest, not any
createFetchHandler(app, { principalOf: (incoming) => incoming.notAField });
// @ts-expect-error cors origins are strings
createFetchHandler(app, { cors: { origins: [42] } });
// @ts-expect-error the Web Fetch server argument is typed
fetchHandler(request, 42);
// @ts-expect-error defineSqliteSchema requires name and tables
defineSqliteSchema({});
// @ts-expect-error table declarations are typed, not unknown fields
defineSqliteSchema({ name: 'x', tables: [{ name: 1 }] });
// @ts-expect-error declaredBlobField takes a DeclaredBlobField
declaredBlobField({ nope: true });
// @ts-expect-error assertNoFrameworkTableSql takes a string
assertNoFrameworkTableSql(42);
// @ts-expect-error pending blob keys are branded, not raw strings
const badClaim: PendingBlobClaim = { pendingKey: 'raw', claimToken: 'raw' };
// @ts-expect-error createBlobStore bytes is a ByteStore, not any
createBlobStore({ db, bytes: 42 });
// @ts-expect-error JobQueue.enqueue principal is a Principal, not unknown
queue.enqueue({ kind: 'x', principal: 42 });
// @ts-expect-error createLiveDelivery authorization is an AuthorizationAdapter, not any
createLiveDelivery({ db, entities: new Map(), mayVerb: () => true, authorization: 'nope' });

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
