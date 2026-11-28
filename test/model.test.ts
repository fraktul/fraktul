// node --test test/*.test.ts   (uses example/model.yaml: fraktul's own map)
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { checkModel, modelDepth } from "../src/lib/check.ts";
import { parseFlowchart, plain } from "../src/lib/mermaid.ts";
import { loadModel, matches } from "../src/lib/model.ts";
import { readCode } from "../src/lib/code.ts";

const EXAMPLE = join(import.meta.dirname, "..", "example", "model.yaml");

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

test("the example model (fraktul itself) checks clean and drills down", () => {
  const m = loadModel(EXAMPLE);
  assert.deepEqual(checkModel(m).errors, []);
  assert.ok(modelDepth(m, "fraktul") >= 3);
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
  const dir = mkdtempSync(join(tmpdir(), "fraktul-"));
  writeFileSync(join(dir, "model.yaml"), stringify(raw));
  const r = checkModel(loadModel(join(dir, "model.yaml")));
  const has = (s: string) => assert.ok(r.errors.some((e) => e.includes(s)), `expected an error mentioning ${s}:\n${r.errors.join("\n")}`);
  for (const s of ["scripts/moved.ts", "checkModelRenamed", "src/nowhere.ts", "no_such_box", "no-such-step", "[[ghost]]"]) has(s);
});

test("globs: a trailing ** is every file below the folder, as in gitignore", () => {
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
  const dir = mkdtempSync(join(tmpdir(), "fraktul-"));
  writeFileSync(join(dir, "model.yaml"), stringify(raw));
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
