import assert from "node:assert/strict";
import { test } from "node:test";

import { runEntriesAsync, skippedStepNames } from "../scripts/run-checks.mjs";

const entries = [
  { name: "a", label: "a" },
  { name: "b", label: "b" },
  { name: "c", label: "c" },
];

test("runEntriesAsync halts at the first failure by default and skips the rest", async () => {
  const ran = [];
  const result = await runEntriesAsync(entries, {
    execute: async (step) => {
      ran.push(step.name);
      return { ok: step.name !== "b" };
    },
  });
  assert.deepEqual(ran, ["a", "b"]);
  assert.deepEqual(result.failures, ["b"]);
  assert.deepEqual(result.results.map((entry) => entry.status), ["PASS", "FAIL", "SKIP"]);
});

test("runEntriesAsync with continueOnError runs every entry and collects all failures", async () => {
  const result = await runEntriesAsync(entries, {
    continueOnError: true,
    execute: async (step) => ({ ok: step.name !== "a" }),
  });
  assert.deepEqual(result.failures, ["a"]);
  assert.deepEqual(result.results.map((entry) => entry.status), ["FAIL", "PASS", "PASS"]);
});

test("runEntriesAsync passes the step result to afterStep so a failed step can skip its interleave", async () => {
  const ran = [];
  const result = await runEntriesAsync(entries, {
    execute: async (step) => {
      ran.push(step.name);
      return { ok: step.name !== "a" };
    },
    afterStep: async (step, stepResult) => {
      if (step.name !== "a" || !stepResult.ok) return [];
      ran.push("backend");
      return [{ name: "backend", label: "backend", status: "PASS", code: 0, ok: true }];
    },
  });
  assert.deepEqual(ran, ["a"]);
  assert.equal(result.results.some((entry) => entry.name === "backend"), false);
});

test("runEntriesAsync shouldStop halts after the current step even with continueOnError", async () => {
  const ran = [];
  const result = await runEntriesAsync(entries, {
    continueOnError: true,
    execute: async (step) => {
      ran.push(step.name);
      return { ok: step.name !== "a" };
    },
    shouldStop: (result) => result.name === "b",
  });
  assert.deepEqual(ran, ["a", "b"]);
  assert.deepEqual(result.results.map((entry) => entry.status), ["FAIL", "PASS", "SKIP"]);
});

test("skippedStepNames does not report a lane that already ran through an interleave", () => {
  const results = [
    { name: "test", status: "PASS" },
    { name: "test:backend", status: "FAIL" },
    { name: "test:backend", status: "SKIP" },
    { name: "test:shared", status: "SKIP" },
    { name: "test:shared", status: "SKIP" },
  ];
  assert.deepEqual(skippedStepNames(results), ["test:shared"]);
});
