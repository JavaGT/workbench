// Heartbeat expiry for `ephemeral(cells, { ttlMs })` fields (issue #477).
//
// Every non-empty `.set` is a heartbeat for one (row, client) entry. When none
// arrives within ttlMs, the module commits an ordinary empty `.set` for that
// entry, so subscribers are told through the same re-authorised ephemeral
// delivery as any other update. There is no second fan-out path.

import { randomUUID } from 'node:crypto';

import * as eventHandles from './event-handle.ts';
import { principal } from './principal.ts';
import { membershipOwnerCol, membershipTable } from './scope-sql.ts';
import { getLog } from './log.ts';

const EXPIRY_PRINCIPAL = principal({ type: 'system', attributes: { expiry: 'ephemeral' } });

export interface EphemeralExpiryAction {
  actionId: string;
  type: string;
  payload: { owner: string; client: string; cells: Record<string, never> };
  principal: unknown;
}

// Runs the action on the application's write queue, only if `stillDue()` once
// its turn comes: a heartbeat committed ahead of it wins.
export type EphemeralExpiryRun = (action: EphemeralExpiryAction, stillDue: () => boolean) => Promise<unknown>;

export function createEphemeralExpiry({ entities, db }: { entities: Map<string, any>; db: any }) {
  const ttls = new Map<string, { entity: string; field: string; ttlMs: number }>();
  for (const entity of entities.values()) {
    for (const [field, descriptor] of Object.entries<any>(entity.fields ?? {})) {
      if (descriptor.kind !== 'ephemeral' || descriptor.ttlMs === undefined) continue;
      const type = eventHandles.fieldSet(entity.name, field).type;
      ttls.set(type, { entity: entity.name, field, ttlMs: descriptor.ttlMs });
    }
  }
  if (ttls.size === 0) return null;

  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let run: EphemeralExpiryRun | null = null;
  let stopped = false;

  function track(type: string, owner: string, client: string, live: boolean): void {
    const declared = ttls.get(type);
    if (!declared || stopped) return;
    const key = JSON.stringify([type, owner, client]);
    clearTimeout(timers.get(key));
    timers.delete(key);
    if (!live) return;
    const timer = setTimeout(() => void expire(key, type, owner, client), declared.ttlMs);
    timer.unref?.();
    timers.set(key, timer);
  }

  async function expire(key: string, type: string, owner: string, client: string): Promise<void> {
    timers.delete(key);
    if (!run || stopped) return;
    try {
      const result = await run(
        { actionId: randomUUID(), type, payload: { owner, client, cells: {} }, principal: EXPIRY_PRINCIPAL },
        () => !stopped && !timers.has(key),
      ) as { ok?: boolean; failure?: unknown } | null;
      if (result && result.ok === false) getLog().warn('system', 'ephemeral expiry refused', { type, failure: result.failure });
    } catch (err) {
      getLog().warn('system', 'ephemeral expiry failed', { type, err });
    }
  }

  return {
    consumer(events: readonly any[]): void {
      for (const event of events) {
        const data = event?.data;
        if (!ttls.has(event?.type) || !data) continue;
        track(event.type, String(data.owner), String(data.client), Object.keys(data.cells ?? {}).length > 0);
      }
    },
    // Entries that survived a restart get one fresh ttl to send a heartbeat.
    start(runner: EphemeralExpiryRun): void {
      run = runner;
      if (!db) return;
      for (const [type, { entity, field }] of ttls) {
        const rows = db
          .prepare(`SELECT ${membershipOwnerCol(entity)} AS owner, client_id AS client FROM ${membershipTable(entity, field)} WHERE cells != '{}'`)
          .all();
        for (const row of rows) track(type, String(row.owner), String(row.client), true);
      }
    },
    stop(): void {
      stopped = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
  };
}
