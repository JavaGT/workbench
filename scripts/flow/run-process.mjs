import { spawn } from "node:child_process";

const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];
export const SIGNAL_EXIT_CODES = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };

function groupAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

export async function runGroupedProcess(command, args = [], { cwd, env, timeoutMs, stdio = "inherit", killGraceMs = 5_000 } = {}) {
  const startedAt = Date.now();
  let child;
  try {
    child = spawn(command, args, { cwd, env, stdio, detached: process.platform !== "win32" });
  } catch (error) {
    return { status: null, signal: null, error, timedOut: false, cleanupFailed: false, parentSignal: null, elapsedMs: 0 };
  }
  return await new Promise((resolveRun) => {
    let timedOut = false;
    let parentSignal = null;
    let spawnError = null;
    let finished = false;
    let timeoutTimer = null;
    let graceTimer = null;
    const killGroup = (signal) => {
      if (!child.pid) return;
      if (process.platform === "win32") {
        try { child.kill(signal); } catch { }
        return;
      }
      try {
        process.kill(-child.pid, signal);
      } catch {
        try { child.kill(signal); } catch { }
      }
    };
    const onSignal = (signal) => {
      parentSignal ??= signal;
      killGroup(signal);
    };
    const handlers = new Map(SIGNALS.map((signal) => [signal, () => onSignal(signal)]));
    for (const [signal, handler] of handlers) process.on(signal, handler);
    const cleanupTimers = () => {
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (graceTimer) clearTimeout(graceTimer);
      for (const [signal, handler] of handlers) process.off(signal, handler);
    };
    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      timeoutTimer = setTimeout(() => {
        timedOut = true;
        killGroup("SIGTERM");
        graceTimer = setTimeout(() => killGroup("SIGKILL"), killGraceMs);
      }, timeoutMs);
    }
    child.on("error", (error) => {
      spawnError = error;
    });
    child.on("close", async (code, signal) => {
      if (finished) return;
      finished = true;
      let cleanupFailed = false;
      if ((timedOut || parentSignal) && child.pid && process.platform !== "win32") {
        if (groupAlive(child.pid)) killGroup("SIGKILL");
        const deadline = Date.now() + killGraceMs;
        while (groupAlive(child.pid) && Date.now() < deadline) await sleep(100);
        cleanupFailed = groupAlive(child.pid);
      }
      cleanupTimers();
      resolveRun({
        status: code,
        signal: signal ?? null,
        error: spawnError,
        timedOut,
        cleanupFailed,
        parentSignal,
        elapsedMs: Date.now() - startedAt,
      });
    });
  });
}

export function signalExitCode(signal) {
  return SIGNAL_EXIT_CODES[signal] ?? 1;
}
