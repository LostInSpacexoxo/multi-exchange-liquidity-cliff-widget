import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { snapshot } from "../dist/index.js";
import { preview, snippet } from "../dist/server.js";

test("loopback preview, read-only cached feed and embeds", async (t) => {
  const server = preview({ fixture: true, symbol: "SOL/USDT" });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port;
  const feed = await fetch(base + "/feed.json");
  assert.equal(feed.headers.get("access-control-allow-origin"), "*");
  const data = await feed.json();
  assert.equal(data.fixture, true);
  assert.equal(data.symbol, "SOL/USDT");
  assert.deepEqual(await (await fetch(base + "/feed.json")).json(), data);
  assert.equal(
    (await fetch(base + "/plan-order", { method: "POST" })).status,
    405,
  );
  assert.equal((await fetch(base + "/orders.json")).status, 404);
  assert.match(
    await (await fetch(base + "/embed?theme=dark")).text(),
    /theme="dark"/,
  );
  assert.match(
    await (await fetch(base + "/widget.js")).text(),
    /MultiExchangeLiquidityCliffWidget/,
  );
  assert.match(snippet(base, "dark"), /iframe/);
  assert.throws(() => snippet("javascript:alert(1)", "light"));
  assert.throws(() => snippet(base, "<bad>"));
});
test("browser script, element and manual mounts switch bands, expand, refresh and clean up", async (t) => {
  const data = await snapshot({ fixture: true });
  const dom = new JSDOM(
    '<div id="target"></div><liquidity-cliff theme="dark" feed="/path"></liquidity-cliff>',
    { runScripts: "outside-only" },
  );
  const { window: w } = dom;
  t.after(() => w.close());
  const paths = [];
  w.fetch = async (url, options) => {
    assert.equal(options.credentials, "omit");
    paths.push(url);
    return { ok: true, json: async () => data };
  };
  w.eval(readFileSync("dist/widget.js", "utf8"));
  const target = w.document.querySelector("#target");
  const handle = w.MultiExchangeLiquidityCliffWidget.mount(target);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(paths, ["/path", "/feed.json"]);
  const element = w.document.querySelector("liquidity-cliff");
  assert.ok(element.shadowRoot.querySelector("section.dark"));
  element.remove();
  assert.equal(element.shadowRoot.childElementCount, 0);
  const root = target.shadowRoot;
  assert.equal(root.querySelectorAll("svg.bar").length, 11);
  assert.equal(root.querySelectorAll(".zone").length, 11);
  assert.match(root.querySelector(".status").textContent, /Fixture/);
  const hero = () => root.querySelector(".hero");
  assert.match(hero().textContent, /746K/);
  root.querySelectorAll("button")[1].click();
  assert.match(hero().textContent, /2% depth/);
  const row = root.querySelectorAll("details")[3];
  row.open = true;
  data.results[0].metrics = null;
  data.symbol = "<img src=x>";
  data.aggregate.bid.wall.price = "<img src=x>";
  await handle.refresh();
  assert.equal(root.querySelector("img"), null);
  assert.match(root.textContent, /Book unavailable/);
  assert.ok(root.querySelector('details[data-row="Coinbase"]').open);
  w.fetch = async () => {
    throw Error();
  };
  await handle.refresh();
  assert.match(root.querySelector(".status").textContent, /stale/);
  handle.destroy();
  assert.equal(root.childElementCount, 0);
});
