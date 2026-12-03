// include: a model split over several files (docs: The model file, "Several files").
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildSite } from "../src/lib/build.ts";
import { checkModel } from "../src/lib/check.ts";
import { loadModel } from "../src/lib/model.ts";

/** A model folder from a map of relative path to file text; returns the main model's path. */
function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "fraktul-include-"));
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), text);
  }
  return join(dir, "model.yaml");
}

const MAIN = `version: 1
root: top
include: ["parts/*.yaml"]
repos: { main: { path: "." } }
coverage: [{ repo: main, include: ["a/**"] }]
nodes:
  top: { title: Top, diagram: "flowchart LR\\n  api --> web" }
tours:
  - { id: first, title: First, summary: x, steps: [{ view: top, title: One, text: x }] }
`;

test("include: nodes and repos merge by key, tours and coverage append in file order, and each node and tour knows its file", () => {
  const m = loadModel(folder({
    "model.yaml": MAIN,
    "parts/b.yaml": `nodes: { web: { title: Web } }\ntours: [{ id: third, title: Third, summary: x, steps: [{ view: top, title: T, text: x }] }]\n`,
    "parts/a.yaml": `nodes: { api: { title: API } }\nrepos: { other: { path: "../other" } }\ncoverage: [{ repo: other, include: ["src/**"] }]\ntours: [{ id: second, title: Second, summary: x, steps: [{ view: top, title: S, text: x }] }]\n`,
    "parts/notes.md": "not a model file",
    "parts/deep/c.yaml": `nodes: { deep: { title: Deep } }\n`,
  }));
  assert.deepEqual(m.loadErrors, []);
  assert.deepEqual(m.included, ["parts/a.yaml", "parts/b.yaml"], "* stays in one folder, and only YAML is read");
  assert.deepEqual(Object.keys(m.nodes), ["top", "api", "web"]);
  assert.deepEqual(Object.keys(m.repos), ["main", "other"]);
  assert.deepEqual(m.coverage!.map((c) => c.repo), ["main", "other"]);
  assert.deepEqual(m.tours.map((t) => t.id), ["first", "second", "third"]);
  assert.deepEqual(m.sources, { nodes: { top: "model.yaml", api: "parts/a.yaml", web: "parts/b.yaml" }, tours: { first: "model.yaml", second: "parts/a.yaml", third: "parts/b.yaml" } });
  assert.equal(m.tours[2].steps[0].id, "third-1", "steps of an included tour get their ids like any other");
  assert.equal(checkModel(m).stats.included, 2);
});

test("include: every problem with a part is collected, never thrown, and comes first in the check's errors", () => {
  const m = loadModel(folder({
    "model.yaml": MAIN.replace('include: ["parts/*.yaml"]', 'include: ["parts/*.yaml", "parts/named.yaml", "../outside.yaml", "/etc/x.yaml", "~/x.yaml"]'),
    "parts/broken.yaml": "nodes: { api: [unclosed\n",
    "parts/extra.yaml": "title: Mine now\ninclude: [more.yaml]\nnodes: { api: { title: API } }\n",
    "parts/twice.yaml": `nodes: { api: { title: Again }, top: { title: Top again } }\ntours: [{ id: first, title: Again, summary: x, steps: [] }]\nrepos: { main: { path: "." } }\n`,
    "parts/empty.yaml": "",
  }));
  const broken = m.loadErrors[4];
  assert.match(broken, /^parts\/broken\.yaml: \S/, "a part that does not parse names the parser's complaint");
  assert.deepEqual(m.loadErrors, [
    "include: ../outside.yaml must name files below the model's folder",
    "include: /etc/x.yaml must name files below the model's folder",
    "include: ~/x.yaml must name files below the model's folder",
    "include: parts/named.yaml does not exist",
    broken,
    'parts/extra.yaml: only nodes, tours, repos and coverage may be in an included file (found "title")',
    'parts/extra.yaml: only nodes, tours, repos and coverage may be in an included file (found "include")',
    'node "api" is defined in both parts/extra.yaml and parts/twice.yaml',
    'node "top" is defined in both model.yaml and parts/twice.yaml',
    'tour "first" is defined in both model.yaml and parts/twice.yaml',
    'repo "main" is defined in both model.yaml and parts/twice.yaml',
  ]);
  assert.equal(m.title, undefined, "a part cannot set the map's own fields");
  assert.equal(m.nodes.api.title, "API", "the first definition is kept");
  assert.equal(m.nodes.top.title, "Top");
  assert.deepEqual(checkModel(m).errors.slice(0, m.loadErrors.length), m.loadErrors);
});

test("include: a half-written part (the shape an agent leaves mid-edit) is a load error, never a throw, and the rest still loads", async () => {
  const m = loadModel(folder({
    "model.yaml": MAIN,
    "parts/a-nosteps.yaml": "tours:\n  - id: half\n    title: Half\n",
    "parts/b-nulltour.yaml": "tours:\n  -\n",
    "parts/c-toursmap.yaml": "tours:\n  x: 1\n",
    "parts/d-nullnode.yaml": "nodes:\n  half:\n  whole: { title: Whole }\n",
    "parts/e-nodeslist.yaml": "nodes: [a, b]\n",
    "parts/f-coveragemap.yaml": "coverage: { repo: main }\n",
    "parts/g-nullstep.yaml": "tours:\n  - id: gaps\n    title: Gaps\n    steps:\n      -\n",
    "parts/h-repos.yaml": "repos: { bad: , list: [1] }\ncoverage: [null]\n",
    "parts/i-reposlist.yaml": "repos: [x]\n",
  }));
  assert.deepEqual(m.loadErrors, [
    'parts/a-nosteps.yaml: tour "half" has no steps list yet, so it is left out',
    "parts/b-nulltour.yaml: tour 1 is not a mapping (id, title, steps), so it is left out",
    "parts/c-toursmap.yaml: tours must be a list",
    'parts/d-nullnode.yaml: node "half" is not a mapping (title, summary, ...), so it is left out',
    "parts/e-nodeslist.yaml: nodes must be a mapping of block ids",
    "parts/f-coveragemap.yaml: coverage must be a list",
    'parts/g-nullstep.yaml: tour "gaps" step 1 is not a mapping (view, title, text), so the tour is left out',
    'parts/h-repos.yaml: repo "bad" is not a mapping (path, ...), so it is left out',
    'parts/h-repos.yaml: repo "list" is not a mapping (path, ...), so it is left out',
    "parts/h-repos.yaml: coverage entry 1 is not a mapping (repo, include), so it is left out",
    "parts/i-reposlist.yaml: repos must be a mapping of repo keys",
  ]);
  assert.deepEqual(Object.keys(m.nodes), ["top", "whole"], "the good block in a half-written part still loads");
  assert.deepEqual(m.tours.map((t) => t.id), ["first"]);
  assert.deepEqual(Object.keys(m.repos), ["main"]);
  assert.equal(m.coverage!.length, 1);
  // What loaded must not trip the check or the build either: they are what `fraktul check` and `fraktul dev` run.
  assert.deepEqual(checkModel(m).errors.slice(0, m.loadErrors.length), m.loadErrors);
  await buildSite(m);
});

test("include: a block, tour or repo named like an Object member is not mistaken for an earlier definition", () => {
  const m = loadModel(folder({
    "model.yaml": MAIN,
    "parts/c.yaml": "nodes:\n  constructor: { title: C }\n  to_string: { title: T }\ntours: [{ id: toString, title: X, summary: x, steps: [{ view: top, title: S, text: x }] }]\nrepos: { constructor: { path: \".\" } }\n",
  }));
  assert.deepEqual(m.loadErrors, []);
  assert.equal(m.nodes.constructor.title, "C");
  assert.equal(m.sources.nodes.constructor, "parts/c.yaml");
  assert.equal(m.sources.tours.toString, "parts/c.yaml");
  assert.equal(m.repos.constructor.path, ".");
});

test("include: a dangling symlink under the parts folder is skipped, not thrown", () => {
  const model = folder({ "model.yaml": MAIN, "parts/a.yaml": "nodes: { api: { title: API } }\n" });
  symlinkSync("/nonexistent/fraktul-zzz", join(dirname(model), "parts", "broken.yaml"));
  symlinkSync("/nonexistent/fraktul-zzz", join(dirname(model), "parts", "other"));
  const m = loadModel(model);
  assert.deepEqual(m.included, ["parts/a.yaml"]);
  assert.deepEqual(m.loadErrors, []);
});

test("include: a wildcard that matches nothing is clean (the parts may not be written yet)", () => {
  const m = loadModel(folder({ "model.yaml": MAIN.replace("parts/*.yaml", "parts/**/*.yaml") }));
  assert.deepEqual(m.loadErrors, []);
  assert.deepEqual(m.included, []);
});

test("check: an error about a block or tour from an included file starts with that file", () => {
  const m = loadModel(folder({
    "model.yaml": MAIN.replace("coverage: [{ repo: main, include: [\"a/**\"] }]", 'coverage: []').replace('repos: { main: { path: "." } }', 'repos: { incl: { path: ".", include: ["src/**"] } }'),
    "src/a.ts": "export function a() {}\n",
    "parts/api.yaml": `nodes:
  api: { title: API, anchors: { files: [src/gone.ts], functions: ["src/a.ts#a"] } }
  web: { title: Web }
tours:
  - id: second
    title: Second
    summary: x
    steps: [{ id: s1, view: top, focus: [nowhere], next: nothing, title: S, text: x }]
`,
  }));
  const errors = checkModel(m).errors;
  assert.ok(errors.includes("parts/api.yaml: node api: file src/gone.ts is not in the repo (moved, renamed, deleted, or not tracked by git)"), errors.join("\n"));
  assert.ok(errors.includes('parts/api.yaml: tour second step s1: focus "nowhere" is not a box in top'), errors.join("\n"));
  assert.ok(errors.includes('parts/api.yaml: tour second step s1: goes to "nothing", which does not exist'), errors.join("\n"));
  assert.ok(!errors.some((e) => e.includes("src/a.ts")), "a good anchor in a part is fine");
});

test("fraktul check exits 1 on a block defined twice, naming both files", () => {
  const model = folder({ "model.yaml": MAIN, "parts/api.yaml": "nodes: { top: { title: Again } }\n" });
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "..", "bin", "fraktul.ts"), "check", model], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /node "top" is defined in both model\.yaml and parts\/api\.yaml/);
  assert.match(r.stdout, /1 included file\b/);
});
