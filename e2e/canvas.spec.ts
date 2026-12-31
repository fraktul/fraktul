import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { box, centre, glideTo, MAP, openMap, openWith } from "./map.ts";

// The canvas and the controls around it: zoom (buttons, keys, wheel and trackpad), drag to pan, the theme and style
// switches, the legend, the details panel toggle, refitting when the window changes, and touch.

/** The diagram on the canvas (the board's svg, not a card's preview). */
const diagram = (page: Page) => page.locator('[data-testid="fraktul-map-canvas"] > div:first-child > svg');
const canvasBox = async (page: Page) => (await page.getByTestId("fraktul-map-canvas").boundingBox())!;

/** Where the diagram sits: its translate (in canvas pixels) and scale, as the map applied them. */
async function zoomOf(page: Page): Promise<{ x: number; y: number; s: number }> {
  const t = await diagram(page).evaluate((s) => (s as SVGSVGElement).style.transform);
  const m = t.match(/translate\(([-\d.e]+)px(?:,\s*([-\d.e]+)px)?\)\s*scale\(([-\d.e]+)\)/);
  expect(m, `transform "${t}"`).not.toBeNull();
  return { x: Number(m![1]), y: Number(m![2] ?? 0), s: Number(m![3]) };
}

/** The diagram point (in its own units) under a page point: what zooming around that point must keep in place. */
async function under(page: Page, p: { x: number; y: number }) {
  const z = await zoomOf(page), c = await canvasBox(page);
  return { u: (p.x - c.x - z.x) / z.s, v: (p.y - c.y - z.y) / z.s };
}

/** The whole diagram is inside the canvas, and centred across it. */
async function expectFitted(page: Page) {
  await expect.poll(async () => {
    const d = (await diagram(page).boundingBox())!, c = await canvasBox(page);
    const inside = d.x >= c.x - 1 && d.y >= c.y - 1 && d.x + d.width <= c.x + c.width + 1 && d.y + d.height <= c.y + c.height + 1;
    const centred = Math.abs(d.x + d.width / 2 - (c.x + c.width / 2)) <= 2;
    return inside && centred;
  }, { message: "the diagram fits the canvas" }).toBe(true);
}

/** A point on the canvas with no box under it (the top-left corner, clear of the legend). */
async function emptySpot(page: Page) {
  const c = await canvasBox(page);
  return { x: c.x + 40, y: c.y + 40 };
}

async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }, steps = 12) {
  await page.mouse.move(from.x, from.y, { steps: 5 });
  await page.mouse.down();
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps });
  await page.mouse.up();
}

async function reloadMap(page: Page) {
  await page.reload();
  await expect(page.getByTestId("fraktul-map-canvas").locator("svg g.node").first()).toBeVisible();
}

/** The fill a box is drawn with, which follows the theme and style. */
const boxFill = (page: Page, label: string) =>
  box(page, label).evaluate((g) => getComputedStyle(g.querySelector(".label-container, rect, polygon, path")!).fill);
const canvasBg = (page: Page) => page.getByTestId("fraktul-map-canvas").evaluate((c) => getComputedStyle(c).backgroundColor);

test.describe("zoom", () => {
  test("+ zooms in and − zooms out around the middle of the canvas; Fit puts the whole diagram back", async ({ page }) => {
    await openMap(page);
    await expectFitted(page);
    const fitted = await zoomOf(page), c = await canvasBox(page);
    const mid = { x: c.x + c.width / 2, y: c.y + c.height / 2 };
    const before = await under(page, mid);
    await page.getByTestId("fraktul-map-zoom-in").click();
    const z1 = await zoomOf(page);
    expect(z1.s).toBeCloseTo(fitted.s * 1.25, 4);
    const after = await under(page, mid);
    expect(after.u).toBeCloseTo(before.u, 1);
    expect(after.v).toBeCloseTo(before.v, 1);
    await page.getByTestId("fraktul-map-zoom-in").click();
    expect((await zoomOf(page)).s).toBeCloseTo(fitted.s * 1.25 * 1.25, 4);
    await page.getByTestId("fraktul-map-zoom-out").click();
    expect((await zoomOf(page)).s).toBeCloseTo(fitted.s * 1.25, 4);
    await page.getByTestId("fraktul-map-zoom-out").click();
    await page.getByTestId("fraktul-map-zoom-out").click();
    expect((await zoomOf(page)).s).toBeCloseTo(fitted.s * 0.8, 4);
    await page.getByTestId("fraktul-map-zoom-fit").click();
    expect(await zoomOf(page)).toEqual(fitted);
    await expectFitted(page);
  });

  test("zoom stops at 4x in and 0.1x out", async ({ page }) => {
    await openMap(page);
    for (let i = 0; i < 12; i++) await page.getByTestId("fraktul-map-zoom-in").click();
    expect((await zoomOf(page)).s).toBeCloseTo(4, 5);
    for (let i = 0; i < 30; i++) await page.getByTestId("fraktul-map-zoom-out").click();
    expect((await zoomOf(page)).s).toBeCloseTo(0.1, 5);
  });

  test("the 0 key fits the diagram, as the Fit button's title says", async ({ page }) => {
    await openMap(page);
    await expect(page.getByTestId("fraktul-map-zoom-fit")).toHaveAttribute("title", /\(0\)/);
    const fitted = await zoomOf(page);
    await page.getByTestId("fraktul-map-zoom-in").click();
    await drag(page, await emptySpot(page), { x: 80, y: 50 });
    expect(await zoomOf(page)).not.toEqual(fitted);
    await page.keyboard.press("0");
    expect(await zoomOf(page)).toEqual(fitted);
  });

  test("typing 0 in the search box types it and leaves the zoom alone", async ({ page }) => {
    await openMap(page);
    await page.getByTestId("fraktul-map-zoom-in").click();
    const zoomed = await zoomOf(page);
    const search = page.getByTestId("fraktul-map-search");
    await search.click();
    await page.keyboard.type("0");
    await expect(search).toHaveValue("0");
    expect(await zoomOf(page)).toEqual(zoomed);
  });

  test("the + and - keys zoom in and out", async ({ page }) => {
    await openMap(page);
    const s = (await zoomOf(page)).s;
    await page.keyboard.press("+");
    await expect.poll(async () => (await zoomOf(page)).s).toBeGreaterThan(s);
    await page.keyboard.press("-");
    await page.keyboard.press("-");
    await expect.poll(async () => (await zoomOf(page)).s).toBeLessThan(s);
  });
});

test.describe("wheel and trackpad", () => {
  test("scrolling up zooms in and scrolling down zooms out, around the pointer", async ({ page }) => {
    await openMap(page);
    const c = await canvasBox(page);
    const p = { x: c.x + 220, y: c.y + 160 };
    await page.mouse.move(p.x, p.y, { steps: 5 });
    const s0 = (await zoomOf(page)).s, before = await under(page, p);
    await page.mouse.wheel(0, -100);
    await expect.poll(async () => (await zoomOf(page)).s).toBeCloseTo(s0 * Math.exp(0.22), 3);
    const after = await under(page, p);
    expect(after.u).toBeCloseTo(before.u, 1);
    expect(after.v).toBeCloseTo(before.v, 1);
    await page.mouse.wheel(0, 200);
    await expect.poll(async () => (await zoomOf(page)).s).toBeCloseTo(s0 * Math.exp(-0.22), 3);
    const back = await under(page, p);
    expect(back.u).toBeCloseTo(before.u, 1);
    expect(back.v).toBeCloseTo(before.v, 1);
    // The page itself never scrolls: the wheel belongs to the map.
    expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
  });

  test("a sideways or two-finger diagonal scroll pans the diagram without zooming", async ({ page }) => {
    await openMap(page);
    const c = await canvasBox(page);
    await page.mouse.move(c.x + 220, c.y + 160, { steps: 5 });
    const z0 = await zoomOf(page);
    await page.mouse.wheel(60, 0);
    await expect.poll(async () => (await zoomOf(page)).x).toBeCloseTo(z0.x - 60, 3);
    expect((await zoomOf(page)).s).toBe(z0.s);
    await page.mouse.wheel(30, 40);
    await expect.poll(async () => (await zoomOf(page)).y).toBeCloseTo(z0.y - 40, 3);
    const z = await zoomOf(page);
    expect(z.x).toBeCloseTo(z0.x - 90, 3);
    expect(z.s).toBe(z0.s);
  });

  test("Shift with the wheel pans up and down instead of zooming", async ({ page }) => {
    await openMap(page);
    const c = await canvasBox(page);
    await page.mouse.move(c.x + 220, c.y + 160, { steps: 5 });
    const z0 = await zoomOf(page);
    await page.keyboard.down("Shift");
    await page.mouse.wheel(0, 50);
    await page.keyboard.up("Shift");
    await expect.poll(async () => (await zoomOf(page)).y).toBeCloseTo(z0.y - 50, 3);
    expect((await zoomOf(page)).s).toBe(z0.s);
  });

  for (const key of ["Control", "Meta"]) {
    test(`a trackpad pinch (the wheel with ${key}) zooms, even when it is mostly sideways`, async ({ page }) => {
      await openMap(page);
      const c = await canvasBox(page);
      const p = { x: c.x + 300, y: c.y + 200 };
      await page.mouse.move(p.x, p.y, { steps: 5 });
      const z0 = await zoomOf(page), before = await under(page, p);
      await page.keyboard.down(key);
      await page.mouse.wheel(40, -50);
      await page.keyboard.up(key);
      await expect.poll(async () => (await zoomOf(page)).s).toBeCloseTo(z0.s * Math.exp(0.11), 3);
      const after = await under(page, p);
      expect(after.u).toBeCloseTo(before.u, 1);
      expect(after.v).toBeCloseTo(before.v, 1);
    });
  }

  // The card is placed beside the box as it was; as the box grows it could end up on top of it.
  test("zooming with the wheel while a card is open never leaves the card over its box", async ({ page }) => {
    await openMap(page);
    const peek = page.getByTestId("fraktul-map-peek");
    const target = box(page, "Model file");
    await glideTo(page, target);
    await expect(peek).toBeVisible();
    await page.mouse.wheel(0, -300);
    await expect.poll(async () => {
      if (!(await peek.isVisible())) return 0;
      const b = (await target.boundingBox())!, p = (await peek.boundingBox())!;
      return Math.max(0, Math.min(b.x + b.width, p.x + p.width) - Math.max(b.x, p.x)) * Math.max(0, Math.min(b.y + b.height, p.y + p.height) - Math.max(b.y, p.y));
    }, { message: "card area over its box" }).toBe(0);
  });
});

test.describe("drag to pan", () => {
  test("dragging empty canvas moves the diagram with the pointer, with a grabbing cursor while it moves", async ({ page }) => {
    await openMap(page);
    const canvas = page.getByTestId("fraktul-map-canvas");
    await expect(canvas).toHaveCSS("cursor", "grab");
    const z0 = await zoomOf(page), from = await emptySpot(page);
    await page.mouse.move(from.x, from.y, { steps: 5 });
    await page.mouse.down();
    await page.mouse.move(from.x + 120, from.y + 70, { steps: 15 });
    await expect(canvas).toHaveCSS("cursor", "grabbing");
    let z = await zoomOf(page);
    expect(z.x).toBeCloseTo(z0.x + 120, 3);
    expect(z.y).toBeCloseTo(z0.y + 70, 3);
    expect(z.s).toBe(z0.s);
    await page.mouse.up();
    await expect(canvas).toHaveCSS("cursor", "grab");
    // Once the button is up, moving the mouse no longer drags.
    await page.mouse.move(from.x, from.y, { steps: 10 });
    z = await zoomOf(page);
    expect(z.x).toBeCloseTo(z0.x + 120, 3);
    expect(z.y).toBeCloseTo(z0.y + 70, 3);
  });

  test("a drag released outside the canvas ends there", async ({ page }) => {
    await openMap(page);
    const z0 = await zoomOf(page), from = await emptySpot(page), c = await canvasBox(page);
    await page.mouse.move(from.x, from.y, { steps: 5 });
    await page.mouse.down();
    // Up into the top bar, and let go there.
    await page.mouse.move(from.x + 60, c.y - 30, { steps: 15 });
    await page.mouse.up();
    const z = await zoomOf(page);
    expect(z.x).toBeCloseTo(z0.x + 60, 3);
    await page.mouse.move(from.x + 200, from.y + 200, { steps: 10 });
    expect(await zoomOf(page)).toEqual(z);
  });

  test("a drag that starts on a box pans the map and does not open the box", async ({ page }) => {
    await openMap(page);
    const url = page.url(), z0 = await zoomOf(page);
    await drag(page, await centre(box(page, "Model file")), { x: 90, y: 0 });
    expect((await zoomOf(page)).x).toBeCloseTo(z0.x + 90, 3);
    await page.waitForTimeout(100);
    expect(page.url()).toBe(url);
    await expect(page.getByTestId("fraktul-map-back")).toBeDisabled();
    // A plain click on the same box still opens it.
    await box(page, "Model file").click();
    await expect(page).toHaveURL(/#model-file$/);
  });

  test("a click that wobbles a few pixels is still a click", async ({ page }) => {
    await openMap(page);
    await drag(page, await centre(box(page, "Model file")), { x: 2, y: 2 }, 3);
    await expect(page).toHaveURL(/#model-file$/);
  });

  test("dragging hides the hover card, and it does not come back when the drag ends on the box", async ({ page }) => {
    await openMap(page);
    const peek = page.getByTestId("fraktul-map-peek");
    const target = box(page, "Model file");
    await glideTo(page, target);
    await expect(peek).toBeVisible();
    const p = await centre(target);
    await page.mouse.down();
    await page.mouse.move(p.x + 40, p.y + 25, { steps: 10 });
    await expect(peek).toBeHidden();
    await page.mouse.up();
    // The box moved with the pointer, so the pointer is still on it; the card's show delay (380 ms) must not
    // bring it back.
    await page.waitForTimeout(700);
    await expect(peek).toBeHidden();
  });

  // The box moves along under the pointer, so a card still waiting to show would appear mid-drag.
  test("a drag started on a box before its card appears never shows the card", async ({ page }) => {
    await openMap(page);
    const peek = page.getByTestId("fraktul-map-peek");
    const target = box(page, "Model file");
    await glideTo(page, target, 4);
    const p = await centre(target);
    await page.mouse.down();
    await page.mouse.move(p.x + 40, p.y + 20, { steps: 10 });
    await page.waitForTimeout(700);
    await expect(peek).toBeHidden();
    await page.mouse.up();
  });

  test("dragging on the legend does not pan the map", async ({ page }) => {
    await openMap(page);
    const z0 = await zoomOf(page);
    await drag(page, await centre(page.getByTestId("fraktul-map-canvas").getByLabel("Legend")), { x: 100, y: -60 });
    expect(await zoomOf(page)).toEqual(z0);
  });
});

test.describe("theme", () => {
  test("the theme button switches to dark and back, kept for the session and redrawing the diagram", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openMap(page);
    const html = page.locator("html"), btn = page.getByTestId("fraktul-map-theme");
    await expect(html).not.toHaveAttribute("data-theme", /.*/);
    await expect(btn).toHaveText("☀");
    await expect(btn).toHaveAttribute("title", "Switch to dark");
    const lightFill = await boxFill(page, "Model file"), lightBg = await canvasBg(page);

    await btn.click();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(btn).toHaveText("☾");
    await expect(btn).toHaveAttribute("title", "Switch to light");
    expect(await page.evaluate(() => sessionStorage.getItem("fraktul-theme"))).toBe("dark");
    await expect.poll(() => canvasBg(page)).not.toBe(lightBg);
    // Mermaid draws with colours read at render time, so the diagram is redrawn in the dark ones.
    await expect.poll(() => boxFill(page, "Model file")).not.toBe(lightFill);
    const darkFill = await boxFill(page, "Model file");

    await reloadMap(page);
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(btn).toHaveText("☾");
    expect(await boxFill(page, "Model file")).toBe(darkFill);

    // Back to what the system says: the choice goes back to the system, nothing is kept.
    await btn.click();
    await expect(html).not.toHaveAttribute("data-theme", /.*/);
    await expect(btn).toHaveText("☀");
    expect(await page.evaluate(() => sessionStorage.getItem("fraktul-theme"))).toBeNull();
    await expect.poll(() => boxFill(page, "Model file")).toBe(lightFill);
  });

  test("the choice is for this tab's session only: a new tab follows the system", async ({ page, context }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openMap(page);
    await page.getByTestId("fraktul-map-theme").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const other = await context.newPage();
    await other.emulateMedia({ colorScheme: "light" });
    await openMap(other);
    await expect(other.locator("html")).not.toHaveAttribute("data-theme", /.*/);
    await expect(other.getByTestId("fraktul-map-theme")).toHaveText("☀");
    await other.close();
  });

  test("on a dark system it starts dark and the button switches to light", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await openMap(page);
    const html = page.locator("html"), btn = page.getByTestId("fraktul-map-theme");
    await expect(btn).toHaveText("☾");
    await expect(btn).toHaveAttribute("title", "Switch to light");
    await btn.click();
    await expect(html).toHaveAttribute("data-theme", "light");
    await expect(btn).toHaveText("☀");
    expect(await page.evaluate(() => sessionStorage.getItem("fraktul-theme"))).toBe("light");
  });

  test("with no choice made, the map follows the system as it changes; a choice made stays", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openMap(page);
    const btn = page.getByTestId("fraktul-map-theme");
    const lightFill = await boxFill(page, "Model file");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(btn).toHaveText("☾");
    await expect.poll(() => boxFill(page, "Model file")).not.toBe(lightFill);
    // Choose light while the system is dark, then the system goes light and dark again: light stays.
    await btn.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.emulateMedia({ colorScheme: "light" });
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(btn).toHaveText("☀");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect.poll(() => boxFill(page, "Model file")).toBe(lightFill);
  });
});

test.describe("style", () => {
  const metalShapes = (page: Page) => diagram(page).evaluate((svg) =>
    [...svg.querySelectorAll("g.node *")].filter((s) => /url\(["']?#fk-metal/.test((s as SVGElement).style.fill)).length);

  test("the style picker switches between Flat and Y2K, redraws the diagram, and is remembered", async ({ page }) => {
    // A level with plain boxes: the top level's are all coloured by what they are, and metal is for plain ones.
    await openMap(page, "chaining");
    const html = page.locator("html"), pick = page.getByTestId("fraktul-map-style");
    await expect(pick).toHaveValue("flat");
    await expect(html).toHaveAttribute("data-style", "flat");
    expect(await metalShapes(page)).toBe(0);
    await pick.selectOption({ label: "Y2K" });
    await expect(html).toHaveAttribute("data-style", "y2k");
    expect(await page.evaluate(() => localStorage.getItem("fraktul-style"))).toBe("y2k");
    // y2k gives district and plain boxes a brushed-metal fill when the diagram is redrawn.
    await expect.poll(() => metalShapes(page)).toBeGreaterThan(0);
    await expect(box(page, "A child block opens here")).toBeVisible();

    await reloadMap(page);
    await expect(html).toHaveAttribute("data-style", "y2k");
    await expect(pick).toHaveValue("y2k");
    await expect.poll(() => metalShapes(page)).toBeGreaterThan(0);

    await pick.selectOption({ label: "Flat" });
    await expect(html).toHaveAttribute("data-style", "flat");
    expect(await page.evaluate(() => localStorage.getItem("fraktul-style"))).toBe("flat");
    await expect.poll(() => metalShapes(page)).toBe(0);
  });

  test("a saved style from before y2k was named (chrome) opens as Y2K", async ({ page }) => {
    await page.addInitScript(() => { try { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("fraktul-style", "chrome"); sessionStorage.setItem("seeded", "1"); } } catch { /* */ } });
    await openMap(page);
    await expect(page.locator("html")).toHaveAttribute("data-style", "y2k");
    await expect(page.getByTestId("fraktul-map-style")).toHaveValue("y2k");
  });

  for (const scheme of ["light", "dark"] as const) {
    for (const style of ["flat", "y2k"]) {
      test(`${style} in ${scheme} draws every box, and the zoom keeps working`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.addInitScript((s) => localStorage.setItem("fraktul-style", s), style);
        await openMap(page);
        await expect(page.locator("html")).toHaveAttribute("data-style", style);
        for (const label of ["Model file", "Check", "Build the map", "Voice tours", "The map page", "Publish"]) await expect(box(page, label)).toBeVisible();
        await expectFitted(page);
        const s = (await zoomOf(page)).s;
        await page.getByTestId("fraktul-map-zoom-out").click();
        expect((await zoomOf(page)).s).toBeCloseTo(s * 0.8, 4);
      });
    }
  }
});

test.describe("legend", () => {
  const legend = (page: Page) => page.getByTestId("fraktul-map-canvas").getByLabel("Legend");

  test("the legend names what is on screen, nothing else, and sits in the canvas's bottom-left corner", async ({ page }) => {
    await openMap(page);
    const l = legend(page);
    await expect(l).toBeVisible();
    for (const t of ["a feature", "a person", "data", "click to open · hover to peek"]) await expect(l.getByText(t, { exact: true })).toBeVisible();
    // The top level has no service, model step, planned box or loose code box: the legend does not list them.
    for (const t of ["a service", "a model does it", "code", "planned", "a function"]) await expect(l.getByText(t, { exact: true })).toBeHidden();
    // A file's level is functions: the legend follows.
    await openMap(page, encodeURIComponent("file:fraktul:src/lib/check.ts"));
    await expect(l.getByText("a function", { exact: true })).toBeVisible();
    await expect(l.getByText("a feature", { exact: true })).toBeHidden();
    await openMap(page);
    const b = (await l.boundingBox())!, c = await canvasBox(page);
    expect(b.x - c.x).toBeCloseTo(12, 0);
    expect(c.y + c.height - (b.y + b.height)).toBeCloseTo(12, 0);
  });

  test("a block written as a plain box is drawn as what it is: a feature rounded and code-coloured, data in the data colour", async ({ page }) => {
    await openMap(page);
    // example/model.yaml writes these boxes with no shape or class; their kind (feature, data) gives both.
    for (const title of ["Check", "Build the map", "Publish"]) {
      await expect(box(page, title)).toHaveClass(/\bcode\b/);
      await expect(box(page, title)).toHaveClass(/\bis-feature\b/);
      expect(Number(await box(page, title).locator("rect").first().getAttribute("rx"))).toBeGreaterThan(0);
    }
    await expect(box(page, "Model file")).toHaveClass(/\bdata\b/);
    // A box with a colour class is the same size of text as any other (a stylesheet rule for source listings once shrank it).
    const size = (title: string) => box(page, title).locator("text").first().evaluate((e) => getComputedStyle(e).fontSize);
    expect(await size("Check")).toBe(await size("Model file"));
  });

  test("a block's stated kind decides how it is drawn, whatever words its title has", async ({ page }) => {
    // The boxes keep their labels; the blocks behind them get kinds and titles that pull the other way.
    await openWith(page, (S) => {
      Object.assign(S.nodes.check, { kind: "data", title: "User model" });
      Object.assign(S.nodes.publish, { kind: "person", title: "File checker" });
      Object.assign(S.nodes.build, { kind: "component", title: "User settings model" });
      Object.assign(S.nodes.voice, { kind: "component", title: "Event index" });
      Object.assign(S.nodes.page, { kind: "service", status: "external" });
    });
    await expect(box(page, "Check")).toHaveClass(/\bdata\b/);
    await expect(box(page, "Check")).not.toHaveClass(/\b(human|model|fn)\b/);
    await expect(box(page, "Publish")).toHaveClass(/\bhuman\b/);
    await expect(box(page, "Publish")).not.toHaveClass(/\bfile\b/);
    // A component is a code box: "user", "model", "event" and "index" in its title claim nothing.
    for (const title of ["Build the map", "Voice tours"]) {
      await expect(box(page, title)).toHaveClass(/\bcode\b/);
      await expect(box(page, title)).not.toHaveClass(/\b(human|model|data)\b/);
      await expect(box(page, title).locator("rect").first()).toBeAttached();
    }
    // Stored data has curved sides (a path).
    await expect(box(page, "Check").locator("path").first()).toBeAttached();
    // An outside service is an outside box, not a hexagon, and the legend does not promise a service.
    await expect(box(page, "The map page")).toHaveClass(/\bext\b/);
    await expect(box(page, "The map page")).not.toHaveClass(/\bis-service\b/);
    await expect(legend(page).getByText("a service", { exact: true })).toBeHidden();
  });

  test("a Mermaid directive in a title or a label is drawn as text and changes no colour", async ({ page }) => {
    await openMap(page);
    const fillOf = () => box(page, "Build the map").locator("rect").first().evaluate((r) => getComputedStyle(r).fill);
    const before = await fillOf();
    const directive = `%%{init: {"themeVariables": {"primaryColor": "#ff0000", "mainBkg": "#ff0000"}, "theme": "forest"}}%%`;
    const said: string[] = [];
    page.on("console", (m) => { if (m.text().startsWith("fraktul: Mermaid:")) said.push(m.text()); });
    await openWith(page, (S) => {
      // A title goes through the label escape. The second is written straight into the diagram, as text that got
      // past the escape would be: Mermaid still reads it as settings, and is told those settings are not a diagram's.
      S.nodes.check.title = `Check ${directive}`;
      const d = S.diagrams["node:fraktul"];
      for (const l of d.lines) for (const t of l.tok) if (t.id === "check") t.shape = "";
      d.lines.push({ t: "\u00010\u0002", tok: [{ id: "raw", shape: `["Raw ${directive} end"]`, cls: "" }], bare: "raw" });
    });
    // The title is on its box, percent signs and all.
    await expect(box(page, "Check %%{init")).toBeVisible();
    await expect(box(page, /^Raw/)).toBeVisible();
    expect(await fillOf()).toBe(before);
    // Mermaid read the second one as settings and refused them, once for each locked setting it named.
    expect(said.filter((t) => t.includes("CONFIG_SECURE_KEY")).length).toBeGreaterThanOrEqual(2);
    expect(said.join("\n")).toMatch(/themeVariables/);
  });

  test("on a phone the bar is one row, and style, theme and Notes are rows of its menu", async ({ browser }) => {
    for (const width of [360, 375, 599, 600, 859, 860]) {
      const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width, height: 800 } });
      const page = await ctx.newPage();
      await openMap(page);
      const bar = page.getByTestId("fraktul-map-header"), menu = page.getByTestId("fraktul-map-menu"), button = page.getByTestId("fraktul-map-menu-button");
      // One row: everything showing in the bar shares a centre line, and nothing runs past the screen.
      const mids = await bar.evaluate((h) => [...h.querySelectorAll<HTMLElement>(":scope > a, :scope > .search input, :scope > button")].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }));
      expect(mids.length, `at ${width}`).toBe(4);
      expect(Math.max(...mids) - Math.min(...mids), `at ${width}`).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `at ${width}`).toBeLessThanOrEqual(0);
      const theme = page.getByTestId("fraktul-map-theme");
      await expect(theme).toBeHidden();
      await expect(button).toHaveAttribute("aria-expanded", "false");
      await button.tap();
      await expect(button).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByTestId("fraktul-map-style")).toBeVisible();
      await expect(page.getByTestId("fraktul-map-notes")).toBeVisible();
      // The switch is a row with its name, at least a finger tall, inside the screen.
      expect(await theme.evaluate((e) => getComputedStyle(e, "::after").content)).toMatch(/(Dark theme\s+☾|Light theme\s+☀)/);
      // The menu hangs under the bar, inside the screen, and every control in it is at least a finger tall.
      const box = (await menu.boundingBox())!, barBox = (await bar.boundingBox())!;
      for (const id of ["fraktul-map-style", "fraktul-map-theme", "fraktul-map-notes"]) expect((await page.getByTestId(id).boundingBox())!.height, `${id} at ${width}`).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y).toBeGreaterThanOrEqual(barBox.y + barBox.height);
      expect(box.y + box.height).toBeLessThanOrEqual(800);
      // The words of the three rows start on one line down the menu.
      const lefts = await menu.evaluate((m) => { const x = (e: Element) => { const r = document.createRange(); r.selectNodeContents(e); return Math.round(r.getBoundingClientRect().left); }; const theme = m.querySelector<HTMLElement>(".theme-btn")!; return [x(m.querySelector("label")!), Math.round(theme.getBoundingClientRect().left + parseFloat(getComputedStyle(theme).paddingLeft)), x(m.querySelector(".notes-btn")!)]; });
      expect(Math.max(...lefts) - Math.min(...lefts), `row starts ${lefts} at ${width}`).toBeLessThanOrEqual(1);
      // The search box keeps a usable width.
      expect((await page.getByTestId("fraktul-map-search").boundingBox())!.width, `search at ${width}`).toBeGreaterThanOrEqual(120);
      await page.getByTestId("fraktul-map-style").selectOption("y2k");
      await expect(page.locator("html")).toHaveAttribute("data-style", "y2k");
      await page.getByTestId("fraktul-map-style").selectOption("flat");
      const before = await page.locator("html").getAttribute("data-theme");
      await theme.tap();
      await expect(page.locator("html")).not.toHaveAttribute("data-theme", before ?? "none");
      // A second tap on the button closes the menu; so does opening Notes.
      await button.tap();
      await expect(theme).toBeHidden();
      await button.tap();
      await page.getByTestId("fraktul-map-notes").tap();
      await expect(page.getByTestId("fraktul-map-notes-dialog")).toBeVisible();
      await expect(theme).toBeHidden();
      await ctx.close();
    }
  });

  test("the phone menu: Escape closes it and nothing else, and widening the window puts its controls back in the bar", async ({ page }) => {
    await page.setViewportSize({ width: 860, height: 700 });
    await openMap(page);
    const button = page.getByTestId("fraktul-map-menu-button"), theme = page.getByTestId("fraktul-map-theme");
    await box(page, "Someone explores").click();
    await expect(box(page, "Someone explores")).toHaveClass(/is-selected/);
    await button.click();
    await expect(theme).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(theme).toBeHidden();
    await expect(box(page, "Someone explores")).toHaveClass(/is-selected/);
    // With the menu closed, Escape is the map's again.
    await page.keyboard.press("Escape");
    await expect(box(page, "Someone explores")).not.toHaveClass(/is-selected/);
    // Notes opened from the menu gives focus back to the menu's button, not to a row nobody can see.
    await button.click();
    await page.getByTestId("fraktul-map-notes").click();
    await page.getByTestId("fraktul-map-notes-close").click();
    await expect(button).toBeFocused();
    await button.click();
    await expect(theme).toBeVisible();
    await page.setViewportSize({ width: 861, height: 700 });
    await expect(button).toBeHidden();
    await expect(theme).toBeVisible();
    // The menu is closed, not just out of sight: the keys are the map's again.
    await expect(page.getByTestId("fraktul-map-menu")).not.toHaveAttribute("data-menu-open", "");
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await box(page, "Someone explores").click();
    await expect(box(page, "Someone explores")).toHaveClass(/is-selected/);
    await page.keyboard.press("Escape");
    await expect(box(page, "Someone explores")).not.toHaveClass(/is-selected/);
    const mids = await page.getByTestId("fraktul-map-header").evaluate((h) => [...h.querySelectorAll<HTMLElement>("a, input, select, button")].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }));
    expect(Math.max(...mids) - Math.min(...mids)).toBeLessThanOrEqual(1);
    expect((await theme.boundingBox())!.y).toBeLessThan(60);
  });

  test("on a phone a map with no notes has a two-row menu, and the search hits are as wide as the screen", async ({ browser }) => {
    const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } });
    const page = await ctx.newPage();
    await openWith(page, (S) => { for (const n of Object.values<any>(S.nodes)) n.notes = []; });
    await page.getByTestId("fraktul-map-menu-button").tap();
    await expect(page.getByTestId("fraktul-map-theme")).toBeVisible();
    await expect(page.getByTestId("fraktul-map-notes")).toBeHidden();
    await page.keyboard.press("Escape");
    const search = page.getByTestId("fraktul-map-search");
    await search.tap();
    await search.pressSequentially("check", { delay: 10 });
    const hits = (await page.getByTestId("fraktul-map-search-results").boundingBox())!, sb = (await search.boundingBox())!;
    expect(hits.x).toBeLessThanOrEqual(8);
    expect(hits.x + hits.width).toBeGreaterThanOrEqual(352);
    expect(hits.y).toBeGreaterThanOrEqual(sb.y + sb.height);
    expect(hits.y).toBeLessThanOrEqual(sb.y + sb.height + 8);
    await ctx.close();
  });

  test("a browser without popovers draws the map and keeps the controls in the bar", async ({ browser }) => {
    for (const width of [1280, 375, 360]) {
      const ctx = await browser.newContext({ viewport: { width, height: 800 } });
      const page = await ctx.newPage();
      // As Safari before 17 and Firefox before 125: no popover property or methods, and the selector is an error.
      await page.addInitScript(() => {
        for (const m of ["popover", "showPopover", "hidePopover", "togglePopover"]) delete (HTMLElement.prototype as any)[m];
        for (const fn of ["matches", "querySelector", "querySelectorAll", "closest"] as const) {
          const real = (Element.prototype as any)[fn];
          (Element.prototype as any)[fn] = function (sel: string) { if (String(sel).includes(":popover-open")) throw new SyntaxError("':popover-open' is not a valid selector"); return real.call(this, sel); };
        }
      });
      // openMap waits for the boxes and fails the test on any script error.
      await openMap(page);
      await expect(box(page, "Check")).toBeVisible();
      await expect(page.locator("html")).not.toHaveAttribute("data-menu", "");
      await expect(page.getByTestId("fraktul-map-menu-button")).toBeHidden();
      if (width > 860) { await ctx.close(); continue; }
      // On a phone: the controls in one row of the bar, a finger tall, and search on the row under them.
      const boxes: { y: number; height: number; width: number }[] = [];
      for (const id of ["fraktul-map-style", "fraktul-map-theme", "fraktul-map-notes", "fraktul-map-tours"]) { await expect(page.getByTestId(id)).toBeVisible(); boxes.push((await page.getByTestId(id).boundingBox())!); }
      for (const b of boxes) expect(b.height, `at ${width}`).toBeGreaterThanOrEqual(44);
      const mids = boxes.map((b) => Math.round(b.y + b.height / 2));
      expect(Math.max(...mids) - Math.min(...mids), `one row at ${width}`).toBeLessThanOrEqual(1);
      const search = (await page.getByTestId("fraktul-map-search").boundingBox())!;
      expect(search.y).toBeGreaterThan(boxes[0].y + boxes[0].height - 1);
      expect(search.width).toBeGreaterThanOrEqual(width - 40);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      await ctx.close();
    }
  });

  test("the tap that puts the phone menu away does nothing to the map under it", async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 700 });
    await openMap(page);
    const person = box(page, "Someone explores");
    await page.getByTestId("fraktul-map-menu-button").click();
    await expect(page.getByTestId("fraktul-map-theme")).toBeVisible();
    await person.click();
    await expect(page.getByTestId("fraktul-map-theme")).toBeHidden();
    await expect(person).not.toHaveClass(/is-selected/);
    // The next tap is the map's.
    await person.click();
    await expect(person).toHaveClass(/is-selected/);
  });

  test("one pixel wider than a phone the controls are back in the bar and there is no menu button", async ({ page }) => {
    await page.setViewportSize({ width: 861, height: 700 });
    await openMap(page);
    await expect(page.getByTestId("fraktul-map-menu-button")).toBeHidden();
    for (const id of ["fraktul-map-style", "fraktul-map-theme", "fraktul-map-notes", "fraktul-map-tours"]) await expect(page.getByTestId(id)).toBeVisible();
    const tops = await page.getByTestId("fraktul-map-header").evaluate((h) => [...h.querySelectorAll<HTMLElement>("a, input, select, button")].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }));
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
  });

  test("a link or an image a label asks for is not drawn: the words stay, and nothing is fetched", async ({ page }) => {
    const asked: string[] = [];
    page.on("request", (r) => { if (r.url().includes("example.invalid")) asked.push(r.url()); });
    await openWith(page, (S) => {
      const d = S.diagrams["node:fraktul"];
      // Mermaid 13 draws a real link for the first and shows the second as text; the third line asks for an image box.
      d.lines.push({ t: "\u00010\u0002", tok: [{ id: "raw", shape: `["Raw <a href='https://example.invalid/page'>link</a> <img src=x onerror=alert(1)> end"]`, cls: "" }], bare: "raw" });
      d.lines.push({ t: `pic@{ img: "https://example.invalid/a.png", label: "Pic", h: 40, w: 40 }`, tok: [], bare: "" });
    });
    await expect(box(page, /^Raw link <img .*> end$/)).toBeVisible();
    const found = await page.getByTestId("fraktul-map-canvas").locator("svg").first().evaluate((s) => ({
      acting: s.querySelectorAll("script, style, foreignObject, iframe, object, embed, image, use, a, animate, set").length,
      attrs: [...s.querySelectorAll("*")].flatMap((e) => [...e.attributes]).filter((a) => /^on/i.test(a.name) || a.localName === "href" || /javascript:/i.test(a.value)).length,
      pic: /Pic/.test(s.textContent ?? ""),
    }));
    expect(found).toEqual({ acting: 0, attrs: 0, pic: true });
    expect(asked).toEqual([]);
  });

  test("the drawing keeps Mermaid's colours: a plain box, its text and the lines are the theme's, in light and dark", async ({ browser }) => {
    // Mermaid works its colours out in a style on the drawing itself; a cleaner that took that style away would
    // leave a box with no colour class unfilled and the lines undrawn, with every other test passing.
    for (const colorScheme of ["light", "dark"] as const) {
      const ctx = await browser.newContext({ colorScheme, viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      await openWith(page, (S) => {
        S.diagrams["node:fraktul"].lines.push({ t: "\u00010\u0002", tok: [{ id: "plain_one", shape: `["Plain one"]`, cls: "" }], bare: "plain_one" });
      });
      const plain = box(page, "Plain one");
      await expect(plain).toBeVisible();
      const got = await plain.evaluate((g) => {
        const s = g.closest("svg")!, css = getComputedStyle(document.documentElement), probe = document.createElement("i");
        const rgb = (c: string) => { probe.style.color = c; document.body.append(probe); const v = getComputedStyle(probe).color; probe.remove(); return v; };
        const shape = g.querySelector(":scope > :not(text)")!;
        return {
          own: (s.getAttribute("style") ?? "").includes("--_p"), asked: shape.getAttribute("fill"),
          fill: getComputedStyle(shape).fill, wantFill: rgb(css.getPropertyValue("--n-plain")),
          text: getComputedStyle(g.querySelector("text")!).fill, wantText: rgb(css.getPropertyValue("--ink")),
          line: getComputedStyle(s.querySelector(".flowchart-link > path:not(.marker)")!).stroke, wantLine: rgb(css.getPropertyValue("--ink-2")),
        };
      });
      expect(got.own, colorScheme).toBe(true);
      // The box asks Mermaid's variable for its fill, so the fill is right only while the style is there.
      expect(got.asked, colorScheme).toContain("var(");
      expect(got.fill, colorScheme).toBe(got.wantFill);
      expect(got.text, colorScheme).toBe(got.wantText);
      expect(got.line, colorScheme).toBe(got.wantLine);
      await ctx.close();
    }
  });

  test("a browser too old to read Mermaid's file is told so, and stays told whatever the reader does next", async ({ page }) => {
    // Such a browser fetches the file, stops at a look-behind, and reports the script as loaded. Chromium reads a
    // look-behind, so the test also makes it refuse one, as the old browser does.
    await page.addInitScript(() => {
      const Real = RegExp;
      (window as any).RegExp = new Proxy(Real, { construct(t, args) { if (String(args[0]).includes("(?<=")) throw new SyntaxError("Invalid regular expression: invalid group specifier name"); return new (t as any)(...args); } });
    });
    await page.route("**/vendor/mermaid.min.js", (route) => route.fulfill({ contentType: "text/javascript", body: "((" }));
    await page.goto(MAP);
    const canvas = page.getByTestId("fraktul-map-canvas");
    const told = async () => {
      await expect(canvas.getByRole("alert")).toContainText("This browser is too old to draw the map");
      await expect(canvas).not.toContainText("Mermaid error");
    };
    await told();
    // The rest of the page is there: the panel says what the map is.
    await expect(page.getByTestId("fraktul-map-panel")).toContainText("fraktul");
    // Each of these draws a level again.
    await page.getByTestId("fraktul-map-theme").click();
    await told();
    await page.emulateMedia({ colorScheme: "dark" });
    await told();
    await page.evaluate(() => { location.hash = "#check"; });
    await told();
    await page.getByTestId("fraktul-map-nav").getByRole("button", { name: "3D" }).click();
    await told();
    await expect(canvas.getByRole("alert")).toBeVisible();
  });

  test("a file that is not Mermaid's, in a browser that could read it, is called missing, not the browser old", async ({ page }) => {
    // A host that answers every unknown path with its home page serves HTML here.
    await page.route("**/vendor/mermaid.min.js", (route) => route.fulfill({ contentType: "text/javascript", body: "<!doctype html><title>Home</title>" }));
    await page.goto(MAP);
    const alert = page.getByTestId("fraktul-map-canvas").getByRole("alert");
    await expect(alert).toContainText("Mermaid did not load");
    await expect(alert).not.toContainText("too old");
    await page.getByTestId("fraktul-map-theme").click();
    await expect(alert).toContainText("Mermaid did not load");
  });

  test("when Mermaid's file is not there at all, the canvas says so; an old browser is still told it is old", async ({ browser }) => {
    for (const old of [false, true]) {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      if (old) await page.addInitScript(() => {
        const Real = RegExp;
        (window as any).RegExp = new Proxy(Real, { construct(t, args) { if (String(args[0]).includes("(?<=")) throw new SyntaxError("Invalid regular expression"); return new (t as any)(...args); } });
      });
      await page.route("**/vendor/mermaid.min.js", (route) => route.fulfill({ status: 404, body: "" }));
      await page.goto(MAP);
      const alert = page.getByTestId("fraktul-map-canvas").getByRole("alert");
      await expect(alert).toContainText(old ? "This browser is too old to draw the map" : "Mermaid did not load");
      await page.getByTestId("fraktul-map-theme").click();
      await expect(alert).toContainText(old ? "too old" : "did not load");
      await expect(page.getByTestId("fraktul-map-canvas")).not.toContainText("Mermaid error");
      await ctx.close();
    }
  });

  test("a box may be named anything: one with a word the cleaner looks for still works", async ({ page }) => {
    // The cleaner once took `data-id` off any box whose id held "expression", and the box was drawn but dead.
    const ids = ["expression_parser", "image_store", "javascript_url", "import_script"];
    await openWith(page, (S) => {
      for (const id of ids) S.diagrams["node:fraktul"].lines.push({ t: "\u00010\u0002", tok: [{ id, shape: `["Box ${id}"]`, cls: "" }], bare: id });
    });
    for (const id of ids) {
      const b = box(page, `Box ${id}`);
      await expect(b).toHaveAttribute("role", "button");
      await b.click();
      await expect(b).toHaveClass(/is-selected/);
    }
  });

  test("a long path in a label is named without spaces put into it, and Space on a plain box selects it", async ({ page }) => {
    const path = "src/components/fraktul-map/some-really-long-directory/another-long-part/file-name.ts";
    await openWith(page, (S) => {
      S.diagrams["node:fraktul"].lines.push({ t: "\u00010\u0002", tok: [{ id: "raw", shape: `["${path}"]`, cls: "" }], bare: "raw" });
    });
    const long = box(page, path);
    await expect(long).toBeVisible();
    expect(await long.locator("tspan").count()).toBeGreaterThan(1);
    await long.focus();
    await page.keyboard.press("Space");
    await expect(long).toHaveClass(/is-selected/);
    // The drawing is a group of buttons, not one image that hides them.
    await expect(page.getByTestId("fraktul-map-canvas").locator("svg").first()).toHaveAttribute("role", "group");
  });

  test("whatever Mermaid hands back, what reaches the page cannot run, load or point anywhere", async ({ page }) => {
    // A Mermaid that turned hostile: its drawing carries a script, an image with a handler, a link, a style sheet and
    // attributes that run or fetch. None of it may fire while the drawing is read, and none of it may be in the page.
    await page.route("**/vendor/mermaid.min.js", async (route) => {
      const real = await route.fetch();
      const bad = `<script>window.__ran = "script"</script><image href="x" onerror="window.__ran = 'image'"/><a href="javascript:window.__ran='link'"><text>link</text></a><style>@import url(https://example.invalid/x.css);</style><foreignObject><img xmlns="http://www.w3.org/1999/xhtml" src="x" onerror="window.__ran = 'img'"/></foreignObject><rect class="planted" onclick="window.__ran = 'click'" style="fill: url(https://example.invalid/y)" width="1" height="1"/><animate attributeName="x" onbegin="window.__ran = 'animate'" dur="1s"/><rect class="planted" style="-webkit-mask-image: -webkit-image-set('https://example.invalid/set.png' 1x); mask-image: image-set('https://example.invalid/set2.png' 1x)" width="1" height="1"/><rect class="planted" fill="url(#inside)" mask="url(https://example.invalid/m.svg#m)" width="1" height="1"/><rect class="planted" style="background: src('https://example.invalid/s.png'); width: calc(1px)" width="1" height="1"/><rect class="planted" style="width: calc(1px); cursor: element(#x)" width="1" height="1"/><rect class="planted" fill="src('https://example.invalid/f.png')" width="1" height="1"/><rect class="planted" style="fill: var(--a, cross-fade(red, blue)); width: calc(1px)" width="1" height="1"/><rect class="planted" style="fill: xurl(1); stroke: (element(#x)); width: calc(1px)" width="1" height="1"/><rect class="planted" style="fill: x-rgb(1); width: calc(1px)" width="1" height="1"/><rect class="planted kept-font" style="font-family: Image Sans; fill: rgb(1, 2, 3)" width="1" height="1"/><rect class="planted kept-style" style="fill: rgb(1, 2, 3); stroke: #fff" width="1" height="1"/>`;
      await route.fulfill({ response: real, body: `${await real.text()}\n;(() => { const r = mermaid.render.bind(mermaid); mermaid.render = async (...a) => { const o = await r(...a); return { ...o, svg: o.svg.replace(/<\\/svg>\\s*$/, ${JSON.stringify(bad)} + "</svg>") }; }; })();` });
    });
    const asked: string[] = [];
    page.on("request", (r) => { if (r.url().includes("example.invalid")) asked.push(r.url()); });
    await openMap(page);
    const canvas = page.getByTestId("fraktul-map-canvas");
    const check = (s: Element) => ({
      planted: s.querySelectorAll(".planted").length,
      acting: s.querySelectorAll("script, style, foreignObject, image, img, a, animate, use").length,
      attrs: [...s.querySelectorAll("*")].flatMap((e) => [...e.attributes]).filter((a) => /^on/i.test(a.name) || a.localName === "href" || /javascript:|image-set|example\.invalid|calc\(/i.test(a.value)).length,
      keptFont: (s.querySelector(".kept-font")?.getAttribute("style") ?? "").includes("Image Sans"),
      keptStyle: (s.querySelector(".kept-style")?.getAttribute("style") ?? "").includes("rgb(1, 2, 3)"),
      // Mermaid's own style on the drawing, where its colours are worked out, is kept.
      own: /--_p:\s*var\(/.test(s.getAttribute("style") ?? ""),
      inside: s.querySelectorAll('[fill="url(#inside)"]').length,
    });
    // The planted rects arrived (so the hostile drawing was the one shown) with its handler and its fetch gone.
    expect(await canvas.locator("svg").first().evaluate(check)).toEqual({ planted: 11, acting: 0, attrs: 0, keptFont: true, keptStyle: true, own: true, inside: 1 });
    // The peek card's small drawing goes through the same door.
    await box(page, "Check").hover();
    const mini = page.getByTestId("fraktul-map-peek").locator("svg").first();
    await expect(mini).toBeVisible();
    expect(await mini.evaluate(check)).toEqual({ planted: 11, acting: 0, attrs: 0, keptFont: true, keptStyle: true, own: true, inside: 1 });
    await canvas.locator(".planted").first().dispatchEvent("click");
    expect(await page.evaluate(() => (window as any).__ran)).toBeUndefined();
    expect(asked).toEqual([]);
  });

  test("a box's small second line is small, and its name joins the lines with a space", async ({ page }) => {
    await openMap(page, "page");
    await box(page, "The diagram").click();
    const group = box(page, /^Mermaid \d+ functions$/);
    await expect(group).toBeVisible();
    const sizes = await group.evaluate((g) => [...g.querySelectorAll("tspan")].map((t) => [t.classList.contains("small-line"), parseFloat(getComputedStyle(t).fontSize), t.textContent]));
    expect(sizes.length).toBe(2);
    expect(sizes[0][0]).toBe(false);
    expect(sizes[1][0]).toBe(true);
    expect(sizes[1][1]).toBeLessThan(sizes[0][1] as number);
    // The mark that starts the small line is not left in the words.
    expect(String(sizes[1][2])).toMatch(/^\d+ functions$/);
  });

  test("each kind has its shape: a service a hexagon, a nested step double-sided, a queue horizontal, a system a heavy box", async ({ page }) => {
    await openWith(page, (S) => {
      S.nodes.check.kind = "service";
      S.nodes.build.kind = "step";
      Object.assign(S.nodes.voice, { kind: "data", title: "Job queue" });
      S.nodes.publish.kind = "system";
    });
    // What Mermaid draws each with: a hexagon is a polygon of 6 corners, a horizontal cylinder has two paths, and a box with
    // double sides a rectangle with a path for the two inner sides.
    const corners = (title: string) => box(page, title).locator("polygon").first().evaluate((p) => (p as SVGPolygonElement).points.length);
    const drawnWith = (title: string) => box(page, title).evaluate((g) => [...g.children].filter((c) => c.tagName !== "text" && !c.classList.contains("drill-badge")).map((c) => c.tagName).join(" "));
    await expect(box(page, "Check")).toHaveClass(/\bis-service\b/);
    expect(await corners("Check")).toBe(6);
    await expect(legend(page).getByText("a service", { exact: true })).toBeVisible();
    await expect(box(page, "Build the map")).toHaveClass(/\bfn\b/);
    expect(await drawnWith("Build the map")).toBe("rect path");
    await expect(box(page, "Voice tours")).toHaveClass(/\bdata\b/);
    expect(await drawnWith("Voice tours")).toBe("path path");
    // A system keeps its own heavy box and takes no kind colour.
    await expect(box(page, "Publish")).toHaveClass(/\bdistrict\b/);
    await expect(box(page, "Publish")).not.toHaveClass(/\b(code|is-feature)\b/);
  });

  test("a block reached only as block/inner is drawn as its kind too", async ({ page }) => {
    const tok = (id: string, inner = "") => ({ id, shape: "", cls: "", ...(inner ? { inner } : {}) });
    await openWith(page, (S) => {
      // On the Model file level, an arrow to something inside Check: Check is nowhere else on this level.
      const d = S.diagrams["node:model_file"];
      d.targets.check = "node:check";
      d.lines.push({ t: "\u00010\u0002 --> \u00011\u0002", tok: [tok("chaining"), tok("check", "load")] });
    }, "model-file");
    await expect(box(page, "Check")).toHaveClass(/\bcode\b/);
    await expect(box(page, "Check")).toHaveClass(/\bis-feature\b/);
    expect(Number(await box(page, "Check").locator("rect").first().getAttribute("rx"))).toBeGreaterThan(0);
  });

  test("what the diagram writes itself is kept: a class on its own line, a shape, a subgraph named after a block", async ({ page }) => {
    const tok = (id: string, shape = "", cls = "") => ({ id, shape, cls });
    await openWith(page, (S) => {
      const d = S.diagrams["node:fraktul"];
      S.nodes.build.kind = "service";
      // check:::model on a line of its own; build written as a cylinder; chaining (a block) as a subgraph's id.
      d.lines.push({ t: "\u00010\u0002", tok: [tok("check", "", ":::model")], bare: "check" });
      for (const l of d.lines) for (const t of l.tok) if (t.id === "build" && t.shape) t.shape = '[("Build the map")]';
      d.targets.chaining = "node:chaining";
      d.lines.push({ t: "subgraph \u00010\u0002", tok: [tok("chaining", '["Chained"]')] }, { t: "\u00010\u0002", tok: [tok("inside", '["Inside"]')], bare: "inside" }, { t: "end", tok: [] });
    });
    await expect(box(page, "Check")).toHaveClass(/\bmodel\b/);
    await expect(box(page, "Check")).not.toHaveClass(/\bcode\b/);
    // A service the diagram drew as a cylinder is not marked as a hexagon.
    await expect(box(page, "Build the map")).not.toHaveClass(/\bis-service\b/);
    // The subgraph drew: Mermaid rejects a shape or class on a subgraph line, which once took the whole level down.
    await expect(box(page, "Inside")).toBeVisible();
    await expect(page.getByTestId("fraktul-map-canvas").locator("svg g.cluster")).toContainText("Chained");
  });

  for (const [name, hash] of [["the top level", ""], ["a file's functions", encodeURIComponent("file:fraktul:src/lib/build.ts")]]) {
    test(`after a fit, the legend covers no box (${name})`, async ({ page }) => {
      await openMap(page, hash);
      await expectFitted(page);
      const l = (await legend(page).boundingBox())!;
      const boxes = page.getByTestId("fraktul-map-canvas").locator(":scope > div:first-child > svg g.node");
      for (const b of await boxes.all()) {
        const r = (await b.boundingBox())!;
        const overlap = Math.max(0, Math.min(l.x + l.width, r.x + r.width) - Math.max(l.x, r.x)) * Math.max(0, Math.min(l.y + l.height, r.y + r.height) - Math.max(l.y, r.y));
        expect(overlap, `legend over "${(await b.textContent())?.trim()}"`).toBe(0);
      }
    });
  }

  test("hovering or clicking the legend does nothing to the map", async ({ page }) => {
    await openMap(page);
    const url = page.url(), z0 = await zoomOf(page);
    await glideTo(page, legend(page));
    await page.mouse.down();
    await page.mouse.up();
    await expect(page.getByTestId("fraktul-map-peek")).toBeHidden();
    expect(page.url()).toBe(url);
    expect(await zoomOf(page)).toEqual(z0);
  });
});

test.describe("details panel toggle", () => {
  test("the panel button hides and shows the panel, and the diagram refits into the room", async ({ page }) => {
    await openMap(page);
    const btn = page.getByTestId("fraktul-map-panel-toggle"), panel = page.getByTestId("fraktul-map-panel");
    await expect(btn).toHaveAccessibleName("Details panel");
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect(btn).toHaveAttribute("title", "Hide the details panel (\\)");
    await expect(panel).toBeVisible();
    const narrow = (await canvasBox(page)).width;
    await expectFitted(page);

    await btn.click();
    await expect(panel).toBeHidden();
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    await expect(btn).toHaveAttribute("title", "Show the details panel (\\)");
    await expect.poll(async () => (await canvasBox(page)).width).toBeGreaterThan(narrow + 200);
    await expectFitted(page);

    await btn.click();
    await expect(panel).toBeVisible();
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await canvasBox(page)).width).toBe(narrow);
    await expectFitted(page);
  });

  test("the \\ key toggles the panel, but not while typing in the search box", async ({ page }) => {
    await openMap(page);
    const btn = page.getByTestId("fraktul-map-panel-toggle"), panel = page.getByTestId("fraktul-map-panel");
    await page.keyboard.press("\\");
    await expect(panel).toBeHidden();
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("\\");
    await expect(panel).toBeVisible();
    await page.getByTestId("fraktul-map-search").click();
    await page.keyboard.press("\\");
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("fraktul-map-search")).toHaveValue("\\");
  });

  test("a hidden panel stays hidden after a reload", async ({ page }) => {
    await openMap(page);
    await page.getByTestId("fraktul-map-panel-toggle").click();
    await expect(page.getByTestId("fraktul-map-panel")).toBeHidden();
    await reloadMap(page);
    await expect(page.getByTestId("fraktul-map-panel")).toBeHidden();
    await expect(page.getByTestId("fraktul-map-panel-toggle")).toHaveAttribute("aria-pressed", "false");
    await expectFitted(page);
  });

  test("clicking a plain box while the panel is hidden brings the panel back to show it", async ({ page }) => {
    await openMap(page);
    await page.getByTestId("fraktul-map-panel-toggle").click();
    const panel = page.getByTestId("fraktul-map-panel");
    await expect(panel).toBeHidden();
    await box(page, "You write model.yaml").click();
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("fraktul-map-panel-toggle")).toHaveAttribute("aria-pressed", "true");
    await expect(panel).toContainText("A plain box");
  });

  test("the panel's own hide button hides it, and the top bar's button brings it back", async ({ page }) => {
    await openMap(page);
    const panel = page.getByTestId("fraktul-map-panel"), toggle = page.getByTestId("fraktul-map-panel-toggle");
    await panel.getByTitle("Hide the details panel (\\)").click();
    await expect(panel).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expectFitted(page);
    await toggle.click();
    await expect(panel).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("window size", () => {
  test("resizing the window refits the diagram, even after zooming and panning", async ({ page }) => {
    await openMap(page);
    await page.getByTestId("fraktul-map-zoom-in").click();
    await page.getByTestId("fraktul-map-zoom-in").click();
    await drag(page, await emptySpot(page), { x: 150, y: 90 });
    const zoomed = await zoomOf(page);
    await page.setViewportSize({ width: 1100, height: 640 });
    await expect.poll(async () => (await zoomOf(page)).s).not.toBe(zoomed.s);
    await expectFitted(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expectFitted(page);
  });

  test("on a narrow window the legend, zoom buttons and panel button give way; the diagram still fits", async ({ page }) => {
    await openMap(page);
    await expect(page.getByTestId("fraktul-map-canvas").getByLabel("Legend")).toBeVisible();
    await page.setViewportSize({ width: 600, height: 800 });
    await expect(page.getByTestId("fraktul-map-canvas").getByLabel("Legend")).toBeHidden();
    for (const id of ["zoom-in", "zoom-out", "zoom-fit", "panel-toggle"]) await expect(page.getByTestId(`fraktul-map-${id}`)).toBeHidden();
    await expectFitted(page);
    // The keys still work.
    const fitted = await zoomOf(page);
    await page.mouse.move(100, 300);
    await page.mouse.wheel(0, -150);
    await expect.poll(async () => (await zoomOf(page)).s).toBeGreaterThan(fitted.s);
    await page.keyboard.press("0");
    expect(await zoomOf(page)).toEqual(fitted);
  });
});

test.describe("touch", () => {
  type Pt = { x: number; y: number };
  async function phone(browser: import("@playwright/test").Browser): Promise<{ ctx: BrowserContext; page: Page }> {
    const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await openMap(page);
    return { ctx, page };
  }
  /** Moves one or two fingers through a series of positions, as a phone reports them. */
  async function touchPath(ctx: BrowserContext, page: Page, frames: Pt[][]) {
    const cdp = await ctx.newCDPSession(page);
    const pts = (f: Pt[]) => f.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 }));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pts(frames[0]) });
    for (const f of frames.slice(1)) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pts(f) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
  }
  const steps = (n: number, f: (t: number) => Pt[]) => Array.from({ length: n + 1 }, (_, i) => f(i / n));

  // The browser would take a one-finger drag for scrolling (pointercancel after the first moves) and the diagram
  // would stop following the finger after a few pixels.
  test("one finger drags the diagram along", async ({ browser }) => {
    const { ctx, page } = await phone(browser);
    const z0 = await zoomOf(page), s = await emptySpot(page);
    await touchPath(ctx, page, steps(12, (t) => [{ x: s.x + 60 * t, y: s.y + 90 * t }]));
    const z = await zoomOf(page);
    expect(z.x).toBeCloseTo(z0.x + 60, 0);
    expect(z.y).toBeCloseTo(z0.y + 90, 0);
    expect(z.s).toBe(z0.s);
    await ctx.close();
  });

  // As above: the browser must not cancel the pointers part way through a pinch.
  test("two fingers pinch to zoom around the point between them", async ({ browser }) => {
    const { ctx, page } = await phone(browser);
    const c = await canvasBox(page);
    const mid = { x: c.x + c.width / 2, y: c.y + c.height / 2 };
    const z0 = await zoomOf(page), before = await under(page, mid);
    // From 40 px apart to 120 px apart: three times the zoom.
    await touchPath(ctx, page, steps(12, (t) => [{ x: mid.x - 20 - 40 * t, y: mid.y }, { x: mid.x + 20 + 40 * t, y: mid.y }]));
    const z = await zoomOf(page);
    expect(z.s / z0.s).toBeCloseTo(3, 1);
    const after = await under(page, mid);
    expect(after.u).toBeCloseTo(before.u, 0);
    expect(after.v).toBeCloseTo(before.v, 0);
    await ctx.close();
  });

  test("a finger drag that starts on a box does not open it", async ({ browser }) => {
    const { ctx, page } = await phone(browser);
    const url = page.url(), p = await centre(box(page, "Model file"));
    await touchPath(ctx, page, steps(10, (t) => [{ x: p.x + 70 * t, y: p.y + 40 * t }]));
    await page.waitForTimeout(150);
    expect(page.url()).toBe(url);
    await expect(page.getByTestId("fraktul-map-peek")).toBeHidden();
    await ctx.close();
  });

  test("a pinch never zooms the page itself, only the map", async ({ browser }) => {
    const { ctx, page } = await phone(browser);
    const c = await canvasBox(page);
    const mid = { x: c.x + c.width / 2, y: c.y + c.height / 2 };
    const s0 = (await zoomOf(page)).s;
    await touchPath(ctx, page, steps(8, (t) => [{ x: mid.x - 20 - 30 * t, y: mid.y }, { x: mid.x + 20 + 30 * t, y: mid.y }]));
    expect((await zoomOf(page)).s).toBeGreaterThan(s0);
    expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);
    await ctx.close();
  });
});
