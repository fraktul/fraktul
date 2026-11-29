import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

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
