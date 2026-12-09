// LiveList subscribe-ack bootstrap floor — fake channel + fake fetch, no server.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LiveList } from '../public/workbench-client.mjs';
import { makeFakeChannel, makeFakeFetch } from './fixtures/fake-transport.mjs';

function snapshotUrl(e, id) { return `/api/${e}/${id}/snapshot`; }
function eventsSinceUrl(e, id, cursor) { return `/api/${e}/${id}/events?cursor=${cursor}`; }

describe('LiveList subscribe ack bootstrap', () => {

  it('does not settle idle when ack currentSeq is ahead of the cursor and replay is empty', async () => {
    const channel = makeFakeChannel();
    channel._setAck({ currentSeq: 3 });
    const fetch = makeFakeFetch([
      { match: '/snapshot', response: { snapshot: { title: 'old' }, seq: 1 } },
      { match: '/events', response: { events: [] } },
    ]);
    const list = new LiveList({
      entity: 'ticket', id: '1', channel, fetchImpl: fetch,
      snapshotUrl, eventsSinceUrl,
    });
    await list.subscribe();

    assert.equal(list.cursor, 1, 'empty replay must not advance the cursor');
    assert.deepEqual(list.state, { title: 'old' });
    assert.equal(list.status, 'stale', 'a known-ahead ack with an empty replay must escalate, not idle');
    await list.close();
  });

  it('settles idle when bootstrap replay covers the ack currentSeq', async () => {
    const channel = makeFakeChannel();
    channel._setAck({ currentSeq: 3 });
    const fetch = makeFakeFetch([
      { match: '/snapshot', response: { snapshot: { title: 'old' }, seq: 1 } },
      { match: '/events', response: { events: [
        { type: 'ticket.updated', scope: 'ticket', seq: 2, data: { val: 'b' }, actionId: 'a1', committedAt: 1 },
        { type: 'ticket.updated', scope: 'ticket', seq: 3, data: { val: 'c' }, actionId: 'a2', committedAt: 2 },
      ] } },
    ]);
    const list = new LiveList({
      entity: 'ticket', id: '1', channel, fetchImpl: fetch,
      snapshotUrl, eventsSinceUrl,
    });
    await list.subscribe();

    assert.equal(list.cursor, 3);
    assert.equal(list.status, 'idle', 'a covered ack floor must not strand a healthy bootstrap');
    await list.close();
  });
});
