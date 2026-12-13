// workbench-client-delivery-ops-5.mjs — browser SDK slice. The public surface is re-exported by
// ./workbench-client.mjs; this module is loaded by the browser over HTTP.
import { createOpLifecycle } from './workbench-client-core.mjs';

export function install4(S) {
  S.actionCounter = 0;
  S.snapshotOnly = S.configuredFold === undefined;
  S.fold = S.configuredFold ?? ((snapshot) => snapshot);
  S.FOLD_ECHO_GRACE_MS = 200;
  S.deliveryChain = Promise.resolve();
  S.deliveryRunning = 0;
  S.queuedDeliveries = 0;
  S.deliveryOverflow = false;
  S.deliveryOverflowGeneration = 0;
  S.maxBufferedEvents = Infinity;
  S.resyncBackoffBase = 50;
  S.maxResyncBackoff = 1000;
  S.recoveryAttemptLimit = Infinity;
  S.boundedGapRecovery = false;
  S.retryCatchupOnFoldError = false;
  S.recoverableStale = false;
  S.stale = false;
  S.onBufferOverflow = null;
  S.onRecoveryRetry = null;
  S.onRecoveryStale = null;
  S.MAX_SNAPSHOT_BOOTSTRAPS_PER_CYCLE = 4;
  S.LIVE_RETRY_REASONS = new Set(['cursor-moved', 'fence-mismatch', 'lease-budget-exhausted', 'snapshot-contention']);
  S.snapshotRecoveryFloor = null;
  // Server-seen seq floor (subscribe ack / checkpoint currentSeq): the
  // earliest seq the server has shown us that our cursor has not reached.
  // Persisted until the cursor covers it — an empty replay must escalate to
  // snapshot recovery instead of settling live below a shown seq. Min, not
  // max: the floor is the first owed seq (mirrors scope-store noteGapFloor).
  S.serverSeenFloor = null;
  S.snapshotRecoveryRequested = false;
  S.snapshotRecoveryRunning = false;
  S.snapshotRecoveryWaiters = [];
  S.snapshotRecoveryCycle = null;
  S.snapshotRecoveryCycleSeq = 0;
  S.lastSnapshotInstalledFromReceipt = false;
  S.catchupRecoveryRequested = false;
  S.catchupRecoveryRunning = false;
  S.catchupRecoveryWaiters = [];
  S.catchupRecoveryCycle = null;
  S.catchupRecoveryCycleSeq = 0;
  S.listeners = new Set();
  ({ operations: S.operations, makeOperation: S.makeOperation, shouldReconcile: S.shouldReconcile, count: S.count } = createOpLifecycle());
  S.recoveryRetryWaiters = new Set();
  S.admissionWaiters = [];
  S.recoveryWarningTimer = null;
  S.recoveryWarningActive = false;
  S.DELIVERY_ENVELOPE_KINDS = new Set(['event', 'state', 'resync', 'state-invalidate', 'notification', 'snapshot-patch']);
  S.SNAPSHOT_PATCH_OPERATIONS = new Set(['replace-fields', 'put-keyed', 'remove-keyed', 'replace-many', 'replace-one', 'replace-value']);
  S.reconnectLoop = null;
  S.configureRecovery = function configureRecovery(policy = {}) {
    if (Number.isSafeInteger(policy.maxBufferedEvents) && policy.maxBufferedEvents >= 0) S.maxBufferedEvents = policy.maxBufferedEvents;
    if (Number.isFinite(policy.resyncBackoffBase) && policy.resyncBackoffBase >= 0) S.resyncBackoffBase = policy.resyncBackoffBase;
    if (Number.isFinite(policy.maxResyncBackoff) && policy.maxResyncBackoff >= 0) S.maxResyncBackoff = policy.maxResyncBackoff;
    if (Number.isSafeInteger(policy.recoveryAttemptLimit) && policy.recoveryAttemptLimit > 0) {
      S.recoveryAttemptLimit = policy.recoveryAttemptLimit;
      S.MAX_SNAPSHOT_BOOTSTRAPS_PER_CYCLE = policy.recoveryAttemptLimit;
    }
    if (typeof policy.onBufferOverflow === 'function') S.onBufferOverflow = policy.onBufferOverflow;
    if (typeof policy.onRecoveryRetry === 'function') S.onRecoveryRetry = policy.onRecoveryRetry;
    if (typeof policy.onRecoveryStale === 'function') S.onRecoveryStale = policy.onRecoveryStale;
    if (typeof policy.boundedGapRecovery === 'boolean') S.boundedGapRecovery = policy.boundedGapRecovery;
    if (typeof policy.retryCatchupOnFoldError === 'boolean') S.retryCatchupOnFoldError = policy.retryCatchupOnFoldError;
    if (typeof policy.recoverableStale === 'boolean') S.recoverableStale = policy.recoverableStale;
  };
  S.clearStale = function clearStale() {
    if (!S.stale) return;
    // A server-seen floor still above the cursor is still owed: successful
    // applies en route do not clear stale until the floor is covered.
    if (!S.serverSeenFloorCovered()) return;
    S.stale = false;
    try { S.onRecoveryStale?.(false); } catch { /* isolate consumers */ }
  };
  S.markStale = function markStale() {
    if (!S.recoverableStale) {
      S.becomeUnavailable();
      return;
    }
    S.stale = true;
    S.status = 'live';
    try { S.onRecoveryStale?.(true); } catch { /* isolate consumers */ }
  };
  S.noteServerSeenFloor = function noteServerSeenFloor(seq) {
    if (!Number.isSafeInteger(seq) || seq < 0) return;
    S.serverSeenFloor = S.serverSeenFloor == null ? seq : Math.min(S.serverSeenFloor, seq);
    if (S.cursorAnchor(S.cursor) >= S.serverSeenFloor) S.serverSeenFloor = null;
  };
  S.serverSeenFloorCovered = function serverSeenFloorCovered() {
    return S.serverSeenFloor == null || S.cursorAnchor(S.cursor) >= S.serverSeenFloor;
  };
  S.deliveryFloor = function deliveryFloor(envelopes) {
    let floor = null;
    for (const envelope of envelopes ?? []) {
      const span = envelope?.seqSpan ?? envelope?.seq;
      const hi = Array.isArray(span) ? span[1] : span;
      if (Number.isSafeInteger(hi) && hi >= 0) floor = floor == null ? hi : Math.max(floor, hi);
    }
    return floor;
  };
  S.recoverGap = async function recoverGap(envelope, generation) {
    const attempts = S.boundedGapRecovery ? S.recoveryAttemptLimit : 1;
    const floor = S.deliveryFloor([envelope]);
    let escalated = false;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (S.closed || S.status === 'revoked' || generation !== S.connectionGeneration) return;
      try {
        await S.recover('catchup');
      } catch (error) {
        if (!S.closed && S.status !== 'revoked') S.markStale();
        throw error;
      }
      if (S.closed || S.status === 'revoked' || generation !== S.connectionGeneration) return;
      let applied = S.applyAuthoritative(envelope);
      if (applied.status === 'resync' || applied.status === 'fold-error') {
        const recovery = S.requestSnapshotRecovery(undefined, !S.hasUnknownTransmission(), true);
        if (!S.hasUnknownTransmission()) await recovery;
        if (S.closed || S.status === 'revoked' || generation !== S.connectionGeneration) return;
        applied = S.applyAuthoritative(envelope);
        if (applied.status === 'resync' || applied.status === 'fold-error') {
          if (floor == null || S.cursorAnchor(S.cursor) >= floor) return;
          if (!S.closed && S.status !== 'revoked') S.markStale();
          throw new Error('delivery remains unfoldable after snapshot recovery');
        }
      }
      if (applied.status !== 'gap') return;
      if (!escalated) {
        escalated = true;
        const recovery = S.requestSnapshotRecovery(undefined, !S.hasUnknownTransmission(), true);
        if (!S.hasUnknownTransmission()) await recovery;
        if (S.closed || S.status === 'revoked' || generation !== S.connectionGeneration) return;
        applied = S.applyAuthoritative(envelope);
        if (applied.status === 'resync' || applied.status === 'fold-error') {
          if (floor == null || S.cursorAnchor(S.cursor) >= floor) return;
          if (!S.closed && S.status !== 'revoked') S.markStale();
          throw new Error('delivery remains unfoldable after snapshot recovery');
        }
        if (applied.status !== 'gap') return;
      }
      if (attempt + 1 < attempts && !(await S.waitForRecoveryRetry(attempt))) return;
    }
    if (!S.closed && S.status !== 'revoked') S.markStale();
    throw new Error('delivery remains gapped after catch-up');
  };
  S.whenSettled = async function whenSettled() {
    for (;;) {
      const settled = S.deliveryChain;
      await settled;
      if (settled === S.deliveryChain) return;
    }
  };
  S.ready = S.start();
  S.ready.catch(() => {});
}
