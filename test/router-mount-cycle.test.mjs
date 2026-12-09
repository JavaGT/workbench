// Hardening: circular router mounts fail loudly at resolution (#164) instead of
// deadlocking listen() on a never-settling resolution promise.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { makeMountable } from '../build/router.mjs';

test('mutually mounted routers reject resolveRoutes with the mount chain', async () => {
  const a = makeMountable();
  const b = makeMountable();
  a.mount('/b', b);
  b.mount('/a', a);

  await assert.rejects(
    () => a.resolveRoutes(),
    (error) => {
      assert.match(error.message, /^circular mount detected:/);
      // The chain names all three hops: a → b → a.
      assert.match(error.message, /router:\d+ → router:\d+ → router:\d+/);
      assert.match(error.message, /at mount path '\/a'/);
      return true;
    },
  );
});

test('a router mounted into itself throws instead of hanging', async () => {
  const a = makeMountable();
  a.mount('/self', a);

  await assert.rejects(
    () => a.resolveRoutes(),
    /circular mount detected: (router:\d+) → \1/,
  );
});

test('resolution state is cleaned up after a failed resolution (retry still errors, no stale stack)', async () => {
  const a = makeMountable();
  const b = makeMountable();
  a.mount('/b', b);
  b.mount('/a', a);

  await assert.rejects(() => a.resolveRoutes(), /circular mount detected/);
  await assert.rejects(() => a.resolveRoutes(), /circular mount detected/);
});

test('non-cyclic diamonds still resolve (shared child mounted twice)', async () => {
  const app = makeMountable();
  const shared = makeMountable();
  shared.get('/ping', () => {});
  app.mount('/one', shared);
  app.mount('/two', shared);

  const routes = await app.resolveRoutes();
  assert.deepEqual(routes.map((route) => route.path).sort(), ['/one/ping', '/two/ping']);
});

// #169: concurrent roots must not share cycle-detection state. Both roots
// touch the same in-flight child (its entity thunk is parked on a deferred),
// so the child resolution is shared/memoized across roots — a legal diamond,
// not a cycle. The chain assert is per-root (AsyncLocalStorage frames), so
// root B must not see root A's in-flight frames.
function deferred() {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
}

function fakeEntity(name, routes) {
  const gate = {};
  return { name, gate: { list: gate, create: gate, read: gate, update: gate, remove: gate }, fields: {}, routes };
}

test('concurrent roots sharing an in-flight slow child resolve without a false cycle (#169 diamond)', async () => {
  const slow = deferred();
  const leaf = fakeEntity('Leaf', async (r) => {
    await slow.promise;
    r.get('/ping', () => {});
  });
  const shared = makeMountable();
  shared.mount('/leaf', leaf);
  const a = makeMountable(); a.mount('/s', shared);
  const b = makeMountable(); b.mount('/s', shared);

  const pending = Promise.all([a.resolveRoutes(), b.resolveRoutes()]);
  await new Promise((res) => setTimeout(res, 20));
  slow.resolve();
  const [routesA, routesB] = await pending;
  assert.deepEqual(routesA.map((route) => route.path), ['/s/leaf/ping']);
  assert.deepEqual(routesB.map((route) => route.path), ['/s/leaf/ping']);
});

test('concurrent roots mounting the same slow entity thunk both resolve (fresh builder per root)', async () => {
  const slow = deferred();
  const leaf = fakeEntity('Leaf', async (r) => {
    await slow.promise;
    r.get('/ping', () => {});
  });
  const a = makeMountable(); a.mount('/leaf', leaf);
  const b = makeMountable(); b.mount('/leaf', leaf);

  const pending = Promise.all([a.resolveRoutes(), b.resolveRoutes()]);
  await new Promise((res) => setTimeout(res, 20));
  slow.resolve();
  const [routesA, routesB] = await pending;
  assert.deepEqual(routesA.map((route) => route.path), ['/leaf/ping']);
  assert.deepEqual(routesB.map((route) => route.path), ['/leaf/ping']);
});

// A cycle spanning two roots: A → shared → (slow entity thunk) → B → shared.
// Neither root's own frame chain contains the loop (the shared body runs
// under its first-touch chain), so detection needs the cross-root wait
// edges. Pre-fix this shape deadlocked on the memoized promises; the
// watchdog race turns a hang into a test failure instead.
test('cross-root cycle is detected instead of deadlocking (#169)', async () => {
  const slow = deferred();
  const a = makeMountable();
  const shared = makeMountable();
  const b = makeMountable();
  const ent = fakeEntity('Ent', async (r) => {
    await slow.promise;
    r.mount('/b', b);
  });
  a.mount('/s', shared);
  shared.mount('/e', ent);
  b.mount('/s', shared);

  const pending = Promise.all([a.resolveRoutes(), b.resolveRoutes()]);
  await new Promise((res) => setTimeout(res, 20));
  slow.resolve();
  const watchdog = new Promise((_, reject) => {
    setTimeout(() => reject(new Error('deadlock: cross-root cycle was not detected')), 2000);
  });
  await assert.rejects(Promise.race([pending, watchdog]), (error) => {
    assert.match(error.message, /^circular mount detected:/);
    assert.match(error.message, /at mount path '\/b'/);
    return true;
  });
});

// Retry-after-failure with real re-execution: the memoized rejected promise
// on a failed surface short-circuits same-instance retries (existing
// semantics, kept), so prove frame cleanup with FRESH instances — an
// identical fresh cycle pair fails identically, a healthy diamond resolves
// in the same process afterwards, and a fresh root remounting an entity
// whose thunk threw on first build resolves once the thunk succeeds.
test('failed resolution leaves no stale detection state (fresh instances re-execute cleanly)', async () => {
  const a1 = makeMountable(); const b1 = makeMountable();
  a1.mount('/b', b1); b1.mount('/a', a1);
  await assert.rejects(() => a1.resolveRoutes(), /circular mount detected/);

  const a2 = makeMountable(); const b2 = makeMountable();
  a2.mount('/b', b2); b2.mount('/a', a2);
  await assert.rejects(() => a2.resolveRoutes(), (error) => {
    assert.match(error.message, /^circular mount detected:/);
    assert.match(error.message, /router:\d+ → router:\d+ → router:\d+/);
    assert.match(error.message, /at mount path '\/a'/);
    return true;
  });

  const app = makeMountable();
  const shared = makeMountable(); shared.get('/ping', () => {});
  app.mount('/one', shared); app.mount('/two', shared);
  assert.deepEqual((await app.resolveRoutes()).map((route) => route.path).sort(), ['/one/ping', '/two/ping']);

  let attempts = 0;
  const flaky = fakeEntity('Flaky', async (r) => {
    attempts += 1;
    if (attempts === 1) throw new Error('boom');
    r.get('/ok', () => {});
  });
  const first = makeMountable(); first.mount('/f', flaky);
  await assert.rejects(() => first.resolveRoutes(), /boom/);

  const second = makeMountable(); second.mount('/f', flaky);
  assert.deepEqual((await second.resolveRoutes()).map((route) => route.path), ['/f/ok']);
  assert.equal(attempts, 2);
});

// The resolveFor/blueprint branch pushes its own frame, so a blueprint whose
// instance mounts the resolving root is a chain cycle like any other.
test('resolveFor blueprint cycle is detected through the chain', async () => {
  const root = makeMountable();
  const blueprint = {
    resolveFor: async () => {
      const instance = makeMountable();
      instance.mount('/loop', root);
      await instance.resolveRoutes();
      return instance.routes;
    },
  };
  root.mount('/bp', blueprint);

  await assert.rejects(() => root.resolveRoutes(), (error) => {
    assert.match(error.message, /^circular mount detected:/);
    assert.match(error.message, /at mount path '\/loop'/);
    return true;
  });
});

// Same blueprint resolved concurrently by two roots: each resolveFor gets a
// fresh invocation/instance; only the shared slow leaf is memoized.
test('concurrent roots resolving the same blueprint both resolve', async () => {
  const slow = deferred();
  const leaf = fakeEntity('Leaf', async (r) => {
    await slow.promise;
    r.get('/ping', () => {});
  });
  const shared = makeMountable(); shared.mount('/leaf', leaf);
  const blueprint = {
    resolveFor: async () => {
      const instance = makeMountable();
      instance.mount('/s', shared);
      await instance.resolveRoutes();
      return instance.routes;
    },
  };
  const a = makeMountable(); a.mount('/bp', blueprint);
  const b = makeMountable(); b.mount('/bp', blueprint);

  const pending = Promise.all([a.resolveRoutes(), b.resolveRoutes()]);
  await new Promise((res) => setTimeout(res, 20));
  slow.resolve();
  const [routesA, routesB] = await pending;
  assert.deepEqual(routesA.map((route) => route.path), ['/bp/s/leaf/ping']);
  assert.deepEqual(routesB.map((route) => route.path), ['/bp/s/leaf/ping']);
});
