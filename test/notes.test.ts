// Notes on blocks: what the code will not tell a reader (docs: The model file, "Notes").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { buildSite } from "../src/lib/build.ts";
import { checkModel } from "../src/lib/check.ts";
import { loadModel } from "../src/lib/model.ts";
import { tinyShop } from "./tiny.ts";

test("check: a note needs a known kind and text, a plain id used once, and anchors that exist", () => {
  const path = tinyShop("notes_check");
  const model = readFileSync(path, "utf8").replace("    status: planned\n", `    status: planned
    notes:
      - { kind: warning, text: Not a kind. }
      - { kind: todo }
      - { kind: todo, text: Same id as one on the API., id: api-1 }
      - { kind: todo, text: Bad id., id: "../x" }
      - { kind: decision, text: Points at code that moved., anchors: [src/api/gone.ts, "src/api/orders.ts#renamed"] }
      - { kind: scope, text: Fine., anchors: ["src/api/pay.ts#charge"] }
`);
  writeFileSync(path, model);
  const r = checkModel(loadModel(path));
  assert.deepEqual(r.errors, [
    'node refunds: note refunds-1: kind "warning" is not one of gotcha, decision, question, todo, scope',
    "node refunds: note refunds-2: no text",
    "node refunds: note ../x: a note id must use only letters, digits, - and _, starting with a letter or digit",
    "node refunds: note refunds-5: file src/api/gone.ts is not in the repo (moved, renamed, deleted, or not tracked by git)",
    "node refunds: note refunds-5: function renamed() is not in src/api/orders.ts (renamed or removed?)",
    "parts/api.yaml: node api: note api-1: note id used twice (also on node refunds)",
  ]);
  assert.equal(r.stats.notes, 8);
});

test("check: a broken note anchor in an included file names that file; note anchors count as mentioned", () => {
  const path = tinyShop("notes_part");
  const part = path.replace(/model\.yaml$/, "parts/api.yaml");
  writeFileSync(part, readFileSync(part, "utf8").replace("orders.ts#createOrder\"]\n      - kind", "orders.ts#gone\"]\n      - kind").replace("keep the cart?\n", "keep the cart?\n        anchors: [src/api/pay.ts]\n"));
  writeFileSync(path, readFileSync(path, "utf8").replace("tours:", 'coverage: [{ repo: notes_part, include: ["src/**"] }]\ntours:'));
  const r = checkModel(loadModel(path));
  assert.deepEqual(r.errors, ["parts/api.yaml: node api: note api-1: function gone() is not in src/api/orders.ts (renamed or removed?)"]);
  assert.deepEqual(r.unmentioned.files, [], "pay.ts is named only by a note, and that counts");
});

test("build: each block carries its notes with ids and anchor links, and the files notes point at are read", async () => {
  const path = tinyShop("notes_build");
  writeFileSync(path, readFileSync(path, "utf8").replace("    status: planned\n", `    status: planned
    notes:
      - { id: refund-window, kind: decision, text: Refunds are only possible for 30 days., anchors: ["src/api/pay.ts#charge", src/api/missing.ts] }
`));
  const site = await buildSite(loadModel(path));
  assert.deepEqual(site.nodes.api.notes, [
    { id: "api-1", kind: "gotcha", text: "The card is charged before the order row is written.", anchors: [{ key: "fn:notes_build:src/api/orders.ts#createOrder", label: "src/api/orders.ts → createOrder()" }] },
    { id: "api-2", kind: "question", text: "Should a declined card keep the cart?", anchors: [] },
  ]);
  assert.deepEqual(site.nodes.refunds.notes[0].anchors, [
    { key: "fn:notes_build:src/api/pay.ts#charge", label: "src/api/pay.ts → charge()" },
    { key: "file:notes_build:src/api/missing.ts", label: "src/api/missing.ts", missing: true },
  ]);
  assert.ok(site.fns["fn:notes_build:src/api/pay.ts#charge"], "a file only a note names is read like an anchored one");
});

test("build: a block's repo is the one its code is in, else the one it names, else that of the block above it", async () => {
  const path = tinyShop("repo_a", { "other/x.ts": "export function x() {}\n" });
  writeFileSync(path, readFileSync(path, "utf8")
    .replace("  repo_a: { path: \".\", title: shop }", "  repo_a: { path: \".\", title: shop }\n  repo_b: { path: \"other\" }")
    .replace("--> api --> refunds", "--> api --> refunds --> mixed --> named")
    .replace("tours:", `  mixed: { title: Mixed, anchors: { files: [src/api/pay.ts, "repo_b:x.ts"] } }
  named: { title: Named, anchors: { repo: repo_b }, diagram: "flowchart LR\\n  inner" }
  inner: { title: Inner }
tours:`));
  const site = await buildSite(loadModel(path));
  const repos = Object.fromEntries(Object.values(site.nodes).map((n) => [n.id, n.repo]));
  assert.deepEqual(repos, { shop: null, refunds: null, api: "repo_a", mixed: null, named: "repo_b", inner: "repo_b" });
});
