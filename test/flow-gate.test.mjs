import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { run } from "../scripts/flow/gate.mjs";
import * as receipts from "../scripts/flow/receipts.mjs";
import { healthEntryOf } from "../scripts/flow/main-health.mjs";

const REPORT = mkdtempSync(path.join(tmpdir(), "workbench-flow-gate-"));

function testEnv() {
  return { ...process.env, WORKBENCH_FLOW_REPORT_DIR: REPORT };
}

function receiptsFor(mode) {
  const dir = path.join(REPORT, "gate-receipts");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => receipts.readReceipt(path.join(dir, file)))
    .filter((receipt) => receipt.mode === mode)
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt) || a.stamp.localeCompare(b.stamp));
}

function fakeLockDir(name) {
  const dir = path.join(REPORT, `fake-lock-${name}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

const okProcess = async () => ({ status: 0, signal: null, error: null, timedOut: false, cleanupFailed: false, parentSignal: null, elapsedMs: 5 });

test("gate run records a GREEN receipt with measured queue and execution time, then releases the slot", async () => {
  let acquired = false;
  const lockDir = fakeLockDir("green");
  const deps = {
    preflight: () => ({ ok: true, problems: [], skipped: [] }),
    acquireHeavy: async () => {
      acquired = true;
      return lockDir;
    },
    runProcess: okProcess,
  };
  const code = await run("gate-green", process.execPath, ["-e", ""], testEnv(), deps);
  assert.equal(code, 0);
  assert.equal(acquired, true);
  assert.equal(existsSync(lockDir), false);
  const written = receiptsFor("gate-green");
  assert.equal(written.length, 1);
  assert.equal(written[0].verdict, "GREEN");
  assert.equal(written[0].status.slotted, true);
  assert.ok(Number.isFinite(written[0].status.queueWaitMs));
  assert.ok(Number.isFinite(written[0].status.executionMs));
  const timing = JSON.parse(readFileSync(path.join(REPORT, "gate-timings", "gate-green-latest.json"), "utf8"));
  assert.equal(timing.status, "GREEN");
});

test("gate run: a preflight failure is RED without taking the heavy slot or running the command", async () => {
  let acquired = false;
  let ran = false;
  const deps = {
    preflight: () => ({ ok: false, problems: ["knip.jsonc: JSONC parse failed: missing comma"], skipped: [] }),
    acquireHeavy: async () => {
      acquired = true;
      return fakeLockDir("preflight");
    },
    runProcess: async () => {
      ran = true;
      return okProcess();
    },
  };
  const code = await run("gate-preflight-fail", process.execPath, ["-e", ""], testEnv(), deps);
  assert.equal(code, 1);
  assert.equal(acquired, false);
  assert.equal(ran, false);
  const written = receiptsFor("gate-preflight-fail");
  assert.equal(written.length, 1);
  assert.equal(written[0].verdict, "RED");
  assert.match(written[0].reason, /preflight failed before the heavy slot/);
  assert.equal(written[0].status.slotted, false);
  const timing = JSON.parse(readFileSync(path.join(REPORT, "gate-timings", "gate-preflight-fail-latest.json"), "utf8"));
  assert.equal(timing.status, "RED");
  assert.equal(timing.executionMs, 0);
  assert.equal(healthEntryOf(written[0]).kind, "preflight");
  assert.equal(healthEntryOf(written[0]).qualifying, false);
});

test("gate run: slot contention is INCOMPLETE exit 75 with no execution", async () => {
  const deps = {
    preflight: () => ({ ok: true, problems: [], skipped: [] }),
    acquireHeavy: async () => {
      throw Object.assign(new Error("queued too long"), { name: "SlotContentionError", exitCode: 75, reason: "queued-timeout" });
    },
    runProcess: okProcess,
  };
  const code = await run("gate-contention", process.execPath, ["-e", ""], testEnv(), deps);
  assert.equal(code, 75);
  const written = receiptsFor("gate-contention");
  assert.equal(written.length, 1);
  assert.equal(written[0].verdict, "INCOMPLETE");
  assert.equal(written[0].status.slotted, false);
  assert.equal(written[0].status.executionMs, null);
});

test("gate run: a timed-out command is RED, marked aborted, and never qualifies as health", async () => {
  const deps = {
    preflight: () => ({ ok: true, problems: [], skipped: [] }),
    acquireHeavy: async () => fakeLockDir("timeout"),
    runProcess: async () => ({ status: null, signal: "SIGTERM", error: null, timedOut: true, cleanupFailed: false, parentSignal: null, elapsedMs: 5 }),
  };
  const code = await run("verify", process.execPath, ["-e", ""], testEnv(), deps);
  assert.equal(code, 1);
  const written = receiptsFor("verify");
  assert.equal(written.length, 1);
  assert.equal(written[0].verdict, "RED");
  assert.match(written[0].reason, /timed out/);
  assert.equal(written[0].status.failure.kind, "timeout");
  assert.equal(written[0].status.failure.timedOut, true);
  assert.equal(healthEntryOf(written[0]).qualifying, false);
  assert.equal(healthEntryOf(written[0]).aborted, true);
  rmSync(path.join(REPORT, "gate-receipts"), { recursive: true, force: true });
});
