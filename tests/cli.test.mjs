import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

function run(...args) {
  const home = mkdtempSync(join(tmpdir(), "cliff-cli-"));
  try {
    return spawnSync(
      process.execPath,
      ["--import", "./tests/offline.mjs", "dist/cli.js", ...args],
      {
        env: { HOME: home },
        encoding: "utf8",
      },
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}
test("fixture snapshot and snippets", () => {
  const r = run("snapshot", "--fixture", "--json", "--symbol", "ETH/USDT");
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).aggregate.mid, 3000);
  assert.match(run("snapshot", "--fixture").stdout, /aggregate.*746000/);
  assert.match(
    run("embed-snippet", "--theme", "dark").stdout,
    /embed\?theme=dark/,
  );
});
test("plans default to dry, never allow a live fixture or arbitrary cancel", () => {
  const args = [
    "plan-order",
    "--fixture",
    "--venue",
    "binance",
    "--side",
    "buy",
    "--tick",
    "0.01",
    "--size",
    "0.0002",
  ];
  const dry = JSON.parse(run(...args).stdout);
  assert.equal(dry.live, false);
  assert.equal(dry.plan.price, "59730.01");
  assert.equal(dry.plan.usd, "11.946002");
  const live = run(...args, "--live");
  assert.equal(live.status, 1);
  assert.match(live.stderr, /SIEBLY referral.*0.1% builder fee/);
  assert.equal(
    run("cancel-owned", "--venue", "binance", "--id", "123").status,
    1,
  );
  assert.equal(run(...args, "--typo").status, 1);
});
test("live preflight refuses missing credentials before fetching", () => {
  const r = run(
    "plan-order",
    "--venue",
    "gateio",
    "--side",
    "buy",
    "--tick",
    "0.01",
    "--size",
    "0.0002",
    "--live",
  );
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Missing environment credentials/);
});
