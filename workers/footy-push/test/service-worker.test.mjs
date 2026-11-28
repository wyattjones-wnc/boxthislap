import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

async function setup({ pending = [], manager = '', offline = false } = {}) {
  const listeners = {};
  const shown = [];
  let fetches = 0;
  const context = {
    URL, Response, Headers, Request, setTimeout, clearTimeout,
    self: {
      location: { origin: 'https://site.test' },
      registration: {
        scope: 'https://site.test/dev/',
        pushManager: { getSubscription: async () => ({ endpoint: 'https://push.test/device' }) },
        showNotification: async (title, options) => shown.push({ title, ...options }),
      },
      addEventListener: (type, handler) => { listeners[type] = handler; },
    },
    caches: { open: async () => ({ match: async () => manager ? new Response(manager) : undefined }) },
    fetch: async () => {
      fetches++;
      if (offline) throw new Error('offline');
      return Response.json({ notifications: pending });
    },
  };
  vm.runInNewContext(await readFile(new URL('../../../service-worker.js', import.meta.url), 'utf8'), context);
  return {
    shown,
    fetches: () => fetches,
    push: async (payload) => {
      let done;
      listeners.push({ data: payload ? { json: () => payload } : null, waitUntil: (promise) => { done = promise; } });
      await done;
    },
  };
}

test('F1 push displays full details and destination while offline without reading pending', async () => {
  const f = await setup({ offline: true });
  await f.push({ notifications: [{ title: 'Formula 1 deadline', body: '1 hour remaining', url: './#formula-1-2026-weekly', tag: 'f1-1h' }] });
  assert.equal(f.shown[0].title, 'Formula 1 deadline');
  assert.equal(f.shown[0].body, '1 hour remaining');
  assert.equal(f.shown[0].data.url, './#formula-1-2026-weekly');
  assert.equal(f.fetches(), 0);
});
test('legacy empty push still retrieves pending alerts and shows fallback on network failure', async () => {
  const f = await setup({ pending: [{ title: 'Formula 1', body: 'Deadline passed' }] });
  await f.push();
  assert.equal(f.shown[0].body, 'Deadline passed');
  const offline = await setup({ offline: true });
  await offline.push();
  assert.match(offline.shown[0].body, /An alert is ready/);
});
test('encrypted draft payload retains manager isolation', async () => {
  const f = await setup({ manager: '6' });
  await f.push({ notifications: [
    { title: 'Other manager', managerId: '7', tag: 'box-this-lap-draft-other' },
    { title: 'Your draft', managerId: '6', tag: 'box-this-lap-draft-own' },
  ] });
  assert.deepEqual(f.shown.map((n) => n.title), ['Your draft']);
});
