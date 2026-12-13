#!/usr/bin/env bun

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { reportDir } from "./receipts.mjs";

const SELF = fileURLToPath(import.meta.url);
const COMPLETED_VERDICTS = new Set(["GREEN", "AMBER", "RED"]);

export const HEALTH_EXIT = { healthy: 0, red: 1, unknown: 2 };

export function receiptDirs(env = process.env) {
  return [path.join(reportDir(env), "gate-receipts")];
}

export function failedLanesOf(receipt) {
  const phases = Array.isArray(receipt?.status?.phases) ? receipt.status.phases : [];
  const lanes = phases.filter((phase) => phase && phase.status === "failed").map((phase) => phase.name).filter(Boolean);
  if (lanes.length) return lanes;
  const step = receipt?.status?.failure?.step;
  return step ? [step] : [];
}

export function healthEntryOf(receipt) {
  if (!receipt || typeof receipt !== "object") return null;
  if (!COMPLETED_VERDICTS.has(receipt.verdict)) return null;
  if (typeof receipt.head !== "string" || receipt.head.length === 0) return null;
  const isPreflight = Boolean(receipt.status?.preflight);
  const fullVerify = receipt.mode === "verify" && !isPreflight;
  const evidenceComplete = receipt.status?.evidenceComplete === true;
  const failure = receipt.status?.failure ?? null;
  const aborted = Boolean(
    failure?.timedOut || failure?.cleanupFailed || failure?.signal || failure?.spawnError
    || failure?.kind === "timeout" || failure?.kind === "lost-process"
    || receipt.status?.signal || receipt.status?.spawnError
    || /timed out/i.test(receipt.reason ?? ""),
  );
  return {
    head: receipt.head,
    verdict: receipt.verdict,
    reason: receipt.reason ?? "",
    recordedAt: receipt.recordedAt ?? null,
    owner: receipt.owner ?? null,
    mode: receipt.mode ?? null,
    runId: receipt.runId ?? null,
    failedLanes: failedLanesOf(receipt),
    evidenceComplete: receipt.status?.evidenceComplete ?? null,
    fullVerifyEvidence: receipt.status?.fullVerifyEvidence ?? null,
    kind: isPreflight ? "preflight" : fullVerify ? "full" : "partial",
    aborted,
    qualifying: fullVerify && evidenceComplete && !aborted,
  };
}

export function indexMainHealth({ env = process.env, readText } = {}) {
  const read = readText ?? ((file) => {
    try {
      return readFileSync(file, "utf8");
    } catch {
      return null;
    }
  });
  const latestQualifyingByHead = new Map();
  const latestOverallByHead = new Map();
  const consider = (map, health) => {
    const existing = map.get(health.head);
    if (!existing || String(health.recordedAt ?? "") >= String(existing.recordedAt ?? "")) map.set(health.head, health);
  };
  for (const dir of receiptDirs(env)) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      const text = read(path.join(dir, entry.name));
      if (typeof text !== "string") continue;
      let receipt;
      try {
        receipt = JSON.parse(text);
      } catch {
        continue;
      }
      const health = healthEntryOf(receipt);
      if (!health) continue;
      consider(latestOverallByHead, health);
      if (health.qualifying) consider(latestQualifyingByHead, health);
    }
  }
  const heads = new Set([...latestQualifyingByHead.keys(), ...latestOverallByHead.keys()]);
  const merged = [...heads].map((head) => {
    const qualifying = latestQualifyingByHead.get(head) ?? null;
    const overall = latestOverallByHead.get(head) ?? null;
    return {
      ...(qualifying ?? overall),
      qualifying: Boolean(qualifying),
      diagnosticVerdict: overall?.verdict ?? null,
      diagnosticRecordedAt: overall?.recordedAt ?? null,
    };
  });
  return merged.sort((a, b) => String(b.recordedAt ?? "").localeCompare(String(a.recordedAt ?? "")));
}

export function healthForSha(index, sha) {
  if (!sha || !Array.isArray(index)) return null;
  const exact = index.find((entry) => entry.head === sha);
  if (exact) return { entry: exact, ambiguous: false };
  if (sha.length < 7) return null;
  const matches = index.filter((entry) => entry.head.startsWith(sha));
  if (matches.length === 1) return { entry: matches[0], ambiguous: false };
  if (matches.length > 1) return { entry: null, ambiguous: true, matches: matches.length };
  return null;
}

function ageText(entry, now) {
  const time = Date.parse(entry.recordedAt ?? "");
  if (!Number.isFinite(time)) return "age unknown";
  const seconds = Math.max(0, Math.round((now - time) / 1000));
  return `age=${seconds}s`;
}

export function formatHealthEntry(entry, { now = Date.now() } = {}) {
  const failed = entry.failedLanes?.length ? ` failed=${entry.failedLanes.join(",")}` : "";
  const owner = entry.owner ? ` runOwner=${entry.owner}` : "";
  const evidence = entry.evidenceComplete == null ? "" : ` evidenceComplete=${entry.evidenceComplete}`;
  const diagnostic = entry.diagnosticVerdict && entry.diagnosticVerdict !== entry.verdict
    ? ` diagnosticVerdict=${entry.diagnosticVerdict}@${entry.diagnosticRecordedAt ?? "-"}`
    : "";
  return `${entry.head.slice(0, 10)} verdict=${entry.verdict} qualifying=${entry.qualifying === true} kind=${entry.kind ?? "-"} recordedAt=${entry.recordedAt ?? "-"} ${ageText(entry, now)}${owner}${evidence}${diagnostic}${failed} reason=${entry.reason}`;
}

function defaultResolveHead(rev, root) {
  const result = spawnSync("git", ["rev-parse", "--verify", `${rev}^{commit}`], { cwd: root, encoding: "utf8" });
  if (result.status !== 0) return null;
  const sha = String(result.stdout ?? "").trim();
  return sha || null;
}

export const USAGE = `flow main-health \u2014 shared record of completed gate verdicts per exact commit

Usage:
  bun scripts/flow/main-health.mjs --list
  bun scripts/flow/main-health.mjs <sha-or-prefix>
  bun scripts/flow/main-health.mjs --head <rev>

Only a full verification with complete evidence that ran to completion qualifies as health; focused, preflight, evidence-incomplete, timed-out, interrupted, and cleanup-failed receipts are diagnostics and exit 2.

Exits: 0 qualifying verdict is GREEN or AMBER, 1 qualifying RED, 2 unknown, ambiguous, or diagnostic-only.`;

export function main(argv = [], { env = process.env, root = path.resolve(path.dirname(SELF), "../.."), resolveHead = defaultResolveHead, now = Date.now(), log = console.log } = {}) {
  const args = argv.filter((arg) => arg !== "--");
  if (args.includes("--help") || args.includes("-h")) {
    log(USAGE);
    return 0;
  }
  const index = indexMainHealth({ env });
  if (!args.length || args.includes("--list")) {
    if (!index.length) log("flow main-health: no completed gate receipts recorded");
    for (const entry of index.slice(0, 20)) log(formatHealthEntry(entry, { now }));
    return 0;
  }
  const headFlag = args.indexOf("--head");
  const rev = headFlag >= 0 ? args[headFlag + 1] : args[0];
  if (!rev) {
    log(USAGE);
    return HEALTH_EXIT.unknown;
  }
  const looksLikeSha = /^[0-9a-f]{7,64}$/i.test(rev);
  const sha = headFlag >= 0 || !looksLikeSha ? resolveHead(rev, root) : rev;
  if (!sha) {
    log(`flow main-health: cannot resolve ${rev}`);
    return HEALTH_EXIT.unknown;
  }
  const found = healthForSha(index, sha);
  if (!found) {
    log(`flow main-health: no completed verdict recorded for ${sha.slice(0, 10)}`);
    return HEALTH_EXIT.unknown;
  }
  if (found.ambiguous) {
    log(`flow main-health: ${sha} matches ${found.matches} recorded heads; use a longer prefix`);
    return HEALTH_EXIT.unknown;
  }
  log(formatHealthEntry(found.entry, { now }));
  if (!found.entry.qualifying) {
    log("flow main-health: diagnostic only; no qualifying full verification recorded for this commit");
    return HEALTH_EXIT.unknown;
  }
  return found.entry.verdict === "RED" ? HEALTH_EXIT.red : HEALTH_EXIT.healthy;
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  process.exitCode = main(process.argv.slice(2));
}
