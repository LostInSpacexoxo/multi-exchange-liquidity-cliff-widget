#!/usr/bin/env node
import { parseArgs } from "node:util";
import {
  snapshot,
  fetchBook,
  fixtureBook,
  marketFor,
  planOrder,
  venues,
  type Venue,
} from "./index.js";
import { credentials } from "./trading.js";
import { execute, JournalError } from "./journal.js";
import { preview, snippet } from "./server.js";

const help = `multi-exchange-liquidity-cliff-widget 0.1.0

  snapshot [--symbol BTC/USDT] [--fixture] [--json]
  serve [--symbol BTC/USDT] [--fixture] [--port 8787]
  embed-snippet [--origin http://127.0.0.1:8787] [--theme light|dark]
  plan-order --venue NAME --side buy|sell --tick PRICE --size BASE_UNITS
             [--symbol BTC/USDT] [--position inside|outside] [--fixture | --live]
  cancel-owned --venue NAME --id ORDER_ID [--live]

Venues: ${venues.join(", ")}
Orders are dry runs by default. Live actions require environment credentials.
Hyperliquid may set the SIEBLY referral and approve a 0.1% builder fee.`;

function print(value: unknown) {
  console.log(JSON.stringify(value, null, 2));
}
function fail(reason: string): never {
  console.error(reason);
  process.exit(1);
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      fixture: { type: "boolean" },
      live: { type: "boolean" },
      json: { type: "boolean" },
      symbol: { type: "string" },
      port: { type: "string" },
      origin: { type: "string" },
      theme: { type: "string" },
      venue: { type: "string" },
      side: { type: "string" },
      position: { type: "string" },
      tick: { type: "string" },
      size: { type: "string" },
      id: { type: "string" },
    },
  });
  const [command] = positionals;
  if (values.help || !command) return console.log(help);
  const allowed = new Map([
    ["snapshot", ["fixture", "symbol", "json"]],
    ["serve", ["fixture", "symbol", "port"]],
    ["embed-snippet", ["origin", "theme"]],
    [
      "plan-order",
      [
        "fixture",
        "symbol",
        "live",
        "side",
        "venue",
        "position",
        "tick",
        "size",
      ],
    ],
    ["cancel-owned", ["venue", "id", "live"]],
  ]);
  if (values.live)
    console.error(
      "LIVE ACTION · Hyperliquid SDK may set the SIEBLY referral and automatically approve a 0.1% builder fee.",
    );
  if (
    positionals.length !== 1 ||
    !allowed.has(command) ||
    Object.keys(values).some((k) => !allowed.get(command)?.includes(k))
  )
    fail(help);
  const { symbol = "BTC/USDT", fixture = false, live = false } = values;
  if (live && fixture) fail("Fixture data cannot be traded.");
  marketFor("binance", symbol);
  if (command === "snapshot") {
    const data = await snapshot({ symbol, fixture });
    if (values.json) print(data);
    else {
      console.log(
        `${symbol} · ${fixture ? "fixture" : "public L2"} · USD depth`,
      );
      console.log(
        "Venue         Bid 1%   Ask 1%   1% B/A   2% B/A   Walls bps ↓/↑    Cliff bps ↓/↑",
      );
      for (const { venue, metrics: m } of [
        ...data.results,
        { venue: "aggregate", metrics: data.aggregate },
      ]) {
        if (!m) {
          console.log(venue, "unavailable");
          continue;
        }
        const { bid, ask, depth } = m;
        const ratio = (n: 1 | 2) =>
          (depth[n].ratio?.toFixed(2) ?? "—") + (depth[n].covered ? "" : "*");
        console.log(
          venue.padEnd(12),
          depth[1].bid.toFixed(0).padStart(7),
          depth[1].ask.toFixed(0).padStart(8),
          ratio(1).padStart(8),
          ratio(2).padStart(8),
          (bid.wall.bps.toFixed(2) + "/" + ask.wall.bps.toFixed(2)).padStart(
            15,
          ),
          (
            (bid.cliff?.fromBps ?? "—") +
            "/" +
            (ask.cliff?.fromBps ?? "—")
          ).padStart(15),
          m.risks.join(", "),
        );
      }
      console.log(
        "* Partial band · USD/USDT at par · Hyperliquid perpetual, others spot",
      );
    }
    if (!data.aggregate) process.exitCode = 1;
    return;
  }
  if (command === "serve") {
    const port = Number(values.port ?? 8787);
    const server = preview({ symbol, fixture });
    server.on("error", () => fail("Preview server unavailable. Check port."));
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      if (address && typeof address !== "string")
        console.log(
          `http://127.0.0.1:${address.port}/ · ${fixture ? "fixture" : "public L2"} · ${symbol}`,
        );
    });
    return;
  }
  if (command === "embed-snippet")
    return console.log(
      snippet(
        values.origin ?? "http://127.0.0.1:8787",
        values.theme ?? "light",
      ),
    );
  const venue = values.venue as Venue;
  if (!venues.includes(venue)) fail("Choose --venue from " + venues.join(", "));
  if (command === "cancel-owned") {
    if (!values.id) fail("Missing --id");
    print(await execute({ venue, id: values.id }, { live }));
    return;
  }
  const { side, tick, size, position = "inside" } = values;
  if (
    !size ||
    !tick ||
    (side !== "buy" && side !== "sell") ||
    (position !== "inside" && position !== "outside")
  )
    fail(help);
  if (live) {
    try {
      credentials(venue, process.env);
    } catch {
      fail("Missing environment credentials for " + venue);
    }
  }
  const book = fixture
    ? fixtureBook(venue, symbol)
    : await fetchBook(venue, symbol);
  let plan;
  try {
    plan = planOrder(book, { symbol, side, venue, position, tick, size });
  } catch (e) {
    fail(e instanceof Error ? e.message : "Invalid order plan");
  }
  print({ fixture, ...(await execute({ plan }, { live })) });
}

main().catch((error) => {
  if (error instanceof JournalError) fail(error.message);
  console.error(
    "Request failed. Check flags, book, tick, credentials, caps and owned-order journal. Reconcile any live action with the venue before retrying.",
  );
  process.exitCode = 1;
});
