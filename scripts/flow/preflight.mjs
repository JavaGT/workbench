import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const PREFLIGHT_ENV = "WORKBENCH_FLOW_PREFLIGHT";
export const ROOT_JSON_FILES = ["package.json", "tsconfig.json", "tsconfig.browser.json"];

export function defaultParseJsonc(text) {
  const parse = globalThis.Bun?.JSONC?.parse;
  if (typeof parse !== "function") return { available: false, error: null };
  try {
    parse(text);
    return { available: true, error: null };
  } catch (error) {
    return { available: true, error: error instanceof Error ? error.message : String(error) };
  }
}

export function collectPreflightProblems({
  jsoncFiles = [],
  jsonFiles = [],
  readText,
  parseJsoncImpl = defaultParseJsonc,
  showCheckLines = [],
} = {}) {
  const problems = [];
  const skipped = [];
  for (const file of jsoncFiles) {
    const text = readText?.(file);
    if (typeof text !== "string") {
      problems.push(`${file}: cannot read file for preflight parse`);
      continue;
    }
    const parsed = parseJsoncImpl(text);
    if (!parsed.available) {
      skipped.push(`${file}: no JSONC parser available in this runtime`);
      continue;
    }
    if (parsed.error) problems.push(`${file}: JSONC parse failed: ${parsed.error}`);
  }
  for (const file of jsonFiles) {
    const text = readText?.(file);
    if (typeof text !== "string") {
      problems.push(`${file}: cannot read file for preflight parse`);
      continue;
    }
    try {
      JSON.parse(text);
    } catch (error) {
      const jsoncConsumer = /^tsconfig[^/]*\.json$/.test(path.basename(file));
      const parsed = jsoncConsumer ? parseJsoncImpl(text) : { available: false };
      if (!(parsed.available && !parsed.error)) {
        problems.push(`${file}: JSON parse failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  for (const line of showCheckLines) {
    const trimmed = String(line).trim();
    if (trimmed) problems.push(`git show --check HEAD: ${trimmed}`);
  }
  return { problems, skipped };
}

function defaultExec(command, args, { cwd } = {}) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

export function runPreflight({ root, env = process.env, exec = defaultExec, readText } = {}) {
  if (env?.[PREFLIGHT_ENV] === "0") return { ok: true, problems: [], skipped: [`disabled by ${PREFLIGHT_ENV}=0`] };
  const skipped = [];
  const lsFiles = exec("git", ["ls-files", "--", "*.jsonc"], { cwd: root });
  let jsoncFiles = [];
  if (lsFiles.status === 0) {
    jsoncFiles = String(lsFiles.stdout ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
  } else {
    skipped.push("git ls-files unavailable; JSONC parse skipped");
  }
  const jsonFiles = ROOT_JSON_FILES.filter((file) => existsSync(path.join(root, file)));
  const show = exec("git", ["show", "--format=", "--check", "HEAD"], { cwd: root });
  let showCheckLines = [];
  if (show.status === 0) {
    showCheckLines = String(show.stdout ?? "").split("\n");
  } else if (show.status === 2) {
    showCheckLines = `${String(show.stdout ?? "")}\n${String(show.stderr ?? "")}`.split("\n");
  } else {
    skipped.push("git show --check unavailable; whitespace and conflict-marker check skipped");
  }
  const read = readText ?? ((file) => {
    try {
      return readFileSync(path.join(root, file), "utf8");
    } catch {
      return null;
    }
  });
  const collected = collectPreflightProblems({ jsoncFiles, jsonFiles, readText: read, showCheckLines });
  return { ok: collected.problems.length === 0, problems: collected.problems, skipped: [...skipped, ...collected.skipped] };
}
