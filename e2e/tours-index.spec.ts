import { expect, test, type Page } from "@playwright/test";
import { openMap } from "./map.ts";

// The Tours dialog as an index of many tours: sections, a text filter, how far the reader got in each, and the tours
// a block is on. fraktul's own map puts its eight tours in four sections.

const dialog = (page: Page) => page.getByTestId("fraktul-map-tours-dialog");
const titles = (page: Page) => dialog(page).getByRole("listitem").getByRole("heading", { level: 3 });
const sections = (page: Page) => dialog(page).locator(".tour-section h3");
const entry = (page: Page, title: string) => dialog(page).getByTestId("fraktul-map-tour-item").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
const openTours = (page: Page) => page.getByTestId("fraktul-map-tours").click();

test.describe("the tours index", () => {
  test("tours stand under their sections, in the model's order", async ({ page }) => {
    await openMap(page);
    await openTours(page);
    await expect(sections(page)).toHaveText(["Start here", "Write a map", "Explore and listen", "Keep it true and share it"]);
    // Each section's heading comes right before its first tour.
    const order = await dialog(page).locator(".tour-section h3, [data-testid=fraktul-map-tour-item] h3").allTextContents();
    expect(order).toEqual([
      "Start here", "How fraktul works",
      "Write a map", "Write a model", "Diagrams that chain",
      "Explore and listen", "Explore the map", "Make a tour talk",
      "Keep it true and share it", "Keep the map true", "Record a walkthrough", "Publish the map",
    ]);
  });

  test("the text box filters by title and summary, and drops sections left empty", async ({ page }) => {
    await openMap(page);
    await openTours(page);
    const search = page.getByTestId("fraktul-map-tours-search");
    await search.fill("narration");
    // "Make a tour talk" by its summary.
    await expect(titles(page)).toHaveText(["Make a tour talk"]);
    await expect(sections(page)).toHaveText(["Explore and listen"]);
    await search.fill("MAP");
    await expect(titles(page)).toHaveText(["How fraktul works", "Write a model", "Explore the map", "Keep the map true", "Record a walkthrough", "Publish the map"]);
    await search.fill("zebra");
    await expect(titles(page)).toHaveCount(0);
    await expect(dialog(page)).toContainText("No tour matches.");
    // Opening the dialog again starts with every tour.
    await page.getByTestId("fraktul-map-tours-close").click();
    await openTours(page);
    await expect(search).toHaveValue("");
    await expect(titles(page)).toHaveCount(8);
  });
});
