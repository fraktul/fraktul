// What the build reads from the repos into the page (src/lib/build.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { buildSite, isBinary } from "../src/lib/build.ts";
import { loadModel } from "../src/lib/model.ts";
import { tinyShop } from "./tiny.ts";

test("isBinary: a NUL byte near the start means not text", () => {
  assert.equal(isBinary(Buffer.from("plain text\n")), false);
  assert.equal(isBinary(Buffer.from("café ✓\n")), false);
  assert.equal(isBinary(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00])), true);
});

test("build: a picture or PDF an anchor names has no lines and no excerpt; a text file keeps both", async () => {
  const path = tinyShop("binary_files", { "docs/logo.png": "\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR", "docs/notes.md": "# Notes\nOne line.\n" });
  const part = path.replace(/model\.yaml$/, "parts/api.yaml");
  writeFileSync(part, readFileSync(part, "utf8").replace("files: [src/api/orders.ts]", "files: [src/api/orders.ts, docs/logo.png, docs/notes.md]"));
  const site = await buildSite(loadModel(path));
  const png = site.files["file:binary_files:docs/logo.png"], md = site.files["file:binary_files:docs/notes.md"];
  assert.ok(png?.exists, "the picture is still listed");
  assert.equal(png.lines, 0);
  assert.equal(png.excerpt, undefined);
  assert.equal(md.excerpt, "# Notes\nOne line.\n");
  assert.equal(md.lines, 3);
});

test("build: a file name cannot carry a Mermaid directive or comment into a diagram", async () => {
  // Mermaid reads %%{init: …}%% as its configuration wherever it stands, even inside a quoted label, and %% as a
  // comment. A file in a mapped repo can be named anything, so the percent signs go in as entities.
  const evil = "src/api/x%%{init_{'themeCSS'_'.panel{display_none}'}}%%.ts";
  const path = tinyShop("directive_name", { [evil]: "export function evil() { return 1; }\n" });
  const part = path.replace(/model\.yaml$/, "parts/api.yaml");
  writeFileSync(part, readFileSync(part, "utf8").replace("files: [src/api/orders.ts]", `files: [src/api/orders.ts, "${evil}"]`));
  const site = await buildSite(loadModel(path));
  assert.ok(site.files[`file:directive_name:${evil}`]?.exists, "the file is on the map");
  // What Mermaid is given: each line's text and the shape (with its label) of each box on it.
  const drawn = Object.values(site.diagrams).flatMap((d) => d.lines.map((l) => l.t + l.tok.map((t) => t.shape + t.cls).join(" "))).join("\n");
  assert.ok(drawn.includes("#37;#37;{init_"), "its name is drawn, with the percent signs as entities");
  assert.ok(!drawn.includes("%%"), "no diagram text holds %%");
});

test("a named handoff into code does not turn imports and calls into a workflow", async () => {
  const model = loadModel(tinyShop("code_flow"));
  model.nodes.shop.diagram = "flowchart LR\nweb -->|Order| api";
  const code = (await buildSite(model)).diagrams["node:api"];
  assert.ok(code.generated);
  assert.deepEqual(code.ids, Object.keys(code.targets));
});
