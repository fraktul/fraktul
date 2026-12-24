// The 3D view's label colours against the shapes a label can stand in front of (src/pages/css/tokens.css).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/pages/css/tokens.css", import.meta.url), "utf8");
const tokens = Object.fromEntries([...css.matchAll(/--(space-[\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = (c: number[]) => { const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a: number[], b: number[]) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

test("3D labels: both lines pass AA on the sky and in front of every colour of shape", () => {
  // A shape's face is its colour dimmed, with its outline and glow on top. Read from a screenshot, the brightest
  // faces came to 0.37 of the colour (the Model file cylinder, a feature piece); 0.4 leaves a little room above that.
  const FACE = 0.4;
  const bodies = ["code", "model", "human", "data", "ext", "fn", "file", "district", "plain", "planned", "focus"];
  for (const label of ["space-label", "space-label-2"]) {
    assert.ok(ratio(rgb(tokens[label]), rgb(tokens["space-bg"])) >= 4.5, `${label} on the sky`);
    for (const b of bodies) {
      assert.ok(tokens[`space-${b}`], `--space-${b} is still a token`);
      const face = rgb(tokens[`space-${b}`]).map((v) => v * FACE);
      const r = ratio(rgb(tokens[label]), face);
      assert.ok(r >= 4.5, `${label} in front of a ${b} shape is ${r.toFixed(2)}:1`);
    }
  }
});
