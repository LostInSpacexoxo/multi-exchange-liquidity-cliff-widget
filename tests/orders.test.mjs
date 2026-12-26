import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { planOrder, venues } from "../dist/index.js";
import { execute } from "../dist/journal.js";
import { broker } from "../dist/trading.js";

const book = { bids: [[99, 10]], asks: [[101, 10]] };
const intent = {
  symbol: "BTC/USDT",
  venue: "gateio",
  side: "buy",
  size: "0.25",
  tick: "1",
  position: "inside",
};
const plan = planOrder(book, intent);
test("passive tick on either side of bid and ask, with strict decimal caps", () => {
  for (const [side, position, price] of [
    ["buy", "inside", "100"],
    ["sell", "inside", "100"],
    ["buy", "outside", "98"],
    ["sell", "outside", "102"],
  ]) {
    const p = planOrder(book, { ...intent, side, position, size: "0.1" });
    assert.equal(p.price, price);
    assert.equal(p.postOnly, true);
  }
  for (const change of [
    { size: "0.250000000001" },
    { size: "0" },
    { size: "-1" },
    { size: "NaN" },
    { tick: "0.4" },
    { tick: "2" },
    { side: "invalid" },
  ])
    assert.throws(() => planOrder(book, { ...intent, ...change }));
  assert.throws(
    () => planOrder({ ...book, bids: [[100, 10]] }, intent),
    /cross/,
  );
});
test("every signed client requires credentials", async () => {
  for (const v of venues)
    await assert.rejects(broker(v, "BTC", {}), /credentials/);
});
function setup(t) {
  const directory = mkdtempSync(join(tmpdir(), "cliff-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  let count = 0;
  const client = {
    owner: "a".repeat(64),
    submit: async () => String(++count),
    cancel: async () => true,
  };
  const opts = { directory, connect: async () => client, live: true };
  return { client, opts, path: join(directory, "orders.json") };
}
test("dry runs, account matching, failed cancel and replay", async (t) => {
  const { client, opts } = setup(t);
  const dry = { ...opts, live: undefined, connect: () => assert.fail() };
  assert.deepEqual(await execute({ plan }, dry), { live: false, plan });
  const { id } = await execute({ plan }, opts);
  const action = { venue: plan.venue, id };
  await assert.rejects(execute({ ...action, id: "foreign" }, opts), /owned/);
  await assert.rejects(execute({ ...action, venue: "okx" }, opts), /owned/);
  assert.equal((await execute(action, dry)).live, false);
  client.owner = "b".repeat(64);
  await assert.rejects(execute(action, opts), /account/);
  client.owner = "a".repeat(64);
  client.cancel = async () => false;
  await assert.rejects(execute(action, opts), /confirmed/);
  client.cancel = async (value) => value === id;
  await execute(action, opts);
  await assert.rejects(execute(action, opts), /owned/);
});
test("rolling hour and daily spend survive cancellations and restarts", async (t) => {
  const { opts, path } = setup(t);
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 2; j++) {
      const { id } = await execute({ plan }, opts);
      await execute({ venue: plan.venue, id }, opts);
    }
    await assert.rejects(execute({ plan }, opts), /notional/);
    const entries = JSON.parse(readFileSync(path));
    entries.forEach((e) => (e.created -= 7200000));
    writeFileSync(path, JSON.stringify(entries));
  }
  await assert.rejects(execute({ plan }, opts), /notional/);
});
test("unknown outcome consumes a slot, simultaneous writes excluded, corrupt journal fails closed", async (t) => {
  const { client, opts, path } = setup(t);
  const small = { plan: planOrder(book, { ...intent, size: "0.01" }) };
  const first = execute(small, opts);
  await assert.rejects(execute(small, opts), /EEXIST/);
  await first;
  await execute(small, opts);
  client.submit = async () => {
    throw Error("timeout");
  };
  await assert.rejects(execute(small, opts), /timeout/);
  await assert.rejects(execute(small, opts), /Open order/);
  writeFileSync(path, "{}");
  await assert.rejects(execute(small, opts), /Invalid journal/);
});
