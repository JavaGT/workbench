import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { spawnSync } from "node:child_process";
import { healthForSha, indexMainHealth, main } from "../scripts/flow/main-health.mjs";

const ROOT = mkdtempSync(path.join(tmpdir(), "workbench-main-health-test-"));
const REPORT = path.join(ROOT, "report");
const RECEIPTS = path.join(REPORT, "gate-receipts");

function writeReceipt(name, receipt) {
  mkdirSync(RECEIPTS, { recursive: true });
  writeFileSync(path.join(RECEIPTS, name), JSON.stringify(receipt));
}

function seed() {
  rmSync(REPORT, { recursive: true, force: true });
  writeReceipt("a.json", {
    head: "aaaaaaaabbbbbbbb", verdict: "RED", reason: "older red",
    recordedAt: "2026-01-01T00:00:00.000Z", owner: "owner-old", mode: "verify",
    status: { phases: [{ name: "knip", status: "failed" }], evidenceComplete: true },
  });
  writeReceipt("b.json", {
    head: "aaaaaaaabbbbbbbb", verdict: "GREEN", reason: "later green wins",
    recordedAt: "2026-01-02T00:00:00.000Z", owner: "owner-new", mode: "verify",
    status: { phases: [{ name: "knip", status: "passed" }], evidenceComplete: true },
  });
  writeReceipt("c.json", {
    head: "cccccccddddd", verdict: "RED", reason: "known failure lanes ride along",
    recordedAt: "2026-01-03T00:00:00.000Z", owner: "owner-red", mode: "verify",
    status: {
      evidenceComplete: true,
      phases: [
        { name: "test", status: "failed" },
        { name: "lint", status: "failed" },
        { name: "build", status: "passed" },
      ],
    },
  });
  writeReceipt("d.json", {
    head: "eeeeeeefffff", verdict: "INCOMPLETE", reason: "contention proves nothing",
    recordedAt: "2026-01-04T00:00:00.000Z", status: {},
  });
  writeFileSync(path.join(RECEIPTS, "corrupt.json"), "{nope");
}

test("main-health indexes the latest qualifying verdict per head and ignores INCOMPLETE and corrupt receipts", () => {
  seed();
  const index = indexMainHealth({ env: { WORKBENCH_FLOW_REPORT_DIR: REPORT } });
  assert.equal(index.length, 2);
  const byHead = new Map(index.map((entry) => [entry.head, entry]));
  assert.equal(byHead.get("aaaaaaaabbbbbbbb").verdict, "GREEN");
  assert.equal(byHead.get("aaaaaaaabbbbbbbb").qualifying, true);
  assert.deepEqual(byHead.get("cccccccddddd").failedLanes, ["test", "lint"]);
  assert.equal(healthForSha(index, "aaaaaaa").entry.verdict, "GREEN");
  assert.equal(healthForSha(index, "eeeeeee"), null);
});

test("main-health exit codes separate healthy, red, and unknown so callers never guess", () => {
  seed();
  const env = { WORKBENCH_FLOW_REPORT_DIR: REPORT };
  const lines = [];
  const log = (line) => lines.push(line);
  assert.equal(main(["aaaaaaaabbbbbbbb"], { env, log }), 0);
  assert.equal(main(["cccccccddddd"], { env, log }), 1);
  assert.match(lines.join("\n"), /failed=test,lint/);
  assert.match(lines.join("\n"), /runOwner=owner-red/);
  assert.equal(main(["9999999"], { env, log }), 2);
  assert.equal(main(["--list"], { env, log }), 0);
});

test("a newer focused GREEN never erases an older qualifying full RED", () => {
  seed();
  writeReceipt("focused.json", {
    head: "cccccccddddd", verdict: "GREEN", reason: "one focused lane passed",
    recordedAt: "2026-01-05T00:00:00.000Z", mode: "verify-filtered",
    status: { evidenceComplete: true },
  });
  const env = { WORKBENCH_FLOW_REPORT_DIR: REPORT };
  const lines = [];
  assert.equal(main(["cccccccddddd"], { env, log: (line) => lines.push(line) }), 1);
  assert.match(lines.join("\n"), /verdict=RED qualifying=true/);
  assert.match(lines.join("\n"), /diagnosticVerdict=GREEN/);
});

test("a dirty-tree preflight RED never erases a qualifying full GREEN, and diagnostic-only heads exit unknown", () => {
  seed();
  writeReceipt("preflight.json", {
    head: "aaaaaaaabbbbbbbb", verdict: "RED",
    reason: "preflight failed before the heavy slot: knip.jsonc parse",
    recordedAt: "2026-01-06T00:00:00.000Z", mode: "verify",
    status: { preflight: { problems: ["knip.jsonc"] }, slotted: false },
  });
  writeReceipt("partial-only.json", {
    head: "ffffffff0000", verdict: "GREEN", reason: "focused only",
    recordedAt: "2026-01-06T00:00:00.000Z", mode: "verify-filtered",
    status: { evidenceComplete: true },
  });
  const env = { WORKBENCH_FLOW_REPORT_DIR: REPORT };
  const lines = [];
  const log = (line) => lines.push(line);
  assert.equal(main(["aaaaaaaabbbbbbbb"], { env, log }), 0);
  assert.equal(main(["ffffffff0000"], { env, log }), 2);
  assert.match(lines.join("\n"), /diagnostic only/);
});

test("timed-out, cleanup-failed, and interrupted full runs never erase an earlier qualifying GREEN", () => {
  seed();
  const env = { WORKBENCH_FLOW_REPORT_DIR: REPORT };
  const log = () => {};
  const abortedHeads = [
    ["1111111aaaaa", { failure: { kind: "timeout", timedOut: true } }, "outer gate timed out after 600000ms; the command did not complete"],
    ["2222222bbbbb", { failure: { kind: "lost-process", cleanupFailed: true } }, "could not confirm command process-tree cleanup"],
    ["3333333ccccc", { failure: { kind: "execution", signal: "SIGINT" }, signal: "SIGINT" }, "command exited 130"],
  ];
  for (const [head, extraStatus, reason] of abortedHeads) {
    writeReceipt(`green-${head}.json`, {
      head, verdict: "GREEN", reason: "earlier full pass",
      recordedAt: "2026-01-02T00:00:00.000Z", mode: "verify", status: { evidenceComplete: true },
    });
    writeReceipt(`aborted-${head}.json`, {
      head, verdict: "RED", reason,
      recordedAt: "2026-01-09T00:00:00.000Z", mode: "verify",
      status: { evidenceComplete: true, ...extraStatus },
    });
    assert.equal(main([head], { env, log }), 0, `${head} must stay healthy`);
  }
  const index = indexMainHealth({ env });
  for (const [head] of abortedHeads) {
    const entry = index.find((candidate) => candidate.head === head);
    assert.equal(entry.verdict, "GREEN");
    assert.equal(entry.diagnosticVerdict, "RED");
  }
});

test("CLI entry forwards argv: a diagnostic-only head exits 2 from the spawned script", () => {
  seed();
  writeReceipt("partial-cli.json", {
    head: "ffffffff0000", verdict: "GREEN", reason: "focused only",
    recordedAt: "2026-01-06T00:00:00.000Z", mode: "verify-filtered",
    status: { evidenceComplete: true },
  });
  const script = path.join(process.cwd(), "scripts/flow/main-health.mjs");
  const result = spawnSync(process.execPath, [script, "ffffffff0000"], {
    encoding: "utf8",
    env: { ...process.env, WORKBENCH_FLOW_REPORT_DIR: REPORT },
  });
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stdout, /diagnostic only/);
});

test("AMBER qualifies and ambiguous prefixes exit unknown", () => {
  seed();
  writeReceipt("amber.json", {
    head: "bbbbbbb11111", verdict: "AMBER", reason: "passed with known debt",
    recordedAt: "2026-01-07T00:00:00.000Z", mode: "verify", status: { evidenceComplete: true },
  });
  writeReceipt("amb1.json", {
    head: "ddddddd11111", verdict: "GREEN", reason: "one",
    recordedAt: "2026-01-07T00:00:00.000Z", mode: "verify", status: { evidenceComplete: true },
  });
  writeReceipt("amb2.json", {
    head: "ddddddd22222", verdict: "GREEN", reason: "two",
    recordedAt: "2026-01-07T00:00:00.000Z", mode: "verify", status: { evidenceComplete: true },
  });
  const env = { WORKBENCH_FLOW_REPORT_DIR: REPORT };
  const log = () => {};
  assert.equal(main(["bbbbbbb11111"], { env, log }), 0);
  assert.equal(main(["ddddddd"], { env, log }), 2);
});
