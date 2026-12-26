import nock from "nock";
export function metadata() {
  const scope = nock("https://api.hyperliquid.xyz");
  scope
    .post("/info", { type: "allPerpMetas" })
    .reply(200, [{ universe: [{ name: "BTC", szDecimals: 5 }] }]);
  scope
    .post("/info", { type: "spotMeta" })
    .reply(200, { tokens: [], universe: [] });
  scope.post("/info", { type: "perpDexs" }).reply(200, [null]);
}
