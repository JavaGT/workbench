import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findOverlap,
  isValidLaneName,
  isValidOwnedPath,
  pathsOverlap,
  staleness,
} from '../scripts/lane.mjs';

const SCRIPT = resolve(fileURLToPath(new URL('../scripts/lane.mjs', import.meta.url)));

function git(repo, args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
}

function run(repo, args, laneRoot = join(repo, 'lanes')) {
  return execFileSync(process.execPath, [SCRIPT, ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      WORKBENCH_REPO_ROOT: repo,
      WORKBENCH_LANES_ROOT: laneRoot,
      WORKBENCH_LANES_MAX_ACTIVE: '4',
      WORKBENCH_LANE_TTL_HOURS: '2',
    },
  });
}

function fixture(t) {
  const parent = mkdtempSync(join(tmpdir(), 'workbench-lanes-'));
  const repo = join(parent, 'repo');
  mkdirSync(repo);
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  git(repo, ['init', '-b', 'main']);
  git(repo, ['config', 'user.email', 'lane-test@example.test']);
  git(repo, ['config', 'user.name', 'Lane Test']);
  mkdirSync(join(repo, 'src'), { recursive: true });
  mkdirSync(join(repo, 'docs'), { recursive: true });
  writeFileSync(join(repo, 'src', 'one.txt'), 'one\n');
  writeFileSync(join(repo, 'docs', 'two.md'), 'two\n');
  git(repo, ['add', '.']);
  git(repo, ['commit', '-m', 'fixture']);
  return { repo, laneRoot: join(parent, 'workbench-lanes') };
}

test('lane names and owned paths reject ambiguous input', () => {
  assert.equal(isValidLaneName('docs-refresh'), true);
  assert.equal(isValidLaneName('../escape'), false);
  assert.equal(isValidOwnedPath('src/entity'), true);
  assert.equal(isValidOwnedPath('pnpm-workspace.yaml'), true);
  assert.equal(isValidOwnedPath('src/new-file.ts'), true);
  assert.equal(isValidOwnedPath('src/**'), false);
  assert.equal(isValidOwnedPath('/tmp/entity'), false);
  assert.equal(isValidOwnedPath('../escape'), false);
  assert.equal(isValidOwnedPath('src/../escape'), false);
  assert.equal(isValidOwnedPath('./src'), false);
  assert.equal(isValidOwnedPath('src/./one.txt'), false);
  assert.equal(isValidOwnedPath('src//one.txt'), false);
  assert.equal(isValidOwnedPath('src\\one.txt'), false);
  assert.equal(pathsOverlap('src', 'src/entity/query.ts'), true);
  assert.deepEqual(findOverlap(['src'], ['src/entity']), { a: 'src', b: 'src/entity' });
});

test('staleness reports missing trees, age, and drift', () => {
  assert.deepEqual(staleness({ ageSeconds: 60, behind: 0 }), { stale: false, reasons: [] });
  const result = staleness({ ageSeconds: 5400, behind: 41, worktreeMissing: true, branchMissing: true });
  assert.equal(result.stale, true);
  assert.equal(result.reasons.length, 4);
});

test('create, status, overlap refusal, and close preserve a lane receipt', (t) => {
  const { repo, laneRoot } = fixture(t);
  const created = run(repo, ['create', 'docs-refresh', '--owns', 'src', '--no-install'], laneRoot);
  assert.match(created, /lane 'docs-refresh' created/);
  assert.equal(existsSync(join(laneRoot, 'docs-refresh', 'src', 'one.txt')), true);

  const status = run(repo, ['status'], laneRoot);
  assert.match(status, /docs-refresh\s+active/);

  assert.throws(
    () => run(repo, ['create', 'overlap', '--owns', 'src/entity', '--no-install'], laneRoot),
    /owned paths overlap active lane/,
  );

  const linkedLane = join(laneRoot, 'docs-refresh');
  writeFileSync(join(linkedLane, 'docs', 'two.md'), 'changed\n');
  git(linkedLane, ['add', '.']);
  git(linkedLane, ['commit', '-m', 'outside owned path']);
  assert.throws(
    () => run(repo, ['close', 'docs-refresh', '--reason', 'should fail'], laneRoot),
    /outside its owned paths/,
  );
  assert.match(run(repo, ['extend', 'docs-refresh', '--owns', 'docs'], laneRoot), /owns extended/);
  const laneHead = git(linkedLane, ['rev-parse', 'HEAD']);

  const closed = run(repo, ['close', 'docs-refresh', '--reason', 'fixture lane complete'], laneRoot);
  assert.match(closed, /closed and archived at refs\/archive\/lane\/docs-refresh/);
  assert.equal(existsSync(join(laneRoot, 'docs-refresh')), false);
  assert.equal(git(repo, ['rev-parse', 'refs/archive/lane/docs-refresh']), laneHead);
  assert.match(run(repo, ['status'], laneRoot), /docs-refresh\s+closed/);
});

test('status resolves the main lane root when invoked inside a linked lane', (t) => {
  const { repo, laneRoot } = fixture(t);
  run(repo, ['create', 'root-check', '--owns', 'src', '--no-install'], laneRoot);
  const linkedLane = join(laneRoot, 'root-check');
  const env = { ...process.env };
  delete env.WORKBENCH_REPO_ROOT;
  delete env.WORKBENCH_LANES_ROOT;
  const output = execFileSync(process.execPath, [SCRIPT, 'status'], {
    cwd: linkedLane,
    encoding: 'utf8',
    env,
  });
  assert.match(output, /lane root: .*workbench-lanes/);
  assert.match(output, /root-check\s+active/);
});

test('extend claims brand-new root and nested files, and close accepts them in scope', (t) => {
  const { repo, laneRoot } = fixture(t);
  run(repo, ['create', 'brand-new', '--owns', 'src', '--no-install'], laneRoot);
  const linkedLane = join(laneRoot, 'brand-new');

  // pnpm-workspace.yaml cannot exist at the lane base (repo root); src/fresh.txt
  // is new but its parent directory src exists at the base.
  assert.match(
    run(repo, ['extend', 'brand-new', '--owns', 'pnpm-workspace.yaml', '--owns', 'src/fresh.txt'], laneRoot),
    /owns extended/,
  );
  assert.match(run(repo, ['status'], laneRoot), /pnpm-workspace\.yaml/);

  writeFileSync(join(linkedLane, 'pnpm-workspace.yaml'), 'packages: []\n');
  writeFileSync(join(linkedLane, 'src', 'fresh.txt'), 'fresh\n');
  git(linkedLane, ['add', '.']);
  git(linkedLane, ['commit', '-m', 'brand-new files']);
  const laneHead = git(linkedLane, ['rev-parse', 'HEAD']);

  assert.match(
    run(repo, ['close', 'brand-new', '--reason', 'new files complete'], laneRoot),
    /closed and archived at refs\/archive\/lane\/brand-new/,
  );
  assert.equal(git(repo, ['rev-parse', 'refs/archive/lane/brand-new']), laneHead);
});

test('create claims brand-new files, and close accepts them in scope', (t) => {
  const { repo, laneRoot } = fixture(t);
  run(repo, ['create', 'fresh', '--owns', 'new-root.yaml', '--owns', 'docs/fresh.md', '--no-install'], laneRoot);
  const linkedLane = join(laneRoot, 'fresh');

  writeFileSync(join(linkedLane, 'new-root.yaml'), 'fresh: true\n');
  writeFileSync(join(linkedLane, 'docs', 'fresh.md'), 'fresh\n');
  git(linkedLane, ['add', '.']);
  git(linkedLane, ['commit', '-m', 'created new files']);
  const laneHead = git(linkedLane, ['rev-parse', 'HEAD']);

  assert.match(run(repo, ['close', 'fresh', '--reason', 'fresh lane complete'], laneRoot), /closed and archived/);
  assert.equal(git(repo, ['rev-parse', 'refs/archive/lane/fresh']), laneHead);
});

test('new paths whose parent is missing or a file at the base stay refused', (t) => {
  const { repo, laneRoot } = fixture(t);
  run(repo, ['create', 'parent-check', '--owns', 'src', '--no-install'], laneRoot);

  assert.throws(
    () => run(repo, ['extend', 'parent-check', '--owns', 'nope/deep/file.txt'], laneRoot),
    /parent directory does not exist/,
  );
  assert.throws(
    () => run(repo, ['extend', 'parent-check', '--owns', 'src/one.txt/child.txt'], laneRoot),
    /parent directory does not exist/,
  );
  assert.throws(
    () => run(repo, ['create', 'missing-parent', '--owns', 'nope/deep/file.txt', '--no-install'], laneRoot),
    /parent directory does not exist/,
  );
});

test('overlap refusal covers brand-new paths against tracked and new ownership', (t) => {
  const { repo, laneRoot } = fixture(t);
  run(repo, ['create', 'alpha', '--owns', 'src', '--no-install'], laneRoot);
  run(repo, ['create', 'beta', '--owns', 'docs', '--no-install'], laneRoot);

  // New nested file under alpha's tracked directory overlaps alpha.
  assert.throws(
    () => run(repo, ['extend', 'beta', '--owns', 'src/fresh.txt'], laneRoot),
    /overlaps active lane 'alpha'/,
  );
  // New root file claimed by alpha cannot be claimed again by beta or a new lane.
  assert.match(run(repo, ['extend', 'alpha', '--owns', 'shared.yaml'], laneRoot), /owns extended/);
  assert.throws(
    () => run(repo, ['extend', 'beta', '--owns', 'shared.yaml'], laneRoot),
    /overlaps active lane 'alpha'/,
  );
  assert.throws(
    () => run(repo, ['create', 'gamma', '--owns', 'shared.yaml', '--no-install'], laneRoot),
    /owned paths overlap active lane 'alpha'/,
  );
  assert.throws(
    () => run(repo, ['create', 'gamma', '--owns', 'src/other.txt', '--no-install'], laneRoot),
    /owned paths overlap active lane 'alpha'/,
  );
});

test('traversal and absolute owned paths stay refused on create and extend', (t) => {
  const { repo, laneRoot } = fixture(t);
  run(repo, ['create', 'syntax-check', '--owns', 'src', '--no-install'], laneRoot);

  for (const badPath of ['../escape', 'src/../escape', '/tmp/escape', './src', 'src//one.txt']) {
    assert.throws(
      () => run(repo, ['extend', 'syntax-check', '--owns', badPath], laneRoot),
      /must be a literal repo-relative path/,
    );
    assert.throws(
      () => run(repo, ['create', 'bad-lane', '--owns', badPath, '--no-install'], laneRoot),
      /must be a literal repo-relative path/,
    );
  }
});

test('a non-owned commit still blocks close after claiming a brand-new file', (t) => {
  const { repo, laneRoot } = fixture(t);
  run(repo, ['create', 'scoped', '--owns', 'src', '--no-install'], laneRoot);
  assert.match(run(repo, ['extend', 'scoped', '--owns', 'brand-new.yaml'], laneRoot), /owns extended/);
  const linkedLane = join(laneRoot, 'scoped');

  writeFileSync(join(linkedLane, 'brand-new.yaml'), 'owned\n');
  writeFileSync(join(linkedLane, 'docs', 'two.md'), 'outside owned path\n');
  git(linkedLane, ['add', '.']);
  git(linkedLane, ['commit', '-m', 'mixed scope']);
  assert.throws(
    () => run(repo, ['close', 'scoped', '--reason', 'should fail'], laneRoot),
    /outside its owned paths/,
  );

  assert.match(run(repo, ['extend', 'scoped', '--owns', 'docs'], laneRoot), /owns extended/);
  assert.match(run(repo, ['close', 'scoped', '--reason', 'mixed scope complete'], laneRoot), /closed and archived/);
});

test('close does not attribute merged mainline changes to the lane', (t) => {
  const { repo, laneRoot } = fixture(t);
  run(repo, ['create', 'synced', '--owns', 'src', '--no-install'], laneRoot);
  const linkedLane = join(laneRoot, 'synced');

  // The lane makes its own in-scope change.
  writeFileSync(join(linkedLane, 'src', 'one.txt'), 'lane change\n');
  git(linkedLane, ['add', '.']);
  git(linkedLane, ['commit', '-m', 'in-scope lane change']);

  // Main moves on outside the lane's owned paths, and the lane syncs by
  // merging main in (the normal way to reduce drift). Those mainline
  // changes must not count as lane scope creep at close.
  writeFileSync(join(repo, 'docs', 'two.md'), 'mainline change\n');
  git(repo, ['add', '.']);
  git(repo, ['commit', '-m', 'mainline change outside lane ownership']);
  git(linkedLane, ['merge', 'main', '-m', 'merge main into lane']);

  // A further in-scope change after the merge stays attributed to the lane.
  writeFileSync(join(linkedLane, 'src', 'one.txt'), 'lane change after merge\n');
  git(linkedLane, ['add', '.']);
  git(linkedLane, ['commit', '-m', 'in-scope change after merge']);

  assert.match(
    run(repo, ['close', 'synced', '--reason', 'merged mainline is not lane scope creep'], laneRoot),
    /closed and archived at refs\/archive\/lane\/synced/,
  );
});
