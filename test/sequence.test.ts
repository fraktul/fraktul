import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import mermaid from "mermaid";
import { buildSite, trails } from "../src/lib/build.ts";
import { checkModel, modelDepth } from "../src/lib/check.ts";
import { search } from "../src/lib/query.ts";
import { mapJson } from "../src/lib/mapjson.ts";
import { levels, parseSequence, plain } from "../src/lib/mermaid.ts";
import { loadModel } from "../src/lib/model.ts";

const burger = "example/cheeseburger.yaml";
const model = () => loadModel(burger);

test("the documented exchanges render at phone width, with the right request after an insertion", async () => {
  const docs = readFileSync("content/docs/07-diagrams.md", "utf8");
  assert.ok(docs.includes(readFileSync(burger, "utf8")));
  mermaid.initialize({ theme: "base", themeVariables: { fontSize: "14px" },
    sequence: { width: 68, actorMargin: 17, diagramMarginX: 5, height: 52, mirrorActors: false, useMaxWidth: false } });
  for (const [file, id, count] of [[burger, "burger", 4], ["example/shop/model.yaml", "checkout", 6]] as const) {
    const m = loadModel(file);
    assert.ok(docs.includes(m.nodes[id].sequence!.trim().replaceAll("\n", "\n      ")));
    assert.deepEqual(checkModel(m).errors, []);
    const site = await buildSite(m);
    const seq = site.diagrams["node:" + id].sequence!;
    const { svg } = await mermaid.render("seq", seq.source);
    assert.equal(svg.match(/class="message"/g)?.length, count);
    assert.equal(svg.match(/class="actor-top"/g)?.length, 3);
    assert.ok(Number(svg.match(/viewBox="[^"]+ (\d+) \d+"/)![1]) <= 344);
    assert.deepEqual(seq.actors, id === "burger" ? ["light", "put"] : []);
    if (id === "burger") assert.equal(search(mapJson(site, m), "patty")[0].key, "node:burger");
    assert.equal(mapJson(site, m).blocks.find(b => b.id === id)?.sequence, m.nodes[id].sequence!.trim());
  }
  const m = model();
  m.nodes.burger.sequence = m.nodes.burger.sequence!.replace("%% @inside", "cook->>light: Check\nlight-->>cook: Off\n%% @inside");
  delete m.nodes.light.inputs;
  m.nodes.burger.diagram = "flowchart LR\nlight --> put";
  const site = await buildSite(m);
  assert.deepEqual(site.diagrams["node:burger"].sequence!.links, [{ index: 2, target: "light", label: "Cold grill" }]);
  const flow = plain(site.diagrams["node:light"]);
  assert.match(flow, /Cold grill/);
  assert.match(flow, /Hot grill/);
  assert.doesNotMatch(flow, /Cooking|Add patty|Check/);
});

function nested() {
  const m = model();
  delete m.nodes.burger.diagram;
  m.nodes.burger.sequence = m.nodes.burger.sequence!.replace("@inside light", "@inside setup");
  m.nodes.light.diagram = "flowchart LR\nsetup";
  m.nodes.setup = { title: "Setup", sequence: `sequenceDiagram
%% @edge cook
participant cook
participant lid
participant gas
cook->>lid: Cold grill
lid->>gas: Light
gas-->>lid: Ready
lid-->>cook: Hot grill` };
  m.nodes.lid = { title: "Lid" };
  m.nodes.gas = { title: "Gas" };
  m.tours = [{ id: "setup", title: "Setup", summary: "Setup", steps: [{ id: "inside", title: "Inside", text: "Gas", view: "setup", focus: ["gas"] }] }];
  return m;
}

test("sequence-only levels own children, support tour focus and keep a receiver's step under its real parent", async () => {
  const m = nested(), report = checkModel(m);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.unreachable, []);
  assert.equal(modelDepth(m, "burger"), 3);
  const s = await buildSite(m);
  assert.deepEqual(trails("burger", s.diagrams).gas, ["burger", "light", "setup", "gas"]);
  const d = s.diagrams["node:setup"];
  assert.deepEqual(d.lines, []);
  assert.deepEqual(Object.keys(d.targets), ["lid", "gas"]);
  assert.deepEqual(s.nodes.gas.tours, [{ tour: "setup", step: 1 }]);
  assert.equal(d.targets.cook, undefined);
  assert.equal(d.targets.put, undefined);
  assert.deepEqual([...levels(m).ports.get("setup")!.outputs], ["Hot grill"]);
});

test("the caller stays at the ends of the inner sequence and the labels must match", () => {
  for (const [was, now] of [["Cold grill", "Different"], ["Hot grill", "Cooking"], ["lid->>gas", "cook->>gas"],
    ["participant gas", "participant gas\n%% @edge put\nparticipant put"], ["lid->>gas", "lid->>put"], ["%% @edge cook", ""]]) {
    const m = nested();
    m.nodes.setup.sequence = m.nodes.setup.sequence!.replace(was, now);
    assert.ok(checkModel(m).errors.length, now);
  }
});

test("bad links never open an ancestor, sibling, edge, leaf, unknown block or unmatched exchange", async () => {
  for (const [was, now] of [["@inside setup", "@inside burger"], ["@inside setup", "@inside put"],
    ["@inside setup", "@inside absent"], ["@inside setup", "@inside gas"], ["@inside setup", "@inside cook"],
    ["@inside setup", "@inside setup\n%% @inside light"], ["light-->>cook: Hot grill", ""],
    ["cook->>put: Add patty", "%% @inside setup\ncook->>light: Again\nlight-->>cook: Done\ncook->>put: Add patty"]]) {
    const m = nested();
    m.nodes.burger.sequence = m.nodes.burger.sequence!.replace(was, now);
    assert.ok(checkModel(m).errors.length, now);
    assert.equal((await buildSite(m)).diagrams["node:burger"].sequence, undefined);
  }
});

test("sequence diagnostics identify the file, line and correction, including parts", () => {
  const dir = mkdtempSync(join(tmpdir(), "sequence-"));
  const file = join(dir, "model.yaml");
  writeFileSync(file, "version: 1\nroot: top\nrepos: {}\ninclude: [part.yaml]\n");
  for (const [bad, fix] of [["participant outside", /@edge outside/], ["a->>missing: Go", /participant missing/],
    ["a->>: Go", /cart->>shop/], ["%% @inside missing", /Add the request/], ["participant a", /once/],
    ["a-->>b: Oops", /before this reply/], ["a->>b:", /cart->>shop/], ["link a: More", /Write participant/],
    ["a->>b: Go; link a", /plain labels/], ["%% @edge wrong", /participant wrong/]]) {
    writeFileSync(join(dir, "part.yaml"), `nodes:
  top:
    title: Top
    diagram: "flowchart LR\\na --> b"
    sequence: |
      sequenceDiagram
      participant a
      participant b
      ${bad}
  a: { title: A }
  b: { title: B }
`);
    const errors = checkModel(loadModel(file)).errors;
    assert.match(errors.find(e => e.startsWith("part.yaml:9:")) ?? "", fix, bad);
  }
  assert.ok(parseSequence("flowchart TD").errors.length);
  assert.ok(parseSequence("sequenceDiagram\nparticipant a\nparticipant b\na->>b: Ask\na-->>b: Wrong").errors.length);
});

test("a number sign in a participant or request survives rendering and still opens the exchange", async () => {
  const m = model();
  m.nodes.burger.sequence = m.nodes.burger.sequence!.replace("as Grill", "as Grill #2").replace("Cold grill", "Order  #12");
  const seq = (await buildSite(m)).diagrams["node:burger"].sequence!;
  const { svg } = await mermaid.render("numbered", seq.source);
  assert.match(svg, />Grill #2<\/text>/);
  assert.match(svg, />Order #12<\/text>/);
  assert.equal(seq.links[0].label, "Order #12");
});
