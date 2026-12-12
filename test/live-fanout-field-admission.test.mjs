// S5/A3 field-read admission on the LIVE path (issue #68: these pins ran
// through fanout.emit; they now run through the one core/WS delivery path).
//
// Owner subscribers may read every field; a non-owner may read everything
// EXCEPT the `secret` value field and the `secretBody` CRDT-text field.
// Delta + reducer-seed filtering are envelope-grammar pins in
// test/live-delivery-seam.test.mjs: the app path presents the stateless
// owned grammar (no delta/reducers keys by design), so per-subscriber delta
// confinement is pinned where stateful builders run.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { connect as tcpConnect } from 'node:net';
import { randomBytes } from 'node:crypto';

import workbench, { entity, text, ref, scope, everyone, grant, read, write, subscribe } from '../build/index.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ALICE = { type: 'user', id: 'alice' };

function ownedNoteEntity() {
  return entity('Note', {
    title: text(),
    body: text.crdt(),
    secret: text().can(async ({ is }) => (await is.owner() ? grant(read, write) : grant())),
    secretBody: text.crdt().can(async ({ is }) => (await is.owner() ? grant(read, write) : grant())),
    owner: ref('User', { role: 'owner', readonly: true }),
    grant: () => [scope(() => everyone()).can(async ({ is }) => (
      await is.owner() ? grant(read, write, subscribe) : grant(read, subscribe)
    ))],
  });
}

// --- raw WebSocket harness (x-test-user selects the connection principal) ---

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
    sock.on('connect', () => sock.write(handshake));
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        if (!buf.slice(0, idx).toString().startsWith('HTTP/1.1 101')) return reject(new Error('upgrade failed'));
        buf = buf.slice(idx + 4);
        upgraded = true;
        resolve({ send, nextMessage, drainAll, collectUntilSeq, close });
      }
      while (buf.length >= 2) {
        const b1 = buf[1] & 0x7f;
        let len = b1; let hlen = 2;
        if (b1 === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); hlen = 4; }
        else if (b1 === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); hlen = 10; }
        if (buf.length < hlen + len) return;
        const payload = buf.slice(hlen, hlen + len);
        const opcode = buf[0] & 0x0f;
        buf = buf.slice(hlen + len);
        if (opcode === 0x1) inbox.push(payload.toString());
      }
    });
    sock.on('error', reject);
    function send(text) {
      const payload = Buffer.from(text);
      const mask = randomBytes(4);
      const body = Buffer.alloc(payload.length);
      for (let i = 0; i < payload.length; i++) body[i] = payload[i] ^ mask[i % 4];
      let header;
      if (payload.length < 126) { header = Buffer.alloc(2); header[1] = 0x80 | payload.length; }
      else { header = Buffer.alloc(4); header[1] = 0x80 | 126; header.writeUInt16BE(payload.length, 2); }
      header[0] = 0x81;
      sock.write(Buffer.concat([header, mask, body]));
    }
    async function nextMessage(timeoutMs = 3000) {
      const start = Date.now();
      while (Date.now() - start <= timeoutMs) {
        if (inbox.length) return JSON.parse(inbox.shift());
        await sleep(20);
      }
      return null;
    }
    function drainAll() { return inbox.splice(0).map((raw) => JSON.parse(raw)); }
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
    function close() { try { sock.destroy(); } catch { /* ignore */ } }
  });
}

async function boot(t, { authorization } = {}) {
  const Note = ownedNoteEntity();
  const db = new DatabaseSync(':memory:');
  const app = workbench({ db, entities: [Note] });
  app.attachLiveDelivery({
    principalOf: (req) => ({ type: 'user', id: req.headers['x-test-user'] ?? 'bob' }),
    ...(authorization ? { authorization } : {}),
  });
  app.listen(0);
  await app.ready;
  t.after(async () => {
    app.httpServer.closeAllConnections?.();
    await app.shutdown();
    db.close();
  });
  // Create through dispatch (not a direct insert) so the CRDT-text fields
  // initialize their checkpoints.
  const created = await app.batch([
    // owner is readonly/server-assigned from the acting principal (alice).
    { type: 'Note.create', payload: { id: 'n1', title: 'v1', secret: 's1' } },
  ], { principal: ALICE });
  assert.equal(created.ok, true, `note created (${JSON.stringify(created)})`);
  const port = app.httpServer.address().port;
  const subscribe = async (userId) => {
    const ws = await openRawWS(port, userId);
    ws.send(JSON.stringify({ type: 'subscribe', entity: 'Note', id: 'n1' }));
    const ack = await ws.nextMessage();
    assert.equal(ack?.type, 'subscribed', `${userId} subscribed (got ${JSON.stringify(ack)})`);
    return ws;
  };
  const updateNote = async (title, secret) => {
    const result = await app.batch([
      { type: 'Note.update', payload: { id: 'n1', title, secret } },
    ], { principal: ALICE });
    assert.equal(result.ok, true, `update committed (${JSON.stringify(result)})`);
    const row = db.prepare('SELECT MAX(seq) AS seq FROM _Log WHERE scope = ?').get('Note:n1');
    return row.seq;
  };
  const eventFrames = (frames) => frames.filter((f) => f.type === 'event');
  return { app, db, subscribe, updateNote, eventFrames };
}

test('lifecycle payloads are projected per subscriber: unreadable secret never reaches the viewer', async (t) => {
  const { subscribe, updateNote, eventFrames } = await boot(t);
  const owner = await subscribe('alice');
  const viewer = await subscribe('bob');
  try {
    const seq = await updateNote('v2', 's2');
    const ownerFrames = eventFrames(await owner.collectUntilSeq(seq));
    const viewerFrames = eventFrames(await viewer.collectUntilSeq(seq));
    assert.equal(ownerFrames.length, 1);
    // Lifecycle data is the full recipient-projected row (materialized text
    // fields + owner ride along); the unreadable fields are the only absence.
    assert.deepEqual(ownerFrames[0].event.data, { id: 'n1', title: 'v2', secret: 's2', body: '', secretBody: '', owner: 'alice' });
    assert.equal(viewerFrames.length, 1);
    assert.deepEqual(viewerFrames[0].event.data, { id: 'n1', title: 'v2', body: '', owner: 'alice' });
    assert.equal(JSON.stringify(viewerFrames).includes('s2'), false, 'unreadable field never reaches the viewer');
  } finally {
    owner.close();
    viewer.close();
  }
});

test('field-read admission runs through the injected authorization adapter', async (t) => {
  // The adapter denies the `secret` field read even for the owner: delivery
  // confines the payload to what the adapter lets the principal read.
  const authorization = {
    admit: async (input) => ({
      admitted: input.fieldName !== 'secret',
      operation: input.operation ?? null,
      resourceCategory: input.category,
      resourceId: input.resourceId ?? null,
      reasonCode: input.fieldName === 'secret' ? 'no-field-access' : null,
      capabilities: [],
      trace: null,
    }),
    registerResource() {},
  };
  const { subscribe, updateNote, eventFrames } = await boot(t, { authorization });
  const owner = await subscribe('alice');
  try {
    const seq = await updateNote('v2', 's2');
    const frames = eventFrames(await owner.collectUntilSeq(seq));
    assert.equal(frames.length, 1);
    assert.equal(frames[0].event.data.title, 'v2');
    assert.equal('secret' in frames[0].event.data, false, 'adapter-denied field omitted even for the owner');
    assert.equal(JSON.stringify(frames).includes('s2'), false);
  } finally {
    owner.close();
  }
});
