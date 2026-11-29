import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { box, glideTo, MAP, openMap } from "./map.ts";

// Recording a walkthrough: Record in the Tours dialog starts the microphone and logs every move (the level shown, the
// box pointed at, the box selected); Stop asks to save it; Play it back replays the moves against the audio; Save file
// downloads it as JSON for `fraktul import-recording`; recordings shipped with the map are listed with the tours.
// Chromium's fake microphone stands in for a real one (a steady tone), so MediaRecorder makes real audio.
test.use({ launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] }, permissions: ["microphone"] });

const ids = {
  tours: "fraktul-map-tours", dialog: "fraktul-map-tours-dialog", record: "fraktul-map-record", bar: "fraktul-map-rec-bar",
  stop: "fraktul-map-rec-stop", save: "fraktul-map-rec-save", title: "fraktul-map-rec-title", summary: "fraktul-map-rec-summary",
  by: "fraktul-map-rec-by", preview: "fraktul-map-rec-preview", discard: "fraktul-map-rec-discard", saveBtn: "fraktul-map-rec-save-btn",
  card: "fraktul-map-tour-card", panel: "fraktul-map-panel", peek: "fraktul-map-peek",
};

async function startRecording(page: Page): Promise<void> {
  await page.getByTestId(ids.tours).click();
  await expect(page.getByTestId(ids.dialog)).toBeVisible();
  await page.getByTestId(ids.record).click();
  await expect(page.getByTestId(ids.bar)).toBeVisible();
}

/** The recording bar's clock; waiting for it to reach a second paces the moves, so each lands at its own time. */
const clock = (page: Page) => page.getByTestId("fraktul-map-rec-time");
async function waitSecond(page: Page, s: number): Promise<void> {
  await expect(clock(page)).toHaveText(`0:${String(s).padStart(2, "0")}`, { timeout: 5000 });
}

/**
 * Records: select the plain box "You write model.yaml" (second 1), point at "Check" by hovering until its card shows
 * (second 2), open "Model file" (second 3), then Stop at `stopAt` seconds. The save dialog is open afterwards.
 * The default leaves time after the last move, so the replay plays on for a while after it.
 */
async function recordWalk(page: Page, stopAt = 5): Promise<void> {
  await startRecording(page);
  await waitSecond(page, 1);
  await box(page, "You write model.yaml").click();
  await expect(page.getByTestId(ids.panel)).toContainText("A plain box");
  await waitSecond(page, 2);
  await glideTo(page, box(page, "Check"));
  await expect(page.getByTestId(ids.peek)).toContainText("Check");
  await page.mouse.move(5, 790, { steps: 5 });
  await waitSecond(page, 3);
  await box(page, "Model file").click();
  await expect(page).toHaveURL(/#model-file$/);
  if (stopAt > 3) await waitSecond(page, stopAt);
  await page.getByTestId(ids.stop).click();
  await expect(page.getByTestId(ids.save)).toBeVisible();
}

/** A silent mono 16-bit WAV, so a shipped recording has real audio to play against. */
function silentWav(seconds: number): Buffer {
  const rate = 8000, n = rate * seconds, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  return b;
}

test.describe("recording a walkthrough", () => {
  test("Record in the Tours dialog closes it, ends a running tour, and shows the recording bar with a running clock", async ({ page }) => {
    await openMap(page);
    // A tour is running when the recording starts: recording ends it.
    await page.getByTestId(ids.tours).click();
    await page.getByTestId(ids.dialog).getByRole("button", { name: /Start|Read/ }).first().click();
    await expect(page.getByTestId(ids.card)).toBeVisible();
    await page.getByTestId(ids.tours).click();
    const record = page.getByTestId(ids.record);
    await expect(record).toBeVisible();
    await expect(record).toHaveText(/Record a walkthrough/);
    await expect(page.getByTestId(ids.bar)).toBeHidden();
    await record.click();
    await expect(page.getByTestId(ids.dialog)).toBeHidden();
    await expect(page.getByTestId(ids.card)).toBeHidden();
    const bar = page.getByTestId(ids.bar);
    await expect(bar).toBeVisible();
    await expect(bar).toContainText("Recording");
    await expect(page.getByTestId(ids.stop)).toBeVisible();
    await waitSecond(page, 1);
    await waitSecond(page, 2);
  });

  test("the recording bar does not cover the top bar's search field, the legend or the details panel", async ({ page }) => {
    await openMap(page);
    await startRecording(page);
    const bar = (await page.getByTestId(ids.bar).boundingBox())!;
    for (const id of ["fraktul-map-search", "fraktul-map-legend", ids.panel]) {
      const o = (await page.getByTestId(id).boundingBox())!;
      const overlap = Math.max(0, Math.min(bar.x + bar.width, o.x + o.width) - Math.max(bar.x, o.x)) * Math.max(0, Math.min(bar.y + bar.height, o.y + o.height) - Math.max(bar.y, o.y));
      expect(overlap, `the bar over ${id}`).toBe(0);
    }
  });

  test("on a phone the recording bar is one line, over the diagram and not the details under it", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openMap(page);
    await startRecording(page);
    const bar = (await page.getByTestId(ids.bar).boundingBox())!;
    const canvas = (await page.getByTestId("fraktul-map-canvas").boundingBox())!;
    expect(bar.height).toBeLessThan(50);
    expect(bar.x).toBeGreaterThanOrEqual(canvas.x);
    expect(bar.x + bar.width).toBeLessThanOrEqual(canvas.x + canvas.width);
    expect(bar.y + bar.height).toBeLessThanOrEqual(canvas.y + canvas.height);
    await expect(page.getByTestId(ids.stop)).toBeInViewport();
  });

  test("Stop hides the bar and opens the save dialog with the length, empty fields and focus in Title", async ({ page }) => {
    await openMap(page);
    await startRecording(page);
    await waitSecond(page, 1);
    await page.getByTestId(ids.stop).click();
    await expect(page.getByTestId(ids.bar)).toBeHidden();
    const save = page.getByTestId(ids.save);
    await expect(save).toBeVisible();
    await expect(save.getByRole("heading")).toHaveText(/Save the walkthrough \(0:0[12]\)/);
    for (const [id, label] of [[ids.title, "Title"], [ids.summary, "One line about it"], [ids.by, "Your name"]]) {
      await expect(page.getByTestId(id)).toHaveValue("");
      await expect(save.getByLabel(label)).toBeVisible();
    }
    await expect(page.getByTestId(ids.title)).toBeFocused();
    for (const id of [ids.preview, ids.discard, ids.saveBtn]) await expect(page.getByTestId(id)).toBeVisible();
    // Modal: the map behind it is out of reach until the dialog closes.
    await expect(save).toHaveJSProperty("open", true);
    expect(await save.evaluate((d) => d.matches(":modal"))).toBe(true);
  });

  test("Play it back replays the moves from the start: the selection, the pointed box, then the level opened", async ({ page }) => {
    await openMap(page);
    await recordWalk(page);
    await page.getByTestId(ids.preview).click();
    await expect(page.getByTestId(ids.save)).toBeHidden();
    const card = page.getByTestId(ids.card);
    await expect(card).toBeVisible();
    await expect(card).toContainText("Recorded walkthrough");
    await expect(card.getByRole("heading")).toHaveText("Your recording (not saved yet)");
    // Back to where the recording started, though the map was left one level down.
    await expect(page).toHaveURL(/#fraktul$/);
    await expect(page.getByTestId(ids.panel)).toContainText("A plain box");
    await expect(box(page, "Check")).toHaveClass(/is-point/);
    await expect(page).toHaveURL(/#model-file$/, { timeout: 8000 });
    // The time runs, and when the audio ends the card goes away.
    await expect(card).toContainText(/0:0[1-5] \/ 0:0[56]/);
    await expect(card).toBeHidden({ timeout: 10_000 });
  });

  // The recorded audio can end a little before the time of a move made just before Stop: the replay still makes it.
  test("Play it back replays every move, including one made just before Stop", async ({ page }) => {
    await openMap(page);
    await recordWalk(page, 3);
    await page.getByTestId(ids.preview).click();
    await expect(page).toHaveURL(/#fraktul$/);
    await expect(page).toHaveURL(/#model-file$/, { timeout: 8000 });
  });

  test("the replay card: Space and the play button pause and resume, the fold button folds it, x stops the moves", async ({ page }) => {
    await openMap(page);
    await recordWalk(page);
    await page.getByTestId(ids.preview).click();
    const card = page.getByTestId(ids.card);
    const play = card.getByTestId("fraktul-map-tour-play");
    await expect(play).toHaveText("❚❚");
    await expect(page).toHaveURL(/#fraktul$/);
    await page.locator("body").press(" ");
    await expect(play).toHaveText("▶");
    await page.locator("body").press(" ");
    await expect(play).toHaveText("❚❚");
    await play.click();
    await expect(play).toHaveText("▶");
    await play.click();
    await expect(play).toHaveText("❚❚");
    const fold = card.getByRole("button", { name: "Fold the card to its title bar" });
    await fold.click();
    await expect(card.getByRole("heading")).toBeHidden();
    await expect(card).toContainText("Recorded walkthrough");
    await fold.click();
    await expect(card.getByRole("heading")).toBeVisible();
    // Stop once "Check" is pointed at, before the recording reaches "Model file": the card and the pointer mark go,
    // and the map stays where it is.
    await expect(box(page, "Check")).toHaveClass(/is-point/);
    await card.getByTestId("fraktul-map-replay-stop").click();
    await expect(card).toBeHidden();
    await expect(page.locator(".is-point")).toHaveCount(0);
    await page.waitForTimeout(5000); // longer than the rest of the recording: no move may land after Stop
    await expect(page).toHaveURL(/#fraktul$/);
  });

  // Until it has played through, a fresh recording's audio (MediaRecorder WebM) says its duration is Infinity: the
  // bar seeks by the recording's own length instead.
  test("clicking early in the progress bar seeks back, and the moves after that point are undone", async ({ page }) => {
    await openMap(page);
    await recordWalk(page);
    await page.getByTestId(ids.preview).click();
    const card = page.getByTestId(ids.card), panel = page.getByTestId(ids.panel);
    await expect(panel).toContainText("A plain box"); // the selection, a second in
    await card.getByTestId("fraktul-map-tour-play").click(); // pause, so time stays where the click puts it
    const bar = (await card.getByTestId("fraktul-map-tour-progress").boundingBox())!;
    await page.mouse.click(bar.x + 2, bar.y + bar.height / 2);
    await expect(card).toContainText(/0:00 \/ 0:0[56]/);
    await expect(panel).not.toContainText("A plain box");
  });

  test("Save file downloads the walkthrough as JSON named after its title, with the fields, the steps and the audio", async ({ page }) => {
    await openMap(page);
    await recordWalk(page);
    const save = page.getByTestId(ids.save);
    const len = (await save.getByRole("heading").textContent())!.match(/\((\d+):(\d+)\)/)!;
    await page.getByTestId(ids.title).fill("  How a model gets checked!  ");
    await page.getByTestId(ids.summary).fill("From the YAML file to a checked map");
    await page.getByTestId(ids.by).fill("Ada");
    const download = page.waitForEvent("download");
    await page.getByTestId(ids.saveBtn).click();
    const d = await download;
    const name = d.suggestedFilename();
    expect(name).toMatch(/^how-a-model-gets-checked-\d{4}-\d{2}-\d{2}\.json$/);
    const rec = JSON.parse(readFileSync((await d.path())!, "utf8"));
    expect(rec).toMatchObject({ id: name.replace(/\.json$/, ""), title: "How a model gets checked!", summary: "From the YAML file to a checked map", by: "Ada" });
    expect(new Date(rec.recorded).getTime()).toBeGreaterThan(Date.now() - 60_000);
    // The dialog shows whole seconds; the file keeps a tenth, rounded.
    const shown = Number(len[1]) * 60 + Number(len[2]);
    expect(rec.duration).toBeGreaterThanOrEqual(shown);
    expect(rec.duration).toBeLessThanOrEqual(shown + 1);
    expect(rec.mime).toMatch(/^audio\//);
    expect(rec.audio.length).toBeGreaterThan(1000);
    expect(Buffer.from(rec.audio, "base64").length).toBeGreaterThan(500);
    // Every move, in order, at rising times: the start level, the selection, the pointed box, the level opened.
    expect(rec.events.map((e: any) => e.kind)).toEqual(["view", "select", "point", "view"]);
    expect(rec.events[0]).toMatchObject({ t: 0, stack: [{ key: "node:fraktul", expanded: [] }] });
    expect(rec.events[1].key).toMatch(/author/);
    expect(rec.events[2].rid).toBe("check");
    expect(rec.events[3].stack.map((v: any) => v.key)).toEqual(["node:fraktul", "node:model_file"]);
    const ts = rec.events.map((e: any) => e.t);
    expect(ts).toEqual([...ts].sort((a, b) => a - b));
    expect(ts[3]).toBeLessThanOrEqual(rec.duration);
    // The dialog stays, and says where the file went and how to add it to the map.
    await expect(save).toBeVisible();
    await expect(page.getByTestId("fraktul-map-rec-done")).toContainText(`Saved ${name} to your downloads`);
    await expect(save).toContainText(`fraktul import-recording ~/Downloads/${name}`);
  });

  test("Save file with no title names the file Walkthrough", async ({ page }) => {
    await openMap(page);
    await startRecording(page);
    await page.getByTestId(ids.stop).click();
    const download = page.waitForEvent("download");
    await page.getByTestId(ids.saveBtn).click();
    const d = await download;
    expect(d.suggestedFilename()).toMatch(/^walkthrough-\d{4}-\d{2}-\d{2}\.json$/);
    const rec = JSON.parse(readFileSync((await d.path())!, "utf8"));
    expect(rec).toMatchObject({ title: "Walkthrough", summary: "", by: "" });
    expect(rec.events).toHaveLength(1);
  });

  test("Discard closes the dialog and throws the recording away: nothing plays, nothing downloads", async ({ page }) => {
    await openMap(page);
    let downloads = 0;
    page.on("download", () => downloads++);
    await recordWalk(page);
    await page.getByTestId(ids.discard).click();
    await expect(page.getByTestId(ids.save)).toBeHidden();
    await expect(page.getByTestId(ids.card)).toBeHidden();
    await expect(page.getByTestId(ids.bar)).toBeHidden();
    await expect(page).toHaveURL(/#model-file$/);
    expect(downloads).toBe(0);
    // The map is the reader's again: a key climbs a level.
    await page.locator("body").press("u");
    await expect(page).toHaveURL(/#fraktul$/);
  });

  test("Escape in the save dialog closes it and leaves the map where it is", async ({ page }) => {
    await openMap(page);
    await recordWalk(page);
    await expect(page.getByTestId(ids.title)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId(ids.save)).toBeHidden();
    await expect(page).toHaveURL(/#model-file$/);
  });

  // Focus off the dialog's fields (a click on its heading): U or Backspace must not climb the map behind the modal.
  test("the map's keys do nothing behind the open save dialog", async ({ page }) => {
    await openMap(page);
    await recordWalk(page);
    await page.getByTestId(ids.save).getByRole("heading").click();
    await page.keyboard.press("u");
    await page.keyboard.press("Backspace");
    await expect(page.getByTestId(ids.save)).toBeVisible();
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/#model-file$/);
  });

  test("a second recording's save dialog does not still say the first was saved", async ({ page }) => {
    await openMap(page);
    await startRecording(page);
    await page.getByTestId(ids.stop).click();
    const download = page.waitForEvent("download");
    await page.getByTestId(ids.saveBtn).click();
    await download;
    const save = page.getByTestId(ids.save);
    await expect(save).toContainText("Saved ");
    await page.keyboard.press("Escape");
    await expect(save).toBeHidden();
    await startRecording(page);
    await page.getByTestId(ids.stop).click();
    await expect(save).toBeVisible();
    await expect(page.getByTestId("fraktul-map-rec-done")).toBeHidden();
    await expect(save).not.toContainText("Saved ");
  });

  test("without a microphone, Record says so and nothing records", async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
    });
    await openMap(page);
    await page.getByTestId(ids.tours).click();
    await page.getByTestId(ids.record).click();
    await expect(page.getByTestId(ids.dialog)).toBeHidden();
    await expect(page.getByTestId(ids.panel)).toContainText("The microphone is not available here");
    await expect(page.getByTestId(ids.bar)).toBeHidden();
    await expect(page.getByTestId(ids.save)).toBeHidden();
  });

  test("a browser that cannot record shows no Record button", async ({ page }) => {
    await page.addInitScript(() => { delete (window as any).MediaRecorder; });
    await openMap(page);
    await page.getByTestId(ids.tours).click();
    await expect(page.getByTestId(ids.dialog)).toBeVisible();
    await expect(page.getByTestId(ids.record)).toBeHidden();
  });

  test("a touch screen shows no Record button", async ({ browser }) => {
    const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await openMap(page);
    await page.getByTestId(ids.tours).tap();
    await expect(page.getByTestId(ids.dialog)).toBeVisible();
    await expect(page.getByTestId(ids.record)).toBeHidden();
    await ctx.close();
  });
});

test.describe("recordings shipped with the map", () => {
  // What `fraktul import-recording` puts in recordings/ and `fraktul build` lists in the page's data; the e2e build has
  // none, so the page's data gets one here.
  const shipped = {
    id: "how-it-is-checked", title: "How it is checked", summary: "From the YAML file to a checked map", by: "Ada",
    recorded: "2026-11-01T10:00:00.000Z", duration: 3, mime: "audio/wav", file: "recordings/how-it-is-checked.wav",
    events: [
      { t: 0, kind: "view", stack: [{ key: "node:fraktul", expanded: [] }] },
      { t: 0.6, kind: "select", key: "box:author" },
      { t: 1.2, kind: "point", rid: "check" },
      { t: 1.8, kind: "view", stack: [{ key: "node:fraktul", expanded: [] }, { key: "node:model_file", expanded: [] }] },
    ],
  };
  test.beforeEach(async ({ page }) => {
    await page.route(`**${MAP}`, async (route) => {
      const res = await route.fetch();
      const body = await res.text();
      expect(body).toContain('"recordings":[]');
      await route.fulfill({ response: res, body: body.replace('"recordings":[]', `"recordings":${JSON.stringify([shipped])}`) });
    });
    await page.route(`**${MAP}recordings/how-it-is-checked.wav`, (route) => route.fulfill({ body: silentWav(3), contentType: "audio/wav" }));
  });

  test("a shipped recording is listed with the tours, with who made it, its length and date", async ({ page }) => {
    await openMap(page);
    await page.getByTestId(ids.tours).click();
    const item = page.getByTestId(ids.dialog).getByTestId("fraktul-map-recording-item").filter({ hasText: "How it is checked" });
    await expect(item).toBeVisible();
    await expect(item).toContainText("Recorded walkthrough");
    await expect(item).toContainText("From the YAML file to a checked map");
    await expect(item).toContainText("Ada · 0:03 · 2026-11-01");
    await expect(item.getByRole("button", { name: "▶ Play" })).toBeVisible();
    // After the tours: the last item in the list.
    await expect(page.getByTestId(ids.dialog).getByRole("listitem").last()).toContainText("How it is checked");
  });

  test("Play closes the dialog and replays the recording's moves in time with its audio", async ({ page }) => {
    await openMap(page, "model-file");
    await page.getByTestId(ids.tours).click();
    const item = page.getByTestId(ids.dialog).getByTestId("fraktul-map-recording-item").filter({ hasText: "How it is checked" });
    await item.getByRole("button", { name: "▶ Play" }).click();
    await expect(page.getByTestId(ids.dialog)).toBeHidden();
    const card = page.getByTestId(ids.card);
    await expect(card).toBeVisible();
    await expect(card.getByRole("heading")).toHaveText("How it is checked");
    await expect(card).toContainText("From the YAML file to a checked map");
    await expect(page).toHaveURL(/#fraktul$/);
    await expect(page.getByTestId(ids.panel)).toContainText("A plain box");
    await expect(box(page, "Check")).toHaveClass(/is-point/);
    await expect(page).toHaveURL(/#model-file$/);
    await expect(card).toBeHidden({ timeout: 8000 });
  });

  test("clicking the start of the progress bar replays the moves again from the beginning", async ({ page }) => {
    await openMap(page);
    await page.getByTestId(ids.tours).click();
    await page.getByTestId(ids.dialog).getByTestId("fraktul-map-recording-item").filter({ hasText: "How it is checked" }).getByRole("button", { name: "▶ Play" }).click();
    const card = page.getByTestId(ids.card), panel = page.getByTestId(ids.panel);
    await expect(page).toHaveURL(/#model-file$/);
    await card.getByTestId("fraktul-map-tour-play").click(); // pause, so the end does not close the card
    await expect(card.getByTestId("fraktul-map-tour-play")).toHaveText("▶");
    const bar = (await card.getByTestId("fraktul-map-tour-progress").boundingBox())!;
    await page.mouse.click(bar.x + 2, bar.y + bar.height / 2);
    await expect(page).toHaveURL(/#fraktul$/);
    await expect(panel).not.toContainText("A plain box");
    await expect(card).toContainText("0:00 / 0:03");
    // Played on from there, the moves come again.
    await card.getByTestId("fraktul-map-tour-play").click();
    await expect(panel).toContainText("A plain box");
    await expect(page).toHaveURL(/#model-file$/);
  });
});
