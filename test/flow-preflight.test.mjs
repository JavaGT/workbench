import assert from "node:assert/strict";
import { test } from "node:test";

import { collectPreflightProblems, runPreflight } from "../scripts/flow/preflight.mjs";

const files = new Map([
  ["knip.jsonc", "{ // comment\n\"a\": 1,\n}"],
  ["broken.jsonc", "{ \"a\": 1 \"b\": 2 }"],
  ["package.json", "{\"name\":\"workbench\"}"],
  ["tsconfig.json", "{ // comment\n\"compilerOptions\": {} }"],
]);

function readText(file) {
  return files.get(file) ?? null;
}

function fakeParser(text) {
  if (text.includes("// comment")) return { available: true, error: null };
  if (text.includes('"b": 2')) return { available: true, error: "missing comma" };
  return { available: true, error: null };
}

test("preflight catches JSONC and JSON parse faults plus git show --check lines before any slot is taken", () => {
  const result = collectPreflightProblems({
    jsoncFiles: ["knip.jsonc", "broken.jsonc"],
    jsonFiles: ["package.json", "tsconfig.json"],
    readText,
    parseJsoncImpl: fakeParser,
    showCheckLines: ["src/x.ts:1: leftover conflict marker", ""],
  });
  assert.equal(result.problems.length, 2);
  assert.match(result.problems[0], /broken\.jsonc: JSONC parse failed/);
  assert.match(result.problems[1], /git show --check HEAD: src\/x\.ts:1: leftover conflict marker/);
  assert.deepEqual(result.skipped, []);
});

test("preflight skips JSONC without a parser instead of inventing a verdict", () => {
  const result = collectPreflightProblems({
    jsoncFiles: ["knip.jsonc"],
    readText,
    parseJsoncImpl: () => ({ available: false, error: null }),
  });
  assert.deepEqual(result.problems, []);
  assert.equal(result.skipped.length, 1);
});

test("runPreflight treats git show --check exit 2 as reported findings, not missing tooling", () => {
  const exec = (command, args) => {
    if (args.includes("ls-files")) return { status: 0, stdout: "", stderr: "" };
    return { status: 2, stdout: "src/x.ts:1: leftover conflict marker\n", stderr: "" };
  };
  const result = runPreflight({ root: "/nonexistent", env: {}, exec, readText: () => null });
  assert.equal(result.ok, false);
  assert.deepEqual(result.problems, ["git show --check HEAD: src/x.ts:1: leftover conflict marker"]);
});

test("JSONC fallback applies only to tsconfig files, never to package.json", () => {
  const commented = new Map([
    ["package.json", "{ // comment\n\"name\": \"workbench\" }"],
    ["tsconfig.json", "{ // comment\n\"compilerOptions\": {} }"],
    ["tsconfig.browser.json", "{ // comment\n\"compilerOptions\": {} }"],
  ]);
  const result = collectPreflightProblems({
    jsonFiles: ["package.json", "tsconfig.json", "tsconfig.browser.json"],
    readText: (file) => commented.get(file) ?? null,
    parseJsoncImpl: () => ({ available: true, error: null }),
  });
  assert.equal(result.problems.length, 1);
  assert.match(result.problems[0], /package\.json: JSON parse failed/);
});

test("runPreflight honours WORKBENCH_FLOW_PREFLIGHT=0 and survives missing git by skipping", () => {
  assert.deepEqual(runPreflight({ root: "/nonexistent", env: { WORKBENCH_FLOW_PREFLIGHT: "0" } }), {
    ok: true,
    problems: [],
    skipped: ["disabled by WORKBENCH_FLOW_PREFLIGHT=0"],
  });
  const result = runPreflight({
    root: "/nonexistent",
    env: {},
    exec: () => ({ status: 1, stdout: "", stderr: "no git" }),
    readText: () => null,
  });
  assert.equal(result.ok, true);
  assert.equal(result.skipped.length, 2);
});
