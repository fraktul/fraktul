import { expect, test, type Locator, type Page } from "@playwright/test";
import { box, glideTo, MAP, openMap } from "./map.ts";

// The 3D view: the level on screen as a place to fly through. three.js draws into a WebGL canvas (headless Chromium
// has WebGL through SwiftShader), and every block carries an HTML label that the frame loop places where the block is
// on screen. Those labels are what a reader reads, and where they sit says where the camera is: so the tests watch
// them to see the camera move.

// The full Chromium build, not the headless shell: the shell refuses Pointer Lock (the Lock mouse switch). CI installs
// both with `playwright install chromium`.
test.use({ channel: "chromium" });

const space = (page: Page) => page.getByTestId("fraktul-map-space");
const button3d = (page: Page) => page.getByTestId("fraktul-map-3d");
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A block's floating label in 3D, by its title (the label also holds a small line under the title). */
const label = (page: Page, title: string) => page.getByTestId("fraktul-map-space-label").filter({ hasText: new RegExp(`^${escapeRe(title)}`) });
const canvas = (page: Page) => page.getByTestId("fraktul-map-space-canvas");

/** Opens the map straight into 3D from a link, and waits until the camera has landed. */
async function open3d(page: Page, hash: string): Promise<void> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${MAP}#${hash}`);
  await expect(canvas(page)).toBeVisible();
  await settle(page);
  page.on("close", () => expect(errors, "page script errors").toEqual([]));
}

/** Opens the map at a level, switches 3D on with the 3D button, and waits until the camera has landed. */
async function enter3d(page: Page, hash = ""): Promise<void> {
  await openMap(page, hash);
  await button3d(page).click();
  await expect(canvas(page)).toBeVisible();
  await settle(page);
}

/** Where every block label sits on screen, one entry per label ("" for one not placed yet). */
const transforms = (page: Page) =>
  space(page).evaluate((s) => [...s.querySelectorAll("[data-testid=fraktul-map-space-label]")].map((d) => (d as HTMLElement).style.transform));
const placement = async (page: Page) => (await transforms(page)).join("|");

/** Waits until the entry flight and the blocks rising out of the ground are over: every label placed, none moving. */
async function settle(page: Page): Promise<void> {
  await expect.poll(async () => {
    const a = await transforms(page);
    if (!a.length || a.some((t) => !t)) return false;
    await page.waitForTimeout(300);
    return a.join("|") === (await placement(page));
  }, { timeout: 20_000, message: "the 3D camera never came to rest" }).toBe(true);
}

/** The point on screen a label is pinned to: the middle of its bottom edge, just above its block. */
async function pin(l: Locator): Promise<{ x: number; y: number }> {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height };
}

/** Holds a key down for a moment, as a reader taps it, then waits for the camera to stop. */
async function hold(page: Page, key: string, ms = 120): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms); // how long the key is held is the thing being done, not a wait for the page
  await page.keyboard.up(key);
  await settle(page);
}

/** Finds a point on a block by moving down from its label until the block lights up under the pointer. */
async function pointOn(page: Page, title: string): Promise<{ x: number; y: number }> {
  const l = label(page, title), cv = canvas(page);
  const p = await pin(l);
  for (let dy = 6; dy < 320; dy += 6) {
    await page.mouse.move(p.x, p.y + dy, { steps: 2 });
    const cursor = await cv.evaluate((c) => (c as HTMLElement).style.cursor);
    if (cursor === "pointer" && /\bis-hover\b/.test((await l.getAttribute("class")) ?? "")) return { x: p.x, y: p.y + dy };
  }
  throw new Error(`no block under the label ${title}`);
}

/** A point on the canvas with nothing but sky behind it (above the horizon, clear of the buttons). */
async function sky(page: Page): Promise<{ x: number; y: number }> {
  const c = (await space(page).boundingBox())!;
  return { x: c.x + 40, y: c.y + 50 };
}

test.describe("3D view: switching", () => {
  test("the 3D button switches the level to 3D and back to the flat map", async ({ page }) => {
    await openMap(page);
    const btn = button3d(page);
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    await expect(btn).toHaveAttribute("title", /Fly through this level in 3D/);
    await expect(space(page)).toBeHidden();
    await expect(page.getByLabel("Legend")).toBeVisible();

    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect(btn).toHaveAttribute("title", /Back to the flat map/);
    await expect(space(page)).toBeVisible();
    await expect(canvas(page)).toBeVisible();
    // The flat diagram and its legend step aside.
    await expect(box(page, "Model file")).toBeHidden();
    await expect(page.getByLabel("Legend")).toBeHidden();
    await expect(page).toHaveURL(/#fraktul\?view=3d$/);

    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    await expect(space(page)).toBeHidden();
    await expect(box(page, "Model file")).toBeVisible();
    await expect(page.getByLabel("Legend")).toBeVisible();
    await expect(page).toHaveURL(/#fraktul$/);
  });

  test("3D has a key that names the shapes in the level, and a feature is not drawn as a gear", async ({ page }) => {
    await openMap(page);
    await button3d(page).click();
    const key = page.getByTestId("fraktul-map-space-key");
    await expect(key).toBeVisible();
    // The top level: features (a block's stated level decides its shape, whatever its title says), the model file (data), people.
    await expect(key.getByRole("listitem")).toHaveText(["Feature", "Database", "Person"]);
  });

  test("a label stands where its transform puts it: centred on its pin, its foot on it", async ({ page }) => {
    await enter3d(page);
    // The label is moved to its pin and then back by half its width and all its height. A margin on it once pushed
    // it off the pin, and the room the page keeps around labels is worked out from the pin.
    const off = await space(page).evaluate((s) => {
      const host = s.getBoundingClientRect();
      return [...s.querySelectorAll<HTMLElement>("[data-testid=fraktul-map-space-label]")].filter((d) => Number(d.style.opacity || 1) > 0.05).map((d) => {
        const [x, y] = d.style.transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/)!.slice(1).map(Number), r = d.getBoundingClientRect(), base = d.offsetParent!.getBoundingClientRect();
        return [Math.abs(r.left + r.width / 2 - base.left - x), Math.abs(r.bottom - base.top - y), host.width];
      });
    });
    expect(off.length).toBeGreaterThan(2);
    for (const [dx, dy] of off) { expect(dx).toBeLessThanOrEqual(1); expect(dy).toBeLessThanOrEqual(1); }
  });

  test("key 3 switches 3D on and off", async ({ page }) => {
    await openMap(page);
    await page.keyboard.press("3");
    await expect(button3d(page)).toHaveAttribute("aria-pressed", "true");
    await expect(space(page)).toBeVisible();
    await expect(page).toHaveURL(/view=3d/);
    await page.keyboard.press("3");
    await expect(button3d(page)).toHaveAttribute("aria-pressed", "false");
    await expect(space(page)).toBeHidden();
    await expect(box(page, "Model file")).toBeVisible();
    await expect(page).not.toHaveURL(/view=3d/);
  });

  test("3D shows every block of the level as a labelled building, with the controls and the key hints", async ({ page }) => {
    await enter3d(page);
    await expect(canvas(page)).toHaveAttribute("data-engine", /three\.js/);
    for (const title of ["Model file", "Check", "Build the map", "The map page", "Voice tours", "Publish"]) {
      await expect(label(page, title)).toBeAttached();
      await expect(label(page, title)).toContainText("click to enter");
    }
    for (const id of ["fraktul-map-bird", "fraktul-map-slow", "fraktul-map-mouse-lock"]) await expect(page.getByTestId(id)).toBeVisible();
    await expect(page.getByTestId("fraktul-map-space-hint")).toBeVisible();
    await expect(page.getByTestId("fraktul-map-space-hint")).toContainText("lock the mouse");
  });

  test("in a narrow window the key hints keep their margin on both sides, and labels are in the page's typeface", async ({ page }) => {
    await page.setViewportSize({ width: 420, height: 800 });
    await openMap(page);
    await button3d(page).click();
    const hint = page.getByTestId("fraktul-map-space-hint");
    await expect(hint).toBeVisible();
    const h = (await hint.boundingBox())!, v = (await space(page).boundingBox())!;
    // The hints wrap here, so the bar is as wide as it may be: 12 px from each side of the view.
    expect(h.x - v.x).toBeCloseTo(12, 0);
    expect(v.x + v.width - (h.x + h.width)).toBeCloseTo(12, 0);
    // Monospace is for code and keys, not for a block's name.
    const font = (l: Locator) => l.evaluate((e) => getComputedStyle(e).fontFamily);
    expect(await font(label(page, "Model file"))).toBe(await font(page.getByTestId("fraktul-map-panel").getByRole("heading", { level: 2 })));
    expect(await font(hint.locator("kbd").first())).not.toBe(await font(hint));
  });

  test("a peek card open in the flat map closes when 3D opens, and none appears over the 3D view", async ({ page }) => {
    await openMap(page);
    const peek = page.getByTestId("fraktul-map-peek");
    await glideTo(page, box(page, "Model file"));
    await expect(peek).toBeVisible();
    await page.keyboard.press("3");
    await expect(peek).toBeHidden();
    await settle(page);
    await glideTo(page, await pointOn(page, "Model file"));
    await expect(peek).toBeHidden();
  });

  test("the keys typed into search stay in search: 3 and W neither switch to 3D nor move", async ({ page }) => {
    await enter3d(page);
    const before = await placement(page);
    const search = page.getByTestId("fraktul-map-search");
    await search.click();
    await search.pressSequentially("w3");
    await expect(search).toHaveValue("w3");
    await expect(button3d(page)).toHaveAttribute("aria-pressed", "true");
    await settle(page);
    expect(await placement(page)).toBe(before);
  });

  test("hiding the details panel gives the 3D view the whole width", async ({ page }) => {
    await enter3d(page);
    const cv = canvas(page);
    const narrow = (await cv.boundingBox())!.width;
    await page.keyboard.press("\\");
    await expect(page.getByTestId("fraktul-map-panel")).toBeHidden();
    await expect.poll(async () => (await cv.boundingBox())!.width).toBeGreaterThan(narrow + 200);
    await page.getByTestId("fraktul-map-panel-toggle").click();
    await expect(page.getByTestId("fraktul-map-panel")).toBeVisible();
    await expect.poll(async () => (await cv.boundingBox())!.width).toBeLessThanOrEqual(narrow + 1);
  });

  test("going back to the flat map keeps the level 3D was showing", async ({ page }) => {
    await open3d(page, "model-file?view=3d");
    await page.keyboard.press("3");
    await expect(space(page)).toBeHidden();
    await expect(page).toHaveURL(/#model-file$/);
    await expect(page.getByTestId("fraktul-map-canvas").locator("svg g.node").first()).toBeVisible();
    await expect(page.getByTestId("fraktul-map-nav")).toContainText("Model file");
  });
});

test.describe("3D view: links", () => {
  test("a link with view=3d opens straight into 3D", async ({ page }) => {
    await open3d(page, "fraktul?view=3d");
    await expect(button3d(page)).toHaveAttribute("aria-pressed", "true");
    await expect(label(page, "Publish")).toBeAttached();
    await expect(page.getByTestId("fraktul-map-bird")).toHaveAttribute("aria-pressed", "false");
  });

  test("a link into a deeper level in 3D, with cam=bird, opens that level from above", async ({ page }) => {
    await open3d(page, "model-file?view=3d&cam=bird");
    await expect(button3d(page)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("fraktul-map-nav")).toContainText("Model file");
    await expect(page.getByTestId("fraktul-map-bird")).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/#model-file\?view=3d&cam=bird$/);
    // The level's own blocks, not the top level's.
    await expect(label(page, "Publish")).toHaveCount(0);
  });

  test("changing the address switches 3D and the camera, as a link followed on the page does", async ({ page }) => {
    await openMap(page);
    await page.evaluate(() => { location.hash = "#fraktul?view=3d&cam=bird"; });
    await expect(button3d(page)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("fraktul-map-bird")).toHaveAttribute("aria-pressed", "true");
    // A 3D link without cam= stands on the ground.
    await page.evaluate(() => { location.hash = "#fraktul?view=3d"; });
    await expect(page.getByTestId("fraktul-map-bird")).toHaveAttribute("aria-pressed", "false");
    await page.evaluate(() => { location.hash = "#fraktul"; });
    await expect(button3d(page)).toHaveAttribute("aria-pressed", "false");
    await expect(space(page)).toBeHidden();
    await expect(box(page, "Model file")).toBeVisible();
  });
});

test.describe("3D view: camera switches", () => {
  test("Bird's eye: the button lifts the camera, says so in aria-pressed and the address, and puts it back", async ({ page }) => {
    await enter3d(page);
    const bird = page.getByTestId("fraktul-map-bird");
    const ground = await placement(page);
    await expect(bird).toHaveAttribute("aria-pressed", "false");
    await bird.click();
    await expect(bird).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/view=3d&cam=bird$/);
    await settle(page);
    expect(await placement(page)).not.toBe(ground);
    await bird.click();
    await expect(bird).toHaveAttribute("aria-pressed", "false");
    await expect(page).toHaveURL(/view=3d$/);
    await settle(page);
    expect(await placement(page)).toBe(ground);
  });

  test("key B does the same as the Bird's eye button", async ({ page }) => {
    await enter3d(page);
    const bird = page.getByTestId("fraktul-map-bird");
    const ground = await placement(page);
    await page.keyboard.press("b");
    await expect(bird).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/cam=bird/);
    await settle(page);
    expect(await placement(page)).not.toBe(ground);
    await page.keyboard.press("B");
    await expect(bird).toHaveAttribute("aria-pressed", "false");
    await expect(page).not.toHaveURL(/cam=bird/);
  });

  test("Bird's eye is remembered: the next visit's 3D starts from above", async ({ page }) => {
    await enter3d(page);
    await page.getByTestId("fraktul-map-bird").click();
    await expect(page.getByTestId("fraktul-map-bird")).toHaveAttribute("aria-pressed", "true");
    await page.goto(`${MAP}#fraktul`);
    await expect(box(page, "Model file")).toBeVisible();
    await page.keyboard.press("3");
    await expect(page.getByTestId("fraktul-map-bird")).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/#fraktul\?view=3d&cam=bird$/);
  });

  test("Slow: the button and key Z switch it, aria-pressed follows, and it is remembered", async ({ page }) => {
    await enter3d(page);
    const slow = page.getByTestId("fraktul-map-slow");
    await expect(slow).toHaveAttribute("aria-pressed", "false");
    await slow.click();
    await expect(slow).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("z");
    await expect(slow).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("Z");
    await expect(slow).toHaveAttribute("aria-pressed", "true");
    await page.goto(`${MAP}#fraktul`);
    await expect(box(page, "Model file")).toBeVisible();
    await page.keyboard.press("3");
    await expect(page.getByTestId("fraktul-map-slow")).toHaveAttribute("aria-pressed", "true");
  });

  test("Slow, and Shift held, move the camera less than a normal move", async ({ page }) => {
    await enter3d(page);
    const ref = label(page, "The map page");
    const home = await pin(ref);
    const strafe = async (keys: string[]) => {
      const a = await pin(ref);
      for (const k of keys) await page.keyboard.down(k);
      await page.waitForTimeout(200);
      for (const k of [...keys].reverse()) await page.keyboard.up(k);
      await settle(page);
      return (await pin(ref)).x - a.x;
    };
    const fast = await strafe(["a"]);
    expect(fast).toBeGreaterThan(20);
    const shifted = await strafe(["Shift", "a"]);
    expect(shifted).toBeGreaterThan(0);
    expect(shifted).toBeLessThan(fast * 0.6);
    // Back home (0 replays the level), then the Slow switch.
    await page.keyboard.press("0");
    await settle(page);
    expect(Math.abs((await pin(ref)).x - home.x)).toBeLessThanOrEqual(1);
    await page.getByTestId("fraktul-map-slow").click();
    const slowed = await strafe(["a"]);
    expect(slowed).toBeGreaterThan(0);
    expect(slowed).toBeLessThan(fast * 0.6);
  });

  test("the 3D keys do nothing in the flat map", async ({ page }) => {
    await openMap(page);
    for (const k of ["b", "z", "l", "w"]) await page.keyboard.press(k);
    await page.keyboard.press("3");
    await expect(page.getByTestId("fraktul-map-bird")).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("fraktul-map-slow")).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("fraktul-map-mouse-lock")).toHaveAttribute("aria-pressed", "false");
    await expect(page).toHaveURL(/#fraktul\?view=3d$/);
  });
});

test.describe("3D view: moving", () => {
  test("A and D step left and right; the arrow keys left and right turn", async ({ page }) => {
    await enter3d(page);
    const ref = label(page, "The map page");
    let p = await pin(ref);
    // Stepping or turning left slides the scene to the right on screen, and the other way round.
    for (const [key, sign] of [["a", 1], ["d", -1], ["ArrowLeft", 1], ["ArrowRight", -1]] as const) {
      await hold(page, key);
      const q = await pin(ref);
      expect(Math.sign(q.x - p.x), `${key} moves the view`).toBe(sign);
      expect(Math.abs(q.x - p.x), `${key} moves the view`).toBeGreaterThan(5);
      p = q;
    }
  });

  test("E rises and Q sinks", async ({ page }) => {
    await enter3d(page);
    const ref = label(page, "The map page");
    let p = await pin(ref);
    // Rising, the scene drops on screen; sinking, it comes back up.
    for (const [key, sign] of [["e", 1], ["q", -1]] as const) {
      await hold(page, key);
      const q = await pin(ref);
      expect(Math.sign(q.y - p.y), `${key} moves the camera`).toBe(sign);
      expect(Math.abs(q.y - p.y), `${key} moves the camera`).toBeGreaterThan(5);
      p = q;
    }
  });

  test("W and the up arrow walk forward, S and the down arrow walk back", async ({ page }) => {
    await enter3d(page);
    // Walking towards the blocks spreads them apart on screen; walking away draws them together.
    const spread = async () => (await pin(label(page, "Publish"))).x - (await pin(label(page, "Check"))).x;
    let s = await spread();
    for (const [key, sign] of [["w", 1], ["s", -1], ["ArrowUp", 1], ["ArrowDown", -1]] as const) {
      await hold(page, key, 80);
      const t = await spread();
      expect(Math.sign(t - s), `${key} walks`).toBe(sign);
      expect(Math.abs(t - s), `${key} walks`).toBeGreaterThan(3);
      s = t;
    }
  });

  test("the camera stops when the key is let go", async ({ page }) => {
    await enter3d(page);
    await page.keyboard.down("d");
    await expect.poll(() => placement(page)).not.toBe(await placement(page));
    await page.keyboard.up("d");
    // settle() fails unless every label stays put once the key is up.
    await settle(page);
  });

  test("the wheel walks forward and back", async ({ page }) => {
    await enter3d(page);
    const spread = async () => (await pin(label(page, "Publish"))).x - (await pin(label(page, "Check"))).x;
    const s = await spread();
    await glideTo(page, await sky(page), 5);
    await page.mouse.wheel(0, -60);
    await settle(page);
    const t = await spread();
    expect(t).toBeGreaterThan(s + 3);
    await page.mouse.wheel(0, 60);
    await settle(page);
    expect(await spread()).toBeLessThan(t - 3);
  });

  test("dragging looks around, and a drag that ends on a block does not open it", async ({ page }) => {
    await enter3d(page);
    const ref = label(page, "The map page");
    const p = await pin(ref);
    const start = await pointOn(page, "Publish");
    await page.mouse.down();
    await page.mouse.move(start.x - 150, start.y, { steps: 15 });
    await page.mouse.move(start.x, start.y, { steps: 15 });
    await page.mouse.move(start.x + 120, start.y + 20, { steps: 15 });
    await page.mouse.up();
    await settle(page);
    expect(Math.abs((await pin(ref)).x - p.x)).toBeGreaterThan(20);
    await expect(page).toHaveURL(/#fraktul\?view=3d$/);
  });

  test("key 0 replays the level and brings the camera back to where it started", async ({ page }) => {
    await enter3d(page);
    const home = await placement(page);
    await hold(page, "d");
    await hold(page, "ArrowLeft");
    expect(await placement(page)).not.toBe(home);
    await page.keyboard.press("0");
    // The level is built again: its labels are new and come up with their blocks.
    await settle(page);
    expect(await placement(page)).toBe(home);
  });
});

test.describe("3D view: blocks", () => {
  test("pointing at a block lights up its label and turns the pointer into a hand", async ({ page }) => {
    await enter3d(page);
    const cv = canvas(page);
    await pointOn(page, "Publish"); // fails unless the block lights up under the pointer
    await expect(label(page, "Check")).not.toHaveClass(/\bis-hover\b/);
    await glideTo(page, await sky(page), 10);
    await expect(cv).not.toHaveCSS("cursor", "pointer");
    await expect(label(page, "Publish")).not.toHaveClass(/\bis-hover\b/);
  });

  test("clicking a building flies into it and opens its level, still in 3D", async ({ page }) => {
    await enter3d(page);
    await pointOn(page, "Publish");
    await page.mouse.down();
    await page.mouse.up();
    await expect(page).toHaveURL(/#publish\?view=3d$/);
    await expect(page.getByTestId("fraktul-map-nav")).toContainText("Publish");
    await expect(button3d(page)).toHaveAttribute("aria-pressed", "true");
    await expect(space(page)).toBeVisible();
    await settle(page);
    // The new level's blocks replace the old level's.
    await expect(label(page, "Model file")).toHaveCount(0);
  });

  test("clicking a block with nothing inside selects it; clicking the sky lets it go", async ({ page }) => {
    await enter3d(page);
    const panel = page.getByTestId("fraktul-map-panel");
    await pointOn(page, "Someone explores");
    await page.mouse.down();
    await page.mouse.up();
    await expect(page).toHaveURL(/#fraktul\/reader\?view=3d$/);
    await expect(panel).toContainText("reader");
    await expect(panel.getByRole("button", { name: "Back to fraktul" })).toBeVisible();
    const s = await sky(page);
    await page.mouse.move(s.x, s.y, { steps: 10 });
    await page.mouse.down();
    await page.mouse.up();
    await expect(page).toHaveURL(/#fraktul\?view=3d$/);
    await expect(panel.getByRole("button", { name: "Back to fraktul" })).toHaveCount(0);
  });
});

test.describe("3D view: leaving a level", () => {
  test("Esc lets go of a selected block first, then climbs a level, and 3D stays on", async ({ page }) => {
    await open3d(page, "model-file?view=3d");
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/#fraktul\?view=3d$/);
    await expect(button3d(page)).toHaveAttribute("aria-pressed", "true");
    await expect(space(page)).toBeVisible();
    await settle(page);
    await pointOn(page, "Someone explores");
    await page.mouse.down();
    await page.mouse.up();
    await expect(page).toHaveURL(/#fraktul\/reader\?view=3d$/);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/#fraktul\?view=3d$/);
    await expect(page.getByTestId("fraktul-map-panel").getByRole("button", { name: "Back to fraktul" })).toHaveCount(0);
    // At the top there is nowhere to climb: Esc leaves the reader where they are, in 3D.
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/#fraktul\?view=3d$/);
    await expect(space(page)).toBeVisible();
    await expect(label(page, "Publish")).toBeAttached();
  });

  test("U and Backspace climb a level in 3D", async ({ page }) => {
    await open3d(page, "model-file?view=3d");
    await page.keyboard.press("u");
    await expect(page).toHaveURL(/#fraktul\?view=3d$/);
    await settle(page);
    await expect(label(page, "Publish")).toBeAttached();
    await page.evaluate(() => { location.hash = "#model-file?view=3d"; });
    await expect(page.getByTestId("fraktul-map-nav")).toContainText("Model file");
    await settle(page);
    await page.keyboard.press("Backspace");
    await expect(page).toHaveURL(/#fraktul\?view=3d$/);
    await expect(button3d(page)).toHaveAttribute("aria-pressed", "true");
  });

  test("the Up button climbs a level in 3D", async ({ page }) => {
    await open3d(page, "model-file?view=3d");
    await page.getByTestId("fraktul-map-back").click();
    await expect(page).toHaveURL(/#fraktul\?view=3d$/);
    await settle(page);
    await expect(label(page, "Publish")).toBeAttached();
  });
});

test.describe("3D view: mouse lock", () => {
  test("Lock mouse: the button locks it, plain moves look around, and L gives it back", async ({ page }) => {
    await enter3d(page);
    const lock = page.getByTestId("fraktul-map-mouse-lock");
    await expect(lock).toHaveAttribute("aria-pressed", "false");
    await expect(lock).toHaveText("Lock mouse");
    await lock.click();
    await expect(lock).toHaveAttribute("aria-pressed", "true");
    await expect(lock).toHaveText("Unlock mouse (Esc)");
    expect(await page.evaluate(() => document.pointerLockElement?.tagName)).toBe("CANVAS");
    // No button held: a move alone turns the camera.
    const before = await placement(page);
    const c = (await space(page).boundingBox())!;
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2, { steps: 5 });
    await page.mouse.move(c.x + c.width / 2 + 80, c.y + c.height / 2, { steps: 10 });
    await settle(page);
    expect(await placement(page)).not.toBe(before);
    await page.keyboard.press("l");
    await expect(lock).toHaveAttribute("aria-pressed", "false");
    await expect(lock).toHaveText("Lock mouse");
    expect(await page.evaluate(() => document.pointerLockElement)).toBeNull();
    // Unlocked again: a move without a button only points, it does not turn.
    const after = await placement(page);
    await page.mouse.move(c.x + 60, c.y + 60, { steps: 10 });
    await page.waitForTimeout(200);
    expect(await placement(page)).toBe(after);
  });

  test("key L locks the mouse, and leaving 3D gives it back", async ({ page }) => {
    await enter3d(page);
    const lock = page.getByTestId("fraktul-map-mouse-lock");
    await page.keyboard.press("l");
    await expect(lock).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("3");
    await expect(space(page)).toBeHidden();
    await expect.poll(() => page.evaluate(() => document.pointerLockElement)).toBeNull();
    await page.keyboard.press("3");
    await expect(page.getByTestId("fraktul-map-mouse-lock")).toHaveAttribute("aria-pressed", "false");
  });
});

test.describe("3D view: touch screens", () => {
  test("a phone gets the touch hint and Bird's eye, not the keyboard hints, Slow or Lock mouse; a tap on a block opens it", async ({ browser }) => {
    const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await openMap(page);
    await button3d(page).tap();
    await expect(space(page)).toBeVisible();
    await expect(page.getByTestId("fraktul-map-space-touch-hint")).toBeVisible();
    await expect(page.getByTestId("fraktul-map-space-touch-hint")).toHaveText("Drag to look · pinch to move · tap a block to fly in");
    await expect(page.getByTestId("fraktul-map-space-hint")).toBeHidden();
    await expect(page.getByTestId("fraktul-map-bird")).toBeVisible();
    await expect(page.getByTestId("fraktul-map-slow")).toBeHidden();
    await expect(page.getByTestId("fraktul-map-mouse-lock")).toBeHidden();
    await settle(page);
    // Find the block with the pointer (the page still tracks it), then tap it with a finger.
    const p = await pointOn(page, "Publish");
    await page.touchscreen.tap(p.x, p.y);
    await expect(page).toHaveURL(/#publish\?view=3d$/);
    await ctx.close();
  });
});

/** The labels a reader can see (faded-out ones left out), with where they are on screen. */
const shownLabels = (page: Page) =>
  space(page).evaluate((s) => [...s.querySelectorAll("[data-testid=fraktul-map-space-label]")].filter((d) => Number((d as HTMLElement).style.opacity || 1) > 0.05).map((d) => {
    const r = d.getBoundingClientRect();
    return { title: (d as HTMLElement).innerText.split("\n")[0], left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  }));

test.describe("3D view: labels stay readable", () => {
  // Labels differ in height (one line or two), and the clash check must compare their real boxes, not their pins.
  test("no two labels a reader can see sit on top of each other (the Model file level, from the ground)", async ({ page }) => {
    await open3d(page, "model-file?view=3d");
    const ls = await shownLabels(page);
    const clashes: string[] = [];
    for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
      const a = ls[i], b = ls[j];
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 2 && h > 2) clashes.push(`${a.title} / ${b.title}: ${Math.round(w)}x${Math.round(h)}px`);
    }
    expect(clashes).toEqual([]);
  });

  // A label is wider than its block: on a narrow screen the start view has to make room for the labels at the sides.
  test("on a phone, every label shown when 3D opens is inside the view, from the ground and from above", async ({ browser }) => {
    const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    for (const hash of ["fraktul?view=3d", "fraktul?view=3d&cam=bird"]) {
      await open3d(page, hash);
      const v = (await space(page).boundingBox())!;
      const out = (await shownLabels(page)).filter((l) => l.left < v.x - 1 || l.right > v.x + v.width + 1).map((l) => `${hash}: ${l.title} ${Math.round(l.left)}..${Math.round(l.right)}`);
      expect(out, `the view runs ${Math.round(v.x)}..${Math.round(v.x + v.width)}`).toEqual([]);
    }
    await ctx.close();
  });
});
