import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PLACEHOLDER, release, type Run } from "../scripts/release.ts";

const SHA = "a".repeat(40);

/** A fake git, gh and npm. `npm` is the versions on npm, updated as the fake publishes. */
function world(opts: { npm: string[] | null; tagged?: boolean; ci?: string; trusted?: boolean; deprecated?: boolean }) {
  let npm = opts.npm;
  const calls: string[] = [];
  const pkgDir = mkdtempSync(join(tmpdir(), "fraktul-release-test-"));
  mkdirSync(join(pkgDir, "package"));
  writeFileSync(join(pkgDir, "package", "package.json"), JSON.stringify({ name: "fraktul", version: "0.1.0" }));
  let published = "";
  const run: Run = (cmd, args, o = {}) => {
    const line = `${cmd} ${args.join(" ")}`;
    calls.push(o.interactive ? `[you] ${line}` : line);
    if (line === "git remote get-url --push origin") return "https://github.com/fraktul/fraktul.git";
    if (line === "git rev-parse origin/main") return SHA;
    if (line === `git show ${SHA}:package.json`) return JSON.stringify({ version: "0.1.0" });
    if (line.startsWith("git ls-remote")) return opts.tagged ? `${SHA}\trefs/tags/v0.1.0` : "";
    if (line.includes("--workflow ci.yml")) return JSON.stringify([{ status: "completed", conclusion: opts.ci ?? "success", url: "https://ci" }]);
    if (line.includes("--workflow release.yml")) {
      npm = [...(npm ?? []), "0.1.0"];
      return JSON.stringify([{ status: "completed", conclusion: "success", url: "https://r", headSha: SHA }]);
    }
    if (line === "npm --version") return "11.20.0";
    if (line === "npm whoami") return "someone";
    if (line.startsWith("npm publish")) {
      published = JSON.parse(readFileSync(join(o.cwd!, "package.json"), "utf8")).version;
      npm = [published];
    }
    if (line === "npm trust list fraktul") return opts.trusted ? "github fraktul/fraktul release.yml" : "";
    if (line.startsWith("npm view")) return opts.deprecated ? "Use 0.1.0" : "";
    return "";
  };
  const deps = { run, published: async () => npm, pause: async () => {}, log: () => {}, buildAt: () => pkgDir };
  return { calls, deps, published: () => published };
}

test("release: the first release publishes a placeholder, trusts the workflow, tags, waits, then deprecates the placeholder", async () => {
  const w = world({ npm: null });
  await release([], w.deps);
  assert.equal(w.published(), PLACEHOLDER);
  const order = ["[you] npm publish --access public --tag placeholder", "[you] npm trust github fraktul", `git push origin ${SHA}:refs/tags/v0.1.0`, "--workflow release.yml", `[you] npm deprecate fraktul@${PLACEHOLDER}`];
  const at = order.map((o) => w.calls.findIndex((c) => c.includes(o)));
  assert.ok(at.every((i, n) => i >= 0 && (n === 0 || i > at[n - 1])), w.calls.join("\n"));
});

test("release: a later release only pushes the tag and waits", async () => {
  const w = world({ npm: [PLACEHOLDER, "0.0.9"], deprecated: true });
  await release([], w.deps);
  assert.ok(w.calls.includes(`git push origin ${SHA}:refs/tags/v0.1.0`));
  assert.ok(!w.calls.some((c) => c.startsWith("[you]")), w.calls.join("\n"));
});

test("release: a rerun after the placeholder went out trusts the workflow if it isn't yet, and doesn't push a tag twice", async () => {
  const w = world({ npm: [PLACEHOLDER], tagged: true });
  await release([], w.deps);
  assert.ok(!w.calls.some((c) => c.includes("npm publish")));
  assert.ok(w.calls.some((c) => c.startsWith("[you] npm trust github")));
  assert.ok(!w.calls.some((c) => c.startsWith("git push")));
  const t = world({ npm: [PLACEHOLDER], trusted: true });
  await release([], t.deps);
  assert.ok(!t.calls.some((c) => c.startsWith("[you] npm trust")));
});

test("release: refuses when CI did not pass, when the version is on npm, and changes nothing on a dry run", async () => {
  await assert.rejects(release([], world({ npm: null, ci: "failure" }).deps), /CI on origin\/main .* has not passed/);
  await assert.rejects(release([], world({ npm: ["0.1.0"] }).deps), /already on npm/);
  const d = world({ npm: null });
  await release(["--dry-run"], d.deps);
  assert.ok(!d.calls.some((c) => c.startsWith("[you]") || c.startsWith("git push")), d.calls.join("\n"));
});
