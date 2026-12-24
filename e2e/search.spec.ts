import { expect, test, type Page } from "@playwright/test";
import { centre, glideTo, openMap } from "./map.ts";

// The search box in the top bar finds blocks, files and functions by name. "/" jumps to it from anywhere on the map,
// the arrow keys move through what it found, Enter or a click goes there, and Escape gives the keys back to the map.

const searchBox = (page: Page) => page.getByTestId("fraktul-map-search");
const results = (page: Page) => page.getByTestId("fraktul-map-search-results");
const items = (page: Page) => page.getByTestId("fraktul-map-search-result");
// The highlighted result is the one Enter picks.
const highlighted = (page: Page) => results(page).getByRole("option", { selected: true });
const crumbs = (page: Page) => page.getByTestId("fraktul-map-crumb");
const panel = (page: Page) => page.getByTestId("fraktul-map-panel");

/** Presses "/" and types a query, the way a reader starts a search. */
async function searchFor(page: Page, q: string): Promise<void> {
  await page.keyboard.press("/");
  await expect(searchBox(page)).toBeFocused();
  await page.keyboard.type(q, { delay: 10 });
  await expect(searchBox(page)).toHaveValue(q);
}

test.describe("search", () => {
  test("the box is labelled, and its hint shows the / shortcut", async ({ page }) => {
    await openMap(page);
    await expect(page.getByRole("combobox", { name: "Find a block, file or function" })).toBeVisible();
    await expect(searchBox(page)).toHaveAttribute("placeholder", /\( \/ \)/);
    await expect(results(page)).toBeHidden();
  });

  test('"/" focuses the box from the map, without typing a slash into it', async ({ page }) => {
    await openMap(page);
    await expect(searchBox(page)).not.toBeFocused();
    await page.keyboard.press("/");
    await expect(searchBox(page)).toBeFocused();
    await expect(searchBox(page)).toHaveValue("");
    // Also from the diagram itself, once the reader has clicked into it.
    await page.keyboard.press("Escape");
    await page.getByTestId("fraktul-map-canvas").focus();
    await page.keyboard.press("/");
    await expect(searchBox(page)).toBeFocused();
    await expect(searchBox(page)).toHaveValue("");
  });

  test('inside the box "/" is a character, so paths can be searched', async ({ page }) => {
    await openMap(page);
    await searchFor(page, "src/lib/check");
    await expect(searchBox(page)).toBeFocused();
    await expect(items(page).first()).toContainText("src/lib/check.ts");
  });

  test('"/" does nothing while the tours dialog is open', async ({ page }) => {
    await openMap(page);
    await page.getByTestId("fraktul-map-tours").click();
    const dlg = page.getByTestId("fraktul-map-tours-dialog");
    await expect(dlg).toBeVisible();
    await page.keyboard.press("/");
    await expect(searchBox(page)).not.toBeFocused();
    await expect(dlg).toBeVisible();
  });

  test("typing lists blocks, files and functions, the block first", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "check");
    await expect(results(page)).toBeVisible();
    const list = items(page);
    // The block whose title starts with the query leads, with its status beside it.
    await expect(list.first()).toContainText("Check");
    await expect(list.first()).toContainText("built");
    // A function: its name with (), and the file it lives in.
    await expect(list.filter({ hasText: "checkModel()" })).toContainText("src/lib/check.ts");
    // A file: its path, and the repository it is in.
    await expect(list.filter({ hasText: /^src\/lib\/check\.ts/ })).toContainText("fraktul");
    await expect(list.filter({ hasText: "scripts/check-model.ts" })).toHaveCount(1);
    // Names that match lead; the top block, matched only by its summary, comes after them.
    const texts = await list.allTextContents();
    expect(texts.findIndex((t) => t.startsWith("fraktul"))).toBeGreaterThan(texts.findIndex((t) => t.startsWith("checkModel()")));
  });

  test("a block is found by its id and by words in its summary, not only its title", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "model_file");
    await expect(items(page).first()).toContainText("Model file");
    await searchBox(page).fill("");
    await expect(results(page)).toBeHidden();
    // "Kokoro" is only in the Voice tours block's summary.
    await searchBox(page).pressSequentially("kokoro", { delay: 10 });
    await expect(items(page).filter({ hasText: "Voice tours" })).toHaveCount(1);
  });

  test("a query of several words finds them in any order, and words find names written in camelCase", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "tours voice");
    await expect(items(page).first()).toContainText("Voice tours");
    await searchBox(page).fill("build site");
    await expect(items(page).filter({ hasText: "buildSite()" })).toHaveCount(1);
  });

  test("a note found by a word late in its text shows the part with that word", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "dashes");
    const note = items(page).filter({ hasText: "decision" }).first();
    await expect(note.locator("span").first()).toHaveText(/^….*dashes/);
  });

  test("a note whose word comes after a long unbroken path still shows that word", async ({ page }) => {
    await page.route("**/fraktuls/fraktul/", async (route) => {
      const res = await route.fetch();
      const html = (await res.text()).replace(/(<script type="application\/json"[^>]*>)([\s\S]*?)(<\/script>)/, (_m, open, json, close) => {
        const site = JSON.parse(json);
        site.nodes.check.notes[0].text = `See contracts_and_docs/${"a_very_long_folder_name/".repeat(6)}file.md for the zebrafish rule, and more words after it to cut.`;
        return open + JSON.stringify(site).replace(/</g, "\\u003c") + close;
      });
      await route.fulfill({ response: res, body: html });
    });
    await openMap(page);
    await searchFor(page, "zebrafish");
    await expect(items(page).first().locator("span").first()).toHaveText(/^….*zebrafish/);
  });

  test("tours are found too, and picking one starts it", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "tour talk");
    const hit = items(page).filter({ hasText: "Make a tour talk" });
    await expect(hit).toContainText(/tour · \d+ stops/);
    await hit.click();
    await expect(page.getByTestId("fraktul-map-tour-card")).toBeVisible();
    await expect(page.getByTestId("fraktul-map-tour-step")).toContainText("Make a tour talk · 1 of");
    await expect(page).toHaveURL(/\?tour=voice-tours&step=1/);
  });

  test("the list is kept short", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "e");
    await expect(items(page)).toHaveCount(14);
  });

  test("clearing the text hides the list", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "build");
    await expect(results(page)).toBeVisible();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await expect(searchBox(page)).toHaveValue("");
    await expect(results(page)).toBeHidden();
  });

  test("nothing found: no list, and Enter goes nowhere", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "zzqxj");
    await expect(results(page)).toBeHidden();
    await page.keyboard.press("Enter");
    await expect(searchBox(page)).toBeFocused();
    await expect(searchBox(page)).toHaveValue("zzqxj");
    await expect(page).toHaveURL(/#fraktul$/);
  });

  // Else the reader cannot tell "no matches" from "still loading".
  test("nothing found: the reader is told so", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "zzqxj");
    await expect(page.getByTestId("fraktul-map-header").getByText(/no (match|result)|nothing (found|matches)/i)).toBeVisible();
  });

  test("the arrow keys move the highlight, stop at the ends, and leave the caret alone", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "build");
    const n = await items(page).count();
    expect(n).toBeGreaterThan(2);
    await expect(highlighted(page)).toHaveCount(1);
    await expect(items(page).nth(0)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await expect(items(page).nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(highlighted(page)).toHaveCount(1);
    await page.keyboard.press("ArrowDown");
    await expect(items(page).nth(2)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowUp");
    await expect(items(page).nth(1)).toHaveAttribute("aria-selected", "true");
    // Up past the first stays on the first.
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(items(page).nth(0)).toHaveAttribute("aria-selected", "true");
    // The arrows move through the list, not the caret in the text.
    expect(await searchBox(page).evaluate((i: HTMLInputElement) => i.selectionStart)).toBe("build".length);
    // Down past the last stays on the last.
    for (let i = 0; i < n + 2; i++) await page.keyboard.press("ArrowDown");
    await expect(items(page).nth(n - 1)).toHaveAttribute("aria-selected", "true");
    await expect(highlighted(page)).toHaveCount(1);
    // Typing more starts again at the top.
    await page.keyboard.type("S");
    await expect(items(page).first()).toHaveAttribute("aria-selected", "true");
  });

  test("Enter on a block opens its level, and the box is cleared and closed", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "check");
    await expect(items(page).first()).toContainText("Check");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#check$/);
    await expect(crumbs(page).last()).toHaveText("Check");
    await expect(crumbs(page).first()).toHaveText("fraktul");
    await expect(results(page)).toBeHidden();
    await expect(searchBox(page)).toHaveValue("");
    await expect(searchBox(page)).not.toBeFocused();
    await expect(panel(page)).toContainText("Check");
    // The keys belong to the map again: Escape climbs back up.
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/#fraktul$/);
  });

  test("Enter goes to the highlighted result, not the first", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "build");
    await page.keyboard.press("ArrowDown");
    await expect(items(page).nth(1)).toHaveAttribute("aria-selected", "true");
    const label = (await items(page).nth(1).locator("span").first().textContent())!;
    expect(label).toMatch(/\(\)$/);
    await page.keyboard.press("Enter");
    // A function opens its own level, under the file it lives in.
    await expect(page).toHaveURL(/#fn%3A/);
    await expect(crumbs(page).last()).toHaveText(label);
    await expect(results(page)).toBeHidden();
  });

  test("Enter on a function opens its level under its file", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "buildSite");
    await expect(items(page)).toHaveCount(1);
    await expect(items(page).first()).toContainText("buildSite()");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`#${encodeURIComponent("fn:fraktul:src/lib/build.ts#buildSite").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
    await expect(crumbs(page).last()).toHaveText("buildSite()");
    await expect(crumbs(page).filter({ hasText: "build.ts" })).toHaveCount(1);
    await expect(panel(page)).toContainText("buildSite");
  });

  test("Enter on a file opens the file's level", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "fraktul-map.ts");
    await expect(items(page).first()).toContainText("src/components/fraktul-map/fraktul-map.ts");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`#${encodeURIComponent("file:fraktul:src/components/fraktul-map/fraktul-map.ts").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
    await expect(crumbs(page).last()).toHaveText("fraktul-map.ts");
    await expect(page.getByTestId("fraktul-map-canvas").locator("svg g.node").first()).toBeVisible();
  });

  test("a file with nothing inside is shown in the panel, and the level stays", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "heading.ts");
    await expect(items(page).first()).toContainText("src/lib/heading.ts");
    await page.keyboard.press("Enter");
    await expect(panel(page)).toContainText(/Selected/i);
    await expect(panel(page)).toContainText("heading.ts");
    await expect(page).toHaveURL(/#fraktul$/);
    await expect(crumbs(page)).toHaveCount(1);
    await expect(results(page)).toBeHidden();
    await expect(searchBox(page)).toHaveValue("");
  });

  test("clicking a result goes there, with the mouse travelling down the list", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "voice");
    // The block itself, not the note on it (whose line also names Voice tours).
    const target = items(page).filter({ hasText: /^Voice tours/ });
    await expect(target).toHaveCount(1);
    // Travel from the box down to the result: the list must stay open on the way.
    await glideTo(page, searchBox(page), 5);
    await glideTo(page, target, 20);
    await expect(results(page)).toBeVisible();
    const p = await centre(target);
    await page.mouse.down();
    await page.mouse.up();
    await expect(page).toHaveURL(/#voice$/);
    await expect(crumbs(page).last()).toHaveText("Voice tours");
    await expect(results(page)).toBeHidden();
    await expect(searchBox(page)).toHaveValue("");
    // The click landed on the list, not on whatever is under it on the map.
    expect(p.y).toBeGreaterThan((await searchBox(page).boundingBox())!.y);
  });

  test("clicking a result other than the highlighted one goes to the one clicked", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "check");
    const fn = items(page).filter({ hasText: "checkModel()" });
    await expect(items(page).first()).toHaveAttribute("aria-selected", "true");
    await glideTo(page, fn);
    await page.mouse.down();
    await page.mouse.up();
    await expect(page).toHaveURL(new RegExp(`#${encodeURIComponent("fn:fraktul:src/lib/check.ts#checkModel").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
    await expect(crumbs(page).last()).toHaveText("checkModel()");
  });

  test("Escape closes the list and gives the keys back, without leaving the level", async ({ page }) => {
    await openMap(page, "check");
    await expect(crumbs(page).last()).toHaveText("Check");
    await searchFor(page, "build");
    await expect(results(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(results(page)).toBeHidden();
    await expect(searchBox(page)).not.toBeFocused();
    await expect(searchBox(page)).toHaveValue("");
    // Escape in the box is the box's own: the map stays on this level.
    await expect(page).toHaveURL(/#check$/);
    await expect(crumbs(page).last()).toHaveText("Check");
    // The next Escape is the map's, and climbs up.
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/#fraktul$/);
  });

  test("clicking away from the box closes the list", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "build");
    await expect(results(page)).toBeVisible();
    // Empty canvas, bottom left: no box there.
    const c = (await page.getByTestId("fraktul-map-canvas").boundingBox())!;
    await page.mouse.move(c.x + 10, c.y + c.height - 60, { steps: 10 });
    await page.mouse.down();
    await page.mouse.up();
    await expect(searchBox(page)).not.toBeFocused();
    await expect(results(page)).toBeHidden();
    await expect(page).toHaveURL(/#fraktul$/);
  });

  test("typing U, Backspace or digits in the box does not drive the map", async ({ page }) => {
    await openMap(page, "check");
    await expect(crumbs(page).last()).toHaveText("Check");
    await searchFor(page, "u3\\0");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await expect(searchBox(page)).toHaveValue("u3");
    await expect(page).toHaveURL(/#check$/);
    await expect(crumbs(page).last()).toHaveText("Check");
    await expect(page.getByTestId("fraktul-map-3d")).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("fraktul-map-panel-toggle")).toHaveAttribute("aria-pressed", "true");
  });

  test("searching during a tour goes there and keeps the way back to the tour", async ({ page }) => {
    await openMap(page);
    await page.getByTestId("fraktul-map-tours").click();
    await page.getByTestId("fraktul-map-tours-dialog").getByRole("button", { name: /^(Read|Start)/ }).first().click();
    const card = page.getByTestId("fraktul-map-tour-card");
    await expect(card).toBeVisible();
    await expect(page).toHaveURL(/\?tour=/);
    await searchFor(page, "publish");
    await expect(items(page).first()).toContainText("Publish");
    await page.keyboard.press("Enter");
    await expect(crumbs(page).last()).toHaveText("Publish");
    await expect(page).toHaveURL(/#publish(\?|$)/);
    await expect(card.getByRole("button", { name: "Back to the tour" })).toBeVisible();
  });

  // A screen reader is told which result the arrow keys are on, the one Enter opens.
  test("the highlighted result is announced to screen readers", async ({ page }) => {
    await openMap(page);
    await searchFor(page, "build");
    await expect(page.getByRole("listbox")).toBeVisible();
    await expect(searchBox(page)).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("ArrowDown");
    const on = highlighted(page);
    await expect(on).toHaveCount(1);
    await expect(on).toContainText("buildSite()");
    await expect(searchBox(page)).toHaveAttribute("aria-activedescendant", (await on.getAttribute("id"))!);
  });

  test("from a function level, a block is found and opened by its own path from the top", async ({ page }) => {
    await openMap(page, encodeURIComponent("fn:fraktul:src/lib/build.ts#buildSite"));
    await expect(crumbs(page).last()).toHaveText("buildSite()");
    await searchFor(page, "Voice");
    await expect(items(page).first()).toContainText("Voice tours");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#voice$/);
    await expect(crumbs(page).first()).toHaveText("fraktul");
    await expect(crumbs(page).last()).toHaveText("Voice tours");
    await expect(crumbs(page).filter({ hasText: "buildSite()" })).toHaveCount(0);
    await expect(page.getByTestId("fraktul-map-back")).toBeEnabled();
  });

  test("from a file level, another function is opened in its own file", async ({ page }) => {
    await openMap(page, encodeURIComponent("file:fraktul:src/lib/build.ts"));
    await expect(crumbs(page).last()).toHaveText("build.ts");
    await searchFor(page, "checkModel");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`#${encodeURIComponent("fn:fraktul:src/lib/check.ts#checkModel").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
    await expect(crumbs(page).last()).toHaveText("checkModel()");
    await expect(crumbs(page).filter({ hasText: "check.ts" })).toHaveCount(1);
    await expect(crumbs(page).filter({ hasText: /^build\.ts$/ })).toHaveCount(0);
  });

  test("on a touch screen the hint drops the / shortcut, and a tap on a result goes there", async ({ browser }) => {
    const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await openMap(page);
    // A phone's box is short, so its hint is one word; a wide touch screen keeps the long hint without the key.
    await expect(searchBox(page)).toHaveAttribute("placeholder", "Search");
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(searchBox(page)).toHaveAttribute("placeholder", "Find a block, file or function");
    await page.setViewportSize({ width: 390, height: 844 });
    await searchBox(page).tap();
    await searchBox(page).pressSequentially("check", { delay: 10 });
    await expect(items(page).first()).toContainText("Check");
    // The list fits the phone's width, under the box.
    const r = (await results(page).boundingBox())!, s = (await searchBox(page).boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(390);
    expect(r.y).toBeGreaterThanOrEqual(s.y + s.height);
    await items(page).first().tap();
    await expect(page).toHaveURL(/#check$/);
    await expect(crumbs(page).last()).toHaveText("Check");
    await expect(results(page)).toBeHidden();
    await ctx.close();
  });
});
