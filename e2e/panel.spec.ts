import { expect, test, type Locator, type Page } from "@playwright/test";
import { box, centre, glideTo, MAP, openMap, openWith } from "./map.ts";

// The details panel on the right says what you are looking at, or what you picked: a block, a file, a function, a
// group of a big file's functions, a decision record. Everything in it is a way to go somewhere else, and it can be
// hidden to give the diagram the whole width.

const panelOf = (page: Page) => page.getByTestId("fraktul-map-panel");
const toggle = (page: Page) => page.getByTestId("fraktul-map-panel-toggle");
const enc = encodeURIComponent;
/** The panel's own hide button (the ⟩ at its top right). */
const hideInPanel = (page: Page) => panelOf(page).getByRole("button", { name: "⟩" });
const selectedBoxes = (page: Page) => page.getByTestId("fraktul-map-canvas").locator("svg g.node.is-selected");

/** Clicks a box the way a person does: travel to it, then press and release. */
async function clickBox(page: Page, target: Locator) {
  await glideTo(page, target);
  const p = await centre(target);
  await page.mouse.click(p.x, p.y);
}

/** A point on the canvas with no box under it (the top-left corner is kept clear of the diagram by fit()). */
async function emptySpot(page: Page) {
  const c = (await page.getByTestId("fraktul-map-canvas").boundingBox())!;
  const spot = { x: c.x + 12, y: c.y + 12 };
  const onBox = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest("g.node, g.cluster, .edgePath, path"), spot);
  expect(onBox, "the corner of the canvas is empty").toBe(false);
  return spot;
}

/** The panel shows the level itself ("You are looking at") with this title. */
async function expectView(page: Page, title: string | RegExp) {
  const panel = panelOf(page);
  await expect(panel).toContainText("You are looking at");
  await expect(panel.getByRole("heading", { level: 2 })).toHaveText(title);
  await expect(panel.getByRole("button", { name: /^Back to / })).toHaveCount(0);
}
/** The panel shows a selected thing with this title. */
async function expectSelected(page: Page, title: string | RegExp) {
  const panel = panelOf(page);
  await expect(panel).toContainText("Selected");
  await expect(panel).not.toContainText("You are looking at");
  await expect(panel.getByRole("heading", { level: 2 })).toHaveText(title);
}
/** The status or kind chip at the top of the panel, next to "You are looking at" / "Selected". */
const topChip = (page: Page, label: string) => panelOf(page).locator(":scope > div").first().getByText(label, { exact: true });

/** Opens the map afresh. A goto that changes only the hash would not reload the page, and the old level would still
 * be on screen while the new one draws. */
async function reopen(page: Page, hash = "") {
  await page.goto("about:blank");
  await openMap(page, hash);
}

/**
 * Opens the real built map with a few facts changed in its data: things fraktul's own map does not have (a decision
 * record, planned and proposed blocks, a private repo, a missing anchor, a function whose source is left out, a live
 * block). The page, its scripts and Mermaid are exactly what `fraktul build` wrote.
 */
const fixtured = new WeakSet<Page>();
async function openFixture(page: Page, hash = "") {
  if (fixtured.has(page)) return reopen(page, hash);
  fixtured.add(page);
  await page.route((u) => u.pathname === MAP, async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(/(<script type="application\/json"[^>]*>)([\s\S]*?)(<\/script>)/, (_m, open, json, close) => {
      const S = JSON.parse(json);
      S.nodes.chaining.status = "planned";
      S.nodes.check.status = "proposed";
      S.meta.repos.fraktul.restricted = true;
      S.live.adrs = [{
        num: "0001", title: "One model file", status: "Accepted", file: "docs/adr/0001-one-model-file.md",
        url: "https://github.com/fraktul/fraktul/blob/main/docs/adr/0001-one-model-file.md",
        text: "# 1. One model file\n\n## Context\n\nThe map needs **one** place to read, `model.yaml`.\n\n- next to the code\n  and reviewed with it\n- checked in CI",
      }];
      S.nodes.check.anchors.push(
        { kind: "adrs", key: "adr:0001", label: "0001 One model file" },
        { kind: "files", key: "file:fraktul:gone.ts", label: "gone.ts", missing: true },
      );
      S.fns["fn:fraktul:src/lib/model.ts#gitTop"].code = "";
      S.files["file:fraktul:src/lib/remote.ts"].exists = false;
      S.nodes.build.live = ["facts"];
      S.live.blocks = { facts: { title: "Facts read at build time", rows: [["Files", "30"]], text: "Counted from git.", list: [{ label: "The model file", key: "node:model_file", note: "YAML" }], source: "src/lib/live.ts" } };
      return open + JSON.stringify(S).replace(/</g, "\\u003c") + close;
    });
    await route.fulfill({ response: res, body });
  });
  await reopen(page, hash);
}

test.describe("details panel: what it shows", () => {
  test("at the top it describes the level you are looking at, with How to explore", async ({ page }) => {
    await openMap(page);
    const panel = panelOf(page);
    await expect(panel).toBeVisible();
    await expectView(page, "fraktul");
    await expect(topChip(page, "built")).toBeVisible();
    await expect(panel.getByText("System", { exact: true })).toBeVisible();
    await expect(panel).toContainText("An explorable map of a software system");
    await expect(panel.getByRole("heading", { name: "How to explore" })).toBeVisible();
    await expect(panel.getByText("a box to peek inside before you open it")).toBeVisible();
    // The build line names the commit it was built from.
    await expect(panel).toContainText(/Built \d{4}-\d\d-\d\d \d\d:\d\d UTC from fraktul [0-9a-f]{7} with fraktul/);
  });

  test("How to explore folds, stays folded after a reload, and shows only on the top level", async ({ page }) => {
    await openMap(page);
    const panel = panelOf(page);
    const hint = panel.getByText("a box to peek inside before you open it");
    await expect(hint).toBeVisible();
    await panel.getByText("How to explore").click();
    await expect(hint).toBeHidden();
    await expect(panel.locator("details")).not.toHaveAttribute("open");
    // The choice is saved when the details element's toggle event lands, a moment after the click.
    await expect.poll(() => page.evaluate(() => localStorage.getItem("fraktul-intro"))).toBe("0");
    await page.reload();
    await expect(panel.getByRole("heading", { name: "How to explore" })).toBeVisible();
    await expect(panel.getByText("a box to peek inside before you open it")).toBeHidden();
    await panel.getByText("How to explore").click();
    await expect(panel.getByText("a box to peek inside before you open it")).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("fraktul-intro"))).toBe("1");
    await page.reload();
    await expect(panel.getByText("a box to peek inside before you open it")).toBeVisible();
    // A level further down is about that level only.
    await clickBox(page, box(page, "Model file"));
    await expect(page).toHaveURL(/#model-file$/);
    await expectView(page, "Model file");
    await expect(panel.getByRole("heading", { name: "How to explore" })).toHaveCount(0);
  });

  test("a block's level lists its functions, code and the blocks drawn in it, each with a working link", async ({ page }) => {
    await openMap(page, "model-file");
    const panel = panelOf(page);
    await expectView(page, "Model file");
    await expect(panel).toContainText("One YAML file next to the code");
    for (const h of ["Functions", "Code", "Blocks in this diagram"]) await expect(panel.getByRole("heading", { level: 3, name: h })).toBeVisible();
    // A block in this diagram, with its status chip.
    const chained = panel.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Diagrams that chain" }) });
    await expect(chained.getByText("built", { exact: true })).toBeVisible();
    await chained.getByRole("button", { name: "Diagrams that chain" }).click();
    await expect(page).toHaveURL(/#chaining$/);
    await expectView(page, "Diagrams that chain");

    await reopen(page, "model-file");
    await panel.getByRole("button", { name: "src/lib/model.ts", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#${enc("file:fraktul:src/lib/model.ts")}$`));
    await expectView(page, "src/lib/model.ts");

    await reopen(page, "model-file");
    await panel.getByRole("button", { name: "src/lib/model.ts → loadModel()" }).click();
    await expect(page).toHaveURL(new RegExp(`#${enc("fn:fraktul:src/lib/model.ts#loadModel")}$`));
    await expectView(page, /^loadModel\(/);
  });

  test("a file's level: path, size, source link, and its functions and imports as links", async ({ page }) => {
    await openMap(page, enc("file:fraktul:src/lib/model.ts"));
    const panel = panelOf(page);
    await expectView(page, "src/lib/model.ts");
    await expect(topChip(page, "code")).toBeVisible();
    await expect(panel).toContainText(/fraktul · \d+ lines · \d+ functions/);
    for (const h of ["Functions", "Imports", "Imported by"]) await expect(panel.getByRole("heading", { level: 3, name: h })).toBeVisible();
    // A public repo has no lock note.
    await expect(panel).not.toContainText("private repo");

    await panel.getByRole("button", { name: "loadModel()", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#${enc("fn:fraktul:src/lib/model.ts#loadModel")}$`));
    await expect(topChip(page, "function")).toBeVisible();

    await reopen(page, enc("file:fraktul:src/lib/model.ts"));
    await panel.getByRole("button", { name: "src/lib/remote.ts", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#${enc("file:fraktul:src/lib/remote.ts")}$`));
    await expectView(page, "src/lib/remote.ts");

    await reopen(page, enc("file:fraktul:src/lib/model.ts"));
    await panel.getByRole("button", { name: "src/lib/check.ts", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#${enc("file:fraktul:src/lib/check.ts")}$`));
    await expectView(page, "src/lib/check.ts");
  });

  test("the source link opens the repo host in a new tab, without a handle back to the map", async ({ page, context }) => {
    // The test never leaves this machine: GitHub answers with a stub.
    await context.route("https://github.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>stub</title>" }));
    await openMap(page, enc("file:fraktul:src/lib/model.ts"));
    const src = panelOf(page).getByRole("link", { name: "Open on GitHub ↗" });
    await expect(src).toHaveAttribute("href", /^https:\/\/github\.com\/fraktul\/fraktul\/blob\/[0-9a-f]{40}\/src\/lib\/model\.ts$/);
    await expect(src).toHaveAttribute("target", "_blank");
    await expect(src).toHaveAttribute("rel", /\bnoopener\b/);
    const [popup] = await Promise.all([page.waitForEvent("popup"), src.click()]);
    await popup.waitForLoadState();
    expect(popup.url()).toMatch(/github\.com\/fraktul\/fraktul\/blob\/.*\/src\/lib\/model\.ts$/);
    expect(await popup.evaluate(() => window.opener)).toBeNull();
    // The map stays where it was.
    await expect(page).toHaveURL(new RegExp(`#${enc("file:fraktul:src/lib/model.ts")}$`));
  });

  test("a function's level: its file, calls and callers as links, and its source with every call clickable", async ({ page }) => {
    const LOAD = enc("fn:fraktul:src/lib/model.ts#loadModel");
    await openMap(page, LOAD);
    const panel = panelOf(page);
    await expectView(page, "loadModel(path = MODEL_PATH)");
    await expect(topChip(page, "function")).toBeVisible();
    await expect(panel).toContainText(/src\/lib\/model\.ts · lines \d+–\d+ · exported/);
    await expect(panel.getByRole("link", { name: "Open on GitHub ↗" })).toHaveAttribute("href", /src\/lib\/model\.ts#L\d+-L\d+$/);
    for (const h of ["Calls", "Called by", "Source"]) await expect(panel.getByRole("heading", { level: 3, name: h })).toBeVisible();
    await expect(panel.locator("pre")).toContainText("export function loadModel(");

    // A callee from the list.
    await panel.getByRole("button", { name: "gitTop()", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#${enc("fn:fraktul:src/lib/model.ts#gitTop")}$`));
    await expectView(page, /^gitTop\(/);
    // A caller from the list.
    await reopen(page, LOAD);
    await panel.getByRole("button", { name: "buildSite()", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#${enc("fn:fraktul:src/lib/build.ts#buildSite")}$`));
    await expectView(page, /^buildSite\(/);
    // A call inside the source.
    await reopen(page, LOAD);
    await panel.locator("pre").getByRole("button", { name: "gitTop" }).click();
    await expect(page).toHaveURL(new RegExp(`#${enc("fn:fraktul:src/lib/model.ts#gitTop")}$`));
    // The file it lives in.
    await reopen(page, LOAD);
    await panel.getByRole("button", { name: "src/lib/model.ts", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#${enc("file:fraktul:src/lib/model.ts")}$`));
    await expectView(page, "src/lib/model.ts");
  });

  test("a group of a big file's functions: what it is, its file, and its functions as links", async ({ page }) => {
    const PART = enc("part:fraktul:src/lib/build.ts#on-their-own");
    await openMap(page, PART);
    const panel = panelOf(page);
    await expectView(page, "On their own");
    await expect(topChip(page, "group")).toBeVisible();
    await expect(panel).toContainText("7 functions of build.ts.");
    await expect(panel.getByRole("heading", { level: 3, name: "Functions" })).toBeVisible();
    await expect(panel.getByRole("listitem")).toHaveCount(7);
    await panel.getByRole("button", { name: "fnLabel()", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#${enc("fn:fraktul:src/lib/build.ts#fnLabel")}$`));
    await expectView(page, /^fnLabel\(/);
    await reopen(page, PART);
    await panel.getByRole("button", { name: "build.ts", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#${enc("file:fraktul:src/lib/build.ts")}$`));
    await expectView(page, "src/lib/build.ts");
  });

  test("planned and proposed blocks say so in their chips, and a planned box is drawn as planned", async ({ page }) => {
    await openFixture(page, "model-file");
    const panel = panelOf(page);
    const chained = panel.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Diagrams that chain" }) });
    await expect(chained.getByText("planned", { exact: true })).toBeVisible();
    await expect(box(page, "Diagrams that chain")).toHaveClass(/\bis-planned\b/);
    await expect(box(page, "nodes: the blocks")).not.toHaveClass(/\bis-planned\b/);
    await chained.getByRole("button", { name: "Diagrams that chain" }).click();
    await expectView(page, "Diagrams that chain");
    await expect(topChip(page, "planned")).toBeVisible();
    await openFixture(page, "check");
    await expectView(page, "Check");
    await expect(topChip(page, "proposed")).toBeVisible();
  });

  test("a called function whose name has characters a pattern reads specially still leaves the source drawn", async ({ page }) => {
    // Names come from the code reader, in any language: an operator such as `operator()` or `a.b` must not break
    // the pattern that finds calls in the source (an unbalanced bracket once would have thrown and left no source).
    await openWith(page, (S) => { S.fns["fn:fraktul:src/lib/model.ts#gitTop"].name = "git.Top(["; }, enc("fn:fraktul:src/lib/model.ts#loadModel"));
    const pre = panelOf(page).locator("pre");
    await expect(pre).toContainText("export function loadModel(");
    // The renamed one matches nothing in the source, so it is no link; the other calls still are.
    await expect(pre.getByRole("button", { name: "gitTop" })).toHaveCount(0);
    expect(await pre.getByRole("button").count()).toBeGreaterThan(0);
  });

  test("a decision record opens in the panel, with its source, its text, and where it applies", async ({ page, context }) => {
    await context.route("https://github.com/**", (r) => r.fulfill({ contentType: "text/html", body: "stub" }));
    await openFixture(page, "check");
    const panel = panelOf(page);
    await expect(panel.getByRole("heading", { level: 3, name: "Decisions (ADRs)" })).toBeVisible();
    await panel.getByRole("button", { name: "0001 One model file" }).click();
    await expectSelected(page, "ADR 0001: One model file");
    await expect(topChip(page, "decision")).toBeVisible();
    await expect(panel).toContainText("docs/adr/0001-one-model-file.md");
    const src = panel.getByRole("link", { name: "Open on GitHub ↗" });
    await expect(src).toHaveAttribute("href", /docs\/adr\/0001-one-model-file\.md$/);
    await expect(src).toHaveAttribute("target", "_blank");
    await expect(src).toHaveAttribute("rel", /\bnoopener\b/);
    // Its Markdown, rendered: a heading, bold, code and a bullet that runs onto a second line.
    await expect(panel.getByRole("heading", { level: 4, name: "Context" })).toBeVisible();
    await expect(panel.locator("strong", { hasText: "one" })).toBeVisible();
    await expect(panel.locator("code", { hasText: "model.yaml" })).toBeVisible();
    await expect(panel.getByRole("listitem").filter({ hasText: "next to the code and reviewed with it" })).toBeVisible();
    // The ADR's own title line is not repeated in the body.
    await expect(panel).not.toContainText("1. One model file");
    await panel.getByRole("button", { name: "Back to Check" }).click();
    await expectView(page, "Check");
    await panel.getByRole("button", { name: "0001 One model file" }).click();
    await expect(panel.getByRole("heading", { level: 3, name: "Where it applies" })).toBeVisible();
    await panel.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page).toHaveURL(/#check$/);
    await expectView(page, "Check");
  });

  test("a private repo's source links carry a lock note; a missing anchor is marked and cannot be opened", async ({ page }) => {
    await openFixture(page, enc("file:fraktul:src/lib/model.ts"));
    const panel = panelOf(page);
    const src = panel.getByRole("link", { name: "Open on GitHub ↗" });
    await expect(src).toBeVisible();
    await expect(panel.getByRole("paragraph").filter({ has: page.getByRole("link", { name: "Open on GitHub ↗" }) })).toContainText("🔒 private repo: needs access");
    await openFixture(page, "check");
    const gone = panel.getByRole("listitem").filter({ hasText: "gone.ts" });
    await expect(gone).toContainText("(not on this machine)");
    await expect(gone.getByRole("button", { name: "gone.ts" })).toBeDisabled();
  });

  test("a file kept private and a function whose source is left out say so", async ({ page }) => {
    await openFixture(page, enc("file:fraktul:src/lib/remote.ts"));
    await expect(panelOf(page)).toContainText("Listed by name only (this folder is kept private).");
    await openFixture(page, enc("fn:fraktul:src/lib/model.ts#gitTop"));
    await expect(panelOf(page)).toContainText("Source is not included in this public copy of the fraktul.");
    await expect(panelOf(page).locator("pre")).toHaveCount(0);
  });

  test("a live block shows its facts, and its list items open what they name", async ({ page }) => {
    await openFixture(page, "build");
    const panel = panelOf(page);
    await expect(panel).toContainText("Facts read at build time");
    await expect(panel.getByRole("row", { name: "Files 30" })).toBeVisible();
    await expect(panel).toContainText("Counted from git.");
    await panel.getByRole("button", { name: "The model file" }).click();
    await expect(page).toHaveURL(/#model-file$/);
    await expectView(page, "Model file");
  });
});

test.describe("details panel: selecting a box", () => {
  test("clicking a plain box selects it: the box is highlighted, the address names it, the panel says what it is", async ({ page }) => {
    await openMap(page, "page");
    const peekBox = box(page, "Hover to peek");
    await clickBox(page, peekBox);
    await expect(peekBox).toHaveClass(/\bis-selected\b/);
    await expect(selectedBoxes(page)).toHaveCount(1);
    await expect(page).toHaveURL(/#page\/peek$/);
    await expectSelected(page, "peek");
    await expect(panelOf(page)).toContainText("A plain box: nothing is linked to it yet.");
    // Back to the level: the highlight and the box in the address go.
    await panelOf(page).getByRole("button", { name: "Back to The map page" }).click();
    await expectView(page, "The map page");
    await expect(selectedBoxes(page)).toHaveCount(0);
    await expect(page).toHaveURL(/#page$/);
  });

  test("selecting another box moves the highlight", async ({ page }) => {
    await openMap(page, "page");
    await clickBox(page, box(page, "Hover to peek"));
    await expect(box(page, "Hover to peek")).toHaveClass(/\bis-selected\b/);
    await clickBox(page, box(page, "Up and breadcrumbs"));
    await expect(box(page, "Up and breadcrumbs")).toHaveClass(/\bis-selected\b/);
    await expect(box(page, "Hover to peek")).not.toHaveClass(/\bis-selected\b/);
    await expect(selectedBoxes(page)).toHaveCount(1);
    await expect(page).toHaveURL(/#page\/crumbs$/);
    await expectSelected(page, "crumbs");
  });

  test("clicking empty canvas clears the selection", async ({ page }) => {
    await openMap(page, "page");
    await clickBox(page, box(page, "Hover to peek"));
    await expectSelected(page, "peek");
    const spot = await emptySpot(page);
    await page.mouse.move(spot.x, spot.y, { steps: 15 });
    await page.mouse.click(spot.x, spot.y);
    await expectView(page, "The map page");
    await expect(selectedBoxes(page)).toHaveCount(0);
    await expect(page).toHaveURL(/#page$/);
  });

  test("dragging the canvas to pan does not clear the selection", async ({ page }) => {
    await openMap(page, "page");
    await clickBox(page, box(page, "Hover to peek"));
    const spot = await emptySpot(page);
    await page.mouse.move(spot.x + 20, spot.y + 20, { steps: 10 });
    await page.mouse.down();
    await page.mouse.move(spot.x + 140, spot.y + 90, { steps: 12 });
    await page.mouse.up();
    await expectSelected(page, "peek");
    await expect(box(page, "Hover to peek")).toHaveClass(/\bis-selected\b/);
  });

  test("Escape clears the selection first, and only then goes up a level", async ({ page }) => {
    await openMap(page, "page");
    await clickBox(page, box(page, "Hover to peek"));
    await expectSelected(page, "peek");
    await page.keyboard.press("Escape");
    await expectView(page, "The map page");
    await expect(selectedBoxes(page)).toHaveCount(0);
    await expect(page).toHaveURL(/#page$/);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/#fraktul$/);
    await expectView(page, "fraktul");
  });

  test("a link that names a box selects it once its level is drawn, and so does changing the box in the address", async ({ page }) => {
    await openMap(page, "page/peek");
    await expect(box(page, "Hover to peek")).toHaveClass(/\bis-selected\b/);
    await expectSelected(page, "peek");
    await page.evaluate(() => { location.hash = "#page/crumbs"; });
    await expect(box(page, "Up and breadcrumbs")).toHaveClass(/\bis-selected\b/);
    await expect(selectedBoxes(page)).toHaveCount(1);
    await expectSelected(page, "crumbs");
    await page.evaluate(() => { location.hash = "#page"; });
    await expectView(page, "The map page");
    await expect(selectedBoxes(page)).toHaveCount(0);
  });

  test("a selected block shows where it appears, and Appears in and Back to go there", async ({ page }) => {
    // A block with a diagram opens on click, so a link is how a reader lands on one selected.
    await openMap(page, "fraktul/model_file");
    const panel = panelOf(page);
    await expect(box(page, "Model file")).toHaveClass(/\bis-selected\b/);
    await expectSelected(page, "Model file");
    await expect(topChip(page, "built")).toBeVisible();
    await expect(panel.getByRole("heading", { name: "How to explore" })).toHaveCount(0);
    await expect(panel.getByRole("heading", { level: 3, name: "Appears in" })).toBeVisible();
    await panel.getByRole("button", { name: "Back to fraktul" }).click();
    await expectView(page, "fraktul");
    await expect(selectedBoxes(page)).toHaveCount(0);
    await expect(page).toHaveURL(/#fraktul$/);

    await reopen(page, "model-file/chaining");
    await expectSelected(page, "Diagrams that chain");
    await panel.getByRole("listitem").filter({ hasText: "Model file" }).getByRole("button").click();
    await expect(page).toHaveURL(/#model-file$/);
    await expectView(page, "Model file");
  });

  test("on a function's level, clicking the function's own box selects it", async ({ page }) => {
    const LOAD = enc("fn:fraktul:src/lib/model.ts#loadModel");
    await openMap(page, LOAD);
    const me = box(page, "loadModel()");
    await clickBox(page, me);
    await expect(me).toHaveClass(/\bis-selected\b/);
    await expectSelected(page, "loadModel(path = MODEL_PATH)");
    await expect(page).toHaveURL(new RegExp(`#${enc("fn:fraktul:src/lib/model.ts#loadModel")}/me$`));
    await expect(panelOf(page).getByRole("button", { name: "Back to loadModel()" })).toBeVisible();
  });

  test("clicking a box for a file with no diagram of its own shows that file in the panel", async ({ page }) => {
    await openMap(page, "check");
    await clickBox(page, box(page, "Load the model"));
    await expectSelected(page, "scripts/check-model.ts");
    await expect(topChip(page, "code")).toBeVisible();
    await expect(page).toHaveURL(/#check(\/load)?$/);
    await panelOf(page).getByRole("button", { name: "src/lib/check.ts", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#${enc("file:fraktul:src/lib/check.ts")}$`));
    await expectView(page, "src/lib/check.ts");
  });

  test("the box for a file with no diagram is highlighted and named in the address when clicked", async ({ page }) => {
    await openMap(page, "check");
    const load = box(page, "Load the model");
    await clickBox(page, load);
    await expectSelected(page, "scripts/check-model.ts");
    await expect(load).toHaveClass(/\bis-selected\b/);
    await expect(page).toHaveURL(/#check\/load$/);
  });

  // Else the click would do nothing visible.
  test("with the panel hidden, clicking a box for a file with no diagram opens the panel on it", async ({ page }) => {
    await openMap(page, "check");
    await toggle(page).click();
    await expect(panelOf(page)).toBeHidden();
    await clickBox(page, box(page, "Load the model"));
    await expect(panelOf(page)).toBeVisible();
    await expectSelected(page, "scripts/check-model.ts");
  });
});

test.describe("details panel: hide and show", () => {
  test("the toggle hides and shows the panel, says so in aria-pressed and its title, and gives the diagram the room", async ({ page }) => {
    await openMap(page);
    const panel = panelOf(page), btn = toggle(page), canvas = page.getByTestId("fraktul-map-canvas");
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    // It names the panel it controls (ids are shortened in a build, so compare with the panel's own).
    await expect(btn).toHaveAttribute("aria-controls", (await panel.getAttribute("id"))!);
    await expect(btn).toHaveAttribute("title", "Hide the details panel (\\)");
    await expect(btn).toHaveAccessibleName("Details panel");
    const wide = (await canvas.boundingBox())!.width;
    await btn.click();
    await expect(panel).toBeHidden();
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    await expect(btn).toHaveAttribute("title", "Show the details panel (\\)");
    await expect.poll(async () => (await canvas.boundingBox())!.width).toBeGreaterThan(wide + 200);
    await btn.click();
    await expect(panel).toBeVisible();
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect(btn).toHaveAttribute("title", "Hide the details panel (\\)");
    await expect.poll(async () => Math.abs((await canvas.boundingBox())!.width - wide)).toBeLessThan(2);
  });

  test("the backslash key hides and shows the panel, but not while typing in search", async ({ page }) => {
    await openMap(page);
    const panel = panelOf(page), btn = toggle(page);
    await page.keyboard.press("\\");
    await expect(panel).toBeHidden();
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("\\");
    await expect(panel).toBeVisible();
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    const search = page.getByTestId("fraktul-map-search");
    await search.click();
    await page.keyboard.press("\\");
    await expect(search).toHaveValue("\\");
    await expect(panel).toBeVisible();
    await expect(btn).toHaveAttribute("aria-pressed", "true");
  });

  test("the panel's own ⟩ button hides it, and the toggle brings it back", async ({ page }) => {
    await openMap(page);
    const hide = hideInPanel(page);
    await expect(hide).toHaveAttribute("title", "Hide the details panel (\\)");
    await hide.click();
    await expect(panelOf(page)).toBeHidden();
    await expect(toggle(page)).toHaveAttribute("aria-pressed", "false");
    await toggle(page).click();
    await expect(panelOf(page)).toBeVisible();
    await expectView(page, "fraktul");
  });

  test("a hidden panel stays hidden after a reload, and a shown one stays shown", async ({ page }) => {
    await openMap(page);
    await toggle(page).click();
    await expect(panelOf(page)).toBeHidden();
    await page.reload();
    await expect(page.getByTestId("fraktul-map-canvas").locator("svg g.node").first()).toBeVisible();
    await expect(panelOf(page)).toBeHidden();
    await expect(toggle(page)).toHaveAttribute("aria-pressed", "false");
    await toggle(page).click();
    await page.reload();
    await expect(page.getByTestId("fraktul-map-canvas").locator("svg g.node").first()).toBeVisible();
    await expect(panelOf(page)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");
  });

  test("selecting a box while the panel is hidden opens the panel on it", async ({ page }) => {
    await openMap(page, "page");
    await page.keyboard.press("\\");
    await expect(panelOf(page)).toBeHidden();
    await clickBox(page, box(page, "Hover to peek"));
    await expect(panelOf(page)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");
    await expectSelected(page, "peek");
  });

  test("on a phone the panel sits under the diagram and cannot be hidden", async ({ browser }) => {
    const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    // As if it had been hidden on a wide screen before.
    await ctx.addInitScript(() => { try { localStorage.setItem("fraktul-panel", "0"); } catch { /* no storage */ } });
    const page = await ctx.newPage();
    await openMap(page);
    const panel = panelOf(page);
    await expect(panel).toBeVisible();
    await expect(toggle(page)).toBeHidden();
    await expect(hideInPanel(page)).toBeHidden();
    const p = (await panel.boundingBox())!, c = (await page.getByTestId("fraktul-map-canvas").boundingBox())!;
    expect(p.y).toBeGreaterThanOrEqual(c.y + c.height - 1);
    // The help speaks of taps, not clicks and hovers.
    await expect(panel.getByText("Tap", { exact: true })).toBeVisible();
    await expect(panel).not.toContainText("to peek inside");
    await ctx.close();
  });
});
