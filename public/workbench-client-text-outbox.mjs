// CRDT-text durable lane adapter. Persistence remains in the existing replica
// store; this module owns only head sending, retry and suspension semantics.
import { clientFailure, decodeResult } from './workbench-client-errors.mjs';

export function createTextOutbox({ replicaState, baseUrl, path, fetchImpl = globalThis.fetch }) {
  const sendChains = new Map();
  let suspended = false;

  function serialize(document, send) {
    const prior = sendChains.get(document) ?? Promise.resolve();
    const next = prior.catch(() => {}).then(send);
    sendChains.set(document, next);
    return next.finally(() => {
      if (sendChains.get(document) === next) sendChains.delete(document);
    });
  }

  function result(status, record, extra = {}) {
    return { ok: status === 'committed', status, opId: record.actionId, actionId: record.actionId, ...extra };
  }

  async function send(document, id, field, expectedCounter) {
    return serialize(document, async () => {
      const record = await replicaState.head(document);
      if (!record) return { ok: false, status: 'failed-rolled-back', opId: null, failure: clientFailure('not-found', 'text outbox is empty') };
      if (record.status === 'blocked') return result('blocked', record, { failure: record.failure });
      if (record.counter !== expectedCounter) return result('queued', record, { waitingFor: record.actionId });
      if (suspended) return result('outcome-unknown', record, { deliveryError: { message: 'text delivery is suspended' } });
      try {
        const res = await fetchImpl(`${baseUrl}${path}/${id}/${field}/apply`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'x-workbench-action-id': record.actionId },
          body: record.body,
        });
        if (suspended) return result('outcome-unknown', record, { deliveryError: { message: 'text delivery is suspended' } });
        const decoded = await decodeResult(res);
        if (suspended) return result('outcome-unknown', record, { deliveryError: { message: 'text delivery is suspended' } });
        if (!decoded.ok) {
          if (decoded.failure) {
            await replicaState.block(document, record.counter, decoded.failure);
            return result('blocked', record, { failure: decoded.failure });
          }
          return result('outcome-unknown', record, { deliveryError: { message: decoded.error } });
        }
        await replicaState.commit(document, record.counter);
        return result('committed', record, { row: decoded.value });
      } catch (error) {
        return result('outcome-unknown', record, { deliveryError: { message: error?.message ?? String(error) } });
      }
    });
  }

  async function retry(document, id, field) {
    const head = await replicaState.head(document);
    if (!head) return { ok: false, status: 'failed-rolled-back', opId: null, failure: clientFailure('not-found', 'text outbox is empty') };
    if (head.status === 'blocked') return result('blocked', head, { failure: head.failure });
    return send(document, id, field, head.counter);
  }

  return {
    send,
    retry,
    reserve: (document, generate) => replicaState.reserve(document, generate),
    head: (document) => replicaState.head(document),
    reconcile: (document, observation) => replicaState.reconcile(document, observation),
    setSuspended(value) {
      suspended = value === true;
    },
  };
}
