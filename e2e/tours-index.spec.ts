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

  test("each tour remembers how far the reader got: the index says so, and Continue goes on from there", async ({ page }) => {
    await openMap(page);
    await openTours(page);
    await expect(dialog(page).getByTestId("fraktul-map-tour-progress")).toHaveCount(0);
    await entry(page, "Write a model").getByRole("button", { name: "Read", exact: true }).click();
    const card = page.getByTestId("fraktul-map-tour-card");
    await card.getByTestId("fraktul-map-tour-next").click();
    await card.getByTestId("fraktul-map-tour-next").click();
    await expect(card.getByTestId("fraktul-map-tour-step")).toContainText("3 of 6");
    // Going back does not lose the furthest stop.
    await card.getByTestId("fraktul-map-tour-prev").click();
    await expect(card.getByTestId("fraktul-map-tour-step")).toContainText("2 of 6");
    await card.getByTestId("fraktul-map-tour-end").click();

    await openTours(page);
    await expect(entry(page, "Write a model").getByTestId("fraktul-map-tour-progress")).toHaveText("3 of 6");
    await expect(entry(page, "Diagrams that chain").getByTestId("fraktul-map-tour-progress")).toHaveCount(0);
    await entry(page, "Write a model").getByTestId("fraktul-map-tour-continue").click();
    await expect(card.getByTestId("fraktul-map-tour-step")).toContainText("Write a model · 3 of 6");
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("fraktul-progress:fraktul")!))).toEqual({ "write-a-model": { step: 3 } });
  });

  test("Finish marks a tour done; the index shows it and offers no Continue", async ({ page }) => {
    await openMap(page, "?tour=keep-it-true&step=6");
    await page.getByTestId("fraktul-map-tour-card").getByRole("button", { name: "Finish" }).click();
    await openTours(page);
    await expect(entry(page, "Keep the map true").getByTestId("fraktul-map-tour-progress")).toHaveText("✓ Done");
    await expect(entry(page, "Keep the map true").getByTestId("fraktul-map-tour-continue")).toHaveCount(0);
  });

  test("an embedded map keeps progress too, and storage that refuses changes nothing", async ({ page }) => {
    await page.goto("/fraktuls/fraktul/?embed#?tour=write-a-model&step=2");
    await expect(page.getByTestId("fraktul-map-tour-card")).toContainText("2 of 6");
    expect(await page.evaluate(() => localStorage.getItem("fraktul-progress:fraktul"))).toBe('{"write-a-model":{"step":2}}');

    const other = await page.context().newPage();
    await other.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error("full"); }; });
    await openMap(other, "?tour=voice-tours&step=3");
    await expect(other.getByTestId("fraktul-map-tour-card")).toContainText("3 of 5");
    await other.getByTestId("fraktul-map-tours").click();
    await expect(other.getByTestId("fraktul-map-tours-dialog")).toBeVisible();
  });

  test("a block's panel lists the tour stops that show it, and one click starts the tour there", async ({ page }) => {
    await openMap(page, "check");
    const stops = page.getByTestId("fraktul-map-panel").getByTestId("fraktul-map-block-tour");
    // Its own level on all six stops of Keep the map true, and named by the second stop of How fraktul works.
    await expect(stops).toHaveText(["How fraktul works, stop 2", ...[1, 2, 3, 4, 5, 6].map((n) => `Keep the map true, stop ${n}`)]);
    await stops.filter({ hasText: "Keep the map true, stop 3" }).click();
    await expect(page.getByTestId("fraktul-map-tour-card")).toContainText("Keep the map true · 3 of 6");
    await expect(page).toHaveURL(/tour=keep-it-true&step=3/);

    await page.evaluate(() => { location.hash = "skill"; });
    await expect(page.getByTestId("fraktul-map-panel").getByRole("heading", { level: 2 })).toHaveText("The agent skill");
    await expect(page.getByTestId("fraktul-map-panel").getByRole("heading", { name: "On tours" })).toHaveCount(0);
  });
});
