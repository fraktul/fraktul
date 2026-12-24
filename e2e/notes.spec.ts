import { expect, test, type Page } from "@playwright/test";
import { openMap } from "./map.ts";

// Notes: what the code will not tell a reader (a gotcha, a decision, an open question), on the block they are about.
// fraktul's own map has eight: three gotchas (Check, The map page, Voice tours), four decisions and a scope note.

const panel = (page: Page) => page.getByTestId("fraktul-map-panel");
const crumbs = (page: Page) => page.getByTestId("fraktul-map-crumb");
const dialog = (page: Page) => page.getByTestId("fraktul-map-notes-dialog");
const rows = (page: Page) => page.getByTestId("fraktul-map-notes-item");
const groups = (page: Page) => page.getByTestId("fraktul-map-notes-group");
const filter = (page: Page, kind: string) => page.locator(`[data-testid="fraktul-map-notes-filter"][data-kind="${kind}"]`);

test.describe("notes", () => {
  test("a block's panel shows its notes by kind, with links into the code they point at", async ({ page }) => {
    await openMap(page, "check");
    const note = panel(page).getByTestId("fraktul-map-note");
    await expect(note).toHaveCount(1);
    await expect(note).toHaveAttribute("data-kind", "gotcha");
    await expect(note).toContainText("Gotcha");
    await expect(note).toContainText("fraktul reads only files git tracks");
    await note.getByRole("button", { name: "src/lib/model.ts → filesOf()" }).click();
    await expect(crumbs(page).last()).toHaveText("filesOf()");

    // In the model, Build the map's scope note comes before its decision; the panel shows decisions first.
    await page.goto("about:blank");
    await openMap(page, "build");
    await expect(panel(page).getByTestId("fraktul-map-note")).toHaveCount(2);
    expect(await panel(page).getByTestId("fraktul-map-note").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.kind))).toEqual(["decision", "scope"]);
  });

  test("search finds a note by its text, and picking it opens its block with the panel showing the note", async ({ page }) => {
    await openMap(page);
    await page.getByTestId("fraktul-map-panel-toggle").click();
    await expect(panel(page)).toBeHidden();
    await page.getByTestId("fraktul-map-search").fill("only files git");
    const hit = page.getByTestId("fraktul-map-search-result").first();
    await expect(hit).toContainText("fraktul reads only files git tracks");
    await expect(hit).toContainText("gotcha · Check");
    await page.keyboard.press("Enter");
    await expect(crumbs(page).last()).toHaveText("Check");
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByTestId("fraktul-map-note")).toContainText("only files git tracks");
  });

  test("the Notes view lists every note, filters by kind and by text, and a row opens its block", async ({ page }) => {
    await openMap(page);
    await page.getByTestId("fraktul-map-notes").click();
    await expect(dialog(page)).toBeVisible();
    await expect(rows(page)).toHaveCount(8);
    await expect(page.getByTestId("fraktul-map-notes-count")).toHaveText("8 notes");
    // Each block with notes heads them once; with one repo there is no repo to pick.
    await expect(groups(page)).toHaveCount(6);
    await expect(page.getByTestId("fraktul-map-notes-repo")).toBeHidden();
    await expect(filter(page, "all")).toHaveText("All 8");
    await expect(filter(page, "all")).toHaveAttribute("aria-pressed", "true");
    // Only kinds that have notes get a filter.
    await expect(page.getByTestId("fraktul-map-notes-filter")).toHaveText(["All 8", "Gotchas 3", "Decisions 4", "Scope 1"]);
    await expect(page).toHaveURL(/notes=all/);

    await filter(page, "gotcha").click();
    await expect(filter(page, "gotcha")).toHaveAttribute("aria-pressed", "true");
    await expect(filter(page, "all")).toHaveAttribute("aria-pressed", "false");
    await expect(rows(page)).toHaveCount(3);
    await expect(page).toHaveURL(/notes=gotcha/);
    await page.getByTestId("fraktul-map-notes-search").fill("bascik");
    await expect(rows(page)).toHaveCount(1);
    // The block's title heads its notes.
    await expect(groups(page)).toHaveText(["The map page"]);
    await expect(page.getByTestId("fraktul-map-notes-count")).toHaveText("1 of 8 notes");

    // The text box also matches the block's title, and its words may be anywhere: "file model" finds the note on
    // the Model file block, whose text has neither word.
    await filter(page, "all").click();
    await page.getByTestId("fraktul-map-notes-search").fill("file model");
    await expect(rows(page).filter({ hasText: "Block ids are lowercase" })).toHaveCount(1);
    await expect(groups(page).first()).toHaveText("Model file");

    await page.getByTestId("fraktul-map-notes-search").fill("say text");
    await rows(page).click();
    await expect(dialog(page)).toBeHidden();
    await expect(crumbs(page).last()).toHaveText("Voice tours");
    await expect(panel(page).getByTestId("fraktul-map-note")).toContainText("Editing a step's say text");
    await expect(page).not.toHaveURL(/notes=/);
  });

  test("#?notes=gotcha opens the Notes view filtered", async ({ page }) => {
    await openMap(page, "?notes=gotcha");
    await expect(dialog(page)).toBeVisible();
    await expect(filter(page, "gotcha")).toHaveAttribute("aria-pressed", "true");
    await expect(rows(page)).toHaveCount(3);
    await page.getByTestId("fraktul-map-notes-close").click();
    await expect(dialog(page)).toBeHidden();
    await expect(page).not.toHaveURL(/notes=/);
  });

  test("in a map of several repos, the Notes view shows one repo's notes, and the address keeps that", async ({ page }) => {
    // fraktul's map has one repo: Voice tours moves into a second before the page reads its data.
    await page.route("**/fraktuls/fraktul/", async (route) => {
      const res = await route.fetch();
      const html = (await res.text()).replace(/(<script type="application\/json"[^>]*>)([\s\S]*?)(<\/script>)/, (_m, open, json, close) => {
        const site = JSON.parse(json);
        site.meta.repos.docs = { ...site.meta.repos.fraktul, title: "fraktul docs" };
        site.nodes.voice.repo = "docs";
        return open + JSON.stringify(site).replace(/</g, "\\u003c") + close;
      });
      await route.fulfill({ response: res, body: html });
    });
    await openMap(page);
    await page.getByTestId("fraktul-map-notes").click();
    const pick = page.getByTestId("fraktul-map-notes-repo");
    await expect(pick).toBeVisible();
    await expect(groups(page).filter({ hasText: "Voice tours" })).toContainText("fraktul docs");
    const n = await page.evaluate(() => document.querySelectorAll('[data-testid="fraktul-map-notes-group"]').length);
    await pick.selectOption("docs");
    await expect(groups(page)).toHaveText(["Voice tours"]);
    await expect(page.getByTestId("fraktul-map-notes-count")).toHaveText(/^\d of 8 notes$/);
    await expect(filter(page, "all")).toHaveText(`All ${await rows(page).count()}`);
    await expect(page).toHaveURL(/notes=all&notes-repo=docs/);
    await pick.selectOption("all");
    await expect(groups(page)).toHaveCount(n);
    await expect(page).not.toHaveURL(/notes-repo/);
    await page.evaluate(() => { location.hash = "fraktul?notes=gotcha&notes-repo=docs"; });
    await expect(pick).toHaveValue("docs");
    await expect(groups(page)).toHaveText(["Voice tours"]);
  });

  test("a link naming an unknown kind or a repo without notes shows every note, and says so in the address", async ({ page }) => {
    await page.route("**/fraktuls/fraktul/", async (route) => {
      const res = await route.fetch();
      const html = (await res.text()).replace(/(<script type="application\/json"[^>]*>)([\s\S]*?)(<\/script>)/, (_m, open, json, close) => {
        const site = JSON.parse(json);
        site.meta.repos.docs = { ...site.meta.repos.fraktul, title: "fraktul docs" };
        site.meta.repos.empty = { ...site.meta.repos.fraktul, title: "no notes here" };
        site.nodes.voice.repo = "docs";
        return open + JSON.stringify(site).replace(/</g, "\\u003c") + close;
      });
      await route.fulfill({ response: res, body: html });
    });
    // "constructor" is an Object member, not a kind of note.
    await openMap(page, "?notes=constructor&notes-repo=empty");
    await expect(dialog(page)).toBeVisible();
    await expect(filter(page, "all")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("fraktul-map-notes-repo")).toHaveValue("all");
    await expect(page.getByTestId("fraktul-map-notes-count")).toHaveText("8 notes");
    await expect(page).toHaveURL(/notes=all$/);
  });

  test("on a phone, a note with a long unbroken path wraps instead of widening the list", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.route("**/fraktuls/fraktul/", async (route) => {
      const res = await route.fetch();
      const html = (await res.text()).replace(/(<script type="application\/json"[^>]*>)([\s\S]*?)(<\/script>)/, (_m, open, json, close) => {
        const site = JSON.parse(json);
        site.nodes.check.notes[0].text += " See contracts_and_docs/a_very_long_folder_name/and_another_one/with_a_file_name_that_never_breaks.md";
        return open + JSON.stringify(site).replace(/</g, "\\u003c") + close;
      });
      await route.fulfill({ response: res, body: html });
    });
    await openMap(page);
    // On a phone Notes is a row of the bar's menu.
    await page.getByTestId("fraktul-map-menu-button").tap();
    await page.getByTestId("fraktul-map-notes").tap();
    const list = page.getByTestId("fraktul-map-note-list");
    await expect(rows(page).first()).toBeVisible();
    const [scroll, client] = await list.evaluate((e) => [e.scrollWidth, e.clientWidth]);
    expect(scroll).toBeLessThanOrEqual(client);
    await ctx.close();
  });

  test("an address without notes= closes the Notes view, so the place it names is not left under the list", async ({ page }) => {
    await openMap(page, "?notes=gotcha");
    await expect(dialog(page)).toBeVisible();
    await page.evaluate(() => { location.hash = "skill"; });
    await expect(dialog(page)).toBeHidden();
    await expect(panel(page)).toContainText("The agent skill");
    await expect(page).not.toHaveURL(/notes=/);
  });
});
