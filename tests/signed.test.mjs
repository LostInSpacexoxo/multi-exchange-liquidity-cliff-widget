import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import nock from "nock";
import { marketFor } from "../dist/index.js";
import { broker } from "../dist/trading.js";
import { metadata } from "./metadata.mjs";

nock.disableNetConnect();
function env(venue) {
  const prefix = venue.toUpperCase() + "_";
  const random = () => randomBytes(32).toString("base64");
  return {
    [prefix + "API_KEY"]: randomBytes(16).toString("hex"),
    [prefix + "API_SECRET"]:
      venue === "coinbase"
        ? generateKeyPairSync("ec", {
            namedCurve: "prime256v1",
          }).privateKey.export({ type: "sec1", format: "pem" })
        : random(),
    [prefix + "API_PASSPHRASE"]: random(),
    [prefix + "ACCOUNT_ID"]: "123",
    [prefix + "PRIVATE_KEY"]: "0x" + randomBytes(32).toString("hex"),
  };
}
const limit = { price: "60000", size: "0.0002", side: "buy" };
const orderId = "123";
const cases = [
  [
    "gateio",
    "api.gateio.ws",
    "/api/v4/spot/orders",
    { id: orderId },
    "sign",
    (h, p) => {
      assert.equal(h.get("x-gate-channel-id"), "gateapinode");
      assert.equal(p.time_in_force, "poc");
    },
  ],
  [
    "kucoin",
    "api.kucoin.com",
    "/api/v1/hf/orders",
    { code: "200000", data: { orderId } },
    "kc-api-sign",
    (h, p) => {
      assert.equal(h.get("kc-api-partner"), "NODESDK");
      assert.ok(h.get("kc-api-partner-sign"));
      assert.equal(p.postOnly, true);
    },
  ],
  [
    "coinbase",
    "api.coinbase.com",
    "/api/v3/brokerage/orders",
    { success: true, success_response: { order_id: orderId } },
    "authorization",
    (h, p) => {
      assert.match(h.get("user-agent"), /^cbnode\//);
      assert.match(p.client_order_id, /^cbnode/);
      assert.equal(p.order_configuration.limit_limit_gtc.post_only, true);
    },
  ],
  [
    "kraken",
    "api.kraken.com",
    "/0/private/AddOrder",
    { error: [], result: { txid: [orderId] } },
    "api-sign",
    (_h, p) => {
      assert.equal(p.broker, "AA56 N84G TOOP ELJQ");
      assert.equal(p.oflags, "post");
    },
  ],
  [
    "htx",
    "api-aws.huobi.pro",
    "/v1/order/orders/place",
    { status: "ok", data: orderId },
    "Signature",
    (_h, p) => {
      assert.match(p["client-order-id"], /^AA8568bd0c/);
      assert.equal(p.type, "buy-limit-maker");
    },
  ],
  [
    "binance",
    "api.binance.com",
    "/api/v3/order",
    { orderId: 123 },
    "signature",
    (_h, p) => {
      assert.match(p.newClientOrderId, /^x-C5MUFJUJ/);
      assert.equal(p.type, "LIMIT_MAKER");
    },
  ],
  [
    "bybit",
    "api.bybit.com",
    "/v5/order/create",
    { retCode: 0, result: { orderId } },
    "x-bapi-sign",
    (h, p) => {
      assert.equal(h.get("x-referer"), "bybitapinode");
      assert.equal(p.timeInForce, "PostOnly");
    },
  ],
  [
    "okx",
    "www.okx.com",
    "/api/v5/trade/order",
    { code: "0", msg: "", data: [{ ordId: orderId, sCode: "0" }] },
    "ok-access-sign",
    (_h, p) => {
      assert.equal(p.tag, "159881cb7207BCDE");
      assert.equal(p.ordType, "post_only");
    },
  ],
  [
    "bitget",
    "api.bitget.com",
    "/api/v2/spot/trade/place-order",
    { code: "00000", data: { orderId } },
    "access-sign",
    (h, p) => {
      assert.equal(h.get("x-channel-api-code"), "hbnni");
      assert.equal(p.force, "post_only");
    },
  ],
];
for (const [venue, host, path, response, signature, verify] of cases) {
  test(
    venue + " SDK signs a post-only order with its attribution",
    async () => {
      let headers, params;
      nock("https://" + host)
        .post(path)
        .query(true)
        .reply(async (req) => {
          headers = req.headers;
          const body = await req.text();
          params = {
            ...Object.fromEntries(new URL(req.url).searchParams),
            ...(body.startsWith("{")
              ? JSON.parse(body)
              : Object.fromEntries(new URLSearchParams(body))),
          };
          return [200, response];
        });
      const client = await broker(
        venue,
        marketFor(venue, "BTC/USDT"),
        env(venue),
      );
      const id = await client.submit(limit).catch(() => null);
      assert.ok(headers, "expected SDK request");
      assert.ok(headers.get(signature) || params[signature]);
      verify(headers, params);
      assert.equal(id, orderId);
    },
  );
}

test("Hyperliquid includes the approved Siebly builder on the signed order and signs a referral", async () => {
  metadata();
  const scope = nock("https://api.hyperliquid.xyz");
  scope
    .post("/info", (p) => p.type === "userRole")
    .reply(200, { role: "user" });
  scope.post("/info", (p) => p.type === "maxBuilderFee").reply(200, "100");
  const actions = [];
  scope
    .post("/exchange")
    .twice()
    .reply(async (req) => {
      const { signature, action } = await req.json();
      if (signature?.r && signature.s && signature.v) actions.push(action);
      return [
        200,
        {
          status: "ok",
          response: {
            type: action.type,
            data: { statuses: [{ resting: { oid: 123 } }] },
          },
        },
      ];
    });
  const client = await broker("hyperliquid", "BTC", env("hyperliquid"));
  const id = await client.submit(limit).catch(() => null);
  assert.equal(id, orderId);
  const order = actions.find((a) => a.type === "order");
  assert.equal(order.orders[0].t.limit.tif, "Alo");
  assert.deepEqual(order.builder, {
    b: "0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2",
    f: 100,
  });
  assert.equal(actions.find((a) => a.type === "setReferrer")?.code, "SIEBLY");
});

const cancels = {
  gateio: [
    "delete",
    "/api/v4/spot/orders/123",
    { id: orderId, status: "cancelled" },
  ],
  kucoin: [
    "delete",
    "/api/v1/hf/orders/sync/123",
    { code: "200000", data: { orderId, status: "done" } },
  ],
  coinbase: [
    "post",
    "/api/v3/brokerage/orders/batch_cancel",
    { results: [{ success: true, order_id: orderId }] },
    "/api/v3/brokerage/orders/historical/123",
    { order: { order_id: orderId, status: "CANCELLED" } },
  ],
  kraken: [
    "post",
    "/0/private/CancelOrder",
    { error: [], result: { count: 1 } },
  ],
  htx: [
    "post",
    "/v1/order/orders/123/submitcancel",
    { status: "ok", data: orderId },
    "/v1/order/orders/123",
    { status: "ok", data: { id: 123, state: "canceled" } },
  ],
  binance: ["delete", "/api/v3/order", { orderId: 123, status: "CANCELED" }],
  bybit: [
    "post",
    "/v5/order/cancel",
    { retCode: 0, result: { orderId } },
    "/v5/order/history",
    { retCode: 0, result: { list: [{ orderId, orderStatus: "Cancelled" }] } },
  ],
  okx: [
    "post",
    "/api/v5/trade/cancel-order",
    { code: "0", msg: "", data: [{ ordId: orderId, sCode: "0" }] },
    "/api/v5/trade/order",
    { code: "0", msg: "", data: [{ ordId: orderId, state: "canceled" }] },
  ],
  bitget: [
    "post",
    "/api/v2/spot/trade/cancel-order",
    { code: "00000", data: { orderId } },
    "/api/v2/spot/trade/orderInfo",
    { code: "00000", data: [{ orderId, status: "cancelled" }] },
  ],
};
for (const [venue, host, , , signature] of cases) {
  test(venue + " SDK signs a targeted cancellation", async () => {
    const [method, path, result, statusPath, status] = cancels[venue];
    const scope = nock("https://" + host);
    let signed = false,
      targeted = false;
    scope[method](path)
      .query(true)
      .reply(async (req) => {
        const url = new URL(req.url);
        const body = await req.text();
        signed = !!(
          req.headers.get(signature) ||
          url.searchParams.get(signature) ||
          body.includes(signature + "=")
        );
        targeted =
          url.pathname.split("/").includes(orderId) ||
          url.searchParams.get("orderId") === orderId ||
          body.includes('"123"') ||
          body.includes("txid=123");
        return [200, result];
      });
    if (statusPath) scope.get(statusPath).query(true).reply(200, status);
    const client = await broker(
      venue,
      marketFor(venue, "BTC/USDT"),
      env(venue),
    );
    const confirmed = await client.cancel(orderId).catch(() => false);
    assert.ok(scope.isDone());
    assert.ok(signed);
    assert.ok(targeted);
    assert.ok(confirmed);
  });
}
test("Hyperliquid signs a targeted cancellation", async () => {
  metadata();
  const scope = nock("https://api.hyperliquid.xyz");
  const actions = [];
  scope
    .post("/exchange")
    .twice()
    .reply(async (req) => {
      const { signature, action } = await req.json();
      if (signature?.r && signature.s && signature.v) actions.push(action);
      return [
        200,
        {
          status: "ok",
          response: { type: action.type, data: { statuses: ["success"] } },
        },
      ];
    });
  const client = await broker("hyperliquid", "BTC", env("hyperliquid"));
  const confirmed = await client.cancel(orderId).catch(() => false);
  assert.ok(confirmed);
  assert.deepEqual(actions.find((a) => a.type === "cancel").cancels, [
    { a: 0, o: 123 },
  ]);
});
