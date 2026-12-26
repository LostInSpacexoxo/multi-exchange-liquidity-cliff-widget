import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Decimal } from "decimal.js";
import { caps, type Plan } from "./plan.js";
import { marketFor, venues, type Venue } from "./books.js";
import { broker } from "./trading.js";

export class JournalError extends Error {}

interface Entry {
  venue: Venue;
  symbol: string;
  owner: string;
  usd: string;
  created: number;
  id?: string;
  state: "pending" | "open" | "closed";
}
const Money = Decimal.clone({ precision: 60 });
const hour = 3600000;
const defaultDirectory = join(
  homedir(),
  ".multi-exchange-liquidity-cliff-widget",
);

function read(path: string): Entry[] {
  let raw;
  try {
    raw = readFileSync(path, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
  const entries: Entry[] = JSON.parse(raw);
  if (!Array.isArray(entries)) throw new JournalError("Invalid journal");
  for (const e of entries) {
    if (
      !venues.includes(e.venue) ||
      !marketFor(e.venue, e.symbol) ||
      !Number.isSafeInteger(e.created) ||
      e.created <= 0 ||
      !/^[a-f0-9]{64}$/.test(e.owner) ||
      !["pending", "open", "closed"].includes(e.state) ||
      (e.state !== "pending" &&
        (typeof e.id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(e.id))) ||
      typeof e.usd !== "string" ||
      !/^\d+(\.\d+)?$/.test(e.usd) ||
      !new Money(e.usd).gt(0) ||
      new Money(e.usd).gt(caps.orderUsd)
    )
      throw new JournalError("Invalid journal");
  }
  return entries;
}

function reserve(entries: Entry[], plan: Plan, owner: string) {
  const now = Date.now();
  const usd = new Money(plan.price).times(plan.size);
  if (!usd.eq(plan.usd) || !usd.gt(0) || usd.gt(caps.orderUsd))
    throw new JournalError("Per-order cap exceeded");
  if (entries.filter((e) => e.state !== "closed").length >= caps.open)
    throw new JournalError("Open order cap exceeded");
  for (const [hours, cap] of [
    [1, caps.hourUsd],
    [24, caps.dayUsd],
  ]) {
    const sum = entries
      .filter((e) => now - e.created <= hours * hour)
      .reduce((total, e) => total.plus(e.usd), usd);
    if (sum.gt(cap))
      throw new JournalError(
        `Rolling ${hours}h notional cap exceeded ($${cap})`,
      );
  }
  const entry: Entry = {
    created: now,
    owner,
    venue: plan.venue,
    symbol: plan.symbol,
    usd: plan.usd,
    state: "pending",
  };
  entries.push(entry);
  return entry;
}

interface ActionOptions {
  live?: boolean;
  directory?: string;
  connect?: typeof broker;
}

export async function execute(
  action: { plan: Plan } | { venue: Venue; id: string },
  {
    live = false,
    directory = defaultDirectory,
    connect = broker,
  }: ActionOptions = {},
) {
  const path = join(directory, "orders.json");
  const lock = join(directory, "lock");
  if (live) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    mkdirSync(lock, { mode: 0o700 });
  }
  try {
    const entries = read(path);
    function persist() {
      const temporary = path + "." + randomUUID();
      writeFileSync(temporary, JSON.stringify(entries) + "\n", {
        mode: 0o600,
        flag: "wx",
        flush: true,
      });
      renameSync(temporary, path);
    }
    if ("plan" in action) {
      const { plan } = action;
      if (!live) return { live, plan };
      const client = await connect(plan.venue, plan.market, process.env);
      const entry = reserve(entries, plan, client.owner);
      // Save before signing. An unknown outcome must continue to consume capacity.
      persist();
      entry.id = await client.submit(plan);
      entry.state = "open";
      persist();
      return { live, plan, id: entry.id };
    }
    const matches = entries.filter(
      (e) =>
        e.state === "open" && e.id === action.id && e.venue === action.venue,
    );
    if (matches.length !== 1)
      throw new JournalError("Expected exactly one owned order");
    const [entry] = matches;
    if (live) {
      const client = await connect(
        entry.venue,
        marketFor(entry.venue, entry.symbol),
        process.env,
      );
      if (entry.owner !== client.owner)
        throw new JournalError("Credentials differ from submitting account");
      if (!(await client.cancel(action.id)))
        throw new JournalError("Cancellation not confirmed");
      entry.state = "closed";
      persist();
    }
    return { live, venue: entry.venue, id: action.id, action: "cancel-owned" };
  } finally {
    if (live) rmdirSync(lock);
  }
}
