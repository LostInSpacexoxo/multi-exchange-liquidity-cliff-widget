export type Level = readonly [price: number, size: number];
export interface Book {
  bids: readonly Level[];
  asks: readonly Level[];
}
export type Band = 0.5 | 1 | 2;
export interface Depth {
  bid: number;
  ask: number;
  ratio: number | null;
  covered: boolean;
}
export interface Wall {
  price: number;
  usd: number;
  bps: number;
}
export interface Cliff {
  fromBps: number;
  toBps: number;
  drop: number;
}
export interface Side {
  wall: Wall;
  cliff: Cliff | null;
  reachBps: number;
}
export interface Metrics {
  mid: number;
  depth: Record<Band, Depth>;
  bid: Side;
  ask: Side;
  risks: ("thin" | "asymmetric")[];
}

function positive(n: number) {
  if (!Number.isFinite(n) || n <= 0) throw Error("Invalid level");
  return n;
}

function summarize(
  levels: Level[][],
  mid: number,
  direction: number,
): Side & { totals: Record<Band, number> } {
  const prices = new Map<number, number>();
  let reachBps = Infinity;
  for (const side of levels) {
    let reach = 0;
    for (const [price, size] of side) {
      const usd = positive(price) * positive(size);
      prices.set(price, positive((prices.get(price) ?? 0) + usd));
      reach = Math.max(reach, ((direction * (price - mid)) / mid) * 10000);
    }
    reachBps = Math.min(reachBps, reach);
  }
  const totals = { 0.5: 0, 1: 0, 2: 0 };
  const buckets = Array<number>(20).fill(0);
  let wall: Wall | undefined;
  for (const [price, usd] of prices) {
    const bps = (Math.abs(price - mid) / mid) * 10000;
    if (!wall || usd > wall.usd || (usd === wall.usd && bps < wall.bps))
      wall = { price, usd, bps };
    // Tolerate floating-point error exactly at inclusive band edges.
    const distance = bps - 1e-9;
    for (const band of [0.5, 1, 2] as const)
      if (distance <= band * 100) totals[band] = positive(totals[band] + usd);
    if (distance <= 200)
      buckets[Math.max(0, Math.ceil(distance / 10) - 1)] += usd;
  }
  if (!wall) throw Error("Empty side");
  let cliff: Cliff | null = null;
  for (let i = 1; i < buckets.length && (i + 1) * 10 <= reachBps + 1e-9; i++) {
    const drop = buckets[i - 1] - buckets[i];
    if (drop > (cliff?.drop ?? 0))
      cliff = { fromBps: i * 10, toBps: (i + 1) * 10, drop };
  }
  return { wall, cliff, reachBps, totals };
}

export function aggregate(books: readonly Book[]): Metrics {
  if (!books.length) throw Error("No books");
  const mids = books.map(({ bids, asks }) => {
    const bid = Math.max(...bids.map(([p]) => p));
    const ask = Math.min(...asks.map(([p]) => p));
    if (!Number.isFinite(bid + ask) || bid >= ask)
      throw Error("Empty or crossed book");
    return (bid + ask) / 2;
  });
  const mid = positive(mids.reduce((sum, n) => sum + n, 0) / books.length);
  const { totals: bids, ...bid } = summarize(
    books.map((b) => [...b.bids]),
    mid,
    -1,
  );
  const { totals: asks, ...ask } = summarize(
    books.map((b) => [...b.asks]),
    mid,
    1,
  );
  const depth = {} as Metrics["depth"];
  for (const band of [0.5, 1, 2] as const) {
    depth[band] = {
      bid: bids[band],
      ask: asks[band],
      ratio: asks[band] ? bids[band] / asks[band] : null,
      covered: Math.min(bid.reachBps, ask.reachBps) + 1e-9 >= band * 100,
    };
  }
  const risks: Metrics["risks"] = [];
  if (Math.min(bids[1], asks[1]) < 10000) risks.push("thin");
  if (
    Math.max(bid.wall.usd, ask.wall.usd) >=
    3 * Math.min(bid.wall.usd, ask.wall.usd)
  )
    risks.push("asymmetric");
  return { mid, bid, ask, depth, risks };
}
export function analyze(book: Book) {
  return aggregate([book]);
}
