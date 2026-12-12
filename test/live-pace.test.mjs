// Ephemeral pace BEHAVIOUR (pass-through per-seq delivery, 15fps coalescing,
// revoke-at-flush, span accounting) is pinned through the real core/WS path in
// test/ephemeral-delivery-pin.test.mjs since issue #68 retired fanout.emit.
// What remains here is subscribe-time pace VALIDATION over a real socket.

import { text, ephemeral, grant, read, write, subscribe, scope, everyone } from '../build/index.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { connect as tcpConnect } from 'node:net';
import { randomBytes } from 'node:crypto';

import workbench, { entity, generateDDL } from '../build/internal.mjs';

const Canvas = entity('Canvas', {
  title: text(),
  activeStroke: ephemeral({ points: true, color: true }),
  grant: () => [scope(() => everyone()).can(() => grant(read, write, subscribe))],
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function openRawWS(port) {
  return new Promise((resolve, reject) => {
    const sock = tcpConnect(port, '127.0.0.1');
    const key = randomBytes(16).toString('base64');
    const handshake = [
      'GET /events HTTP/1.1', 'Host: localhost', 'Upgrade: websocket',
      'Connection: Upgrade', `Sec-WebSocket-Key: ${key}`,
      'Sec-WebSocket-Version: 13', 'x-test-user: alice', '', '',
    ].join('\r\n');
    let buffer = Buffer.alloc(0);
    let upgraded = false;
    const inbox = [];
    sock.on('connect', () => sock.write(handshake));
    sock.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (!upgraded) {
        const end = buffer.indexOf('\r\n\r\n');
        if (end === -1) return;
        if (!buffer.slice(0, end).toString().startsWith('HTTP/1.1 101')) return reject(new Error('upgrade failed'));
        buffer = buffer.slice(end + 4);
        upgraded = true;
        resolve({ send, nextMessage, close });
      }
      while (buffer.length >= 2) {
        const length = buffer[1] & 0x7f;
        if (length >= 126 || buffer.length < length + 2) return;
        const opcode = buffer[0] & 0x0f;
        const payload = buffer.slice(2, length + 2);
        buffer = buffer.slice(length + 2);
        if (opcode === 1) inbox.push(payload.toString('utf8'));
      }
    });
    sock.on('error', reject);
    function send(message) {
      const payload = Buffer.from(message);
      const mask = randomBytes(4);
      const body = Buffer.alloc(payload.length);
      for (let index = 0; index < payload.length; index++) body[index] = payload[index] ^ mask[index % 4];
      sock.write(Buffer.concat([Buffer.from([0x81, 0x80 | payload.length]), mask, body]));
    }
    async function nextMessage(timeoutMs = 400) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (inbox.length) return JSON.parse(inbox.shift());
        await sleep(10);
      }
      return null;
    }
    function close() { sock.destroy(); }
  });
}

function bootCanvas() {
  const db = new DatabaseSync(':memory:');
  for (const sql of generateDDL(Canvas)) db.exec(sql);
  db.prepare('INSERT INTO Canvas (id, title) VALUES (?, ?)').run('c1', 'Drawing 1');
  const app = workbench({ db }).mount('/canvases', Canvas);
  app.listen(0, { principalOf: () => ({ type: 'user', id: 'alice' }) });
  return app;
}

test('WebSocket subscription rejects invalid pace profiles and accepts valid fields', async () => {
  const app = bootCanvas();
  await app.ready;
  const port = app.httpServer.address().port;
  let ws;
  try {
    ws = await openRawWS(port);
    ws.send(JSON.stringify({ type: 'subscribe', entity: 'Canvas', id: 'c1', fields: { activeStroke: true }, pace: { profile: 'bogus' } }));
    assert.equal((await ws.nextMessage())?.type, 'error');
    ws.close();
    ws = await openRawWS(port);
    ws.send(JSON.stringify({ type: 'subscribe', entity: 'Canvas', id: 'c1', fields: { activeStroke: true }, pace: { profile: 'pass-through' } }));
    assert.equal((await ws.nextMessage())?.type, 'subscribed');
  } finally {
    ws?.close();
    app.live.close();
    app.httpServer.close();
  }
});
