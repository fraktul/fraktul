import { expect, test, type Page } from "@playwright/test";
import { MAP } from "./map.ts";

// A page that embeds the map and talks to it (docs: Add to your site, "Talking to an embedded map"). e2e/host/messages.html
// is that page: it opens the map with ?embed&host=<its own origin>, writes every message the map sends into a log, and
// sends goto, tour and control with the fields typed into a box.

type Msg = { fraktul: number; type: string; [k: string]: any };
const HOST = "/host/messages.html";
const frame = (page: Page) => page.frameLocator('[data-testid="frame"]');
/** Every message the map has sent the host page, in order. */
const log = async (page: Page): Promise<Msg[]> => ((await page.getByTestId("log").textContent()) ?? "").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const ofType = async (page: Page, type: string) => (await log(page)).filter((m) => m.type === type);
const lastLocation = async (page: Page) => (await ofType(page, "location")).at(-1);
async function send(page: Page, type: "goto" | "tour" | "control" | "card", fields: object) {
  await page.getByTestId("fields").fill(JSON.stringify(fields));
  await page.getByTestId(`send-${type}`).click();
}
/** Opens the host page and waits until the map said it is ready. */
async function openHost(page: Page, query = "", hash = "") {
  await page.goto(`${HOST}${query}${hash}`);
  await expect.poll(() => ofType(page, "ready").then((r) => r.length)).toBe(1);
}

// The narration never really plays here: play() and pause() fire their events, and a test ends a stop's audio by
// firing "ended", so the move to the next stop can be timed exactly. It runs in the map's frame too.
function stubMedia() {
  const P = HTMLMediaElement.prototype, paused = new WeakMap<HTMLMediaElement, boolean>();
  Object.defineProperty(P, "paused", { configurable: true, get() { return paused.get(this) ?? true; } });
  Object.defineProperty(P, "ended", { configurable: true, get() { return (this as any).__ended ?? false; } });
  P.play = function (this: HTMLMediaElement) { (window as any).__media = this; (this as any).__ended = false; paused.set(this, false); this.dispatchEvent(new Event("play")); return Promise.resolve(); };
  P.pause = function (this: HTMLMediaElement) { if (paused.get(this) === false) { paused.set(this, true); this.dispatchEvent(new Event("pause")); } };
  (window as any).__end = () => { const a = (window as any).__media; a.__ended = true; paused.set(a, true); a.dispatchEvent(new Event("pause")); a.dispatchEvent(new Event("ended")); };
}
const endAudio = (page: Page) => page.frame({ url: /\/fraktuls\/fraktul\// })!.evaluate(() => (window as any).__end());

test.describe("talking to an embedded map", () => {
  test("ready comes first, once the first level is drawn, and carries where the map is", async ({ page }) => {
    await openHost(page, "", "#check");
    const [first, ...rest] = await log(page);
    expect(first.type).toBe("ready");
    expect(first).toMatchObject({ fraktul: 1, title: "fraktul, mapped with fraktul", root: "fraktul", tours: 8, ask: false });
    expect(first.location).toEqual({
      link: "check", view: { key: "node:check", title: "Check" }, selected: null,
      trail: [{ key: "node:fraktul", title: "fraktul" }, { key: "node:check", title: "Check" }], repo: "fraktul", tour: null,
    });
    expect(rest).toEqual([]);
  });

  test("clicking into a block tells the host the new place, with its trail", async ({ page }) => {
    await openHost(page);
    await frame(page).locator("svg g.node").filter({ hasText: "Model file" }).first().click();
    await expect.poll(async () => (await lastLocation(page))?.link).toBe("model-file");
    const loc = await lastLocation(page);
    expect(loc.trail.map((t: { key: string }) => t.key)).toEqual(["node:fraktul", "node:model_file"]);
    expect(loc.view).toEqual({ key: "node:model_file", title: "Model file" });
    // A box without a level of its own is selected, and the host hears that too.
    await frame(page).locator("svg g.node").filter({ hasText: "status and kind" }).first().click();
    await expect.poll(async () => (await lastLocation(page))?.selected).toEqual({ key: "box:status", title: "status" });
    expect((await lastLocation(page)).link).toBe("model-file/status");
  });

  test("goto brings up a block, a block with no diagram, a function, or a link", async ({ page }) => {
    await openHost(page);
    await send(page, "goto", { key: "node:check" });
    await expect.poll(async () => (await lastLocation(page))?.view.key).toBe("node:check");

    await send(page, "goto", { key: "node:skill" });
    await expect.poll(async () => (await lastLocation(page))?.selected?.key).toBe("node:skill");
    expect((await lastLocation(page)).view.key).toBe("node:ai");
    await expect(frame(page).getByTestId("fraktul-map-panel")).toBeVisible();

    const fn = "fn:fraktul:src/lib/check.ts#modelDepth";
    await send(page, "goto", { key: fn });
    await expect.poll(async () => (await lastLocation(page))?.view.key).toBe(fn);
    expect((await lastLocation(page)).trail.at(-1)).toEqual({ key: fn, title: "modelDepth()" });

    await send(page, "goto", { link: "voice" });
    await expect.poll(async () => (await lastLocation(page))?.view.key).toBe("node:voice");

    await send(page, "goto", { key: "node:nowhere" });
    await expect.poll(() => ofType(page, "error")).toEqual([{ fraktul: 1, type: "error", for: "goto", message: "nothing on the map is node:nowhere" }]);
    await send(page, "tour", { tour: "how-it-works", step: 99 });
    await expect.poll(async () => (await ofType(page, "error")).length).toBe(2);
    expect((await ofType(page, "error"))[1].for).toBe("tour");
  });

  test("goto with focus marks those boxes on that level, and the next goto takes the marks away", async ({ page }) => {
    await openHost(page);
    const marked = frame(page).locator('[data-testid="fraktul-map-canvas"] svg.is-asked g.node.is-focus');
    await send(page, "goto", { key: "node:fraktul", focus: ["model_file", "no-such-box"] });
    await expect(marked).toHaveCount(1);
    await expect(marked).toContainText("Model file");
    await send(page, "goto", { key: "node:check" });
    await expect.poll(async () => (await lastLocation(page))?.view.key).toBe("node:check");
    await expect(marked).toHaveCount(0);
    await send(page, "goto", { key: "node:fraktul", focus: "model_file" });
    await expect.poll(async () => (await ofType(page, "error")).at(-1)?.message).toBe("focus takes a list of boxes");
  });

  test("goto and tour close a Notes or Tours list the reader left open, which would cover what the host asked for", async ({ page }) => {
    await openHost(page, "", "#check?notes=gotcha");
    await expect(frame(page).getByTestId("fraktul-map-notes-dialog")).toBeVisible();
    await send(page, "goto", { key: "node:skill" });
    await expect(frame(page).getByTestId("fraktul-map-notes-dialog")).toBeHidden();
    await expect.poll(async () => (await lastLocation(page))?.selected?.key).toBe("node:skill");
    expect((await lastLocation(page)).link).not.toContain("notes=");
    // A link says for itself whether the Notes view is open.
    await send(page, "goto", { link: "voice?notes=decision" });
    await expect(frame(page).getByTestId("fraktul-map-notes-dialog")).toBeVisible();
    await send(page, "goto", { link: "check" });
    await expect(frame(page).getByTestId("fraktul-map-notes-dialog")).toBeHidden();
    await expect.poll(async () => (await lastLocation(page))?.link).toBe("check");
    await frame(page).getByTestId("fraktul-map-tours").click();
    await expect(frame(page).getByTestId("fraktul-map-tours-dialog")).toBeVisible();
    await send(page, "tour", { tour: "how-it-works", step: 2 });
    await expect(frame(page).getByTestId("fraktul-map-tours-dialog")).toBeHidden();
    await expect.poll(async () => (await lastLocation(page))?.tour?.step).toBe(2);
  });

  test("tour with play speaks the stop; pause and play hold back and then make the move to the next stop", async ({ page }) => {
    await page.addInitScript(stubMedia);
    await openHost(page);
    await send(page, "tour", { tour: "how-it-works", step: 2, play: true });
    await expect.poll(() => ofType(page, "audio")).toEqual([{ fraktul: 1, type: "audio", state: "playing", kind: "tour", tour: "how-it-works", step: 2, more: false }]);
    expect((await lastLocation(page)).tour).toEqual({ id: "how-it-works", title: "How fraktul works", step: 2, steps: 6, stepId: "how-it-works-2", stop: expect.objectContaining({ here: true, back: false, next: true, ends: null }) });

    await send(page, "control", { action: "pause" });
    await expect.poll(async () => (await ofType(page, "audio")).map((m) => m.state)).toEqual(["playing", "paused"]);
    await send(page, "control", { action: "play" });
    await expect.poll(async () => (await ofType(page, "audio")).map((m) => m.state)).toEqual(["playing", "paused", "playing"]);

    // The stop's audio ends: the tour will go on by itself, unless the host pauses in the short wait.
    await endAudio(page);
    await expect.poll(async () => (await ofType(page, "audio")).at(-1)).toMatchObject({ state: "ended", more: true, step: 2 });
    await send(page, "control", { action: "pause" });
    await expect.poll(async () => (await ofType(page, "audio")).at(-1)?.state).toBe("paused");
    await page.waitForTimeout(2500);
    expect((await lastLocation(page)).tour.step).toBe(2);
    await send(page, "control", { action: "play" });
    await expect.poll(async () => (await lastLocation(page))?.tour?.step).toBe(3);
    await expect.poll(async () => (await ofType(page, "audio")).at(-1)).toMatchObject({ state: "playing", step: 3 });

    await send(page, "control", { action: "end" });
    await expect.poll(async () => (await lastLocation(page))?.tour).toBe(null);
    await expect(frame(page).getByTestId("fraktul-map-tour-card")).toBeHidden();
  });

  test("a key named like an Object member is unknown: goto answers error, and nothing throws", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openHost(page);
    for (const key of ["node:constructor", "node:toString", "node:__proto__", "constructor", "fn:hasOwnProperty"]) await send(page, "goto", { key });
    await expect.poll(async () => (await ofType(page, "error")).map((m) => m.message)).toEqual([
      "nothing on the map is node:constructor", "nothing on the map is node:toString", "nothing on the map is node:__proto__",
      "nothing on the map is constructor", "nothing on the map is fn:hasOwnProperty",
    ]);
    expect(errors).toEqual([]);
  });

  // The browser rejects play() for two reasons. NotAllowedError is an autoplay refusal: the host must hear blocked.
  // AbortError means a pause or a new stop came first, which the host already knows about: it is not blocked.
  for (const [name, blocked] of [["AbortError", false], ["NotAllowedError", true]] as const) {
    test(`a play() rejected with ${name} ${blocked ? "is" : "is not"} audio blocked`, async ({ page }) => {
      await page.addInitScript(stubMedia);
      await page.addInitScript((n) => { HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException("stub", n)); }, name);
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await openHost(page);
      await send(page, "tour", { tour: "how-it-works", step: 2, play: true });
      await expect.poll(async () => (await lastLocation(page))?.tour?.step).toBe(2);
      await page.waitForTimeout(500);
      expect((await ofType(page, "audio")).map((m) => m.state)).toEqual(blocked ? ["blocked"] : []);
      expect(errors).toEqual([]);
    });
  }

  test("the map's real narration plays from a link with play=1, and the host hears it", async ({ page }) => {
    await openHost(page, "", "#?tour=keep-it-true&step=6&play=1");
    await expect.poll(async () => (await ofType(page, "audio")).map((m) => m.state), { timeout: 10_000 }).toContain("playing");
    await expect(frame(page).getByTestId("fraktul-map-tour-play")).toBeVisible();
    expect((await lastLocation(page) ?? (await ofType(page, "ready"))[0].location).link).not.toContain("play");
    await send(page, "control", { action: "pause" });
    await expect.poll(async () => (await ofType(page, "audio")).at(-1)?.state).toBe("paused");
  });

  test("a message from another window, or for another origin, changes nothing and gets no reply", async ({ page }) => {
    await openHost(page);
    const before = await log(page);
    await page.frame({ url: "about:srcdoc" })!.evaluate(() => (parent.frames[0] as Window).postMessage({ fraktul: 1, type: "goto", key: "node:check" }, "*"));
    await page.waitForTimeout(800);
    expect(await log(page)).toEqual(before);
    await expect(frame(page).getByTestId("fraktul-map-crumb")).toHaveText(["fraktul"]);

    // A map told that its host is somewhere else ignores this page and sends it nothing.
    await page.goto(`${HOST}?host=${encodeURIComponent("https://example.com")}`);
    await expect(frame(page).locator("svg g.node").first()).toBeVisible();
    await send(page, "goto", { key: "node:check" });
    await page.waitForTimeout(800);
    expect(await log(page)).toEqual([]);
    await expect(frame(page).getByTestId("fraktul-map-crumb")).toHaveText(["fraktul"]);
  });

  test("without host the map sends nothing", async ({ page }) => {
    await page.goto(`${HOST}?nohost=1`);
    await frame(page).locator("svg g.node").filter({ hasText: "Model file" }).first().click();
    await expect(frame(page).getByTestId("fraktul-map-crumb")).toHaveText(["fraktul", "Model file"]);
    await page.waitForTimeout(500);
    expect(await log(page)).toEqual([]);
  });

  test("on its own page, a link with play=1 starts the stop in Listen mode and leaves play out of the address", async ({ page }) => {
    await page.addInitScript(stubMedia);
    await page.goto(`${MAP}#?tour=voice-tours&step=2&play=1`);
    await expect(page.getByTestId("fraktul-map-tour-play")).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as any).__media?.src ?? "")).toContain("voice/voice-tours/voice-tours-2.mp3");
    await expect(page).toHaveURL(/#voice\?tour=voice-tours&step=2$/);
  });

  test("Ask about this is there only when the page asks for it", async ({ page }) => {
    await openHost(page, "", "#check");
    await frame(page).getByTestId("fraktul-map-panel-toggle").click();
    await expect(frame(page).getByTestId("fraktul-map-panel")).toContainText("Check");
    await expect(frame(page).getByTestId("fraktul-map-ask")).toHaveCount(0);
    // Without host, ask=1 alone is not enough.
    await page.goto(`${HOST}?nohost=1&ask=1#check`);
    await frame(page).getByTestId("fraktul-map-panel-toggle").click();
    await expect(frame(page).getByTestId("fraktul-map-panel")).toContainText("Check");
    await expect(frame(page).getByTestId("fraktul-map-ask")).toHaveCount(0);
    // Nor on its own page.
    await page.goto(`${MAP}?ask=1#check`);
    await expect(page.getByTestId("fraktul-map-panel")).toContainText("Check");
    await expect(page.getByTestId("fraktul-map-ask")).toHaveCount(0);
  });

  test("Ask about this on a block, on a function and in a hover card sends what it is about, and nothing else", async ({ page }) => {
    await openHost(page, "?ask=1", "#check");
    expect((await ofType(page, "ready"))[0].ask).toBe(true);
    await frame(page).getByTestId("fraktul-map-panel-toggle").click();
    await frame(page).getByTestId("fraktul-map-panel").getByTestId("fraktul-map-ask").click();
    await expect.poll(() => ofType(page, "ask")).toEqual([{
      fraktul: 1, type: "ask", link: "check", tour: null,
      about: { kind: "block", key: "node:check", title: "Check", block: "check", repo: "fraktul", path: null, function: null, lines: null },
    }]);
    // Nothing moved: no location came with it.
    expect((await log(page)).map((m) => m.type)).toEqual(["ready", "ask"]);

    const map = await (await page.request.get("/fraktuls/fraktul/fraktul.json")).json();
    const fn = map.functions.find((f: { name: string }) => f.name === "modelDepth");
    await send(page, "goto", { key: fn.key });
    await expect.poll(async () => (await lastLocation(page))?.view.key).toBe(fn.key);
    await frame(page).getByTestId("fraktul-map-panel").getByTestId("fraktul-map-ask").click();
    await expect.poll(async () => (await ofType(page, "ask")).length).toBe(2);
    expect((await ofType(page, "ask"))[1].about).toEqual({ kind: "function", key: fn.key, title: "modelDepth()", block: "check", repo: "fraktul", path: "src/lib/check.ts", function: "modelDepth", lines: [fn.line, fn.end] });

    // A hover card offers it too, for the box under the pointer.
    await send(page, "goto", { key: "node:fraktul" });
    await expect.poll(async () => (await lastLocation(page))?.view.key).toBe("node:fraktul");
    await frame(page).locator("svg g.node").filter({ hasText: "Voice tours" }).first().hover();
    await frame(page).getByTestId("fraktul-map-peek").getByTestId("fraktul-map-ask").click();
    await expect.poll(async () => (await ofType(page, "ask")).length).toBe(3);
    expect((await ofType(page, "ask"))[2].about).toMatchObject({ kind: "block", key: "node:voice", title: "Voice tours", block: "voice" });
  });

  test("a host can show the tour in a place of its own: the card leaves the map, and its buttons are messages", async ({ page }) => {
    await openHost(page);
    await send(page, "tour", { tour: "how-it-works" });
    const card = frame(page).getByTestId("fraktul-map-tour-card"), stop = async () => (await lastLocation(page))?.tour;
    await expect(card).toBeVisible();
    await expect.poll(async () => (await stop())?.stop).toMatchObject({ here: true, back: false, next: true });
    expect((await stop()).stop.title).toBe(await card.locator("h3").textContent());
    await send(page, "card", { shown: false });
    await expect(card).toBeHidden();
    await send(page, "control", { action: "next" });
    await expect.poll(async () => (await stop())?.step).toBe(2);
    await expect(card).toBeHidden();
    expect((await stop()).stop.back).toBe(true);
    // Walked away, and back again.
    await send(page, "goto", { key: "node:check" });
    await expect.poll(async () => (await stop())?.stop.here).toBe(false);
    await send(page, "control", { action: "resume" });
    await expect.poll(async () => (await stop())?.stop.here).toBe(true);
    await send(page, "control", { action: "back" });
    await expect.poll(async () => (await stop())?.step).toBe(1);
    await send(page, "card", { shown: true });
    await expect(card).toBeVisible();
    await send(page, "tour", { tour: "how-it-works", step: 6 });
    await expect.poll(async () => (await stop())?.stop.next).toBe(false);
    await send(page, "control", { action: "next" });
    await expect.poll(stop).toBe(null);
    await send(page, "tour", { tour: "how-it-works" });
    await send(page, "control", { action: "branch", branch: 99 });
    await expect.poll(async () => (await ofType(page, "error")).at(-1)?.message).toContain("no branch 99");
  });
});
