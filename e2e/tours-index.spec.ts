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
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("fraktul-progress:fraktul")!))).toEqual({ "write-a-model": { step: 3, seen: expect.any(Number) } });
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
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("fraktul-progress:fraktul")!))).toEqual({ "write-a-model": { step: 2, seen: expect.any(Number) } });

    const other = await page.context().newPage();
    await other.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error("full"); }; });
    await openMap(other, "?tour=voice-tours&step=3");
    await expect(other.getByTestId("fraktul-map-tour-card")).toContainText("3 of 5");
    await other.getByTestId("fraktul-map-tours").click();
    await expect(other.getByTestId("fraktul-map-tours-dialog")).toBeVisible();
  });

  test("a long index lists its sections to jump to, counts the tours, and offers to continue the last one", async ({ page }) => {
    // fraktul's map has eight tours: each is copied twice more, so the page sees 24, a long index.
    await page.route("**/fraktuls/fraktul/", async (route) => {
      const res = await route.fetch();
      const html = (await res.text()).replace(/(<script type="application\/json"[^>]*>)([\s\S]*?)(<\/script>)/, (_m, open, json, close) => {
        const site = JSON.parse(json);
        site.tours = [...site.tours, ...[2, 3].flatMap((n) => site.tours.map((t: any) => ({ ...t, id: `${t.id}-${n}`, title: `${t.title} ${n}` })))];
        return open + JSON.stringify(site).replace(/</g, "\\u003c") + close;
      });
      await route.fulfill({ response: res, body: html });
    });
    await openMap(page);
    await openTours(page);
    const jump = page.getByTestId("fraktul-map-tours-section");
    await expect(jump).toHaveText(["Start here3", "Write a map6", "Explore and listen6", "Keep it true and share it9"]);
    await expect(page.getByTestId("fraktul-map-tours-count")).toHaveText("24 tours");
    await expect(page.getByTestId("fraktul-map-tours-resume")).toBeHidden();
    // A section far down the list comes to the top of it.
    await jump.last().click();
    const list = page.getByTestId("fraktul-map-tour-list");
    const head = sections(page).filter({ hasText: "Keep it true and share it" });
    await expect.poll(async () => (await head.boundingBox())!.y - (await list.boundingBox())!.y).toBeLessThan(30);
    // Words in any order; the count says how many of all the tours are left.
    await page.getByTestId("fraktul-map-tours-search").fill("2 model write");
    await expect(titles(page)).toHaveText(["Write a model 2"]);
    await expect(page.getByTestId("fraktul-map-tours-count")).toHaveText("1 of 24 tours");

    // Read two stops of one tour, then a stop of another and finish it: Continue offers the unfinished one.
    await page.getByTestId("fraktul-map-tours-close").click();
    await page.evaluate(() => { location.hash = "?tour=diagrams-that-chain-2&step=2"; });
    await expect(page.getByTestId("fraktul-map-tour-card")).toContainText("Diagrams that chain 2 · 2 of");
    await page.evaluate(() => { location.hash = "?tour=write-a-model&step=6"; });
    await page.getByTestId("fraktul-map-tour-card").getByRole("button", { name: "Finish" }).click();
    await openTours(page);
    const resume = page.getByTestId("fraktul-map-tours-continue-last");
    await expect(resume).toHaveText(/^Continue Diagrams that chain 2, stop 2 of \d+$/);
    await expect(page.getByTestId("fraktul-map-tours-count")).toHaveText("24 tours · 1 done");
    await expect(jump.nth(1)).toHaveText("Write a map1/6");
    await resume.click();
    await expect(page.getByTestId("fraktul-map-tour-card")).toContainText("Diagrams that chain 2 · 2 of");
  });

  test("Continue offers the tour read last, also when tour ids are digits", async ({ page }) => {
    // Twenty-four tours, two of them with ids of digits. JavaScript keeps integer keys first and in number order, so
    // the place of a record in the stored object cannot say which tour was read last.
    await page.route("**/fraktuls/fraktul/", async (route) => {
      const res = await route.fetch();
      const html = (await res.text()).replace(/(<script type="application\/json"[^>]*>)([\s\S]*?)(<\/script>)/, (_m, open, json, close) => {
        const site = JSON.parse(json);
        site.tours = [...site.tours, ...[2, 3].flatMap((n) => site.tours.map((t: any) => ({ ...t, id: `${t.id}-${n}`, title: `${t.title} ${n}` })))];
        site.tours[8].id = "10"; site.tours[9].id = "2";
        return open + JSON.stringify(site).replace(/</g, "\\u003c") + close;
      });
      await route.fulfill({ response: res, body: html });
    });
    await openMap(page, "?tour=10&step=2");
    await expect(page.getByTestId("fraktul-map-tour-card")).toContainText("2 of");
    await page.evaluate(() => { location.hash = "?tour=2&step=1"; });
    await expect(page.getByTestId("fraktul-map-tour-card")).toContainText("1 of");
    const second = await page.getByTestId("fraktul-map-tour-step").textContent();
    await page.getByTestId("fraktul-map-tour-card").getByTestId("fraktul-map-tour-end").click();
    await openTours(page);
    await expect(page.getByTestId("fraktul-map-tours-continue-last")).toHaveText(new RegExp(`^Continue ${second!.split(" · ")[0]}, stop 1 of`));
  });

  test("a short index has no section list, count or continue", async ({ page }) => {
    await openMap(page, "?tour=write-a-model&step=2");
    await openTours(page);
    await expect(page.getByTestId("fraktul-map-tours-sections")).toBeHidden();
    await expect(page.getByTestId("fraktul-map-tours-resume")).toBeHidden();
    await expect(page.getByTestId("fraktul-map-tours-count")).toBeHidden();
  });

  test("a block's panel lists the tour stops that show it, and one click starts the tour there", async ({ page }) => {
    await openMap(page, "check");
    const stops = page.getByTestId("fraktul-map-panel").getByTestId("fraktul-map-block-tour");
    // Its own level on all six stops of Keep the map true, and named by the second stop of How fraktul works.
    expect(await stops.evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label")))).toEqual(["How fraktul works, stop 2", ...[1, 2, 3, 4, 5, 6].map((n) => `Keep the map true, stop ${n}`)]);
    // One line per tour: a single stop with its title, several as numbers.
    const lines = page.getByTestId("fraktul-map-panel").locator(".on-tour");
    await expect(lines).toHaveCount(2);
    await expect(lines.first()).toHaveText(/^How fraktul works: .+, stop 2$/);
    await expect(lines.last()).toHaveText("Keep the map true, stops 1 2 3 4 5 6");
    await page.getByTestId("fraktul-map-panel").getByRole("button", { name: "Keep the map true, stop 3", exact: true }).click();
    await expect(page.getByTestId("fraktul-map-tour-card")).toContainText("Keep the map true · 3 of 6");
    await expect(page).toHaveURL(/tour=keep-it-true&step=3/);

    await page.evaluate(() => { location.hash = "skill"; });
    await expect(page.getByTestId("fraktul-map-panel").getByRole("heading", { level: 2 })).toHaveText("The agent skill");
    await expect(page.getByTestId("fraktul-map-panel").getByRole("heading", { name: "On tours" })).toHaveCount(0);
  });

  test("a block on many tours shows eight and folds the rest", async ({ page }) => {
    // Every tour gets a copy whose first stop is the Check block's own level: Check is then on sixteen tours.
    await page.route("**/fraktuls/fraktul/", async (route) => {
      const res = await route.fetch();
      const html = (await res.text()).replace(/(<script type="application\/json"[^>]*>)([\s\S]*?)(<\/script>)/, (_m, open, json, close) => {
        const site = JSON.parse(json);
        const copies = site.tours.map((t: any) => ({ ...t, id: `${t.id}-2`, title: `${t.title} 2` }));
        site.tours.push(...copies);
        site.nodes.check.tours = site.tours.map((t: any) => ({ tour: t.id, step: 1 }));
        return open + JSON.stringify(site).replace(/</g, "\\u003c") + close;
      });
      await route.fulfill({ response: res, body: html });
    });
    await openMap(page, "check");
    const panel = page.getByTestId("fraktul-map-panel");
    await expect(panel.locator(".on-tour")).toHaveCount(16);
    await expect(panel.locator(".on-tour:visible")).toHaveCount(8);
    await panel.getByText("8 more tours").click();
    await expect(panel.locator(".on-tour:visible")).toHaveCount(16);
  });
});
