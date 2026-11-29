// Serves the e2e build the way the static host does: /docs finds docs.html, /x/ finds x/index.html, and a missing
// page gets 404.html. Only for the e2e tests; nothing here ships.
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const [root = "e2e-dist", port = "8099"] = process.argv.slice(2);
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp",
  ".woff2": "font/woff2", ".mp3": "audio/mpeg", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml",
};

function find(path: string): string | null {
  const base = join(root, normalize(decodeURIComponent(path)).replace(/^(\.\.[/\\])+/, ""));
  for (const p of [base, `${base}.html`, join(base, "index.html")]) if (existsSync(p) && statSync(p).isFile()) return p;
  return null;
}

createServer((req, res) => {
  const path = new URL(req.url ?? "/", "http://x").pathname;
  const file = find(path);
  const status = file ? 200 : 404;
  const out = file ?? find("/404.html");
  res.writeHead(status, { "content-type": TYPES[extname(out ?? "")] ?? "application/octet-stream" });
  if (out) createReadStream(out).pipe(res); else res.end("not found");
}).listen(Number(port), () => console.log(`e2e: serving ${root} on http://localhost:${port}`));
