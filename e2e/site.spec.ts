import { expect, test, type Locator, type Page } from "@playwright/test";

// fraktul.dev itself, at / in the e2e build: the top bar, the theme switch, the home page's moving parts, the docs, the
// features page, /fraktuls and the 404 page. The shop's map is not in the e2e build, so links into /fraktuls/shop/ are
// checked for where they point only.

const DOC_SLUGS = ["introduction", "getting-started", "ai", "demo", "concepts", "levels", "model", "diagrams", "tours", "recordings",
  "keeping-it-true", "traces", "live-facts", "3d-view", "styles", "publishing", "ci", "cli", "faq"];

// Every test fails on a script error or a console error on any page it opened, not only the ones that look for it.
let problems: string[] = [];
test.beforeEach(({ page }) => {
  problems = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    // The 404 page is served with status 404, which Chromium reports as a failed load of the page itself.
    if (m.type() === "error" && !/status of 404/.test(m.text())) problems.push(`console: ${m.text()}`);
  });
});
test.afterEach(() => expect(problems, "script or console errors").toEqual([]));

const header = (page: Page) => page.getByTestId("site-header");
const demos = (page: Page) => page.getByTestId("site-header-demos");
const demosSummary = (page: Page) => page.getByTestId("site-header-demos-button");
const demosList = (page: Page) => page.getByTestId("site-header-demos-list");
const themeBtn = (page: Page) => page.getByTestId("site-header-theme");
const isOpen = (l: Locator) => l.evaluate((d) => (d as HTMLDetailsElement).open);
const htmlTheme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme ?? "");
const savedTheme = (page: Page) => page.evaluate(() => sessionStorage.getItem("fraktul-theme"));
const bodyBg = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test.describe("top bar", () => {
  test("its links go to the features page, the docs and home; GitHub points at the repository", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("site-header-github")).toHaveAttribute("href", "https://github.com/fraktul/fraktul");
    await page.getByTestId("site-header-features").click();
    await expect(page).toHaveURL(/\/features$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByTestId("site-header-docs").click();
    await expect(page).toHaveURL(/\/docs$/);
    await expect(page.getByRole("heading", { level: 1, name: "Map your system" })).toBeVisible();
    await page.getByTestId("site-header-home").click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("home-hero")).toBeVisible();
  });

  test("the bar stays at the top while the page scrolls", async ({ page }) => {
    await page.goto("/");
    await page.mouse.wheel(0, 2400);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1000);
    const b = (await header(page).boundingBox())!;
    expect(b.y).toBeLessThanOrEqual(1);
    await expect(page.getByTestId("site-header-theme")).toBeInViewport();
  });

  test("Demos opens on a click and closes on a second click", async ({ page }) => {
    await page.goto("/");
    const shop = page.getByTestId("site-header-demo-shop");
    await expect(shop).toBeHidden();
    await demosSummary(page).click();
    await expect.poll(() => isOpen(demos(page))).toBe(true);
    await expect(shop).toBeVisible();
    await expect(page.getByTestId("site-header-demo-fraktul")).toBeVisible();
    await expect(page.getByTestId("site-header-demo-all")).toBeVisible();
    await demosSummary(page).click();
    await expect.poll(() => isOpen(demos(page))).toBe(false);
    await expect(shop).toBeHidden();
  });

  test("Demos lists the live fraktuls, and each item goes there", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("site-header-demo-shop")).toHaveAttribute("href", "/fraktuls/shop/");
    await expect(page.getByTestId("site-header-demo-fraktul")).toHaveAttribute("href", "/fraktuls/fraktul/");
    await expect(page.getByTestId("site-header-demo-all")).toHaveAttribute("href", "/fraktuls");
    await demosSummary(page).click();
    await page.getByTestId("site-header-demo-all").click();
    await expect(page).toHaveURL(/\/fraktuls$/);
    await expect(page.getByRole("heading", { level: 1, name: "Live fraktuls made with fraktul" })).toBeVisible();
    await demosSummary(page).click();
    await page.getByTestId("site-header-demo-fraktul").click();
    await expect(page).toHaveURL(/\/fraktuls\/fraktul\/(#fraktul)?$/);
    await expect(page.getByTestId("fraktul-map-canvas").locator("svg g.node").first()).toBeVisible();
  });

  test("the open menu hangs inside the window, under its button", async ({ page }) => {
    await page.goto("/");
    await demosSummary(page).click();
    const drop = demosList(page);
    await expect(drop).toBeVisible();
    const s = (await demosSummary(page).boundingBox())!, d = (await drop.boundingBox())!;
    expect(d.y).toBeGreaterThanOrEqual(s.y + s.height);
    expect(d.x).toBeGreaterThanOrEqual(0);
    expect(d.x + d.width).toBeLessThanOrEqual(1280);
  });

  test("Escape closes the menu and puts focus back on its button", async ({ page }) => {
    await page.goto("/");
    await demosSummary(page).click();
    await expect(page.getByTestId("site-header-demo-shop")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect.poll(() => isOpen(demos(page))).toBe(false);
    await expect(demosSummary(page)).toBeFocused();
  });

  test("a click outside the menu closes it; a click inside it does not", async ({ page }) => {
    await page.goto("/");
    await demosSummary(page).click();
    // Inside the menu but not on a link: the list's own padding above the first item.
    const drop = demosList(page);
    const d = (await drop.boundingBox())!;
    await page.mouse.click(d.x + d.width / 2, d.y + 3);
    await expect.poll(() => isOpen(demos(page))).toBe(true);
    await page.mouse.click(640, 500);
    await expect.poll(() => isOpen(demos(page))).toBe(false);
    await expect(page.getByTestId("site-header-demo-shop")).toBeHidden();
  });

  test("the menu works from the keyboard: Enter opens it, Tab walks its items, tabbing out closes it", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("site-header-features").focus();
    await page.keyboard.press("Tab");
    await expect(demosSummary(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(() => isOpen(demos(page))).toBe(true);
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("site-header-demo-shop")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("site-header-demo-fraktul")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("site-header-demo-all")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("site-header-docs")).toBeFocused();
    await expect.poll(() => isOpen(demos(page))).toBe(false);
    // Space toggles it too, and Enter on an item follows the link.
    await page.keyboard.press("Shift+Tab");
    await expect(demosSummary(page)).toBeFocused();
    await page.keyboard.press(" ");
    await expect.poll(() => isOpen(demos(page))).toBe(true);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/fraktuls$/);
  });

  test("Demos and the links beside it line up in the bar", async ({ page }) => {
    await page.goto("/");
    const f = (await page.getByTestId("site-header-features").boundingBox())!;
    const s = (await demosSummary(page).boundingBox())!;
    const d = (await page.getByTestId("site-header-docs").boundingBox())!;
    expect(Math.abs(f.y - s.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(f.height - s.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(d.y - s.y)).toBeLessThanOrEqual(1);
  });
});

test.describe("theme switch", () => {
  test.use({ colorScheme: "light" });

  test("flips light and dark, says what it will do, and changes the page", async ({ page }) => {
    await page.goto("/");
    const btn = themeBtn(page);
    await expect(btn).toHaveAttribute("data-mode", "light");
    await expect(btn).toHaveAccessibleName("Switch to dark");
    const light = await bodyBg(page);
    await btn.click();
    expect(await htmlTheme(page)).toBe("dark");
    await expect(btn).toHaveAttribute("data-mode", "dark");
    await expect(btn).toHaveAccessibleName("Switch to light");
    await expect.poll(() => bodyBg(page)).not.toBe(light);
    await btn.click();
    await expect(btn).toHaveAttribute("data-mode", "light");
    await expect(btn).toHaveAccessibleName("Switch to dark");
    await expect.poll(() => bodyBg(page)).toBe(light);
  });

  test("the choice lasts through a reload and to other pages in the same tab", async ({ page }) => {
    await page.goto("/");
    await themeBtn(page).click();
    expect(await savedTheme(page)).toBe("dark");
    await page.reload();
    expect(await htmlTheme(page)).toBe("dark");
    await expect(themeBtn(page)).toHaveAttribute("data-mode", "dark");
    await page.getByTestId("site-header-docs").click();
    await expect(page).toHaveURL(/\/docs$/);
    expect(await htmlTheme(page)).toBe("dark");
    await expect(themeBtn(page)).toHaveAccessibleName("Switch to light");
  });

  test("a new tab starts from the system again", async ({ page, context }) => {
    await page.goto("/");
    await themeBtn(page).click();
    expect(await htmlTheme(page)).toBe("dark");
    const other = await context.newPage();
    await other.goto("/");
    expect(await htmlTheme(other)).toBe("");
    await expect(themeBtn(other)).toHaveAttribute("data-mode", "light");
    await other.close();
  });

  test("switching back to what the system says hands the choice back to the system", async ({ page }) => {
    await page.goto("/");
    await themeBtn(page).click();
    await themeBtn(page).click();
    expect(await savedTheme(page)).toBeNull();
    expect(await htmlTheme(page)).toBe("");
    // Now the system rules: it turning dark turns the page dark.
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(themeBtn(page)).toHaveAttribute("data-mode", "dark");
    await expect(themeBtn(page)).toHaveAccessibleName("Switch to light");
  });

  test("with no switch made, the page follows the system as it changes", async ({ page }) => {
    await page.goto("/");
    const light = await bodyBg(page);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(themeBtn(page)).toHaveAttribute("data-mode", "dark");
    await expect.poll(() => bodyBg(page)).not.toBe(light);
    await page.emulateMedia({ colorScheme: "light" });
    await expect(themeBtn(page)).toHaveAttribute("data-mode", "light");
  });

  test("on a dark system the switch offers light, and a click saves light", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    await expect(themeBtn(page)).toHaveAttribute("data-mode", "dark");
    await expect(themeBtn(page)).toHaveAccessibleName("Switch to light");
    await themeBtn(page).click();
    expect(await htmlTheme(page)).toBe("light");
    expect(await savedTheme(page)).toBe("light");
    await expect(themeBtn(page)).toHaveAttribute("data-mode", "light");
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  const menuBtn = (page: Page) => page.getByTestId("site-header-menu-button");
  const expanded = (page: Page) => menuBtn(page).getAttribute("aria-expanded");

  // Phones from 320 to 430 wide (402 is an iPhone Pro): the bar holds the logo and the menu button, nothing more.
  test("the bar fits on every phone: the logo and the menu button on screen, nothing scrolling sideways", async ({ page }) => {
    for (const width of [320, 360, 390, 402, 430]) {
      await page.setViewportSize({ width, height: 800 });
      for (const path of ["/", "/docs/getting-started", "/features"]) {
        await page.goto(path);
        await expect(page.getByTestId("site-header-home"), `${width} ${path}`).toBeInViewport({ ratio: 1 });
        await expect(menuBtn(page), `${width} ${path}`).toBeInViewport({ ratio: 1 });
        await expect(themeBtn(page)).toBeHidden();
        await expect(page.getByTestId("site-header-docs")).toBeHidden();
        expect(await noSideScroll(page), `${width} ${path}: sideways scroll`).toBe(true);
      }
    }
  });

  test("the menu button opens a menu under the bar with every link, GitHub and the theme", async ({ page }) => {
    await page.goto("/");
    await menuBtn(page).tap();
    expect(await expanded(page)).toBe("true");
    const menu = page.getByTestId("site-header-menu");
    const m = (await menu.boundingBox())!, h = (await header(page).boundingBox())!;
    expect(m.y).toBeGreaterThanOrEqual(h.y + h.height);
    expect(m.x).toBe(0);
    expect(m.width).toBe(390);
    for (const id of ["features", "docs", "menu-shop", "menu-fraktul", "menu-demos", "menu-github", "menu-theme"]) {
      await expect(page.getByTestId(`site-header-${id}`), id).toBeInViewport({ ratio: 1 });
    }
    await expect(page.getByTestId("site-header-menu-shop")).toHaveAttribute("href", "/fraktuls/shop/");
    await expect(page.getByTestId("site-header-menu-github")).toHaveAttribute("href", "https://github.com/fraktul/fraktul");
    // The page under the open menu doesn't scroll.
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe("hidden");
  });

  test("a link in the menu goes there, and the menu is closed on the next page", async ({ page }) => {
    await page.goto("/");
    await menuBtn(page).tap();
    await page.getByTestId("site-header-menu-demos").tap();
    await expect(page).toHaveURL(/\/fraktuls$/);
    expect(await expanded(page)).toBe("false");
    await expect(page.getByTestId("site-header-menu")).toBeHidden();
  });

  test("the button closes the menu again, and Escape does too", async ({ page }) => {
    await page.goto("/");
    await menuBtn(page).tap();
    await menuBtn(page).tap();
    expect(await expanded(page)).toBe("false");
    await expect(page.getByTestId("site-header-menu")).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("");
    await menuBtn(page).tap();
    await page.keyboard.press("Escape");
    expect(await expanded(page)).toBe("false");
    await expect(menuBtn(page)).toBeFocused();
  });

  test("the theme row says which theme it switches to, and switches it", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await menuBtn(page).tap();
    const row = page.getByTestId("site-header-menu-theme");
    await expect(row).toHaveText("Dark theme");
    await row.tap();
    expect(await htmlTheme(page)).toBe("dark");
    await expect(row).toHaveText("Light theme");
    // Still open, so a second tap can switch back.
    expect(await expanded(page)).toBe("true");
  });

  test("turning the phone wide closes the menu and shows the full bar", async ({ page }) => {
    await page.goto("/");
    await menuBtn(page).tap();
    await page.setViewportSize({ width: 1024, height: 700 });
    await expect(menuBtn(page)).toBeHidden();
    await expect(themeBtn(page)).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("");
  });

  test("the docs sidebar is one folded row that opens on a tap", async ({ page }) => {
    await page.goto("/docs/getting-started");
    const nav = page.getByTestId("docs-nav");
    const fold = page.getByTestId("docs-nav-fold");
    await expect.poll(() => isOpen(fold)).toBe(false);
    const summary = fold.locator("summary");
    // The folded row names the page being read.
    const title = (await page.getByTestId("docs-article").getByRole("heading", { level: 1 }).textContent())!.trim();
    await expect(summary).toContainText(title);
    const concepts = nav.locator("a[href='/docs/concepts']");
    await expect(concepts).toBeHidden();
    await summary.tap();
    await expect.poll(() => isOpen(fold)).toBe(true);
    await expect(concepts).toBeVisible();
    await concepts.tap();
    await expect(page).toHaveURL(/\/docs\/concepts$/);
    // Each page opens folded again.
    await expect.poll(() => isOpen(page.getByTestId("docs-nav-fold"))).toBe(false);
  });

  test("turning a narrow window wide opens the sidebar", async ({ page }) => {
    await page.goto("/docs/getting-started");
    const fold = page.getByTestId("docs-nav-fold");
    await expect.poll(() => isOpen(fold)).toBe(false);
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect.poll(() => isOpen(fold)).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => isOpen(fold)).toBe(false);
  });
});

test.describe("home page", () => {
  test("the showcase tabs switch the screenshot on a click", async ({ page }) => {
    await page.goto("/");
    const show = page.getByTestId("home-showcase");
    const tabs = show.getByRole("tab");
    await expect(tabs).toHaveCount(7);
    await expect(show.getByRole("tab", { name: "The fraktul" })).toHaveAttribute("aria-selected", "true");
    await expect(show.getByRole("tabpanel", { name: "The fraktul" })).toBeVisible();
    await expect(show.getByRole("tabpanel")).toHaveCount(1); // hidden panels are not in the accessibility tree
    for (const name of ["One level down", "A whole platform", "A tour", "A big file", "The code", "3D"]) {
      const tab = show.getByRole("tab", { name, exact: true });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await expect(tab).toHaveAttribute("tabindex", "0");
      await expect(show.getByRole("tabpanel", { name, exact: true })).toBeVisible();
      await expect(show.getByRole("tabpanel")).toHaveCount(1);
      await expect(show.locator("[role=tab][aria-selected=true]")).toHaveCount(1);
      await expect(show.locator("[role=tab][tabindex='0']")).toHaveCount(1);
    }
  });

  test("the arrow keys move between showcase tabs and wrap around", async ({ page }) => {
    await page.goto("/");
    const show = page.getByTestId("home-showcase");
    const first = page.getByTestId("home-showcase-tab-top");
    await first.focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("home-showcase-tab-inside")).toBeFocused();
    await expect(page.getByTestId("home-showcase-tab-inside")).toHaveAttribute("aria-selected", "true");
    await expect(show.getByRole("tabpanel", { name: "One level down" })).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("home-showcase-tab-3d")).toBeFocused();
    await expect(show.getByRole("tabpanel", { name: "3D" })).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(first).toBeFocused();
    await expect(show.getByRole("tabpanel", { name: "The fraktul" })).toBeVisible();
    // Tab leaves the tab row for the panel: only the selected tab is in the Tab order.
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("home-showcase-panel-top").getByRole("link")).toBeFocused();
  });

  test("each showcase picture opens the same view in the live fraktul", async ({ page }) => {
    await page.goto("/");
    const show = page.getByTestId("home-showcase");
    const want: Record<string, string> = {
      top: "/fraktuls/fraktul/#fraktul", inside: "/fraktuls/fraktul/#check/refs", traces: "/fraktuls/shop/#shop/checkout",
      tour: "/fraktuls/fraktul/#fraktul?tour=how-it-works&step=2", source: `/fraktuls/fraktul/#${encodeURIComponent("fn:fraktul:src/lib/check.ts#checkModel")}`,
      groups: `/fraktuls/fraktul/#${encodeURIComponent("file:fraktul:src/components/fraktul-map/fraktul-map.ts")}`, "3d": "/fraktuls/fraktul/#fraktul?view=3d",
    };
    for (const [id, href] of Object.entries(want)) await expect(show.getByTestId(`shot-${id}`)).toHaveAttribute("href", href);
    await page.getByTestId("home-showcase-tab-inside").click();
    await show.getByTestId("shot-inside").click();
    await expect(page).toHaveURL(/\/fraktuls\/fraktul\/#check\/refs$/);
    await expect(page.getByTestId("fraktul-map-canvas").locator("svg g.node").first()).toBeVisible();
  });

  test("See how it works scrolls to the showcase; the hero's other links point at the live fraktuls", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("home-hero-map")).toHaveAttribute("href", "/fraktuls/shop/");
    await expect(page.getByTestId("home-hero-shop")).toHaveAttribute("href", "/fraktuls/shop/");
    await expect(page.getByTestId("home-hero-own")).toHaveAttribute("href", "/fraktuls/fraktul/");
    await page.getByTestId("home-hero-how").click();
    await expect(page).toHaveURL(/\/#look$/);
    await expect(page.getByRole("heading", { name: "See it before you install it" })).toBeInViewport();
    // The bar must not cover the heading it scrolled to.
    const bar = (await header(page).boundingBox())!;
    await expect.poll(async () => (await page.getByRole("heading", { name: "See it before you install it" }).boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    await page.getByTestId("home-hero-own").click();
    await expect(page).toHaveURL(/\/fraktuls\/fraktul\/(#fraktul)?$/);
    await expect(page.getByTestId("fraktul-map-canvas").locator("svg g.node").first()).toBeVisible();
  });

  test("the demo band opens the shop and its own page", async ({ page }) => {
    await page.goto("/");
    const demo = page.getByTestId("home-demo");
    await expect(page.getByTestId("home-demo-open")).toHaveAttribute("href", "/fraktuls/shop/");
    await expect(page.getByTestId("home-demo-own")).toHaveAttribute("href", "/fraktuls/fraktul/");
    await expect(demo.getByTestId("shot-traces")).toHaveAttribute("href", "/fraktuls/shop/#shop/checkout");
    await page.getByTestId("home-demo-page").click();
    await expect(page).toHaveURL(/\/demo$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("the section links go to their pages", async ({ page }) => {
    await page.goto("/");
    const links: [string, RegExp][] = [["home-showcase-features", /\/features$/], ["home-levels-docs", /\/docs\/levels$/], ["home-ai-page", /\/ai$/],
      ["home-ai-docs", /\/docs\/ai$/], ["home-true-page", /\/living-docs$/], ["home-true-traces", /\/docs\/traces$/]];
    for (const [id, url] of links) {
      await page.getByTestId(id).click();
      await expect(page, id).toHaveURL(url);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.goBack();
      await expect(page.getByTestId("home-hero")).toBeVisible();
    }
    await page.getByTestId("get-started-quickstart").click();
    await expect(page).toHaveURL(/\/docs\/getting-started$/);
  });

  test("the example model file and the commands to start are shown", async ({ page }) => {
    await page.goto("/");
    const sample = page.getByTestId("model-sample-code");
    await expect(sample).toContainText("flowchart LR");
    await expect(sample).toContainText("%% @link cart src/checkout/cart.ts");
    await expect(page.getByTestId("get-started")).toContainText("npm install --save-dev fraktul");
    await expect(page.getByTestId("get-started-docs")).toHaveAttribute("href", "/docs");
  });

  test("the footer's links reach the pages, and /#why lands on its section", async ({ page }) => {
    await page.goto("/features");
    await expect(page.getByTestId("site-footer-npm")).toHaveAttribute("href", "https://www.npmjs.com/package/fraktul");
    await page.getByTestId("site-footer-link-why").click();
    await expect(page).toHaveURL(/\/#why$/);
    await expect(page.getByTestId("why-fraktul")).toBeInViewport();
    await page.getByTestId("site-footer-link-cli").click();
    await expect(page).toHaveURL(/\/docs\/cli$/);
    await page.getByTestId("site-footer-home").click();
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe("voice demo", () => {
  // The demo makes its own Audio object, outside the page; keep a handle on it so a test can skip to a track's end.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const A = window.Audio;
      const all: HTMLAudioElement[] = [];
      (window as unknown as { __audios: HTMLAudioElement[] }).__audios = all;
      window.Audio = function (src?: string) { const a = new A(src); a.muted = true; all.push(a); return a; } as unknown as typeof Audio;
    });
  });
  const deck = (page: Page) => page.getByTestId("voice-demo");
  const play = (page: Page) => page.getByTestId("voice-demo-play");
  const track = (page: Page) => page.getByTestId("voice-demo-track");
  const clock = (page: Page) => page.getByTestId("voice-demo-time");

  test("nothing downloads until play is pressed", async ({ page }) => {
    const mp3: string[] = [];
    page.on("request", (r) => { if (r.url().endsWith(".mp3")) mp3.push(r.url()); });
    await page.goto("/");
    await deck(page).scrollIntoViewIfNeeded();
    await expect(track(page)).toHaveText("Track 1/6");
    await page.waitForLoadState("networkidle");
    expect(mp3).toEqual([]);
    await play(page).click();
    await expect.poll(() => mp3.length).toBeGreaterThan(0);
    expect(mp3[0]).toMatch(/voice\/how-it-works\/how-it-works-1\.mp3$/);
  });

  test("play plays: the button turns to pause, the clock runs and the caption follows; pause stops it", async ({ page }) => {
    await page.goto("/");
    const now = page.getByTestId("voice-demo-now");
    await expect(now).toHaveText("Press play to hear how fraktul works.");
    await expect(play(page)).toHaveAccessibleName("Play the narration");
    await play(page).click();
    await expect(play(page)).toHaveAccessibleName("Pause");
    await expect(play(page)).toHaveText("❚❚");
    await expect(clock(page)).not.toHaveText("0:00", { timeout: 5000 });
    await expect(now).not.toHaveText("Press play to hear how fraktul works.");
    // The caption shown is one of the transcript's lines.
    const said = (await now.textContent())!.trim();
    await expect(deck(page).getByRole("listitem").filter({ hasText: said }).first()).toBeAttached();
    await play(page).click();
    await expect(play(page)).toHaveAccessibleName("Play the narration");
    const stopped = await clock(page).textContent();
    await page.waitForTimeout(1300);
    await expect(clock(page)).toHaveText(stopped!);
  });

  test("at the end of a track the next one plays; after the last it goes back to the start", async ({ page }) => {
    // The test server cannot seek (no range requests), so the tracks play through at the fastest rate instead.
    await page.goto("/");
    await page.evaluate(() => { const a = (window as unknown as { __audios: HTMLAudioElement[] }).__audios[0]; a.defaultPlaybackRate = 16; a.playbackRate = 16; });
    await play(page).click();
    await expect(play(page)).toHaveAccessibleName("Pause");
    for (let n = 2; n <= 6; n++) {
      await expect(track(page)).toHaveText(`Track ${n}/6`, { timeout: 10_000 });
      await expect(play(page)).toHaveAccessibleName("Pause");
    }
    await expect(track(page)).toHaveText("Track 1/6", { timeout: 10_000 });
    await expect(play(page)).toHaveAccessibleName("Play the narration");
  });
});

test.describe("design page", () => {
  test("the style buttons switch between Flat and Y2K, and the gallery says what it shows", async ({ page }) => {
    await page.goto("/design");
    const showing = page.getByTestId("style-gallery-now");
    await expect(showing).toContainText("Y2K");
    await page.getByTestId("style-gallery-flat").click();
    expect(await page.evaluate(() => document.documentElement.dataset.style)).toBe("flat");
    await expect(showing).toContainText("Showing: Flat");
    await page.getByTestId("style-gallery-y2k").click();
    expect(await page.evaluate(() => document.documentElement.dataset.style)).toBe("y2k");
    await expect(showing).toContainText("Showing: Y2K");
  });

  test("the gallery redraws for the theme switch, and every text colour is checked against the sheet", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/design");
    const gallery = page.getByTestId("style-gallery");
    const showing = page.getByTestId("style-gallery-now");
    await expect(showing).toContainText("light");
    const checks = page.getByTestId("style-gallery-colours").getByText(/on sheet$/);
    await expect(checks).toHaveCount(6);
    await expect(gallery.getByText("Tour focus", { exact: true })).toBeVisible();
    const light = await checks.allTextContents();
    await themeBtn(page).click();
    await expect(showing).toContainText("dark");
    await expect(checks).toHaveCount(6);
    // The ratios are measured from the live tokens, so they change with the theme.
    await expect.poll(() => checks.allTextContents()).not.toEqual(light);
  });
});

test.describe("docs", () => {
  test("the hub lists every page, and a card opens it", async ({ page }) => {
    await page.goto("/docs");
    for (const slug of DOC_SLUGS) await expect(page.getByTestId(`docs-card-${slug}`)).toHaveAttribute("href", `/docs/${slug}`);
    await page.getByTestId("docs-card-concepts").click();
    await expect(page).toHaveURL(/\/docs\/concepts$/);
    await page.goBack();
    await page.getByRole("link", { name: "Quickstart", exact: true }).first().click();
    await expect(page).toHaveURL(/\/docs\/getting-started$/);
    await expect(page.getByTestId("docs-article")).toBeVisible();
  });

  test("the sidebar marks the page being read and moves to another", async ({ page }) => {
    await page.goto("/docs/getting-started");
    const nav = page.getByTestId("docs-nav");
    await expect(nav.locator("[aria-current=page]")).toHaveCount(1);
    await expect(nav.locator("[aria-current=page]")).toHaveAttribute("href", "/docs/getting-started");
    await nav.locator("a[href='/docs/concepts']").click();
    await expect(page).toHaveURL(/\/docs\/concepts$/);
    await expect(nav.locator("[aria-current=page]")).toHaveAttribute("href", "/docs/concepts");
    await expect(nav.locator("[aria-current=page]")).toHaveCount(1);
    await nav.getByRole("link", { name: "Overview" }).click();
    await expect(page).toHaveURL(/\/docs$/);
  });

  test("Previous and Next walk the pages in order", async ({ page }) => {
    await page.goto("/docs/introduction");
    await expect(page.getByTestId("docs-pager-prev")).toHaveCount(0);
    await page.getByTestId("docs-pager-next").click();
    await expect(page).toHaveURL(/\/docs\/getting-started$/);
    await page.getByTestId("docs-pager-prev").click();
    await expect(page).toHaveURL(/\/docs\/introduction$/);
    await page.goto("/docs/faq");
    await expect(page.getByTestId("docs-pager-prev")).toHaveAttribute("href", /\/docs\//);
    await expect(page.getByTestId("docs-pager-next")).toHaveCount(0);
  });

  test("a heading shows its # link on hover, and the link puts the section in the address", async ({ page }) => {
    await page.goto("/docs/getting-started");
    const h = page.getByRole("heading", { level: 2, name: /Check it/ });
    const anchor = h.getByTestId("docs-anchor");
    await expect(anchor).toHaveAttribute("href", "#3-check-it");
    await expect(anchor).toHaveCSS("opacity", "0");
    await h.scrollIntoViewIfNeeded();
    const b = (await h.boundingBox())!;
    await page.mouse.move(b.x + 40, b.y + b.height / 2, { steps: 8 });
    await expect(anchor).toHaveCSS("opacity", "1");
    await anchor.click();
    await expect(page).toHaveURL(/#3-check-it$/);
    // The heading lands below the sticky bar.
    const bar = (await header(page).boundingBox())!;
    await expect.poll(async () => (await h.boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    await expect(h).toBeInViewport();
  });

  test("a copy button copies its code and says so, then resets", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/docs/getting-started");
    // Every code block in an article has a copy button, so the first button belongs to the first block.
    const block = page.getByTestId("docs-article").getByTestId("code-copy").first();
    const code = await page.getByTestId("docs-article").locator("pre code").first().textContent();
    await block.click();
    await expect(block).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
    await expect(block).toHaveText("Copy", { timeout: 4000 });
  });

  test("without clipboard access the copy button selects the code instead", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("denied")) } });
    });
    await page.goto("/docs/getting-started");
    const btn = page.getByTestId("docs-article").getByTestId("code-copy").first();
    await btn.click();
    await expect(btn).toHaveText("Selected");
    const code = await page.getByTestId("docs-article").locator("pre code").first().textContent();
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(code);
    await expect(btn).toHaveText("Copy", { timeout: 4000 });
  });

  test("the hub's install block has a working copy button", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/docs");
    const btn = page.getByTestId("code-copy");
    await btn.click();
    await expect(btn).toHaveText("Copied");
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain("npm install --save-dev fraktul");
    expect(text).toContain("npx fraktul dev");
  });

  test("On this page lists the sections and marks the first one at the top", async ({ page }) => {
    await page.goto("/docs/getting-started");
    const toc = page.getByTestId("docs-toc");
    await expect(toc).toBeVisible();
    await expect(toc.getByRole("link")).toHaveCount(7);
    await expect(toc.locator("[aria-current=location]")).toHaveCount(1);
    await expect(toc.getByRole("link", { name: "Requirements" })).toHaveAttribute("aria-current", "location");
  });

  test("clicking an On this page entry scrolls there, keeps it marked on the way, and puts it in the address", async ({ page }) => {
    await page.goto("/docs/getting-started");
    const toc = page.getByTestId("docs-toc");
    const entry = toc.getByRole("link", { name: "4. Open the fraktul" });
    await entry.click();
    await expect(page).toHaveURL(/#4-open-the-fraktul$/);
    // Marked at once, not only after the scroll arrives; no heading passed on the way takes the mark.
    await expect(entry).toHaveAttribute("aria-current", "location");
    const seen = new Set<string>();
    for (let i = 0; i < 10; i++) {
      seen.add((await toc.locator("[aria-current=location]").textContent()) ?? "");
      await page.waitForTimeout(60);
    }
    expect([...seen]).toEqual(["4. Open the fraktul"]);
    const h = page.getByRole("heading", { level: 2, name: "4. Open the fraktul" });
    await expect.poll(async () => Math.round((await h.boundingBox())!.y)).toBeLessThanOrEqual(110);
    await expect(h).toBeInViewport();
    await expect(toc.locator("[aria-current=location]")).toHaveCount(1);
  });

  test("scrolling the article moves the mark; at the very bottom the last section is marked", async ({ page }) => {
    await page.goto("/docs/getting-started");
    const toc = page.getByTestId("docs-toc");
    await page.mouse.move(640, 500);
    const h = page.getByRole("heading", { level: 2, name: "2. Write a first model" });
    const y = (await h.boundingBox())!.y;
    await page.mouse.wheel(0, y - 90);
    await expect(toc.getByRole("link", { name: "2. Write a first model" })).toHaveAttribute("aria-current", "location");
    await page.keyboard.press("End");
    await expect(toc.getByRole("link", { name: "Next steps" })).toHaveAttribute("aria-current", "location");
    await page.keyboard.press("Home");
    await expect(toc.getByRole("link", { name: "Requirements" })).toHaveAttribute("aria-current", "location");
  });

  test("the reader taking over during the smooth scroll releases the clicked entry", async ({ page }) => {
    await page.goto("/docs/getting-started");
    const toc = page.getByTestId("docs-toc");
    await toc.getByRole("link", { name: "Next steps" }).click();
    await expect(toc.getByRole("link", { name: "Next steps" })).toHaveAttribute("aria-current", "location");
    // While it is still on its way down: a click in the article, then Home. The entry is held for up to 4s otherwise.
    await page.mouse.click(640, 400);
    await page.keyboard.press("Home");
    await expect(toc.getByRole("link", { name: "Requirements" })).toHaveAttribute("aria-current", "location", { timeout: 3000 });
    await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(50);
  });

  // A #section link lands its heading at the same offset "On this page" counts a heading as current from (site.css sets
  // it once), so opening a page at a section marks that section, not the one before.
  test("opening a page at a section marks that section", async ({ page }) => {
    await page.goto("/docs/getting-started#3-check-it");
    const toc = page.getByTestId("docs-toc");
    await expect(toc.getByRole("link", { name: "3. Check it" })).toHaveAttribute("aria-current", "location");
    await expect(page.getByRole("heading", { level: 2, name: "3. Check it" })).toBeInViewport();
  });

  // The # link next to a heading lands it at that same offset.
  test("a heading's # link marks that section in On this page", async ({ page }) => {
    await page.goto("/docs/getting-started");
    const h = page.getByRole("heading", { level: 2, name: /Check it/ });
    await h.scrollIntoViewIfNeeded();
    const b = (await h.boundingBox())!;
    await page.mouse.move(b.x + 40, b.y + b.height / 2, { steps: 8 });
    await h.getByTestId("docs-anchor").click();
    const toc = page.getByTestId("docs-toc");
    await expect(toc.getByRole("link", { name: "3. Check it" })).toHaveAttribute("aria-current", "location");
    // Where the On this page entry would have put it: the anchor offset (96px).
    await expect.poll(async () => Math.round((await h.boundingBox())!.y)).toBeLessThanOrEqual(100);
  });

  test("every docs page renders its article, sidebar and pager", async ({ page }) => {
    for (const slug of DOC_SLUGS) {
      await page.goto(`/docs/${slug}`);
      await expect(page.getByTestId("docs-article").getByRole("heading", { level: 1 }), slug).toBeVisible();
      await expect(page.getByTestId("docs-nav").locator("[aria-current=page]"), slug).toHaveAttribute("href", `/docs/${slug}`);
      await expect(page.getByRole("navigation", { name: "Previous and next" }), slug).toBeVisible();
    }
  });
});

test.describe("features page", () => {
  test("its On this page links jump to their sections", async ({ page }) => {
    await page.goto("/features");
    const toc = page.getByTestId("features-toc");
    const links = toc.getByRole("link");
    expect(await links.count()).toBeGreaterThan(3);
    const last = links.last();
    const href = (await last.getAttribute("href"))!;
    await last.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    const section = page.locator(href);
    await expect(section.getByRole("heading", { level: 2 })).toBeInViewport();
    const bar = (await header(page).boundingBox())!;
    await expect.poll(async () => (await section.getByRole("heading", { level: 2 }).boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  });

  test("its screenshots open the same view live, and its docs links work", async ({ page }) => {
    await page.goto("/features");
    await expect(page.getByTestId("shot-top")).toHaveAttribute("href", "/fraktuls/fraktul/#fraktul");
    await expect(page.getByTestId("shot-shop")).toHaveAttribute("href", "/fraktuls/shop/#shop");
    await page.getByTestId("feature-doc-dive").click();
    await expect(page).toHaveURL(/\/docs\/concepts$/);
    await page.goBack();
    await page.getByTestId("shot-top").click();
    await expect(page).toHaveURL(/\/fraktuls\/fraktul\/#fraktul$/);
    await expect(page.getByTestId("fraktul-map-canvas").locator("svg g.node").first()).toBeVisible();
  });

  test("its install block copies", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/features");
    const btn = page.getByTestId("code-copy").last();
    await btn.click();
    await expect(btn).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("fraktul");
  });
});

test.describe("/fraktuls", () => {
  test("lists both live fraktuls; Open it goes there", async ({ page }) => {
    await page.goto("/fraktuls");
    await expect(page.getByRole("heading", { level: 2, name: "The demo shop" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "fraktul itself" })).toBeVisible();
    await expect(page.getByTestId("fraktuls-open-shop")).toHaveAttribute("href", "/fraktuls/shop/");
    await expect(page.getByTestId("fraktuls-more-shop")).toHaveAttribute("href", "/demo");
    await expect(page.getByTestId("fraktuls-more-top")).toHaveAttribute("href", /github\.com\/fraktul\/fraktul\/blob\/main\/example\/model\.yaml$/);
    await page.getByTestId("fraktuls-open-top").click();
    await expect(page).toHaveURL(/\/fraktuls\/fraktul\/(#fraktul)?$/);
    await expect(page.getByTestId("fraktul-map-canvas").locator("svg g.node").first()).toBeVisible();
  });

  test("its install block copies", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/fraktuls");
    const btn = page.getByTestId("code-copy");
    await btn.click();
    await expect(btn).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("fraktul");
  });
});

test.describe("404", () => {
  test("an unknown address gets the 404 page, with its way back", async ({ page }) => {
    const res = await page.goto("/no/such/page");
    expect(res?.status()).toBe(404);
    await expect(page.getByTestId("not-found").getByRole("heading", { level: 1, name: "Not on the map" })).toBeVisible();
    await expect(header(page)).toBeVisible();
    await expect(page.getByTestId("not-found-map")).toHaveAttribute("href", "/fraktuls/fraktul/");
    await expect(page.getByTestId("not-found-docs")).toHaveAttribute("href", "/docs");
    await page.getByTestId("not-found-home").click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("home-hero")).toBeVisible();
  });

  test("an unknown docs page gets the 404 page too", async ({ page }) => {
    const res = await page.goto("/docs/no-such-page");
    expect(res?.status()).toBe(404);
    await expect(page.getByTestId("not-found")).toBeVisible();
  });
});

test.describe("every page", () => {
  const PAGES = ["/", "/features", "/ai", "/living-docs", "/demo", "/design", "/fraktuls", "/docs", ...DOC_SLUGS.map((s) => `/docs/${s}`)];

  test("loads with no script error and no missing file", async ({ page, baseURL }) => {
    const missing: string[] = [];
    const host = new URL(baseURL!).host;
    page.on("response", (r) => { if (r.status() >= 400 && new URL(r.url()).host === host) missing.push(`${r.status()} ${r.url()}`); });
    for (const path of PAGES) {
      const res = await page.goto(path);
      expect(res?.status(), path).toBe(200);
      await expect(header(page), path).toBeVisible();
      await expect(page.getByTestId("site-footer"), path).toBeAttached();
      // Lazy pictures load once they scroll into view.
      await page.keyboard.press("End");
      await page.waitForLoadState("networkidle");
    }
    expect(missing).toEqual([]);
  });

  test("every same-site link points at a page that exists", async ({ page, request }) => {
    const hrefs = new Set<string>();
    for (const path of PAGES) {
      await page.goto(path);
      for (const h of await page.locator("a[href^='/']").evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).pathname))) hrefs.add(h);
    }
    const bad: string[] = [];
    for (const h of hrefs) {
      // The shop's map is not in the e2e build.
      if (h.startsWith("/fraktuls/shop")) continue;
      if ((await request.get(h)).status() !== 200) bad.push(h);
    }
    expect(bad).toEqual([]);
  });
});
