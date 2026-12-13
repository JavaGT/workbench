// workbench-client-live-list.mjs — browser SDK slice. The public surface is re-exported by
// ./workbench-client.mjs; this module is loaded by the browser over HTTP.
import { ClientClosedError, MAX_RESYNC_ATTEMPTS } from './workbench-client-core.mjs';

export class LiveList {constructor({
    entity,
    id,
    channel,
    fetchImpl,
    snapshotUrl,
    eventsSinceUrl,
    fields,
    pace,
    maxBufferedEvents = 1000,
    resyncBackoffBase = 200,
    maxResyncBackoff = 5000,
    onTextReducer,
  }) {
    this._entity = entity;
    this._id = id;
    this._channel = channel;
    this._fetchImpl = fetchImpl ?? globalThis.fetch;
    this._snapshotUrl = snapshotUrl;
    this._eventsSinceUrl = eventsSinceUrl;
    this._fields = fields;
    this._pace = pace;
    this._onTextReducer = onTextReducer;
    this._maxBufferedEvents = maxBufferedEvents;
    this._resyncBackoffBase = resyncBackoffBase;
    this._maxResyncBackoff = maxResyncBackoff;
    this._recoveryAttemptLimit = MAX_RESYNC_ATTEMPTS;

    this._session = null;
    this._internals = null;
    this._state = null;
    this._ready = false;
    this._closed = false;
    this._subscribeCalled = false;
    this._generation = 0;
    this._unsubscribePromise = null;
    this._snapshotInstalled = false;
    this._bufferOverflow = false;
    this._stale = false;
    this._needsRender = false;
    this._removed = false;
    this._renderCallbacks = new Set();
    this._changeCallbacks = new Set();
    this._statusCallbacks = new Set();
    this._status = 'idle';
    // Sequence being applied by the current fold. Change records should name
    // the sequence they produce, not the cursor we are about to advance from.
    this._applyingSeq = null;
    this._ordered = {};
    this._textStates = {};
    // Fields folded since the last render tick whose materialized text is
    // stale. Rematerialized once per render so a replay of N ops costs one
    // tree rebuild, not N.
    this._dirtyTextFields = new Set();
    this._textReducerReady = Promise.resolve();

    this._readyResolve = null;
    this._readyReject = null;
    this._readyPromise = new Promise((resolve, reject) => {
      this._readyResolve = resolve;
      this._readyReject = reject;
    });
    this._readyPromise.catch(() => {});
  }

  // --- Public API ---

  /** Current document state (plain object), or null if removed. */
  get state() { return this._state; }

  /** Current sequence cursor, owned by the canonical delivery session. */
  get cursor() { return this._applyingSeq ?? this._session?.cursor ?? 0; }

  /** Delivery lifecycle: idle, bootstrapping, resyncing, stale, removed or buffer-overflow. */
  get status() { return this._status; }

  /** Promise that resolves when bootstrap completes (same as subscribe()). */
  get ready() { return this._readyPromise; }

  textState(field) { return this._textStates[field] ?? null; }

  get textReducerReady() { return this._textReducerReady; }

  /** Bootstrap through the canonical session, then publish the initial render. */
  async subscribe() {
    if (this._subscribeCalled) throw new Error('subscribe already called');
    this._assertActive();
    this._subscribeCalled = true;
    this._setStatus('bootstrapping');
    try {
      await this._startSession();
      this._assertActive();
      this._ready = true;
      this._flushDirtyTextFields();
      this._render();
      this._needsRender = false;
      this._setStatus(this._removed ? 'removed' : this._syncStatus());
      this._readyResolve();
    } catch (err) {
      if (!this._closed) this._setStatus('stale');
      this._readyReject(err);
      throw err;
    }
  }

  /** Register a render callback. Called with the current state on every state change. */
  onRender(cb) {
    this._renderCallbacks.add(cb);
    return () => this._renderCallbacks.delete(cb);
  }

  /** Fine-grained fold notifications. Returns an unsubscribe function. */
  onChange(cb) {
    this._changeCallbacks.add(cb);
    return () => this._changeCallbacks.delete(cb);
  }

  /** Delivery-status transitions. Returns an unsubscribe function. */
  onStatusChange(cb) {
    this._statusCallbacks.add(cb);
    return () => this._statusCallbacks.delete(cb);
  }

  _setStatus(status) {
    if (this._closed || this._status === status) return;
    this._status = status;
    for (const cb of this._statusCallbacks) {
      try { cb(status); } catch { /* isolate consumers */ }
    }
  }

  /** Publish one path-level change record; `state` is always the live object. */
  _emitChange(kind, { id, fields, seq = this._applyingSeq ?? this.cursor, state = this._state } = {}) {
    if (this._changeCallbacks.size === 0) return;
    const change = { kind, seq, state };
    if (id !== undefined) change.id = id;
    if (fields !== undefined) change.fields = fields;
    for (const cb of this._changeCallbacks) {
      try { cb(change); } catch { /* isolate consumers */ }
    }
  }

  /** Tear down the canonical session and channel subscription. Idempotent. */
  async close() {
    if (this._closed) return;
    this._closed = true;
    this._renderCallbacks.clear();
    this._changeCallbacks.clear();
    this._statusCallbacks.clear();
    if (!this._ready) this._readyReject(new ClientClosedError('Live list closed before it became ready'));
    if (this._session) {
      this._session.close();
      if (this._unsubscribePromise) await this._unsubscribePromise;
      else {
        try { await this._channel.unsubscribe(this._entity, this._id); } catch { /* ignore */ }
      }
      return;
    }
    try { await this._channel.unsubscribe(this._entity, this._id); } catch { /* ignore */ }
  }

  // --- Internal ---

  _decode(res) {
    if (!res?.ok) throw new Error('http ' + (res?.status ?? 'unknown'));
    return res.json();
  }

  _assertActive() {
    if (this._closed) throw new ClientClosedError('Live list is closed');
  }
}
