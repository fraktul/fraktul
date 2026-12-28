// Journeys: a tour that says who it is for, what they see, and how it ends (docs: Tours, "A whole journey").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { buildSite } from "../src/lib/build.ts";
import { checkModel } from "../src/lib/check.ts";
import { waysOn } from "../src/lib/journeys.ts";
import { mapJson } from "../src/lib/mapjson.ts";
import { plain } from "../src/lib/mermaid.ts";
import { loadModel } from "../src/lib/model.ts";
import { formatShow, show } from "../src/lib/query.ts";
import { tinyShop } from "./tiny.ts";

const JOURNEY = `  - id: pay
    title: Pay by card
    summary: To the end, either way.
    for: A shopper
    goal: Get the order sent
    steps:
      - { id: ask, view: shop, title: Press pay, text: One button., screen: { title: Checkout, text: "Total: 10%", choices: [Pay] }, branches: [{ label: Refused, to: refused }] }
      - { id: paid, view: shop, title: The receipt, text: It is sent., ends: Order placed }
      - { id: refused, view: shop, title: The bank says no, text: Nothing is stored., screen: "Your card was refused.", branches: [{ label: Another card, to: ask }, { label: Look around, to: "tour:one-order" }], ends: Nothing is bought }
`;
/** The tiny shop with the journey added; `edit` changes its text. */
function shop(repo: string, edit = (s: string) => s) {
  const path = tinyShop(repo);
  writeFileSync(path, readFileSync(path, "utf8") + edit(JOURNEY));
  return loadModel(path);
}

test("a journey checks out, and an ending does not run on into the next step", () => {
  const m = shop("j1"), t = m.tours[1];
  assert.deepEqual(checkModel(m).errors, []);
  assert.deepEqual(waysOn(t, 0).map((w) => w.to), ["paid", "refused"]);
  assert.deepEqual(waysOn(t, 1), []);
  assert.deepEqual(waysOn(t, 2).map((w) => w.to), ["ask", "tour:one-order"], "an ending can still offer a way on, as a branch");
  assert.deepEqual(waysOn(m.tours[0], 0), []);
});

test("the check names a step nothing leads to, one that never ends, and a badly written field", () => {
  const errors = (repo: string, edit: (s: string) => string) => checkModel(shop(repo, edit)).errors.join("\n");
  assert.match(errors("j2", (s) => s.replace(", branches: [{ label: Refused, to: refused }]", "")), /tour pay step refused: nothing leads to it/);
  assert.match(errors("j3", (s) => s.replace('branches: [{ label: Another card, to: ask }, { label: Look around, to: "tour:one-order" }], ends: Nothing is bought', "next: refused")), /tour pay step refused: no way on from it reaches an end/);
  assert.match(errors("j4", (s) => s.replace("ends: Order placed", "ends: Order placed, next: ask")), /both ends and next/);
  assert.match(errors("j5", (s) => s.replace("ends: Order placed", "ends: true")), /ends must say how/);
  assert.match(errors("j6", (s) => s.replace("choices: [Pay]", "buttons: [Pay]")), /screen "buttons" is not one of/);
  assert.match(errors("j7", (s) => s.replace("for: A shopper", "for: [A shopper]")), /for must be text/);
});

test("the whole journey is one diagram: every step, side path and end, and another tour as one box", async () => {
  const site = await buildSite(shop("j8")), d = site.diagrams["journey:pay"], text = plain(d);
  assert.match(text, /who\(\["A shopper<br\/>.Get the order sent"\]\):::human/);
  for (const line of ["who --> s1", "s1 --> s2", 's1 -->|"Refused"| s3', "s2 --> e1", "s3 --> e2", 's3 -->|"Another card"| s1', 's3 -->|"Look around"| o1']) assert.ok(text.includes(line), `${line} in\n${text}`);
  assert.deepEqual(d.targets, { s1: "stop:ask", s2: "stop:paid", s3: "stop:refused", e1: "end:pay:Order placed", e2: "end:pay:Nothing is bought", o1: "stop:checkout" });
  assert.equal(site.diagrams["journey:one-order"], undefined, "a tour with one way through has no diagram of its own");
});

test("fraktul.json and fraktul show carry it; a map without journeys is still version 1", async () => {
  const m = shop("j9"), map = mapJson(await buildSite(m), m), t = map.tours[1];
  assert.equal(map.version, 2);
  assert.deepEqual([t.for, t.goal, t.steps[1].ends, t.steps[2].screen], ["A shopper", "Get the order sent", "Order placed", { text: "Your card was refused." }]);
  const said = formatShow(show(map, "tour:pay"));
  for (const s of ["For: A shopper. Goal: Get the order sent", 'Shows: Checkout: "Total: 10%"  [Pay]', "Or: Refused (goes to refused)", "Ends: Nothing is bought"]) assert.ok(said.includes(s), `${s} in\n${said}`);
  const old = loadModel(tinyShop("j10")), before = mapJson(await buildSite(old), old);
  assert.equal(before.version, 1);
  assert.ok(!("ends" in before.tours[0].steps[0]) && !("for" in before.tours[0]));
});
