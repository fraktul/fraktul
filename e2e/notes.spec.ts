import { expect, test, type Page } from "@playwright/test";
import { openMap } from "./map.ts";

// Notes: what the code will not tell a reader (a gotcha, a decision, an open question), on the block they are about.
// fraktul's own map has eight: three gotchas (Check, The map page, Voice tours), four decisions and a scope note.

const panel = (page: Page) => page.getByTestId("fraktul-map-panel");
const crumbs = (page: Page) => page.getByTestId("fraktul-map-crumb");
const dialog = (page: Page) => page.getByTestId("fraktul-map-notes-dialog");
const rows = (page: Page) => page.getByTestId("fraktul-map-notes-item");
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
    await expect(rows(page)).toContainText("The map page");

    // The text box also matches the block's title.
    await filter(page, "all").click();
    await page.getByTestId("fraktul-map-notes-search").fill("model file");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText("Block ids are lowercase");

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

  test("an address without notes= closes the Notes view, so the place it names is not left under the list", async ({ page }) => {
    await openMap(page, "?notes=gotcha");
    await expect(dialog(page)).toBeVisible();
    await page.evaluate(() => { location.hash = "skill"; });
    await expect(dialog(page)).toBeHidden();
    await expect(panel(page)).toContainText("The agent skill");
    await expect(page).not.toHaveURL(/notes=/);
  });
});
