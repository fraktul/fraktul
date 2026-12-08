// A repo that is a folder of a bigger git checkout (a monorepo's apps/api): its files, the check and its source links.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { stringify } from "yaml";
import { buildSite } from "../src/lib/build.ts";
import { checkModel } from "../src/lib/check.ts";
import { filesOf, loadModel, repoRoot } from "../src/lib/model.ts";
import { folderInCheckout } from "../src/lib/remote.ts";

const FN = "/** Says hi. */\nexport function hello() {\n  return 1;\n}\n";

/** A monorepo with an app at the top level, one a folder down and one three folders down, and a model beside it. */
function monorepo(repos: Record<string, Record<string, unknown>>, anchors: Record<string, string[]>): { model: string; mono: string } {
  const base = mkdtempSync(join(tmpdir(), "fraktul-mono-"));
  const mono = join(base, "mono");
  const files: Record<string, string> = {
    "README.md": "# Mono\n",
    "src/top.ts": FN,
    "apps/api/src/orders.ts": FN,
    "apps/api/docs/a note é.md": "# Note\n",
    "apps/web/deep/nested/src/view.ts": FN,
    // A folder whose name starts like another's: apps/api-old must never be read as part of apps/api.
    "apps/api-old/src/orders.ts": FN,
  };
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(mono, p)), { recursive: true });
    writeFileSync(join(mono, p), text);
  }
  execFileSync("git", ["init", "-q"], { cwd: mono });
  execFileSync("git", ["add", "-A"], { cwd: mono });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "init"], { cwd: mono });
  execFileSync("git", ["remote", "add", "origin", "git@github.com:acme/mono.git"], { cwd: mono });
  const map = join(base, "map");
  mkdirSync(map);
  writeFileSync(join(map, "model.yaml"), stringify({
    version: 1, root: "sys", project_root: ".", repos,
    nodes: {
      sys: { title: "System", diagram: `flowchart LR\n${Object.keys(anchors).map((k) => `  ${k}["${k}"]`).join("\n")}` },
      ...Object.fromEntries(Object.entries(anchors).map(([k, a]) => [k, { title: k, anchors: { files: a } }])),
    },
    tours: [],
  }));
  return { model: join(map, "model.yaml"), mono };
}

test("subfolder repo: its files are the ones below it, named from its folder, at any depth and however the path is written", () => {
  const { model } = monorepo({
    sub_top: { path: "../mono" },
    sub_api: { path: "../mono/apps/api" },
    sub_dot: { path: "./../mono/apps/api/" },
    sub_deep: { path: "../mono/apps/web/deep/nested" },
  }, {});
  const m = loadModel(model);
  assert.deepEqual(filesOf(m, "sub_api").sort(), ["docs/a note é.md", "src/orders.ts"]);
  assert.deepEqual(filesOf(m, "sub_dot").sort(), ["docs/a note é.md", "src/orders.ts"]);
  assert.deepEqual(filesOf(m, "sub_deep"), ["src/view.ts"]);
  assert.ok(filesOf(m, "sub_top").includes("apps/api/src/orders.ts") && filesOf(m, "sub_top").includes("README.md"));
  assert.equal(folderInCheckout(repoRoot(m, "sub_top")!), "");
  assert.equal(folderInCheckout(repoRoot(m, "sub_api")!), "apps/api/");
  assert.equal(folderInCheckout(repoRoot(m, "sub_dot")!), "apps/api/");
  assert.equal(folderInCheckout(repoRoot(m, "sub_deep")!), "apps/web/deep/nested/");
});

test("subfolder repo: a symlink to the folder reads the same files and the same place in the checkout", () => {
  const { model, mono } = monorepo({ sub_link: { path: "../link" } }, {});
  symlinkSync(join(mono, "apps", "api"), join(dirname(model), "..", "link"));
  const m = loadModel(model);
  assert.deepEqual(filesOf(m, "sub_link").sort(), ["docs/a note é.md", "src/orders.ts"]);
  assert.equal(folderInCheckout(repoRoot(m, "sub_link")!), "apps/api/");
});

test("subfolder repo: the check passes, and source links name the folder, from origin or from the model", async () => {
  const { model } = monorepo({
    lnk_top: { path: "../mono" },
    lnk_api: { path: "../mono/apps/api" },
    lnk_deep: { path: "../mono/apps/web/deep/nested/", github: "acme/mono" },
  }, {
    top: ["lnk_top:src/top.ts"],
    api: ["lnk_api:src/orders.ts", "lnk_api:docs/a note é.md"],
    deep: ["lnk_deep:src/view.ts"],
  });
  const m = loadModel(model);
  const { errors } = checkModel(m);
  assert.deepEqual(errors, []);
  const site = await buildSite(m);
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: join(dirname(model), "..", "mono"), encoding: "utf8" }).trim();
  const at = `https://github.com/acme/mono/blob/${head}/`;
  assert.equal(site.files["file:lnk_top:src/top.ts"].url, `${at}src/top.ts`);
  assert.equal(site.files["file:lnk_api:src/orders.ts"].url, `${at}apps/api/src/orders.ts`);
  assert.equal(site.files["file:lnk_api:docs/a note é.md"].url, `${at}apps/api/docs/a%20note%20%C3%A9.md`);
  assert.equal(site.files["file:lnk_deep:src/view.ts"].url, `${at}apps/web/deep/nested/src/view.ts`);
  assert.equal(site.fns["fn:lnk_api:src/orders.ts#hello"].url, `${at}apps/api/src/orders.ts#L2-L4`);
  assert.ok(site.files["file:lnk_api:src/orders.ts"].exists && site.fns["fn:lnk_api:src/orders.ts#hello"]);
});

test("subfolder repo: decision records link from the top of the checkout, inside the repo's folder or not, however it is reached", async () => {
  const { mono } = monorepo({}, {});
  const adr = (p: string, n: string) => { mkdirSync(join(mono, p), { recursive: true }); writeFileSync(join(mono, p, `${n}-x.md`), `# ${Number(n)}. X\n\n- Status: accepted\n`); };
  adr("apps/api/docs/adr", "0001");
  adr("docs/adr", "0002");
  execFileSync("git", ["add", "-A"], { cwd: mono });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "adrs"], { cwd: mono });
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: mono, encoding: "utf8" }).trim();
  const at = `https://github.com/acme/mono/blob/${head}/`;
  // The model sits in the monorepo, so the project root is the monorepo's top.
  const urls = async (name: string, adrs_dir: string, path: string, env?: string) => {
    const dir = join(mono, `map-${name}`);
    mkdirSync(dir);
    writeFileSync(join(dir, "model.yaml"), stringify({ version: 1, root: "sys", project_root: "..", adrs_dir, default_repo: "api", repos: { api: { path } }, nodes: { sys: { title: "S" } }, tours: [] }));
    if (env) process.env.FRAKTUL_REPO_API = env;
    try { return (await buildSite(loadModel(join(dir, "model.yaml")))).live.adrs.map((a) => a.url); } finally { delete process.env.FRAKTUL_REPO_API; }
  };
  assert.deepEqual(await urls("in", "apps/api/docs/adr", "apps/api"), [`${at}apps/api/docs/adr/0001-x.md`], "ADRs inside the repo's folder");
  assert.deepEqual(await urls("top", "docs/adr", "apps/api"), [`${at}docs/adr/0002-x.md`], "ADRs at the top, the repo a folder down");
  const link = join(dirname(mono), "mono-link");
  symlinkSync(mono, link);
  assert.deepEqual(await urls("link", "docs/adr", ".", link), [`${at}docs/adr/0002-x.md`], "the repo reached through a symlink");
  assert.deepEqual(await urls("env", "docs/adr", ".", realpathSync(mono)), [`${at}docs/adr/0002-x.md`], "the repo's real path in FRAKTUL_REPO_");
});
