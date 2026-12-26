# Liquidity cliff widget v0.1.0

## Goal
Deliver a typed Node ESM library, CLI, and framework-free browser widget for comparing visible L2 liquidity across ten Siebly SDKs.

## Decisions
- Use public SDK snapshots in Node and serve a keyless, read-only JSON feed for browsers. Include a deterministic fixture mode. Isolate venue failures and show partial coverage.
- Normalize spot USD and stablecoin quotes at par, label substitutions and Hyperliquid perpetual exposure. Aggregate visible levels relative to a common mid. Document depth coverage, wall, cliff and risk rules.
- Keep trading in the CLI. Plan passive limits by tick near same-side walls. Require explicit live intent, environment credentials, SDK defaults for attribution, hard limits, and a locked local ownership journal. Fail closed on ambiguous submissions. Never execute real trades in development.

## Acceptance criteria
- All ten venues feed the same 0.5%, 1%, 2% depth, wall-distance, cliff and risk calculations.
- Script, custom element and iframe embeds support 320–1200px, light/dark, interactive 1% and 2% bars and visible errors.
- Snapshot, preview, snippets, order planning and owned cancellation ship with types, MIT license, usage, fee disclosures and reproducible examples.

## Test plan
Exercise calculations, malformed books, fixtures, isolated failures, embeds, CLI, risk and journal behavior offline. Inspect actual SDK order serialization and attribution with local mocks. Check the live-test refusal without opt-in. Run typecheck, build, lint, offline tests and a clean tarball installation with CLI, import and declaration checks. Do not contact production exchanges.

## Implementation details
Use a caller-supplied tick and size, reject misalignment or crossing, and enforce $25 per order, $50 rolling hour, $100 rolling day and three open or uncertain orders per local journal. Require matching credentials for cancellation. Price bands use a mean venue mid for aggregate metrics and flag incomplete reach. Spot snapshots use USDT except USD on Coinbase and Kraken. Hyperliquid uses the native perpetual market.
