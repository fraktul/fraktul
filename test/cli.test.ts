import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

const fraktul = (...a: string[]) => spawnSync(process.execPath, ["bin/fraktul.ts", ...a], { encoding: "utf8" });

test("cli: a switch before the model path does not swallow the path", () => {
  // From the repo root there is no ./model.yaml, so the check only passes if it was given example/model.yaml.
  for (const a of [["check", "--strict", "example/model.yaml"], ["check", "example/model.yaml", "--strict"]]) {
    const r = fraktul(...a);
    assert.equal(r.status, 0, `${a.join(" ")}: ${r.stderr}`);
    assert.match(r.stdout, /All references resolve/);
  }
});

test("cli: an unknown command says so on stderr and exits 2; help exits 0", () => {
  const r = fraktul("nope");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown command "nope"/);
  const h = fraktul("--help");
  assert.equal(h.status, 0);
  assert.match(h.stdout, /fraktul check/);
});

// The example, built once for the tests below: the same folder `fraktul build` gives every user.
const dist = mkdtempSync(join(tmpdir(), "fraktul-dist-"));
const built = fraktul("build", "example/model.yaml", "--out", dist);

test("cli: fraktul build writes fraktul.json beside index.html", () => {
  assert.equal(built.status, 0, built.stderr);
  assert.ok(existsSync(join(dist, "index.html")));
  const map = JSON.parse(readFileSync(join(dist, "fraktul.json"), "utf8"));
  assert.equal(map.format, "fraktul-map");
  assert.equal(map.root, "fraktul");
  assert.ok(map.notes.length >= 4);
});

test("cli: query reads a built folder, its fraktul.json, or the model, and --json prints one JSON object", () => {
  const runs = [["--from", dist], ["--from", join(dist, "fraktul.json")], ["--model", "example/model.yaml"]].map((src) => fraktul("query", "check", "--json", ...src, "--limit", "3"));
  for (const r of runs) assert.equal(r.status, 0, r.stderr);
  const [fromDir, fromFile, fromModel] = runs.map((r) => JSON.parse(r.stdout));
  assert.equal(fromDir.count, 3);
  assert.equal(fromDir.hits[0].key, "node:check");
  assert.deepEqual(fromFile.hits, fromDir.hits);
  assert.deepEqual(fromModel.hits.map((h: { key: string }) => h.key), fromDir.hits.map((h: { key: string }) => h.key));
  const text = fraktul("query", "the", "check", "--from", dist, "--kind", "note");
  assert.match(text.stdout, /\[note\] fraktul reads only files git tracks/);
  assert.doesNotMatch(text.stdout, /\[block\]/);
});

test("cli: show prints one thing, exits 1 with suggestions on a miss, and 2 on wrong usage", () => {
  const fn = fraktul("show", "src/lib/check.ts#modelDepth", "--from", dist);
  assert.equal(fn.status, 0, fn.stderr);
  assert.match(fn.stdout, /^modelDepth\(/);
  assert.match(fn.stdout, /^\s+\d+ {2}export function modelDepth\(/m, "its source lines, numbered");
  const json = JSON.parse(fraktul("show", "tour:keep-it-true/2", "--from", dist, "--json").stdout);
  assert.deepEqual([json.type, json.step.n, json.link], ["step", 2, "?tour=keep-it-true&step=2"]);
  const miss = fraktul("show", "chek", "--from", dist, "--json");
  assert.equal(miss.status, 1);
  assert.equal(JSON.parse(miss.stdout).error, "not_found");
  for (const a of [["query", "x", "--from", dist, "--model", "example/model.yaml"], ["query", "--from", dist], ["query", "x", "--from", tmpdir()], ["query", "x", "--from", dist, "--kind", "planet"]]) {
    const r = fraktul(...a);
    assert.equal(r.status, 2, a.join(" "));
    assert.match(r.stderr, /Usage: fraktul query/);
  }
});

test("the package ships the documented example and agrees with the changelog, map and lockfile", () => {
  const version = readFileSync("CHANGELOG.md", "utf8").match(/^## (\S+)/m)![1];
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const map = JSON.parse(readFileSync(join(dist, "fraktul.json"), "utf8"));
  const pkg = join(dist, "package");
  const run = spawnSync(process.execPath, ["scripts/build-package.ts", relative(process.cwd(), pkg)], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const published = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
  for (const v of [map.fraktul, lock.version, lock.packages[""].version, published.version]) assert.equal(v, version);
  const example = "example/cheeseburger.yaml";
  assert.equal(readFileSync(join(pkg, example), "utf8"), readFileSync(example, "utf8"));
});
