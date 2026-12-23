import { expect, test } from "@playwright/test";
import { box, centre, glideTo, openMap } from "./map.ts";

// Hovering a box shows a card with what is inside it and an Open button. The reader has to be able to reach that
// button: the card must survive the trip from the box across the gap (and any edges in it).

test.describe("peek", () => {
  test("hovering a box shows its card, and the pointer can travel to Open and click it", async ({ page }) => {
    await openMap(page);
    const peek = page.getByTestId("fraktul-map-peek");
    await glideTo(page, box(page, "Model file"));
    await expect(peek).toBeVisible();
    await expect(peek).toContainText("Model file");
    const open = peek.getByRole("button", { name: /Open/ });
    await glideTo(page, open, 30);
    await expect(peek).toBeVisible();
    await open.click();
    await expect(peek).toBeHidden();
    await expect(page).toHaveURL(/#model-file$/);
  });

  test("a slow, crooked way from the box to Open, over another box, keeps the card and Open still works", async ({ page }) => {
    // A reader's hand rarely goes straight: here it dips onto "Build the map" below and comes back up to Open, over
    // about a second. Passing over that box must neither hide the card nor swap it for that box's.
    await openMap(page);
    const peek = page.getByTestId("fraktul-map-peek");
    const from = await centre(box(page, "Model file"));
    await glideTo(page, from);
    await expect(peek).toBeVisible();
    await expect(peek.locator(".peek-mini svg")).toBeVisible();
    // The dip only clips the top of that box: the card stays while the pointer is near the box or the card, and a
    // hand that wanders further off for longer than the grace is meant to lose it.
    const below = (await box(page, "Build the map").boundingBox())!;
    const via = { x: below.x + below.width / 2, y: below.y + 5 };
    const open = peek.getByRole("button", { name: /Open/ });
    const to = await centre(open);
    const path = [from, via, to];
    for (let i = 1; i <= 60; i++) {
      const t = (i / 60) * 2, leg = Math.min(1, Math.floor(t)), f = t - leg;
      const a = path[leg], b = path[leg + 1] ?? path[leg];
      await page.mouse.move(a.x + (b.x - a.x) * Math.min(1, f), a.y + (b.y - a.y) * Math.min(1, f));
      await page.waitForTimeout(16); // the pace of the hand is what is being tested
    }
    await expect(peek).toBeVisible();
    await expect(peek.locator(".peek-head")).toContainText("Model file");
    await page.mouse.down();
    await page.mouse.up();
    await expect(peek).toBeHidden();
    await expect(page).toHaveURL(/#model-file$/);
  });

  test("the card stays through the gap between the box and the card", async ({ page }) => {
    await openMap(page);
    const peek = page.getByTestId("fraktul-map-peek");
    const target = box(page, "Model file");
    await glideTo(page, target);
    await expect(peek).toBeVisible();
    const b = (await target.boundingBox())!, p = (await peek.boundingBox())!;
    // A point in the gap: outside both the box and the card.
    const gap = p.x >= b.x + b.width ? { x: (b.x + b.width + p.x) / 2, y: b.y + b.height / 2 }
      : p.x + p.width <= b.x ? { x: (p.x + p.width + b.x) / 2, y: b.y + b.height / 2 }
      : p.y >= b.y + b.height ? { x: b.x + b.width / 2, y: (b.y + b.height + p.y) / 2 }
      : { x: b.x + b.width / 2, y: (p.y + p.height + b.y) / 2 };
    await page.mouse.move(gap.x, gap.y, { steps: 5 });
    await page.waitForTimeout(150);
    await expect(peek).toBeVisible();
  });

  test("the card never covers the box it is about", async ({ page }) => {
    await openMap(page);
    const peek = page.getByTestId("fraktul-map-peek");
    for (const label of ["Model file", "Check", "Build the map", "Voice tours", "The map page", "Publish"]) {
      const target = box(page, label);
      await glideTo(page, target);
      await expect(peek).toContainText(label);
      const b = (await target.boundingBox())!, p = (await peek.boundingBox())!;
      const overlap = Math.max(0, Math.min(b.x + b.width, p.x + p.width) - Math.max(b.x, p.x)) * Math.max(0, Math.min(b.y + b.height, p.y + p.height) - Math.max(b.y, p.y));
      expect(overlap, `${label}: card over its box`).toBe(0);
      await page.mouse.move(5, 5);
      await expect(peek).toBeHidden();
    }
  });

  test("leaving the box for empty canvas hides the card", async ({ page }) => {
    await openMap(page);
    const peek = page.getByTestId("fraktul-map-peek");
    await glideTo(page, box(page, "Model file"));
    await expect(peek).toBeVisible();
    const c = (await page.getByTestId("fraktul-map-canvas").boundingBox())!;
    await page.mouse.move(c.x + 10, c.y + c.height - 60, { steps: 10 });
    await expect(peek).toBeHidden();
  });

  test("leaving the card hides it; Escape hides it too", async ({ page }) => {
    await openMap(page);
    const peek = page.getByTestId("fraktul-map-peek");
    await glideTo(page, box(page, "Model file"));
    await expect(peek).toBeVisible();
    await glideTo(page, peek);
    await expect(peek).toBeVisible();
    // Out of the card onto empty canvas (the top-left corner holds no box).
    const c = (await page.getByTestId("fraktul-map-canvas").boundingBox())!;
    await page.mouse.move(c.x + 12, c.y + 12, { steps: 10 });
    await expect(peek).toBeHidden();
    await glideTo(page, box(page, "Check"));
    await expect(peek).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(peek).toBeHidden();
  });

  test("the card's head has room: the kind pill does not touch what is under it", async ({ page }) => {
    // A function's card often has no summary, so the preview sits right under the head.
    await openMap(page, encodeURIComponent("file:fraktul:src/lib/build.ts"));
    const peek = page.getByTestId("fraktul-map-peek");
    await glideTo(page, box(page, "buildSite()"));
    await expect(peek).toBeVisible();
    const head = peek.locator(".peek-head"), next = head.locator("xpath=following-sibling::*[1]");
    const h = (await head.boundingBox())!, n = (await next.boundingBox())!;
    expect(n.y - (h.y + h.height)).toBeGreaterThanOrEqual(8);
    const pill = (await head.locator(".chip").boundingBox())!, card = (await peek.boundingBox())!;
    // The pill is inset from the card's corner as much as the title is from the left edge.
    const title = (await head.locator("strong").boundingBox())!;
    expect(Math.abs((card.x + card.width - (pill.x + pill.width)) - (title.x - card.x))).toBeLessThanOrEqual(2);
  });

  test("on a touch screen a tap opens the box, with no card", async ({ browser }) => {
    const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await openMap(page);
    await box(page, "Model file").tap();
    await expect(page).toHaveURL(/#model-file$/);
    await expect(page.getByTestId("fraktul-map-peek")).toBeHidden();
    await ctx.close();
  });
});
