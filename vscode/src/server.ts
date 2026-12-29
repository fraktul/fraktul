// Shows a built map to the panel. The map is a web page that needs an address of its own (its links, its vendor files), so it
// is served here: only to this computer, only under an address nobody can guess, and only the files of that one map. A page
// holds the source of every function it shows, so nothing else on the computer may stumble on it. The guess is the lock, not the
// name it is asked for by: with the project on another computer, VS Code passes the page on under a name of its own.
import { randomBytes } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize, sep } from "node:path";

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".webm": "audio/webm", ".wav": "audio/wav" };

export class MapServer {
  private server: Server | null = null;
  private readonly token = randomBytes(24).toString("base64url");
  private readonly hostPage: string;
  /** The folder of the map that is shown now. */
  folder = "";
  constructor(hostPage: string) { this.hostPage = hostPage; }

  /** The address of the page that holds the map. */
  async start(): Promise<string> {
    if (!this.server) {
      const server = createServer((req, res) => {
        const no = (code: number) => { res.writeHead(code).end(); };
        if (req.method !== "GET" && req.method !== "HEAD") return no(405);
        let path: string;
        try { path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname); } catch { return no(400); }
        const [, token, area, ...rest] = path.split("/");
        if (token !== this.token) return no(404);
        const file = area === "host.html" && !rest.length ? this.hostPage : area === "map" ? this.inside(rest.join("/") || "index.html") : null;
        if (!file || !existsSync(file) || !statSync(file).isFile()) return no(404);
        res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", "Content-Length": statSync(file).size, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
        if (req.method === "HEAD") return void res.end();
        createReadStream(file).on("error", () => res.destroy()).pipe(res);
      });
      await new Promise<void>((done, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", done); });
      this.server = server;
    }
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/${this.token}/host.html`;
  }
  stop(): void { this.server?.close(); this.server?.closeAllConnections(); this.server = null; }

  private inside(path: string): string | null {
    const at = normalize(join(this.folder, path));
    return this.folder && at.startsWith(this.folder + sep) && !path.includes("\0") ? at : null;
  }
}
