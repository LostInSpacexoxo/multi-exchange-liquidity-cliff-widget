import { aggregate, analyze, type Book, type Metrics } from "./analysis.js";
import {
  fetchBook,
  fixtureBook,
  marketFor,
  venues,
  type Venue,
} from "./books.js";
export * from "./analysis.js";
export * from "./books.js";

export interface VenueResult {
  venue: Venue;
  market: string;
  metrics: Metrics | null;
  error?: string;
}
export interface Snapshot {
  symbol: string;
  fixture: boolean;
  timestamp: string;
  results: VenueResult[];
  aggregate: Metrics | null;
}
export interface SnapshotOptions {
  symbol?: string;
  fixture?: boolean;
  load?: (venue: Venue, symbol: string) => Promise<Book>;
}
export async function snapshot({
  symbol = "BTC/USDT",
  fixture = false,
  load = fetchBook,
}: SnapshotOptions = {}): Promise<Snapshot> {
  const timestamp = new Date().toISOString();
  const entries = await Promise.all(
    venues.map(async (venue) => {
      const market = marketFor(venue, symbol);
      try {
        const book = fixture
          ? fixtureBook(venue, symbol)
          : await load(venue, symbol);
        return { result: { venue, market, metrics: analyze(book) }, book };
      } catch {
        return {
          result: {
            venue,
            market,
            metrics: null,
            error: "Book unavailable or invalid",
          },
        };
      }
    }),
  );
  const books = entries.flatMap((e) => (e.book ? [e.book] : []));
  return {
    symbol,
    fixture,
    timestamp,
    results: entries.map((e) => e.result),
    aggregate: books.length ? aggregate(books) : null,
  };
}
export * from "./plan.js";
