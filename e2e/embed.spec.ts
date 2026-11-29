import { expect, test } from "@playwright/test";
import { MAP } from "./map.ts";

// A fraktul inside another site's page: the same build, opened with ?embed in an iframe (docs: Publishing).

test.describe("embedded in another page", () => {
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

  test("without ?embed nothing changes", async ({ page }) => {
    await page.goto(MAP);
    await expect(page.getByTestId("fraktul-map-theme")).toBeVisible();
    await expect(page.getByTestId("fraktul-map-style")).toBeVisible();
    await expect(page.locator("html")).not.toHaveAttribute("data-embed", "");
  });
});
