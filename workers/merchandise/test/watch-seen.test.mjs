import test from "node:test";
import assert from "node:assert/strict";
import { getWatchSeen, markWatchSeen } from "../src/watch-seen.js";
import {
  decodeSeenBits,
  encodeSeenSequences,
  isWatchSeen,
} from "../../../modules/watchSeen.mjs";
import worker from "../src/index.js";
function db(conflict = false) {
  const rows = new Map();
  let reads = 0,
    writes = 0;
  return {
    rows,
    get reads() {
      return reads;
    },
    get writes() {
      return writes;
    },
    prepare() {
      return {
        args: [],
        bind(...args) {
          this.args = args;
          return this;
        },
        async first() {
          reads++;
          return rows.get(this.args[0]) || null;
        },
        async run() {
          writes++;
          const [manager, bits, , revision] = this.args;
          if (conflict) {
            conflict = false;
            rows.set(manager, { bits: encodeSeenSequences([2]), revision: 1 });
            return { meta: { changes: 0 } };
          }
          const current = rows.get(manager);
          if (current && current.revision !== revision)
            return { meta: { changes: 0 } };
          rows.set(manager, { bits, revision: (current?.revision || 0) + 1 });
          return { meta: { changes: 1 } };
        },
      };
    },
  };
}
const request = (bits) =>
  new Request("https://test/api/watches/seen-through", {
    method: "PUT",
    body: JSON.stringify({ bits }),
  });
test("stores seen state in one manager-scoped row, idempotently", async () => {
  const DB = db();
  const bits = encodeSeenSequences(
    Array.from({ length: 27555 }, (_, i) => i + 1),
  );
  await markWatchSeen(request(bits), { DB }, "6");
  assert.equal(DB.writes, 1);
  assert.equal(DB.rows.size, 1);
  await markWatchSeen(request(bits), { DB }, "6");
  assert.equal(DB.writes, 1);
  assert.deepEqual(await getWatchSeen({ DB }, "7"), { bits: "", revision: 0 });
});
test("concurrent updates merge instead of overwriting another device", async () => {
  const DB = db(true);
  const result = await markWatchSeen(
    request(encodeSeenSequences([8])),
    { DB },
    "6",
  );
  assert.equal(result.revision, 2);
  assert.equal(isWatchSeen(decodeSeenBits(result.bits), 2), true);
  assert.equal(isWatchSeen(decodeSeenBits(result.bits), 8), true);
});
test("invalid payloads cannot write seen state", async () => {
  const DB = db();
  await assert.rejects(markWatchSeen(request("invalid"), { DB }, "6"), {
    status: 400,
  });
  assert.equal(DB.writes, 0);
  await assert.rejects(
    markWatchSeen(
      new Request("https://test", { method: "PUT", body: "A".repeat(170001) }),
      { DB },
      "6",
    ),
    { status: 413 },
  );
});
test("seen endpoints reject non-admins before database access", async () => {
  for (const path of ["seen", "seen-through"]) {
    const response = await worker.fetch(
      new Request(`https://test/api/watches/${path}`, {
        method: path === "seen" ? "GET" : "PUT",
        headers: { Authorization: "Bearer token" },
      }),
      {
        ADMIN_MANAGER_IDS: "6",
        MANAGER_AUTH: {
          fetch: async () => Response.json({ ok: true, managerId: "7" }),
        },
      },
    );
    assert.equal(response.status, 403);
  }
});
