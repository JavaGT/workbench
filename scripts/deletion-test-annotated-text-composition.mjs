// Temporary-copy deletion harness for the composite annotated-text seam
// (scope#992 Finding 8). Mutates copies only; the worktree is never edited.

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const MUTATIONS = [
  {
    name: 'remove-v15-version-gate',
    expected: 'retired v15 fixture rejects fail-closed at the single version gate',
    test: 'test/annotated-text-operated-normalization.test.mjs',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/annotated-text-operated-event.mjs');
      const source = readFileSync(path, 'utf8');
      // The single version gate must keep v15 outside the replayable set.
      const needle = 'if (version !== 14 && version !== 16) {';
      if (!source.includes(needle)) throw new Error('operated version gate is missing');
      writeFileSync(path, source.replace(
        needle,
        'if (version !== 14 && version !== 15 && version !== 16) {',
      ));
    },
  },
  {
    name: 'sparse-region-postimage',
    expected: 'region witness disagrees with operated event',
    test: 'test/annotated-text-region-postimage.test.mjs',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/annotated-text-projection.mjs');
      const source = readFileSync(path, 'utf8');
      const needle = 'postimage = reduceRegionPostimage({';
      if (!source.includes(needle)) throw new Error('reduceRegionPostimage call is missing');
      writeFileSync(path, source.replace(
        needle,
        `postimage = {
      annotations: [],
      affectedIds: canonical.affectedIds,
      emptied: [],
      beforeDigest: canonical.beforeDigest,
      afterDigest: canonical.afterDigest,
    };
    void reduceRegionPostimage; void ({`,
      ));
    },
  },
  {
    name: 'remove-snapshot-cycle-budget',
    expected: 'snapshot recovery exceeded four attempts in one cycle',
    test: 'test/annotated-text-snapshot-cycle-budget-deletion.test.mjs',
    mutate(copyRoot) {
      const guards = [
        ['public/workbench-client-delivery-ops-1.mjs', 'if (S.snapshotRecoveryCycle && S.snapshotRecoveryCycle.attempts >= S.MAX_SNAPSHOT_BOOTSTRAPS_PER_CYCLE) {'],
        ['public/workbench-client-delivery-ops-3.mjs', 'if (S.snapshotRecoveryCycle.attempts >= S.MAX_SNAPSHOT_BOOTSTRAPS_PER_CYCLE) {'],
      ];
      for (const [relative, needle] of guards) {
        const path = join(copyRoot, relative);
        const source = readFileSync(path, 'utf8');
        if (!source.includes(needle)) throw new Error(`snapshot cycle budget guard is missing: ${relative}`);
        writeFileSync(path, source.replace(needle, needle.replace('if (', 'if (false && ')));
      }
    },
  },
  {
    name: 'remove-operation-declaration',
    expected: 'undeclared annotated operation was admitted',
    test: 'test/annotated-text-composite-deletion.test.mjs',
    testNamePattern: 'undeclared operation remains undeclared',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/annotated-text-kernel.mjs');
      const source = readFileSync(path, 'utf8');
      const needle = 'const operations = declaration.operations === undefined ? [] : declaration.operations;';
      if (!source.includes(needle)) throw new Error('operations declaration read is missing');
      writeFileSync(path, source.replace(needle, 'const operations = [];'));
    },
  },
  {
    name: 'bypass-field-readmission',
    expected: 'revoked field writer committed composite operation',
    test: 'test/annotated-text-composite-deletion.test.mjs',
    testNamePattern: 'revoked field writer is denied',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/annotated-text-region-operation.mjs');
      const source = readFileSync(path, 'utf8');
      const needle = /await authorizeFieldOp\([^;]+\);/;
      if (!needle.test(source)) throw new Error('transaction-bound field admission call is missing');
      writeFileSync(path, source.replace(needle, 'await (async () => {})();'));
    },
  },
  {
    name: 'trust-returned-application-transition',
    expected: 'semantically divergent application fact was accepted',
    test: 'test/annotated-text-composite-deletion.test.mjs',
    testNamePattern: 'semantically divergent application fact is rejected',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/annotated-text-kernel.mjs');
      const source = readFileSync(path, 'utf8');
      const needle = 'if (canonicalJsonEqual(before, after)) {';
      if (!source.includes(needle)) throw new Error('origin transition differ gate is missing');
      writeFileSync(path, source.replace(needle, 'if (false && canonicalJsonEqual(before, after)) {'));
    },
  },
  {
    name: 'remove-compound-private-fact-canonicalizer',
    expected: 'valid compound envelope did not reach _PrivateActionFact',
    test: 'test/annotated-text-composite-deletion.test.mjs',
    testNamePattern: 'a valid compound envelope reaches',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/post-commit-effects.mjs');
      const source = readFileSync(path, 'utf8');
      const needle = 'if (compoundKindOf(fact) !== null) {';
      if (!source.includes(needle)) throw new Error('compound canonicalPrivateFact branch is missing');
      writeFileSync(path, source.replace(needle, 'if (false && compoundKindOf(fact) !== null) {'));
    },
  },
  // ---- W1b v16 durable-witness mutations (#149 / #148 rev 2) ----
  {
    name: 'w1b-remove-v16-stored-canonicalizer',
    expected: 'appendEvents admits only exact frozen v16 envelopes',
    test: 'test/annotated-text-operated-v16.test.mjs',
    testNamePattern: 'appendEvents admits only exact frozen v16 envelopes',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/committed-log.mjs');
      const source = readFileSync(path, 'utf8');
      // Disables exact-envelope admission entirely: clones then fall through
      // to plain stringify and the hostile identity test must fail.
      const needle = 'if (hasV16Version(data)) {';
      if (!source.includes(needle)) throw new Error('v16 eventData gate is missing');
      writeFileSync(path, source.replace(
        needle,
        "if (false && data && typeof data === 'object' && !Array.isArray(data) && data.version === 16) {",
      ));
    },
  },
  {
    name: 'w1b-accept-v16-duplicate-key',
    // Disables the byte-identity reserialize check. JSON.parse alone accepts
    // duplicate keys last-key-wins, so the malformed-bytes test must fail.
    expected: 'malformed stored bytes fail closed',
    test: 'test/annotated-text-operated-v16.test.mjs',
    testNamePattern: 'malformed stored bytes fail closed',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/annotated-text-operated-event.mjs');
      const source = readFileSync(path, 'utf8');
      const reserNeedle = 'if (reserialized !== raw) {';
      if (!source.includes(reserNeedle)) throw new Error('canonical reserialize check is missing');
      const next = source.replace(reserNeedle, 'if (false && reserialized !== raw) {');
      writeFileSync(path, next);
    },
  },
  {
    name: 'drop-v16-finalization-identity',
    expected: 'marked frozen event data retained its identity',
    test: 'test/now-token.test.mjs',
    testNamePattern: 'marked frozen data retains identity',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/pipeline-event-core.mjs');
      const source = readFileSync(path, 'utf8');
      const needle = "if (value !== null && typeof value === 'object' && preservedEventDataIdentities.has(value)) return value;";
      if (!source.includes(needle)) throw new Error('preserved event data identity check is missing');
      writeFileSync(path, source.replace(needle, 'if (false) return value;'));
    },
  },
  {
    name: 'accept-unmarked-v16-serialization',
    expected: 'unmarked serialization hooks and rawJSON cannot forge an admitted v16 envelope',
    test: 'test/annotated-text-operated-v16.test.mjs',
    testNamePattern: 'unmarked serialization hooks and rawJSON',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/committed-log.mjs');
      const source = readFileSync(path, 'utf8');
      const needle = 'if (hasV16Version(probe)) rejectV16Admission();';
      if (!source.includes(needle)) throw new Error('serialized v16 admission guard is missing');
      writeFileSync(path, source.replace(needle, 'if (false && hasV16Version(probe)) rejectV16Admission();'));
    },
  },
  {
    name: 'remove-v16-log-replay-guard',
    expected: 'same identity replay rejects with zero writes',
    test: 'test/annotated-text-operated-v16.test.mjs',
    testNamePattern: 'same identity replay rejects',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/committed-log.mjs');
      const source = readFileSync(path, 'utf8');
      const needle = /if \(serializeV16OperatedEvent\(parsed\s*\) === canonical\) rejectV16Admission\(\);/;
      if (!needle.test(source)) throw new Error('v16 _Log replay guard is missing');
      writeFileSync(path, source.replace(needle, 'if (false && serializeV16OperatedEvent(parsed) === canonical) rejectV16Admission();'));
    },
  },
  {
    name: 'restore-v16-nonce-symbol',
    expected: 'retired v16 admission capability symbol remains: v16AdmissionNonce',
    kind: 'checker',
    test: 'scripts/check-annotated-text-single-authority.mjs',
    mutate(copyRoot) {
      const path = join(copyRoot, 'src/annotated-text-operated-event.ts');
      const source = readFileSync(path, 'utf8');
      if (/\bv16AdmissionNonce\b/.test(source)) throw new Error('retired nonce symbol already present');
      writeFileSync(path, `${source}\nexport function v16AdmissionNonce() { return 'forged'; }\n`);
    },
  },
  {
    name: 'w1b-remove-v16-witness-completeness',
    expected: 'tampered witness fields reject with zero writes',
    test: 'test/annotated-text-operated-v16.test.mjs',
    testNamePattern: 'tampered witness fields reject with zero writes',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/annotated-text-projection.mjs');
      const source = readFileSync(path, 'utf8');
      const needle = 'JSON.stringify(closure) !== JSON.stringify(canonical.witnessBefore)';
      if (!source.includes(needle)) throw new Error('before-witness equality check is missing');
      writeFileSync(path, source.replace(needle, 'false'));
    },
  },
  {
    name: 'w1b-omit-reverse-protector',
    // With pruning disabled the planner's own completeness gate rejects the
    // dangling edge before any event exists — defense-in-depth in action.
    expected: 'region witness disagrees with operated event',
    test: 'test/annotated-text-operated-v16.test.mjs',
    testNamePattern: 'topology-changing committed event is ordinary v16',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/annotated-text-region-reducer.mjs');
      const source = readFileSync(path, 'utf8');
      const needle = 'function pruneRemovedTargets(images';
      if (!source.includes(needle)) throw new Error('dangling-edge pruning is missing');
      writeFileSync(path, source.replace(
        needle,
        'function pruneRemovedTargets(images',
      ).replace(
        "if (!image.protectedTargetIds.some((targetId) => removedIds.has(targetId))) return image;",
        'if (true) return image;',
      ));
    },
  },
  {
    name: 'w1b-trust-v16-resolved-offset',
    expected: 'forged after-digest writes nothing',
    test: 'test/annotated-text-region-postimage.test.mjs',
    testNamePattern: 'forged after-digest writes nothing',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/annotated-text-projection.mjs');
      const source = readFileSync(path, 'utf8');
      const needle = 'if (postimage.afterDigest !== canonical.afterDigest)';
      if (!source.includes(needle)) throw new Error('afterDigest verification is missing');
      writeFileSync(path, source.replace(needle, 'if (false && postimage.afterDigest !== canonical.afterDigest)'));
    },
  },
  {
    name: 'w1b-emit-legacy-from-region-policy',
    // Rewires the compiled region policy to the legacy v14 constructor; the
    // static v16-emitter assertion must fail with its exact message.
    expected: 'region policy must emit v16',
    test: 'test/annotated-text-operated-v16.test.mjs',
    testNamePattern: 'nothing new-emits them',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/annotated-text-region-operation.mjs');
      const source = readFileSync(path, 'utf8');
      // Match the constructor statement regardless of its admission identity.
      const needle = /const \{ event: envelope, eventDataText \} = constructV16RegionEvent\(plan[\s\S]*?\}\);/;
      if (!needle.test(source)) throw new Error('v16 emission call is missing');
      writeFileSync(path, source
        .replace(needle, 'const envelope = constructV14OperatedEvent(plan); void eventDataText;')
        .replace("import { constructV16RegionEvent } from './annotated-text-operated-event.mjs';", "import { constructV14OperatedEvent } from './annotated-text-operated-event.mjs';"));
    },
  },
{
    name: 'remove-contribution-policy',
    expected: 'compound action remained history eligible without its policy',
    test: 'test/annotated-text-composite-deletion.test.mjs',
    testNamePattern: 'a composed action is a history barrier when its contribution policy is removed',
    mutate(copyRoot) {
      const path = join(copyRoot, 'build/kernel.mjs');
      const source = readFileSync(path, 'utf8');
      const needle = 'policies: [...annotatedKernel.nativeInsertPolicies, ...compoundPolicies],';
      if (!source.includes(needle)) throw new Error('registry compound-policy assembly is missing');
      writeFileSync(path, source.replace(
        needle,
        'policies: [...annotatedKernel.nativeInsertPolicies],',
      ));
    },
  },
  {
    name: 'restore-v16-capability-frame',
    expected: 'retired v16 admission capability symbol remains: v16Capability',
    kind: 'checker',
    test: 'scripts/check-annotated-text-single-authority.mjs',
    mutate(copyRoot) {
      const path = join(copyRoot, 'src/pipeline-event-core.ts');
      const source = readFileSync(path, 'utf8');
      if (/\bv16Capability\b/.test(source)) throw new Error('retired capability frame already present');
      writeFileSync(path, `${source}\nconst v16Capability = null;\n`);
    },
  },
  {
    name: 'escape-retired-v16-claim-table',
    expected: 'retired v16 capability claim table escaped its reserved-name authority: src/committed-log.ts',
    kind: 'checker',
    test: 'scripts/check-annotated-text-single-authority.mjs',
    mutate(copyRoot) {
      const path = join(copyRoot, 'src/committed-log.ts');
      const source = readFileSync(path, 'utf8');
      if (source.includes('_V16CapabilityClaim')) throw new Error('retired claim table already present');
      writeFileSync(path, `${source}\nconst retiredClaimTable = '_V16CapabilityClaim';\n`);
    },
  },
];

function copyTree(copyRoot) {
  // Temporary copies live outside the package tree; keep ESM dependency
  // resolution attached to this checkout's installed dependencies.
  symlinkSync(join(root, 'node_modules'), join(copyRoot, 'node_modules'), 'dir');
  cpSync(join(root, 'build'), join(copyRoot, 'build'), { recursive: true });
  cpSync(join(root, 'public'), join(copyRoot, 'public'), { recursive: true });
  // #145 S6: copy the authored src + the single-authority checker so the
  // retire/boundary CI rules run against the mutated copy too.
  cpSync(join(root, 'src'), join(copyRoot, 'src'), { recursive: true });
  // The generated types/ tree exists only on the declaration-generation
  // stack; main carries hand-maintained root .d.ts files (copied below).
  if (existsSync(join(root, 'types'))) {
    cpSync(join(root, 'types'), join(copyRoot, 'types'), { recursive: true });
  }
  mkdirSync(join(copyRoot, 'scripts'), { recursive: true });
  cpSync(join(root, 'scripts/check-annotated-text-single-authority.mjs'), join(copyRoot, 'scripts/check-annotated-text-single-authority.mjs'));
  if (existsSync(join(root, 'index.d.ts'))) {
    cpSync(join(root, 'index.d.ts'), join(copyRoot, 'index.d.ts'));
  }
  const tests = [
    'test/annotated-text-operated-normalization.test.mjs',
    'test/annotated-text-operated-v16.test.mjs',
    'test/now-token.test.mjs',
    'test/annotated-text-region-postimage.test.mjs',
    'test/annotated-text-snapshot-recovery-budget.test.mjs',
    'test/annotated-text-snapshot-cycle-budget-deletion.test.mjs',
    'test/annotated-text-authoring-fixture.mjs',
    'test/annotated-text-composite-deletion.test.mjs',
    'test/fixtures/annotated-text-operated',
  ];
  for (const rel of tests) {
    const from = join(root, rel);
    if (!existsSync(from)) continue;
    const to = join(copyRoot, rel);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to, { recursive: true });
  }
}

function runMutation(mutation) {
  const copyRoot = mkdtempSync(join(tmpdir(), `wb-at-del-${mutation.name}-`));
  try {
    copyTree(copyRoot);
    mutation.mutate(copyRoot);
    if (mutation.kind === 'checker') {
      // The static single-authority gate is the "test": the injected retired
      // symbol / patience import must trip the retire/boundary rules.
      const checkerPath = join(copyRoot, 'scripts/check-annotated-text-single-authority.mjs');
      if (!existsSync(checkerPath)) throw new Error(`checker missing: ${checkerPath}`);
      const result = spawnSync(process.execPath, [checkerPath], {
        cwd: copyRoot,
        encoding: 'utf8',
        env: process.env,
      });
      const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
      if (result.status === 0) {
        throw new Error(`deletion test unexpectedly survived: ${mutation.name}`);
      }
      if (!output.includes(mutation.expected)) {
        throw new Error(
          `deletion test ${mutation.name} failed without signature '${mutation.expected}'\n${output.slice(-4000)}`,
        );
      }
      console.log(`ok ${mutation.name}`);
      return;
    }
    const testPath = join(copyRoot, mutation.test);
    if (!existsSync(testPath)) throw new Error(`focused test missing: ${mutation.test}`);
    const args = ['--test', '--test-force-exit', '--test-timeout=30000'];
    if (mutation.testNamePattern) args.push(`--test-name-pattern=${mutation.testNamePattern}`);
    args.push(testPath);
    const result = spawnSync(process.execPath, args, {
      cwd: copyRoot,
      encoding: 'utf8',
      env: process.env,
    });
    const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
    if (result.status === 0) {
      throw new Error(`deletion test unexpectedly survived: ${mutation.name}`);
    }
    if (!output.includes(mutation.expected)) {
      throw new Error(
        `deletion test ${mutation.name} failed without signature '${mutation.expected}'\n${output.slice(-4000)}`,
      );
    }
    console.log(`ok ${mutation.name}`);
  } finally {
    rmSync(copyRoot, { recursive: true, force: true });
  }
}

const requested = process.argv.slice(2);
const selected = requested.length ? MUTATIONS.filter((mutation) => requested.includes(mutation.name)) : MUTATIONS;
if (requested.length && selected.length !== requested.length) {
  const known = new Set(MUTATIONS.map((mutation) => mutation.name));
  const unknown = requested.filter((name) => !known.has(name));
  throw new Error(`unknown deletion mutation: ${unknown.join(', ')}`);
}
for (const mutation of selected) runMutation(mutation);
console.log('annotated-text composition deletion tests: ok');
