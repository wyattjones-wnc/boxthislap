import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { loadOfflineSnapshot } from "./offline.js";
import {
  checkConnectivity,
  reportConnectivity,
  isAppOnline,
} from "./connectivity.js";
const values = new Map();
Object.defineProperty(globalThis, "navigator", {
  value: { onLine: true },
  configurable: true,
});
globalThis.localStorage = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, value),
};
globalThis.window = { dispatchEvent() {} };
beforeEach(() => {
  navigator.onLine = true;
  reportConnectivity(true);
});
test("successful loads persist, offline reloads avoid network, and online failures stay visible", async () => {
  const data = { items: [{ id: "1" }] };
  assert.deepEqual(await loadOfflineSnapshot("next", async () => data), data);
  const snapshot = values.get("boxthislap-offline-v1:next");
  navigator.onLine = false;
  assert.deepEqual(
    await loadOfflineSnapshot("next", () => assert.fail("network called")),
    data,
  );
  navigator.onLine = true;
  await assert.rejects(
    loadOfflineSnapshot("next", async () => {
      throw new Error("network down");
    }),
    /network down/,
  );
  assert.equal(values.get("boxthislap-offline-v1:next"), snapshot);
});
test("missing and corrupt snapshots have a useful offline error", async () => {
  navigator.onLine = false;
  values.set("boxthislap-offline-v1:broken", "bad json");
  await assert.rejects(
    loadOfflineSnapshot("broken", () => {}),
    /Open this page online first/,
  );
  await assert.rejects(
    loadOfflineSnapshot("missing", () => {}),
    /No saved data/,
  );
});
test("manager caches are separate and rejected access never falls back", async () => {
  navigator.onLine = true;
  await loadOfflineSnapshot("rankings:a:games", async () => ({ items: ["a"] }));
  await assert.rejects(
    loadOfflineSnapshot("rankings:a:games", async () => {
      throw Object.assign(new Error("Forbidden"), { status: 403 });
    }),
    /Forbidden/,
  );
  navigator.onLine = false;
  await assert.rejects(
    loadOfflineSnapshot("rankings:b:games", () => {}),
    /No saved data/,
  );
});

test("cache storage restores a load when local storage cannot save it", async () => {
  const entries = new Map();
  const storage = globalThis.localStorage;
  globalThis.document = { baseURI: "https://site.test/dev/" };
  globalThis.caches = {
    open: async () => ({
      match: async (key) => entries.get(String(key))?.clone(),
      put: async (key, response) => entries.set(String(key), response.clone()),
    }),
    match: async (key) => entries.get(String(key))?.clone(),
  };
  globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {
      throw new Error("Storage full");
    },
  };
  try {
    navigator.onLine = true;
    const data = { items: [{ id: "cache-only" }] };
    await loadOfflineSnapshot("next", async () => data);
    navigator.onLine = false;
    assert.deepEqual(
      await loadOfflineSnapshot("next", () => assert.fail("network called")),
      data,
    );
    assert.ok(entries.has("https://site.test/dev/__offline-data__/next"));
    globalThis.document.baseURI = "https://site.test/";
    await assert.rejects(
      loadOfflineSnapshot("next", () => {}),
      /No saved data/,
    );
  } finally {
    globalThis.localStorage = storage;
    delete globalThis.document;
    delete globalThis.caches;
  }
});

test("Footy uses the installed schedule even without a browser snapshot", async () => {
  const schedule = { generatedAt: "2026-10-09T00:00:00Z", teams: [] };
  globalThis.document = { baseURI: "https://site.test/dev/" };
  globalThis.caches = {
    open: async () => ({ match: async () => undefined }),
    match: async (url) => {
      assert.equal(url, "https://site.test/dev/data/footy-schedule.json");
      return new Response(JSON.stringify(schedule), {
        headers: { "X-BoxThisLap-Saved-At": "1791504000000" },
      });
    },
  };
  navigator.onLine = false;
  try {
    assert.deepEqual(
      await loadOfflineSnapshot("footy", () => assert.fail("network called")),
      schedule,
    );
  } finally {
    delete globalThis.document;
    delete globalThis.caches;
  }
});

test("simultaneous page loads and background saving share one request", async () => {
  navigator.onLine = true;
  let calls = 0;
  const loader = async () => {
    calls++;
    return { items: [] };
  };
  const [first, second] = await Promise.all([
    loadOfflineSnapshot("deduplicated", loader),
    loadOfflineSnapshot("deduplicated", loader),
  ]);
  assert.deepEqual(first, second);
  assert.equal(calls, 1);
});

test("online loads replace old snapshots and server errors never restore them", async () => {
  navigator.onLine = true;
  await loadOfflineSnapshot("fresh-next", async () => ({ items: ["old"] }));
  assert.deepEqual(
    await loadOfflineSnapshot("fresh-next", async () => ({ items: ["new"] })),
    { items: ["new"] },
  );
  await assert.rejects(
    loadOfflineSnapshot("fresh-next", async () => {
      throw Object.assign(new Error("Server unavailable"), { status: 503 });
    }),
    /Server unavailable/,
  );
  navigator.onLine = false;
  assert.deepEqual(
    await loadOfflineSnapshot("fresh-next", () =>
      assert.fail("network called"),
    ),
    { items: ["new"] },
  );
});

/** @param {import("node:test").TestContext} t */
function mockUnreachableSite(t) {
  const originalFetch = globalThis.fetch;
  globalThis.document = { baseURI: "https://site.test/dev/" };
  globalThis.fetch = async () => {
    throw new TypeError("Site unreachable");
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    delete globalThis.document;
  });
}

test("transport failure restores saved data while the browser still reports online", async (t) => {
  mockUnreachableSite(t);
  const data = { items: ["saved"] };
  await loadOfflineSnapshot("weak-signal", async () => data);
  assert.deepEqual(
    await loadOfflineSnapshot("weak-signal", async () => {
      throw new TypeError("Failed to fetch");
    }),
    data,
  );
  await checkConnectivity();
  assert.equal(navigator.onLine, true);
  assert.equal(isAppOnline(), false);
  assert.deepEqual(
    await loadOfflineSnapshot("weak-signal", () =>
      assert.fail("offline network request"),
    ),
    data,
  );
});

test("stalled loads restore saved data in four seconds and late responses cannot overwrite it", async (t) => {
  mockUnreachableSite(t);
  const data = { items: ["saved"] };
  await loadOfflineSnapshot("stalled", async () => data);
  let complete;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pending = loadOfflineSnapshot(
    "stalled",
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  await Promise.resolve();
  t.mock.timers.tick(4000);
  assert.deepEqual(await pending, data);
  await checkConnectivity();
  assert.equal(isAppOnline(), false);
  complete({ items: ["late"] });
  await Promise.resolve();
  assert.deepEqual(
    JSON.parse(values.get("boxthislap-offline-v1:stalled")).data,
    data,
  );
});

test("a failed data endpoint does not disable unrelated online pages", async () => {
  const data = { items: ["saved"] };
  const originalFetch = globalThis.fetch;
  globalThis.document = { baseURI: "https://site.test/dev/" };
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ name: "Box This Lap" }),
  });
  try {
    await loadOfflineSnapshot("isolated-outage", async () => data);
    assert.deepEqual(
      await loadOfflineSnapshot("isolated-outage", async () => {
        throw new TypeError("Failed to fetch");
      }),
      data,
    );
    await checkConnectivity();
    assert.equal(isAppOnline(), true);
    assert.deepEqual(
      await loadOfflineSnapshot("unrelated-page", async () => ({ items: [] })),
      { items: [] },
    );
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.document;
  }
});

test("a page opened offline publishes recovery only after the site responds", async (t) => {
  const originalWindow = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => {
    globalThis.window = originalWindow;
  });
  const events = [];
  window.addEventListener("boxthislap:connectivity", () =>
    events.push(isAppOnline()),
  );
  navigator.onLine = false;
  await checkConnectivity();

  const { promise: probe, resolve: finishProbe } = Promise.withResolvers();
  const originalFetch = globalThis.fetch;
  globalThis.document = { baseURI: "https://site.test/dev/" };
  globalThis.fetch = () => probe;
  t.after(() => {
    globalThis.fetch = originalFetch;
    delete globalThis.document;
  });

  navigator.onLine = true;
  const recovery = checkConnectivity();
  const onlineBeforeProbe = isAppOnline();
  finishProbe({
    ok: true,
    json: async () => ({ name: "Box This Lap" }),
  });
  await recovery;
  assert.equal(onlineBeforeProbe, false);
  assert.equal(isAppOnline(), true);
  assert.deepEqual(events, [true]);
});
