import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import mermaid from "mermaid";
import { buildSite, trails } from "../src/lib/build.ts";
import { checkModel, modelDepth } from "../src/lib/check.ts";
import { arrows, levels, parseFlowchart, plain } from "../src/lib/mermaid.ts";
import { loadModel } from "../src/lib/model.ts";

const burger = readFileSync("content/docs/07-diagrams.md", "utf8").split("## Making a cheeseburger")[1].split("```yaml\n")[1].split("```")[0];
function example(text = burger) {
  const file = join(mkdtempSync(join(tmpdir(), "flow-")), "model.yaml");
  writeFileSync(file, text);
  return loadModel(file);
}

test("the documented five steps and the seven inside the first end at the hot grill", async () => {
  const m = example();
  assert.deepEqual(checkModel(m).errors, []);
  assert.deepEqual(checkModel(m).missingIO, []);
  const s = await buildSite(m);
  const top = s.diagrams["node:burger"], light = s.diagrams["node:light"];
  assert.deepEqual(parseFlowchart(m.nodes.burger.diagram!).ids, ["light", "put", "take", "assemble", "off"]);
  assert.deepEqual(arrows(light).map((a) => a.from + ">" + a.to).sort(), [
    "fraktul_start>fraktul_input", "fraktul_input>wheel", "wheel>hood", "hood>doors", "doors>gas", "gas>close",
    "close>burners", "burners>lid", "lid>fraktul_output", "fraktul_output>fraktul_end",
  ].sort());
  assert.deepEqual(Object.values(light.targets), []);
  assert.doesNotMatch(plain(light), /burger|cook|\bput\b/i);
  assert.match(plain(light), /\[\/"Hot grill"\/\]/);
  assert.match(plain(light), /\[\/"Cold grill"\/\]/);
  for (const d of [top, light]) {
    const { svg } = await mermaid.render("flow", plain(d));
    assert.match(svg, />Start</);
    assert.match(svg, />End</);
  }
});

test("old references keep their ids but cannot expand, add depth or take ownership", async () => {
  const text = burger.replace("  put:\n", "        lid --> put\n        %% @expand put\n  put:\n") + "    diagram: |\n      flowchart TD\n        cook --> serve\n";
  const m = example(text);
  const s = await buildSite(m);
  const d = s.diagrams["node:light"];
  assert.equal(d.exits?.put, "node:put");
  assert.equal(d.targets.put, undefined);
  assert.deepEqual(d.expand, []);
  assert.match(plain(d), /put\[\/"Hot grill.*To Put the burger on the grill"\/\]/);
  assert.deepEqual(trails("burger", s.diagrams).put, ["burger", "put"]);
  assert.deepEqual(s.nodes.put.usedIn, ["burger"]);
  assert.equal(modelDepth(m, "light"), 1);
  const line = text.split("\n").findIndex((l) => l.includes("lid --> put")) + 1;
  const run = (...args: string[]) => spawnSync(process.execPath, ["bin/fraktul.ts", "check", m.file, ...args], { encoding: "utf8" });
  const normal = run();
  assert.equal(normal.status, 0);
  assert.ok(normal.stdout.includes(`model.yaml:${line}: light draws put`));
  assert.match(normal.stdout, /put:::handoff/);
  const strict = run("--strict", "--json");
  assert.equal(strict.status, 1);
  assert.equal(JSON.parse(strict.stdout).misplaced.length, 1);
  writeFileSync(m.file, text.replace("lid --> put", "lid --> put:::handoff").replace("        %% @expand put\n", ""));
  assert.equal(run("--strict").status, 0);
});

test("arrows keep labels across groups, branches, chains, inner boxes and dotted lines", async () => {
  const m = example();
  m.nodes.burger.diagram = 'flowchart LR\na & b -->|Cold grill| light/wheel -- "Hot grill" --> x & y\nlight -. Steam .-> z';
  m.nodes.light.outputs = ["Hot grill", 'Smoke "%%"'];
  const io = levels(m).ports.get("light")!;
  assert.deepEqual([...io.inputs], ["Cold grill"]);
  assert.deepEqual([...io.outputs], ["Hot grill", "Steam", 'Smoke "%%"']);
  assert.doesNotMatch(plain((await buildSite(m)).diagrams["node:light"]), /%%/);
  m.nodes.light.outputs = ["   "];
  assert.match(checkModel(m).errors.join(), /outputs must be/);
});

test("first shortest path wins, explicit handoffs and code links do not claim a child", async () => {
  const m = example();
  m.nodes.burger.diagram = "flowchart TD\nlight --> put";
  m.nodes.light.diagram = "flowchart TD\nburger --> shared --> put";
  m.nodes.put.diagram = "flowchart TD\nshared";
  m.nodes.shared = { title: "Shared" };
  const d = (await buildSite(m)).diagrams;
  assert.equal(d["node:light"].targets.shared, "node:shared");
  assert.equal(d["node:put"].exits?.shared, "node:shared");
  assert.match(plain(d["node:light"]), /From Make a cheeseburger/);
  assert.equal(d["node:put"].flow, undefined);
  assert.ok(checkModel(m).missingIO.includes("put: outputs"));
  for (const ref of ["shared:::handoff", "shared\n%% @link shared file.ts"]) {
    m.nodes.light.diagram = "flowchart LR\n" + ref;
    const site = await buildSite(m);
    assert.equal(site.diagrams["node:put"].targets.shared, "node:shared");
    if (ref.includes("@link")) assert.equal(site.diagrams["node:light"].targets.shared, "file:main:file.ts");
  }
});

test("Mermaid named shapes are single boxes and an author's endpoints survive", async () => {
  const m = example();
  m.nodes.light.diagram = 'flowchart LR\nfirst(["Start"]) --> receipt@{ shape: doc, label: "Order" } --> last(["End"])';
  const d = (await buildSite(m)).diagrams["node:light"];
  assert.deepEqual(parseFlowchart(m.nodes.light.diagram).ids, ["first", "receipt", "last"]);
  assert.match(plain(d), /receipt@\{ shape: doc/);
  assert.equal(plain(d).match(/\(\["(Start|End)"\]\)/g)?.length, 2);
  assert.deepEqual(arrows(d).map((e) => e.from + ">" + e.to).sort(), ["first>fraktul_input", "fraktul_input>receipt", "receipt>fraktul_output", "fraktul_output>last"].sort());
});

test("both shipped maps have one home per block and no implicit exits", async () => {
  for (const file of ["example/model.yaml", "example/shop/model.yaml"]) {
    const model = loadModel(file);
    assert.deepEqual(checkModel(model).misplaced, []);
    const site = await buildSite(model);
    for (const b of Object.values(site.nodes)) if (b.id !== model.root) assert.equal(b.usedIn.length, 1, b.id);
  }
});

test("a handoff preserves an authored shape and a warning points into the included file", async () => {
  const m = example(burger.split("  light:\n")[0] + "  put: { title: Put the burger on the grill }\ninclude: [light.yaml]\n");
  writeFileSync(join(m.dir, "light.yaml"), `nodes:
  light:
    title: Turn the grill on
    diagram: |
      flowchart LR
        %% The old map repeated the next step here.
        lid --> put{"Next?"}
`);
  const loaded = loadModel(m.file);
  assert.match(checkModel(loaded).misplaced[0], /^light.yaml:7: light draws put/);
  const d = (await buildSite(loaded)).diagrams["node:light"];
  assert.equal(d.targets.put, undefined);
  assert.match(plain(d), /put\{"To Next\?"\}/);
  await mermaid.parse(plain(d));
});

test("generated names cannot take an existing id or create a path into a closed loop", async () => {
  const m = example();
  m.nodes.light.diagram = "flowchart TD\nfraktul_start --> retry --> fraktul_start";
  const d = (await buildSite(m)).diagrams["node:light"];
  assert.equal(d.flow?.fraktul_start_, "Start");
  assert.equal(d.flow?.fraktul_start, undefined);
  assert.equal(arrows(d).filter(({ from, to }) => from === "retry" || to === "retry").length, 2);
  assert.ok(!arrows(d).some((e) => e.from === "fraktul_input" || e.to === "fraktul_output"));
  await mermaid.parse(plain(d));
});

test("an existing start or end still connects every branch to the named data", async () => {
  const m = example();
  m.nodes.light.diagram = 'flowchart LR\nfirst(["Start"]) --> a --> last(["End"])\nb --> c';
  const d = (await buildSite(m)).diagrams["node:light"];
  assert.deepEqual(arrows(d).map(e => e.from + ">" + e.to).sort(), [
    "first>fraktul_input", "fraktul_input>a", "fraktul_input>b", "a>fraktul_output",
    "b>c", "c>fraktul_output", "fraktul_output>last",
  ].sort());
});

test("a single box cannot send output back into its input", async () => {
  const m = example();
  m.nodes.light.diagram = 'flowchart LR\nonly(["Heat"])';
  const d = (await buildSite(m)).diagrams["node:light"];
  assert.deepEqual(arrows(d).map(e => e.from + ">" + e.to).sort(), [
    "fraktul_start>fraktul_input", "fraktul_input>only", "only>fraktul_output", "fraktul_output>fraktul_end",
  ].sort());
});

test("handoffs keep the label written on the box and never take over as terminators", async () => {
  const m = example();
  for (const shape of ['["Grate"]', '(["Grate"])']) {
    m.nodes.light.diagram = 'flowchart LR\nlid --> put' + shape;
    const d = (await buildSite(m)).diagrams["node:light"];
    assert.match(plain(d), /To Grate/);
    assert.ok(arrows(d).some(e => e.from === "put" && e.to.startsWith("fraktul_")));
    await mermaid.parse(plain(d));
  }
});

test("short arrow spelling cannot make a label into a child or lose the destination", async () => {
  for (const edge of ["--heat-->", "==heat==>", "-.heat.->"]) {
    const p = parseFlowchart(`flowchart LR\na${edge}b -->x\nb -->o`);
    await mermaid.parse(plain(p));
    assert.deepEqual(p.ids, ["a", "b", "x", "o"]);
    assert.deepEqual(arrows(p).map(e => e.label), ["heat", "", ""]);
  }
});

test("a block named constructor keeps its parent and trail", async () => {
  const m = example();
  m.nodes.light.diagram = "flowchart LR\nconstructor";
  m.nodes["constructor"] = { title: "Assemble" };
  const site = await buildSite(m);
  assert.deepEqual(trails("burger", site.diagrams)["constructor"], ["burger", "light", "constructor"]);
});

test("an extra long arrow does not name an input or output", () => {
  for (const edge of ["------>", "=====>", "-...->"]) {
    assert.deepEqual(arrows(parseFlowchart(`flowchart LR\na ${edge} b`)), [{ from: "a", to: "b", label: "" }]);
  }
});

test("an input the author draws by hand is not added again", async () => {
  const drawn = burger.replace(/wheel/, 'start(["Start"]) --> cold[/"cold  grill"/] --> wheel');
  assert.notEqual(drawn, burger);
  const light = (await buildSite(example(drawn))).diagrams["node:light"];
  assert.equal(plain(light).match(/cold\s+grill/gi)?.length, 1);
  assert.match(plain(light), /\[\/"Hot grill"\/\]/, "the output is still added");
  const own = drawn.replace("cold  grill", "Grill at rest").replace(/^    inputs: Cold grill\n/m, "");
  assert.doesNotMatch(plain((await buildSite(example(own))).diagrams["node:light"]), /Cold grill/, "the author's words stand");
});
