import { randomUUID, createHash } from "node:crypto";
import type { Plan } from "./plan.js";
import type { Venue } from "./books.js";

type Limit = Pick<Plan, "price" | "side" | "size">;
export interface Broker {
  owner: string;
  submit: (limit: Limit) => Promise<string>;
  cancel: (id: string) => Promise<boolean>;
}
const network = { timeout: 10000, maxRedirects: 0 };

function orderId(id: unknown): string {
  if (typeof id === "number" && Number.isSafeInteger(id) && id > 0)
    return String(id);
  if (typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id)) return id;
  throw Error("Missing order ID");
}
function check(success: boolean) {
  if (!success) throw Error("Order not acknowledged");
}

export function credentials(venue: Venue, env: NodeJS.ProcessEnv) {
  function required(field: string) {
    const v = env[venue.toUpperCase() + "_" + field];
    if (!v?.trim()) throw Error("Missing credentials");
    return v;
  }
  if (venue === "hyperliquid")
    return { apiKey: required("PRIVATE_KEY"), apiSecret: "" };
  return {
    apiKey: required("API_KEY"),
    apiSecret: required("API_SECRET"),
    passphrase: ["bitget", "kucoin", "okx"].includes(venue)
      ? required("API_PASSPHRASE")
      : undefined,
    account: venue === "htx" ? required("ACCOUNT_ID") : undefined,
  };
}

// Only the CLI live path creates a signed client. Do not copy SDK errors to output.
export async function broker(
  venue: Venue,
  symbol: string,
  env: NodeJS.ProcessEnv,
): Promise<Broker> {
  const { apiKey, apiSecret, passphrase, account } = credentials(venue, env);
  const owner = createHash("sha256").update(apiKey).digest("hex");
  switch (venue) {
    case "gateio": {
      const { RestClient } = await import("gateio-api");
      const client = new RestClient({ apiKey, apiSecret }, network);
      return {
        owner,
        async submit({ price, size, side }) {
          const result = await client.submitSpotOrder({
            currency_pair: symbol,
            account: "spot",
            type: "limit",
            amount: size,
            price,
            side,
            time_in_force: "poc",
          });
          return orderId(result.id);
        },
        async cancel(id) {
          const r = await client.cancelSpotOrder({
            currency_pair: symbol,
            order_id: id,
          });
          return r.id === id && r.status === "cancelled";
        },
      };
    }
    case "kucoin": {
      const { SpotClient } = await import("kucoin-api");
      const client = new SpotClient(
        { apiKey, apiSecret, apiPassphrase: passphrase },
        network,
      );
      return {
        owner,
        async submit({ price, size, side }) {
          const r = await client.submitHFOrder({
            symbol,
            side,
            price,
            size,
            type: "limit",
            postOnly: true,
            clientOid: randomUUID(),
          });
          check(r.code === "200000");
          return orderId(r.data.orderId);
        },
        async cancel(id) {
          const r = await client.cancelHFOrderSync({ orderId: id, symbol });
          return (
            r.code === "200000" &&
            r.data.orderId === id &&
            r.data.status === "done"
          );
        },
      };
    }
    case "coinbase": {
      const { CBAdvancedTradeClient } = await import("coinbase-api");
      const client = new CBAdvancedTradeClient({ apiKey, apiSecret }, network);
      return {
        owner,
        async submit({ price, size, side }) {
          const r = await client.submitOrder({
            product_id: symbol,
            side: side === "buy" ? "BUY" : "SELL",
            order_configuration: {
              limit_limit_gtc: {
                base_size: size,
                limit_price: price,
                post_only: true,
              },
            },
          });
          check(r.success);
          return orderId(r.success_response?.order_id);
        },
        async cancel(id) {
          const r = await client.cancelOrders({ order_ids: [id] });
          if (!r.results.some((s) => s.order_id === id && s.success))
            return false;
          const { order } = await client.getOrder({ order_id: id });
          return (
            order.order_id === id &&
            ["CANCELLED", "CANCELED", "FILLED"].includes(order.status)
          );
        },
      };
    }
    case "hyperliquid": {
      const { RestClient } = await import("@siebly/hyperliquid-api");
      const client = new RestClient({ privateKey: apiKey }, network);
      return {
        owner,
        async submit({ price, size, side }) {
          const r = await client.submitOrder({
            orders: [
              {
                a: symbol,
                b: side === "buy",
                p: price,
                s: size,
                r: false,
                t: { limit: { tif: "Alo" } },
              },
            ],
          });
          const status =
            r.status === "ok" ? r.response.data.statuses[0] : undefined;
          return orderId(
            status && "resting" in status ? status.resting.oid : undefined,
          );
        },
        async cancel(id) {
          if (!Number.isSafeInteger(Number(id))) return false;
          const r = await client.cancelOrders({
            cancels: [{ a: symbol, o: Number(id) }],
          });
          return r.status === "ok" && r.response.data.statuses[0] === "success";
        },
      };
    }
    case "kraken": {
      const { SpotClient } = await import("@siebly/kraken-api");
      const client = new SpotClient({ apiKey, apiSecret }, network);
      return {
        owner,
        async submit({ price, size, side }) {
          const r = await client.submitOrder({
            pair: symbol,
            type: side,
            price,
            volume: size,
            ordertype: "limit",
            oflags: "post",
          });
          check(r.error.length === 0);
          return orderId(r.result.txid[0]);
        },
        async cancel(id) {
          const r = await client.cancelOrder({ txid: id });
          return !r.error.length && r.result.count === 1 && !r.result.pending;
        },
      };
    }
    case "htx": {
      const { SpotClient } = await import("@siebly/htx-api");
      const client = new SpotClient({ apiKey, apiSecret }, network);
      if (!account) throw Error("Missing account");
      return {
        owner,
        async submit({ price, size, side }) {
          const r = await client.submitOrder({
            symbol,
            price,
            amount: size,
            type: `${side}-limit-maker`,
            "account-id": account,
          });
          check(r.status === "ok");
          return orderId(r.data);
        },
        async cancel(id) {
          const r = await client.cancelOrderById({ orderId: id });
          if (r.status !== "ok" || r.data !== id) return false;
          const { data } = await client.getOrder({ orderId: id });
          return (
            String(data.id) === id &&
            ["canceled", "partial-canceled", "filled"].includes(data.state)
          );
        },
      };
    }
    case "binance": {
      const { MainClient } = await import("binance");
      const client = new MainClient(
        { api_key: apiKey, api_secret: apiSecret, disableTimeSync: true },
        network,
      );
      return {
        owner,
        async submit({ price, size, side }) {
          const r = await client.submitNewOrder({
            symbol,
            price,
            quantity: size,
            side: side === "buy" ? "BUY" : "SELL",
            type: "LIMIT_MAKER",
          });
          return orderId(r.orderId);
        },
        async cancel(id) {
          const r = await client.cancelOrder({ symbol, orderId: id });
          return String(r.orderId) === id && r.status === "CANCELED";
        },
      };
    }
    case "bybit": {
      const { RestClientV5 } = await import("bybit-api");
      const client = new RestClientV5(
        { key: apiKey, secret: apiSecret },
        network,
      );
      return {
        owner,
        async submit({ price, size, side }) {
          const r = await client.submitOrder({
            category: "spot",
            symbol,
            price,
            qty: size,
            side: side === "buy" ? "Buy" : "Sell",
            orderType: "Limit",
            timeInForce: "PostOnly",
          });
          check(r.retCode === 0);
          return orderId(r.result.orderId);
        },
        async cancel(id) {
          const req = { category: "spot" as const, symbol, orderId: id };
          const r = await client.cancelOrder(req);
          if (r.retCode !== 0 || r.result.orderId !== id) return false;
          const orders = await client.getHistoricOrders(req);
          return (
            orders.retCode === 0 &&
            orders.result.list.some(
              (o) =>
                o.orderId === id &&
                ["Cancelled", "PartiallyFilledCanceled", "Filled"].includes(
                  o.orderStatus,
                ),
            )
          );
        },
      };
    }
    case "okx": {
      const { RestClient } = await import("okx-api");
      const client = new RestClient(
        { apiKey, apiSecret, apiPass: passphrase! },
        network,
      );
      return {
        owner,
        async submit({ price, size, side }) {
          const [r] = await client.submitOrder({
            instId: symbol,
            tdMode: "cash",
            side,
            ordType: "post_only",
            px: price,
            sz: size,
          });
          check(r.sCode === "0");
          return orderId(r.ordId);
        },
        async cancel(id) {
          const req = { instId: symbol, ordId: id };
          const [r] = await client.cancelOrder(req);
          if (r.sCode !== "0" || r.ordId !== id) return false;
          const [o] = await client.getOrderDetails(req);
          return o.ordId === id && ["canceled", "filled"].includes(o.state);
        },
      };
    }
    case "bitget": {
      const { RestClientV2 } = await import("bitget-api");
      const client = new RestClientV2(
        { apiKey, apiSecret, apiPass: passphrase! },
        network,
      );
      return {
        owner,
        async submit({ price, size, side }) {
          const r = await client.spotSubmitOrder({
            symbol,
            price,
            size,
            side,
            orderType: "limit",
            force: "post_only",
          });
          check(r.code === "00000");
          return orderId(r.data.orderId);
        },
        async cancel(id) {
          const r = await client.spotCancelOrder({ symbol, orderId: id });
          if (r.code !== "00000" || r.data.orderId !== id) return false;
          const result = await client.getSpotOrder({ orderId: id });
          return (
            result.code === "00000" &&
            result.data.some(
              (o) =>
                o.orderId === id && ["cancelled", "filled"].includes(o.status),
            )
          );
        },
      };
    }
  }
}
