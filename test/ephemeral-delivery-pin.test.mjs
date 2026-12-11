// Issue #68 pin (test-only prep slice): what does an ephemeral field update
// deliver TODAY through the production path?
//
// `fanout.emit` has no production caller: the post-commit consumer only wakes
// the live-delivery core, which re-reads `_Log`, re-authorizes, projects, and
// delivers over WebSocket. The emit loop survives only as a test seam. Before
// anyone deletes or reroutes it, this file pins the production behaviour with
// a real dispatch and real WebSocket subscriptions:
//
//   hydrated ephemeral handle `.set(cells)` -> app.dispatch (durable variant)
//   -> `_Log` row -> post-commit consumer -> core wake -> WS subscriber
//
// Two subscribers on the same scope declare different pacing (pass-through
// vs 15fps). The pin records, for both: the envelope kind received, the exact
// payload shape, and whether declared pacing changes the result.
//
// Owner question pinned here (issue #68): "For an ephemeral field update that
// is not in the committed log, should subscribers receive the actual field
// cells, with the declared pacing, or only a resync signal? If cells are
// required, should one named live-delivery variant accept non-log events
// through the shared authorization and projection path?"
//
// Note the twist this test exposes: today the ephemeral `.set` dispatch DOES
// append to `_Log` (with the cells in eventData). The core still sends only a
// resync signal — the cells never reach a subscriber. If that behaviour is
// meant to change, this test must change deliberately, in the same change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { connect as tcpConnect } from 'node:net';
import { randomBytes } from 'node:crypto';

import workbench, {
  entity, ephemeral, everyone, grant, read, scope, subscribe, text, write,
} from '../build/index.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- raw WebSocket harness (same pattern as live-delivery-seam.test.mjs) ---

function openRawWS(port) {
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

// --- the pin ---

test('ephemeral .set through real dispatch reaches WS subscribers as resync only — pacing does not change kind or payload', async (t) => {
  const Canvas = entity('Canvas', {
    title: text(),
    activeStroke: ephemeral({ points: true, color: true }),
    grant: () => [scope(() => everyone()).can(() => grant(read, write, subscribe))],
  });

  const db = new DatabaseSync(':memory:');
  const subscriber = { type: 'user', id: 'bob' };
  const writer = { type: 'user', id: 'alice' };

  const app = workbench({ db, entities: [Canvas] });
  app.attachLiveDelivery({ principalOf: () => subscriber });
  app.listen(0);
  await app.ready;
  t.after(async () => {
    app.httpServer.closeAllConnections?.();
    await app.shutdown();
    db.close();
  });

  app.entity(Canvas).insert({ id: 'c1', title: 'Drawing 1' });
  const port = app.httpServer.address().port;

  const passThroughWS = await openRawWS(port);
  let pacedWS;
  try {
    pacedWS = await openRawWS(port);
  } catch (err) {
    passThroughWS.close();
    throw err;
  }
  try {
    // Subscriber 1: field interest, pass-through pacing.
    passThroughWS.send(JSON.stringify({
      type: 'subscribe', entity: 'Canvas', id: 'c1',
      fields: { activeStroke: true }, pace: { profile: 'pass-through' },
    }));
    const ackPassThrough = await passThroughWS.nextMessage();
    assert.ok(ackPassThrough, 'pass-through subscriber ack received');
    assert.equal(ackPassThrough.type, 'subscribed', `expected subscribed but got ${JSON.stringify(ackPassThrough)}`);
    assert.equal(ackPassThrough.scope, 'Canvas:c1');

    // Subscriber 2: same field interest, declared 15fps pacing.
    pacedWS.send(JSON.stringify({
      type: 'subscribe', entity: 'Canvas', id: 'c1',
      fields: { activeStroke: true }, pace: { profile: '15fps' },
    }));
    const ackPaced = await pacedWS.nextMessage();
    assert.ok(ackPaced, 'paced subscriber ack received');
    assert.equal(ackPaced.type, 'subscribed', `expected subscribed but got ${JSON.stringify(ackPaced)}`);
    assert.equal(ackPaced.scope, 'Canvas:c1');

    // Real dispatch: the hydrated ephemeral handle, bound to the app's own
    // dispatch exactly as a handler would receive it.
    const bound = app.entity(Canvas);
    const row = bound.hydrate({ id: 'c1', title: 'Drawing 1' }, writer, app.dispatch);
    assert.equal(typeof row.activeStroke.set, 'function', 'hydrate attached a .set handle');
    await row.activeStroke.set({ points: [{ x: 1, y: 1 }], color: 'pin-red' });
    await row.activeStroke.set({ points: [{ x: 2, y: 2 }], color: 'pin-blue' });
    await row.activeStroke.set({ points: [{ x: 3, y: 3 }], color: 'pin-green' });

    // The dispatch really committed: the cells are in `_Log` today.
    const logRows = db.prepare(
      "SELECT seq, eventType, eventData FROM _Log WHERE scope = 'Canvas:c1' ORDER BY seq",
    ).all();
    const setEvents = logRows.filter((l) => l.eventType === 'Canvas.activeStroke.set');
    assert.equal(setEvents.length, 3, 'each ephemeral .set appended a committed _Log row');
    assert.deepEqual(
      JSON.parse(setEvents[2].eventData).cells,
      { points: [{ x: 3, y: 3 }], color: 'pin-green' },
      'the latest cells are in the committed log payload',
    );
    const finalSeq = setEvents[setEvents.length - 1].seq;

    // Poll (never a fixed settle sleep) until each subscriber has seen the
    // final committed seq, then record every frame it received.
    const passThroughFrames = await passThroughWS.collectUntilSeq(finalSeq);
    const pacedFrames = await pacedWS.collectUntilSeq(finalSeq);

    for (const [label, frames] of [['pass-through', passThroughFrames], ['15fps', pacedFrames]]) {
      assert.ok(frames.length >= 1, `${label} subscriber received at least one frame for the ephemeral update`);
      for (const frame of frames) {
        // Envelope kind today: a resync signal, never an `event` carrying cells.
        assert.equal(frame.type, 'resync', `${label} frame kind is resync (got ${JSON.stringify(frame)})`);
        assert.equal(frame.entity, 'Canvas');
        assert.equal(frame.id, 'c1');
        assert.equal(frame.reason, 'recipient-snapshot-required');
        // Payload shape today: exactly these keys — no event, no cells, no delta.
        assert.deepEqual(Object.keys(frame).sort(), ['entity', 'id', 'reason', 'seq', 'type']);
        assert.ok(Number.isSafeInteger(frame.seq), 'resync seq is a safe integer');
      }
      assert.equal(
        frames[frames.length - 1].seq, finalSeq,
        `${label} subscriber reaches the final committed seq`,
      );
      const wire = JSON.stringify(frames);
      assert.equal(wire.includes('pin-red'), false, `${label} frames never carry the first cells`);
      assert.equal(wire.includes('pin-blue'), false, `${label} frames never carry the second cells`);
      assert.equal(wire.includes('pin-green'), false, `${label} frames never carry the latest cells`);
      assert.equal(wire.includes('points'), false, `${label} frames never carry the points cell`);
    }

    // Declared pacing changes nothing through the core today: same kind,
    // same reason, same payload keys, same final seq for both subscribers.
    const kindsOf = (frames) => [...new Set(frames.map((f) => `${f.type}:${f.reason}`))].sort();
    assert.deepEqual(kindsOf(pacedFrames), kindsOf(passThroughFrames), '15fps pacing does not change the delivered kind');
    assert.deepEqual(
      Object.keys(pacedFrames[0]).sort(), Object.keys(passThroughFrames[0]).sort(),
      '15fps pacing does not change the payload shape',
    );
  } finally {
    passThroughWS.close();
    pacedWS?.close();
  }
});
