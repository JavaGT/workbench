// Check that test coverage meets the minimum threshold.
// Usage: bun scripts/check-coverage.mjs [threshold]  (default 85 — the
// single threshold source for local and CI coverage)

import { closeSync, globSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const MAX_FAILURE_CHARS = 12_000;
const MAX_FAILURE_LINES = 80;
const keepLog = process.env.WORKBENCH_KEEP_TEST_LOGS === '1';
const deadlineMs = (() => {
  const v = Number(process.env.WORKBENCH_TEST_DEADLINE_MS ?? 20 * 60_000);
  return Number.isFinite(v) && v > 0 ? v : 20 * 60_000;
})();

const threshold = Number.parseFloat(process.argv[2] ?? '85');
if (Number.isNaN(threshold)) {
  console.error('Usage: bun scripts/check-coverage.mjs [threshold]');
  process.exit(2);
}

const logDirectory = mkdtempSync(join(tmpdir(), 'workbench-coverage-'));
const logPath = join(logDirectory, 'node-test.log');
const output = openSync(logPath, 'w');
const started = performance.now();
// Same file universe as scripts/run-tests.mjs (browser spec excluded).
const testFiles = [...globSync('test/**/*.test.mjs'), ...globSync('scripts/**/*.test.mjs')].filter((file) => !file.startsWith('test/browser/'));
const child = spawn(process.execPath, [
  'test',
  '--coverage',
  '--isolate',
  '--expose-gc',
  '--timeout', '30000',
  ...testFiles,
], {
  cwd: process.cwd(),
  env: process.env,
  stdio: ['ignore', output, output],
  detached: process.platform !== 'win32',
});

const result = await new Promise((resolve) => {
  let settled = false;
  let timedOut = false;
  const stopChild = (signal) => {
    try { process.kill(-child.pid, signal); } catch { child.kill(signal); }
  };
  const timer = setTimeout(() => {
    timedOut = true;
    stopChild('SIGTERM');
    setTimeout(() => stopChild('SIGKILL'), 5_000).unref?.();
  }, deadlineMs);
  const finish = (value) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    resolve({ ...value, timedOut });
  };
  child.once('error', (error) => finish({ error }));
  child.once('close', (code, signal) => finish({ code: timedOut ? 124 : code, signal }));
});
closeSync(output);

const seconds = ((performance.now() - started) / 1000).toFixed(1);
const log = readFileSync(logPath, 'utf8');
if (result.code !== 0 || result.error) {
  console.error(`FAIL bun test --coverage (${seconds}s${result.signal ? `, signal ${result.signal}` : ''})`);
  if (result.error) console.error(result.error.message);
  if (result.timedOut) console.error(`Command exceeded its ${deadlineMs}ms deadline; sent SIGTERM, then SIGKILL after 5s if needed.`);

  const logLines = log.split('\n');
  const failLines = logLines.filter((line) => /^\(fail\)|AssertionError|error:/.test(line));
  const relevant = [...failLines.slice(0, 40), ...(failLines.length ? ['...'] : []), ...logLines.slice(-MAX_FAILURE_LINES)].join('\n');
  const excerpt = relevant.slice(0, MAX_FAILURE_CHARS);
  if (excerpt) console.error(excerpt);
  if (excerpt.length < relevant.length) console.error('... failure output truncated; inspect the full log for all failures.');
  console.error(`Full log: ${logPath}`);

  if (result.timedOut) {
    process.exitCode = 124;
  } else if (result.signal) {
    process.kill(process.pid, result.signal);
  } else {
    process.exitCode = result.code ?? 1;
  }
} else {
  // Bun coverage table: "All files | % Funcs | % Lines | ..." (stderr,
  // captured in the same log). Group 1 is the % Lines column.
  const match = log.match(/^All files\s+\|\s+[\d.]+\s+\|\s+([\d.]+)/m);
  if (!match) {
    console.error('Could not find "all files" coverage line in test output.');
    console.error(`Full log: ${logPath}`);
    process.exitCode = 1;
  } else {
    const pct = Number.parseFloat(match[1]);
    console.log(`Coverage: ${pct.toFixed(2)}% (threshold: ${threshold}%)`);

    if (pct < threshold) {
      console.error(`Coverage ${pct.toFixed(2)}% is below threshold ${threshold}%.`);
      console.error(`Full log: ${logPath}`);
      process.exitCode = 1;
    } else {
      console.log(`PASS bun test --coverage (${seconds}s)`);
      if (keepLog) {
        console.log(`Full log: ${logPath}`);
      } else {
        rmSync(logDirectory, { recursive: true, force: true });
      }
      process.exitCode = 0;
    }
  }
}
