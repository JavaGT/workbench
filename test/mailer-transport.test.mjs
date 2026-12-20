import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { generateKeyPairSync } from 'node:crypto';

import { mailerTransport } from '../build/index.mjs';
import { mailerTransport as serverMailerTransport } from '../build/server.mjs';

test('mailerTransport maps seam messages to an injected mailer', async () => {
  const sent = [];
  const transport = mailerTransport({
    send: async (message) => { sent.push(message); },
  });
  assert.equal(typeof transport, 'function');
  await transport({ to: 'user@example.test', subject: 'Reset password', body: 'Token abc' });
  assert.deepEqual(sent, [{ to: 'user@example.test', subject: 'Reset password', text: 'Token abc' }]);
});

test('mailerTransport is exported from the root and workbench/server', () => {
  assert.equal(mailerTransport, serverMailerTransport);
  assert.equal(typeof mailerTransport(), 'function');
});

test('mailerTransport sends through @javagt/mailer with DKIM signing', async (t) => {
  const messages = [];
  const server = createServer((socket) => {
    let buffer = '';
    let inData = false;
    let data = '';
    socket.write('220 localhost ESMTP\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (true) {
        if (inData) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end === -1) return;
          data += buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          inData = false;
          messages.push(data);
          data = '';
          socket.write('250 2.0.0 OK queued\r\n');
          continue;
        }
        const lineEnd = buffer.indexOf('\r\n');
        if (lineEnd === -1) return;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-localhost\r\n250 SIZE 10485760\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          data = '';
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 Bye\r\n');
          socket.end();
          return;
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
    socket.on('error', () => {});
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => server.close());
  const { port } = server.address();
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const transport = mailerTransport({
    configPath: '/nonexistent/mailer-config.json',
    fromAddr: 'auth@mail.javagrant.ac.nz',
    fromName: 'Workbench Auth',
    ehloName: 'mail.javagrant.ac.nz',
    dkimDomain: 'mail.javagrant.ac.nz',
    dkimSelector: 'blood',
    dkimPrivateKey: privateKey,
    smtpUrl: `smtp://127.0.0.1:${port}`,
  });
  await transport({ to: 'user@example.test', subject: 'Authentication code', body: 'Use token xyz' });

  const raw = messages.at(-1) ?? '';
  const unfolded = raw.replace(/\r\n[ \t]+/g, ' ');
  assert.match(unfolded, /DKIM-Signature:/);
  assert.match(unfolded, /d=mail\.javagrant\.ac\.nz/);
  assert.match(unfolded, /Subject: Authentication code/);
  assert.match(raw, /Use token xyz/);
});
