// Helpers shared by the map's e2e tests. The map lives at /fraktuls/fraktul/ in the e2e build (see playwright.config.ts).
import { expect, type Locator, type Page } from "@playwright/test";

export const MAP = "/fraktuls/fraktul/";

/** Opens the map (at a #view if given) and waits until the level is drawn. */
export async function openMap(page: Page, hash = ""): Promise<void> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${MAP}${hash ? `#${hash}` : ""}`);
  await expect(page.getByTestId("fraktul-map-canvas").locator("svg g.node").first()).toBeVisible();
  // Every test fails on a script error, not only the ones that look for it.
  page.on("close", () => expect(errors, "page script errors").toEqual([]));
}

/** Opens the built map with its data changed by `edit` before the page's scripts read it. */
export async function openWith(page: Page, edit: (site: any) => void, hash = "") {
  await editMap(page, edit);
  await openMap(page, hash);
}

export async function editMap(page: Page, edit: (site: any) => void) {
  await page.route((u) => u.pathname === MAP, async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(/(<script type="application\/json"[^>]*>)([\s\S]*?)(<\/script>)/, (_m, open, json, close) => {
      const S = JSON.parse(json);
      edit(S);
      return open + JSON.stringify(S).replace(/</g, "\\u003c") + close;
    });
    await route.fulfill({ response: res, body });
  });
}

/** A diagram box on the current level, by its label. */
export function box(page: Page, label: string | RegExp): Locator {
  // By its name, not its text: Mermaid draws a long label as lines with nothing between them.
  return page.getByTestId("fraktul-map-canvas").locator("svg g.node").and(page.getByLabel(label)).first();
}

/** Moves the mouse onto the middle of an element in small steps, so every pointer event in between fires. */
export async function glideTo(page: Page, target: Locator | { x: number; y: number }, steps = 20): Promise<void> {
  const p = "x" in target ? target : await centre(target);
  await page.mouse.move(p.x, p.y, { steps });
}

export async function centre(l: Locator): Promise<{ x: number; y: number }> {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
