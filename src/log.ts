// Framework-wide structured logger. Agents and humans can read it.
//
// DESIGN:
//   One logger per application runtime. Nested asynchronous work resolves the
//   logger from its owning application context.
//   Every channel (auth, dispatch, http, live, projected, system) has its own
//   minimum level; messages below that level are dropped.  Output is configurable
//   — stderr (default), a file stream, or a callback for custom sinks.
//
// LEVELS (ascending severity):
//   trace < debug < info < warn < error
//
//   trace — ultra-verbose, every single step (only for deep debugging)
//   debug — internal decisions: scope compiled, dispatch result, hydrate shape
//   info  — operational milestones: server started, entity created, row removed
//   warn  — something went wrong but recovered: compute failed, blob reap failed
//   error — a hard failure the operator should investigate: dispatch error, auth bypass
//
// FORMAT:
//   JSON lines to stderr by default (one JSON object per line). An agent can read
//   stderr as newline-delimited JSON and feed it into any log parser.  In 'human'
//   mode, each entry is a colorized single-line summary for terminal readers.
//
// CHANNELS:
//   auth       — scope compilation, row-grant decisions, principal construction
//   dispatch   — kernel.dispatch, action dedup, event finalization
//   http       — request/response lifecycle (method, path, status, duration)
//   live       — WebSocket subscribe/unsubscribe, re-auth, emit
//   projected  — post-commit consumer: compute, serialize, cursor advance
//   system     — server start/stop, shutdown hooks, tick/reaper sweeps
//
// CONFIG:
//   Every framework module imports `getLog()` to reach the logger selected by
//   the current application operation. `withLog()` establishes that context at
//   application boundaries (request, dispatch, schema preparation). The fallback
//   logger is process-wide only for work that has no owning application.
//
//   const log = createLog({
//     level: 'info',               // global floor — channels override
//     channels: { auth: 'debug', dispatch: 'warn' },
//     format: 'json',              // 'json' | 'human'
//     output: process.stderr,      // writable stream or callback
//   });
//
// USAGE:
//   import { getLog } from './log.ts';
//   const log = getLog();
//   log.info('http', 'GET /notes/abc 200', { method: 'GET', path: '/notes/abc', status: 200, durationMs: 12 });
//   log.warn('auth', 'update denied', { entity: 'Note', id: 'n1', principal: 'bob', verb: 'update', reason: 'not owner' });
//   log.error('dispatch', 'dispatch failed', { err, actionId: '...', entity: 'Note', type: 'Note.create' });
//
//   The context object is serialized as-is into the JSON `ctx` field. Error objects
//   are keyed as `err` with { message, code, stack } expansion.

import { AsyncLocalStorage } from 'node:async_hooks';

export type LogContext = Record<string, unknown>;

export interface FrameworkLog {
  level: number;
  channels: Record<string, string>;
  format: string;
  trace(channel: string, message: string, ctx?: LogContext): void;
  debug(channel: string, message: string, ctx?: LogContext): void;
  info(channel: string, message: string, ctx?: LogContext): void;
  warn(channel: string, message: string, ctx?: LogContext): void;
  error(channel: string, message: string, ctx?: LogContext): void;
}

export interface CreateLogOptions {
  level?: string;
  channels?: Record<string, string>;
  format?: string;
  output?: NodeJS.WritableStream | ((...args: unknown[]) => void);
}

const applicationLog = new AsyncLocalStorage<FrameworkLog>();
let fallbackLog: FrameworkLog | null = null;

const LEVELS: Record<string, number> = Object.freeze({ error: 0, warn: 1, info: 2, debug: 3, trace: 4 });

function numericLevel(name: string): number {
  return LEVELS[name] ?? LEVELS.info;
}

// Color escape codes (terminal). Only used in 'human' format.
const ANSI: Record<string, string> = Object.freeze({ red: '\x1b[31m', yellow: '\x1b[33m', cyan: '\x1b[36m', dim: '\x1b[2m', reset: '\x1b[0m' });

function colorForLevel(level: string): string {
  switch (level) {
    case 'error': return ANSI.red;
    case 'warn':  return ANSI.yellow;
    case 'info':  return ANSI.cyan;
    case 'debug': return ANSI.dim;
    case 'trace': return ANSI.dim;
    default:      return '';
  }
}

function isoNow(): string {
  return new Date().toISOString();
}

// Upgrade an Error-like object into a safe { message, code, stack } record.
// Null/undefined/plain values pass through — only Error instances are expanded.
function serializeError(err: unknown): unknown {
  if (!err) return err;
  if (err instanceof Error) {
    return { message: err.message, code: (err as { code?: string }).code ?? undefined, stack: err.stack ?? undefined };
  }
  return err;
}

function formatHuman(level: string, channel: string, message: string, ctx: LogContext | undefined, _at: string): string {
  const c = colorForLevel(level);
  const tag = `${c}[${level.padEnd(5).toUpperCase()} ${channel.padEnd(8)}]${ANSI.reset}`;
  let line = `${tag} ${message}`;
  if (ctx && Object.keys(ctx).length > 0) {
    const parts: string[] = [];
    for (const [k, v] of Object.entries(ctx)) {
      if (k === 'err' || k === 'error') {
        parts.push(`${k}=${(serializeError(v) as { message?: string } | undefined)?.message ?? v}`);
      } else if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        parts.push(`${k}=${v}`);
      }
    }
    if (parts.length) line += ` ${ANSI.dim}${parts.join(' ')}${ANSI.reset}`;
  }
  return line;
}

export function createLog({ level = 'info', channels = {}, format = 'json', output = process.stderr }: CreateLogOptions = {}): FrameworkLog {
  const globalFloor = numericLevel(level);
  const channelFloors: Record<string, number> = {};
  for (const [ch, lvl] of Object.entries(channels)) {
    channelFloors[ch] = numericLevel(lvl);
  }

  function shouldLog(channel: string, msgLevel: string): boolean {
    const floor = channelFloors[channel] ?? globalFloor;
    return numericLevel(msgLevel) <= floor;
  }

  function emit(levelName: string, channel: string, message: string, ctx: LogContext | undefined = {}) {
    if (!shouldLog(channel, levelName)) return;

    if (typeof output === 'function') {
      output(levelName, channel, message, ctx);
      return;
    }

    if (format === 'json') {
      const entry: Record<string, unknown> = { level: levelName, channel, at: isoNow(), msg: message };
      if (ctx && Object.keys(ctx).length > 0) {
        const safeCtx: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(ctx)) {
          safeCtx[k] = k === 'err' || k === 'error' ? serializeError(v) : v;
        }
        entry.ctx = safeCtx;
      }
      output.write(JSON.stringify(entry) + '\n', 'utf8');
    } else {
      output.write(formatHuman(levelName, channel, message, ctx, isoNow()) + '\n', 'utf8');
    }
  }

  const log: FrameworkLog = {
    level: globalFloor,
    channels,
    format,
    trace(channel, message, ctx) { emit('trace', channel, message, ctx); },
    debug(channel, message, ctx) { emit('debug', channel, message, ctx); },
    info(channel, message, ctx)  { emit('info', channel, message, ctx); },
    warn(channel, message, ctx)  { emit('warn', channel, message, ctx); },
    error(channel, message, ctx) { emit('error', channel, message, ctx); },
  };

  return log;
}

// Retained for compatibility with callers that configure framework work lacking
// an application owner. Application construction never calls this function.
export function setAmbientLog(log: FrameworkLog | null) { fallbackLog = log; }

export function withLog(log: FrameworkLog | null | undefined, operation: () => unknown): unknown {
  if (!log) return operation();
  return applicationLog.run(log, operation);
}

export function getLog(): FrameworkLog {
  const ownedLog = applicationLog.getStore();
  if (ownedLog) return ownedLog;
  if (!fallbackLog) {
    fallbackLog = createLog({ level: 'warn', format: 'json', output: process.stderr });
  }
  return fallbackLog;
}

export type SwallowedErrorClassification = 'expected' | 'unexpected';

export interface SwallowedErrorContext {
  entity?: string;
  field?: string;
}

// True only for the node:sqlite missing-table failure (code ERR_SQLITE_ERROR
// with a "no such table" message). The message is read here for classification
// only and is never emitted by reportSwallowedError.
export function isNoSuchTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const { code, message } = err as { code?: unknown; message?: unknown };
  return code === 'ERR_SQLITE_ERROR' && typeof message === 'string' && /no such table/i.test(message);
}

// Classify-and-log for errors a caller deliberately swallows. Reporting never
// replaces the caller's fallback: 'expected' failures log at debug and
// 'unexpected' failures at warn, through getLog(). Only the phase,
// classification, error name, sqlite code, and declared entity/field
// identifiers are emitted — never err.message, err.stack, or row values.
export function reportSwallowedError(
  channel: string,
  phase: string,
  classification: SwallowedErrorClassification,
  err: unknown,
  context?: SwallowedErrorContext,
): void {
  try {
    const named = err !== null && (typeof err === 'object' || typeof err === 'function')
      ? err as { name?: unknown; code?: unknown }
      : null;
    const ctx: Record<string, unknown> = {
      phase,
      classification,
      errorName: typeof named?.name === 'string' ? named.name : 'Error',
    };
    if (typeof named?.code === 'string') ctx.code = named.code;
    if (typeof context?.entity === 'string') ctx.entity = context.entity;
    if (typeof context?.field === 'string') ctx.field = context.field;
    const log = getLog();
    if (classification === 'expected') log.debug(channel, 'swallowed error', ctx);
    else log.warn(channel, 'swallowed error', ctx);
  } catch {
    // Reporting must never change the caller's swallowed-error fallback.
  }
}
