// Transport-neutral collection delivery. A refresh materializes the current
// bounded, admitted result then reports membership/order changes as one delta.

import { mayRow } from './row-grant.mjs';
import { projectRowForRecipient } from './entity/projection.mjs';



import { compileSubscriptionRule } from './subscription-rule.mjs';


export class CollectionSubscriptionBackpressureError extends Error {
  constructor(message        ) { super(message); this.name = 'CollectionSubscriptionBackpressureError'; }
}































function isCompiled(rule                                             )                                   {
  return 'sql' in rule && 'params' in rule;
}

export function createCollectionSubscription({ db, entity, principal, rule, mayVerb, authorization = null, deliver, maxPendingDeliveries = 16 }                               )                         {
  if (!Number.isSafeInteger(maxPendingDeliveries) || maxPendingDeliveries < 1) throw new Error('maxPendingDeliveries must be a positive integer.');
  if (typeof deliver !== 'function') throw new Error('collection subscription deliver must be a function.');
  const compiled = isCompiled(rule) ? rule : compileSubscriptionRule(rule, entity);
  let previous                            = [];
  let baselineDelivered = false;
  let closed = false;
  let pending = 0;
  let tail = Promise.resolve();

  async function admittedRows()                                                                         {
    const { sql: scopeSql, params: scopeParams } = entity.scopeFilter(principal);
    // The compiled rule is server-produced and the scope predicate is framework-
    // produced. Their conjunction is the only collection query path.
    const sql = compiled.sql.includes(' WHERE ')
      ? compiled.sql.replace(' ORDER BY ', ` AND (${scopeSql}) ORDER BY `)
      : compiled.sql.replace(' ORDER BY ', ` WHERE (${scopeSql}) ORDER BY `);
    const raw = db.prepare(sql).all({ ...compiled.params, ...scopeParams });
    const rows                            = [];
    for (const value of raw) {
      const hydrated = entity.hydrate ? entity.hydrate(value, principal) : value;
      if (!hydrated) continue;
      const allowed = authorization
        ? (await authorization.admit({ category: 'entity', verb: 'read', operation: 'read', principal, entity: entity         , row: hydrated, resourceId: String(hydrated.id ?? '') })).admitted
        : await mayRow(entity         , 'read', hydrated, principal, mayVerb         );
      if (!allowed) continue;
      const projected = await projectRowForRecipient(entity         , hydrated, principal, { authorization });
      rows.push(Object.fromEntries(Object.entries(projected).filter(([field]) => compiled.select.includes(field))));
      if (rows.length > compiled.boundedResultPolicy.limit) break;
    }
    const overflow = rows.length > compiled.boundedResultPolicy.limit ? compiled.boundedResultPolicy.overflowMarker : null;
    return { rows: rows.slice(0, compiled.boundedResultPolicy.limit), overflow };
  }

  async function refreshNow()                                   {
    if (closed) return null;
    const { rows, overflow } = await admittedRows();
    const before = new Map(previous.map((row, index) => [String(row.id), index]));
    const after = new Map(rows.map((row, index) => [String(row.id), index]));
    const additions = rows.filter((row) => !before.has(String(row.id)));
    const removals = previous.filter((row) => !after.has(String(row.id))).map((row) => String(row.id));
    const reorderings = rows.flatMap((row, to) => {
      const from = before.get(String(row.id));
      return from !== undefined && from !== to ? [{ id: String(row.id), from, to }] : [];
    });
    const changed = additions.length > 0 || removals.length > 0 || reorderings.length > 0 || JSON.stringify(previous) !== JSON.stringify(rows);
    previous = rows;
    // The first refresh is an unconditional authoritative baseline (issue #163):
    // a client must be able to distinguish "empty" from "not yet loaded", so the
    // initial state envelope is emitted even when nothing matched. Subsequent
    // refreshes keep reporting real changes only.
    const emitBaseline = !baselineDelivered;
    baselineDelivered = true;
    if (!changed && overflow === null && !emitBaseline) return null;
    return Object.freeze({ type: 'collection', additions: Object.freeze(additions), removals: Object.freeze(removals), reorderings: Object.freeze(reorderings), rows: Object.freeze(rows), overflow });
  }

  function refresh()                                   {
    const result = tail.then(refreshNow, refreshNow);
    tail = result.then(() => {}, () => {});
    return result;
  }

  function notify(revision         )                {
    if (closed) return Promise.resolve();
    if (pending >= maxPendingDeliveries) return Promise.reject(new CollectionSubscriptionBackpressureError('Collection subscription pending-delivery limit exceeded.'));
    pending += 1;
    const run = async () => {
      try {
        const change = await refreshNow();
        if (change) await deliver(change, revision);
      } finally {
        pending -= 1;
      }
    };
    const result = tail.then(run, run);
    tail = result.catch(() => {});
    return result;
  }

  return {
    refresh,
    notify,
    close: () => { closed = true; },
    get pendingDeliveries() { return pending; },
  };
}

// A connection-owned cap kept separate from the ordinary resource fan-out cap.
export function createCollectionSubscriptionRegistry(maxSubscriptionsPerConnection = 32)                                                                                                                                                                                     {
  const subscriptions = new WeakMap                                     ();
  return {
    add(connection, subscription) {
      const current = subscriptions.get(connection) ?? new Set                        ();
      if (current.size >= maxSubscriptionsPerConnection && !current.has(subscription)) throw new CollectionSubscriptionBackpressureError('Collection subscription limit exceeded.');
      current.add(subscription);
      subscriptions.set(connection, current);
    },
    remove(connection, subscription) { subscriptions.get(connection)?.delete(subscription); },
    count(connection) { return subscriptions.get(connection)?.size ?? 0; },
  };
}
