import test from "node:test";
import assert from "node:assert/strict";
import { analyze, snapshot, venues } from "../dist/index.js";

const book = {
  bids: [
    [99, 1],
    [99.9, 10],
    [99.5, 2],
    [98, 1],
    [97, 1],
  ],
  asks: [
    [100.1, 1],
    [101, 2],
    [102, 3],
  ],
};
test("unsorted levels, inclusive bands and exact wall offsets", () => {
  const a = analyze(book);
  assert.equal(a.mid, 100);
  assert.equal(a.depth[0.5].bid, 1198);
  assert.equal(a.depth[1].bid, 1297);
  assert.equal(a.depth[2].bid, 1395);
  assert.equal(a.depth[2].ask, 608.1);
  assert.equal(a.depth[1].ratio, 1297 / 302.1);
  assert.equal(a.bid.wall.price, 99.9);
  assert.ok(Math.abs(a.bid.wall.bps - 10) < 1e-9);
  assert.deepEqual(a.bid.cliff, { fromBps: 10, toBps: 20, drop: 999 });
});
test("no inferred drop past last level, undefined ratio, asymmetric risk", () => {
  const a = analyze({ bids: [[99, 100]], asks: [[101, 1]] });
  assert.equal(a.depth[0.5].ratio, null);
  assert.equal(a.depth[2].covered, false);
  assert.equal(a.bid.cliff, null);
  assert.deepEqual(a.risks, ["thin", "asymmetric"]);
});
test("bad books never produce analytics", () => {
  for (const level of [
    [],
    [[101, 1]],
    [[99, NaN]],
    [[99, -1]],
    [[Infinity, 2]],
    [[0, 2]],
  ])
    assert.throws(() => analyze({ ...book, bids: level }));
});
test("fixture covers ten markets deterministically", async () => {
  const a = await snapshot({ fixture: true });
  assert.equal(a.results.length, 10);
  assert.ok(a.results.every((r) => r.metrics));
  assert.deepEqual(a.results, (await snapshot({ fixture: true })).results);
  assert.equal(a.results.find((r) => r.venue === "coinbase").market, "BTC-USD");
  assert.equal(a.results.find((r) => r.venue === "hyperliquid").market, "BTC");
});
test("isolation, sanitized failures, aggregate equal price levels", async () => {
  const a = await snapshot({
    load: async (v) => {
      if (v === venues[0]) throw Error("private details");
      return book;
    },
  });
  assert.equal(a.results.filter((r) => r.error).length, 1);
  assert.ok(!JSON.stringify(a).includes("private details"));
  assert.equal(a.aggregate.bid.wall.usd, 9 * 999);
  assert.equal(a.aggregate.depth[1].bid, 9 * 1297);
  assert.equal((await snapshot({ load: async () => ({}) })).aggregate, null);
  await assert.rejects(snapshot({ fixture: true, symbol: "BAD/PAIR" }));
});
