import { expect, test, type Page } from "@playwright/test";
import { MAP, openMap } from "./map.ts";

// A map of several repos says which repo a block, file or function is in. fraktul's own map has one repo, so these
// tests give the page a second one: the agent skill's block is moved into a "fraktul docs" repo before the page reads
// its data.

async function withTwoRepos(page: Page, change: (site: any) => void = () => {}) {
  await page.route(`**${MAP}`, async (route) => {
    const res = await route.fetch();
    const html = (await res.text()).replace(/(<script type="application\/json"[^>]*>)([\s\S]*?)(<\/script>)/, (_m, open, json, close) => {
      const site = JSON.parse(json);
      site.meta.repos.docs = { ...site.meta.repos.fraktul, title: "fraktul docs" };
      site.nodes.skill.repo = "docs";
      change(site);
      return open + JSON.stringify(site).replace(/</g, "\\u003c") + close;
    });
    await route.fulfill({ response: res, body: html });
  });
}
const chip = (page: Page) => page.getByTestId("fraktul-map-panel").getByTestId("fraktul-map-repo");

test.describe("which repo", () => {
  test("with one repo the panel names none", async ({ page }) => {
    await openMap(page, "check");
    await expect(page.getByTestId("fraktul-map-panel")).toContainText("Check");
    await expect(chip(page)).toHaveCount(0);
  });

  test("with several, the panel names the repo of a block, a file and a function", async ({ page }) => {
    await withTwoRepos(page);
    await openMap(page, "check");
    await expect(chip(page)).toHaveText("fraktul");
    await page.evaluate(() => { location.hash = "skill"; });
    await expect(page.getByTestId("fraktul-map-panel").getByRole("heading", { level: 2 })).toHaveText("The agent skill");
    await expect(chip(page)).toHaveText("fraktul docs");
    await page.evaluate(() => { location.hash = encodeURIComponent("fn:fraktul:src/lib/check.ts#modelDepth"); });
    await expect(page.getByTestId("fraktul-map-crumb").last()).toHaveText("modelDepth()");
    await expect(chip(page)).toHaveText("fraktul");
    // A group of a big file's functions is not one of the three.
    await page.evaluate(() => { location.hash = encodeURIComponent("part:fraktul:src/lib/build.ts#on-their-own"); });
    await expect(page.getByTestId("fraktul-map-crumb").last()).toHaveText("On their own");
    await expect(chip(page)).toHaveCount(0);
  });

  test("a long repo title is cut short in the panel; the hide button stays in it, and no empty chip shows", async ({ page }) => {
    const long = "fraktul (this map, its dossiers and every narrated tour)";
    // A block with no status: its chip would have no word in it.
    await withTwoRepos(page, (site) => { site.meta.repos.fraktul.title = long; delete site.nodes.check.status; });
    await openMap(page, "check");
    const panel = page.getByTestId("fraktul-map-panel");
    await expect(chip(page)).toHaveAttribute("title", `In the repo ${long}`);
    await expect(panel.getByTestId("fraktul-map-panel-chip")).toBeHidden();
    const p = (await panel.boundingBox())!, hide = (await panel.getByTestId("fraktul-map-panel-hide").boundingBox())!;
    expect(hide.x + hide.width).toBeLessThanOrEqual(p.x + p.width);
    // The eyebrow stays on one line.
    expect((await panel.getByTestId("fraktul-map-panel-eyebrow").boundingBox())!.height).toBeLessThan(20);
  });

  test("with several, search results say the repo", async ({ page }) => {
    await withTwoRepos(page);
    await openMap(page);
    await page.getByTestId("fraktul-map-search").fill("agent skill");
    await expect(page.getByTestId("fraktul-map-search-result").filter({ hasText: /^The agent skill/ })).toContainText("built · fraktul docs");
    await page.getByTestId("fraktul-map-search").fill("modelDepth");
    await expect(page.getByTestId("fraktul-map-search-result").first()).toContainText("fraktul · src/lib/check.ts");
  });
});
