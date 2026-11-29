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

/** A diagram box on the current level, by its label. */
export function box(page: Page, label: string | RegExp): Locator {
  return page.getByTestId("fraktul-map-canvas").locator("svg g.node").filter({ hasText: label }).first();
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
