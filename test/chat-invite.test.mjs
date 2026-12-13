// Chat invite route: POST /chats/:chatId/members must load the chat through
// the principal-scoped read. Regression: the handler used req.chat, which
// mount auto-load never stamps for this mounting (entity mounted at /chats,
// no :chatId segment) — the route 500'd for everyone if reached.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createChatApp } from '../projects/chat/server.mjs';

async function signup(origin, username) {
  const res = await fetch(`${origin}/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password: 'correct horse battery staple' }),
  });
  assert.equal(res.status, 201, `signup ${username}: ${await res.clone().text()}`);
  const body = await res.json();
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return { id: body.user.id, cookie };
}

test('chat invite: owner/member may invite, stranger and missing chat get 404', async (t) => {
  const app = createChatApp({ db: ':memory:' });
  app.listen(0);
  await app.ready;
  t.after(async () => {
    app.httpServer.closeAllConnections?.();
    await app.shutdown();
  });
  const origin = `http://127.0.0.1:${app.httpServer.address().port}`;

  const bob = await signup(origin, 'bob');
  const alice = await signup(origin, 'alice');
  const carol = await signup(origin, 'carol');
  const dave = await signup(origin, 'dave');
  const eve = await signup(origin, 'eve');

  const created = await fetch(`${origin}/chats`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: alice.cookie },
    body: JSON.stringify({ title: 'Weekend plans' }),
  });
  assert.equal(created.status, 201);
  const { id: chatId } = await created.json();

  const invite = (who, targetId, chat = chatId) => fetch(`${origin}/chats/${chat}/members`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: who.cookie },
    body: JSON.stringify({ userId: targetId }),
  });

  // Owner invites bob.
  const byOwner = await invite(alice, bob.id);
  assert.equal(byOwner.status, 201, await byOwner.clone().text());
  assert.deepEqual(await byOwner.json(), { added: bob.id });

  // Bob is now a member; the grant gives members write, so bob may invite eve.
  const byMember = await invite(bob, eve.id);
  assert.equal(byMember.status, 201, await byMember.clone().text());

  // Carol is not a member: scoped load fails closed with an opaque 404.
  const byStranger = await invite(carol, dave.id);
  assert.equal(byStranger.status, 404);

  // Missing chat: same opaque 404, never a 500 from an unloaded req.chat.
  const missing = await invite(alice, dave.id, 'no-such-chat');
  assert.equal(missing.status, 404);
});
