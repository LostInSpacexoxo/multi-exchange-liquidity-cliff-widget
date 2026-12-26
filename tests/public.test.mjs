import { metadata } from "./metadata.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import nock from "nock";
import { snapshot } from "../dist/index.js";
nock.disableNetConnect();
const book = { bids: [["99", "2"]], asks: [["101", "3"]] };
const short = { b: book.bids, a: book.asks };
test("ten real public clients parse their venue envelopes without authentication", async () => {
  const seen = [];
  function reply(payload) {
    return function (req) {
      const headers = [...req.headers.keys()];
      seen.push({
        auth: headers.filter((k) =>
          /authorization|api-?key|signature|^key$|^sign$/i.test(k),
        ),
      });
      return [200, payload];
    };
  }
  const get = (host, path, payload) =>
    nock("https://" + host)
      .get(path)
      .query(true)
      .reply(reply(payload));
  get("api.gateio.ws", "/api/v4/spot/order_book", book);
  get("api.kucoin.com", "/api/v1/market/orderbook/level2_100", {
    code: "200000",
    data: book,
  });
  get("api.coinbase.com", "/api/v3/brokerage/market/product_book", {
    pricebook: {
      bids: [{ price: "99", size: "2" }],
      asks: [{ price: "101", size: "3" }],
    },
  });
  metadata();
  nock("https://api.hyperliquid.xyz")
    .post("/info", { coin: "BTC", type: "l2Book" })
    .reply(
      reply({ levels: [[{ px: "99", sz: "2" }], [{ px: "101", sz: "3" }]] }),
    );
  get("api.kraken.com", "/0/public/Depth", {
    error: [],
    result: { XXBTZUSD: book },
  });
  get("api-aws.huobi.pro", "/market/depth", { status: "ok", tick: book });
  get("api.binance.com", "/api/v3/depth", book);
  get("api.bybit.com", "/v5/market/orderbook", { retCode: 0, result: short });
  get("www.okx.com", "/api/v5/market/books", {
    code: "0",
    msg: "",
    data: [book],
  });
  get("api.bitget.com", "/api/v3/market/orderbook", {
    code: "00000",
    data: short,
  });
  const { results } = await snapshot();
  assert.deepEqual(nock.pendingMocks(), []);
  assert.deepEqual(
    seen.flatMap((r) => r.auth),
    [],
  );
  assert.deepEqual(
    results.filter((r) => !r.metrics),
    [],
  );
  for (const { metrics } of results) {
    assert.equal(metrics.bid.wall.usd, 198);
    assert.equal(metrics.ask.wall.usd, 303);
  }
});
