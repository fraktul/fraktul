// Requirements on the map: on a block's panel, a tour stop's card, a panel of their own and in search. The map is
// fraktul's own, whose requirements are what the check promises (example/requirements.md).
import { expect, test, type Page } from "@playwright/test";
import { MAP, openMap, openWith } from "./map.ts";

const id = (page: Page, name: string) => page.getByTestId(`fraktul-map-${name}`);
test("a block's panel lists its requirements with their source, and each opens every place that names it", async ({ page }) => {
  await openMap(page, "check");
  const reqs = id(page, "requirements");
  await expect(reqs.getByRole("listitem")).toHaveCount(2);
  await expect(reqs.getByRole("link", { name: "Source of CHECK-6" })).toHaveAttribute("href", /\/example\/requirements\.md\?plain=1#L\d+$/);
  await reqs.getByRole("button", { name: "CHECK-6: One command, one answer" }).click();
  await expect(id(page, "panel-title")).toHaveText("CHECK-6: One command, one answer");
  await expect(id(page, "panel-chip")).toHaveText("requirement");
  await expect(id(page, "requirement-blocks")).toContainText("Check");
  await id(page, "requirement-stops").getByRole("button", { name: "stop 6: Run it in CI" }).click();
  await expect(id(page, "tour-step")).toHaveText("Keep the map true · 6 of 6");
});

test("a tour stop's card names its requirement; opening it keeps the tour", async ({ page }) => {
  await openMap(page, "?tour=keep-it-true&step=4");
  const card = id(page, "tour-card");
  await card.getByRole("button", { name: /^CHECK-4: / }).click();
  await expect(id(page, "panel-title")).toHaveText(/^CHECK-4: /);
  await expect(id(page, "tour-step")).toHaveText("Keep the map true · 4 of 6");
});

test("search finds a requirement by its id and by its words, and a link opens one", async ({ page }) => {
  await openMap(page);
  await id(page, "search").fill("check-7");
  await expect(id(page, "search-result").first()).toContainText("A requirement nobody drew is listed");
  await id(page, "search").fill("needs no network");
  await expect(id(page, "search-result").first()).toContainText("left off on purpose");
  await id(page, "search-result").first().click();
  await expect(id(page, "panel-title")).toHaveText("CHECK-8: The check needs no network");
  await expect(page.getByRole("heading", { name: "Left off the map on purpose" })).toBeVisible();
  await page.goto("about:blank");
  await openMap(page, "req%3ACHECK-1");
  await expect(id(page, "panel-title")).toHaveText("CHECK-1: Everything the model names exists");
});

test("gaps are said where they are: a block, a stop and a requirement with nothing on the other side", async ({ page }) => {
  await openWith(page, (S) => {
    S.requirements.needed = { blocks: ["build"], steps: [{ tour: "how-it-works", step: 1 }] };
    S.requirements.list.push({ id: "CHECK-9", key: "req:CHECK-9", title: "Nobody drew this", repo: "fraktul", path: "example/requirements.md", line: 40, url: null, reason: null, blocks: [], steps: [] });
  }, "build");
  await expect(id(page, "requirement-gap")).toHaveText("This block names no requirement yet.");
  await page.evaluate(() => { location.hash = "#req%3ACHECK-9"; });
  await expect(id(page, "requirement-gap")).toHaveText("Not on the map yet: no block or tour stop names it.");
  await page.evaluate(() => { location.hash = "#?tour=how-it-works&step=1"; });
  await expect(id(page, "tour-card").getByTestId("fraktul-map-requirement-gap")).toHaveText("This stop names no requirement yet.");
  await id(page, "tour-next").click();
  await expect(id(page, "tour-card").getByTestId("fraktul-map-requirement-gap")).toHaveCount(0);
});

test("a map without requirements shows nothing about them, in 2D or 3D", async ({ page }) => {
  await openWith(page, (S) => {
    delete S.requirements;
    for (const n of Object.values<any>(S.nodes)) delete n.requirements;
    for (const t of S.tours) for (const s of t.steps) delete s.requirements;
  }, "check");
  await expect(id(page, "panel-title")).toHaveText("Check");
  await expect(id(page, "requirements")).toHaveCount(0);
  await id(page, "search").fill("check-7");
  await expect(id(page, "search-empty")).toBeVisible();
  await page.goto("about:blank");
  await page.goto(`${MAP}#?tour=keep-it-true&step=4&view=3d`);
  await expect(id(page, "tour-card")).toBeVisible();
  await expect(id(page, "requirements")).toHaveCount(0);
});
