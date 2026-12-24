// The 3D view's label colours on the plate drawn behind every label (src/pages/css/tokens.css, .space-label).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/pages/css/tokens.css", import.meta.url), "utf8");
const explorer = readFileSync(new URL("../src/pages/css/explorer.css", import.meta.url), "utf8");
const hex = (name: string) => { const m = css.match(new RegExp(`--${name}:\\s*#([0-9a-f]{6})`)); assert.ok(m, `--${name} is a colour`); return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)); };
const lum = (c: number[]) => { const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a: number[], b: number[]) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

test("3D labels: both lines pass AA on their plate, whatever stands behind it", () => {
  // A label can stand in front of a dim face, a lit window, a glow or a full-colour edge, so the claim is made for
  // the worst thing there could be behind the plate: white. It covers a label at full strength; one fading out
  // with distance, or dimmed during a tour, is meant to recede.
  const back = css.match(/--space-label-back:\s*rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/);
  assert.ok(back, "--space-label-back is an rgba colour");
  assert.match(explorer, /\.space-label \{[^}]*background: var\(--space-label-back\)/, "the label is drawn on its plate");
  assert.match(explorer, /\.space-label small \{[^}]*color: var\(--space-label-2\)/, "the small line takes its colour from the token");
  const a = Number(back[4]);
  const plate = [1, 2, 3].map((i) => Number(back[i]) * a + 255 * (1 - a));
  for (const name of ["space-label", "space-label-2", "space-focus"]) {
    const r = ratio(hex(name), plate);
    assert.ok(r >= 4.5, `--${name} on the plate over white is ${r.toFixed(2)}:1`);
  }
});
