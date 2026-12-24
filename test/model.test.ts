// node --test test/*.test.ts   (uses example/model.yaml: fraktul's own map)
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { checkModel, modelDepth } from "../src/lib/check.ts";
import { parseFlowchart, plain } from "../src/lib/mermaid.ts";
import { loadModel, matches } from "../src/lib/model.ts";
import { callsOf, readCode } from "../src/lib/code.ts";

const EXAMPLE = join(import.meta.dirname, "..", "example", "model.yaml");

/** A folder with the example model as `raw` says, and the parts it includes. */
function exampleCopy(raw: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), "fraktul-"));
  writeFileSync(join(dir, "model.yaml"), stringify(raw));
  cpSync(join(import.meta.dirname, "..", "example", "parts"), join(dir, "parts"), { recursive: true });
  return dir;
}

test("Mermaid parser: ids, shapes, labelled edges, block/inner and directives", () => {
  const p = parseFlowchart(`flowchart LR
    a["Sort (code)"]:::code --> b{"Agree?"}
    b -- "no, ask" --> c(["Coder"])
    b -->|yes| other/inner
    subgraph S1["Group"]
      d[(Data)]
    end
    class a,b model
    %% @link d eval/calc.ts#fractionBlocks
    %% @expand other
    click a call foo()`);
  assert.deepEqual(p.ids, ["a", "b", "c", "other", "S1", "d"]);
  assert.deepEqual(p.refs, [{ block: "other", inner: "inner" }]);
  assert.deepEqual(p.links, { d: "eval/calc.ts#fractionBlocks" });
  assert.deepEqual(p.expand, ["other"]);
  assert.ok(!plain(p).includes("click"), "click lines are dropped");
  assert.ok(plain(p).includes('b -- "no, ask" --> c(["Coder"])'), "labelled edge kept as written");
});

test("code reader: functions with generics, arrow functions, nested helpers", () => {
  const src = ["export function seal<P extends Payload<E>>(p: P): P {", "  return p;", "}", "export const twice = (x: number) => x * 2;",
    "export async function outer() {", "  function inner() { return twice(1); }", "  return inner();", "}"].join("\n");
  const cf = readCode("/", "x.ts", src);
  assert.deepEqual(cf.functions.map((f) => [f.name, f.line, f.end]), [["seal", 1, 3], ["twice", 4, 4], ["outer", 5, 8], ["inner", 6, 6]]);
});

test("code reader: a function named $ keeps the calls on its one line", () => {
  // The line is cut up to the function's name before calls are read. `$` in a pattern means the end of the text,
  // so for this name the cut once took the whole line and its calls with it.
  const src = ["function helper() { return 1; }", "export const $ = (x: number) => helper() + x"].join("\n");
  const cf = readCode("/", "x.ts", src);
  const calls = callsOf("x.ts", src, cf, "/", () => null);
  assert.deepEqual(calls.get("$")?.map((c) => c.name), ["helper"]);
});

test("the example model (fraktul itself) checks clean and drills down", () => {
  const m = loadModel(EXAMPLE);
  assert.deepEqual(checkModel(m).errors, []);
  assert.ok(modelDepth(m, "fraktul") >= 3);
});

test("drill-down depth: a big map of shared boxes is counted once per box, and a loop stops", () => {
  // 40 levels of 4 boxes, each box opening every box one level down: 4^40 paths, 160 boxes.
  const nodes: Record<string, { title: string; diagram?: string; anchors?: { files: string[] } }> = {};
  const name = (l: number, i: number) => `b${l}x${i}`;
  for (let l = 0; l < 40; l++) for (let i = 0; i < 4; i++) {
    const kids = l < 39 ? [0, 1, 2, 3].map((j) => name(l + 1, j)) : [];
    nodes[name(l, i)] = kids.length ? { title: "x", diagram: `flowchart LR\n${kids.map((k) => `  ${k}["x"]`).join("\n")}` } : { title: "x", anchors: { files: ["a.ts"] } };
  }
  nodes.top = { title: "top", diagram: `flowchart LR\n${[0, 1, 2, 3].map((j) => `  ${name(0, j)}["x"]`).join("\n")}` };
  const started = performance.now();
  assert.equal(modelDepth({ nodes } as never, "top"), 41, "top, 39 diagram levels, then the last boxes' code");
  assert.ok(performance.now() - started < 2000, "counted in well under two seconds");
  const loop = { a: { title: "a", diagram: 'flowchart LR\n  b["b"]' }, b: { title: "b", diagram: 'flowchart LR\n  a["a"]' } };
  assert.equal(modelDepth({ nodes: loop } as never, "a"), 2, "a opens b; b's link back to a counts nothing");
});

test("the check fails on a moved file, a renamed function, a bad link, cue, focus and next step", () => {
  const raw = parse(readFileSync(EXAMPLE, "utf8"));
  raw.project_root = join(import.meta.dirname, "..");
  raw.nodes.check.anchors.files = ["scripts/moved.ts"];
  raw.nodes.check.anchors.functions = ["src/lib/check.ts#checkModelRenamed"];
  raw.nodes.build.diagram += "\n        %% @link read src/nowhere.ts";
  raw.tours[0].steps[0].focus = ["no_such_box"];
  raw.tours[0].steps[0].next = "no-such-step";
  raw.tours[0].steps[1].say = "Hello. [[ghost]] Boo.";
  // A box named "graph" passed the check, and Mermaid drew nothing: two tours on a big map lit no box.
  raw.nodes.build.diagram += '\n        read -.-> graph[("Graph screenshot")]';
  const dir = exampleCopy(raw);
  const r = checkModel(loadModel(join(dir, "model.yaml")));
  const has = (s: string) => assert.ok(r.errors.some((e) => e.includes(s)), `expected an error mentioning ${s}:\n${r.errors.join("\n")}`);
  for (const s of ["scripts/moved.ts", "checkModelRenamed", "src/nowhere.ts", "no_such_box", "no-such-step", "[[ghost]]", 'box "graph" is a Mermaid keyword']) has(s);
});

test("globs: a trailing ** is every file below the folder", () => {
  for (const f of ["ai/chat/a.ts", "ai/chat/x/y.ts"]) assert.ok(matches(f, ["ai/chat/**"]), f);
  assert.ok(!matches("ai/chatty/a.ts", ["ai/chat/**"]));
  assert.ok(!matches("ai/chat", ["ai/chat/**"]), "the folder itself is not a file below it");
  assert.ok(matches("a.ts", ["**"]) && matches("x/y/z.ts", ["**"]));
  assert.ok(matches("src/a.ts", ["src/**/*.ts"]) && matches("src/x/a.ts", ["src/**/*.ts"]) && matches("x/a.test.ts", ["**/*.test.ts"]));
  assert.ok(!matches("src/x/a.ts", ["src/*.ts"]), "* stays inside one folder");
  assert.ok(matches("v1.ts", ["v?.ts"]) && !matches("v.ts", ["v?.ts"]) && !matches("v/.ts", ["v?.ts"]), "? is one character");
  assert.ok(!matches("axts", ["a.ts"]), ". is a dot");
});

test("coverage: dir/** lists the files under it; a pattern that matches nothing is reported, and fails --strict", () => {
  const raw = parse(readFileSync(EXAMPLE, "utf8"));
  raw.project_root = join(import.meta.dirname, "..");
  raw.coverage[0].include = ["src/lib/**", "no/such/folder/**"];
  raw.nodes.check.anchors.files = raw.nodes.check.anchors.files.filter((f: string) => f !== "src/lib/init.ts");
  const dir = exampleCopy(raw);
  const r = checkModel(loadModel(join(dir, "model.yaml")));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.unmentioned.files, ["src/lib/init.ts"]);
  assert.deepEqual(r.emptyIncludes, [{ repo: "fraktul", pattern: "no/such/folder/**" }]);

  // Only the empty pattern left to complain about: listed without --strict, a failure with it.
  raw.nodes.check.anchors.files.push("src/lib/init.ts");
  writeFileSync(join(dir, "model.yaml"), stringify(raw));
  const run = (...a: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, "..", "scripts", "check-model.ts"), ...a], { encoding: "utf8", env: { ...process.env, FRAKTUL_MODEL: join(dir, "model.yaml") } });
  const plain = run();
  assert.equal(plain.status, 0, plain.stdout + plain.stderr);
  assert.match(plain.stdout, /match no file[\s\S]*include {2}no\/such\/folder\/\*\*/);
  assert.equal(run("--strict").status, 1);
});

test("globs: a pattern without / is top level only; a trailing / is every file below; a leading / changes nothing", () => {
  assert.ok(matches("README.md", ["*.md"]) && !matches("docs/a.md", ["*.md"]), "*.md is top level only");
  assert.ok(matches("README.md", ["**/*.md"]) && matches("docs/a.md", ["**/*.md"]) && matches("docs/x/a.md", ["**/*.md"]));
  for (const g of ["dir/", "dir/**/"]) {
    for (const f of ["dir/a.ts", "dir/x/y.ts"]) assert.ok(matches(f, [g]), `${g} ${f}`);
    for (const f of ["dir", "dirx/a.ts", "a/dir/b.ts"]) assert.ok(!matches(f, [g]), `${g} ${f}`);
  }
  assert.ok(matches("src/a.ts", ["/src/**"]) && matches("src/x/a.ts", ["/src/**"]) && !matches("x/src/a.ts", ["/src/**"]));
  assert.ok(matches("README.md", ["/*.md"]) && !matches("docs/a.md", ["/*.md"]));
  assert.ok(matches("[ab].ts", ["[ab].ts"]) && !matches("a.ts", ["[ab].ts"]), "brackets are literal");
});

test("coverage: a repo with no file to read is named once with the reason, and fails --strict", () => {
  // A plain folder (not a git repo) is read only through its repo's include.
  const plainDir = mkdtempSync(join(tmpdir(), "fraktul-plain-"));
  mkdirSync(join(plainDir, "scripts"));
  writeFileSync(join(plainDir, "scripts", "a.py"), "print(1)\n");
  const raw = parse(readFileSync(EXAMPLE, "utf8"));
  raw.project_root = join(import.meta.dirname, "..");
  raw.repos.bare = { path: plainDir };
  raw.repos.starry = { path: plainDir, include: ["**/*.py"] };
  raw.repos.slashed = { path: plainDir, include: ["/scripts/"] };
  raw.coverage.push({ repo: "bare", include: ["scripts/**", "*.py"] }, { repo: "bare", include: ["other/**"] }, { repo: "starry", include: ["**"] }, { repo: "slashed", include: ["scripts/**"] });
  const dir = exampleCopy(raw);
  const r = checkModel(loadModel(join(dir, "model.yaml")));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.emptyRepos, [
    { repo: "bare", reason: "not a git repo, and it has no include" },
    { repo: "starry", reason: "not a git repo, and its include names no folder" },
  ]);
  assert.deepEqual(r.emptyIncludes, [], "the patterns of a repo with nothing to read are not each blamed");
  assert.deepEqual(r.unmentioned.files, ["slashed:scripts/a.py"], "a leading / in include still names the folder to read");

  raw.coverage = raw.coverage.filter((c: { repo: string }) => c.repo !== "slashed");
  writeFileSync(join(dir, "model.yaml"), stringify(raw));
  const run = (...a: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, "..", "scripts", "check-model.ts"), ...a], { encoding: "utf8", env: { ...process.env, FRAKTUL_MODEL: join(dir, "model.yaml") } });
  const plain = run();
  assert.equal(plain.status, 0, plain.stdout + plain.stderr);
  assert.match(plain.stdout, /no file to read[\s\S]*repo bare: not a git repo, and it has no include/);
  assert.equal(run("--strict").status, 1);
});

test("labelText: quotes, angle brackets, percent signs and line breaks cannot end or steer a Mermaid label", async () => {
  const { labelText } = await import("../src/lib/mermaid.ts");
  assert.equal(labelText(`a "b" <c> 100%`), "a #quot;b#quot; #lt;c#gt; 100#37;");
  assert.equal(labelText("%%{init: {'themeCSS': '*{display:none}'}}%%"), "#37;#37;{init: {'themeCSS': '*{display:none}'}}#37;#37;");
  assert.equal(labelText("one\r\ntwo\nthree"), "one two three");
  // A label inside backticks is Markdown to Mermaid, links included; the small-line marker is fraktul's to write.
  assert.equal(labelText("`[README](https:example.com)`"), "#96;[README](https:example.com)#96;");
  assert.equal(labelText("\u2063small? no"), "small? no");
});

test("the map's own script uses no regex look-behind: a browser from before 2023 would stop reading the script there", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const dir = new URL("../src/components/fraktul-map/", import.meta.url);
  for (const f of readdirSync(dir).filter((n) => /\.(ts|html)$/.test(n))) {
    assert.doesNotMatch(readFileSync(new URL(f, dir), "utf8"), /\(\?<[=!]/, f);
  }
});
