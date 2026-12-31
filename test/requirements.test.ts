// Requirements on the map: read from the project's files, named by blocks and tour steps, and the gaps on both sides
// (docs: Requirements).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildSite } from "../src/lib/build.ts";
import { checkModel } from "../src/lib/check.ts";
import { mapJson } from "../src/lib/mapjson.ts";
import { loadModel } from "../src/lib/model.ts";
import { formatShow, resolve, search, show } from "../src/lib/query.ts";
import { sourceUrl } from "../src/lib/remote.ts";
import { readRequirements } from "../src/lib/requirements.ts";
import { tinyShop } from "./tiny.ts";

const DOC = `# What the shop must do

Follows REQ-900 of an older list.

## REQ-1: Take a card payment

The customer pays by card. See REQ-2.

## REQ-2

A declined card keeps the cart. Nothing is stored.

| Id | What | Test |
|---|---|---|
| REQ-1 | Take a card payment | pay.test |
| REQ-3 | Send a \`receipt\` | |
| REQ-4 | | |

- [ ] **REQ-10**: Refund within 30 days,
  also for part of an order. The bank decides how fast.
- **REQ-11 Gift cards.** They never expire.
- REQ-1
- Depends on REQ-12

**REQ-13** Prices show in cents.

1. **REQ-14: Gift wrap**: the shopper picks a paper.

\`\`\`md
## REQ-50: Only an example
\`\`\`

<!--
## REQ-51: Not yet
-->
`;

/** The shop with requirements: \`conf\` is the model's \`requirements:\`, and \`edit\` changes the rest of the model. */
function shop(repo: string, conf: string, files: Record<string, string> = { "docs/reqs.md": DOC }, edit = (s: string) => s): string {
  const path = tinyShop(repo, files);
  writeFileSync(path, `${conf}\n${edit(readFileSync(path, "utf8"))}`);
  return path;
}
const onRefunds = (extra: string) => (s: string) => s.replace("    status: planned\n", `    status: planned\n${extra}`);
const onStep = (extra: string) => (s: string) => s.replace("        view: shop\n", `        view: shop\n${extra}`);

test("requirements: headings, list items, table rows and bold paragraphs in one Markdown file, with their lines", () => {
  const r = readRequirements(loadModel(shop("req_md", "requirements: { files: [docs/reqs.md] }")));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.list.map((x) => [x.id, x.title, x.line]), [
    ["REQ-1", "Take a card payment", 5],
    ["REQ-2", "A declined card keeps the cart.", 9],
    ["REQ-3", "Send a receipt", 16],
    ["REQ-10", "Refund within 30 days, also for part of an order.", 19],
    ["REQ-11", "Gift cards.", 21],
    ["REQ-13", "Prices show in cents.", 25],
    ["REQ-14", "Gift wrap", 27],
  ], "a mention, a row with no title, code and a comment are not requirements; a heading wins over a table row");
  assert.deepEqual([r.list[0].repo, r.list[0].path], ["req_md", "docs/reqs.md"]);
});

test("requirements: a folder of files, a YAML and a JSON list, and an id pattern of the project's own", () => {
  const files = {
    "specs/a.md": "# R12 (must) Pay\n", "specs/deep/b.md": "# [R13] Ship [fast](x.md)\n\n# R13.1 A part of it\n", "specs/notes.txt": "# R14 Not Markdown\n",
    "more.yaml": "# extra\n- id: OPS-a\n  title: Keep logs\n- { id: R20, title: Back up }\n", "more.json": '[\n  { "id": "J-1", "title": "From JSON" }\n]\n',
  };
  const r = readRequirements(loadModel(shop("req_dir", 'requirements: { files: ["specs/**", more.yaml, "more.json"], id: "R\\\\d+" }', files)));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.list.map((x) => [x.id, x.title, x.path, x.line]), [
    ["R12", "(must) Pay", "specs/a.md", 1], ["R13", "Ship fast", "specs/deep/b.md", 1],
    ["OPS-a", "Keep logs", "more.yaml", 2], ["R20", "Back up", "more.yaml", 4], ["J-1", "From JSON", "more.json", 2],
  ]);
});

test("check: a wrong id on a block or a step fails, and so does an id nothing could define", () => {
  const edit = (s: string) => onStep("        requirements: [REQ-99, REQ-1]\n")(onRefunds("    requirements: REQ-98\n")(s));
  const r = checkModel(loadModel(shop("req_wrong", "requirements: { files: [docs/reqs.md] }", undefined, edit)));
  assert.deepEqual(r.errors, [
    "node refunds: requirement REQ-98 is not in docs/reqs.md (renamed or removed?)",
    "tour one-order step checkout: requirement REQ-99 is not in docs/reqs.md (renamed or removed?)",
  ]);
  const none = checkModel(loadModel(shop("req_none", "", {}, onRefunds("    requirements: [REQ-1]\n"))));
  assert.deepEqual(none.errors, ["node refunds: requirement REQ-1 does not exist (say where requirements are written: requirements.files)"]);
});

test("check: a wrong id in an included file names that file", () => {
  const path = shop("req_part", "requirements: { files: [docs/reqs.md] }");
  const part = join(path, "../parts/api.yaml");
  writeFileSync(part, readFileSync(part, "utf8").replace("    status: built\n", "    status: built\n    requirements: [REQ-7]\n"));
  assert.deepEqual(checkModel(loadModel(path)).errors, ["parts/api.yaml: node api: requirement REQ-7 is not in docs/reqs.md (renamed or removed?)"]);
});

test("check: mistakes in requirements: are named", () => {
  const errors = (repo: string, conf: string, files?: Record<string, string>, edit?: (s: string) => string) => checkModel(loadModel(shop(repo, conf, files, edit))).errors;
  assert.deepEqual(errors("req_e1", "requirements: [docs/reqs.md]"), ["requirements: must be a mapping (files, id, needed_on, not_on_map)"]);
  assert.match(errors("req_e2", 'requirements: { files: [docs/reqs.md], id: "REQ-(" }')[0], /^requirements: id is not a regular expression/);
  assert.deepEqual(errors("req_e3", `requirements:
  files: [docs/reqs.md, docs/gone.md, "nope:a.md"]
  need_on: {}
  needed_on: { tours: [ghost], kinds: [widget], steps: [x] }
  not_on_map: { REQ-1: "", REQ-77: Gone., REQ-2: Not shown. }`, undefined, onRefunds("    requirements: [REQ-2]\n    anchors: { requirements: [REQ-1] }\n")), [
    'requirements: "need_on" is not one of files, id, needed_on, not_on_map',
    "requirements: docs/gone.md matches no Markdown, YAML or JSON file in the repo (moved, renamed, deleted, or not tracked by git)",
    'requirements: unknown repo "nope" in nope:a.md',
    "node refunds: requirements go on the block itself, not under anchors",
    "requirements: not_on_map REQ-1 needs a reason",
    "requirements: not_on_map REQ-77 is not in docs/reqs.md, docs/gone.md, nope:a.md (renamed or removed?)",
    "requirements: not_on_map REQ-2: node refunds names it, so it is on the map",
    'requirements: needed_on "steps" is not one of tours, kinds',
    'requirements: needed_on kind "widget" is not one of system, district, service, feature, component, module, data, person, repo, doc, step, start, end, input, output, decision, manual',
    'requirements: needed_on tours "ghost" matches no tour',
  ]);
  assert.deepEqual(errors("req_e4", "requirements: { files: [a.md, b.yaml, c.yaml] }", { "a.md": "# REQ-1 One\n", "b.yaml": "- { id: REQ-1, title: Again }\n- { id: REQ 2, title: Space }\n", "c.yaml": "REQ-3: Three\n" }), [
    "requirements: b.yaml: line 2: needs an id (with no spaces) and a title",
    "requirements: c.yaml: must be a list of { id, title }",
    "requirements: REQ-1 is defined twice, at a.md:1 and b.yaml:1",
  ]);
});

test("check: only files git tracks are read, and a source not on this machine is skipped, not broken", () => {
  const path = shop("req_git", 'requirements: { files: ["docs/*.md"] }');
  writeFileSync(join(path, "../docs/draft.md"), "# REQ-60 Not added to git yet\n");
  assert.ok(!readRequirements(loadModel(path)).list.some((r) => r.id === "REQ-60"));
  const away = shop("req_away", 'requirements: { files: ["specs:all.md"] }', {}, (s) => onRefunds("    requirements: [REQ-1]\n")(s).replace("title: shop }", "title: shop }\n  specs: { path: ../not-here }"));
  const r = checkModel(loadModel(away));
  assert.deepEqual([r.errors, r.skipped], [[], ["specs"]]);
});

const GAPS = `requirements:
  files: [docs/reqs.md]
  needed_on: { tours: ["one-*"], kinds: [feature, service] }
  not_on_map: { REQ-3: The till prints it., REQ-13: A rule for every page., REQ-14: Done by hand. }
coverage: [{ repo: REPO, include: ["docs/**"] }]`;
const run = (path: string, ...a: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, "..", "scripts", "check-model.ts"), ...a], { encoding: "utf8", env: { ...process.env, FRAKTUL_MODEL: path } });

test("check: lists requirements nothing names and blocks and steps that name none; --strict fails on them", () => {
  const path = shop("req_gaps", GAPS.replace("REPO", "req_gaps"), undefined, onRefunds("    requirements: [REQ-10, REQ-10]\n"));
  const r = checkModel(loadModel(path));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.unmentioned.files, [], "the file requirements are read from counts as mentioned");
  assert.deepEqual(r.requirements!.unplaced.map((x) => x.id), ["REQ-1", "REQ-2", "REQ-11"]);
  assert.deepEqual(r.requirements!.notOnMap.map((x) => x.id), ["REQ-3", "REQ-13", "REQ-14"]);
  assert.deepEqual(r.requirements!.unsourced, { blocks: ["api"], steps: [{ tour: "one-order", step: 1 }] });
  const plain = run(path);
  assert.equal(plain.status, 0, plain.stdout + plain.stderr);
  assert.match(plain.stdout, /7 requirements: 1 on the map, 3 left off on purpose, 3 not on the map yet\n {2}requirement {2}REQ-1 Take a card payment {2}\(docs\/reqs\.md:5\)/);
  assert.match(plain.stdout, /No requirement named, where needed_on asks for one \(1 block, 1 tour step\):\n {2}block {2}api: API\n {2}step {3}one-order stop 1 \(checkout\): The customer checks out/);
  assert.equal(run(path, "--strict").status, 1);
});

test("check: --strict passes when every gap is filled or has its reason; a reason must be one", () => {
  const fill = (step: string) => (s: string) => onStep(step)(onRefunds("    requirements: [REQ-1, REQ-2, REQ-10, REQ-11]\n")(s));
  const conf = GAPS.replace("feature, service", "feature");
  const ok = run(shop("req_full", conf.replace("REPO", "req_full"), undefined, fill("        no_requirement: It only says where we are.\n")), "--strict");
  assert.equal(ok.status, 0, ok.stdout);
  const bad = shop("req_both", conf.replace("REPO", "req_both"), undefined, fill('        requirements: [REQ-1]\n        no_requirement: ""\n'));
  assert.deepEqual(checkModel(loadModel(bad)).errors, ["tour one-order step checkout: no_requirement needs a reason"]);
});

test("build: the page and fraktul.json carry each requirement with its places, its line and the gaps", async () => {
  const edit = (s: string) => onStep("        requirements: REQ-1\n")(onRefunds("    requirements: [REQ-1, REQ-10]\n")(s)).replace("title: shop }", 'title: shop, github: you/shop }');
  const model = loadModel(shop("req_build", GAPS.replace("REPO", "req_build"), undefined, edit));
  const site = await buildSite(model);
  const one = site.requirements!.list[0];
  assert.deepEqual([one.key, one.blocks, one.steps, one.reason], ["req:REQ-1", ["refunds"], [{ tour: "one-order", step: 1 }], null]);
  assert.equal(one.url, "https://github.com/you/shop/blob/HEAD/docs/reqs.md?plain=1#L5");
  assert.deepEqual(site.requirements!.needed, { blocks: ["api"], steps: [] });
  assert.deepEqual(site.live.blocks.requirements.list!.slice(0, 3).map((x) => [x.label, x.note, x.key]), [
    ["REQ-1 Take a card payment", "2 places", "req:REQ-1"], ["REQ-2 A declined card keeps the cart.", "not on the map yet", "req:REQ-2"], ["REQ-3 Send a receipt", "left off on purpose", "req:REQ-3"],
  ]);
  const map = mapJson(site, model);
  assert.equal(map.version, 2);
  assert.deepEqual(map.blocks.map((b) => b.requirements), [[], [], ["REQ-1", "REQ-10"]]);
  assert.deepEqual(map.tours[0].steps[0].requirements, ["REQ-1"]);
  assert.deepEqual(map.requirements![2], { id: "REQ-3", key: "req:REQ-3", title: "Send a receipt", repo: "req_build", path: "docs/reqs.md", line: 16, blocks: [], steps: [], reason: "The till prints it.", url: "https://github.com/you/shop/blob/HEAD/docs/reqs.md?plain=1#L16", link: "req%3AREQ-3" });

  // fraktul query and show find a requirement by its id, by its words, and by what names it.
  assert.equal(search(map, "REQ-1")[0].key, "req:REQ-1");
  assert.equal(search(map, "refund within 30 days", { kinds: ["requirement"] })[0].key, "req:REQ-10");
  assert.ok(search(map, "REQ-10").some((h) => h.key === "node:refunds"), "a block is found by the requirement it names");
  assert.deepEqual(["REQ-1", "req:REQ-1", "req-1", "REQ-999"].map((t) => resolve(map, t)), ["req:REQ-1", "req:REQ-1", "req:REQ-1", null]);
  const text = formatShow(show(map, "REQ-1"));
  assert.match(text, /^REQ-1 Take a card payment {2}\[requirement in req_build:docs\/reqs\.md, line 5\]/);
  assert.match(text, /Named in 2 places[\s\S]*Blocks:\n {2}refunds: Refunds[\s\S]*Tour stops:\n {2}Follow one order, stop 1: The customer checks out/);
  assert.match(formatShow(show(map, "REQ-3")), /Left off the map on purpose: The till prints it\./);
  assert.match(formatShow(show(map, "refunds")), /Requirements:\n {2}REQ-1 {2}\(fraktul show req:REQ-1\)/);
  assert.match(formatShow(show(map, "tour:one-order/1")), /From: REQ-1/);
});

test("build: a private repo keeps its requirements' titles out, and a public build their links", async () => {
  const model = loadModel(shop("req_private", "requirements: { files: [docs/reqs.md] }", undefined, (s) => s.replace("title: shop }", "title: shop, private: true, github: you/shop }")));
  const site = await buildSite(model);
  assert.deepEqual([site.requirements!.list[0].id, site.requirements!.list[0].title], ["REQ-1", ""]);
  assert.ok(!JSON.stringify(site).includes("Take a card payment"));
  process.env.FRAKTUL_PUBLIC = "1";
  try { assert.equal((await buildSite(model)).requirements!.list[0].url, null); } finally { delete process.env.FRAKTUL_PUBLIC; }
});

test("a model without requirements: nothing about them in the report, the page's data, fraktul.json or the output", async () => {
  const path = tinyShop("req_off", { "docs/reqs.md": DOC });
  const model = loadModel(path), site = await buildSite(model), map = mapJson(site, model), report = checkModel(model);
  for (const [what, x] of Object.entries({ report, site, map })) assert.doesNotMatch(JSON.stringify(x), /requirement/i, what);
  assert.equal(map.version, 1);
  assert.doesNotMatch(run(path).stdout, /requirement/i);
  assert.deepEqual(search(map, "REQ-1", { kinds: ["requirement"] }), []);
});

test("source links: a line in a Markdown file asks the host for the text, where lines exist", () => {
  const url = (kind: "github" | "gitlab" | "gitea", path: string, line?: number) => sourceUrl({ kind, web: "https://h/o/r", label: "" }, path, "abc", line);
  assert.equal(url("github", "docs/a.md", 3), "https://h/o/r/blob/abc/docs/a.md?plain=1#L3");
  assert.equal(url("gitlab", "docs/a.md", 3), "https://h/o/r/-/blob/abc/docs/a.md?plain=1#L3");
  assert.equal(url("gitea", "docs/a.md", 3), "https://h/o/r/src/commit/abc/docs/a.md?display=source#L3");
  assert.equal(url("github", "docs/a.md"), "https://h/o/r/blob/abc/docs/a.md");
  assert.equal(url("github", "src/a.ts", 3), "https://h/o/r/blob/abc/src/a.ts#L3");
});
