#!/usr/bin/env bun
// Serialize heavyweight check/test commands machine-wide so concurrent agents
// queue instead of colliding (load spikes, Vite-cache thrash, benchmark
// contamination). Consensus design:
// - Lock is an atomic `mkdir` lockdir under a SHARED absolute path, so Scope and
//   Workbench coordinate with each other.
// - Writers take a FIFO ticket first; only the oldest live ticket may claim
//   the slot. Status shows the holder and queue with a rough capped ETA.
// - Stale locks are detected by PID liveness (never by age alone — a valid
//   type-check can legitimately run long). A lock whose owner cannot be read is
//   presumed dead once the slot is older than OWNER_GRACE_MS — that recovers the
//   crash-between-mkdir-and-owner-write state that plain PID liveness can never
//   clear (the old code treated an unreadable owner as alive forever). A slot
//   mtime ahead of the local clock (clock/fs skew) is treated as stale at once —
//   no holder can legitimately create a lock 'in the future', and a skewed mtime
//   would otherwise satisfy the grace comparison forever.
// - Timeout expires with exit code 75 (EX_TEMPFAIL); the caller decides.
// - The exact child exit code passes through; output is not filtered.
//
// Usage: bun scripts/heavy-command.mjs [--timeout-seconds N] -- <command> [args...]
//        bun scripts/heavy-command.mjs status   (holder + FIFO queue with rough ETAs)
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LOCK_ROOT = process.env.SCOPE_HEAVY_LOCK_DIR ?? join(tmpdir(), 'scope-heavy-lock');
// Fixed slot name — mutual exclusion needs ONE slot (unique names would let every
// caller win immediately), and it must stay `slot` so Scope and Workbench
// coordinate on the same artifact.
const LOCK_NAME = 'slot';
const POLL_MS = 2000;
const DEFAULT_TIMEOUT_SECONDS = 900;
// How long a slot with an unreadable/missing owner is presumed to belong to a
// holder still between mkdir and its owner-write. 10s dwarfs that microsecond
// window while keeping next-run recovery prompt (bounded by POLL_MS).
const OWNER_GRACE_MS = 10_000;
// A slot mtime ahead of the local clock by more than this is clock/fs skew, not
// evidence of a live holder. Without this guard a skewed (future) mtime makes
// the grace comparison below always true — `now - mtimeMs` goes negative — which
// would keep a crashed lock alive indefinitely. Treat it as stale at once.
const FUTURE_SKEW_TOLERANCE_MS = 5_000;
const QUEUE_DIRNAME = 'queue';
export const DEFAULT_TYPICAL_HOLD_MS = 10 * 60_000;
const TICKET_NAME_RE = /^\d{13}-\d+-[0-9a-f]{6}$/;

export class SlotContentionError extends Error {
	constructor(message, { position = null, etaMs = null, waitMs = null } = {}) {
		super(message);
		this.name = 'SlotContentionError';
		this.exitCode = 75;
		this.reason = 'queued-timeout';
		this.position = position;
		this.etaMs = etaMs;
		this.waitMs = waitMs;
	}
}

export function typicalHoldMs(env = process.env) {
	const parsed = Number(env.WORKBENCH_HEAVY_TYPICAL_HOLD_MS);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TYPICAL_HOLD_MS;
}

export function queueEtaMs({ position, holder = null, typicalMs = DEFAULT_TYPICAL_HOLD_MS } = {}) {
	if (!Number.isInteger(position) || position < 1) return null;
	if (!Number.isFinite(typicalMs) || typicalMs <= 0) return null;
	if (!holder) return (position - 1) * typicalMs;
	const remaining = Number.isFinite(holder.heldMs) ? Math.max(0, typicalMs - holder.heldMs) : typicalMs;
	return remaining + (position - 1) * typicalMs;
}

// Owner liveness. The owner PID lives in <lockDir>/owner, written atomically
// (temp file + rename), so a crash never leaves a half-written owner. A slot
// whose owner is missing/unreadable means the holder crashed inside that write
// window — or is just starting up; the slot directory's age disambiguates.
export function ownerAlive(lockDir, now = Date.now()) {
	let pid;
	try {
		pid = Number.parseInt(readFileSync(join(lockDir, 'owner'), 'utf8'), 10);
	} catch {
		pid = NaN;
	}
	if (!Number.isInteger(pid) || pid <= 0) {
		let stat;
		try {
			stat = statSync(lockDir);
		} catch {
			return false; // slot vanished — nobody holds it
		}
		const ageMs = now - stat.mtimeMs;
		// A mtime ahead of the clock (beyond a small tolerance) is skew on the
		// holder's clock or filesystem, not evidence of a live holder. Without this
		// guard a skewed (future) mtime would satisfy the grace comparison below
		// always true — `now - mtimeMs` goes negative — which would keep a crashed
		// lock alive indefinitely. Treat it as stale at once.
		if (ageMs < -FUTURE_SKEW_TOLERANCE_MS) return false;
		return ageMs < OWNER_GRACE_MS;
	}
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error.code === 'EPERM'; // EPERM means the process exists but is not ours
	}
}

// Atomically publish the owner PID: write a temp file in the same directory,
// then rename it into place (rename is atomic on POSIX). A crash in between
// leaves the slot without an owner, which ownerAlive() recovers after the grace
// period instead of blocking every later caller.
export function writeOwner(lockDir) {
	const ownerPath = join(lockDir, 'owner');
	const tmpPath = join(lockDir, `.owner.tmp-${process.pid}`);
	writeFileSync(tmpPath, String(process.pid));
	renameSync(tmpPath, ownerPath);
}

function queueDirOf(lockRoot) {
	return join(lockRoot, QUEUE_DIRNAME);
}

function readTicketText(dir, name) {
	try {
		return readFileSync(join(dir, name), 'utf8').trim();
	} catch {
		return '';
	}
}

function readTicketInt(dir, name) {
	const parsed = Number.parseInt(readTicketText(dir, name), 10);
	return Number.isInteger(parsed) ? parsed : null;
}

export function registerHeavyTicket(lockRoot, { label = '' } = {}) {
	const dir = queueDirOf(lockRoot);
	mkdirSync(dir, { recursive: true });
	let requestedAt = Date.now();
	const latest = liveHeavyTickets(lockRoot).reduce((max, ticket) => Math.max(max, ticket.requestedAt), 0);
	if (requestedAt <= latest) requestedAt = latest + 1;
	for (let attempt = 0; attempt < 20; attempt += 1) {
		const name = `${String(requestedAt).padStart(13, '0')}-${process.pid}-${randomBytes(3).toString('hex')}`;
		const ticketDir = join(dir, name);
		try {
			mkdirSync(ticketDir);
		} catch (error) {
			if (error.code === 'EEXIST') continue;
			throw error;
		}
		try {
			writeOwner(ticketDir);
			writeFileSync(join(ticketDir, 'label'), `${label}\n`);
			writeFileSync(join(ticketDir, 'requested-at'), `${requestedAt}\n`);
			return ticketDir;
		} catch (error) {
			rmSync(ticketDir, { recursive: true, force: true });
			throw error;
		}
	}
	throw new Error('heavy-command: could not register a queue ticket');
}

export function liveHeavyTickets(lockRoot, { now = Date.now() } = {}) {
	const dir = queueDirOf(lockRoot);
	let entries;
	try {
		entries = readdirSync(dir);
	} catch {
		return [];
	}
	const tickets = [];
	for (const entry of entries.filter((name) => TICKET_NAME_RE.test(name)).sort()) {
		const ticketDir = join(dir, entry);
		if (!ownerAlive(ticketDir, now)) {
			rmSync(ticketDir, { recursive: true, force: true });
			continue;
		}
		const requestedAt = readTicketInt(ticketDir, 'requested-at') ?? Number(entry.slice(0, 13));
		const pid = Number.parseInt(readTicketText(ticketDir, 'owner'), 10);
		tickets.push({
			dir: ticketDir,
			pid: Number.isInteger(pid) ? pid : null,
			label: readTicketText(ticketDir, 'label'),
			requestedAt,
			waitMs: Math.max(0, now - requestedAt),
		});
	}
	tickets.sort((a, b) => a.requestedAt - b.requestedAt || a.dir.localeCompare(b.dir));
	tickets.forEach((ticket, index) => { ticket.position = index + 1; });
	return tickets;
}

export function heavyStatus(lockRoot, { now = Date.now(), env = process.env } = {}) {
	const slot = join(lockRoot, LOCK_NAME);
	let holder = null;
	if (ownerAlive(slot, now)) {
		const pid = Number.parseInt(readTicketText(slot, 'owner'), 10);
		const acquiredAt = readTicketInt(slot, 'acquired-at');
		holder = {
			pid: Number.isInteger(pid) ? pid : null,
			label: readTicketText(slot, 'command'),
			acquiredAt,
			heldMs: acquiredAt ? Math.max(0, now - acquiredAt) : null,
		};
	}
	const typicalMs = typicalHoldMs(env);
	const queue = liveHeavyTickets(lockRoot, { now }).map((ticket) => ({
		...ticket,
		etaMs: queueEtaMs({ position: ticket.position, holder, typicalMs }),
	}));
	return { holder, queue };
}

export function formatHeavyStatus(status) {
	const lines = [];
	if (status.holder) {
		const holder = status.holder;
		lines.push(`heavy holder pid=${holder.pid ?? '-'}${holder.label ? ` label=${holder.label}` : ''}${holder.heldMs == null ? '' : ` held=${holder.heldMs}ms`}`);
	}
	for (const ticket of status.queue) {
		lines.push(`heavy queue position=${ticket.position} pid=${ticket.pid ?? '-'} waited=${ticket.waitMs}ms eta~${ticket.etaMs}ms${ticket.label ? ` label=${ticket.label}` : ''}`);
	}
	return lines;
}

// Acquire the single fixed slot through the FIFO ticket queue, recovering
// stale locks automatically. Only the oldest live ticket may claim the slot.
export async function acquireLock(
	lockRoot,
	{ timeoutSeconds = DEFAULT_TIMEOUT_SECONDS, pollMs = POLL_MS, label = '', onWait } = {}
) {
	mkdirSync(lockRoot, { recursive: true });
	const lockDir = join(lockRoot, LOCK_NAME);
	const ticketDir = registerHeavyTicket(lockRoot, { label });
	const startedAt = Date.now();
	try {
		while (true) {
			const tickets = liveHeavyTickets(lockRoot);
			const oldest = tickets[0];
			if (oldest?.dir === ticketDir) {
				if (!ownerAlive(lockDir)) {
					rmSync(lockDir, { recursive: true, force: true }); // owner is provably dead
				}
				try {
					mkdirSync(lockDir);
					writeOwner(lockDir);
					writeFileSync(join(lockDir, 'acquired-at'), `${Date.now()}\n`);
					if (label) writeFileSync(join(lockDir, 'command'), `${label}\n`);
					rmSync(ticketDir, { recursive: true, force: true });
					return lockDir;
				} catch {
					/* occupied by a live owner — wait for the current holder */
				}
			}
			if ((Date.now() - startedAt) / 1000 > timeoutSeconds) {
				const status = heavyStatus(lockRoot);
				const mine = status.queue.find((ticket) => ticket.dir === ticketDir);
				throw new SlotContentionError(
					`heavy-command: timed out after ${timeoutSeconds}s waiting for a heavy-command slot (position=${mine?.position ?? '?'}${mine?.etaMs == null ? '' : ` eta~${mine.etaMs}ms`}); end your turn and retry when the queue drains instead of polling in a loop`,
					{ position: mine?.position ?? null, etaMs: mine?.etaMs ?? null, waitMs: Date.now() - startedAt },
				);
			}
			onWait?.(heavyStatus(lockRoot));
			await new Promise((resolveSleep) => setTimeout(resolveSleep, pollMs));
		}
	} catch (error) {
		rmSync(ticketDir, { recursive: true, force: true });
		throw error;
	}
}

async function main() {
	const rawArgs = process.argv.slice(2);
	// pnpm injects its own `--` before script arguments; strip any leading ones.
	while (rawArgs[0] === '--') rawArgs.shift();
	if (rawArgs[0] === 'status') {
		const lines = formatHeavyStatus(heavyStatus(LOCK_ROOT));
		console.log(lines.length ? lines.join('\n') : 'heavy: slot free, queue empty');
		return;
	}
	let timeoutSeconds = DEFAULT_TIMEOUT_SECONDS;
	if (rawArgs[0] === '--timeout-seconds') {
		timeoutSeconds = Number.parseInt(rawArgs[1] ?? '', 10);
		if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) {
			console.error('heavy-command: --timeout-seconds needs a positive integer');
			process.exit(1);
		}
		rawArgs.splice(0, 2);
	}
	const [separator, ...command] = rawArgs;
	// Accept both `-- cmd` and a bare command list (pnpm's `--` may already have
	// been consumed by the shell or stripped above).
	if ((separator !== '--' && separator?.startsWith('-')) || command.length === 0) {
		console.error('usage: heavy-command.mjs [--timeout-seconds N] -- <command> [args...] | heavy-command.mjs status');
		process.exit(1);
	}
	const finalCommand = separator === '--' ? command : [separator, ...command];

	let lastWaitLog = 0;
	const lockDir = await acquireLock(LOCK_ROOT, {
		timeoutSeconds,
		label: finalCommand.join(' '),
		onWait: (status) => {
			if (Date.now() - lastWaitLog < 30_000) return;
			lastWaitLog = Date.now();
			const mine = status.queue[0];
			console.error(`heavy-command: queue position=${mine?.position ?? '?'} waited=${mine?.waitMs ?? '?'}ms eta~${mine?.etaMs ?? '?'}ms holder=${status.holder ? `pid=${status.holder.pid}` : 'none'}; run bun scripts/flow/gate.mjs status for details`);
		},
	});
	writeFileSync(join(lockDir, 'command'), finalCommand.join(' '));

	let result;
	try {
		result = spawnSync(finalCommand[0], finalCommand.slice(1), { stdio: 'inherit' });
	} finally {
		rmSync(lockDir, { recursive: true, force: true });
	}
	process.exit(result?.status ?? 1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	main().catch((error) => {
		console.error(error.message);
		process.exit(error.exitCode ?? 75);
	});
}
