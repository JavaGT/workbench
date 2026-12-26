// Issue #68 pin, rewritten for the named ephemeral-cells variant (Terra
// decision A). The pre-variant pin (PR #434) proved ephemeral `.set` reached
// WS subscribers as resync-only through the production core. That behaviour
// is DELIBERATELY replaced here: a subscription spec (field interest + pace,
// validated at subscribe admission) now selects the named variant inside the
// SAME core subscription, and authorized interested subscribers receive the
// projected cells. The seq/reconnect contract pinned below is specified in
// src/live-delivery-ephemeral.ts; in short:
//
//   - ephemeral seqs are ordinary _Log seqs (one sequence space);
//   - pass-through delivers each update; declared pace (15fps) coalesces a
//     burst to the latest envelope with seqSpan [first, last], flushed before
//     any following lifecycle envelope so spans never cover lifecycle seqs;
//   - gated-out seqs (interest miss / unreadable field) deliver nothing and
//     are accounted by extending the next envelope's seqSpan lo — no false
//     client gaps, no skipped durable events;
//   - a delayed flush re-authorizes the CURRENT row (revoke-at-flush drops
//     the buffer and revokes the subscription);
//   - reconnect starts at the current seq with no ephemeral replay; one-shot
//     catchup (no spec) still answers resync and snapshots carry no cells.
//
// Real path throughout: hydrated handle `.set(cells)` -> app.dispatch ->
// `_Log` -> post-commit consumer -> core (re-authorize + project + pace) ->
// real WebSocket subscribers with per-connection principals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { connect as tcpConnect } from 'node:net';
import { randomBytes } from 'node:crypto';

import workbench, {
  entity, ephemeral, everyone, grant, read, ref, scope, subscribe, text, write,
} from '../build/index.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ALICE = { type: 'user', id: 'alice' };

// --- raw WebSocket harness (same pattern as live-delivery-seam.test.mjs) ---

function openRawWS(port, userId) {
  return new Promise((resolve, reject) => {
    const sock = tcpConnect(port, '127.0.0.1');
    const key = randomBytes(16).toString('base64');
    const handshake =
      'GET /live-delivery/events HTTP/1.1\r\n' +
      'Host: localhost\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Key: ${key}\r\n` +
      'Sec-WebSocket-Version: 13\r\n' +
      `x-test-user: ${userId}\r\n` +
      '\r\n';

    let buf = Buffer.alloc(0);
    let upgraded = false;
    const inbox = [];
    const handshakeTimer = setTimeout(() => reject(new Error('websocket handshake timed out')), 5000);

    sock.on('connect', () => sock.write(handshake));
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const head = buf.slice(0, idx).toString();
        buf = buf.slice(idx + 4);
        if (!head.startsWith('HTTP/1.1 101')) {
          reject(new Error('upgrade failed: ' + head.split('\r\n')[0]));
          return;
        }
        upgraded = true;
        clearTimeout(handshakeTimer);
        resolve({ send, nextMessage, drainAll, collectUntilSeq, close });
      }
      while (buf.length >= 2) {
        const b0 = buf[0];
        const b1 = buf[1] & 0x7f;
        let payloadLen = b1;
        let headerLen = 2;
        if (b1 === 126) { if (buf.length < 4) return; payloadLen = buf.readUInt16BE(2); headerLen = 4; }
        else if (b1 === 127) { if (buf.length < 10) return; payloadLen = Number(buf.readBigUInt64BE(2)); headerLen = 10; }
        if (buf.length < headerLen + payloadLen) return;
        const payload = buf.slice(headerLen, headerLen + payloadLen);
        const opcode = b0 & 0x0f;
        buf = buf.slice(headerLen + payloadLen);
        if (opcode === 0x1) inbox.push(payload.toString('utf-8'));
      }
    });
    sock.on('error', reject);

    function send(text) {
      const payload = Buffer.from(text, 'utf-8');
      const mask = randomBytes(4);
      const masked = Buffer.alloc(payload.length);
      for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
      let header;
      if (payload.length < 126) {
        header = Buffer.alloc(2);
        header[1] = 0x80 | payload.length;
      } else if (payload.length <= 0xffff) {
        header = Buffer.alloc(4);
        header[1] = 0x80 | 126;
        header.writeUInt16BE(payload.length, 2);
      }
      header[0] = 0x81;
      sock.write(Buffer.concat([header, mask, masked]));
    }

    async function nextMessage(timeoutMs = 2000) {
      const start = Date.now();
      while (Date.now() - start <= timeoutMs) {
        if (inbox.length > 0) return JSON.parse(inbox.shift());
        await sleep(20);
      }
      return null;
    }

    function drainAll() {
      return inbox.splice(0, inbox.length).map((raw) => JSON.parse(raw));
    }

    // Poll until a frame with `seq` arrives or the deadline passes; returns
    // every frame seen meanwhile. Never assumes a frame count: the core may
    // coalesce a burst to the final seq or deliver each seq in turn.
    async function collectUntilSeq(seq, timeoutMs = 10000) {
      const frames = [];
      const start = Date.now();
      while (Date.now() - start <= timeoutMs) {
        frames.push(...drainAll());
        if (frames.some((f) => f.seq === seq)) return frames;
        await sleep(25);
      }
      frames.push(...drainAll());
      return frames;
    }

    function close() {
      try { sock.destroy(); } catch { /* ignore */ }
    }
  });
}

// --- boot ---

// `gate.allowed` flips the row grant for every principal: the revoke-at-flush
// test turns it off between buffer and flush. The ephemeral field itself is
// owner-readable only (alice), so bob/carol can never read its cells.
async function boot(t, { ttlMs } = {}) {
  const gate = { allowed: true };
  const Canvas = entity('Canvas', {
    title: text(),
    activeStroke: ephemeral({ points: true, color: true }, { ttlMs }).can(async ({ is }) =>
      (await is.owner()) ? grant(read, write, subscribe) : grant(subscribe)),
    owner: ref('User', { role: 'owner', readonly: true }),
    grant: () => [scope(() => everyone()).can(async () =>
      gate.allowed ? grant(read, write, subscribe) : grant())],
  });

  const db = new DatabaseSync(':memory:');
  const app = workbench({ db, entities: [Canvas] });
  app.attachLiveDelivery({
    principalOf: (req) => ({ type: 'user', id: req.headers['x-test-user'] ?? 'bob' }),
  });
  app.listen(0);
  await app.ready;
  t.after(async () => {
    app.httpServer.closeAllConnections?.();
    await app.shutdown();
    db.close();
  });

  app.entity(Canvas).insert({ id: 'c1', title: 'Drawing 1', owner: 'alice' });
  const port = app.httpServer.address().port;
  const writerRow = () => app.entity(Canvas).hydrate(
    { id: 'c1', title: 'Drawing 1', owner: 'alice' }, ALICE, app.dispatch,
  );
  const setSeqs = () => db.prepare(
    "SELECT seq FROM _Log WHERE scope = 'Canvas:c1' AND eventType = 'Canvas.activeStroke.set' ORDER BY seq",
  ).all().map((r) => r.seq);
  const subscribeWS = async (userId, msg) => {
    const ws = await openRawWS(port, userId);
    ws.send(JSON.stringify({ type: 'subscribe', entity: 'Canvas', id: 'c1', ...msg }));
    const ack = await ws.nextMessage();
    assert.equal(ack?.type, 'subscribed', `${userId} subscribed (got ${JSON.stringify(ack)})`);
    return ws;
  };
  return { app, db, gate, port, writerRow, setSeqs, subscribeWS };
}

async function renameTitle(app) {
  const result = await app.batch([
    { type: 'Canvas.update', payload: { id: 'c1', title: 'Renamed' } },
  ], { principal: ALICE });
  assert.equal(result.ok, true, `title update committed (${JSON.stringify(result)})`);
}

test('pass-through: interested readable subscriber receives projected cells per seq, envelope shape pinned', async (t) => {
  const { db, writerRow, setSeqs, subscribeWS } = await boot(t);
  const ws = await subscribeWS('alice', {
    fields: { activeStroke: true }, pace: { profile: 'pass-through' },
  });
  try {
    await writerRow().activeStroke.set({ points: [{ x: 1, y: 1 }], color: 'pin-red' });
    await writerRow().activeStroke.set({ points: [{ x: 2, y: 2 }], color: 'pin-blue' });
    // An undeclared cell key must be projected OUT (fail-closed declared shape).
    await writerRow().activeStroke.set({ points: [{ x: 3, y: 3 }], color: 'pin-green', evil: 'drop-me' });

    const seqs = setSeqs();
    assert.equal(seqs.length, 3, 'each ephemeral .set appended a committed _Log row');
    const frames = await ws.collectUntilSeq(seqs[seqs.length - 1]);
    assert.equal(frames.length, 3, 'pass-through delivers each update (no coalescing)');
    const expectedCells = [
      { points: [{ x: 1, y: 1 }], color: 'pin-red' },
      { points: [{ x: 2, y: 2 }], color: 'pin-blue' },
      { points: [{ x: 3, y: 3 }], color: 'pin-green' },
    ];
    frames.forEach((frame, i) => {
      assert.deepEqual(Object.keys(frame).sort(), ['entity', 'event', 'id', 'seq', 'seqSpan', 'type']);
      assert.equal(frame.type, 'event');
      assert.equal(frame.entity, 'Canvas');
      assert.equal(frame.id, 'c1');
      assert.equal(frame.seq, seqs[i]);
      assert.deepEqual(frame.seqSpan, [seqs[i], seqs[i]]);
      // The app path presents the owned public grammar: no actionId echo.
      assert.deepEqual(
        Object.keys(frame.event).sort(),
        ['committedAt', 'data', 'scope', 'seq', 'type'],
      );
      assert.equal(frame.event.type, 'Canvas.activeStroke.set');
      assert.equal(frame.event.scope, 'Canvas:c1');
      // Projected data: identity + writer client attribution + declared cells
      // only. Never the raw committed payload (no owner envelope keys).
      assert.deepEqual(frame.event.data, { id: 'c1', client: 'alice', activeStroke: expectedCells[i] });
    });
    const wire = JSON.stringify(frames);
    assert.equal(wire.includes('drop-me'), false, 'undeclared cell never crosses the wire');
    assert.equal(wire.includes('"owner"'), false, 'committed owner envelope key never crosses the wire');
    assert.deepEqual(
      JSON.parse(db.prepare(
        "SELECT eventData FROM _Log WHERE eventType = 'Canvas.activeStroke.set' ORDER BY seq DESC LIMIT 1",
      ).get().eventData).cells,
      { points: [{ x: 3, y: 3 }], color: 'pin-green', evil: 'drop-me' },
      'the committed log still holds the raw cells; projection happens at delivery',
    );
  } finally {
    ws.close();
  }
});

test('15fps: a burst coalesces to the latest value with a [first,last] span, flushed before the next lifecycle frame', async (t) => {
  const { app, setSeqs, subscribeWS } = await boot(t);
  const ws = await subscribeWS('alice', {
    fields: { activeStroke: true }, pace: { profile: '15fps' },
  });
  try {
    // One batch = one commit appending four consecutive set seqs, so the
    // coalescing window (66ms) cannot split the burst by dispatch latency.
    const burst = await app.batch([1, 2, 3, 4].map((n) => ({
      type: 'Canvas.activeStroke.set',
      payload: { owner: 'c1', client: 'alice', cells: { points: [{ x: n, y: n }], color: `burst-${n}` } },
    })), { principal: ALICE });
    assert.equal(burst.ok, true, `burst committed (${JSON.stringify(burst)})`);
    // A lifecycle commit right behind the burst: the buffered coalesced frame
    // must flush FIRST (its span must never cover the lifecycle seq).
    await renameTitle(app);

    const seqs = setSeqs();
    assert.equal(seqs.length, 4);
    const lifecycleSeq = seqs[seqs.length - 1] + 1;
    const frames = await ws.collectUntilSeq(lifecycleSeq);
    const ephemeralFrames = frames.filter((f) => f.event?.type === 'Canvas.activeStroke.set');
    assert.equal(ephemeralFrames.length, 1, 'burst coalesced to exactly one frame');
    const coalesced = ephemeralFrames[0];
    assert.equal(coalesced.seq, seqs[seqs.length - 1], 'coalesced seq is the last buffered seq');
    assert.deepEqual(coalesced.seqSpan, [seqs[0], seqs[seqs.length - 1]]);
    assert.deepEqual(coalesced.event.data.activeStroke, { points: [{ x: 4, y: 4 }], color: 'burst-4' });
    const updateFrame = frames.find((f) => f.event?.type === 'Canvas.updated');
    assert.ok(updateFrame, 'lifecycle frame delivered');
    assert.ok(
      frames.indexOf(coalesced) < frames.indexOf(updateFrame),
      'coalesced ephemeral frame precedes the lifecycle frame (commit order)',
    );
    assert.deepEqual(updateFrame.seqSpan, [lifecycleSeq, lifecycleSeq], 'lifecycle span is its own seq (no false gap, nothing skipped)');
  } finally {
    ws.close();
  }
});

test('unreadable field and interest-miss subscribers receive no cells; the next lifecycle span accounts the skipped seqs', async (t) => {
  const { app, writerRow, setSeqs, subscribeWS } = await boot(t);
  // bob: field interest declared, but the field is not readable for him.
  const bob = await subscribeWS('bob', { fields: { activeStroke: true }, pace: { profile: 'pass-through' } });
  // carol: readable row, but no interest in the ephemeral field.
  const carol = await subscribeWS('carol', { fields: { title: true }, pace: { profile: 'pass-through' } });
  try {
    await writerRow().activeStroke.set({ points: [{ x: 1, y: 1 }], color: 'secret-red' });
    await writerRow().activeStroke.set({ points: [{ x: 2, y: 2 }], color: 'secret-blue' });
    await renameTitle(app);

    const seqs = setSeqs();
    const lifecycleSeq = seqs[seqs.length - 1] + 1;
    for (const [label, ws] of [['bob (unreadable)', bob], ['carol (interest-miss)', carol]]) {
      const frames = await ws.collectUntilSeq(lifecycleSeq);
      const wire = JSON.stringify(frames);
      assert.equal(wire.includes('secret-red'), false, `${label}: first cells never delivered`);
      assert.equal(wire.includes('secret-blue'), false, `${label}: second cells never delivered`);
      assert.equal(wire.includes('points'), false, `${label}: no cells payload at all`);
      assert.equal(
        frames.some((f) => f.event?.type === 'Canvas.activeStroke.set'), false,
        `${label}: no ephemeral event frame`,
      );
      const updateFrame = frames.find((f) => f.event?.type === 'Canvas.updated');
      assert.ok(updateFrame, `${label}: lifecycle frame still delivered`);
      // Skipped ephemeral seqs are accounted in the span: the frame starts
      // exactly where this recipient's cursor left off — a Replay decision
      // sees `next`, not a false gap (and no resync storm per skipped cell).
      assert.deepEqual(
        updateFrame.seqSpan, [seqs[0], lifecycleSeq],
        `${label}: span lo extends over the accounted skipped seqs`,
      );
      assert.equal(updateFrame.event.data.title, 'Renamed');
    }
  } finally {
    bob.close();
    carol.close();
  }
});

test('revoke-at-flush: a grant flip before the paced flush drops the buffer and revokes the subscription', async (t) => {
  const { app, gate, subscribeWS } = await boot(t);
  const ws = await subscribeWS('alice', {
    fields: { activeStroke: true }, pace: { profile: '15fps' },
  });
  try {
    const burst = await app.batch([1, 2].map((n) => ({
      type: 'Canvas.activeStroke.set',
      payload: { owner: 'c1', client: 'alice', cells: { points: [{ x: n, y: n }], color: `flush-${n}` } },
    })), { principal: ALICE });
    assert.equal(burst.ok, true, `burst committed (${JSON.stringify(burst)})`);
    // Flip the grant while the envelopes sit in the pace buffer (66ms window):
    // the delayed flush must re-authorize against the CURRENT row and drop.
    gate.allowed = false;
    await sleep(300);
    const frames = ws.drainAll();
    assert.equal(JSON.stringify(frames).includes('flush-1'), false, 'buffered cells never delivered after revoke');
    assert.equal(JSON.stringify(frames).includes('flush-2'), false);
    assert.equal(
      frames.some((f) => f.type === 'event' && f.event?.type === 'Canvas.activeStroke.set'), false,
      'no ephemeral event frame after revoke-at-flush',
    );
    assert.ok(
      frames.some((f) => f.type === 'error'),
      `revocation surfaces as a terminal error frame (got ${JSON.stringify(frames)})`,
    );
  } finally {
    gate.allowed = true;
    ws.close();
  }
});

test('removal discards buffered pace cells instead of draining them (no re-authorization behind the batch)', async (t) => {
  const { app, db, subscribeWS } = await boot(t);
  const ws = await subscribeWS('alice', {
    fields: { activeStroke: true }, pace: { coalesce: { window: 500, by: 'latest-wins' } },
  });
  try {
    const burst = await app.batch([{
      type: 'Canvas.activeStroke.set',
      payload: { owner: 'c1', client: 'alice', cells: { points: [{ x: 1, y: 1 }], color: 'doomed' } },
    }], { principal: ALICE });
    assert.equal(burst.ok, true, `burst committed (${JSON.stringify(burst)})`);
    await sleep(150); // catch-up accepted the seq into the pace buffer
    const removed = await app.batch([
      { type: 'Canvas.remove', payload: { id: 'c1' } },
    ], { principal: ALICE });
    assert.equal(removed.ok, true, `removal committed (${JSON.stringify(removed)})`);
    const removedSeq = db.prepare("SELECT MAX(seq) AS seq FROM _Log WHERE scope = 'Canvas:c1'").get().seq;
    const frames = await ws.collectUntilSeq(removedSeq);
    assert.equal(JSON.stringify(frames).includes('doomed'), false, 'buffered cells never delivered on the removal batch');
    assert.equal(
      frames.some((f) => f.event?.type === 'Canvas.activeStroke.set'), false,
      'no cells frame rides the terminal removal',
    );
    assert.ok(frames.some((f) => f.event?.type === 'Canvas.removed'), 'terminal removal still delivered');
    await sleep(600);
    assert.equal(JSON.stringify(ws.drainAll()).includes('doomed'), false, 'no late timer flush after removal');
  } finally {
    ws.close();
  }
});

test('reconnect: buffered cells are not replayed after resubscribe; fresh sets flow again', async (t) => {
  const { writerRow, setSeqs, subscribeWS } = await boot(t);
  const first = await subscribeWS('alice', {
    fields: { activeStroke: true }, pace: { profile: '15fps' },
  });
  await writerRow().activeStroke.set({ points: [{ x: 1, y: 1 }], color: 'before-disconnect' });
  first.close(); // disconnect with the update still inside the pace window
  await sleep(200);

  const second = await subscribeWS('alice', {
    fields: { activeStroke: true }, pace: { profile: 'pass-through' },
  });
  try {
    await sleep(250);
    assert.deepEqual(second.drainAll(), [], 'no ephemeral replay on resubscribe (cursor starts at current seq)');
    await writerRow().activeStroke.set({ points: [{ x: 9, y: 9 }], color: 'after-reconnect' });
    const seqs = setSeqs();
    const frames = await second.collectUntilSeq(seqs[seqs.length - 1]);
    const frame = frames.find((f) => f.event?.type === 'Canvas.activeStroke.set');
    assert.ok(frame, 'fresh set delivered after reconnect');
    assert.deepEqual(frame.event.data.activeStroke, { points: [{ x: 9, y: 9 }], color: 'after-reconnect' });
  } finally {
    second.close();
  }
});

test('no-spec one-shot catchup still resyncs ephemeral seqs (the reconnect contract)', async (t) => {
  const { app, writerRow } = await boot(t);
  await writerRow().activeStroke.set({ points: [{ x: 1, y: 1 }], color: 'catchup-red' });
  const core = app._applicationLiveDelivery.core;
  const result = await core.catchup({ principal: ALICE, scope: 'Canvas:c1', after: 0 });
  assert.equal(result.kind, 'catchup');
  assert.ok(result.envelopes.length >= 1, 'catchup answered');
  for (const envelope of result.envelopes) {
    assert.equal(envelope.type, 'resync', `no-spec catchup resyncs (got ${JSON.stringify(envelope)})`);
  }
  assert.equal(JSON.stringify(result.envelopes).includes('catchup-red'), false, 'cells never ride a no-spec replay');
});

test('ttl expiry: the subscriber is told with empty cells through the same delivery', async (t) => {
  const { writerRow, setSeqs, subscribeWS } = await boot(t, { ttlMs: 200 });
  const ws = await subscribeWS('alice', {
    fields: { activeStroke: true }, pace: { profile: 'pass-through' },
  });
  try {
    await writerRow().activeStroke.set({ points: [{ x: 1, y: 1 }], color: 'soon-gone' });
    const [first] = setSeqs();
    const frames = await ws.collectUntilSeq(first + 1);
    assert.equal(frames.length, 2, 'the set, then its expiry');
    assert.deepEqual(frames[1].event.data, { id: 'c1', client: 'alice', activeStroke: {} });
  } finally {
    ws.close();
  }
});
