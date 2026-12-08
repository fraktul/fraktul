import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// A map too big to carry its data inside its page loads it from fraktul-data.js beside the page (src/lib/pagedata.ts).
// The e2e build makes fraktul's own map that way at /fraktuls/data-file/ (FRAKTUL_DATA_FILE=1), so both paths are
// driven with the same map.
const DATA_MAP = "/fraktuls/data-file/";

async function drawn(page: Page, url: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  await expect(page.getByTestId("fraktul-map-canvas").locator("svg g.node").first()).toBeVisible();
  return errors;
}

test.describe("data in its own file", () => {
  test("the page carries no data, loads fraktul-data.js, and draws every level", async ({ page }) => {
    const loads: string[] = [];
    page.on("request", (r) => { if (r.url().includes("fraktul-data.js")) loads.push(new URL(r.url()).search); });
    const errors = await drawn(page, `${DATA_MAP}#check`);
    expect(loads).toHaveLength(1);
    expect(loads[0]).toMatch(/^\?v=[0-9a-f]{12}$/);
    expect(await page.locator("script[type='application/json'][data-file]").evaluate((e) => e.textContent)).toBe("");
    await expect(page.getByTestId("fraktul-map-panel")).toContainText("Check");
    // A function's level needs the code read from the repo, the biggest part of the data.
    await page.evaluate(() => { location.hash = encodeURIComponent("fn:fraktul:src/lib/check.ts#modelDepth"); });
    await expect(page.getByTestId("fraktul-map-crumb").last()).toHaveText("modelDepth()");
    expect(await page.evaluate(() => "fraktulData" in globalThis)).toBe(false);
    expect(errors).toEqual([]);
  });

  test("it opens from disk, where a browser refuses fetch", async ({ page }) => {
    const errors = await drawn(page, `${pathToFileURL(resolve("e2e-dist", "fraktuls", "data-file", "index.html")).href}#check`);
    await expect(page.getByTestId("fraktul-map-panel")).toContainText("Check");
    expect(errors).toEqual([]);
  });

  test("without the file, the page says what is missing", async ({ page }) => {
    await page.route("**/fraktul-data.js*", (route) => route.fulfill({ status: 404, body: "not found" }));
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(DATA_MAP);
    await expect(page.getByTestId("fraktul-map-canvas")).toContainText("fraktul-data.js is missing");
    expect(errors).toEqual(["fraktul: fraktul-data.js did not load"]);
  });
});
