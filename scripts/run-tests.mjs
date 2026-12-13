import { closeSync, globSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const MAX_FAILURE_CHARS = 12_000;
const MAX_FAILURE_LINES = 80;
const DEFAULT_DEADLINE_MS = 20 * 60_000;
const DEFAULT_KILL_GRACE_MS = 5_000;
const keepLog = process.env.WORKBENCH_KEEP_TEST_LOGS === '1';

function configuredMilliseconds(name, fallback) {
	const value = process.env[name];
	if (value === undefined) return fallback;
	const milliseconds = Number(value);
	if (!Number.isFinite(milliseconds) || milliseconds <= 0) {
		throw new Error(`${name} must be a positive number of milliseconds`);
	}
	return milliseconds;
}

let deadlineMs;
let killGraceMs;
try {
	deadlineMs = configuredMilliseconds('WORKBENCH_TEST_DEADLINE_MS', DEFAULT_DEADLINE_MS);
	killGraceMs = configuredMilliseconds('WORKBENCH_TEST_KILL_GRACE_MS', DEFAULT_KILL_GRACE_MS);
} catch (error) {
	console.error(error.message);
	process.exit(2);
}

const logDirectory = mkdtempSync(join(tmpdir(), 'workbench-test-'));
const logPath = join(logDirectory, 'node-test.log');
const output = openSync(logPath, 'w');
const started = performance.now();
const testFiles = [...globSync('test/**/*.test.mjs'), ...globSync('scripts/**/*.test.mjs')].filter((file) => !file.startsWith('test/browser/'));

function stop(child, signal) {
	if (child.pid === undefined) return;
	if (process.platform === 'win32') {
		const args = ['/pid', String(child.pid), '/t'];
		if (signal === 'SIGKILL') args.push('/f');
		const taskkill = spawn('taskkill.exe', args, { stdio: 'ignore', windowsHide: true });
		taskkill.once('error', () => child.kill(signal));
		return;
	}
	try {
		process.kill(-child.pid, signal);
	} catch {
		child.kill(signal);
	}
}

let activeChild = null;
let shutdownSignal = null;
let shutdownTimer;

function requestShutdown(signal) {
	if (shutdownSignal) return;
	shutdownSignal = signal;
	if (!activeChild) {
		process.exit(signal === 'SIGINT' ? 130 : 128 + (signal === 'SIGHUP' ? 1 : 15));
		return;
	}
	stop(activeChild, 'SIGTERM');
	shutdownTimer = setTimeout(() => {
		if (activeChild) stop(activeChild, 'SIGKILL');
	}, killGraceMs);
	shutdownTimer.unref?.();
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
	process.on(signal, () => requestShutdown(signal));
}

process.on('exit', () => {
	if (activeChild) stop(activeChild, 'SIGKILL');
});

// Bun-only runner: spawn `bun test` (process.execPath under `bun
// scripts/run-tests.mjs`) over the same file glob. Extra argv is ignored:
// the old node:test reporter/coverage flags have no bun equivalents here.
// Both stdout and stderr go to the log (bun writes results to stderr).
const child = spawn(
	process.execPath,
	['test', '--isolate', '--expose-gc', '--timeout', '30000', ...testFiles],
	{ cwd: process.cwd(), env: process.env, stdio: ['ignore', output, output], detached: process.platform !== 'win32' },
);
activeChild = child;

const result = await new Promise((resolve) => {
	let settled = false;
	let timedOut = false;
	const deadline = setTimeout(() => {
		timedOut = true;
		stop(child, 'SIGTERM');
		setTimeout(() => {
			if (activeChild) stop(activeChild, 'SIGKILL');
		}, killGraceMs).unref?.();
	}, deadlineMs);
	const finish = (value) => {
		if (settled) return;
		settled = true;
		clearTimeout(deadline);
		if (shutdownTimer) clearTimeout(shutdownTimer);
		activeChild = null;
		resolve({ ...value, timedOut });
	};
	child.once('error', (error) => finish({ error }));
	child.once('close', (code, signal) => finish({ code: timedOut ? 124 : code, signal }));
});
closeSync(output);

function slowestTestFiles(logText) {
  const perFile = new Map();
  let current = null;
  for (const line of logText.split('\n')) {
    const header = line.match(/^((?:test|scripts)\/\S+\.test\.mjs):$/);
    if (header) { current = header[1]; continue; }
    const t = line.match(/^\((?:pass|fail|skip)\) .*\[(\d+(?:\.\d+)?)ms\]/);
    if (t && current) perFile.set(current, (perFile.get(current) ?? 0) + Number(t[1]));
  }
  return [...perFile.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
}

const seconds = ((performance.now() - started) / 1000).toFixed(1);
const logText = readFileSync(logPath, 'utf8');
const slowest = slowestTestFiles(logText);
if (slowest.length) {
  console.log(`slowest files: ${slowest.map(([file, ms]) => `${file} (${(ms / 1000).toFixed(1)}s)`).join(', ')}`);
}
if (result.code === 0 && !result.error && !result.timedOut) {
  console.log(`PASS bun test (${seconds}s)`);
  if (keepLog) {
    console.log(`Full log: ${logPath}`);
  } else {
    rmSync(logDirectory, { recursive: true, force: true });
  }
  process.exitCode = 0;
} else {
	console.error(`FAIL bun test (${seconds}s${result.signal ? `, signal ${result.signal}` : ''})`);
	if (result.timedOut) console.error(`Command exceeded its ${deadlineMs}ms deadline; sent SIGTERM, then SIGKILL after ${killGraceMs}ms if needed.`);
	if (result.error) console.error(result.error.message);

  const log = logText;
  const logLines = log.split('\n');
  const failLines = logLines.filter((line) => /^\(fail\)|AssertionError|error:/.test(line));
  const relevant = [...failLines.slice(0, 40), ...(failLines.length ? ['...'] : []), ...logLines.slice(-MAX_FAILURE_LINES)].join('\n');
  const excerpt = relevant.slice(0, MAX_FAILURE_CHARS);
  if (excerpt) console.error(excerpt);
  if (excerpt.length < relevant.length) console.error('... failure output truncated; inspect the full log for all failures.');
  console.error(`Full log: ${logPath}`);

	if (shutdownSignal) {
		process.exitCode = shutdownSignal === 'SIGINT' ? 130 : 128 + (shutdownSignal === 'SIGHUP' ? 1 : 15);
	} else if (result.signal) {
		process.kill(process.pid, result.signal);
  } else {
    process.exitCode = result.code ?? 1;
  }
}
