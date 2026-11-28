// Shape-fidelity gate for the generated `workbench/server` declaration.
//
// `check:dts-parity` verifies runtime export names and compares the hand-written
// `index`/`client` baselines. This gate focuses on the server surface generated
// in B1: a curated set of public declarations must keep their legacy shapes,
// and the generated public declarations must not degrade typed parameters or
// results to `any`/`unknown`. It runs with the other mechanical guards in
// `verify:concise`, so a future refactor cannot silently reintroduce the
// broad signatures this slice removed.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSurface, stripComments } from './check-dts-parity.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const current = 'src/server.d.ts';
const legacy = 'test/fixtures/legacy-declarations/server.d.ts';

// Names whose full shape is expected to match the legacy baseline exactly.
// Other generated names legitimately inherit richer implementation shapes.
const EXACT_NAMES = Object.freeze([
  'assertNoFrameworkTableSql',
  'CancelJobResult',
  'createBunServerHandlers',
  'createHistoryReader',
  'createInvitationApi',
  'createJobQueue',
  'createLiveDelivery',
  'declaredBlobField',
  'emailSeam',
  'EmailMessage',
  'EmailSeam',
  'EmailTransport',
  'HistoryReader',
  'InvitationApi',
  'noopTransport',
  'operationalConsumerAdmin',
  'parseCookies',
  'PendingBlobClaim',
  'PendingBlobKey',
  'PendingBlobStager',
  'pendingBlobStager',
  'ReceiptMetadata',
  'StagedPendingBlob',
  'SubmitResultOk',
]);

// Banned in the generated public declarations: these are the exact degradations
// the old implementation re-exports carried. `unknown` is allowed where the
// legacy contract deliberately used it (opaque payloads, reasons, log lines).
const FORBIDDEN = Object.freeze([
  { label: 'public `any`', pattern: /\bany\b/ },
  { label: '`app: any`', pattern: /\bapp\s*:\s*any\b/ },
  { label: '`request: any`', pattern: /\brequest\s*:\s*any\b/ },
  { label: '`server?: any`', pattern: /\bserver\s*\?\s*:\s*any\b/ },
  { label: '`authorization?: unknown`', pattern: /authorization\s*\?\s*:\s*unknown\b/ },
  { label: '`principal?: unknown`', pattern: /principal\s*\?\s*:\s*unknown\b/ },
  { label: '`eventRefs: unknown`', pattern: /eventRefs\s*:\s*unknown\b/ },
  { label: '`events: readonly unknown[]`', pattern: /events\s*:\s*readonly\s+unknown\s*\[\s*\]/ },
  { label: 'required `bytes: ByteStore`', pattern: /bytes\s*:\s*(?:import\([^)]*\)\s*)?ByteStore\s*[;,]/ },
]);

// Required typed fragments in the generated public declarations. Each one
// corresponds to a degradation the packed-consumer assertions also exercise.
const REQUIRED = Object.freeze([
  { label: 'typed createFetchHandler app', pattern: /createFetchHandler\s*\(\s*app\s*:\s*WorkbenchApp\s*,\s*options\s*\?\s*:\s*FetchHandlerOptions\s*\)/ },
  { label: 'typed createBunServerHandlers app', pattern: /createBunServerHandlers\s*\(\s*app\s*:\s*WorkbenchApp\s*,\s*options\s*\?\s*:\s*BunServerHandlersOptions\s*\)/ },
  { label: 'FetchHandlerOptions.principalOf', pattern: /principalOf\s*\?\s*:\s*\(\s*request\s*:\s*FetchAdapterRequest\s*\)\s*=>\s*Principal/ },
  { label: 'FetchHandlerOptions.db', pattern: /db\s*\?\s*:\s*WorkbenchDatabase/ },
  { label: 'FetchHandlerOptions.rateLimiter', pattern: /rateLimiter\s*\?\s*:/ },
  { label: 'FetchHandlerOptions.cors origins', pattern: /cors\s*\?\s*:\s*\{\s*origins\s*:\s*readonly\s+string\s*\[\s*\]\s*;?\s*\}/ },
  { label: 'FetchHandlerOptions.authorization', pattern: /authorization\s*\?\s*:\s*AuthorizationAdapter/ },
  { label: 'FetchHandlerOptions.trustedProxies', pattern: /trustedProxies\s*\?\s*:/ },
  { label: 'FetchHandlerOptions.server', pattern: /server\s*\?\s*:\s*FetchHandlerServer/ },
  { label: 'typed FetchHandler.server', pattern: /FetchHandler\s*=\s*\(\s*request\s*:\s*Request\s*,\s*server\s*\?\s*:\s*FetchHandlerServer/ },
  { label: 'typed BunServerHandlersOptions.principalOf', pattern: /principalOf\s*\?\s*:\s*\(\s*request\s*:\s*FetchAdapterRequest\s*\)\s*=>\s*Principal\s*\|\s*Promise/ },
  { label: 'FetchAdapterRequest implementation fields', pattern: /readonly\s+readableEnded\s*:\s*boolean[\s\S]*readonly\s+raw\s*:\s*FetchAdapterRequest[\s\S]*pause\s*\(\s*\)\s*:\s*FetchAdapterRequest[\s\S]*resume\s*\(\s*\)\s*:\s*FetchAdapterRequest[\s\S]*destroy\s*\(/ },
  { label: 'defineSqliteSchema required name', pattern: /defineSqliteSchema\s*\(\s*spec\s*:\s*\{\s*name\s*:\s*string\s*;/ },
  { label: 'defineSqliteSchema required tables', pattern: /tables\s*:\s*readonly\s+import\([^)]*\)\.TableDeclaration\s*\[\s*\]/ },
  { label: 'createJobQueue.clock', pattern: /clock\s*\?\s*:\s*Clock/ },
  { label: 'JobQueue.enqueue principal', pattern: /principal\s*\?\s*:\s*Principal/ },
  { label: 'createBlobStore optional bytes', pattern: /bytes\s*\?\s*:\s*import\([^)]*\)\.ByteStore/ },
  { label: 'createBlobStore lowDiskHeadroomBytes', pattern: /lowDiskHeadroomBytes\s*\?\s*:\s*number/ },
  { label: 'createBlobStore maxBytes', pattern: /maxBytes\s*\?\s*:\s*number/ },
  { label: 'typed createLiveDelivery.authorization', pattern: /authorization\s*\?\s*:\s*AuthorizationAdapter/ },
]);

export function checkServerShape() {
  const failures = [];
  if (!existsSync(join(root, current)) || !existsSync(join(root, legacy))) {
    return { failures: [`${current} or ${legacy} is missing`], compared: 0 };
  }
  const currentSurface = buildSurface(current, new Map(), new Set(), 'src');
  const legacySurface = buildSurface(legacy, new Map(), new Set(), 'src');
  for (const name of EXACT_NAMES) {
    if (!legacySurface.has(name) || !currentSurface.has(name)) {
      failures.push(`${name}: export is missing from ${current} or the legacy baseline`);
    } else if (legacySurface.get(name) !== currentSurface.get(name)) {
      failures.push(`${name}: shape differs from the legacy baseline`);
    }
  }

  const publicSources = [
    'types/public/server.d.ts',
    'types/public/server-contracts.d.ts',
    'types/public/server-transport-contracts.d.ts',
  ];
  let source = '';
  for (const file of publicSources) {
    if (!existsSync(join(root, file))) {
      failures.push(`${file}: generated public declaration is missing`);
      continue;
    }
    source += `${readFileSync(join(root, file), 'utf8')}\n`;
  }
  const code = stripComments(source).replace(/\s+/g, ' ');
  for (const { label, pattern } of FORBIDDEN) {
    if (pattern.test(code)) failures.push(`generated public declaration contains ${label}`);
  }
  for (const { label, pattern } of REQUIRED) {
    if (!pattern.test(code)) failures.push(`generated public declaration lost ${label}`);
  }
  return { failures, compared: EXACT_NAMES.length };
}

const invokedAsMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedAsMain) {
  const { failures, compared } = checkServerShape();
  if (failures.length > 0) {
    console.error(`check-server-shape: FAIL (${failures.length} violation(s))`);
    for (const failure of failures) console.error(`  ${failure}`);
    process.exit(1);
  }
  console.log(`check-server-shape: ok (${compared} exact legacy shapes, no public any/unknown degradation)`);
}
