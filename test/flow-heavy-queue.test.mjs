import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  DEFAULT_TYPICAL_HOLD_MS,
  acquireLock,
  formatHeavyStatus,
  heavyStatus,
  liveHeavyTickets,
  queueEtaMs,
  registerHeavyTicket,
} from "../scripts/heavy-command.mjs";

const DEAD_PID = 999999;

test("queue ETA is zero for the front of a free slot and counts typical holds behind a holder", () => {
  assert.equal(queueEtaMs({ position: 1, holder: null }), 0);
  assert.equal(queueEtaMs({ position: 3, holder: null }), 2 * DEFAULT_TYPICAL_HOLD_MS);
  const holder = { heldMs: 4 * 60_000 };
  assert.equal(queueEtaMs({ position: 1, holder }), DEFAULT_TYPICAL_HOLD_MS - 4 * 60_000);
  assert.equal(queueEtaMs({ position: 3, holder }), (DEFAULT_TYPICAL_HOLD_MS - 4 * 60_000) + 2 * DEFAULT_TYPICAL_HOLD_MS);
  assert.equal(queueEtaMs({ position: 0, holder }), null);
});

test("heavyStatus shows holder, FIFO positions, waits, and ETAs; stale tickets are discarded", () => {
  const root = mkdtempSync(path.join(tmpdir(), "workbench-heavy-queue-"));
  try {
    const now = Date.now();
    const slot = path.join(root, "slot");
    mkdirSync(slot, { recursive: true });
    writeFileSync(path.join(slot, "owner"), String(process.pid));
    writeFileSync(path.join(slot, "command"), "bun run verify:concise\n");
    writeFileSync(path.join(slot, "acquired-at"), `${now - 4 * 60_000}\n`);

    const first = registerHeavyTicket(root, { label: "first job" });
    const second = registerHeavyTicket(root, { label: "second job" });
    const stale = path.join(root, "queue", `${String(now - 60_000).padStart(13, "0")}-${DEAD_PID}-abcdef`);
    mkdirSync(stale, { recursive: true });
    writeFileSync(path.join(stale, "owner"), String(DEAD_PID));
    writeFileSync(path.join(stale, "requested-at"), `${now - 60_000}\n`);

    const status = heavyStatus(root, { now, env: {} });
    assert.equal(status.holder.pid, process.pid);
    assert.equal(status.queue.length, 2);
    assert.equal(status.queue[0].dir, first);
    assert.equal(status.queue[0].position, 1);
    assert.equal(status.queue[1].dir, second);
    assert.equal(status.queue[0].etaMs, DEFAULT_TYPICAL_HOLD_MS - 4 * 60_000);
    assert.match(formatHeavyStatus(status).join("\n"), /heavy queue position=1 .*eta~/);
    assert.deepEqual(liveHeavyTickets(root, { now }).map((ticket) => ticket.dir), [first, second]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("tickets registered in the same millisecond keep registration order", () => {
	const root = mkdtempSync(path.join(tmpdir(), "workbench-heavy-order-"));
	try {
		const registered = [];
		for (let index = 0; index < 5; index += 1) registered.push(registerHeavyTicket(root, { label: `job ${index}` }));
		assert.deepEqual(liveHeavyTickets(root).map((ticket) => ticket.dir), registered);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("acquireLock grants the oldest ticket first and releases cleanly through the CLI contract", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "workbench-heavy-acquire-"));
  try {
    const lockDir = await acquireLock(root, { timeoutSeconds: 5, pollMs: 10, label: "job" });
    assert.equal(lockDir, path.join(root, "slot"));
    assert.deepEqual(liveHeavyTickets(root), []);
    assert.equal(heavyStatus(root, { env: {} }).holder.pid, process.pid);
    rmSync(lockDir, { recursive: true, force: true });
    const again = await acquireLock(root, { timeoutSeconds: 5, pollMs: 10, label: "job two" });
    assert.equal(again, lockDir);
    rmSync(lockDir, { recursive: true, force: true });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
