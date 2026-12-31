import { expect, test, type Page } from "@playwright/test";
import { buildSite } from "../src/lib/build.ts";
import { loadModel } from "../src/lib/model.ts";
import { box, editMap, MAP } from "./map.ts";

test.use({ channel: "chromium" });

const board = (page: Page) => page.getByTestId("fraktul-map-board");
const mode = (page: Page) => page.getByTestId("fraktul-map-diagram-mode");
const crumbs = (page: Page) => page.getByTestId("fraktul-map-crumb");
const burger = () => loadModel("example/cheeseburger.yaml");

async function useExample(page: Page, m = burger()) {
  const site = await buildSite(m);
  await editMap(page, s => Object.assign(s, site));
}

test("Flow and Sequence remember the choice on this map and a link can override it", async ({ page }) => {
  await useExample(page);
  await page.goto(MAP);
  await expect(mode(page)).toHaveText(/Flow\s*Sequence/);
  await expect(box(page, "Start")).toBeVisible();
  await mode(page).press("Enter");
  await expect(page).toHaveURL(/#burger\?diagram=sequence$/);
  await expect(board(page).locator("g.message")).toHaveCount(4);
  await page.goto(MAP);
  await page.reload();
  await expect(mode(page)).toHaveAttribute("aria-pressed", "true");
  await page.goto(MAP + "#burger?diagram=flow");
  await expect(box(page, "Start")).toBeVisible();
  await expect(mode(page)).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("fraktul-map-search").fill("Add patty");
  await page.getByTestId("fraktul-map-search-result").first().click();
  await expect(board(page).getByText("Hot grill")).toBeVisible();
  await page.getByTestId("fraktul-map-3d").click();
  await expect(page.getByTestId("fraktul-map-space-label").filter({ hasText: "Turn the grill on" })).toBeAttached();
  await expect(mode(page)).toBeHidden();
  await page.getByTestId("fraktul-map-3d").click();
  await expect(board(page).locator("g.message")).toHaveCount(4);
});

test("a participant and its request open only the local work, by pointer and keyboard", async ({ page }) => {
  await useExample(page);
  await page.goto(MAP + "#burger?diagram=sequence");
  const cook = board(page).locator("g.actor-top").filter({ hasText: "Cook" });
  await expect(cook).not.toHaveAttribute("tabindex");
  await cook.click();
  await expect(page).toHaveURL(/#burger\?diagram=sequence$/);
  for (const [name, key] of [["Cold grill", ""], ["Grill", "Enter"], ["Cold grill", "Space"]]) {
    const link = board(page).getByRole("button", { name, exact: true });
    if (key) await link.press(key); else await link.click();
    await expect(crumbs(page)).toHaveText(["Make a cheeseburger", "Turn the grill on"]);
    await expect(mode(page)).toBeHidden();
    await expect(box(page, "Cold grill")).toBeVisible();
    await expect(box(page, "Hot grill")).toBeVisible();
    await expect(board(page)).not.toContainText(/patty|Cooking/);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/#burger\?diagram=sequence$/);
  }
  await board(page).getByRole("button", { name: "Grate" }).click();
  await expect(page).toHaveURL(/#burger\/put\?diagram=sequence$/);
  await page.reload();
  await expect(board(page).locator("g.actor-top.is-selected")).toHaveText("Grate");
});

test("a sequence-only level works in a tour, search, crumbs and a 3D link", async ({ page }) => {
  const m = burger();
  delete m.nodes.burger.diagram;
  m.tours = [{ id: "heat", title: "Heat", summary: "Heat", steps: [
    { id: "start", view: "burger", title: "Light", text: "Light", focus: ["light"] },
  ] }];
  await useExample(page, m);
  await page.goto(MAP + "#burger?tour=heat&step=1");
  await expect(board(page).locator("g.actor-top.is-focus")).toHaveText("Grill");
  await expect(mode(page)).toBeHidden();
  await page.goto(MAP + "?fresh#burger?view=3d");
  const notice = page.getByTestId("fraktul-map-sequence-only");
  await expect(notice).toContainText("This level has only a sequence.");
  await notice.getByRole("button").click();
  await expect(board(page).locator("g.message")).toHaveCount(4);
  await page.getByTestId("fraktul-map-search").fill("Turn the grill on");
  await page.getByTestId("fraktul-map-search-result").first().click();
  await expect(crumbs(page)).toHaveCount(2);
  await crumbs(page).first().getByRole("button").click();
  await expect(board(page).locator("g.actor-top")).toHaveCount(3);
});

test("embedded goto highlights the participant and opens its child", async ({ page }) => {
  await useExample(page);
  await page.goto("/host/messages.html#burger?diagram=sequence");
  const frame = page.frameLocator('[data-testid="frame"]');
  await expect(frame.getByLabel("Grill", { exact: true })).toBeVisible();
  for (const fields of [{ key: "node:burger", focus: ["light"] }, { key: "node:light" }]) {
    await page.getByTestId("fields").fill(JSON.stringify(fields));
    await page.getByTestId("send-goto").click();
    if (fields.focus) await expect(frame.locator("g.actor-top.is-focus")).toHaveText("Grill");
  }
  await expect(frame.getByTestId("fraktul-map-crumb")).toHaveCount(2);
});

for (const colorScheme of ["dark", "light"] as const) test(`checkout messages at phone through wide sizes in ${colorScheme}`, async ({ page }) => {
  await page.emulateMedia({ colorScheme });
  await useExample(page, loadModel("example/shop/model.yaml"));
  await page.goto(MAP + "#checkout?diagram=sequence");
  for (const width of [360, 375, 599, 600, 601, 768, 859, 860, 861, 1440, 1920, 2560, 3840, 7680]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(board(page).locator(".messageText")).toHaveText(["Read", "Items", "Charge", "Paid", "Empty", "Done"]);
    await expect.poll(() => board(page).evaluate(b => {
      const svg = b.querySelector("svg")!;
      const text = svg.querySelector("text")!;
      return document.documentElement.scrollWidth <= innerWidth && b.scrollWidth <= b.clientWidth &&
        parseFloat(getComputedStyle(text).fontSize) >= 14 &&
        getComputedStyle(text).fill !== getComputedStyle(svg.querySelector("rect.actor")!).fill;
    })).toBe(true);
    await expect(board(page).getByRole("button")).toHaveCount(0);
  }
});

for (const colorScheme of ["light", "dark"] as const) test(`messages cover the middle lifeline in ${colorScheme}`, async ({ page }) => {
  await page.emulateMedia({ colorScheme });
  await useExample(page);
  await page.goto(MAP + "#burger?diagram=sequence");
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const name of ["Add patty", "Cooking"]) {
      const label = board(page).getByText(name, { exact: true });
      await expect.poll(() => label.evaluate(text => {
        const line = text.closest("svg")!.querySelector('.actor-line[data-id="light"]')!;
        const paper = text.previousElementSibling;
        if (!paper || !(line.compareDocumentPosition(paper) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
        const r = text.getBoundingClientRect(), bg = paper.getBoundingClientRect(), x = line.getBoundingClientRect().x;
        const fill = getComputedStyle(paper).fill;
        return r.left < x && x < r.right && bg.left <= r.left && bg.right >= r.right &&
          bg.top <= r.top && bg.bottom >= r.bottom && fill.startsWith("rgb(") && fill !== getComputedStyle(text).fill;
      })).toBe(true);
    }
  }
});

test("an old link to a flow box works while its sequence is open", async ({ page }) => {
  await useExample(page);
  await page.goto(MAP + "#burger?diagram=sequence");
  await expect(board(page).locator("g.message")).toHaveCount(4);
  await page.goto(MAP + "#burger/assemble");
  await expect(box(page, "Assemble")).toHaveClass(/is-selected/);
  await expect(mode(page)).toHaveAttribute("aria-pressed", "false");
});

test("the flow stays visible when a later narration cue needs it", async ({ page }) => {
  const site = await buildSite(burger());
  site.tours = [{ id: "meal", title: "Meal", summary: "Meal", steps: [
    { id: "first", title: "First", text: "Start", view: "burger", focus: ["light"] },
  ] }];
  site.voice.meal = { voice: "test", steps: { first: {
    duration: 5, file: "test.mp3", cues: [{ t: 2, focus: ["assemble"] }], captions: [],
  } } };
  await editMap(page, s => Object.assign(s, site));
  await page.goto(MAP + "#burger?tour=meal&step=1&diagram=sequence");
  await expect(box(page, "Assemble")).toBeVisible();
  await expect(box(page, "Turn the grill on")).toHaveClass(/is-focus/);
});
