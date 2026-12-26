if (process.env.RUN_LIVE_TESTS !== "1") {
  console.error("Set RUN_LIVE_TESTS=1 to request all ten public books.");
  process.exit(1);
}
const { snapshot } = await import("../dist/index.js");
const { results } = await snapshot();
for (const { venue, market, metrics, error } of results) {
  console.log(
    venue,
    market,
    metrics ? "PASS mid " + metrics.mid : "FAIL " + error,
  );
  if (!metrics) process.exitCode = 1;
}
