// One logical coordinator over the two existing durable mutation lanes.
// It owns no persistence: action/CRUD rows stay in the local log and CRDT text
// heads stay in the replica store. The adapters keep their distinct ordering
// semantics (action leader election vs transactional text reservation).
export function createOutboxCoordinator({ action, text }) {
  let closed = false;
  let suspended = false;

  function ensureOpen() {
    if (closed) throw new Error('outbox coordinator is closed');
  }

  function setSuspended(value) {
    if (closed) return;
    suspended = value === true;
    action.setSuspended(suspended);
    text.setSuspended(suspended);
  }

  return {
    send(request) {
      ensureOpen();
      return action.send(request);
    },
    snapshot() {
      return action.snapshot();
    },
    observe(callback) {
      return action.observe(callback);
    },
    flush() {
      ensureOpen();
      return action.flush();
    },
    dismiss(entryId) {
      ensureOpen();
      return action.dismiss(entryId);
    },
    noteCommittedEvent(scope, actionId, seq) {
      return action.noteCommittedEvent(scope, actionId, seq);
    },
    text: {
      reserve(document, generate) {
        ensureOpen();
        return text.reserve(document, generate);
      },
      head(document) {
        ensureOpen();
        return text.head(document);
      },
      reconcile(document, observation) {
        ensureOpen();
        return text.reconcile(document, observation);
      },
      send(document, id, field, expectedCounter) {
        ensureOpen();
        return text.send(document, id, field, expectedCounter);
      },
      retry(document, id, field) {
        ensureOpen();
        return text.retry(document, id, field);
      },
    },
    suspend() {
      setSuspended(true);
    },
    resume() {
      setSuspended(false);
    },
    close() {
      if (closed) return;
      closed = true;
      suspended = true;
      action.close();
      text.setSuspended(true);
    },
    get suspended() { return suspended; },
  };
}
