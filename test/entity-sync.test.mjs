import { test } from 'node:test';
import assert from 'node:assert/strict';

import { deterministicActionId, dispatchOrThrow, upsertEntityRow } from '../build/server.mjs';

function fakeApp(existing) {
  const dispatches = [];
  return {
    dispatches,
    entity() {
      return {
        async findByIdFor(id) {
          return existing?.id === id ? existing : null;
        },
      };
    },
    async dispatch(request) {
      dispatches.push(request);
      return { ok: true };
    },
  };
}

test('deterministicActionId is stable for identical parts and differs for different rows', () => {
  const a = deterministicActionId('Note-create', 'Note', 'n1', { title: 'x' });
  const b = deterministicActionId('Note-create', 'Note', 'n1', { title: 'x' });
  const c = deterministicActionId('Note-create', 'Note', 'n1', { title: 'y' });
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^sync-Note-create-[0-9a-f]{24}$/);
});

test('upsertEntityRow creates when the row is absent', async () => {
  const app = fakeApp(null);
  const outcome = await upsertEntityRow(app, {
    entity: 'Note', id: 'n1', row: { title: 'x' }, scope: 'ScopeProject:p1', principal: { id: 'u1' },
  });
  assert.equal(outcome, 'created');
  assert.equal(app.dispatches.length, 1);
  assert.equal(app.dispatches[0].type, 'Note.create');
  assert.equal(app.dispatches[0].scope, 'ScopeProject:p1');
  assert.deepEqual(app.dispatches[0].payload, { id: 'n1', title: 'x' });
  assert.equal(app.dispatches[0].actionId, deterministicActionId('Note-create', 'Note', 'n1', { title: 'x' }));
});

test('upsertEntityRow updates only when the row differs', async () => {
  const unchangedApp = fakeApp({ id: 'n1', title: 'x' });
  assert.equal(
    await upsertEntityRow(unchangedApp, { entity: 'Note', id: 'n1', row: { title: 'x' }, principal: 'u1' }),
    'unchanged',
  );
  assert.equal(unchangedApp.dispatches.length, 0);

  const changedApp = fakeApp({ id: 'n1', title: 'old' });
  assert.equal(
    await upsertEntityRow(changedApp, { entity: 'Note', id: 'n1', row: { title: 'x' }, principal: 'u1' }),
    'updated',
  );
  assert.equal(changedApp.dispatches[0].type, 'Note.update');
});

test('dispatchOrThrow throws the failure message on refusal', async () => {
  const app = {
    entity() { throw new Error('unused'); },
    async dispatch() { return { ok: false, failure: { message: 'grant denied' } }; },
  };
  await assert.rejects(
    dispatchOrThrow(app, { actionId: 'a1', type: 'Note.create', principal: 'u1', payload: {} }),
    /Workbench Note\.create failed: grant denied/,
  );
});
