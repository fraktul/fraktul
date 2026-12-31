import { expect, test } from "@playwright/test";
import { buildSite } from "../src/lib/build.ts";
import { loadModel } from "../src/lib/model.ts";
import { box, editMap, MAP, openMap, openWith } from "./map.ts";

test.use({ channel: "chromium" });

async function oldMap() {
  const model = loadModel();
  model.nodes.check.diagram = 'flowchart LR\n  done["Finish"] --> build\n  %% @expand build';
  delete model.nodes.check.outputs;
  model.tours = [{ id: "follow", title: "Follow", summary: "Follow", steps: [
    { id: "first", title: "First", text: "Finish", view: "check", focus: ["build/read"], expand: ["build"] },
    { id: "second", title: "Second", text: "Build", view: "build" },
  ] }];
  return buildSite(model);
}

test("an old link selects the handoff, only leaving opens its sibling, search uses the same trail", async ({ page }) => {
  const site = await oldMap();
  await openWith(page, (s) => Object.assign(s, site), "check/build");
  const edge = box(page, "To Build the map"), leave = page.getByTestId("fraktul-map-leave");
  await expect(edge).toHaveClass(/is-selected/);
  await expect(edge.locator(".drill-badge")).toHaveCount(0);
  await expect(leave).toBeVisible();
  await page.goto(`${MAP}#check/build__read`);
  await expect(edge).toHaveClass(/is-selected/);
  await edge.click();
  await expect(page).toHaveURL(/#check\/build$/);
  await leave.click();
  await expect(page.getByTestId("fraktul-map-crumb")).toHaveText(["fraktul", "Build the map"]);
  await openMap(page, "check");
  await page.getByTestId("fraktul-map-search").fill("Build the map");
  await page.getByTestId("fraktul-map-search-result").first().click();
  await expect(page.getByTestId("fraktul-map-crumb")).toHaveText(["fraktul", "Build the map"]);
});

test("a tour highlights an old handoff without a dive or expansion", async ({ page }) => {
  const site = await oldMap();
  await openWith(page, (s) => Object.assign(s, site), "check?tour=follow&step=1");
  await expect(box(page, "To Build the map")).toHaveClass(/is-focus/);
  await expect(page.getByTestId("fraktul-map-tour-dive")).toHaveCount(0);
  await page.getByTestId("fraktul-map-tour-next").click();
  await expect(page.getByTestId("fraktul-map-crumb")).toHaveText(["fraktul", "Build the map"]);
});

test("embedded goto uses the real parent from a level with a handoff", async ({ page }) => {
  const site = await oldMap();
  await editMap(page, (s) => Object.assign(s, site));
  await page.goto("/host/messages.html#check");
  const frame = page.frameLocator('[data-testid="frame"]');
  await expect(frame.getByLabel("To Build the map")).toBeVisible();
  await page.getByTestId("fields").fill(JSON.stringify({ key: "node:build" }));
  await page.getByTestId("send-goto").click();
  await expect(frame.getByTestId("fraktul-map-crumb")).toHaveText(["fraktul", "Build the map"]);
});

test("the 3D handoff has no enter prompt and the key names the flow shapes", async ({ page }) => {
  const site = await oldMap();
  await editMap(page, (s) => Object.assign(s, site));
  await page.goto(`${MAP}#check/build?view=3d`);
  const label = page.getByTestId("fraktul-map-space-label").filter({ hasText: "To Build the map" });
  await expect(label).toHaveCount(1);
  await expect(label).not.toContainText("enter");
  const key = page.getByTestId("fraktul-map-space-key");
  await expect(key).toContainText("Input or output");
  await expect(key).toContainText("Start or end");
  await page.getByTestId("fraktul-map-leave").click();
  await expect(page).toHaveURL(/#build\?view=3d$/);
});

test("planned dashes start on, switch in either legend and survive a reload", async ({ page }) => {
  await openWith(page, (s) => { s.nodes.build.status = "planned"; });
  const setting = page.getByRole("checkbox", { name: "Show what is planned" });
  const shape = box(page, "Build the map").locator("rect").first();
  await expect(setting).toBeChecked();
  await expect(shape).not.toHaveCSS("stroke-dasharray", "none");
  await setting.uncheck();
  await expect(shape).toHaveCSS("stroke-dasharray", "none");
  await page.reload();
  await expect(setting).not.toBeChecked();
  await expect(shape).toHaveCSS("stroke-dasharray", "none");
  await page.getByTestId("fraktul-map-3d").click();
  await expect(page.getByTestId("fraktul-map-space-key")).toContainText("Show what is planned");
  await setting.check();
  await page.getByTestId("fraktul-map-3d").click();
  await expect(shape).not.toHaveCSS("stroke-dasharray", "none");
  await box(page, "Build the map").click();
  await expect(setting).toHaveCount(0);
});

test("the key follows actual shapes at phone and desktop widths", async ({ page }) => {
  await openWith(page, (s) => {
    s.nodes.check.kind = "manual";
    s.nodes.page.kind = "decision";
    s.nodes.voice.kind = "doc";
    s.nodes.publish.kind = "step";
    for (const l of s.diagrams["node:fraktul"].lines) for (const t of l.tok) {
      if (t.id === "build" && t.shape) t.shape = '[/"Custom"/]';
    }
  });
  const key = page.getByTestId("fraktul-map-legend");
  for (const name of ["decision", "manual step", "document", "stored data", "input or output", "step with its own level"]) await expect(key).toContainText(name);
  await expect(key.getByText("start or end")).toHaveCount(0);
  await expect(box(page, "Custom").locator("polygon")).toHaveCount(1);
  await expect(box(page, "Check").locator("polygon")).toHaveCount(1);
  await expect(box(page, "Voice tours").locator("path").first()).toBeAttached();
  for (const width of [360, 375, 768, 859, 860, 861, 1440, 1920, 2560, 3840, 7680]) {
    await page.setViewportSize({ width, height: 800 });
    const toggle = page.getByTestId("fraktul-map-key-toggle");
    if (width <= 860) await toggle.click();
    await expect(key).toBeVisible();
    expect(await key.evaluate((e) => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= innerWidth)).toBe(true);
    if (width <= 860) await toggle.click();
  }
});

test("explicit starts, ends, inputs, outputs and leaf steps agree in both views", async ({ page }) => {
  await openWith(page, (s) => {
    for (const [id, kind] of Object.entries({ check: "start", build: "input", page: "step", voice: "output", publish: "end" })) {
      s.nodes[id].kind = kind;
      delete s.diagrams[`node:${id}`];
    }
  });
  const key = page.getByTestId("fraktul-map-legend");
  await expect(key.getByText("start or end")).toHaveCount(1);
  await expect(key.getByText("input or output")).toHaveCount(1);
  await expect(key).not.toContainText("step with its own level");
  for (const title of ["Build the map", "Voice tours"]) await expect(box(page, title).locator("polygon")).toHaveCount(1);
  await page.getByTestId("fraktul-map-3d").click();
  const space = page.getByTestId("fraktul-map-space-key");
  await expect(space.getByText("Start or end")).toHaveCount(1);
  await expect(space.getByText("Input or output")).toHaveCount(1);
  await expect(space).not.toContainText("Step with its own level");
});

test("a long chain folds into readable rows and keeps each arrow between its own two boxes", async ({ page }) => {
  const site = await buildSite(loadModel("example/cheeseburger.yaml"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWith(page, s => Object.assign(s, site), "light");
  const board = page.getByTestId("fraktul-map-board");
  for (const width of [1440, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => board.evaluate(b => {
      const boxes = [...b.querySelectorAll("g.node")];
      const text = b.querySelector<SVGTextElement>("g.node text")!;
      const size = parseFloat(getComputedStyle(text).fontSize) * text.getScreenCTM()!.a;
      const rows = new Set(boxes.map(g => Math.round(g.getBoundingClientRect().top + g.getBoundingClientRect().height / 2)));
      const byId = new Map(boxes.map(g => [g.getAttribute("data-id"), g.getBoundingClientRect()]));
      const edges = [...b.querySelectorAll("g.flowchart-link")];
      const connected = edges.every(g => {
        const [a, z] = g.getAttribute("data-ast")!.slice(2).split(">");
        const from = byId.get(a)!, to = byId.get(z)!;
        const path = g.querySelector<SVGPathElement>("path:not(.marker)")!;
        const p = path.getPointAtLength(0).matrixTransform(path.getScreenCTM()!);
        const tip = g.querySelector(".marker")!.getBoundingClientRect();
        return Math.abs(from.right - p.x) < 14 && Math.abs(to.left - tip.right) < 14 &&
          Math.abs(p.y - from.top - from.height/2) < 2 && Math.abs(tip.top + tip.height/2 - to.top - to.height/2) < 2;
      });
      return boxes.length === 11 && edges.length === 10 && (innerWidth < 600 ? rows.size > 1 :
        size >= 12 && rows.size > 1 && rows.size < boxes.length && connected);
    })).toBe(true);
  }
  const key = page.getByTestId("fraktul-map-legend");
  for (const [shape, path] of [["io", /l-5 12/], ["terminator", /a6 6/], ["step", /h18v12/]]) {
    await expect(key.locator(`[data-shape="${shape}"] path`)).toHaveAttribute("d", path);
  }
  await expect(key.getByText("data", { exact: true })).toBeHidden();
  await page.getByTestId("fraktul-map-back").click();
  await expect(key.locator('[data-shape="subprocess"] path')).toHaveAttribute("d", /v12M18 6v12/);
});

test("a readable straight flow uses the larger direction again after resizing", async ({ page }) => {
  const m = loadModel("example/cheeseburger.yaml");
  m.nodes.burger.diagram = "flowchart TD\na --> b --> c";
  delete m.nodes.burger.inputs;
  delete m.nodes.burger.outputs;
  delete m.nodes.burger.sequence;
  const site = await buildSite(m);
  await page.setViewportSize({ width: 360, height: 900 });
  await openWith(page, s => Object.assign(s, site));
  const direction = () => page.getByTestId("fraktul-map-board").evaluate(b => {
    const svg = b.querySelector("svg")!;
    const size = svg.viewBox.baseVal;
    const text = svg.querySelector<SVGTextElement>("g.node text")!;
    return { wide: size.width > size.height, px: Math.round(parseFloat(getComputedStyle(text).fontSize) * text.getScreenCTM()!.a) };
  });
  await expect.poll(direction).toEqual({ wide: false, px: 18 });
  await page.setViewportSize({ width: 1600, height: 360 });
  await expect.poll(direction).toEqual({ wide: true, px: 18 });
});

test("3D gets straight positions and paths even when the flat chain folds", async ({ page }) => {
  const site = await buildSite(loadModel("example/cheeseburger.yaml"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWith(page, s => Object.assign(s, site), "light");
  const folded = () => page.getByTestId("fraktul-map-board").evaluate(board => {
    const rows = new Set([...board.querySelectorAll("g.node")].map(g => {
      const r = g.getBoundingClientRect();
      return Math.round(r.y + r.height / 2);
    }));
    return rows.size > 1 && rows.size < 11;
  });
  await expect.poll(folded).toBe(true);
  await page.evaluate(() => {
    const space = (window as any).Fraktul3D, build = space.build;
    space.build = (scene: any, options: any) => {
      (window as any).chain = scene;
      build(scene, options);
    };
  });
  const toggle = page.getByTestId("fraktul-map-3d");
  await toggle.click();
  await expect.poll(() => page.evaluate(() => {
    const scene = (window as any).chain;
    if (!scene || scene.items.length !== 11 || scene.edges.length !== 10) return false;
    const points = scene.edges.flatMap((edge: any) => edge.pts);
    return ["x", "y"].some((axis, i) => {
      const coords = [...scene.items.map((item: any) => item[axis]), ...points.map((p: number[]) => p[i])];
      return Math.max(...coords) - Math.min(...coords) < 2;
    });
  })).toBe(true);
  await toggle.click();
  await expect.poll(folded).toBe(true);
});
