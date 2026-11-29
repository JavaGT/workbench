// workbench-client-live-list-methods-1.mjs — browser SDK slice. The public surface is re-exported by
// ./workbench-client.mjs; this module is loaded by the browser over HTTP.
import { HANDLED_CRUD_VERBS, HANDLED_FIELD_OPS, isPlainJsonObject } from './workbench-client-core.mjs';
import { createLiveDeliverySession, LIVE_DELIVERY_INTERNALS } from './workbench-client-delivery.mjs';
import { LiveList } from './workbench-client-live-list.mjs';

const LiveListMethods = {
  async _startSession() {
    let subscriptionAck = null;
    let retryScheduledResolve = null;
    const retryScheduled = new Promise((resolve) => { retryScheduledResolve = resolve; });
    this._retryScheduledResolve = retryScheduledResolve;

    const session = createLiveDeliverySession({
      bootstrap: (input) => this._bootstrap(input),
      subscribe: async ({ generation }) => {
        this._generation = generation;
        const ack = await this._channel.subscribe(this._entity, this._id, {
          fields: this._fields,
          pace: this._pace,
          onCheckpoint: ({ currentSeq }) => this._onCheckpoint(currentSeq),
          onResync: (control) => this._onLiveResync(control),
        }, (envelope) => this._onLiveEnvelope(envelope));
        subscriptionAck = ack;
        return {
          close: () => {
            this._unsubscribePromise = Promise.resolve(this._channel.unsubscribe(this._entity, this._id)).catch(() => {});
          },
        };
      },
      validateSnapshot: (snapshot, result) => this._validateSnapshot(snapshot, result),
      fold: (_base, envelope) => this._foldEnvelope(envelope),
      sendAction: async () => { throw new Error('LiveList does not dispatch actions'); },
      onRecoveryStart: () => {
        if (this._bufferOverflow) this._setStatus('buffer-overflow');
        else this._setStatus(this._snapshotInstalled ? 'resyncing' : 'bootstrapping');
      },
    });
    this._session = session;
    this._internals = session[LIVE_DELIVERY_INTERNALS];
    this._internals.configureRecovery({
      maxBufferedEvents: this._maxBufferedEvents,
      resyncBackoffBase: this._resyncBackoffBase,
      maxResyncBackoff: this._maxResyncBackoff,
      recoveryAttemptLimit: this._recoveryAttemptLimit,
      retryCatchupOnFoldError: true,
      boundedGapRecovery: true,
      recoverableStale: true,
      onBufferOverflow: (overflow) => this._setBufferOverflow(overflow),
      onRecoveryStale: (stale) => { this._stale = stale; this._syncStatus(); },
      onRecoveryRetry: () => this._retryScheduledResolve?.(),
    });

    await session.ready;
    this._assertActive();
    await Promise.race([this._internals.whenSettled(), retryScheduled]);
    this._assertActive();

    if (subscriptionAck?.currentSeq > session.cursor) {
      // Server-seen ack seq ahead of the cursor: record the session floor
      // so an empty/short replay escalates instead of settling idle.
      this._internals.noteServerSeen(subscriptionAck.currentSeq);
      const reconnectRetry = new Promise((resolve) => { this._retryScheduledResolve = resolve; });
      const reconnect = session.reconnect();
      void reconnect.then(() => this._finishDelivery()).catch(() => this._syncStatus());
      await Promise.race([reconnect, reconnectRetry]);
      this._assertActive();
      await this._finishDelivery();
    }
    this._retryScheduledResolve = null;
    await this._textReducerReady;
    this._assertActive();
  },
  async _bootstrap({ after, mode, signal }) {
    try {
      if (mode !== 'catchup') return await this._loadSnapshot(signal);
      const response = await this._fetchImpl(
        this._eventsSinceUrl(this._entity, this._id, after),
        { signal },
      );
      const body = await this._decode(response);
      if (body?.resync === 'deleted') {
        if (!Number.isSafeInteger(body.seq) || body.seq < after) throw new Error('deleted resync has invalid cursor');
        return { kind: 'snapshot', snapshot: null, cursor: body.seq, removed: true };
      }
      if (body?.resync === 'stale') {
        this._setStatus('stale');
        return await this._loadSnapshot(signal);
      }
      if (!Array.isArray(body?.events)) throw new Error('events-since response is missing events');
      const rows = body.events.filter((row) => row.seq > after);
      if (!this._isValidHistoricalBatch(rows, after)) return { kind: 'retry' };
      return {
        kind: 'catchup',
        envelopes: rows.map((row) => this._normalizeReplay(row)),
        cursor: rows.length === 0 ? after : rows.at(-1).seq,
      };
    } catch (err) {
      if (!this._snapshotInstalled) throw err;
      return { kind: 'retry' };
    }
  },
  async _loadSnapshot(signal) {
    const response = await this._fetchImpl(
      this._snapshotUrl(this._entity, this._id),
      { signal },
    );
    const { snapshot, seq, reducers } = await this._decode(response);
    if (!Number.isSafeInteger(seq) || seq < 0) throw new Error('snapshot has invalid cursor');
    return { kind: 'snapshot', snapshot, cursor: seq, reducers };
  },
  _validateSnapshot(snapshot, result) {
    if (result.removed) {
      this._installRemoval(result.cursor);
    } else {
      this._installSnapshot(snapshot, this._snapshotInstalled ? 'resync' : 'snapshot', result.cursor);
      this._ordered = {};
      this._textStates = {};
      this._dirtyTextFields.clear();
      this._removed = false;
      this._setBufferOverflow(false);
      this._installTextReducers(result.reducers);
      this._snapshotInstalled = true;
    }
    this._needsRender = true;
    return snapshot;
  },
  _installRemoval(seq) {
    this._state = null;
    this._removed = true;
    this._ordered = {};
    this._textStates = {};
    this._dirtyTextFields.clear();
    this._textReducerReady = Promise.resolve();
    this._setBufferOverflow(false);
    this._emitChange('remove', { id: this._id, seq });
    this._setStatus('removed');
  },
  _setBufferOverflow(overflow) {
    this._bufferOverflow = overflow;
    this._setStatus(overflow ? 'buffer-overflow' : this._syncStatus());
  },
  _onCheckpoint(currentSeq) {
    if (this._closed || !this._ready || currentSeq <= this.cursor) return;
    this._internals.noteServerSeen(currentSeq);
    void this._internals.requestCatchupRecovery().then(() => this._finishDelivery()).catch(() => this._syncStatus());
  },
  _onLiveResync(control) {
    if (this._closed || !this._internals
      || (control?.reason !== 'annotated-text-snapshot-required'
        && control?.reason !== 'recipient-snapshot-required')
      || control.entity !== this._entity
      || String(control.id) !== String(this._id)
      || !Number.isSafeInteger(control.seq)
      || control.seq < 0) return;
    void this._deliver([{
      type: 'resync', entity: control.entity, id: control.id,
      seq: control.seq, reason: control.reason,
    }]).catch(() => {});
  },
  _onLiveEnvelope(envelope) {
    if (this._closed || !this._internals) return;
    if (this._isAnnotatedOperation(envelope?.event)) {
      this._onLiveResync({
        entity: this._entity,
        id: this._id,
        seq: Array.isArray(envelope?.seqSpan) ? envelope.seqSpan[1] : envelope?.seq,
        reason: 'annotated-text-snapshot-required',
      });
      return;
    }
    const normalized = this._normalizeLive(envelope);
    let delivery;
    try {
      delivery = this._isEntityRemoval(normalized.event)
        ? this._internals.deliverTerminal(normalized, this._generation)
        : this._internals.deliverNow([normalized], this._generation);
    } catch (err) {
      delivery = Promise.reject(err);
    }
    void Promise.resolve(delivery).then(() => this._finishDelivery()).catch(() => this._syncStatus());
  },
  _deliver(envelopes) {
    if (this._closed) return Promise.resolve();
    return Promise.resolve(this._internals.deliverNow(envelopes, this._generation))
      .then(() => this._finishDelivery())
      .catch((err) => { this._syncStatus(); throw err; });
  },
  async _finishDelivery() {
    if (this._closed) return;
    await this._textReducerReady;
    if (this._closed) return;
    if (this._needsRender || this._dirtyTextFields.size > 0) {
      this._flushDirtyTextFields();
      this._render();
      this._needsRender = false;
    }
    this._syncStatus();
  },
  _syncStatus() {
    if (this._closed) return this._status;
    let status = 'idle';
    if (this._removed) status = 'removed';
    else if (this._bufferOverflow) status = 'buffer-overflow';
    else if (this._stale) status = 'stale';
    else if (this._session?.status === 'bootstrapping') status = 'bootstrapping';
    else if (this._session?.status === 'recovering' || this._session?.status === 'catching-up') status = 'resyncing';
    else if (this._session?.status === 'unavailable' || this._session?.status === 'revoked') status = 'stale';
    this._setStatus(status);
    return status;
  },
  _normalizeLive(envelope) {
    const event = envelope?.event;
    return {
      type: 'event',
      entity: envelope.entity,
      id: envelope.id,
      scope: envelope.scope,
      seq: envelope.seq,
      seqSpan: envelope.seqSpan,
      event: event && typeof event === 'object' && !Array.isArray(event)
        ? {
          ...event,
          entity: envelope.entity ?? event.entity,
          id: envelope.id ?? event.id,
          scope: envelope.scope ?? event.scope,
        }
        : event,
      delta: envelope.delta,
      reducers: envelope.reducers,
      liveListReplay: false,
      terminal: this._isEntityRemoval(event),
    };
  },
  _normalizeReplay(row) {
    return {
      type: 'event',
      entity: this._entity,
      id: this._id,
      seq: row.seq,
      seqSpan: [row.seq, row.seq],
      event: { type: row.type, data: row.data, actionId: row.actionId },
      reducers: row.reducers,
      liveListReplay: true,
    };
  },
  _isAnnotatedOperation(event) {
    if (typeof event?.type !== 'string') return false;
    const prefix = `${this._entity}.`;
    if (!event.type.startsWith(prefix) || !event.type.endsWith('.operated')) return false;
    const field = event.type.slice(prefix.length, -'.operated'.length);
    return this._state?.[field]?.kind === 'workbench.annotatedText.recipient';
  },
  _isEntityRemoval(event) {
    return event?.type === `${this._entity}.removed`;
  },
  _foldEnvelope(envelope) {
    if (!this.canFold(envelope.event)) throw new Error('event cannot be folded');
    this._installTextReducers(envelope.reducers);
    this._applyingSeq = Array.isArray(envelope.seqSpan) ? envelope.seqSpan[1] : envelope.seq;
    try {
      this._applyEvent(envelope.event, envelope.delta);
      if (envelope.liveListReplay) {
        this._needsRender = true;
      } else {
        this._flushDirtyTextFields();
        this._render();
        this._needsRender = false;
      }
    } catch (err) {
      try { this._flushDirtyTextFields(); } catch { /* recovery replaces the untrusted state */ }
      this._render();
      this._needsRender = false;
      throw err;
    } finally {
      this._applyingSeq = null;
    }
    return this._state;
  },
  _isValidHistoricalBatch(rows, after) {
    let expected = after + 1;
    for (const row of rows) {
      if (row?.seq !== expected) return false;
      if (!this.canFold({ type: row.type, data: row.data })) return false;
      expected += 1;
    }
    return true;
  },
  canFold(eventOrType) {
    const type = typeof eventOrType === 'string' ? eventOrType : eventOrType?.type;
    if (typeof type !== 'string') return false;
    const parts = type.split('.');
    if (parts.some((part) => part.length === 0)) return false;
    const crud = parts.length === 2 && HANDLED_CRUD_VERBS.has(parts[1]);
    const fieldOp = parts.length === 3 && HANDLED_FIELD_OPS.has(parts[2]);
    if (!crud && !fieldOp) return false;
    if (typeof eventOrType === 'string') return true;

    const event = eventOrType;
    if (event.entity !== undefined && String(event.entity) !== String(this._entity)) return false;
    if (event.id !== undefined && String(event.id) !== String(this._id)) return false;
    if (event.scope !== undefined && event.scope !== `${this._entity}:${String(this._id)}`) return false;
    if (crud && parts[1] === 'removed') return true;
    return isPlainJsonObject(event.data);
  },
  _isKnownEventType(type) { return this.canFold(type); },
  _applyEvent(event, delta) {
    if (!this.canFold(event)) return;
    const parts = event.type.split('.');
    if (parts.length === 2) this._applyCrud(parts[1], event, delta);
    else if (parts.length === 3) this._applyFieldOp(parts[1], parts[2], event);
  },
  _installSnapshot(snapshot, kind = 'snapshot', seq = this.cursor) {
    this._state = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)
      ? { ...snapshot }
      : snapshot;
    this._emitChange(kind, { seq });
  },
};
for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(LiveListMethods))) {
  descriptor.enumerable = false;
  Object.defineProperty(LiveList.prototype, key, descriptor);
}
