// The parts with no VS Code in them: which code a thing on the map stands for, and back; and who may reach the page.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { CodeMap, isModel, titleOf } from "../dist/map.js";
import { MapServer } from "../dist/server.js";

const root = mkdtempSync(join(tmpdir(), "fraktul-vscode-")), shop = join(root, "shop"), bank = join(root, "bank");
for (const d of [join(shop, "src"), join(bank, "src"), join(root, "out", "vendor")]) mkdirSync(d, { recursive: true });
after(() => rmSync(root, { recursive: true, force: true }));
const file = (repo, path) => ({ key: `file:${repo}:${path}`, repo, path, exists: true, blocks: [], functions: [] });
const fn = (repo, path, name, line, end) => ({ key: `fn:${repo}:${path}#${name}`, file: `file:${repo}:${path}`, repo, path, name, line, end });
const map = new CodeMap({
  title: "Shop", root: "shop", repos: { main: { title: "shop", root: shop }, bank: { title: "bank", root: bank }, far: { title: "far" } },
  blocks: [{ id: "pay", title: "Pay", diagram: "flowchart LR\n  a --> b\n  %% @link b src/pay.ts#charge\n  %% @link c bank:src/card.ts", files: ["file:main:src/cart.ts", "file:bank:src/card.ts"], functions: ["fn:main:src/pay.ts#charge"] }, { id: "empty", title: "Empty", diagram: null, files: [], functions: [] }],
  files: [file("main", "src/pay.ts"), file("main", "src/cart.ts"), file("bank", "src/card.ts"), file("far", "x.ts")],
  functions: [fn("main", "src/pay.ts", "charge", 10, 40), fn("main", "src/pay.ts", "retry", 20, 25)],
  tours: [{ id: "t", title: "T", steps: [{ id: "linked", view: "pay", focus: ["a", "b"] }, { id: "other-repo", view: "pay", focus: ["c"] }, { id: "plain", view: "pay", focus: ["a"] }, { id: "none", view: "empty" }] }],
});

test("a function opens at its lines, a file at its top, in whichever repo it is; a block and a repo that isn't here open nothing", () => {
  assert.deepEqual(map.placeOf("fn:main:src/pay.ts#charge"), { path: join(shop, "src/pay.ts"), line: 10, end: 40 });
  assert.deepEqual(map.placeOf("file:bank:src/card.ts"), { path: join(bank, "src/card.ts"), line: 1 });
  assert.equal(map.placeOf("node:pay"), null);
  assert.equal(map.placeOf("file:far:x.ts"), null);
});

test("a tour stop opens the first box it lights up that is linked to code, else its block's first file", () => {
  assert.equal(map.placeOfStep("t", "linked").line, 10);
  assert.equal(map.placeOfStep("t", "other-repo").path, join(bank, "src/card.ts"));
  assert.equal(map.placeOfStep("t", "plain").path, join(shop, "src/cart.ts"));
  assert.equal(map.placeOfStep("t", "none"), null);
});

test("a line belongs to the smallest function around it, else to its file; a file that isn't on the map to nothing", () => {
  assert.equal(map.keyAt(join(shop, "src/pay.ts"), 22), "fn:main:src/pay.ts#retry");
  assert.equal(map.keyAt(join(shop, "src/pay.ts"), 12), "fn:main:src/pay.ts#charge");
  assert.equal(map.keyAt(join(shop, "src/pay.ts"), 3), "file:main:src/pay.ts");
  assert.equal(map.keyAt(join(shop, "src/other.ts"), 1), null);
  assert.equal(map.keyAt(join(root, "elsewhere.ts"), 1), null);
});

test("a model is told from other YAML", () => {
  assert.ok(isModel("version: 1\ntitle: \"Shop\"\nroot: a\nrepos:\n  m: {}\nnodes:\n  a: {}\n"));
  assert.ok(!isModel("root: a\nnodes: 3\n"));
  assert.equal(titleOf('title: "Shop map"\n'), "Shop map");
});

test("the page is served only under its own address, only from the map's folder", async () => {
  writeFileSync(join(root, "host.html"), "host"); writeFileSync(join(root, "out/index.html"), "map"); writeFileSync(join(root, "secret.txt"), "secret");
  const s = new MapServer(join(root, "host.html"));
  s.folder = join(root, "out");
  const at = new URL(await s.start()), base = at.href.replace("host.html", "");
  const get = (path, host = at.host) => new Promise((done, fail) => request({ host: "127.0.0.1", port: at.port, path, headers: { host } }, (r) => { let b = ""; r.on("data", (d) => (b += d)); r.on("end", () => done([r.statusCode, b])); }).on("error", fail).end());
  const here = new URL(base).pathname;
  assert.deepEqual(await get(`${here}host.html`), [200, "host"]);
  assert.deepEqual(await get(`${here}map/index.html`), [200, "map"]);
  for (const p of ["/", "/guess/host.html", `${here}map/../../secret.txt`, `${here}map/%2e%2e%2fsecret.txt`, `${here}map/..%2f..%2fsecret.txt`, `${here}map/vendor`, `${here}secret.txt`]) assert.equal((await get(p))[0], 404, p);
  s.stop();
});
