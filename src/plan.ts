import { Decimal } from "decimal.js";
import { analyze, type Book } from "./analysis.js";
import { marketFor, venues, type Venue } from "./books.js";

const Money = Decimal.clone({ precision: 60 });
export const caps = Object.freeze({
  orderUsd: 25,
  hourUsd: 50,
  dayUsd: 100,
  open: 3,
});

export interface Intent {
  venue: Venue;
  symbol: string;
  side: "buy" | "sell";
  position: "inside" | "outside";
  tick: string;
  size: string;
}
export interface Plan extends Intent {
  market: string;
  price: string;
  wall: number;
  usd: string;
  postOnly: true;
}

function amount(value: string) {
  if (
    typeof value !== "string" ||
    !/^\d{1,12}(\.\d{1,12})?$/.test(value) ||
    new Money(value).lte(0)
  )
    throw Error("Expected a positive decimal");
  return new Money(value);
}

export function planOrder(book: Book, intent: Intent): Plan {
  const { venue, symbol, side, position } = intent;
  if (
    !venues.includes(venue) ||
    !["buy", "sell"].includes(side) ||
    !["inside", "outside"].includes(position)
  )
    throw Error("Invalid intent");
  const { bid, ask, mid } = analyze(book);
  const buy = side === "buy";
  const wall = buy ? bid.wall : ask.wall;
  const tick = amount(intent.tick);
  const size = amount(intent.size);
  const anchor = new Money(wall.price);
  if (!anchor.mod(tick).isZero() || tick.gt(new Money(mid).div(100)))
    throw Error("Invalid tick for wall");
  const price =
    buy === (position === "inside") ? anchor.plus(tick) : anchor.minus(tick);
  if (
    price.lte(0) ||
    (buy
      ? book.asks.some(([p]) => price.gte(p))
      : book.bids.some(([p]) => price.lte(p)))
  )
    throw Error("Limit would cross");
  const usd = price.times(size);
  if (usd.gt(caps.orderUsd)) throw Error("Per-order cap exceeded");
  return {
    venue,
    symbol,
    side,
    position,
    tick: tick.toFixed(),
    market: marketFor(venue, symbol),
    wall: wall.price,
    price: price.toFixed(),
    size: size.toFixed(),
    usd: usd.toFixed(),
    postOnly: true,
  };
}
