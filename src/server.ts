import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { snapshot, type SnapshotOptions } from "./index.js";

export function preview(options: SnapshotOptions) {
  const script = readFileSync(new URL("./widget.js", import.meta.url));
  let cached: ReturnType<typeof snapshot> | undefined;
  let expires = 0;
  function feed() {
    if (!cached || Date.now() >= expires) {
      expires = Infinity;
      cached = snapshot(options).finally(() => {
        expires = Date.now() + 5000;
      });
    }
    return cached;
  }
  return createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (req.method !== "GET") return res.writeHead(405).end();
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      switch (url.pathname) {
        case "/feed.json": {
          const body = JSON.stringify(await feed());
          return res
            .writeHead(200, { "Content-Type": "application/json" })
            .end(body);
        }
        case "/widget.js":
          return res
            .writeHead(200, { "Content-Type": "text/javascript" })
            .end(script);
        case "/":
        case "/embed": {
          const theme =
            url.searchParams.get("theme") === "dark" ? "dark" : "light";
          return res
            .writeHead(200, {
              "Content-Type": "text/html; charset=utf-8",
              "Content-Security-Policy":
                "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'",
            })
            .end(
              `<!doctype html><html lang="en"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Liquidity cliffs</title><style>body{margin:0}liquidity-cliff{display:block;margin:auto}</style><liquidity-cliff theme="${theme}"></liquidity-cliff><script src="/widget.js"></script></html>`,
            );
        }
        default:
          return res.writeHead(404).end();
      }
    } catch {
      return res.writeHead(503).end();
    }
  });
}

export function snippet(origin: string, theme: string) {
  const url = new URL(origin);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.origin !== origin.replace(/\/$/, "") ||
    !["dark", "light"].includes(theme)
  )
    throw Error("Use an HTTP(S) origin and light or dark");
  const base = url.origin;
  return `<script src="${base}/widget.js"></script>
<liquidity-cliff feed="${base}/feed.json" theme="${theme}"></liquidity-cliff>

<!-- Or use an iframe -->
<iframe title="Liquidity cliffs" src="${base}/embed?theme=${theme}" width="100%" height="980" style="border:0;max-width:1200px"></iframe>`;
}
