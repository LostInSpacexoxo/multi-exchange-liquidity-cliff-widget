import type { Book, Level } from "./analysis.js";

export const venues = [
  "gateio",
  "kucoin",
  "coinbase",
  "hyperliquid",
  "kraken",
  "htx",
  "binance",
  "bybit",
  "okx",
  "bitget",
] as const;
export type Venue = (typeof venues)[number];

export function marketFor(venue: Venue, symbol: string) {
  if (!/^[A-Z0-9]{2,12}\/USDT$/.test(symbol)) throw Error("Expected BASE/USDT");
  const base = symbol.split("/")[0];
  switch (venue) {
    case "gateio":
      return base + "_USDT";
    case "kucoin":
    case "okx":
      return base + "-USDT";
    case "coinbase":
      return base + "-USD";
    case "hyperliquid":
      return base;
    case "kraken":
      return (base === "BTC" ? "XBT" : base) + "USD";
    case "htx":
      return base.toLowerCase() + "usdt";
    default:
      return base + "USDT";
  }
}

function levels(rows: unknown[]): Level[] {
  return rows.map((row) => {
    if (!Array.isArray(row)) throw Error("Invalid level");
    return [number(row[0]), number(row[1])];
  });
}
function number(value: unknown) {
  if (typeof value === "number") return value;
  return typeof value === "string" && /^\d+(\.\d+)?([eE][+-]?\d+)?$/.test(value)
    ? Number(value)
    : NaN;
}
function book({ bids, asks }: { bids: unknown[]; asks: unknown[] }): Book {
  return { bids: levels(bids), asks: levels(asks) };
}
const network = { timeout: 8000, maxRedirects: 0 };

export async function fetchBook(venue: Venue, symbol: string): Promise<Book> {
  const market = marketFor(venue, symbol);
  switch (venue) {
    case "gateio": {
      const { RestClient } = await import("gateio-api");
      return book(
        await new RestClient(undefined, network).getSpotOrderBook({
          currency_pair: market,
          limit: 100,
        }),
      );
    }
    case "kucoin": {
      const { SpotClient } = await import("kucoin-api");
      return book(
        (
          await new SpotClient(undefined, network).getOrderBookLevel100({
            symbol: market,
          })
        ).data,
      );
    }
    case "coinbase": {
      const { CBAdvancedTradeClient } = await import("coinbase-api");
      const { pricebook } = await new CBAdvancedTradeClient(
        undefined,
        network,
      ).getPublicProductBook({ product_id: market, limit: 500 });
      const convert = ({ price, size }: { price: string; size: string }) => [
        price,
        size,
      ];
      return book({
        bids: pricebook.bids.map(convert),
        asks: pricebook.asks.map(convert),
      });
    }
    case "hyperliquid": {
      const { RestClient } = await import("@siebly/hyperliquid-api");
      const {
        levels: [b, a],
      } = await new RestClient(undefined, network).getOrderBook({
        coin: market,
      });
      const convert = ({ px, sz }: { px: string; sz: string }) => [px, sz];
      return book({ bids: b.map(convert), asks: a.map(convert) });
    }
    case "kraken": {
      const { SpotClient } = await import("@siebly/kraken-api");
      const { result } = await new SpotClient(undefined, network).getOrderBook({
        pair: market,
        count: 500,
      });
      return book(Object.values(result)[0]);
    }
    case "htx": {
      const { SpotClient } = await import("@siebly/htx-api");
      return book(
        (
          await new SpotClient(undefined, network).getMarketDepth({
            symbol: market,
            type: "step0",
          })
        ).tick,
      );
    }
    case "binance": {
      const { MainClient } = await import("binance");
      return book(
        await new MainClient({ disableTimeSync: true }, network).getOrderBook({
          symbol: market,
          limit: 1000,
        }),
      );
    }
    case "bybit": {
      const { RestClientV5 } = await import("bybit-api");
      const { result } = await new RestClientV5(
        undefined,
        network,
      ).getOrderbook({ category: "spot", symbol: market, limit: 200 });
      return book({ bids: result.b, asks: result.a });
    }
    case "okx": {
      const { RestClient } = await import("okx-api");
      return book(
        (
          await new RestClient(undefined, network).getOrderBook({
            instId: market,
            sz: "400",
          })
        )[0],
      );
    }
    case "bitget": {
      const { RestClientV3 } = await import("bitget-api");
      const { data } = await new RestClientV3(undefined, network).getOrderBook({
        category: "SPOT",
        symbol: market,
        limit: "100",
      });
      return book({ bids: data.b, asks: data.a });
    }
  }
}

export function fixtureBook(venue: Venue, symbol: string): Book {
  const i = venues.indexOf(venue);
  const mid =
    ({ BTC: 60000, ETH: 3000, SOL: 150 } as Record<string, number>)[
      symbol.split("/")[0]
    ] ?? 100;
  function side(direction: number): Level[] {
    const wallIndex = direction < 0 ? 2 + (i % 4) : 4 + (i % 5);
    return Array.from({ length: 22 }, (_, j) => {
      const usd =
        j === wallIndex
          ? direction < 0
            ? 70000 - i * 5000
            : 20000 + i * 5000
          : 2000 + ((i + j) % 5) * 500;
      const price = Number(
        (mid * (1 + (direction * (5 + j * 10)) / 10000)).toFixed(6),
      );
      return [price, usd / price];
    });
  }
  return { bids: side(-1), asks: side(1) };
}
