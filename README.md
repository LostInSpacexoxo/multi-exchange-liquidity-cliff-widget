# multi-exchange-liquidity-cliff-widget

Compare visible bids, asks, walls and gaps across ten order books. Use the plain JavaScript widget in a page, fetch a typed snapshot from Node, or run the CLI.

```sh
npm install multi-exchange-liquidity-cliff-widget
npx multi-exchange-liquidity-cliff-widget snapshot --fixture
npx multi-exchange-liquidity-cliff-widget serve --fixture
```

Open [the local preview](http://127.0.0.1:8787/) with Node.js 22.18 or newer. The npm commands target the registry release. To install from GitHub with the source build enabled, use the following command.

```sh
npm install github:LostInSpacexoxo/multi-exchange-liquidity-cliff-widget
```

> **Hyperliquid referral and 0.1% builder fee**
> With `--live`, the Hyperliquid SDK can set the **SIEBLY** referral and check builder approval. It may automatically request approval of a **0.1% builder fee** using a main wallet. Approved orders can incur that fee in addition to venue fees. An API wallet cannot grant approval. The SDK can also send a referral during cancellation. Public data and dry runs require no credentials and submit no signed actions.

## See the books

Omit `--fixture` for current public L2 snapshots. The symbol format is uppercase `BASE/USDT`. The server uses one symbol per process. Stop the fixture preview before starting another server on the same port.

```sh
npx multi-exchange-liquidity-cliff-widget snapshot --symbol ETH/USDT --json
npx multi-exchange-liquidity-cliff-widget serve --symbol SOL/USDT --port 8787
npx multi-exchange-liquidity-cliff-widget embed-snippet --origin http://127.0.0.1:8787 --theme dark
```

**Fixture output** from `npx multi-exchange-liquidity-cliff-widget snapshot --fixture` appears below. The prices and sizes are synthetic.

```text
BTC/USDT · fixture · USD depth
Venue         Bid 1%   Ask 1%   1% B/A   2% B/A   Walls bps ↓/↑    Cliff bps ↓/↑
gateio         97000    46000     2.11     1.67     25.00/45.00           30/50 asymmetric
kucoin         91000    52500     1.73     1.47     35.00/55.00           40/60
coinbase       87500    56500     1.55     1.36     45.00/65.00           50/70
hyperliquid    81500    63000     1.29     1.20     55.00/75.00           60/80
kraken         77500    67000     1.16     1.11     25.00/85.00           30/90
htx            71500    71000     1.01     1.00     35.00/45.00           40/50
binance        68000    77500     0.88     0.91     45.00/55.00           50/60
bybit          62000    81500     0.76     0.83     55.00/65.00           60/70
okx            58000    88000     0.66     0.75     25.00/75.00           30/80
bitget         52000    92000     0.57     0.67     35.00/85.00           40/90
aggregate     746000   695000     1.07     1.05     25.00/85.00           60/90
* Partial band · USD/USDT at par · Hyperliquid perpetual, others spot
```

## Embed without a framework

The loopback server exposes the preview at `/`, iframe page at `/embed`, browser bundle at `/widget.js` and public JSON at `/feed.json`. It accepts GET requests only. Concurrent readers share a snapshot, cached for five seconds after completion. The feed permits cross-origin reads. It has no trading endpoints. Never put exchange credentials in HTML, URLs or browser storage.

Use the custom element with a running preview.

```html
<script src="http://127.0.0.1:8787/widget.js"></script>
<liquidity-cliff feed="http://127.0.0.1:8787/feed.json" theme="dark"></liquidity-cliff>
```

For manual mounting, use a dedicated container. Call `widget.refresh()` to refresh on demand and `widget.destroy()` when removing it. The custom element handles removal automatically.

```html
<div id="book"></div>
<script src="http://127.0.0.1:8787/widget.js"></script>
<script>
  const widget = window.MultiExchangeLiquidityCliffWidget.mount("#book", {
    feed: "http://127.0.0.1:8787/feed.json",
    theme: "light",
    intervalMs: 15000
  })
</script>
```

For an iframe, use the same origin for the frame and feed.

```html
<iframe title="Liquidity cliffs" src="http://127.0.0.1:8787/embed?theme=dark"
        width="100%" height="980" style="border:0;max-width:1200px"></iframe>
```

The examples run on the reader's machine. For another site, serve the bundle, frame and public feed over HTTPS on a reachable origin, then replace the loopback URLs. The npm package includes `dist/widget.js`. Both themes adapt to container widths from 320 to 1200 px. The frame can scroll as rows expand.

Select **1%** or **2%** to change the band. Teal and rose show bid and ask shares of the combined visible depth. The multiple is bid USD divided by ask USD. Expand a venue or the aggregate for the mid, wall prices and cliff sizes. The widget polls every 15 seconds by default, with a five-second minimum. A refresh failure marks retained data stale.

## Typed ESM library

```js
import { snapshot, fetchBook, analyze } from "multi-exchange-liquidity-cliff-widget"

const report = await snapshot({ symbol: "ETH/USDT", fixture: true })
console.log(report.aggregate?.depth[0.5], report.results[0].metrics?.bid.wall)

// Public network request for one market
const book = await fetchBook("coinbase", "ETH/USDT")
console.log(analyze(book).depth[2])
```

The root entry exports `Book`, `Level`, `Metrics`, `Snapshot`, `Venue`, `Intent` and `Plan` types. A book contains `bids` and `asks` as arrays of numeric `[price, baseSize]` levels. Use `aggregate(books)` for a collection or `planOrder(book, intent)` for a pure calculation. The optional `snapshot({ load })` loader receives the venue and canonical symbol. Fixture mode skips all network calls.

### How to read the measurements

- **Depth** sums price times size within 50, 100 and 200 basis points of mid, including the boundary. An absent ask denominator gives a null ratio. One basis point is 0.01%.
- **Mid** is halfway between best bid and best ask. Aggregate mid is the arithmetic mean of successful venue mids. The aggregate combines equal prices on each side and measures absolute distances against that common mid. Its band totals can differ from sums of local bands.
- **Wall** is the largest visible USD level on each side across the entire response. A tie favors the nearer price. The API reports the unrounded distance as `abs(price - mid) / mid * 10000`. The display rounds badges.
- **Cliff** is the largest positive USD drop between neighboring 10 bp buckets out to 2%. The marker identifies the start of the lower-depth bucket. Only fully observed buckets qualify. A null cliff means no qualifying drop.
- **Coverage** depends on the furthest level received on each side. An asterisk marks a band that at least one included book does not reach on both sides. Truncated books can understate depth and hide cliffs. Coverage does not imply a synchronized or complete market view.
- **Risk flags** mark a thin book when either 1% side has less than $10,000 visible, and asymmetric walls when one is at least three times the other. These are fixed heuristics.
- **Failures** appear on the affected venue. Empty, crossed or malformed books are excluded. All venues failing produces a null aggregate and a nonzero snapshot exit status. The timestamp records when sampling started.

### Markets and SDKs

USD and USDT are treated at par. The aggregate includes the Hyperliquid perpetual alongside spot markets. Prices can diverge, and the total is not an executable quote. Symbols may be unavailable in some regions or on some venues.

This project uses the Siebly SDKs because they are easy to use. Typed request and response models expose venue-specific fields, and the clients handle signing and built-in order attribution. Their WebSocket clients also provide reconnect handling for streaming integrations. This widget polls REST snapshots.

| CLI venue | BTC/USDT mapping | npm | GitHub |
| --- | --- | --- | --- |
| gateio | BTC_USDT | [gateio-api](https://www.npmjs.com/package/gateio-api) | [Source](https://github.com/sieblyio/gateio-api) |
| kucoin | BTC-USDT | [kucoin-api](https://www.npmjs.com/package/kucoin-api) | [Source](https://github.com/sieblyio/kucoin-api) |
| coinbase | BTC-USD | [coinbase-api](https://www.npmjs.com/package/coinbase-api) | [Source](https://github.com/sieblyio/coinbase-api) |
| hyperliquid | BTC perpetual | [@siebly/hyperliquid-api](https://www.npmjs.com/package/@siebly/hyperliquid-api) | [Source](https://github.com/sieblyio/hyperliquid-api) |
| kraken | XBTUSD | [@siebly/kraken-api](https://www.npmjs.com/package/@siebly/kraken-api) | [Source](https://github.com/sieblyio/kraken-api) |
| htx | btcusdt | [@siebly/htx-api](https://www.npmjs.com/package/@siebly/htx-api) | [Source](https://github.com/sieblyio/htx-api) |
| binance | BTCUSDT | [binance](https://www.npmjs.com/package/binance) | [Source](https://github.com/sieblyio/binance) |
| bybit | BTCUSDT | [bybit-api](https://www.npmjs.com/package/bybit-api) | [Source](https://github.com/sieblyio/bybit-api) |
| okx | BTC-USDT | [okx-api](https://www.npmjs.com/package/okx-api) | [Source](https://github.com/sieblyio/okx-api) |
| bitget | BTCUSDT | [bitget-api](https://www.npmjs.com/package/bitget-api) | [Source](https://github.com/sieblyio/bitget-api) |

## Plan and cancel orders

Order actions default to dry runs. A buy uses the bid wall, a sell uses the ask wall. Inside moves one tick toward mid, outside moves one tick away. Supply the market's price tick and a size in base units as positive decimals. The planner checks tick alignment, rejects ticks above 1% of mid and rejects crossing prices. Orders use each SDK's post-only setting. Check the venue's current lot increments, price precision, minimums and account configuration. The CLI does not discover those rules. Hyperliquid trades the perpetual and can open a position.

```sh
npx multi-exchange-liquidity-cliff-widget plan-order --fixture --venue binance --symbol BTC/USDT --side buy --position inside --tick 0.01 --size 0.0002
```

**Fixture output** from that command follows.

```json
{
  "fixture": true,
  "live": false,
  "plan": {
    "venue": "binance",
    "symbol": "BTC/USDT",
    "side": "buy",
    "position": "inside",
    "tick": "0.01",
    "market": "BTCUSDT",
    "wall": 59730,
    "price": "59730.01",
    "size": "0.0002",
    "usd": "11.946002",
    "postOnly": true
  }
}
```

Remove `--fixture` for a plan using a fresh public book. **Adding `--live` submits a real action** with environment credentials. A live plan samples again and may differ from an earlier dry run. The CLI refuses `--live` with `--fixture`. It keeps SDK broker, referral and builder behavior intact.

For signed actions, replace `VENUE` with the uppercase CLI name in `VENUE_API_KEY` and `VENUE_API_SECRET`. Use credentials with only the permissions needed for trading and reading order status.

| Venue | Additional or alternative environment settings |
| --- | --- |
| KuCoin, OKX, Bitget | Also set `VENUE_API_PASSPHRASE` with the same venue prefix |
| HTX | Also set `HTX_ACCOUNT_ID` for the spot account |
| Coinbase | Use the CDP key name and PEM signing key in the two standard variables |
| Hyperliquid | Use only `HYPERLIQUID_PRIVATE_KEY`. Review the referral and fee notice above |

For an order ID returned by a live submission, preview cancellation first.

```sh
npx multi-exchange-liquidity-cliff-widget cancel-owned --venue binance --id "$ORDER_ID"
```

Append `--live` to send the cancellation. It requires exactly one open journal entry for the venue and ID, and the submitting credential fingerprint must match. There is no bulk cancellation.

**Hard caps** apply across venues in one local journal. The limits are $25 per order, $50 per rolling one-hour session, $100 per rolling 24 hours and three open or uncertain orders. Limits use gross price times size before fees. Cancellation never refunds the rolling budget. Other machines, OS accounts and orders placed elsewhere are outside these limits.

The CLI locks `~/.multi-exchange-liquidity-cliff-widget/` during live actions and writes `orders.json` before signing. An ambiguous submission, a fill outside the CLI or an unconfirmed cancellation can keep a slot reserved. There is no automatic fill reconciliation. After an interruption, check the venue and the journal before retrying. Only clear a stale lock after confirming no process holds it. Protect the journal as local ownership evidence.

## Development

Use Node.js 24.15 or later in the 24.x series with npm. Package verification also uses `tar`.

```sh
npm ci
npm run typecheck
npm run build
npm run lint
npm test
npm run verify:package
```

The offline suite uses synthetic books, loopback HTTP and intercepted SDK requests with temporary signing material. The package check inspects packed files and installs the tarball in a fresh directory to test the CLI, ESM exports and declarations.

The separate public network check requires explicit opt-in. It sends no orders and uses no keys.

```sh
RUN_LIVE_TESTS=1 npm run test:live
```

It prints a result for each venue and exits nonzero on any failure or missing opt-in. There is no telemetry or postinstall hook.

[MIT license](LICENSE)
