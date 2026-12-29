// A whole journey on the map: who it is for, what they see, how each way ends, and every way in one diagram. The map is
// a small made-up shop (journey.yaml).
import { expect, test, type Page } from "@playwright/test";
import { box } from "./map.ts";

const id = (page: Page, name: string) => page.getByTestId(`fraktul-map-${name}`);
async function open(page: Page, hash: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("close", () => expect(errors, "page script errors").toEqual([]));
  await page.goto(`/fraktuls/journey/#${hash}`);
  await expect(page.getByTestId("fraktul-map-canvas").locator("svg g.node").first()).toBeVisible();
}

test("the main path ends at its ending, not at the side path written after it", async ({ page }) => {
  await open(page, "?tour=pay-by-card&step=1");
  const card = id(page, "tour-card");
  await expect(id(page, "journey-for")).toHaveText("A shopper: Get a telescope sent home");
  await expect(id(page, "tour-screen")).toContainText("Total: $101.96");
  await expect(id(page, "tour-screen")).toContainText("Place order");
  await id(page, "tour-next").click();
  await expect(id(page, "tour-screen")).toHaveCount(0);
  await id(page, "tour-next").click();
  await expect(id(page, "tour-ends")).toHaveText("Ends here: Order placed");
  await expect(id(page, "tour-next")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(id(page, "tour-step")).toHaveText("Pay by card, or not · 3 of 4");
  await card.getByRole("button", { name: "Finish" }).click();
  await expect(card).toBeHidden();
});

test("a side path ends on its own, and can lead back", async ({ page }) => {
  await open(page, "?tour=pay-by-card&step=2");
  await id(page, "tour-branch").click();
  await expect(id(page, "tour-screen")).toContainText("You have not been charged.");
  await expect(id(page, "tour-ends")).toHaveText("Ends here: Nothing is bought");
  await expect(id(page, "tour-card")).toContainText("Or go on");
  await id(page, "tour-branch").click();
  await expect(id(page, "tour-step")).toHaveText("Pay by card, or not · 1 of 4");
});

test("the whole journey opens from the tours and from a stop, and a step on it is a stop to stand on", async ({ page }) => {
  await open(page, "");
  await id(page, "tours").click();
  await expect(id(page, "tour-whole")).toHaveCount(1);
  await id(page, "tour-whole").click();
  await expect(id(page, "panel-title")).toHaveText("Pay by card, or not");
  await expect(id(page, "canvas").locator("svg g.node")).toHaveCount(7);
  await expect(id(page, "journey-ends").getByRole("listitem")).toHaveText(["Order placed: 3. The order is on its way", "Nothing is bought: 4. The card is refused"]);
  await expect(page).toHaveURL(/#journey%3Apay-by-card$/);
  await box(page, "Nothing is bought").click();
  await expect(id(page, "panel-title")).toHaveText("Nothing is bought");
  await box(page, /^4\. The card is refused/).click();
  await expect(id(page, "tour-step")).toHaveText("Pay by card, or not · 4 of 4");
  await id(page, "tour-card").getByTestId("fraktul-map-tour-whole").click();
  await expect(box(page, /^4\. The card is refused/)).toHaveClass(/is-focus/);
  await id(page, "tour-resume").click();
  await expect(id(page, "tour-ends")).toBeVisible();
});

test("a link opens the whole journey, in 2D and in 3D", async ({ page }) => {
  await open(page, "journey%3Apay-by-card");
  await expect(id(page, "crumb").last()).toHaveText("Whole journey: Pay by card, or not");
  await id(page, "3d").click();
  await expect(id(page, "space")).toBeVisible();
  await expect(id(page, "panel-title")).toHaveText("Pay by card, or not");
});
