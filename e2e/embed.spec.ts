import { expect, test } from "@playwright/test";
import { MAP } from "./map.ts";

// A fraktul inside another site's page: the same build, opened with ?embed in an iframe (docs: Publishing).

test.describe("embedded in another page", () => {
  test("on a phone an embedded map has no menu: Notes and Tours stand in the bar, a finger tall, on one line", async ({ browser }) => {
    const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 700 } });
    const page = await ctx.newPage();
    await page.goto(`${MAP}?embed`);
    await expect(page.locator("svg g.node").first()).toBeVisible();
    await expect(page.getByTestId("fraktul-map-menu-button")).toBeHidden();
    const notes = (await page.getByTestId("fraktul-map-notes").boundingBox())!, tours = (await page.getByTestId("fraktul-map-tours").boundingBox())!;
    for (const b of [notes, tours]) expect(b.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(notes.y + notes.height / 2 - (tours.y + tours.height / 2))).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await ctx.close();
  });

  test("opens on the level in its address, in the host's theme, with the diagram given the room", async ({ page }) => {
    await page.goto("/host/embed.html");
    const f = page.frameLocator('[data-testid="embed"]');
    await expect(f.locator("svg g.node").first()).toBeVisible();
    await expect(f.getByTestId("fraktul-map-nav")).toContainText("Build the map");
    const root = f.locator("html");
    await expect(root).toHaveAttribute("data-theme", "dark");
    await expect(root).toHaveAttribute("data-embed", "");
    await expect(f.getByTestId("fraktul-map-panel")).toBeHidden();
    await expect(f.getByTestId("fraktul-map-theme")).toBeHidden();
    await expect(f.getByTestId("fraktul-map-style")).toBeHidden();
    // The host page's own address never changes.
    expect(new URL(page.url()).pathname).toBe("/host/embed.html");
  });

  test("the brand opens what is on screen as the full fraktul, in a new tab", async ({ page }) => {
    await page.goto("/host/embed.html");
    const f = page.frameLocator('[data-testid="embed"]');
    const home = f.getByTestId("fraktul-map-home");
    await expect(home).toHaveAttribute("target", "_blank");
    await expect(home).toHaveAttribute("href", new URL(`${MAP}#build`, page.url()).href);
    await f.locator("svg g.node").filter({ hasText: "Read the code" }).first().click();
    await expect(home).toHaveAttribute("href", /#read-the-code|#[^/]*code/);
    const [tab] = await Promise.all([page.context().waitForEvent("page"), home.click()]);
    await tab.waitForLoadState();
    expect(new URL(tab.url()).search).toBe("");
    await expect(tab.getByTestId("fraktul-map-nav")).toBeVisible();
  });

  test("keeps no preferences: closing the panel inside the frame leaves the full page as it was", async ({ page }) => {
    await page.goto(MAP);
    await expect(page.getByTestId("fraktul-map-panel")).toBeVisible();
    await page.goto("/host/embed.html");
    const f = page.frameLocator('[data-testid="embed"]');
    await f.getByTestId("fraktul-map-panel-toggle").click();
    await expect(f.getByTestId("fraktul-map-panel")).toBeVisible();
    await f.getByTestId("fraktul-map-panel-toggle").click();
    await expect(f.getByTestId("fraktul-map-panel")).toBeHidden();
    await page.goto(MAP);
    await expect(page.getByTestId("fraktul-map-panel")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("fraktul-panel"))).not.toBe("0");
  });

  test("&panel=1 opens the panel, and theme/style options are read", async ({ page }) => {
    await page.goto(`${MAP}?embed&theme=light&style=y2k&panel=1#fraktul`);
    await expect(page.getByTestId("fraktul-map-panel")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.locator("html")).toHaveAttribute("data-style", "y2k");
  });

  test("a low frame has no hover card, which would cover the boxes to go to next; a taller one has it", async ({ page }) => {
    for (const [height, has] of [[420, false], [700, true]] as const) {
      await page.setViewportSize({ width: 700, height });
      await page.goto(`${MAP}?embed#fraktul`);
      const node = page.locator('[data-testid="fraktul-map-canvas"] svg g.node.drill').first();
      await expect(node).toBeVisible();
      const b = (await node.boundingBox())!;
      await page.mouse.move(b.x - 5, b.y - 5); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
      if (has) await expect(page.getByTestId("fraktul-map-peek")).toBeVisible();
      else { await page.waitForTimeout(1200); await expect(page.getByTestId("fraktul-map-peek")).toBeHidden(); }
    }
  });

  test("without ?embed nothing changes", async ({ page }) => {
    await page.goto(MAP);
    await expect(page.getByTestId("fraktul-map-theme")).toBeVisible();
    await expect(page.getByTestId("fraktul-map-style")).toBeVisible();
    await expect(page.locator("html")).not.toHaveAttribute("data-embed", "");
  });
});
