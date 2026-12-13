#!/usr/bin/env bun

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as receipts from "./receipts.mjs";
import { runPreflight } from "./preflight.mjs";
import { acquireLock, formatHeavyStatus, heavyStatus } from "../heavy-command.mjs";
import { runGroupedProcess, signalExitCode } from "./run-process.mjs";

const SELF = fileURLToPath(import.meta.url);
const VERIFY_SCRIPT = path.join(receipts.ROOT, "scripts", "verify.mjs");
const GATE_CLEANUP_GRACE_MS = 5 * 60_000;
const DEFAULT_GATE_TIMEOUT_MS = 60 * 60_000;

export const HELP = `flow gate \u2014 integration gate for the final combined revision

Usage:
  bun scripts/flow/gate.mjs run <mode> -- <cmd> [args...]
  bun scripts/flow/gate.mjs verdict <receipt-path>
  bun scripts/flow/gate.mjs status

Only the integrating agent runs the full gate once on the final combined
revision; workers run focused checks. Cheap preflight runs before the heavy
slot is taken: tracked JSONC and root JSON configs must parse (tsconfig files
may use JSONC comments), and git show --check on HEAD must be clean;
WORKBENCH_FLOW_PREFLIGHT=0 skips it. A preflight failure is RED with no slot
consumed, and proves nothing about the commit itself.

Verdicts: GREEN (passed on unchanged evidence), RED (a check failed or
evidence was unavailable), INCOMPLETE (HEAD or worktree changed mid-run, or
the heavy slot was contended; exit 75 is retryable). Timed-out, interrupted,
and cleanup-failed runs are RED receipts marked aborted in their failure
record, so main-health never treats them as completed evidence.

Exits: 0 green, command code red, 75 INCOMPLETE / slot contention.`;

export function contentionExitCode(error) {
  if (!error) return null;
  const code = Number(error.exitCode);
  if (error.name === "SlotContentionError" || code === receipts.CONTENTION_EXIT) {
    return Number.isFinite(code) ? code : receipts.CONTENTION_EXIT;
  }
  return null;
}

export function decideExitCode({ verdict, exitCode, error } = {}) {
  if (contentionExitCode(error) != null) return receipts.CONTENTION_EXIT;
  if (verdict === "INCOMPLETE") return receipts.CONTENTION_EXIT;
  return Number.isFinite(Number(exitCode)) ? Number(exitCode) : 1;
}

export function verifyRunIdentity(mode, cmd, args = []) {
  if (mode !== "verify") return null;
  const isScript = (token) => typeof token === "string" && path.resolve(receipts.ROOT, token) === VERIFY_SCRIPT;
  const argv = isScript(cmd) ? args : isScript(args[0]) ? args.slice(1) : null;
  if (!argv) return null;
  return { mode, fullVerifyEvidence: true, arguments: [cmd, ...args] };
}

export function heavyLockRoot(env = process.env) {
  return env.SCOPE_HEAVY_LOCK_DIR ?? path.join(tmpdir(), "scope-heavy-lock");
}

function gateTimeoutMs(env = process.env) {
  const parsed = Number(env.WORKBENCH_GATE_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_GATE_TIMEOUT_MS;
}

function queueTimeoutSeconds(env = process.env) {
  const parsed = Number(env.WORKBENCH_FLOW_QUEUE_TIMEOUT_MS);
  if (Number.isFinite(parsed) && parsed > 0) return Math.ceil(parsed / 1000);
  return 900;
}

function failureOf({ res, code, timedOut, cleanupFailed, phases }) {
  if (!timedOut && !cleanupFailed && code === 0 && !res?.error) return null;
  const firstFailed = (phases ?? []).find((phase) => phase.status === "failed");
  return {
    kind: timedOut ? "timeout" : cleanupFailed ? "lost-process" : "execution",
    timedOut: Boolean(timedOut),
    cleanupFailed: Boolean(cleanupFailed),
    signal: res?.signal ?? res?.parentSignal ?? null,
    spawnError: res?.error?.message ?? null,
    step: firstFailed?.name ?? null,
    exitCode: code,
  };
}

export async function run(mode, cmd, args, env = process.env, deps = {}) {
  const {
    preflight = runPreflight,
    acquireHeavy = ({ label, timeoutSeconds, onWait }) => acquireLock(heavyLockRoot(env), { timeoutSeconds, label, onWait }),
    runProcess = runGroupedProcess,
  } = deps;
  const identity = verifyRunIdentity(mode, cmd, args);
  const receiptMode = identity?.mode ?? mode;
  const owner = receipts.ownerToken(env);
  const timeoutMs = gateTimeoutMs(env);
  const runId = `${process.pid}-${Date.now()}`;
  const queuedAt = Date.now();
  const startedAt = new Date(queuedAt).toISOString();

  const preflightResult = preflight({ root: receipts.ROOT, env });
  if (!preflightResult.ok) {
    const reason = `preflight failed before the heavy slot: ${preflightResult.problems.join("; ")}`;
    const head = receipts.startHead({ cwd: receipts.ROOT });
    const endedAt = new Date().toISOString();
    receipts.writeTiming({ mode: receiptMode, startedAt, endedAt, queueWaitMs: 0, executionMs: 0, status: "RED", head, reason, runId, owner, env });
    const file = receipts.writeReceipt({
      mode: receiptMode,
      verdict: "RED",
      reason,
      head,
      status: { slotted: false, preflight: { problems: preflightResult.problems, skipped: preflightResult.skipped ?? [] }, queueWaitMs: 0, executionMs: 0 },
      env,
      exitCode: 1,
      runId,
      owner,
    });
    console.log(`Receipt: ${file}`);
    console.log(`Gate outcome: ${reason}`);
    console.log("Verdict: RED");
    return 1;
  }

  let lastWaitLog = 0;
  let lockDir;
  try {
    lockDir = await acquireHeavy({
      label: [cmd, ...args].join(" "),
      timeoutSeconds: queueTimeoutSeconds(env),
      onWait: (status) => {
        if (Date.now() - lastWaitLog < 30_000) return;
        lastWaitLog = Date.now();
        const mine = status.queue[0];
        console.error(`flow-gate: heavy queue position=${mine?.position ?? "?"} waited=${mine?.waitMs ?? "?"}ms eta~${mine?.etaMs ?? "?"}ms holder=${status.holder ? `pid=${status.holder.pid}` : "none"}`);
      },
    });
  } catch (error) {
    if (contentionExitCode(error) == null) throw error;
    const reason = "the machine-wide heavy slot was busy; queued too long (queued-timeout); retry";
    const head = receipts.startHead({ cwd: receipts.ROOT });
    const file = receipts.writeReceipt({
      mode: receiptMode,
      verdict: "INCOMPLETE",
      reason,
      head,
      status: { slotted: false, contention: true, contentionReason: error.reason ?? "queued-timeout", queueWaitMs: Date.now() - queuedAt, executionMs: null },
      env,
      exitCode: receipts.CONTENTION_EXIT,
      runId,
      owner,
    });
    receipts.writeTiming({ mode: receiptMode, startedAt, queueWaitMs: Date.now() - queuedAt, head, status: "INCOMPLETE", reason, runId, owner, env });
    console.log(`Receipt: ${file}`);
    console.log(`Gate outcome: ${reason}`);
    console.log("Verdict: INCOMPLETE");
    return receipts.CONTENTION_EXIT;
  }

  try {
    const queueWaitMs = Date.now() - queuedAt;
    const headAtStart = receipts.startHead({ cwd: receipts.ROOT });
    const treeAtStart = receipts.treeState({ cwd: receipts.ROOT });
    receipts.writeTiming({ mode: receiptMode, startedAt, queueWaitMs, status: "running", head: headAtStart, runId, owner, env });

    const runsDir = path.join(receipts.reportDir(env), "gate-runs", runId);
    mkdirSync(runsDir, { recursive: true });
    const stepsFile = path.join(runsDir, "steps.jsonl");
    const childEnv = { ...env, WORKBENCH_FLOW_OWNER: owner, WORKBENCH_FLOW_STEPS_FILE: stepsFile };

    const executionStart = Date.now();
    const res = await runProcess(cmd, args, { cwd: receipts.ROOT, env: childEnv, timeoutMs, killGraceMs: GATE_CLEANUP_GRACE_MS });
    const executionMs = Date.now() - executionStart;
    const timedOut = Boolean(res.timedOut || res.error?.code === "ETIMEDOUT");
    const cleanupFailed = Boolean(res.cleanupFailed);
    let code = timedOut || cleanupFailed ? 1 : res.parentSignal ? signalExitCode(res.parentSignal) : res.error ? 1 : (res.status ?? 1);
    const headAtEnd = receipts.startHead({ cwd: receipts.ROOT });
    const treeAtEnd = receipts.treeState({ cwd: receipts.ROOT });
    const verdict = receipts.verdictOf({ exitCode: code, headAtStart, headAtEnd, treeAtStart, treeAtEnd });
    if (timedOut) {
      verdict.verdict = "RED";
      verdict.exitCode = code === 0 ? 1 : code;
      verdict.reason = `outer gate timed out after ${timeoutMs}ms; the command did not complete`;
    }
    if (cleanupFailed) {
      verdict.verdict = "RED";
      verdict.exitCode = code === 0 ? 1 : code;
      verdict.reason = "could not confirm command process-tree cleanup";
    }

    let phases = [];
    if (existsSync(stepsFile)) {
      phases = readFileSync(stepsFile, "utf8").split("\n").filter(Boolean).map((line) => {
        try { return JSON.parse(line); } catch { return null; }
      }).filter(Boolean);
    }
    const failure = failureOf({ res, code, timedOut, cleanupFailed, phases });
    const endedAt = new Date().toISOString();
    receipts.writeTiming({ mode: receiptMode, startedAt, endedAt, queueWaitMs, executionMs, status: verdict.verdict, head: headAtEnd, reason: verdict.reason, runId, owner, env });

    const status = {
      slotted: true,
      runId,
      commandExitCode: code,
      signal: res.signal ?? null,
      spawnError: res.error?.message ?? null,
      queueWaitMs,
      executionMs,
      evidenceComplete: verdict.evidenceComplete === true,
      evidenceReason: verdict.evidenceReason ?? null,
    };
    if (identity) {
      status.arguments = identity.arguments;
      status.fullVerifyEvidence = identity.fullVerifyEvidence && verdict.verdict === "GREEN" && verdict.evidenceComplete === true;
    }
    if (failure) status.failure = failure;
    if (phases.length) status.phases = phases;
    const file = receipts.writeReceipt({ mode: receiptMode, verdict: verdict.verdict, reason: verdict.reason, head: headAtEnd, status, env, exitCode: verdict.exitCode, runId, owner });
    console.log(`Receipt: ${file}`);
    console.log(`Gate outcome: ${verdict.reason}`);
    console.log(`Verdict: ${verdict.verdict}`);
    return decideExitCode({ verdict: verdict.verdict, exitCode: verdict.exitCode });
  } finally {
    if (lockDir) rmSync(lockDir, { recursive: true, force: true });
  }
}

export function statusCommand(env = process.env) {
  const dir = path.join(receipts.reportDir(env), "gate-timings");
  let printed = false;
  if (existsSync(dir)) {
    for (const entry of readdirSync(dir).filter((name) => name.endsWith("-latest.json")).sort()) {
      try {
        const rec = JSON.parse(readFileSync(path.join(dir, entry), "utf8"));
        const waited = rec.queueWaitMs == null ? "-" : `${rec.queueWaitMs}ms`;
        const ran = rec.executionMs == null ? "-" : `${rec.executionMs}ms`;
        console.log(`${rec.mode}\tstatus=${rec.status}\thead=${String(rec.head ?? "-").slice(0, 10)}\tqueue=${waited}\texec=${ran}${rec.owner ? `\trunOwner=${rec.owner}` : ""}`);
        printed = true;
      } catch { }
    }
  }
  if (!printed) console.log("flow gate: no status recorded");
  try {
    for (const line of formatHeavyStatus(heavyStatus(heavyLockRoot(env), { env }))) console.log(line);
  } catch { }
  return 0;
}

function verdictCommand(file) {
  try {
    const receipt = receipts.readReceipt(file);
    console.log(`Verdict: ${receipt.verdict}`);
    console.log(`Gate outcome: ${receipt.reason}`);
    return 0;
  } catch (error) {
    console.error(`flow gate: cannot read receipt ${file}: ${error.message}`);
    return 1;
  }
}

export function parseRun(argv = []) {
  if (argv[0] !== "run") return null;
  const mode = argv[1];
  const sep = argv.indexOf("--", 2);
  if (!mode || sep < 0 || sep + 1 >= argv.length) return null;
  return { mode, cmd: argv[sep + 1], args: argv.slice(sep + 2) };
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const [sub, ...rest] = argv;
  if (!sub || sub === "--help" || sub === "-h") {
    console.log(HELP);
    return sub ? 0 : 1;
  }
  try {
    if (sub === "run") {
      const parsed = parseRun(argv);
      if (!parsed) {
        console.error(HELP);
        return 1;
      }
      return await run(parsed.mode, parsed.cmd, parsed.args, env);
    }
    if (sub === "verdict") return verdictCommand(rest[0]);
    if (sub === "status") return statusCommand(env);
    console.error(`flow gate: unknown subcommand: ${sub}`);
    console.error(HELP);
    return 1;
  } catch (error) {
    if (contentionExitCode(error) != null) {
      console.log("Gate outcome: the machine-wide heavy slot was busy (queued-timeout); retry");
      console.log("Verdict: INCOMPLETE");
      return receipts.CONTENTION_EXIT;
    }
    console.error(`flow gate: ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  process.exitCode = await main();
}
