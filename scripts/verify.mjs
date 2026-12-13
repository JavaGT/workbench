#!/usr/bin/env bun

import { appendFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runGroupedProcess, signalExitCode } from "./flow/run-process.mjs";
import { runEntriesAsync, skippedStepNames } from "./run-checks.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SELF = fileURLToPath(import.meta.url);

export const VERIFY_STEPS = [
  "lint",
  "typecheck",
  "typecheck:browser",
  "check:annotated-text-single-authority",
  "check:architecture-map",
  "check:dep-graph",
  "check:file-sizes",
  "check:dts-parity",
  "test",
].map((name) => ({ name, label: name, cmd: "bun", args: ["run", name] }));

const STEP_TIMEOUT_MS = Number(process.env.WORKBENCH_VERIFY_STEP_TIMEOUT_MS) || 25 * 60_000;
const SIGNAL_EXIT_CODES = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };

export function parseVerifyArgs(argv = []) {
  const options = { stopAtFirstFailure: false };
  for (const arg of argv) {
    if (arg === "--stop-at-first-failure") options.stopAtFirstFailure = true;
    else throw new Error(`verify: unknown argument: ${arg}`);
  }
  return options;
}

function recordStep(name, ok) {
  const file = process.env.WORKBENCH_FLOW_STEPS_FILE;
  if (!file) return;
  try {
    appendFileSync(file, `${JSON.stringify({ name, status: ok ? "passed" : "failed" })}\n`);
  } catch { }
}

export async function main(argv = process.argv.slice(2)) {
  const { stopAtFirstFailure } = parseVerifyArgs(argv);
  let interruptSignal = null;
  let cleanupFailedSeen = false;

  async function runOne(step) {
    process.stdout.write(`verify: ${step.name} \u2026 `);
    const res = await runGroupedProcess(step.cmd, step.args, { cwd: ROOT, timeoutMs: STEP_TIMEOUT_MS });
    interruptSignal ??= res.parentSignal;
    if (res.cleanupFailed) cleanupFailedSeen = true;
    const ok = !res.timedOut && !res.cleanupFailed && !res.parentSignal && !res.signal && res.status === 0 && !res.error;
    if (res.timedOut) console.error(`verify: ${step.name} timed out`);
    if (res.cleanupFailed) console.error(`verify: ${step.name} process-tree cleanup could not be confirmed`);
    console.log(ok ? `PASS (${res.elapsedMs}ms)` : `FAIL (${res.elapsedMs}ms)`);
    recordStep(step.name, ok);
    return ok;
  }

  const ran = await runEntriesAsync(VERIFY_STEPS, {
    continueOnError: !stopAtFirstFailure,
    shouldStop: () => interruptSignal !== null || cleanupFailedSeen,
    execute: async (step) => ({ ok: await runOne(step) }),
  });
  const failures = ran.failures;
  const skipped = skippedStepNames(ran.results);
  if (failures.length) console.error(`verify: failed checks: ${failures.join(", ")}`);
  if (skipped.length) console.error(`verify: skipped checks: ${skipped.join(", ")}`);
  if (failures.length && !stopAtFirstFailure && !skipped.length && interruptSignal === null && !cleanupFailedSeen) {
    console.error("verify: every lane ran; the failed list above is the complete failure set for this attempt");
  }
  if (interruptSignal) return SIGNAL_EXIT_CODES[interruptSignal] ?? signalExitCode(interruptSignal);
  return failures.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(`verify: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
