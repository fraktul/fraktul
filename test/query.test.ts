// fraktul query and fraktul show, on a map as data (docs: The CLI).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSite } from "../src/lib/build.ts";
import { mapJson, type MapJson } from "../src/lib/mapjson.ts";
import { loadModel } from "../src/lib/model.ts";
import { formatShow, resolve, search, show, wordsOf } from "../src/lib/query.ts";
import { tinyShop } from "./tiny.ts";

const model = loadModel(tinyShop("q"));
const MAP: MapJson = mapJson(await buildSite(model), model);
/** The shop with one more block, Payments, whose title says what the API's summary only mentions. */
function withPayments(): MapJson {
  const api = MAP.blocks.find((b) => b.id === "api")!;
  return { ...MAP, blocks: [...MAP.blocks, { ...api, id: "payments", key: "node:payments", title: "Payments", summary: "Asks the bank.", notes: [], link: "payments" }] };
}

test("query: words are lowercased and split, and words that only ask the question are dropped", () => {
  assert.deepEqual(wordsOf("How does the API work?"), ["api"]);
  assert.deepEqual(wordsOf("show me the tour"), ["show", "me", "the", "tour"], "kept when nothing else is left");
  assert.deepEqual(wordsOf("createOrder/save"), ["createorder", "save"]);
});

test("query: a title match beats a summary match", () => {
  const hits = search(withPayments(), "payments");
  assert.deepEqual(hits.slice(0, 2).map((h) => h.key), ["node:payments", "node:api"]);
  assert.ok(hits[0].score > hits[1].score);
  assert.equal(search(MAP, "how does the api work")[0].key, "node:api");
  // "refund" finds "Refunds", and "orders" finds "order".
  assert.equal(search(MAP, "refund")[0].key, "node:refunds");
  assert.ok(search(MAP, "orders", { kinds: ["tour"] }).some((h) => h.key === "tour:one-order"));
});

test("query: --kind keeps only those kinds, --limit cuts the list, and each hit says where it is", () => {
  const files = search(MAP, "orders", { kinds: ["file", "function"] });
  assert.ok(files.length >= 2);
  assert.ok(files.every((h) => h.type === "file" || h.type === "function"));
  assert.equal(search(MAP, "orders", { limit: 1 }).length, 1);
  const fn = search(MAP, "createOrder", { kinds: ["function"] })[0];
  assert.deepEqual({ ...fn, score: 0 }, {
    type: "function", key: "fn:q:src/api/orders.ts#createOrder", title: "createOrder()", summary: "Charges, then stores.", score: 0,
    block: "api", repo: "q", path: "src/api/orders.ts", line: 5, link: encodeURIComponent("fn:q:src/api/orders.ts#createOrder"), where: "src/api/orders.ts",
  });
  const block = search(MAP, "api", { kinds: ["block"] })[0];
  assert.deepEqual([block.where, block.block, block.link], ["Shop › API", "api", "api"]);
  const note = search(MAP, "declined card")[0];
  assert.deepEqual([note.type, note.key, note.block, note.where], ["note", "note:api-2", "api", "API"]);
  const step = search(MAP, "presses pay", { kinds: ["step"] })[0];
  assert.deepEqual([step.key, step.block, step.where, step.link], ["tour:one-order/1", "shop", "Follow one order", "?tour=one-order&step=1"]);
  assert.deepEqual(search(MAP, "zebra"), []);
});

test("show: every way to name a thing", () => {
  for (const [target, key] of [
    ["api", "node:api"], ["node:api", "node:api"],
    ["tour:one-order", "tour:one-order"], ["tour:one-order/1", "tour:one-order/1"], ["note:api-1", "note:api-1"],
    ["q:src/api/orders.ts#createOrder", "fn:q:src/api/orders.ts#createOrder"], ["src/api/orders.ts#createOrder", "fn:q:src/api/orders.ts#createOrder"],
    ["q:src/api/orders.ts", "file:q:src/api/orders.ts"], ["src/api/orders.ts", "file:q:src/api/orders.ts"], ["file:q:src/api/orders.ts", "file:q:src/api/orders.ts"],
  ]) assert.equal(resolve(MAP, target), key, target);
  for (const target of ["tour:one-order/2", "tour:nope", "note:nope", "src/api/orders.ts#nope", "src/nope.ts", "other:src/api/orders.ts"]) assert.equal(resolve(MAP, target), null, target);
});

test("show: a block with its trail, notes, children, code and tour stops", () => {
  const r = show(MAP, "api");
  assert.ok(!("error" in r) && r.type === "block");
  assert.deepEqual(r.where, [{ id: "shop", title: "Shop" }, { id: "api", title: "API" }]);
  assert.deepEqual(r.notes.map((n) => n.id), ["api-1", "api-2"]);
  assert.deepEqual(r.files, [{ key: "file:q:src/api/orders.ts", repo: "q", path: "src/api/orders.ts", lines: 13, doc: "Orders: create and look up." }]);
  assert.deepEqual(r.functions, [{ key: "fn:q:src/api/orders.ts#createOrder", name: "createOrder", path: "src/api/orders.ts", line: 5, end: 8, doc: "Charges, then stores." }]);
  assert.deepEqual(r.tours, [{ tour: "one-order", title: "Follow one order", step: 1, stepTitle: "The customer checks out" }]);
  const top = show(MAP, "shop");
  assert.ok(!("error" in top) && top.type === "block");
  assert.deepEqual(top.children, [{ id: "api", title: "API", summary: MAP.blocks[1].summary }, { id: "refunds", title: "Refunds", summary: "Gives the money back when an order is cancelled." }]);
});

test("show: a function with its callers, callees, notes, where it is on disk, and its lines", () => {
  const r = show(MAP, "src/api/orders.ts#createOrder");
  assert.ok(!("error" in r) && r.type === "function");
  assert.deepEqual(r.calls.map((c) => [c.name, c.line]), [["charge", 2], ["save", 10]]);
  assert.deepEqual(r.notes.map((n) => n.id), ["api-1"]);
  assert.deepEqual(r.blocks, [{ id: "api", title: "API" }]);
  assert.match(r.absolutePath!, /fraktul-shop-.*\/src\/api\/orders\.ts$/);
  const text = formatShow(r);
  assert.match(text, /^ {4}5 {2}export function createOrder\(cart: Cart\) \{$/m);
  assert.match(text, /^ {4}8 {2}\}$/m);
  const file = show(MAP, "src/api/pay.ts");
  assert.ok(!("error" in file) && file.type === "file");
  assert.deepEqual([file.where, file.blocks, file.functions.map((f) => f.name)], [[], [], ["charge"]]);
});

test("show: a tour, a stop and a note", () => {
  const t = show(MAP, "tour:one-order");
  assert.ok(!("error" in t) && t.type === "tour" && t.tour.steps.length === 1);
  const s = show(MAP, "tour:one-order/1");
  assert.ok(!("error" in s) && s.type === "step");
  assert.deepEqual([s.title, s.link, s.where], ["The customer checks out", "?tour=one-order&step=1", [{ id: "one-order", title: "Follow one order" }]]);
  const n = show(MAP, "note:api-2");
  assert.ok(!("error" in n) && n.type === "note");
  assert.deepEqual([n.block, n.link, n.note.kind], [{ id: "api", title: "API" }, "api", "question"]);
});

test("show: a miss suggests the closest things on the map", () => {
  const r = show(MAP, "refund");
  assert.ok("error" in r);
  assert.equal(r.error, "not_found");
  assert.equal(r.suggestions[0].key, "node:refunds");
  assert.ok(r.suggestions.length <= 5);
  assert.match(formatShow(r), /Did you mean:\n {2}node:refunds {2}Refunds/);
});
