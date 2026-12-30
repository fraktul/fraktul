import { expect, test, type Locator, type Page } from "@playwright/test";
import { box, centre, glideTo, MAP, openMap, openWith } from "./map.ts";

// Interactions the other specs left out: the hover card's other paths (Show, the preview, plain boxes, a pointer that
// only passes by, a person's pace, a level that changes under it, its head in both styles), the tour card when the
// window changes, the map without a home page or without narration, a box that shows a file from the keyboard, and
// the 3D view's pointer leaving, window blur and modifier keys.

const peek = (page: Page) => page.getByTestId("fraktul-map-peek");
const panel = (page: Page) => page.getByTestId("fraktul-map-panel");
const card = (page: Page) => page.getByTestId("fraktul-map-tour-card");
const crumbs = (page: Page) => page.getByTestId("fraktul-map-nav").getByRole("listitem");
const canvasBox = async (page: Page) => (await page.getByTestId("fraktul-map-canvas").boundingBox())!;
const enc = encodeURIComponent;

/** Moves the pointer the way a hand does: in small steps, each a frame apart, so timers run between them. */
async function walk(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, ms: number) {
  const n = Math.max(2, Math.round(ms / 16));
  for (let i = 1; i <= n; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / n, from.y + ((to.y - from.y) * i) / n);
    await page.waitForTimeout(16); // the pace of the hand is what is being tested
  }
}

test.describe("peek: what the card offers", () => {
  test("a box that shows a file offers Show, which puts the file in the panel and stays on the level", async ({ page }) => {
    await openMap(page, "check");
    await glideTo(page, box(page, "Load the model"));
    await expect(peek(page)).toContainText("check-model.ts");
    await expect(peek(page).getByRole("button", { name: /Open/ })).toHaveCount(0);
    const show = peek(page).getByRole("button", { name: "Show", exact: true });
    await glideTo(page, show, 30);
    await show.click();
    await expect(peek(page)).toBeHidden();
    await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("scripts/check-model.ts");
    await expect(panel(page)).toContainText("Selected");
    await expect(crumbs(page)).toHaveText(["fraktul", "Check"]);
    await expect(page).toHaveURL(/#check(\/load)?$/);
  });

  test("a block's card draws a small picture of the block's diagram", async ({ page }) => {
    await openMap(page);
    await glideTo(page, box(page, "Model file"));
    const mini = peek(page).locator(".peek-mini svg");
    await expect(mini).toBeVisible();
    await expect.poll(() => mini.locator("g.node").count()).toBeGreaterThan(2);
    // The picture fits inside the card.
    const m = (await mini.boundingBox())!, p = (await peek(page).boundingBox())!;
    expect(m.x).toBeGreaterThanOrEqual(p.x);
    expect(m.x + m.width).toBeLessThanOrEqual(p.x + p.width + 1);
    expect(m.y + m.height).toBeLessThanOrEqual(p.y + p.height + 1);
  });

  test("the small picture marks the boxes that open, the same ones as the level itself", async ({ page }) => {
    await openMap(page);
    await glideTo(page, box(page, "Model file"));
    const badges = peek(page).locator(".peek-mini").getByTestId("fraktul-map-open-badge");
    await expect.poll(() => badges.count()).toBeGreaterThan(0);
    const marked = (within: Locator) => within.locator("g.node").filter({ has: page.getByTestId("fraktul-map-open-badge") }).evaluateAll((gs) => gs.map((g) => g.querySelector("text")!.textContent!));
    const inPreview = await marked(peek(page));
    expect(inPreview.length).toBeLessThan(await peek(page).locator("g.node").count());
    await openMap(page, "model-file");
    await expect(page.getByTestId("fraktul-map-board").locator("g.node").first()).toBeVisible();
    expect(await marked(page.getByTestId("fraktul-map-board"))).toEqual(expect.arrayContaining(inPreview));
  });

  test("a plain box, with nothing to open, shows no card", async ({ page }) => {
    await openMap(page);
    await glideTo(page, box(page, "You write model.yaml"));
    await page.waitForTimeout(700); // longer than the card's hover delay
    await expect(peek(page)).toBeHidden();
  });

  test("a pointer that only passes over a box on its way shows no card", async ({ page }) => {
    await openMap(page);
    const b = (await box(page, "Model file").boundingBox())!, c = await canvasBox(page);
    // Straight through the box in about 100 ms, then on to empty canvas.
    await walk(page, { x: b.x - 30, y: b.y + b.height / 2 }, { x: b.x + b.width + 30, y: b.y + b.height / 2 }, 100);
    await page.mouse.move(c.x + 12, c.y + 12, { steps: 5 });
    await page.waitForTimeout(700);
    await expect(peek(page)).toBeHidden();
  });

  test("moving from one box straight to another swaps the card for the new box's", async ({ page }) => {
    await openMap(page);
    await glideTo(page, box(page, "Model file"));
    await expect(peek(page)).toContainText("Model file");
    await glideTo(page, box(page, "Check"));
    await expect(peek(page).locator(".peek-head")).toContainText("Check");
    await expect(peek(page).locator(".peek-head")).not.toContainText("Model file");
    // The new card is beside its own box, not left where the old one was.
    const b = (await box(page, "Check").boundingBox())!, p = (await peek(page).boundingBox())!;
    const overlap = Math.max(0, Math.min(b.x + b.width, p.x + p.width) - Math.max(b.x, p.x)) * Math.max(0, Math.min(b.y + b.height, p.y + p.height) - Math.max(b.y, p.y));
    expect(overlap).toBe(0);
  });

  test("clicking the box while its card is open opens the box and closes the card", async ({ page }) => {
    await openMap(page);
    await glideTo(page, box(page, "Model file"));
    await expect(peek(page)).toBeVisible();
    const p = await centre(box(page, "Model file"));
    await page.mouse.click(p.x, p.y);
    await expect(page).toHaveURL(/#model-file$/);
    await expect(peek(page)).toBeHidden();
  });
});

test.describe("peek: reaching the card", () => {
  // The reader's own report: moving from the box into the card made it go away, so Open could not be clicked. The
  // way there can cross 100-200 px of canvas and other boxes (Model file's crosses "Build the map", buildSite()'s the
  // empty canvas below its box), longer than any grace time at a calm hand's pace.
  const cases: { hash: string; label: string }[] = [
    { hash: "", label: "Model file" },
    { hash: enc("file:fraktul:src/lib/build.ts"), label: "buildSite()" },
    { hash: "", label: "Publish" },
    { hash: "check", label: "Load the model" },
  ];
  for (const { hash, label } of cases) {
    test(`at a person's pace the pointer reaches Open on ${label}'s card, and the card waits there`, async ({ page }) => {
      await openMap(page, hash);
      const target = box(page, label);
      const from = await centre(target);
      await glideTo(page, from);
      await expect(peek(page)).toBeVisible();
      const open = peek(page).getByRole("button", { name: /^(Open|Show)/ });
      await expect(open).toBeVisible();
      // About 350 px a second: a calm hand, slow enough that the card's grace time is used up if it is too short.
      const to = await centre(open);
      await walk(page, from, to, Math.max(300, (Math.hypot(to.x - from.x, to.y - from.y) / 350) * 1000));
      await expect(peek(page)).toBeVisible();
      // Resting on the card keeps it.
      await page.waitForTimeout(1000);
      await expect(peek(page)).toBeVisible();
      await page.mouse.down();
      await page.mouse.up();
      await expect(peek(page)).toBeHidden();
      // Open went into the block; Show put the file in the panel.
      await expect.poll(async () => !page.url().endsWith(`#${hash || "fraktul"}`) || (await panel(page).textContent())!.includes("Selected")).toBe(true);
    });
  }

  test("going from the card back to its box keeps the card", async ({ page }) => {
    await openMap(page);
    const target = box(page, "Model file");
    await glideTo(page, target);
    await expect(peek(page)).toBeVisible();
    await glideTo(page, peek(page).locator(".peek-head strong"));
    await glideTo(page, target);
    await page.waitForTimeout(700);
    await expect(peek(page)).toBeVisible();
    await expect(peek(page)).toContainText("Model file");
  });

  test("pressing and dragging on the card does not pan the map or close the card", async ({ page }) => {
    await openMap(page);
    await glideTo(page, box(page, "Model file"));
    await expect(peek(page)).toBeVisible();
    const svg = page.locator('[data-testid="fraktul-map-canvas"] > div:first-child > svg');
    const before = await svg.evaluate((s) => (s as SVGSVGElement).style.transform);
    const t = await centre(peek(page).locator("p").first());
    await glideTo(page, t);
    await page.mouse.down();
    await page.mouse.move(t.x + 40, t.y + 10, { steps: 8 });
    await page.mouse.up();
    expect(await svg.evaluate((s) => (s as SVGSVGElement).style.transform)).toBe(before);
    await expect(peek(page)).toBeVisible();
    await expect(page).toHaveURL(/#fraktul$/);
  });
});

test.describe("peek: the level changing under it", () => {
  // A redrawn level would leave the card naming a box of the old level and pointing at nothing.
  test("going up a level with Backspace closes the card of a box on the old level", async ({ page }) => {
    await openMap(page, "model-file");
    await glideTo(page, box(page, "Diagrams that chain"));
    await expect(peek(page)).toContainText("Diagrams that chain");
    await page.keyboard.press("Backspace");
    await expect(page).toHaveURL(/#fraktul$/);
    await expect(peek(page)).toBeHidden();
  });

  test("Back in the browser closes the card of a box on the level being left", async ({ page }) => {
    await openMap(page);
    // A link followed on the page (clicks on boxes replace the address rather than add to the history).
    await page.evaluate(() => { location.hash = "model-file"; });
    await expect(crumbs(page)).toHaveText(["fraktul", "Model file"]);
    await glideTo(page, box(page, "Diagrams that chain"));
    await expect(peek(page)).toContainText("Diagrams that chain");
    await page.goBack();
    await expect(page).toHaveURL(/#fraktul$/);
    await expect(peek(page)).toBeHidden();
  });
});

test.describe("peek: the head of the card", () => {
  for (const style of ["flat", "y2k"]) {
    for (const [hash, label] of [["", "Model file"], ["check", "Load the model"], [enc("file:fraktul:src/lib/build.ts"), "buildSite()"]] as const) {
      test(`${style}: the kind pill on ${label}'s card sits inside the card's corner, in line with the title`, async ({ page }) => {
        await page.addInitScript((s) => { try { localStorage.setItem("fraktul-style", s); } catch { /* none */ } }, style);
        await openMap(page, hash);
        await glideTo(page, box(page, label));
        await expect(peek(page)).toBeVisible();
        const head = peek(page).locator(".peek-head");
        const c = (await peek(page).boundingBox())!, pill = (await head.locator(".chip").boundingBox())!, title = (await head.locator("strong").boundingBox())!;
        // As far in from the right edge as the title is from the left.
        expect(Math.abs((c.x + c.width - (pill.x + pill.width)) - (title.x - c.x))).toBeLessThanOrEqual(2.5);
        // Not touching the top edge, and centred on the title's line.
        expect(pill.y - c.y).toBeGreaterThanOrEqual(8);
        expect(Math.abs(pill.y + pill.height / 2 - (title.y + title.height / 2))).toBeLessThanOrEqual(2);
        // The pill never runs into the title.
        expect(pill.x).toBeGreaterThanOrEqual(title.x + title.width);
      });
    }
  }
});

test.describe("keyboard: a box that shows a file", () => {
  test("Enter on a focused box that shows a file puts the file in the panel, on the same level", async ({ page }) => {
    await openMap(page, "check");
    const b = box(page, "Load the model");
    await b.focus();
    await expect(b).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("scripts/check-model.ts");
    await expect(crumbs(page)).toHaveText(["fraktul", "Check"]);
  });
});

test.describe("tour card and the window", () => {
  const stubAudio = () => {
    HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function () {};
  };

  test("a card dragged to the corner stays inside the map when the window shrinks", async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.addInitScript(stubAudio);
    await openMap(page, "fraktul?tour=how-it-works&step=1");
    await expect(card(page)).toBeVisible();
    const h = (await card(page).locator(".tour-head .eyebrow").boundingBox())!;
    await page.mouse.move(h.x + 20, h.y + h.height / 2, { steps: 5 });
    await page.mouse.down();
    await page.mouse.move(1500, 860, { steps: 15 });
    await page.mouse.up();
    await page.setViewportSize({ width: 1000, height: 640 });
    await expect.poll(async () => {
      const k = (await card(page).boundingBox())!, c = await canvasBox(page);
      return k.x >= c.x && k.x + k.width <= c.x + c.width + 1 && k.y >= c.y && k.y + 44 <= c.y + c.height;
    }, { message: "the card is inside the map" }).toBe(true);
  });

  test("narrowing the window during a tour moves the card under the diagram; widening puts it back over it", async ({ page }) => {
    await page.addInitScript(stubAudio);
    await openMap(page, "fraktul?tour=how-it-works&step=2");
    await expect(card(page)).toBeVisible();
    const inside = async () => {
      const k = (await card(page).boundingBox())!, c = await canvasBox(page);
      return k.x >= c.x - 1 && k.y >= c.y - 1 && k.x + k.width <= c.x + c.width + 1;
    };
    const overlaps = async () => {
      const k = (await card(page).boundingBox())!, c = await canvasBox(page);
      return Math.max(0, Math.min(k.x + k.width, c.x + c.width) - Math.max(k.x, c.x)) * Math.max(0, Math.min(k.y + k.height, c.y + c.height) - Math.max(k.y, c.y)) > 0;
    };
    expect(await inside()).toBe(true);
    await page.setViewportSize({ width: 700, height: 900 });
    await expect.poll(overlaps).toBe(false);
    await expect(card(page)).toContainText("2 of 6");
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect.poll(inside).toBe(true);
    await expect(card(page)).toContainText("2 of 6");
  });
});

test.describe("a map without a home page or narration", () => {
  test("with no home page, the brand ends the tour and goes to the top of the map", async ({ page }) => {
    await openWith(page, (S) => { S.meta.home = null; }, "model-file?tour=write-a-model&step=1");
    await expect(card(page)).toBeVisible();
    const home = page.getByTestId("fraktul-map-home");
    await expect(home).toHaveAttribute("href", "#");
    await home.click();
    await expect(page).toHaveURL(new RegExp(`${MAP}#fraktul$`));
    await expect(card(page)).toBeHidden();
    await expect(crumbs(page)).toHaveText(["fraktul"]);
  });

  test("a tour with no narration offers Start, not Listen, and its card has no player", async ({ page }) => {
    await openWith(page, (S) => { S.voice = null; });
    await page.getByTestId("fraktul-map-tours").click();
    const dialog = page.getByTestId("fraktul-map-tours-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "▶ Listen" })).toHaveCount(0);
    await expect(dialog).not.toContainText("narrated");
    const first = dialog.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "How fraktul works", exact: true }) });
    await first.getByRole("button", { name: "Start →" }).click();
    await expect(dialog).toBeHidden();
    await expect(card(page)).toContainText("1 of 6");
    await expect(card(page).getByRole("button", { name: /Listen/ })).toHaveCount(0);
    await expect(card(page).locator(".progress")).toHaveCount(0);
    // Space does nothing to a tour with nothing to play, and the page does not scroll.
    await page.keyboard.press("Space");
    await expect(card(page)).toContainText("1 of 6");
  });
});

test.describe("3D view: the pointer and the keys", () => {
  const space = (page: Page) => page.getByTestId("fraktul-map-space");
  const label = (page: Page, title: string) => space(page).getByText(new RegExp(`^${title}`));
  const placement = (page: Page) =>
    space(page).evaluate((s) => [...s.querySelectorAll(":scope > div")].filter((d) => !d.querySelector("button")).map((d) => (d as HTMLElement).style.transform).join("|"));
  async function settle(page: Page) {
    await expect.poll(async () => {
      const a = await placement(page);
      if (!a || a.split("|").some((t) => !t)) return false;
      await page.waitForTimeout(300);
      return a === (await placement(page));
    }, { timeout: 20_000, message: "the 3D camera never came to rest" }).toBe(true);
  }
  async function enter3d(page: Page) {
    await openMap(page);
    await page.getByTestId("fraktul-map-3d").click();
    await expect(space(page).locator("canvas")).toBeVisible();
    await settle(page);
  }
  async function pointOn(page: Page, l: Locator) {
    const b = (await l.boundingBox())!, cv = space(page).locator("canvas");
    for (let dy = 6; dy < 320; dy += 6) {
      await page.mouse.move(b.x + b.width / 2, b.y + b.height + dy, { steps: 2 });
      if ((await cv.evaluate((c) => (c as HTMLElement).style.cursor)) === "pointer") return;
    }
    throw new Error("no block under the label");
  }

  test("the pointer leaving the 3D view lets go of the block it pointed at", async ({ page }) => {
    await enter3d(page);
    const publish = label(page, "Publish");
    await pointOn(page, publish);
    await expect(publish).toHaveClass(/\bis-hover\b/);
    const bar = (await page.getByTestId("fraktul-map-header").boundingBox())!;
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2, { steps: 10 });
    await expect(space(page).locator("canvas")).not.toHaveCSS("cursor", "pointer");
    await expect(publish).not.toHaveClass(/\bis-hover\b/);
  });

  test("the window losing focus stops a move whose key was held", async ({ page }) => {
    await enter3d(page);
    await space(page).locator("canvas").focus();
    await page.keyboard.down("w");
    await page.waitForTimeout(150); // holding the key is the thing being done
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    // Without the blur the camera would walk on until the key came up: settle() would time out.
    await settle(page);
    await page.keyboard.up("w");
  });

  test("a 3D key with Ctrl held is left to the browser: the camera does not move", async ({ page }) => {
    await enter3d(page);
    const before = await placement(page);
    await page.keyboard.down("Control");
    await page.keyboard.down("d");
    await page.waitForTimeout(200);
    await page.keyboard.up("d");
    await page.keyboard.up("Control");
    await page.waitForTimeout(300);
    expect(await placement(page)).toBe(before);
    await expect(page.getByTestId("fraktul-map-bird")).toHaveAttribute("aria-pressed", "false");
  });
});

test.describe("a title too long for a narrow map", () => {
  test.use({ viewport: { width: 360, height: 700 } });
  test("is cut at its end, never at its front", async ({ page }) => {
    await openMap(page);
    await page.getByTestId("fraktul-map-crumb").last().locator("span").evaluate((s) => { s.textContent = "A title that is much too long for a narrow map to show whole"; });
    const cut = await page.getByTestId("fraktul-map-crumbs").evaluate((ol) => {
      const s = ol.querySelector("li:last-child span")!;
      ol.scrollLeft = ol.scrollWidth; // what drawing the trail does
      return { front: s.getBoundingClientRect().left - ol.getBoundingClientRect().left, dots: getComputedStyle(s).textOverflow, cut: s.scrollWidth > s.clientWidth };
    });
    expect(cut).toEqual({ front: 0, dots: "ellipsis", cut: true });
  });
});
