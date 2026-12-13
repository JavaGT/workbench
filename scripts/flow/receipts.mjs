import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const CONTENTION_EXIT = 75;

export function reportDir(env = process.env) {
  if (env?.WORKBENCH_FLOW_REPORT_DIR) return path.resolve(env.WORKBENCH_FLOW_REPORT_DIR);
  if (env?.XDG_STATE_HOME) return path.join(env.XDG_STATE_HOME, "workbench", "flow");
  return path.join(homedir(), ".local", "state", "workbench", "flow");
}

export function stampOf(value) {
  const date = value instanceof Date ? value : new Date(value ?? Date.now());
  const iso = Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
  return `${iso.slice(0, 10).replace(/-/g, "")}-${iso.slice(11, 19).replace(/:/g, "")}-${iso.slice(20, 23)}`;
}

export function ownerToken(env = process.env) {
  if (env.WORKBENCH_FLOW_OWNER) return env.WORKBENCH_FLOW_OWNER;
  return `${process.pid}-${Date.now()}-${randomBytes(4).toString("hex")}`;
}

export function startHead({ cwd = ROOT } = {}) {
  const result = spawnSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8" });
  if (result.status !== 0) return null;
  return String(result.stdout ?? "").trim() || null;
}

export function treeState({ cwd = ROOT } = {}) {
  const result = spawnSync("git", ["status", "--porcelain=v1", "-z"], { cwd, encoding: "utf8" });
  if (result.status !== 0) return null;
  return createHash("sha256").update(String(result.stdout ?? "")).digest("hex");
}

function evidenceOf({ headAtStart, headAtEnd, treeAtStart, treeAtEnd }) {
  if (!headAtStart || !headAtEnd) {
    return { evidenceComplete: false, evidenceRetryable: false, evidenceReason: "HEAD evidence is unavailable" };
  }
  if (headAtStart !== headAtEnd) {
    return { evidenceComplete: false, evidenceRetryable: true, evidenceReason: "HEAD changed during the run" };
  }
  if (!treeAtStart || !treeAtEnd) {
    return { evidenceComplete: false, evidenceRetryable: false, evidenceReason: "worktree state evidence is unavailable" };
  }
  if (treeAtStart !== treeAtEnd) {
    return { evidenceComplete: false, evidenceRetryable: true, evidenceReason: "worktree state changed during the run" };
  }
  return { evidenceComplete: true, evidenceRetryable: false, evidenceReason: "HEAD and worktree state were unchanged" };
}

export function verdictOf({ exitCode = 0, headAtStart = null, headAtEnd = null, treeAtStart = null, treeAtEnd = null } = {}) {
  const code = Number.isFinite(Number(exitCode)) ? Number(exitCode) : 1;
  const evidence = evidenceOf({ headAtStart, headAtEnd, treeAtStart, treeAtEnd });
  const finish = (result) => ({ ...result, ...evidence });
  if (headAtStart && headAtEnd && headAtStart !== headAtEnd) {
    return finish({ verdict: "INCOMPLETE", exitCode: CONTENTION_EXIT, reason: `HEAD changed during the run (${String(headAtStart).slice(0, 10)} → ${String(headAtEnd).slice(0, 10)}); evidence is incomplete` });
  }
  if (code !== 0) return finish({ verdict: "RED", exitCode: code, reason: `command exited ${code}` });
  if (!evidence.evidenceComplete && !evidence.evidenceRetryable) {
    return finish({ verdict: "RED", exitCode: 1, reason: `verification evidence is unavailable (${evidence.evidenceReason})` });
  }
  if (!evidence.evidenceComplete) {
    return finish({ verdict: "INCOMPLETE", exitCode: CONTENTION_EXIT, reason: `verification evidence is incomplete (${evidence.evidenceReason}); re-run on a stable tree` });
  }
  return finish({ verdict: "GREEN", exitCode: 0, reason: "every check passed on the final revision" });
}

function atomicWriteJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${randomBytes(3).toString("hex")}`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, file);
}

export function writeTiming({ mode, startedAt, endedAt, queueWaitMs, executionMs, status, head, reason = null, runId = null, owner = null, env = process.env } = {}) {
  const dir = path.join(reportDir(env), "gate-timings");
  const record = {
    mode,
    runId,
    startedAt: startedAt ?? null,
    endedAt: endedAt ?? null,
    queueWaitMs: queueWaitMs ?? null,
    executionMs: executionMs ?? null,
    status: status ?? (endedAt ? "completed" : "running"),
    head: head ?? null,
    reason,
    owner: owner ?? env.WORKBENCH_FLOW_OWNER ?? null,
    recordedAt: new Date().toISOString(),
  };
  const latest = path.join(dir, `${mode}-latest.json`);
  atomicWriteJson(latest, record);
  let completion = null;
  if (endedAt) {
    completion = path.join(dir, `${mode}-${stampOf(endedAt)}.json`);
    atomicWriteJson(completion, record);
  }
  return { latest, completion };
}

export function writeReceipt({ mode = "gate", verdict, reason, head, status = {}, env = process.env, exitCode, runId = null, owner = null } = {}) {
  const dir = path.join(reportDir(env), "gate-receipts");
  const stamp = `${stampOf()}-${randomBytes(2).toString("hex")}`;
  const receipt = {
    stamp,
    runId,
    mode,
    verdict,
    reason: reason ?? "",
    head: head ?? null,
    status,
    exitCode: exitCode ?? null,
    owner: owner ?? env.WORKBENCH_FLOW_OWNER ?? null,
    recordedAt: new Date().toISOString(),
  };
  const file = path.join(dir, `${stamp}.json`);
  atomicWriteJson(file, receipt);
  return file;
}

export function readReceipt(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}
