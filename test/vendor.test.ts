import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { FONTS } from "../src/lib/fonts.ts";
import { VENDORED, vendorSource } from "../src/lib/vendor.ts";

test("vendor: Mermaid, three.js and every font are found in this repository's node_modules", () => {
  assert.deepEqual(VENDORED.map((v) => v.to), ["mermaid.min.js", "three.module.min.js", ...FONTS.map((f) => `fonts/${f.file}`)]);
  for (const v of VENDORED) assert.ok(statSync(vendorSource(v)).size > 1000, `${v.to} is missing or empty`);
});

test("vendor: fraktul's own copy wins over the installed package (the npm package has no such packages installed)", () => {
  const own = mkdtempSync(join(tmpdir(), "fraktul-vendor-"));
  mkdirSync(join(own, "fonts"));
  for (const v of VENDORED) writeFileSync(join(own, v.to), "own");
  for (const v of VENDORED) assert.equal(vendorSource(v, own), join(own, v.to));
  // A copy that is not there falls back to the package, file by file.
  const empty = mkdtempSync(join(tmpdir(), "fraktul-vendor-"));
  for (const v of VENDORED) { const p = vendorSource(v, empty); assert.ok(p.includes("node_modules") && existsSync(p), p); }
});
