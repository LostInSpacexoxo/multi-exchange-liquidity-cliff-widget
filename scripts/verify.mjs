import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const dir = mkdtempSync(join(tmpdir(), "cliff-pack-"));
const name = JSON.parse(readFileSync("package.json")).name;
function run(cmd, args, cwd = dir) {
  return execFileSync(cmd, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, npm_config_cache: join(dir, "cache") },
    stdio: ["ignore", "pipe", "inherit"],
  });
}
try {
  const [pack] = JSON.parse(
    run(
      "npm",
      ["pack", "--ignore-scripts", "--json", "--pack-destination", dir],
      process.cwd(),
    ),
  );
  const tarball = join(dir, pack.filename);
  const files = run("tar", ["-tzf", tarball]).trim().split("\n");
  const allowed =
    /^package\/(?:package\.json|LICENSE|README\.md|dist\/(?:index|analysis|books|plan|trading|journal|server|cli|widget)\.(?:js|d\.ts))$/;
  const forbidden = [
    /\/workspace|\/home\/box|[A-Z]:\\Users\\|file:\/\//i,
    /-----BEGIN [^-]*PRIVATE KEY-----|_authToken\s*=|(?:gh[pousr]|npm)_[A-Za-z0-9]{28,}|AKIA[A-Z0-9]{16}/i,
    /(?:api[_-]?(?:secret|key)|private[_-]?key|passphrase|password|token)\s*["']?\s*[:=]\s*["'][^"'\n]{4,}["']/i,
    /(?:api[_-]?(?:secret|key)|private[_-]?key|passphrase|password|token)\s*=\s*[A-Za-z0-9+/_-]{16,}/i,
    /https?:\/\/[^/\s]+:[^/\s]+@|Bearer\s+[A-Za-z0-9._-]{20,}/i,
    /(?:from\s+|import\()["'](?:node:test|nock|jsdom)["']/,
  ];
  assert.ok(files.includes("package/LICENSE"));
  assert.ok(files.includes("package/README.md"));
  for (const file of files) {
    assert.ok(allowed.test(file), "Unexpected tar member " + file);
    const contents = run("tar", ["-xOzf", tarball, file]);
    if (file === "package/dist/widget.js") {
      assert.match(contents, /MultiExchangeLiquidityCliffWidget/);
      assert.doesNotMatch(
        contents,
        /API_SECRET|PRIVATE_KEY|submitOrder|node:crypto/,
      );
    }
    assert.ok(
      !forbidden.some((re) => re.test(contents)),
      "Disallowed content in " + file,
    );
  }
  console.log("Inspected " + files.length + " packed files");
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  run("npm", [
    "install",
    "--ignore-scripts",
    "--no-fund",
    "--no-audit",
    tarball,
  ]);
  const cli = join(dir, "node_modules", ".bin", name);
  assert.match(run(cli, ["--help"]), /cancel-owned/);
  assert.equal(
    JSON.parse(run(cli, ["snapshot", "--fixture", "--json"])).results.length,
    10,
  );
  const example = `import {snapshot, planOrder, fixtureBook} from '${name}';
 const result = await snapshot({fixture:true});
 if (!result.aggregate || result.results.length !== 10) throw Error();
 const price = planOrder(fixtureBook('binance','BTC/USDT'),{venue:'binance',symbol:'BTC/USDT',side:'buy',tick:'0.01',size:'0.0002',position:'inside'}).price;
 if(price !== '59730.01') throw Error();`;
  run(process.execPath, ["--input-type=module", "-e", example]);
  writeFileSync(
    join(dir, "consumer.ts"),
    example +
      `
 import type {Metrics, Venue} from '${name}';
 import type {WidgetHandle} from '${name}/widget.js';
 const a: Metrics = result.aggregate;
 const venue: Venue = result.results[0].venue;
 const widget: WidgetHandle = window.MultiExchangeLiquidityCliffWidget.mount('#book');
 // @ts-expect-error Unknown venues must be rejected.
 const bad: Venue = 'unknown';`,
  );
  run(resolve("node_modules/.bin/tsc"), [
    "--strict",
    "--noEmit",
    "--module",
    "NodeNext",
    "--target",
    "ES2022",
    "consumer.ts",
  ]);
  console.log("Clean install, CLI help and fixture, ESM and TypeScript passed");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
