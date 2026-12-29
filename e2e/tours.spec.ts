import { expect, test, type Locator, type Page } from "@playwright/test";
import { box, MAP, openMap } from "./map.ts";

// Tours: the Tours button opens a dialog listing every tour; a tour walks the reader stop by stop through the map,
// on whatever level each stop lives, with a card that says where they are. Narrated tours speak each stop, with
// captions and cues that move the highlight. The address always names the stop, so a stop can be shared as a link.
//
// fraktul's own map has eight tours, all narrated. "How fraktul works" (6 stops) stays on the top level and ends with
// branches into other tours; "Write a model" lives one level down (Model file), with a branch on stop 3 that also
// has a plain next stop.

// The browser never really plays: play() and pause() are recorded, and currentTime is a plain number the tests set,
// so captions and cues can be checked at exact moments without waiting on real audio.
function stubMedia() {
  const w = window as any;
  const st = new WeakMap<HTMLMediaElement, { paused: boolean; t: number }>();
  const s = (m: HTMLMediaElement) => { let v = st.get(m); if (!v) st.set(m, (v = { paused: true, t: 0 })); return v; };
  w.__media = { el: null, plays: [] as string[], pauses: 0 };
  const P = HTMLMediaElement.prototype;
  Object.defineProperty(P, "paused", { configurable: true, get() { return s(this).paused; } });
  Object.defineProperty(P, "currentTime", { configurable: true, get() { return s(this).t; }, set(v: number) { s(this).t = v; } });
  P.play = function (this: HTMLMediaElement) {
    w.__media.el = this; w.__media.plays.push(this.src); s(this).paused = false;
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  };
  P.pause = function (this: HTMLMediaElement) {
    const x = s(this);
    if (x.paused) return;
    x.paused = true; w.__media.pauses++;
    this.dispatchEvent(new Event("pause"));
  };
}
type Media = { src: string; paused: boolean; rate: number; t: number; plays: string[]; pauses: number };
const media = (page: Page): Promise<Media> => page.evaluate(() => {
  const m = (window as any).__media, el = m.el as HTMLMediaElement | null;
  return { src: el?.src ?? "", paused: el ? el.paused : true, rate: el?.playbackRate ?? 1, t: el?.currentTime ?? 0, plays: [...m.plays], pauses: m.pauses };
});
/** The narration reaches second `t`: what the browser does several times a second while it plays. */
const playTo = (page: Page, t: number) => page.evaluate((t) => { const el = (window as any).__media.el; el.currentTime = t; el.dispatchEvent(new Event("timeupdate")); }, t);
const finishAudio = (page: Page) => page.evaluate(() => (window as any).__media.el.dispatchEvent(new Event("ended")));

async function openStubbed(page: Page, hash = "") {
  await page.addInitScript(stubMedia);
  await openMap(page, hash);
}

const card = (page: Page) => page.getByTestId("fraktul-map-tour-card");
const dialog = (page: Page) => page.getByTestId("fraktul-map-tours-dialog");
const toursBtn = (page: Page) => page.getByTestId("fraktul-map-tours");
/** A tour's entry in the Tours dialog, by its title. */
const entry = (page: Page, title: string) => dialog(page).getByTestId("fraktul-map-tour-item").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
const next = (page: Page) => card(page).getByTestId("fraktul-map-tour-next");
const prev = (page: Page) => card(page).getByTestId("fraktul-map-tour-prev");
/** The card's title bar: the tour and which stop of it. */
const stepLabel = (page: Page) => card(page).getByTestId("fraktul-map-tour-step");
const counter = (page: Page, text: string) => expect(stepLabel(page)).toContainText(text);

/** The ids of the boxes the tour has lit on the level on screen, sorted. */
const lit = (page: Page) => page.getByTestId("fraktul-map-canvas").locator("svg g.node.is-focus")
  .evaluateAll((els) => els.map((e) => e.getAttribute("data-id") ?? e.id).sort());
const inTour = (page: Page) => page.getByTestId("fraktul-map-canvas").locator("svg").first().evaluate((s) => s.classList.contains("in-tour"));
const folded = (page: Page) => card(page).evaluate((c) => c.classList.contains("is-min"));
const tourParams = (page: Page) => { const h = new URL(page.url()).hash.slice(1); const [path, q = ""] = h.split("?"); const p = new URLSearchParams(q); return { path, tour: p.get("tour"), step: p.get("step") }; };

async function startFromDialog(page: Page, title: string, how: "Read" | "▶ Listen") {
  await toursBtn(page).click();
  await expect(dialog(page)).toBeVisible();
  await entry(page, title).getByRole("button", { name: how, exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(card(page)).toBeVisible();
}
const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

test.describe("the Tours dialog", () => {
  test("the Tours button opens a modal list of every tour, with what each one is", async ({ page }) => {
    await openStubbed(page);
    await expect(dialog(page)).toBeHidden();
    await toursBtn(page).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByRole("heading", { name: "Tours: follow the data" })).toBeVisible();
    const titles = ["How fraktul works", "Write a model", "Diagrams that chain", "Explore the map", "Make a tour talk", "Keep the map true", "Record a walkthrough", "Publish the map"];
    await expect(dialog(page).getByRole("listitem").getByRole("heading", { level: 3 })).toHaveText(titles);
    const first = entry(page, "How fraktul works");
    await expect(first).toContainText("The whole idea in six stops");
    await expect(first).toContainText(/6 stops, with branches · narrated, about \d+ min/);
    // A tour without branches does not claim any.
    await expect(entry(page, "Keep the map true")).toContainText(/6 stops · narrated/);
    await expect(entry(page, "Keep the map true")).not.toContainText("with branches");
    // Narrated tours offer both: listen, or read at your own pace.
    for (const t of titles) {
      await expect(entry(page, t).getByRole("button", { name: "▶ Listen", exact: true })).toBeVisible();
      await expect(entry(page, t).getByRole("button", { name: "Read", exact: true })).toBeVisible();
    }
    // Modal: the map behind it cannot be clicked.
    expect(await page.evaluate(() => (document.querySelector("[data-testid=fraktul-map-tours-dialog]") as HTMLDialogElement).matches(":modal"))).toBe(true);
  });

  test("the close button, Escape and a click on the backdrop each close it; focus goes back to the Tours button", async ({ page }) => {
    await openStubbed(page);
    await toursBtn(page).click();
    await expect(dialog(page)).toBeVisible();
    await page.getByTestId("fraktul-map-tours-close").click();
    await expect(dialog(page)).toBeHidden();
    await expect(toursBtn(page)).toBeFocused();

    await toursBtn(page).click();
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();
    await expect(toursBtn(page)).toBeFocused();
    // Escape closed the dialog and did nothing else: still on the top level, no tour.
    await expect(page).toHaveURL(/#fraktul$/);

    await toursBtn(page).click();
    await expect(dialog(page)).toBeVisible();
    const d = (await dialog(page).boundingBox())!;
    // A point on the backdrop: below the dialog, or beside it.
    const vp = page.viewportSize()!;
    const p = d.y + d.height + 20 < vp.height ? { x: vp.width / 2, y: d.y + d.height + 10 } : { x: 8, y: vp.height / 2 };
    await page.mouse.move(p.x, p.y, { steps: 5 });
    await page.mouse.click(p.x, p.y);
    await expect(dialog(page)).toBeHidden();
    await expect(card(page)).toBeHidden();
  });

  test("a click inside the dialog (not on a button) keeps it open", async ({ page }) => {
    await openStubbed(page);
    await toursBtn(page).click();
    await dialog(page).getByRole("heading", { name: "Tours: follow the data" }).click();
    await entry(page, "Write a model").getByText("Write a model", { exact: true }).click();
    await expect(dialog(page)).toBeVisible();
  });

  test("while the dialog is open the map's keys do nothing", async ({ page }) => {
    await openStubbed(page);
    await toursBtn(page).click();
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press("3");
    await page.keyboard.press("/");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("fraktul-map-3d")).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("fraktul-map-search")).not.toBeFocused();
    await expect(dialog(page)).toBeVisible();
  });

  test("the Tours button says whether the dialog is open (aria-expanded)", async ({ page }) => {
    await openStubbed(page);
    await expect(toursBtn(page)).toHaveAttribute("aria-expanded", "false");
    await toursBtn(page).click();
    await expect(dialog(page)).toBeVisible();
    await expect(toursBtn(page)).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();
    await expect(toursBtn(page)).toHaveAttribute("aria-expanded", "false");
  });
});

test.describe("reading a tour", () => {
  test("Read starts the tour on its first stop: the card, the lit boxes and the address", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "Read");
    await counter(page, "How fraktul works · 1 of 6");
    await expect(card(page).getByRole("heading", { name: "It starts with one file" })).toBeVisible();
    await expect(card(page)).toContainText("You describe the system as blocks in model.yaml");
    await expect.poll(() => lit(page)).toEqual(["author", "model_file"]);
    expect(await inTour(page)).toBe(true);
    await expect(page).toHaveURL(/#fraktul\?tour=how-it-works&step=1$/);
    // Nothing is spoken until the reader asks.
    expect((await media(page)).plays).toEqual([]);
    await expect(card(page).getByRole("button", { name: "▶ Listen" })).toBeVisible();
    await expect(card(page)).toContainText(/0:25 narrated/);
    await expect(prev(page)).toBeDisabled();
    await expect(next(page)).toBeEnabled();
  });

  test("Next and Back walk the stops, and the counter, highlight and address follow", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "Read");
    await next(page).click();
    await counter(page, "2 of 6");
    await expect(card(page).getByRole("heading", { name: "The check keeps it honest" })).toBeVisible();
    await expect.poll(() => lit(page)).toEqual(["check"]);
    await expect(page).toHaveURL(/\?tour=how-it-works&step=2$/);
    await expect(prev(page)).toBeEnabled();
    await next(page).click();
    await next(page).click();
    await counter(page, "4 of 6");
    await expect.poll(() => lit(page)).toEqual(["page", "reader"]);
    await prev(page).click();
    await counter(page, "3 of 6");
    await expect(card(page).getByRole("heading", { name: "The deep levels come from the code" })).toBeVisible();
    await expect.poll(() => lit(page)).toEqual(["build"]);
    await expect(page).toHaveURL(/\?tour=how-it-works&step=3$/);
    await prev(page).click();
    await prev(page).click();
    await counter(page, "1 of 6");
    await expect(prev(page)).toBeDisabled();
  });

  test("the last stop offers Finish and its branches; Finish ends the tour", async ({ page }) => {
    await openStubbed(page, "fraktul?tour=how-it-works&step=6");
    await counter(page, "6 of 6");
    await expect(next(page)).toHaveCount(0);
    const branches = card(page).getByRole("button", { name: /→$/ }).filter({ hasNotText: "Next" });
    await expect(branches).toHaveText(["Write a model →", "Explore the map →", "Make a tour talk →"]);
    await card(page).getByRole("button", { name: "Finish" }).click();
    await expect(card(page)).toBeHidden();
    await expect(page).toHaveURL(/#fraktul$/);
    await expect.poll(() => lit(page)).toEqual([]);
    expect(await inTour(page)).toBe(false);
  });

  test("× ends the tour from any stop and clears the highlight and the address", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "Read");
    await next(page).click();
    await counter(page, "2 of 6");
    await card(page).getByRole("button", { name: "End the tour" }).click();
    await expect(card(page)).toBeHidden();
    await expect(page).toHaveURL(/#fraktul$/);
    await expect.poll(() => lit(page)).toEqual([]);
    expect(await inTour(page)).toBe(false);
    // The arrow key no longer moves a tour that is over.
    await page.keyboard.press("ArrowRight");
    await expect(card(page)).toBeHidden();
    await expect(page).toHaveURL(/#fraktul$/);
  });

  test("a tour that lives one level down opens that level, with breadcrumbs", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "Write a model", "Read");
    await counter(page, "Write a model · 1 of 6");
    await expect(page).toHaveURL(/#model-file\?tour=write-a-model&step=1$/);
    await expect(page.getByTestId("fraktul-map-nav")).toContainText("Model file");
    await expect.poll(() => lit(page)).toEqual(["nodes"]);
    expect(await inTour(page)).toBe(true);
  });

  test("a branch carries the reader into another tour on another level, and Back brings them home", async ({ page }) => {
    await openStubbed(page, "fraktul?tour=how-it-works&step=6");
    await card(page).getByRole("button", { name: "Write a model →" }).click();
    await counter(page, "Write a model · 1 of 6");
    await expect(card(page).getByRole("heading", { name: "Blocks are nodes" })).toBeVisible();
    await expect(page).toHaveURL(/#model-file\?tour=write-a-model&step=1$/);
    await expect.poll(() => lit(page)).toEqual(["nodes"]);
    // The way back remembers the tour it came from.
    await expect(prev(page)).toBeEnabled();
    await prev(page).click();
    await counter(page, "How fraktul works · 6 of 6");
    await expect(page).toHaveURL(/#fraktul\?tour=how-it-works&step=6$/);
    await expect.poll(() => lit(page)).toEqual(["publish"]);
    await expect(prev(page)).toBeDisabled();
  });

  test("a stop with a branch and a next stop offers both", async ({ page }) => {
    await openStubbed(page, "model-file?tour=write-a-model&step=3");
    await counter(page, "3 of 6");
    await expect(card(page).getByRole("button", { name: "How diagrams chain →" })).toBeVisible();
    await card(page).getByRole("button", { name: "How diagrams chain →" }).click();
    await counter(page, "Diagrams that chain · 1 of 6");
    await expect(page).toHaveURL(/#chaining\?tour=diagrams-that-chain&step=1$/);
    await expect.poll(() => lit(page)).toEqual(["parse"]);
    await prev(page).click();
    await counter(page, "Write a model · 3 of 6");
    await next(page).click();
    await counter(page, "Write a model · 4 of 6");
    await expect.poll(() => lit(page)).toEqual(["anchors", "repos"]);
  });

  test("Dive in opens a lit block; the card folds and Back to the tour returns to the stop", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "Read");
    const dive = card(page).getByRole("button", { name: "Model file ↘" });
    await expect(dive).toBeVisible();
    await dive.click();
    await expect(page.getByTestId("fraktul-map-nav")).toContainText("Model file");
    await expect(page).toHaveURL(/#model-file\?tour=how-it-works&step=1$/);
    await expect.poll(() => folded(page)).toBe(true);
    // Folded to its title bar: the text and the buttons under it are out of the way.
    await expect(card(page).getByRole("heading", { name: "It starts with one file" })).toBeHidden();
    await expect(next(page)).toBeHidden();
    // Off the tour's level, nothing is lit.
    await expect.poll(() => lit(page)).toEqual([]);
    expect(await inTour(page)).toBe(false);
    const resume = card(page).getByRole("button", { name: "Back to the tour" });
    await expect(resume).toBeVisible();
    await resume.click();
    await expect(page).toHaveURL(/#fraktul\?tour=how-it-works&step=1$/);
    await expect.poll(() => folded(page)).toBe(false);
    await expect(card(page).getByRole("heading", { name: "It starts with one file" })).toBeVisible();
    await expect.poll(() => lit(page)).toEqual(["author", "model_file"]);
    await expect(resume).toBeHidden();
  });

  test("leaving the tour's level by clicking a box folds the card; climbing back up unfolds it", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "Read");
    await box(page, "Check").click();
    await expect(page).toHaveURL(/#check\?tour=how-it-works&step=1$/);
    await expect.poll(() => folded(page)).toBe(true);
    await page.getByTestId("fraktul-map-back").click();
    await expect(page).toHaveURL(/#fraktul\?tour=how-it-works&step=1$/);
    await expect.poll(() => folded(page)).toBe(false);
    await expect.poll(() => lit(page)).toEqual(["author", "model_file"]);
    await counter(page, "1 of 6");
  });

  test("the fold button folds the card to its title bar and back", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "Read");
    const fold = card(page).getByTitle(/^Fold the tour card/);
    await fold.click();
    await expect.poll(() => folded(page)).toBe(true);
    await expect(next(page)).toBeHidden();
    await expect(stepLabel(page)).toBeVisible();
    // On the tour's own level, Back to the tour just unfolds it.
    await card(page).getByRole("button", { name: "Back to the tour" }).click();
    await expect.poll(() => folded(page)).toBe(false);
    await expect(next(page)).toBeVisible();
    await expect(page).toHaveURL(/#fraktul\?tour=how-it-works&step=1$/);
    await fold.click();
    await expect.poll(() => folded(page)).toBe(true);
    await fold.click();
    await expect.poll(() => folded(page)).toBe(false);
    await expect(next(page)).toBeVisible();
  });

  // A press on the title bar captures the pointer for a drag, so the double-click is aimed at the card itself.
  test("a double-click on the title bar folds the card and unfolds it", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "Read");
    await stepLabel(page).dblclick();
    await expect.poll(() => folded(page)).toBe(true);
    await stepLabel(page).dblclick();
    await expect.poll(() => folded(page)).toBe(false);
  });

  test("the card can be dragged by its title bar, stays inside the map, and keeps its place after a reload", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "Read");
    const head = stepLabel(page);
    const before = (await card(page).boundingBox())!, h = (await head.boundingBox())!;
    await page.mouse.move(h.x + 20, h.y + h.height / 2, { steps: 5 });
    await page.mouse.down();
    await page.mouse.move(h.x + 220, h.y + 160, { steps: 15 });
    await page.mouse.up();
    const after = (await card(page).boundingBox())!;
    expect(after.x - before.x).toBeGreaterThan(150);
    expect(after.y - before.y).toBeGreaterThan(100);
    // Dragging is not a click: the tour is where it was.
    await counter(page, "1 of 6");
    // Dragged far past the edge, it stops at the canvas.
    const c = (await page.getByTestId("fraktul-map-canvas").boundingBox())!;
    const h2 = (await head.boundingBox())!;
    await page.mouse.move(h2.x + 20, h2.y + h2.height / 2, { steps: 5 });
    await page.mouse.down();
    await page.mouse.move(-400, -400, { steps: 15 });
    await page.mouse.up();
    const edge = (await card(page).boundingBox())!;
    expect(edge.x).toBeGreaterThanOrEqual(c.x);
    expect(edge.y).toBeGreaterThanOrEqual(c.y);
    await page.mouse.move(h2.x + 20, h2.y + h2.height / 2, { steps: 5 });
    await page.mouse.down();
    await page.mouse.move(h.x + 220, h.y + 160, { steps: 15 });
    await page.mouse.up();
    const placed = (await card(page).boundingBox())!;
    await page.reload();
    await expect(card(page)).toBeVisible();
    await counter(page, "1 of 6");
    const back = (await card(page).boundingBox())!;
    expect(Math.abs(back.x - placed.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(back.y - placed.y)).toBeLessThanOrEqual(2);
  });

  const noLitBoxUnderCard = async (page: Page, steps: number[]) => {
    for (const step of steps) {
      await page.evaluate((s) => { location.hash = `fraktul?tour=how-it-works&step=${s}`; }, step);
      await counter(page, `${step} of 6`);
      await expect.poll(() => lit(page)).not.toEqual([]);
      const c = (await card(page).boundingBox())!;
      for (const el of await page.getByTestId("fraktul-map-canvas").locator("svg g.node.is-focus").all()) {
        expect(overlap((await el.boundingBox())!, c), `stop ${step}: the card covers a lit box`).toBe(0);
      }
    }
  };

  test("on a wide screen the diagram is fitted beside the card, so the card covers no lit box", async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await openStubbed(page);
    await noLitBoxUnderCard(page, [1, 2, 3, 4, 5, 6]);
  });

  // With the details panel open the canvas is under 900px wide here: the diagram still makes room for the card.
  test("at 1280x800 with the panel open, the card covers no lit box either", async ({ page }) => {
    await openStubbed(page);
    await noLitBoxUnderCard(page, [1, 2, 3, 4, 5, 6]);
  });

  // A card that was dragged keeps its place and the diagram stops making room for it, so a plain click must not pin it.
  test("a click on the title bar is not a drag: the diagram still leaves room for the card", async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "Read");
    await stepLabel(page).click();
    // Nothing was dragged, so nothing is remembered as the card's place.
    expect(await page.evaluate(() => localStorage.getItem("fraktul-tour-pos"))).toBeNull();
    await noLitBoxUnderCard(page, [1, 2, 3, 4, 5, 6]);
  });

  // A map in a chat is a frame about 560 px tall. The card is compact there, and the diagram is fitted to the area
  // the card leaves, not to the whole frame with the card over a third of it.
  const boxesIn = (page: Page) => page.getByTestId("fraktul-map-canvas").locator("svg g.node").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })));
  test("in a short, wide frame the card is compact, stays over the diagram, and the diagram fills the area it leaves", async ({ page }) => {
    await page.setViewportSize({ width: 760, height: 560 });
    await page.addInitScript(stubMedia);
    await page.goto(`${MAP}?embed#fraktul?tour=how-it-works&step=1`);
    await counter(page, "1 of 6");
    await expect(card(page).locator("h3")).toHaveCSS("font-size", "15px");
    for (const step of [1, 2, 3, 4, 5, 6]) {
      await page.evaluate((s) => { location.hash = `fraktul?tour=how-it-works&step=${s}`; }, step);
      await counter(page, `${step} of 6`);
      const c = (await card(page).boundingBox())!;
      expect(c.y + c.height, `stop ${step}: the card is all on screen`).toBeLessThanOrEqual(560);
      await expect.poll(async () => (await boxesIn(page)).filter((b) => overlap(b, c) > 0).length, { message: `stop ${step}: no box under the card` }).toBe(0);
      // Fitted to the area beside the card or the one under it: as wide or as tall as it, less the margins.
      const d = (await page.getByTestId("fraktul-map-canvas").locator("svg").first().boundingBox())!;
      const k = (await page.getByTestId("fraktul-map-canvas").boundingBox())!;
      // The map keeps 8 px between the card and the area it fits the diagram to.
      const gap = 8;
      const areas = [
        { x: c.x + c.width + gap, y: k.y, width: k.x + k.width - c.x - c.width - gap, height: k.height },
        { x: k.x, y: c.y + c.height + gap, width: k.width, height: k.y + k.height - c.y - c.height - gap },
      ];
      const inside = (a: typeof d) => d.x >= a.x - 1 && d.y >= a.y - 1 && d.x + d.width <= a.x + a.width + 1 && d.y + d.height <= a.y + a.height + 1;
      expect(areas.some((a) => inside(a) && (d.width >= a.width - 82 || d.height >= a.height - 82)), `stop ${step}: the diagram fills the area the card leaves`).toBe(true);
    }
  });

  // A tab in an editor can be any size. Lower than a chat's frame the card is a strip along the bottom, and the diagram is above it.
  for (const [width, height] of [[360, 420], [500, 340], [500, 500], [720, 340], [720, 420], [1200, 420]]) test(`embedded at ${width} by ${height}, no box is under the tour card and its last button is on screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(stubMedia);
    await page.goto(`${MAP}?embed#fraktul?tour=how-it-works&step=1`);
    for (const step of [1, 2, 3, 4, 5, 6]) {
      await page.evaluate((s) => { location.hash = `fraktul?tour=how-it-works&step=${s}`; }, step);
      await counter(page, `${step} of 6`);
      await expect.poll(async () => { const c = (await card(page).boundingBox())!; return (await boxesIn(page)).filter((b) => overlap(b, c) > 0).length; }, { message: `stop ${step}: no box under the card` }).toBe(0);
      await expect(card(page).getByRole("button", { name: step < 6 ? /Next/ : "Finish" })).toBeInViewport({ ratio: 1 });
    }
  });

  test("in a short, narrow frame the card sits under a diagram that leaves it room on screen", async ({ page }) => {
    await page.setViewportSize({ width: 560, height: 560 });
    await page.addInitScript(stubMedia);
    await page.goto(`${MAP}?embed#fraktul?tour=how-it-works&step=2`);
    await counter(page, "2 of 6");
    const c = (await card(page).boundingBox())!, canvas = (await page.getByTestId("fraktul-map-canvas").boundingBox())!;
    expect(overlap(c, canvas)).toBe(0);
    expect(c.y + c.height, "the card is all on screen").toBeLessThanOrEqual(560);
    expect(canvas.height).toBeGreaterThanOrEqual(199);
    // Every box is inside the diagram's area, which is what it was fitted to.
    for (const b of await boxesIn(page)) expect(b.y + b.height).toBeLessThanOrEqual(canvas.y + canvas.height + 1);
    // Folded to its title bar, the card gives the diagram the room back.
    await card(page).getByTestId("fraktul-map-tour-fold").click();
    await expect.poll(async () => (await page.getByTestId("fraktul-map-canvas").boundingBox())!.height).toBeGreaterThan(canvas.height + 100);
  });

  test("on a phone the card sits under the diagram instead of over it", async ({ browser }) => {
    const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await openStubbed(page, "fraktul?tour=how-it-works&step=1");
    await expect(card(page)).toBeVisible();
    await counter(page, "1 of 6");
    const c = (await card(page).boundingBox())!, canvas = (await page.getByTestId("fraktul-map-canvas").boundingBox())!;
    expect(overlap(c, canvas)).toBe(0);
    await next(page).tap();
    await counter(page, "2 of 6");
    await expect(page).toHaveURL(/step=2$/);
    await ctx.close();
  });
});

test.describe("keyboard in a tour", () => {
  test("→ goes to the next stop, across levels, and stops at the end", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "Write a model", "Read");
    await page.keyboard.press("ArrowRight");
    await counter(page, "2 of 6");
    await expect(page).toHaveURL(/#model-file\?tour=write-a-model&step=2$/);
    for (const n of [3, 4, 5, 6]) {
      await page.keyboard.press("ArrowRight");
      await counter(page, `${n} of 6`);
    }
    await expect(card(page).getByRole("button", { name: "Finish" })).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(/step=6$/);
    await counter(page, "6 of 6");
    await expect(card(page)).toBeVisible();
  });

  test("→ while typing in search does not move the tour", async ({ page }) => {
    await openStubbed(page, "fraktul?tour=how-it-works&step=1");
    await counter(page, "1 of 6");
    await page.getByTestId("fraktul-map-search").focus();
    await page.keyboard.type("che");
    await page.keyboard.press("ArrowRight");
    await counter(page, "1 of 6");
    await expect(page).toHaveURL(/step=1$/);
  });

  test("Space plays and pauses the narration, and does nothing to a tour that is only being read", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "Read");
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press(" ");
    expect((await media(page)).plays).toEqual([]);
    await card(page).getByRole("button", { name: "▶ Listen" }).click();
    await expect.poll(async () => (await media(page)).paused).toBe(false);
    const play = card(page).getByTitle("Play or pause (Space)");
    await expect(play).toHaveText("❚❚");
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press(" ");
    await expect.poll(async () => (await media(page)).paused).toBe(true);
    await expect(play).toHaveText("▶");
    await page.keyboard.press(" ");
    await expect.poll(async () => (await media(page)).paused).toBe(false);
    await expect(play).toHaveText("❚❚");
    // Space is the player's, not the page's: nothing scrolled.
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });
});

test.describe("narration", () => {
  test("Listen in the dialog speaks the first stop from its file under voice/", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "▶ Listen");
    await expect.poll(async () => (await media(page)).plays.length).toBe(1);
    const m = await media(page);
    expect(new URL(m.src).pathname).toBe(`${MAP}voice/how-it-works/how-it-works-1.mp3`);
    expect(m.paused).toBe(false);
    // The file is really there, beside the page.
    const res = await page.request.get(m.src);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("audio/mpeg");
    // The player replaces the Listen button.
    await expect(card(page).getByTitle("Play or pause (Space)")).toHaveText("❚❚");
    await expect(card(page).getByRole("button", { name: "▶ Listen" })).toHaveCount(0);
    await expect(card(page)).toContainText("0:00 / 0:25");
  });

  test("Listen on the card turns a read tour into a spoken one, and it stays spoken from stop to stop", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "Keep the map true", "Read");
    await card(page).getByRole("button", { name: "▶ Listen" }).click();
    await expect.poll(async () => new URL((await media(page)).src || "http://x/").pathname).toBe(`${MAP}voice/keep-it-true/keep-it-true-1.mp3`);
    await next(page).click();
    await counter(page, "2 of 6");
    await expect.poll(async () => new URL((await media(page)).src).pathname).toBe(`${MAP}voice/keep-it-true/keep-it-true-2.mp3`);
    const m = await media(page);
    expect(m.paused).toBe(false);
    expect(m.t).toBe(0);
    // Moving on paused the stop before it, then started the new one.
    expect(m.pauses).toBeGreaterThanOrEqual(1);
    await prev(page).click();
    await counter(page, "1 of 6");
    await expect.poll(async () => new URL((await media(page)).src).pathname).toBe(`${MAP}voice/keep-it-true/keep-it-true-1.mp3`);
    await expect(card(page).getByTitle("Play or pause (Space)")).toBeVisible();
  });

  test("the play button pauses and resumes", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "▶ Listen");
    const play = card(page).getByTitle("Play or pause (Space)");
    await play.click();
    await expect.poll(async () => (await media(page)).paused).toBe(true);
    await expect(play).toHaveText("▶");
    await play.click();
    await expect.poll(async () => (await media(page)).paused).toBe(false);
    await expect(play).toHaveText("❚❚");
  });

  test("captions follow the voice, and the time and progress bar move with it", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "▶ Listen");
    const caption = card(page).getByTestId("fraktul-map-tour-caption");
    await expect(caption).toBeVisible();
    await playTo(page, 1);
    await expect(caption).toHaveText("Welcome to fraktul.");
    await expect(card(page)).toContainText("0:01 / 0:25");
    await playTo(page, 12.9);
    await expect(caption).not.toHaveText("Welcome to fraktul.");
    await expect(caption).not.toHaveText("");
    await expect(card(page)).toContainText("0:12 / 0:25");
    const fill = await card(page).getByTestId("fraktul-map-tour-progress").locator(".fill").evaluate((f) => parseFloat((f as HTMLElement).style.width));
    expect(fill).toBeGreaterThan(40);
    expect(fill).toBeLessThan(60);
    // Past the last caption, the line is empty.
    await playTo(page, 40);
    await expect(caption).toHaveText("");
  });

  test("cues move the highlight while the voice talks", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "Read");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await counter(page, "4 of 6");
    await expect.poll(() => lit(page)).toEqual(["page", "reader"]);
    await card(page).getByRole("button", { name: "▶ Listen" }).click();
    await expect.poll(async () => (await media(page)).paused).toBe(false);
    // Stop 4 says "page" first, then "reader" from 3.27 s.
    await playTo(page, 1);
    await expect.poll(() => lit(page)).toEqual(["page"]);
    await playTo(page, 4);
    await expect.poll(() => lit(page)).toEqual(["reader"]);
    await playTo(page, 0.5);
    await expect.poll(() => lit(page)).toEqual(["page"]);
  });

  test("before its first cue a stop lights what the step names", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "▶ Listen");
    // Stop 1's only cue is at 8.39 s.
    await playTo(page, 2);
    await expect.poll(() => lit(page)).toEqual(["author", "model_file"]);
  });

  test("clicking the progress bar seeks", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "▶ Listen");
    const bar = card(page).getByTestId("fraktul-map-tour-progress");
    const b = (await bar.boundingBox())!;
    await page.mouse.move(b.x + b.width * 0.75, b.y + b.height / 2, { steps: 5 });
    await page.mouse.click(b.x + b.width * 0.75, b.y + b.height / 2);
    const t = (await media(page)).t;
    // Three quarters of a 25.78 s narration (or of the file's own length, once the browser knows it).
    expect(t).toBeGreaterThan(17);
    expect(t).toBeLessThan(21);
  });

  test("the speed button cycles 1×, 1.25×, 1.5×, 0.85× and back", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "▶ Listen");
    const speed = card(page).getByTestId("fraktul-map-tour-speed");
    await expect(speed).toHaveText("1×");
    for (const [label, rate] of [["1.25×", 1.25], ["1.5×", 1.5], ["0.85×", 0.85], ["1×", 1], ["1.25×", 1.25]] as const) {
      await speed.click();
      await expect(speed).toHaveText(label);
      expect((await media(page)).rate).toBe(rate);
    }
  });

  // Setting the next stop's file resets the element's rate to the default, so the speed has to be set again.
  test("the chosen speed carries to the next stop", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "▶ Listen");
    await card(page).getByTestId("fraktul-map-tour-speed").click();
    await expect(card(page).getByTestId("fraktul-map-tour-speed")).toHaveText("1.25×");
    await next(page).click();
    await counter(page, "2 of 6");
    await expect(card(page).getByTestId("fraktul-map-tour-speed")).toHaveText("1.25×");
    await expect.poll(async () => (await media(page)).rate).toBe(1.25);
  });

  test("when a stop's narration ends, the tour moves on by itself", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "▶ Listen");
    await finishAudio(page);
    await counter(page, "2 of 6");
    await expect(page).toHaveURL(/step=2$/);
    await expect.poll(async () => new URL((await media(page)).src).pathname).toBe(`${MAP}voice/how-it-works/how-it-works-2.mp3`);
  });

  test("at a branch the voice waits longer and says so; the reader can pick a branch meanwhile", async ({ page }) => {
    await openStubbed(page, "model-file?tour=write-a-model&step=3");
    await card(page).getByRole("button", { name: "▶ Listen" }).click();
    await expect.poll(async () => (await media(page)).paused).toBe(false);
    await finishAudio(page);
    await expect(card(page).getByTestId("fraktul-map-tour-caption")).toHaveText("Pick a branch, or the tour carries on in a few seconds.");
    // The grace period is the thing under test: still here after the 1.5 s a plain stop waits.
    await page.waitForTimeout(2500);
    await counter(page, "3 of 6");
    await expect(card(page)).toContainText("4 of 6", { timeout: 8000 });
    await expect(page).toHaveURL(/step=4$/);
  });

  test("picking a branch while the voice waits cancels the wait", async ({ page }) => {
    await openStubbed(page, "model-file?tour=write-a-model&step=3");
    await card(page).getByRole("button", { name: "▶ Listen" }).click();
    await finishAudio(page);
    await card(page).getByRole("button", { name: "How diagrams chain →" }).click();
    await counter(page, "Diagrams that chain · 1 of 6");
    // A spoken tour stays spoken across the branch.
    await expect.poll(async () => new URL((await media(page)).src).pathname).toBe(`${MAP}voice/diagrams-that-chain/diagrams-that-chain-1.mp3`);
    await page.waitForTimeout(6500);
    await counter(page, "Diagrams that chain · 1 of 6");
  });

  test("the last stop's voice ends the tour in words, and stays there", async ({ page }) => {
    await openStubbed(page, "fraktul?tour=how-it-works&step=6");
    await card(page).getByRole("button", { name: "▶ Listen" }).click();
    await expect.poll(async () => (await media(page)).paused).toBe(false);
    await finishAudio(page);
    await expect(card(page).getByTestId("fraktul-map-tour-caption")).toHaveText("End of the tour.");
    await page.waitForTimeout(2000);
    await counter(page, "6 of 6");
  });

  test("a read tour does not move on by itself", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "▶ Listen");
    await card(page).getByRole("button", { name: "End the tour" }).click();
    await startFromDialog(page, "How fraktul works", "Read");
    // The audio element is the same one; an 'ended' from it must not drive a tour that is only being read.
    await finishAudio(page);
    await page.waitForTimeout(2000);
    await counter(page, "1 of 6");
  });

  test("leaving the tour stops the voice: ×, Finish and Dive in", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "How fraktul works", "▶ Listen");
    await expect.poll(async () => (await media(page)).paused).toBe(false);
    await card(page).getByRole("button", { name: "End the tour" }).click();
    await expect(card(page)).toBeHidden();
    await expect.poll(async () => (await media(page)).paused).toBe(true);
    // No auto-advance is left behind once the tour is over.
    await finishAudio(page);
    await page.waitForTimeout(2000);
    await expect(card(page)).toBeHidden();
    await expect(page).toHaveURL(/#fraktul$/);

    await startFromDialog(page, "How fraktul works", "▶ Listen");
    await expect.poll(async () => (await media(page)).paused).toBe(false);
    await card(page).getByRole("button", { name: "Model file ↘" }).click();
    await expect.poll(async () => (await media(page)).paused).toBe(true);
    await expect(page).toHaveURL(/#model-file\?tour=how-it-works&step=1$/);

    await page.evaluate(() => { location.hash = "fraktul?tour=how-it-works&step=6"; });
    await counter(page, "6 of 6");
    await card(page).getByRole("button", { name: "▶ Listen" }).click();
    await expect.poll(async () => (await media(page)).paused).toBe(false);
    await card(page).getByRole("button", { name: "Finish" }).click();
    await expect(card(page)).toBeHidden();
    await expect.poll(async () => (await media(page)).paused).toBe(true);
  });

  test("ending the tour while the voice waits at a branch cancels the move", async ({ page }) => {
    await openStubbed(page, "model-file?tour=write-a-model&step=3");
    await card(page).getByRole("button", { name: "▶ Listen" }).click();
    await finishAudio(page);
    await card(page).getByRole("button", { name: "End the tour" }).click();
    await page.waitForTimeout(6500);
    await expect(card(page)).toBeHidden();
    await expect(page).toHaveURL(/#model-file$/);
  });
});

test.describe("links to a stop", () => {
  test("a link to a stop opens the tour there, on the stop's own level", async ({ page }) => {
    await openStubbed(page, "fraktul?tour=keep-it-true&step=3");
    await expect(card(page)).toBeVisible();
    await counter(page, "Keep the map true · 3 of 6");
    await expect(card(page).getByRole("heading", { name: "Tours can't break" })).toBeVisible();
    // The link named the top level, but the stop lives in Check: the tour takes the reader there.
    await expect(page).toHaveURL(/#check\?tour=keep-it-true&step=3$/);
    await expect(page.getByTestId("fraktul-map-nav")).toContainText("Check");
    await expect.poll(() => lit(page)).toEqual(["tours_ok"]);
    // A link starts a fresh trail: nothing to go back to, and nothing spoken until asked.
    await expect(prev(page)).toBeDisabled();
    expect((await media(page)).plays).toEqual([]);
  });

  test("a tour link with no step, or step 0, starts at the first stop", async ({ page }) => {
    await openStubbed(page, "?tour=publish-the-map");
    await counter(page, "Publish the map · 1 of 4");
    await expect(page).toHaveURL(/#publish\?tour=publish-the-map&step=1$/);
    await page.evaluate(() => { location.hash = "publish?tour=voice-tours&step=0"; });
    await counter(page, "Make a tour talk · 1 of 5");
    await expect(page).toHaveURL(/#voice\?tour=voice-tours&step=1$/);
  });

  test("a link to an unknown tour or a step past the end opens the map without a tour", async ({ page }) => {
    await openStubbed(page, "fraktul?tour=no-such-tour&step=1");
    await expect(card(page)).toBeHidden();
    await expect(page).toHaveURL(/#fraktul$/);
    await page.goto("about:blank");
    await page.goto(`${MAP}#fraktul?tour=how-it-works&step=99`);
    await expect(page.getByTestId("fraktul-map-canvas").locator("svg g.node").first()).toBeVisible();
    await expect(card(page)).toBeHidden();
    await expect(page).toHaveURL(/#fraktul$/);
  });

  test("reloading a tour's address comes back to the same stop", async ({ page }) => {
    await openStubbed(page);
    await startFromDialog(page, "Write a model", "Read");
    await next(page).click();
    await next(page).click();
    await expect(page).toHaveURL(/#model-file\?tour=write-a-model&step=3$/);
    await page.reload();
    await expect(card(page)).toBeVisible();
    await counter(page, "Write a model · 3 of 6");
    await expect.poll(() => lit(page)).toEqual(["diagram"]);
  });

  test("changing the step in the address moves the open tour there", async ({ page }) => {
    await openStubbed(page, "fraktul?tour=how-it-works&step=1");
    await counter(page, "1 of 6");
    await page.evaluate(() => { location.hash = "fraktul?tour=how-it-works&step=5"; });
    await counter(page, "5 of 6");
    await expect(card(page).getByRole("heading", { name: "Tours that talk" })).toBeVisible();
    await expect.poll(() => lit(page)).toEqual(["voice"]);
    // And to a stop of another tour, on another level.
    await page.evaluate(() => { location.hash = "fraktul?tour=write-a-model&step=2"; });
    await counter(page, "Write a model · 2 of 6");
    await expect(page).toHaveURL(/#model-file\?tour=write-a-model&step=2$/);
  });

  test("the address is replaced, not stacked, as a tour moves, so a copied link names exactly this stop", async ({ page }) => {
    await openStubbed(page);
    const before = await page.evaluate(() => history.length);
    await startFromDialog(page, "How fraktul works", "Read");
    await next(page).click();
    await next(page).click();
    await counter(page, "3 of 6");
    expect(tourParams(page)).toEqual({ path: "fraktul", tour: "how-it-works", step: "3" });
    expect(await page.evaluate(() => history.length)).toBe(before);
  });

  test("a link into a stop in 3D opens the tour in 3D", async ({ page }) => {
    await page.addInitScript(stubMedia);
    await page.goto(`${MAP}#fraktul?tour=how-it-works&step=2&view=3d`);
    await expect(card(page)).toBeVisible();
    await expect(page.getByTestId("fraktul-map-space")).toBeVisible();
    await counter(page, "2 of 6");
    await expect(page.getByTestId("fraktul-map-3d")).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/#fraktul\?tour=how-it-works&step=2&view=3d/);
    await page.keyboard.press("ArrowRight");
    await counter(page, "3 of 6");
    await expect(page).toHaveURL(/step=3&view=3d/);
  });
});
