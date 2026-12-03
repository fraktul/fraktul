// fraktul.json: the map as data (docs: Publishing, "The map as data").
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildSite } from "../src/lib/build.ts";
import { mapJson, type MapJson } from "../src/lib/mapjson.ts";
import { loadModel } from "../src/lib/model.ts";
import { tinyShop } from "./tiny.ts";

// The example in the docs, which Frontdesk's tests are built on: every field, with a value of the right type.
const EXAMPLE = {
  format: "fraktul-map", version: 1, fraktul: "0.1.0", built: "2026-12-02T22:10:00.000Z", public: false,
  title: "Demo shop", brand: "Shop", root: "shop", commit: null,
  repos: { main: { title: "shop", present: true, root: "/tmp/demo/shop", remote: null, host: null } },
  blocks: [
    { id: "api", key: "node:api", title: "API", kind: "service", status: "built", summary: "Takes orders.", repo: "main",
      source: "parts/api.yaml", trail: ["shop", "api"], parents: ["shop"], children: [], diagram: null,
      files: ["file:main:src/api/orders.ts"], functions: ["fn:main:src/api/orders.ts#createOrder"],
      data: [], docs: [], adrs: [], missing: [], notes: ["api-1", "api-2"], tours: [{ tour: "one-order", step: 1 }], link: "api" },
  ],
  notes: [{ id: "api-1", block: "api", kind: "gotcha", text: "The card is charged first.", anchors: ["fn:main:src/api/orders.ts#createOrder"], link: "api" }],
  files: [{ key: "file:main:src/api/orders.ts", repo: "main", path: "src/api/orders.ts", lang: "ts", lines: 40, doc: "Orders.", exists: true,
    functions: ["fn:main:src/api/orders.ts#createOrder"], imports: [], importedBy: [], blocks: ["api"], url: null, link: "file%3Amain%3Asrc%2Fapi%2Forders.ts" }],
  functions: [{ key: "fn:main:src/api/orders.ts#createOrder", file: "file:main:src/api/orders.ts", repo: "main", path: "src/api/orders.ts", name: "createOrder",
    line: 12, end: 30, doc: "Charges, then stores.", params: "cart: Cart", exported: true, calls: [], calledBy: [], blocks: ["api"], url: null,
    link: "fn%3Amain%3Asrc%2Fapi%2Forders.ts%23createOrder", code: "export function createOrder() {}" }],
  tours: [{ id: "one-order", title: "Follow one order", summary: "From the cart to the receipt.", section: "Start here", source: "model.yaml", narrated: true,
    seconds: 12.4, link: "?tour=one-order&step=1",
    steps: [{ id: "checkout", n: 1, view: "shop", focus: ["web", "api"], title: "The customer checks out", text: "The web app sends the cart to the API.",
      say: "Everything starts when the customer presses pay.", audio: { file: "voice/one-order/checkout.mp3", duration: 12.4 }, next: null, branches: [], link: "?tour=one-order&step=1" }] }],
};

/** `actual` has the example's fields, no others, each of the same type (null stands for "this type or null"). */
function sameShape(actual: unknown, example: unknown, at = "map") {
  if (example === null || actual === null) return;
  assert.equal(Array.isArray(actual), Array.isArray(example), `${at}: array or not`);
  if (Array.isArray(example)) { if (example.length && (actual as unknown[]).length) for (const a of actual as unknown[]) sameShape(a, example[0], `${at}[]`); return; }
  assert.equal(typeof actual, typeof example, `${at}: type`);
  if (typeof example !== "object") return;
  const keys = (o: object) => Object.keys(o).sort();
  // repos and the steps' focus are keyed by the map's own names; their values have the example's shape.
  if (at === "map.repos") { for (const r of Object.values(actual as object)) sameShape(r, (example as any).main, `${at}.*`); return; }
  assert.deepEqual(keys(actual as object), keys(example as object), `${at}: fields`);
  for (const k of keys(example as object)) sameShape((actual as any)[k], (example as any)[k], `${at}.${k}`);
}

/** The shop, built, with narration for its one step. */
async function shop(repo: string, env: Record<string, string> = {}): Promise<MapJson> {
  const path = tinyShop(repo);
  const voice = join(dirname(path), ".fraktul/voice/voice.json");
  mkdirSync(dirname(voice), { recursive: true });
  writeFileSync(voice, JSON.stringify({ tours: { "one-order": { voice: "x", model: "y", steps: { checkout: { file: "voice/one-order/checkout.mp3", duration: 12.4, cues: [], captions: [] } } } } }));
  const before = { ...process.env };
  Object.assign(process.env, env);
  try { const model = loadModel(path); return mapJson(await buildSite(model), model); } finally { for (const k of Object.keys(env)) if (!(k in before)) delete process.env[k]; }
}

test("fraktul.json has every field of the format, with the right types", async () => {
  const map = await shop("json_shape");
  sameShape(map, EXAMPLE);
  assert.equal(map.format, "fraktul-map");
  assert.equal(map.version, 1);
  assert.match(map.fraktul, /^\d+\.\d+\.\d+/);
  assert.ok(!Number.isNaN(Date.parse(map.built)));
  const { root, ...repo } = map.repos.json_shape;
  assert.deepEqual(repo, { title: "shop", present: true, remote: null, host: null });
  assert.match(root!, /^\/.*fraktul-shop-/, "the repo's folder, absolute");
});

test("fraktul.json: blocks in breadth-first order with their trail, code, notes and tour stops", async () => {
  const map = await shop("json_blocks");
  assert.deepEqual(map.blocks.map((b) => b.id), ["shop", "api", "refunds"]);
  const [shopB, api, refunds] = map.blocks;
  assert.deepEqual([shopB.trail, api.trail, refunds.trail], [["shop"], ["shop", "api"], ["shop", "refunds"]]);
  assert.deepEqual(shopB.children, ["api", "refunds"]);
  assert.equal(shopB.diagram, 'flowchart LR\n  web["Web app"] --> api --> refunds');
  assert.deepEqual([api.source, api.parents, api.repo, refunds.repo], ["parts/api.yaml", ["shop"], "json_blocks", null]);
  assert.deepEqual(api.files, ["file:json_blocks:src/api/orders.ts"]);
  assert.deepEqual(api.functions, ["fn:json_blocks:src/api/orders.ts#createOrder"]);
  assert.deepEqual(api.notes, ["api-1", "api-2"]);
  // The step's view is shop, and its focus names api; refunds is on screen but not named.
  assert.deepEqual([shopB.tours, api.tours, refunds.tours], [[{ tour: "one-order", step: 1 }], [{ tour: "one-order", step: 1 }], []]);
  assert.deepEqual(map.notes[0], { id: "api-1", block: "api", kind: "gotcha", text: "The card is charged before the order row is written.", anchors: ["fn:json_blocks:src/api/orders.ts#createOrder"], link: "api" });
  const orders = map.files.find((f) => f.path === "src/api/orders.ts")!;
  assert.deepEqual([orders.doc, orders.lang, orders.functions, orders.imports, orders.blocks], ["Orders: create and look up.", "ts", ["fn:json_blocks:src/api/orders.ts#createOrder", "fn:json_blocks:src/api/orders.ts#save"], ["file:json_blocks:src/api/pay.ts"], ["api"]]);
  assert.deepEqual(map.files.find((f) => f.path === "src/api/pay.ts")!.blocks, [], "a file reached only through imports belongs to no block");
  const fns = Object.fromEntries(map.functions.map((f) => [f.name, f]));
  assert.deepEqual([fns.createOrder.line, fns.createOrder.end, fns.createOrder.doc, fns.createOrder.blocks], [5, 8, "Charges, then stores.", ["api"]]);
  assert.deepEqual(fns.save.blocks, ["api"], "a function in a file a block names belongs to that block");
  assert.deepEqual(fns.createOrder.calls, ["fn:json_blocks:src/api/pay.ts#charge", "fn:json_blocks:src/api/orders.ts#save"]);
  assert.match(fns.createOrder.code!, /^export function createOrder\(cart: Cart\) \{\n {2}charge\(cart\);/);
});

test("fraktul.json: links follow the address grammar, and a tour carries its narration as plain text", async () => {
  const map = await shop("json_links");
  assert.deepEqual(map.blocks.map((b) => b.link), ["shop", "api", "refunds"]);
  assert.equal(map.files[0].link, encodeURIComponent(map.files[0].key));
  assert.equal(map.functions[0].link, encodeURIComponent(map.functions[0].key));
  assert.equal(map.notes[1].link, "api");
  const [tour] = map.tours;
  assert.deepEqual({ ...tour, steps: undefined }, { id: "one-order", title: "Follow one order", summary: "From the cart to the receipt.", section: "Start here", source: "model.yaml", narrated: true, seconds: 12.4, link: "?tour=one-order&step=1", steps: undefined });
  assert.deepEqual(tour.steps[0], {
    id: "checkout", n: 1, view: "shop", focus: ["web", "api"], title: "The customer checks out", text: "The web app sends the cart to the API.",
    say: "Everything starts when the customer presses pay. The web app sends the cart to the API.",
    audio: { file: "voice/one-order/checkout.mp3", duration: 12.4 }, next: null, branches: [], link: "?tour=one-order&step=1",
  });
});

test("fraktul.json: a block id with _ links with -", async () => {
  const path = tinyShop("json_ids");
  writeFileSync(path, readFileSync(path, "utf8").replace("--> refunds", "--> refunds --> gift_cards").replace("tours:", "  gift_cards: { title: Gift cards }\ntours:"));
  const model = loadModel(path);
  const map = mapJson(await buildSite(model), model);
  assert.equal(map.blocks.find((b) => b.id === "gift_cards")!.link, "gift-cards");
});

test("fraktul.json: a public build has no source, no source links and no folders", async () => {
  const map = await shop("json_public", { FRAKTUL_PUBLIC: "1" });
  assert.equal(map.public, true);
  assert.ok(map.functions.length);
  for (const f of map.functions) { assert.ok(!("code" in f), f.key); assert.equal(f.url, null); }
  for (const f of map.files) assert.equal(f.url, null);
  for (const r of Object.values(map.repos)) { assert.ok(!("root" in r)); assert.equal(r.remote, null); assert.equal(r.host, null); }
  assert.ok(map.tours[0].steps[0].say, "narration text stays: the page already carries it");
});
