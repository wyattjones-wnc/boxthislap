import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
  (match) => match[1] ?? "",
);
const navigationScript = scripts.find((script) =>
  script.includes("boxThisLapLastPage:"),
);
const shellScript = scripts.find((script) =>
  script.includes("let isShellReady"),
);

assert.ok(shellScript, "Expected app shell script");

function launch({
  standalone = true,
  hash = "",
  pathname = "/",
  blocked = false,
  saved = JSON.stringify({ hash: "#rankings?type=games", savedAt: Date.now() }),
} = {}) {
  const values = new Map([["boxThisLapLastPage:/", saved]]);
  /** @type {Map<string, Array<(event: object) => void>>} */
  const listeners = new Map();
  /** @param {string} name @param {(event: object) => void} callback */
  const addEventListener = (name, callback) => {
    listeners.set(name, [...(listeners.get(name) || []), callback]);
  };
  const location = {
    pathname,
    search: "",
    hash,
    href: `https://example.com${pathname}${hash}`,
    replace() {
      throw new Error("Unexpected automatic reload");
    },
  };
  const context = {
    window: {
      location,
      matchMedia: () => ({ matches: standalone }),
      history: {
        /** @param {unknown} _state @param {string} _title @param {string} url */
        replaceState(_state, _title, url) {
          location.hash = new URL(url, location.href).hash;
        },
      },
      addEventListener,
    },
    navigator: {},
    document: { addEventListener, visibilityState: "hidden" },
    localStorage: {
      /** @param {string} key */
      getItem(key) {
        if (blocked) throw new Error("Blocked");
        return values.get(key);
      },
      /** @param {string} key @param {string} value */
      setItem(key, value) {
        if (blocked) throw new Error("Blocked");
        values.set(key, value);
      },
      /** @param {string} key */
      removeItem(key) {
        if (blocked) throw new Error("Blocked");
        values.delete(key);
      },
    },
    URL,
    Date,
  };
  assert.ok(navigationScript, "Expected installed-app navigation script");
  runInNewContext(navigationScript, context);
  return {
    context,
    values,
    /** @param {string} name */
    fire(name, event = {}) {
      for (const callback of listeners.get(name) || []) callback(event);
    },
  };
}

test("installed app restores the full last route on a fresh launch", () => {
  const { context } = launch();
  assert.equal(context.window.location.hash, "#rankings?type=games");
});
test("explicit links and ordinary browser visits keep their own destination", () => {
  assert.equal(launch({ hash: "#next" }).context.window.location.hash, "#next");
  assert.equal(launch({ standalone: false }).context.window.location.hash, "");
});
test("development and production installations have separate saved pages", () => {
  assert.equal(launch({ pathname: "/dev/" }).context.window.location.hash, "");
});
test("backgrounding saves routes changed with history.pushState", () => {
  const app = launch();
  app.context.window.location.hash = "#footy-team-123?match=456";
  app.fire("visibilitychange");
  const saved = app.values.get("boxThisLapLastPage:/");
  assert.ok(saved);
  assert.equal(JSON.parse(saved).hash, "#footy-team-123?match=456");
});
test("unavailable storage does not prevent launch or navigation", () => {
  const app = launch({ blocked: true });
  app.context.window.location.hash = "#next";
  assert.doesNotThrow(() => app.fire("hashchange"));
  assert.doesNotThrow(() => app.fire("pagehide"));
});
test("returning from a long background period does not reload content", () => {
  const app = launch();
  runInNewContext(shellScript, app.context);
  let now = 1;
  app.context.Date = new Proxy(Date, {
    get(target, property, receiver) {
      return property === "now"
        ? () => now
        : Reflect.get(target, property, receiver);
    },
  });
  app.fire("pagehide");
  now += 24 * 60 * 60 * 1000;
  app.context.document.visibilityState = "visible";
  app.fire("visibilitychange");
  app.fire("pageshow", { persisted: true });
});

test("fresh launches discard expired, legacy, and invalid saved pages", () => {
  const now = Date.now();
  for (const saved of [
    JSON.stringify({ hash: "#next", savedAt: now - 60 * 60 * 1000 }),
    JSON.stringify({ hash: "#next", savedAt: now - 24 * 60 * 60 * 1000 }),
    JSON.stringify({ hash: "#next", savedAt: now + 60 * 60 * 1000 }),
    JSON.stringify({ hash: "#next" }),
    "#next",
    "invalid json",
  ]) {
    assert.equal(launch({ saved }).context.window.location.hash, "");
  }
});
test("fresh launches restore a page just under one hour old", () => {
  const saved = JSON.stringify({
    hash: "#next",
    savedAt: Date.now() - 59 * 60 * 1000,
  });
  assert.equal(launch({ saved }).context.window.location.hash, "#next");
});
test("saving on background starts a new one-hour restoration window", () => {
  const app = launch();
  const now = Date.now() + 2 * 60 * 60 * 1000;
  app.context.Date = new Proxy(Date, {
    get(target, property, receiver) {
      return property === "now"
        ? () => now
        : Reflect.get(target, property, receiver);
    },
  });
  app.fire("pagehide");
  const stored = app.values.get("boxThisLapLastPage:/");
  assert.ok(stored);
  const saved = JSON.parse(stored);
  assert.equal(saved.savedAt, now);
  assert.equal(saved.hash, "#rankings?type=games");
});
