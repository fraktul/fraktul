import { expect, test, type Page } from "@playwright/test";
import { box, centre, glideTo, MAP, openMap } from "./map.ts";

// Moving around the map: into a level by clicking a box (or its badge), back up by the Up button, the breadcrumbs or a
// key, and the address that always says where the reader is, so a link (or Back in the browser) puts them there again.

const enc = encodeURIComponent;
const FILE_BUILD = enc("file:fraktul:src/lib/build.ts");
const FN_BUILDSITE = enc("fn:fraktul:src/lib/build.ts#buildSite");
const FN_LOADMODEL = enc("fn:fraktul:src/lib/model.ts#loadModel");

const crumbs = (page: Page) => page.getByTestId("fraktul-map-nav").getByRole("listitem");
const up = (page: Page) => page.getByTestId("fraktul-map-back");
const panel = (page: Page) => page.getByTestId("fraktul-map-panel");
const panelTitle = (page: Page) => panel(page).getByRole("heading", { level: 2 });
const peek = (page: Page) => page.getByTestId("fraktul-map-peek");
/** The part of the address after the map's own path. */
const hashOf = (page: Page) => new URL(page.url()).hash;

/** Clicks a box the way a person does: the pointer travels to it, then presses. */
async function clickBox(page: Page, label: string | RegExp): Promise<void> {
  const b = box(page, label);
  await expect(b).toBeVisible();
  const p = await centre(b);
  await glideTo(page, p, 10);
  await page.mouse.click(p.x, p.y);
}

/** Waits until the map shows a level whose breadcrumbs read exactly `trail`. */
async function expectTrail(page: Page, trail: (string | RegExp)[]): Promise<void> {
  await expect(crumbs(page)).toHaveText(trail);
}

/** Changes the address the way a link or the address bar does (a new history entry and a hashchange). */
async function setHash(page: Page, hash: string): Promise<void> {
  await page.evaluate((h) => { location.hash = h; }, hash);
}

test.describe("opening levels", () => {
  test("the top level: one breadcrumb, Up disabled, the address names the top", async ({ page }) => {
    await openMap(page);
    await expectTrail(page, ["fraktul"]);
    await expect(up(page)).toBeDisabled();
    await expect(up(page)).toHaveText("↑ Up");
    await expect(page).toHaveURL(/#fraktul$/);
    await expect(panel(page)).toContainText("You are looking at");
    await expect(panelTitle(page)).toHaveText("fraktul");
  });

  test("clicking a box with a level opens it: new diagram, breadcrumbs, Up, panel and address follow", async ({ page }) => {
    await openMap(page);
    await clickBox(page, "Model file");
    await expect(page).toHaveURL(/#model-file$/);
    await expectTrail(page, ["fraktul", "Model file"]);
    await expect(box(page, "nodes: the blocks")).toBeVisible();
    await expect(box(page, "Voice tours")).toHaveCount(0);
    await expect(up(page)).toBeEnabled();
    await expect(up(page)).toHaveText("↑ Up to fraktul");
    await expect(panelTitle(page)).toHaveText("Model file");
    await expect(panel(page)).toContainText("You are looking at");
  });

  test("boxes that open a level carry the badge; plain boxes do not", async ({ page }) => {
    await openMap(page);
    for (const label of ["Model file", "Check", "Build the map", "The map page", "Voice tours", "Publish"]) {
      await expect(box(page, label).locator("g.drill-badge"), label).toHaveCount(1);
    }
    for (const label of ["You write model.yaml", "Someone explores"]) {
      await expect(box(page, label).locator("g.drill-badge"), label).toHaveCount(0);
    }
  });

  test("clicking the open badge opens the level", async ({ page }) => {
    await openMap(page);
    const badge = box(page, "Check").locator("g.drill-badge circle");
    await expect(badge).toBeVisible();
    const p = await centre(badge);
    await glideTo(page, p, 10);
    await page.mouse.click(p.x, p.y);
    await expect(page).toHaveURL(/#check$/);
    await expectTrail(page, ["fraktul", "Check"]);
  });

  test("a plain box is selected, not opened: it is marked, the panel and the address name it", async ({ page }) => {
    await openMap(page);
    await clickBox(page, "You write model.yaml");
    await expect(page).toHaveURL(/#fraktul\/author$/);
    await expectTrail(page, ["fraktul"]);
    await expect(box(page, "You write model.yaml")).toHaveClass(/is-selected/);
    await expect(panel(page)).toContainText("Selected");
    await expect(panelTitle(page)).toHaveText("author");
    // Selecting another box moves the mark.
    await clickBox(page, "Someone explores");
    await expect(page).toHaveURL(/#fraktul\/reader$/);
    await expect(box(page, "Someone explores")).toHaveClass(/is-selected/);
    await expect(box(page, "You write model.yaml")).not.toHaveClass(/is-selected/);
  });

  test("clicking empty canvas clears the selection", async ({ page }) => {
    await openMap(page);
    await clickBox(page, "You write model.yaml");
    await expect(page).toHaveURL(/#fraktul\/author$/);
    const c = (await page.getByTestId("fraktul-map-canvas").boundingBox())!;
    await page.mouse.move(c.x + 12, c.y + 12, { steps: 10 });
    await page.mouse.click(c.x + 12, c.y + 12);
    await expect(page).toHaveURL(/#fraktul$/);
    await expect(box(page, "You write model.yaml")).not.toHaveClass(/is-selected/);
    await expect(panel(page)).toContainText("You are looking at");
  });

  test("the panel's Back button clears the selection", async ({ page }) => {
    await openMap(page);
    await clickBox(page, "You write model.yaml");
    await panel(page).getByRole("button", { name: "Back to fraktul" }).click();
    await expect(page).toHaveURL(/#fraktul$/);
    await expect(box(page, "You write model.yaml")).not.toHaveClass(/is-selected/);
    await expect(panelTitle(page)).toHaveText("fraktul");
  });

  test("a box linked to a file with no level of its own shows the file in the panel and stays on the level", async ({ page }) => {
    await openMap(page, "check");
    await clickBox(page, "Load the model");
    await expect(panelTitle(page)).toHaveText("scripts/check-model.ts");
    await expect(panel(page)).toContainText("Selected");
    await expectTrail(page, ["fraktul", "Check"]);
    await expect(page).toHaveURL(/#check/);
  });

  // As the link #check/load does, so a reload keeps what the reader was looking at.
  test("selecting a box that shows a file marks it and names it in the address, like any selected box", async ({ page }) => {
    await openMap(page, "check");
    await clickBox(page, "Load the model");
    await expect(panelTitle(page)).toHaveText("scripts/check-model.ts");
    await expect(box(page, "Load the model")).toHaveClass(/is-selected/);
    await expect(page).toHaveURL(/#check\/load$/);
  });

  test("a link to a box that shows a file selects it and shows the file", async ({ page }) => {
    await openMap(page, "check/load");
    await expect(box(page, "Load the model")).toHaveClass(/is-selected/);
    await expect(panelTitle(page)).toHaveText("scripts/check-model.ts");
    await expectTrail(page, ["fraktul", "Check"]);
  });

  test("dragging from a box pans the diagram instead of opening the box", async ({ page }) => {
    await openMap(page);
    const p = await centre(box(page, "Model file"));
    await glideTo(page, p, 10);
    await page.mouse.down();
    await page.mouse.move(p.x + 80, p.y + 40, { steps: 10 });
    await page.mouse.up();
    await expect(page).toHaveURL(/#fraktul$/);
    await expectTrail(page, ["fraktul"]);
  });

  test("a block's panel lists the blocks in its diagram, and each link opens that level", async ({ page }) => {
    await openMap(page, "model-file");
    await panel(page).getByRole("button", { name: "Diagrams that chain" }).click();
    await expect(page).toHaveURL(/#chaining$/);
    await expectTrail(page, ["fraktul", "Model file", "Diagrams that chain"]);
  });
});

test.describe("going up", () => {
  async function threeDeep(page: Page) {
    await openMap(page);
    await clickBox(page, "Model file");
    await expectTrail(page, ["fraktul", "Model file"]);
    await clickBox(page, "Diagrams that chain");
    await expectTrail(page, ["fraktul", "Model file", "Diagrams that chain"]);
    await expect(page).toHaveURL(/#chaining$/);
  }

  test("the breadcrumbs: every level but the current one is a button that goes back to it", async ({ page }) => {
    await threeDeep(page);
    const nav = page.getByTestId("fraktul-map-nav");
    // The level you are on is text, not a button.
    await expect(nav.getByRole("button", { name: "Diagrams that chain" })).toHaveCount(0);
    await nav.getByRole("button", { name: "Model file", exact: true }).click();
    await expect(page).toHaveURL(/#model-file$/);
    await expectTrail(page, ["fraktul", "Model file"]);
    await expect(box(page, "nodes: the blocks")).toBeVisible();
    await nav.getByRole("button", { name: "fraktul", exact: true }).click();
    await expect(page).toHaveURL(/#fraktul$/);
    await expectTrail(page, ["fraktul"]);
    await expect(up(page)).toBeDisabled();
  });

  test("a breadcrumb clears the selection", async ({ page }) => {
    await openMap(page, "model-file");
    await clickBox(page, "diagram: Mermaid inside a block");
    await expect(page).toHaveURL(/#model-file\/diagram$/);
    await page.getByTestId("fraktul-map-nav").getByRole("button", { name: "fraktul", exact: true }).click();
    await expect(page).toHaveURL(/#fraktul$/);
    await expect(panel(page)).toContainText("You are looking at");
  });

  test("Up climbs one level at a time and its label names where it goes", async ({ page }) => {
    await threeDeep(page);
    await expect(up(page)).toHaveText("↑ Up to Model file");
    await up(page).click();
    await expect(page).toHaveURL(/#model-file$/);
    await expectTrail(page, ["fraktul", "Model file"]);
    await expect(up(page)).toHaveText("↑ Up to fraktul");
    await up(page).click();
    await expect(page).toHaveURL(/#fraktul$/);
    await expect(up(page)).toHaveText("↑ Up");
    await expect(up(page)).toBeDisabled();
  });

  for (const key of ["Escape", "Backspace", "u", "U"]) {
    test(`${key} goes up a level, and does nothing at the top`, async ({ page }) => {
      await threeDeep(page);
      await page.mouse.move(5, 5);
      await page.keyboard.press(key === "U" ? "Shift+U" : key);
      await expect(page).toHaveURL(/#model-file$/);
      await expectTrail(page, ["fraktul", "Model file"]);
      await page.keyboard.press(key === "U" ? "Shift+U" : key);
      await expect(page).toHaveURL(/#fraktul$/);
      await page.keyboard.press(key === "U" ? "Shift+U" : key);
      await expect(page).toHaveURL(/#fraktul$/);
      await expectTrail(page, ["fraktul"]);
    });
  }

  test("U with a modifier (a browser shortcut) does not go up", async ({ page }) => {
    await openMap(page, "model-file");
    await page.mouse.move(5, 5);
    await page.keyboard.press("Alt+u");
    await page.keyboard.press("Control+u");
    // Give a wrong move the time to happen, then check nothing moved.
    await page.waitForTimeout(200);
    await expect(page).toHaveURL(/#model-file$/);
    await expectTrail(page, ["fraktul", "Model file"]);
  });

  test("typing in the search box does not go up", async ({ page }) => {
    await openMap(page, "model-file");
    const search = page.getByTestId("fraktul-map-search");
    await search.click();
    await search.pressSequentially("u");
    await search.press("Backspace");
    await page.waitForTimeout(200);
    await expect(page).toHaveURL(/#model-file$/);
    await expect(search).toBeFocused();
  });

  test("Escape first closes the peek, then clears the selection, then goes up", async ({ page }) => {
    await openMap(page, "model-file");
    await clickBox(page, "diagram: Mermaid inside a block");
    await expect(page).toHaveURL(/#model-file\/diagram$/);
    await glideTo(page, box(page, "Diagrams that chain"));
    await expect(peek(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(peek(page)).toBeHidden();
    await expect(page).toHaveURL(/#model-file\/diagram$/);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/#model-file$/);
    await expect(box(page, "diagram: Mermaid inside a block")).not.toHaveClass(/is-selected/);
    await expectTrail(page, ["fraktul", "Model file"]);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/#fraktul$/);
  });
});

test.describe("keyboard on boxes", () => {
  test("boxes can be focused, and Enter on a box with a level opens it", async ({ page }) => {
    await openMap(page);
    const b = box(page, "Voice tours");
    await expect(b).toHaveAttribute("tabindex", "0");
    await b.focus();
    await expect(b).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#voice$/);
    await expectTrail(page, ["fraktul", "Voice tours"]);
  });

  test("Tab moves focus from the canvas onto the boxes", async ({ page }) => {
    await openMap(page);
    await page.getByTestId("fraktul-map-canvas").focus();
    await page.keyboard.press("Tab");
    const focused = page.getByTestId("fraktul-map-canvas").locator("svg g.node:focus");
    await expect(focused).toHaveCount(1);
  });

  test("Enter on a plain box selects it, as a click does, and stays on the level", async ({ page }) => {
    await openMap(page);
    const plain = box(page, "You write model.yaml");
    await plain.focus();
    await page.keyboard.press("Enter");
    await expect(plain).toHaveClass(/is-selected/);
    await expectTrail(page, ["fraktul"]);
    await expect(plain).toBeFocused();
  });
});

test.describe("the brand", () => {
  test("names the project and links to its home page (FRAKTUL_HOME)", async ({ page }) => {
    await openMap(page, "model-file");
    const home = page.getByTestId("fraktul-map-home");
    await expect(home).toHaveText("fraktul");
    // The page writes the link out in full (only http and https addresses are let through).
    await expect(home).toHaveAttribute("href", new URL("/fraktuls", page.url()).href);
    await home.click();
    await expect(page).toHaveURL(/\/fraktuls$/);
    await expect(page).toHaveTitle(/Fraktuls/);
  });
});

test.describe("the address", () => {
  test("a link to a level opens it, with the breadcrumbs of the way down", async ({ page }) => {
    await openMap(page, "chaining");
    await expectTrail(page, ["fraktul", "Model file", "Diagrams that chain"]);
    await expect(box(page, "Parse the flowchart")).toBeVisible();
    await expect(panelTitle(page)).toHaveText("Diagrams that chain");
    await expect(up(page)).toHaveText("↑ Up to Model file");
  });

  test("a link to a box opens its level and selects it", async ({ page }) => {
    await openMap(page, "model-file/diagram");
    await expectTrail(page, ["fraktul", "Model file"]);
    await expect(box(page, "diagram: Mermaid inside a block")).toHaveClass(/is-selected/);
    await expect(panel(page)).toContainText("Selected");
    await expect(panelTitle(page)).toHaveText("diagram");
    await expect(page).toHaveURL(/#model-file\/diagram$/);
  });

  test("a link to a box that is a door selects it, showing what it leads to", async ({ page }) => {
    await openMap(page, "fraktul/check");
    await expectTrail(page, ["fraktul"]);
    await expect(box(page, "Check")).toHaveClass(/is-selected/);
    await expect(panelTitle(page)).toHaveText("Check");
    await expect(panel(page)).toContainText("Selected");
  });

  test("a link naming a box that is not on the level opens the level with nothing selected", async ({ page }) => {
    await openMap(page, "model-file/no_such_box");
    await expectTrail(page, ["fraktul", "Model file"]);
    await expect(panel(page)).toContainText("You are looking at");
    await expect(page).toHaveURL(/#model-file$/);
  });

  for (const [name, hash] of [["an unknown block", "no-such-block"], ["an unknown file", enc("file:fraktul:nope.ts")], ["a malformed link", "%E0%A4%A"], ["a box id in place of a block", "author"], ["an Object member's name", "constructor"], ["__proto__", "__proto__"], ["toString", "toString"]] as const) {
    test(`${name} falls back to the top`, async ({ page }) => {
      await openMap(page, hash);
      await expectTrail(page, ["fraktul"]);
      await expect(page).toHaveURL(/#fraktul$/);
      await expect(box(page, "Model file")).toBeVisible();
    });
  }

  test("a link to a file level opens it under a block, with the file in the panel", async ({ page }) => {
    await openMap(page, FILE_BUILD);
    await expect(crumbs(page).first()).toHaveText("fraktul");
    await expect(crumbs(page).last()).toHaveText("build.ts");
    await expect(panelTitle(page)).toHaveText("src/lib/build.ts");
    await expect(box(page, "buildSite() and what it calls")).toBeVisible();
    expect(hashOf(page)).toBe(`#${FILE_BUILD}`);
  });

  test("a link to a function opens its level with its source in the code view", async ({ page }) => {
    await openMap(page, FN_BUILDSITE);
    await expect(crumbs(page).last()).toHaveText("buildSite()");
    // A big file's function sits under its group.
    await expect(crumbs(page).nth(-2)).toHaveText("buildSite() and what it calls");
    await expect(crumbs(page).nth(-3)).toHaveText("build.ts");
    await expect(panelTitle(page)).toHaveText(/^buildSite\(/);
    await expect(panel(page).getByRole("heading", { name: "Source" })).toBeVisible();
    await expect(page.getByTestId("fraktul-map-main")).toHaveClass(/code-view/);
    expect(hashOf(page)).toBe(`#${FN_BUILDSITE}`);
  });

  test("leaving a function's level leaves the code view", async ({ page }) => {
    await openMap(page, FN_BUILDSITE);
    await expect(page.getByTestId("fraktul-map-main")).toHaveClass(/code-view/);
    await up(page).click();
    await expect(crumbs(page).last()).toHaveText("buildSite() and what it calls");
    await expect(page.getByTestId("fraktul-map-main")).not.toHaveClass(/code-view/);
  });

  test("changing the address moves the map (hashchange), and Back and Forward follow", async ({ page }) => {
    await openMap(page);
    await setHash(page, "model-file");
    await expectTrail(page, ["fraktul", "Model file"]);
    await setHash(page, "check");
    await expectTrail(page, ["fraktul", "Check"]);
    await expect(box(page, "Pass or fail")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/#model-file$/);
    await expectTrail(page, ["fraktul", "Model file"]);
    await expect(box(page, "nodes: the blocks")).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(/#check$/);
    await expectTrail(page, ["fraktul", "Check"]);
    await page.goBack();
    await page.goBack();
    await expect(page).toHaveURL(/#fraktul$/);
    await expectTrail(page, ["fraktul"]);
  });

  test("changing only the box in the address selects and clears on the same level", async ({ page }) => {
    await openMap(page);
    await setHash(page, "fraktul/author");
    await expect(box(page, "You write model.yaml")).toHaveClass(/is-selected/);
    await expect(panelTitle(page)).toHaveText("author");
    await setHash(page, "fraktul");
    await expect(box(page, "You write model.yaml")).not.toHaveClass(/is-selected/);
    await expect(panelTitle(page)).toHaveText("fraktul");
  });

  test("the 3D switch is in the address, and a link with view=3d opens in 3D", async ({ page }) => {
    await openMap(page, "model-file");
    const btn = page.getByTestId("fraktul-map-3d");
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/#model-file\?view=3d$/);
    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    await expect(page).toHaveURL(/#model-file$/);

    await setHash(page, "check?view=3d");
    await expectTrail(page, ["fraktul", "Check"]);
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("fraktul-map-space")).toBeVisible();
    // Moving while in 3D keeps 3D in the address.
    await up(page).click();
    await expect(page).toHaveURL(/#fraktul\?view=3d$/);
  });

  test("a fresh page from a view=3d link starts in 3D", async ({ page }) => {
    // The flat diagram is drawn (hidden) under the 3D view, so wait for the 3D switch rather than a visible box.
    await page.goto(`${MAP}#model-file?view=3d`);
    await expect(page.getByTestId("fraktul-map-3d")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("fraktul-map-space")).toBeVisible();
    await expectTrail(page, ["fraktul", "Model file"]);
  });

  test("a tour puts its stop in the address; the next stop and the end of the tour update it", async ({ page }) => {
    await openMap(page);
    await page.getByTestId("fraktul-map-tours").click();
    const dlg = page.getByTestId("fraktul-map-tours-dialog");
    await expect(dlg).toBeVisible();
    const item = dlg.getByRole("listitem").filter({ hasText: "Write" }).first();
    await item.getByRole("button", { name: /Read|Start/ }).click();
    await expect(page).toHaveURL(/#model-file\?tour=write-a-model&step=1$/);
    const card = page.getByTestId("fraktul-map-tour-card");
    await card.getByRole("button", { name: "Next →" }).click();
    await expect(page).toHaveURL(/\?tour=write-a-model&step=2$/);
    await card.getByTitle("End the tour").click();
    await expect(card).toBeHidden();
    await expect(page).toHaveURL(/#model-file$/);
  });

  test("a link to a tour stop opens that stop on its level", async ({ page }) => {
    await openMap(page, "fraktul?tour=write-a-model&step=2");
    const card = page.getByTestId("fraktul-map-tour-card");
    await expect(card).toBeVisible();
    await expect(card).toContainText("2 of 6");
    await expectTrail(page, ["fraktul", "Model file"]);
    await expect(page).toHaveURL(/#model-file\?tour=write-a-model&step=2$/);
  });

  // A block without a diagram of its own is a box on the level above: The agent skill is drawn in For AI assistants.
  test("a link to a block with no diagram selects its box on the level that draws it", async ({ page }) => {
    await openMap(page, "skill");
    await expectTrail(page, ["fraktul", "Publish", "For AI assistants"]);
    await expect(box(page, "The agent skill")).toHaveClass(/\bis-selected\b/);
    await expect(panelTitle(page)).toHaveText("The agent skill");
    await expect(page).toHaveURL(/#ai\/skill$/);
  });

  test("search finds a block with no diagram and selects it where it is drawn", async ({ page }) => {
    await openMap(page);
    await page.getByTestId("fraktul-map-search").fill("agent skill");
    await page.getByTestId("fraktul-map-search-result").filter({ hasText: /^The agent skill/ }).click();
    await expectTrail(page, ["fraktul", "Publish", "For AI assistants"]);
    await expect(box(page, "The agent skill")).toHaveClass(/\bis-selected\b/);
    await expect(panelTitle(page)).toHaveText("The agent skill");
  });

  test("a link to a file with no functions shows it in the panel", async ({ page }) => {
    await openMap(page, enc("file:fraktul:src/components/fraktul-map/fraktul-map.html"));
    await expectTrail(page, ["fraktul"]);
    await expect(panelTitle(page)).toHaveText("src/components/fraktul-map/fraktul-map.html");
    await expect(panel(page)).toContainText("Selected");
  });
});

test.describe("code levels", () => {
  test("a block's box that links a function opens it under the block: block › file › function", async ({ page }) => {
    await openMap(page, "build");
    await clickBox(page, "Read the model");
    await expectTrail(page, ["fraktul", "Build the map", "model.ts", "loadModel()"]);
    expect(hashOf(page)).toBe(`#${FN_LOADMODEL}`);
    await expect(up(page)).toHaveText("↑ Up to model.ts");
  });

  test("a file level opens a group of a big file, and the group opens its functions", async ({ page }) => {
    await openMap(page, FILE_BUILD);
    const base = (await crumbs(page).allTextContents());
    await clickBox(page, "buildSite() and what it calls");
    await expectTrail(page, [...base, "buildSite() and what it calls"]);
    await expect(panelTitle(page)).toHaveText("buildSite() and what it calls");
    expect(hashOf(page)).toBe(`#${enc("part:fraktul:src/lib/build.ts#buildsite-and-what-it-calls")}`);
    await clickBox(page, /^\s*buildSite\(\)/);
    await expectTrail(page, [...base, "buildSite() and what it calls", "buildSite()"]);
    expect(hashOf(page)).toBe(`#${FN_BUILDSITE}`);
  });

  test("a function's own box on its level is selected, not reopened", async ({ page }) => {
    await openMap(page, FN_LOADMODEL);
    const trail = await crumbs(page).allTextContents();
    const me = page.getByTestId("fraktul-map-canvas").locator("svg g.node[data-rid='me']");
    await expect(me.locator("g.drill-badge")).toHaveCount(0);
    const p = await centre(me);
    await glideTo(page, p, 10);
    await page.mouse.click(p.x, p.y);
    await expect(page).toHaveURL(/\/me$/);
    await expectTrail(page, trail);
    await expect(me).toHaveClass(/is-selected/);
  });

  test("opening a caller or a callee swaps the function instead of going deeper", async ({ page }) => {
    await openMap(page, "build");
    await clickBox(page, "Read the model");
    await expectTrail(page, ["fraktul", "Build the map", "model.ts", "loadModel()"]);
    // loadModel's caller is buildSite: the trail now says where buildSite lives, not how it was reached.
    await clickBox(page, /^\s*buildSite\(\)/);
    await expectTrail(page, ["fraktul", "Build the map", "build.ts", "buildSite() and what it calls", "buildSite()"]);
    // And a callee of buildSite takes us back to model.ts › loadModel(), no deeper.
    await clickBox(page, /^\s*loadModel\(\)/);
    await expectTrail(page, ["fraktul", "Build the map", "model.ts", "loadModel()"]);
    await up(page).click();
    await expectTrail(page, ["fraktul", "Build the map", "model.ts"]);
  });

  test("the panel's Calls and Called by links swap the function too", async ({ page }) => {
    await openMap(page, "build");
    await clickBox(page, "Read the model");
    await expectTrail(page, ["fraktul", "Build the map", "model.ts", "loadModel()"]);
    await panel(page).getByRole("button", { name: "buildSite()", exact: true }).click();
    await expectTrail(page, ["fraktul", "Build the map", "build.ts", "buildSite() and what it calls", "buildSite()"]);
    await panel(page).getByRole("button", { name: "loadModel()", exact: true }).first().click();
    await expectTrail(page, ["fraktul", "Build the map", "model.ts", "loadModel()"]);
  });

  test("a call in the source is a link that swaps to that function", async ({ page }) => {
    await openMap(page, "build");
    await clickBox(page, "Read the model");
    await expectTrail(page, ["fraktul", "Build the map", "model.ts", "loadModel()"]);
    const call = panel(page).getByTitle("Open gitTop()").first();
    await expect(call).toBeVisible();
    await call.click();
    await expectTrail(page, ["fraktul", "Build the map", "model.ts", "gitTop()"]);
    expect(hashOf(page)).toBe(`#${enc("fn:fraktul:src/lib/model.ts#gitTop")}`);
    await expect(panelTitle(page)).toHaveText(/^gitTop\(/);
  });

  test("the function panel's file link goes to the file level", async ({ page }) => {
    await openMap(page, "build");
    await clickBox(page, "Read the model");
    await expectTrail(page, ["fraktul", "Build the map", "model.ts", "loadModel()"]);
    await panel(page).getByRole("button", { name: "src/lib/model.ts", exact: true }).click();
    await expectTrail(page, ["fraktul", "Build the map", "model.ts"]);
    expect(hashOf(page)).toBe(`#${enc("file:fraktul:src/lib/model.ts")}`);
  });

  test("Up from a function goes to its file (or group), then back to the block", async ({ page }) => {
    await openMap(page, "build");
    await clickBox(page, "Read the model");
    await expectTrail(page, ["fraktul", "Build the map", "model.ts", "loadModel()"]);
    await page.mouse.move(5, 5);
    await page.keyboard.press("Backspace");
    await expectTrail(page, ["fraktul", "Build the map", "model.ts"]);
    await page.keyboard.press("Backspace");
    await expectTrail(page, ["fraktul", "Build the map"]);
    await expect(page).toHaveURL(/#build$/);
  });

  test("a file level links other files, and opening one swaps the file", async ({ page }) => {
    await openMap(page, FILE_BUILD);
    const base = (await crumbs(page).allTextContents()).slice(0, -1);
    await clickBox(page, /^\s*model\.ts/);
    await expectTrail(page, [...base, "model.ts"]);
    expect(hashOf(page)).toBe(`#${enc("file:fraktul:src/lib/model.ts")}`);
  });
});


test.describe("on a phone", () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });

  // Wrapped, a deep trail stood one crumb per line and took a quarter of the screen.
  test("the trail is one line, drawn scrolled to where you are, beside an arrow-only Up", async ({ page }) => {
    await openMap(page, FN_LOADMODEL);
    const nav = (await page.getByTestId("fraktul-map-nav").boundingBox())!;
    expect(nav.height).toBeLessThan(60);
    const trail = page.getByTestId("fraktul-map-crumbs");
    const here = (await trail.locator("li.here").boundingBox())!, t = (await trail.boundingBox())!;
    expect(here.x).toBeGreaterThanOrEqual(t.x - 1);
    expect(here.x + here.width).toBeLessThanOrEqual(t.x + t.width + 1);
    await expect(page.getByTestId("fraktul-map-3d")).toBeInViewport({ ratio: 1 });
    // The arrow alone shows; the button still says where it goes, for a screen reader and to the tests above.
    await expect(up(page)).toHaveAccessibleName(/^Up to /);
    expect((await up(page).boundingBox())!.width).toBeLessThan(60);
    await up(page).tap();
    await expect(trail.locator("li.here")).not.toHaveText("loadModel()");
  });
});
