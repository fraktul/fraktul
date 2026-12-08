// How the map's data gets into its page: inside it while it fits, else in fraktul-data.js beside it (src/lib/pagedata.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { DATA_FILE_TAG, dataFileScript, dataFileSrc, fitsInPage } from "../src/lib/pagedata.ts";
import { tinyShop } from "./tiny.ts";

test("page data: it fits while Bascik's result, measured as JSON, stays under the cap Bascik gives the script", () => {
  const cap = { BASCIK_DIRECTIVE_MAX_BYTES: String(200 * 1024) };
  assert.equal(fitsInPage("x".repeat(100 * 1024), cap), true);
  assert.equal(fitsInPage("x".repeat(190 * 1024), cap), false, "the margin for Bascik's envelope is kept");
  // Every quote takes two bytes once Bascik writes the result as JSON: 60 KiB of quotes is 120 KiB.
  assert.equal(fitsInPage('"'.repeat(60 * 1024), { BASCIK_DIRECTIVE_MAX_BYTES: String(160 * 1024) }), false);
  assert.equal(fitsInPage("x".repeat(9 * 1024 * 1024), {}), true, "10 MiB when Bascik does not say");
  assert.equal(fitsInPage("x".repeat(10 * 1024 * 1024), {}), false);
  assert.equal(fitsInPage("x", { FRAKTUL_DATA_FILE: "1" }), false, "FRAKTUL_DATA_FILE=1 always uses the file");
  assert.equal(fitsInPage("x", { FRAKTUL_DATA_FILE: "0" }), true);
});

test("page data: the file gives back the same data, holds no <, and its version follows the data", () => {
  const data = { title: "</script><b>", odd: "a b\\\"c", ["__proto__"]: { kept: true } };
  const json = JSON.stringify(data);
  const script = dataFileScript(json);
  assert.ok(!script.includes("<"), "safe inside a <script> as it is");
  const ctx: { globalThis?: unknown; fraktulData?: unknown } = {};
  ctx.globalThis = ctx;
  runInNewContext(script, ctx);
  assert.deepEqual(JSON.stringify(ctx.fraktulData), json);
  assert.ok(Object.hasOwn(ctx.fraktulData as object, "__proto__"), "__proto__ stays an ordinary key");
  assert.match(dataFileSrc(json), /^fraktul-data\.js\?v=[0-9a-f]{12}$/);
  assert.equal(dataFileSrc(json), dataFileSrc(json));
  assert.notEqual(dataFileSrc(json), dataFileSrc(json.replace("kept", "gone")));
  assert.ok(DATA_FILE_TAG.test(`<script src="${dataFileSrc(json)}"></script>`));
});

const fraktul = (env: Record<string, string>, ...a: string[]) => spawnSync(process.execPath, ["bin/fraktul.ts", ...a], { encoding: "utf8", env: { ...process.env, ...env } });

test("page data: a build that uses the file has an empty block, a tag for this data's version, and the artifact takes the file in", () => {
  const model = tinyShop("page_data_file");
  const out = mkdtempSync(join(tmpdir(), "fraktul-datafile-"));
  const r = fraktul({ FRAKTUL_DATA_FILE: "1" }, "artifact", model, "--out", out);
  assert.equal(r.status, 0, r.stderr);
  const page = readFileSync(join(out, "index.html"), "utf8");
  const file = readFileSync(join(out, "fraktul-data.js"), "utf8");
  assert.match(page, /<script type="application\/json" id="[^"]+" data-file><\/script>/);
  const ctx: { globalThis?: unknown; fraktulData?: any } = {};
  ctx.globalThis = ctx;
  runInNewContext(file, ctx);
  assert.equal(ctx.fraktulData.meta.title, "Demo shop");
  assert.ok(ctx.fraktulData.fns["fn:page_data_file:src/api/orders.ts#createOrder"].code.includes("charge(cart)"));
  assert.ok(page.includes(`<script src="${dataFileSrc(JSON.stringify(ctx.fraktulData))}"></script>`), "the tag names this file's version");
  const artifact = readFileSync(join(out, "artifact.html"), "utf8");
  assert.ok(!DATA_FILE_TAG.test(artifact), "an Artifact loads nothing beside it");
  assert.ok(artifact.includes(file.trim()));

  // Built again without it, the data is back inside the page and the old file is gone.
  const r2 = fraktul({ FRAKTUL_DATA_FILE: "" }, "build", model, "--out", out);
  assert.equal(r2.status, 0, r2.stderr);
  assert.ok(!existsSync(join(out, "fraktul-data.js")));
  assert.ok(readFileSync(join(out, "index.html"), "utf8").includes("charge(cart)"));

  // `fraktul build` starts from an empty folder, but `fraktul dev` rebuilds into the one it has: the post-build
  // script itself must take away a file left from a build whose data did not fit.
  writeFileSync(join(out, "fraktul-data.js"), "globalThis.fraktulData = {};\n");
  const r3 = spawnSync(process.execPath, ["scripts/copy-media.ts"], { encoding: "utf8", env: { ...process.env, FRAKTUL_DATA_FILE: "", FRAKTUL_MODEL: model, BASCIK_OUT_DIR: out } });
  assert.equal(r3.status, 0, r3.stderr);
  assert.ok(!existsSync(join(out, "fraktul-data.js")), "the post-build script takes the old file away");
});
