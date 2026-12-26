import type { Snapshot, Metrics, Side, Depth } from "./index.js";

export interface WidgetOptions {
  feed?: string;
  theme?: "light" | "dark";
  intervalMs?: number;
}
export interface WidgetHandle {
  destroy(): void;
  refresh(): Promise<void>;
}
declare global {
  interface Window {
    MultiExchangeLiquidityCliffWidget: { mount: typeof mount };
  }
}

const css = `
:host{display:block;width:100%;max-width:1200px;container-type:inline-size}
*{box-sizing:border-box}
section{--bg:#fff;--fg:#15233b;--muted:#56677d;--line:#e1e7ee;--panel:#f3f7fa;--bid:#007563;--ask:#be3552;--up:#17b59a;--down:#f47186;--warning:#a05a00; background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:16px;overflow:hidden;font:14px/1.45 system-ui,sans-serif;font-variant-numeric:tabular-nums}
section.dark{--bg:#101926;--fg:#eff5ff;--muted:#9fafc4;--line:#27354a;--panel:#192537;--bid:#4be0bc;--ask:#ff90a4;--warning:#ffc572;color-scheme:dark}
h2,b,strong{font-weight:650}h2{font-size:18px;letter-spacing:-.4px;margin:0}
header,.between,.pair,.controls,.badge{display:flex;align-items:center;gap:8px}
header,.between{justify-content:space-between}
header{padding:18px 20px;flex-wrap:wrap}
.logo{color:var(--bid);width:26px;height:26px}
small,.labels,footer,.status{font-size:12px;color:var(--muted)}
.status{padding:0 20px 12px;overflow-wrap:anywhere}
.controls{padding:3px;gap:2px;background:var(--panel);border-radius:9px}
button{color:var(--muted);font:inherit;font-weight:600;background:none;border:0;border-radius:6px;padding:5px 13px;cursor:pointer}
button[aria-pressed=true]{background:var(--bg);color:var(--fg);box-shadow:0 1px 5px #0002}
.hero{background:var(--panel);padding:16px 20px;margin:0 16px 10px;border-radius:12px}
h3{margin:0;font-size:16px}.hero strong{font-size:22px;letter-spacing:-.4px}
.bid{color:var(--bid)}.ask{color:var(--ask)}.warn{color:var(--warning)}
svg{display:block;width:100%;overflow:visible}
.bar{height:9px;border-radius:4px;overflow:hidden}
.hero .badge:before{content:"Walls";color:var(--muted)}.hero .zone:before{content:"Cliffs";color:var(--muted)}.hero summary{padding-top:6px}.hero .info{padding:10px 0 0}.hero .bar{height:14px;margin:9px 0}
.grid{display:grid;grid-template-columns:1.05fr 2fr 1.6fr 1.2fr 12px;align-items:center;gap:16px;padding:11px 20px}
.labels{font-weight:600}
details{border-top:1px solid var(--line)}
summary{list-style:none;cursor:pointer}
summary::-webkit-details-marker{display:none}
summary:hover,details[open]{background:var(--panel)}
summary:focus-visible,button:focus-visible{outline:2px solid var(--up);outline-offset:-2px}
.chev{color:var(--muted);font-size:18px;text-align:right}
details[open] .chev{transform:rotate(90deg)}
.depth{display:grid;grid-template-columns:1fr 54px;gap:8px;align-items:center;text-align:right}
.badge{font-size:12px;white-space:nowrap;gap:5px}
.badge span{padding:3px 6px;border-radius:5px;background:color-mix(in srgb,currentColor 10%,transparent)}
.zone{display:flex;gap:10px;font-size:12px;white-space:nowrap}
.info{padding:4px 20px 16px;display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;overflow-wrap:anywhere}
.info small{display:block}
footer{padding:12px 20px;border-top:1px solid var(--line)}
.error{display:flex;justify-content:space-between;padding:14px 20px;border-top:1px solid var(--line)}
@container(max-width:850px){
.grid{grid-template-columns:1fr 1.7fr 18px;gap:7px 12px}
.grid .badge,.grid .zone{grid-row:2}
.grid .zone{justify-content:flex-end}
.grid .chev{grid-column:3;grid-row:1/3}
.labels{display:none}
.zone:before{content:'Cliff';color:var(--muted)}
.badge:before{content:'Wall';color:var(--muted)}
}
@container(max-width:560px){
header,.grid,.info,.error,footer{padding-left:12px;padding-right:12px}
.status{padding-left:12px}
.hero{padding:12px;margin:0 8px 10px}
h2{font-size:16px}.logo{width:20px}
.hero strong{font-size:17px}
button{padding:5px 10px}
.grid{grid-template-columns:105px 1fr 10px;gap:8px 6px}
.grid .zone{grid-column:2/4}
.grid .chev{grid-row:1}
.zone,.badge{gap:4px;font-size:11px}
.badge span{padding:2px 3px}
.hero .badge:before,.hero .zone:before,.badge:before,.zone:before{content:'';display:none}
.depth{gap:5px;font-size:12px;grid-template-columns:1fr auto}
}
`;
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 2,
});
const dollars = (n: number) => usd.format(n);
const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const ratio = (d: Depth) => (d.ratio === null ? "—" : d.ratio.toFixed(2) + "×");
function bar(d: Depth) {
  const total = d.bid + d.ask;
  const pct = total ? (100 * d.bid) / total : 0;
  const label =
    "Bid " + dollars(d.bid) + ", ask " + dollars(d.ask) + ", ratio " + ratio(d);
  return `<svg class="bar" viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label="${label}"><title>${label}</title>
 <rect width="100" height="10" fill="var(--line)"/>
 ${total ? `<rect width="${pct}" height="10" fill="var(--up)"/><rect x="${pct}" width="${100 - pct}" height="10" fill="var(--down)"/>` : ""}</svg>`;
}
function marker(side: Side, name: string) {
  const c = side.cliff;
  return c
    ? `<span class="${name}" title="${name} cliff ${Number(c.fromBps)}–${Number(c.toBps)} bps, drop ${dollars(c.drop)}">◆ ${Number(c.fromBps)}</span>`
    : `<span class="${name}">—</span>`;
}
function signals(m: Metrics) {
  return `<div class="badge" title="Bid and ask wall distances in bps"><span class="bid">↓ ${m.bid.wall.bps.toFixed(1)}</span><span class="ask">↑ ${m.ask.wall.bps.toFixed(1)}</span></div>
 <div class="zone">${marker(m.bid, "bid")}${marker(m.ask, "ask")}</div>`;
}
function info(m: Metrics, band: 1 | 2) {
  const d = m.depth[band];
  const sides = (["bid", "ask"] as const)
    .map((name) => {
      const { wall, cliff } = m[name];
      return `<div><b class="${name}">${name === "bid" ? "Bid" : "Ask"} ${dollars(d[name])}</b><small>Wall ${dollars(wall.usd)} at $${Number(wall.price)} · ${wall.bps.toFixed(3)} bps</small><small>${cliff ? `Cliff ${Number(cliff.fromBps)}–${Number(cliff.toBps)} bps · −${dollars(cliff.drop)}` : "No observed cliff"}</small></div>`;
    })
    .join("");
  return `<div class="info"><div>Mid $${Number(m.mid).toLocaleString("en-US", { maximumSignificantDigits: 10 })}<small>${d.covered ? "Band covered" : "Partial band coverage"}</small><small class="warn">${escape(m.risks.join(" · "))}</small></div>${sides}</div>`;
}

function chart(data: Snapshot, band: 1 | 2) {
  const m = data.aggregate;
  if (!m) return '<div class="error">No usable books. Retrying…</div>';
  const d = m.depth[band];
  const rows = data.results
    .map(({ venue, market, metrics }) => {
      const name = escape(
        (
          {
            gateio: "Gate.io",
            kucoin: "KuCoin",
            htx: "HTX",
            okx: "OKX",
          } as Record<string, string>
        )[venue] ?? venue[0].toUpperCase() + venue.slice(1),
      );
      if (!metrics)
        return `<div class="error">${name}<small>Book unavailable</small></div>`;
      const depth = metrics.depth[band];
      return `<details data-row="${name}"><summary class="grid"><div><b>${name}</b>${metrics.risks.length ? ' <span class="warn">⚠</span>' : ""}<br><small>${escape(market)}${venue === "hyperliquid" ? " perp" : ""}</small></div>
    <div class="depth">${bar(depth)}<b>${ratio(depth)}${depth.covered ? "" : "*"}</b></div>
    ${signals(metrics)}<span class="chev">›</span></summary>${info(metrics, band)}</details>`;
    })
    .join("");
  return `<div class="hero"><div class="between"><h3>${escape(data.symbol)}</h3><small>${band}% depth · <b>${ratio(d)}${d.covered ? "" : "*"}</b></small></div>
 <div class="between"><strong class="bid">${dollars(d.bid)}</strong><strong class="ask">${dollars(d.ask)}</strong></div>
 ${bar(d)}
 <div class="between"><small>Bid</small><small>Ask</small></div>
 <details data-row="aggregate"><summary class="between">${signals(m)}<span class="chev">›</span></summary>${info(m, band)}</details></div>
 <div class="grid labels"><span>Venue</span><span>Bid / ask · ${band}%</span><span>Wall · bps</span><span>Cliff · bps</span></div>
 ${rows}<footer>↓ Bid wall &nbsp; ↑ Ask wall &nbsp; ◆ Cliff start · bps from mid<br>USD and USDT at par · spot + perpetual · visible levels only. * Partial coverage. Select a row for details.</footer>`;
}

const mounted = new WeakMap<HTMLElement, WidgetHandle>();
function mount(
  target: HTMLElement | string,
  options: WidgetOptions = {},
): WidgetHandle {
  const host =
    typeof target === "string"
      ? document.querySelector<HTMLElement>(target)
      : target;
  if (!host) throw Error("Missing widget container");
  mounted.get(host)?.destroy();
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>${css}</style><section class="${options.theme === "dark" ? "dark" : ""}"><header><div class="pair"><svg class="logo" viewBox="0 0 24 24" aria-hidden="true"><path d="M1 4h6v6h5v9h5v-6h6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/></svg><h2>Liquidity cliffs</h2></div><div class="controls" role="group" aria-label="Depth band"><button aria-pressed="true">1%</button><button aria-pressed="false">2%</button></div></header>
 <div class="status" role="status">Loading books…</div><main></main></section>`;
  const status = root.querySelector<HTMLElement>(".status")!;
  const main = root.querySelector("main")!;
  const buttons = root.querySelectorAll("button");
  let band: 1 | 2 = 1;
  let last: Snapshot | undefined;
  let timer: number;
  let request: AbortController | undefined;
  let stopped = false;
  function render(data: Snapshot) {
    const expanded = new Set(
      Array.from(main.querySelectorAll("details[open]"), (e) =>
        e.getAttribute("data-row"),
      ),
    );
    const focus = root.activeElement
      ?.closest("details")
      ?.getAttribute("data-row");
    main.innerHTML = chart(data, band);
    main.querySelectorAll("details").forEach((e) => {
      const row = e.getAttribute("data-row");
      e.open = expanded.has(row);
      if (focus === row)
        e.querySelector("summary")?.focus({ preventScroll: true });
    });
  }
  buttons.forEach(
    (b, i) =>
      (b.onclick = () => {
        band = i ? 2 : 1;
        buttons.forEach((el) =>
          el.setAttribute("aria-pressed", String(el === b)),
        );
        if (last) render(last);
      }),
  );
  async function refresh() {
    if (stopped || request) return;
    clearTimeout(timer);
    request = new AbortController();
    const timeout = window.setTimeout(() => request?.abort(), 20000);
    try {
      const response = await fetch(options.feed ?? "/feed.json", {
        signal: request.signal,
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      if (!response.ok) throw Error();
      const data: Snapshot = await response.json();
      if (stopped) return;
      const count = data.results.filter((r) => r.metrics).length;
      const time = new Date(data.timestamp).toISOString().slice(11, 19);
      render(data);
      last = data;
      status.textContent = `${data.fixture ? "Fixture" : "Public L2"} · ${count}/${data.results.length} venues · ${time} UTC`;
    } catch {
      if (!stopped)
        status.textContent = last
          ? "Feed unavailable · showing stale data"
          : "Feed unavailable · retrying…";
    } finally {
      clearTimeout(timeout);
      request = undefined;
      if (!stopped)
        timer = window.setTimeout(
          refresh,
          Math.max(5000, options.intervalMs || 15000),
        );
    }
  }
  const handle = {
    refresh,
    destroy() {
      if (stopped) return;
      stopped = true;
      clearTimeout(timer);
      request?.abort();
      root.replaceChildren();
      mounted.delete(host);
    },
  };
  mounted.set(host, handle);
  void refresh();
  return handle;
}

window.MultiExchangeLiquidityCliffWidget = { mount };
if (!customElements.get("liquidity-cliff")) {
  customElements.define(
    "liquidity-cliff",
    class extends HTMLElement {
      connectedCallback() {
        mount(this, {
          feed: this.getAttribute("feed") ?? undefined,
          theme: this.getAttribute("theme") === "dark" ? "dark" : "light",
        });
      }
      disconnectedCallback() {
        mounted.get(this)?.destroy();
      }
    },
  );
}
