// npm run release [-- --dry-run]
// Releases the version in origin/main's package.json: checks CI passed on that commit, pushes the tag v<version>,
// waits for release.yml to publish it and for npm to serve it. Bump the version in a pull request first (RELEASING.md).
//
// The first release does npm's setup too. npm lets only a package that exists trust a workflow, so when fraktul is not
// on npm yet this publishes a placeholder from origin/main by hand (npm asks you to log in), trusts release.yml, and
// once CI has published the real version, deprecates the placeholder. Running it again after a failure picks up where
// it stopped: each step looks first at whether it is already done.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const REPO = "fraktul/fraktul";
const NAME = "fraktul";
const ROOT = join(import.meta.dirname, "..");
/** Lower than any real version, and on a dist-tag of its own, so nothing installs it by accident. */
export const PLACEHOLDER = "0.0.0-placeholder";
/** `npm trust` needs this npm or later. */
const NPM_TRUST = [11, 15];

export type Run = (cmd: string, args: string[], opts?: { cwd?: string; interactive?: boolean }) => string;
export type Deps = {
  run?: Run;
  /** The versions of fraktul on npm, or null when the package does not exist. */
  published?: () => Promise<string[] | null>;
  pause?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (msg: string) => void;
  /** Builds the package from a commit into a temporary folder and returns that folder. */
  buildAt?: (sha: string) => string;
};

const run: Run = (cmd, args, opts = {}) => {
  if (opts.interactive) {
    // npm login, publish and trust ask for the password and the one-time code (or open the browser) in the terminal.
    const r = spawnSync(cmd, args, { cwd: opts.cwd ?? ROOT, stdio: "inherit" });
    if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed (exit ${r.status}).`);
    return "";
  }
  return execFileSync(cmd, args, { cwd: opts.cwd ?? ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
};

async function published(): Promise<string[] | null> {
  const r = await fetch(`https://registry.npmjs.org/${NAME}`, { signal: AbortSignal.timeout(30_000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`The npm registry answered ${r.status} for ${NAME}.`);
  return Object.keys(((await r.json()) as { versions?: object }).versions ?? {});
}

function buildAt(sha: string): string {
  const dir = mkdtempSync(join(tmpdir(), "fraktul-release-"));
  run("git", ["worktree", "add", "--detach", dir, sha]);
  run("npm", ["ci", "--no-audit", "--no-fund"], { cwd: dir });
  run(process.execPath, ["--no-warnings", "scripts/build-package.ts"], { cwd: dir });
  return dir;
}

const channel = (version: string) => (version.includes("-") ? version.split("-")[1].split(".")[0] : "latest");

export async function release(args: string[], deps: Deps = {}) {
  const { run: sh = run, published: onNpm = published, pause = sleep, now = Date.now, log = console.log, buildAt: build = buildAt } = deps;
  const dry = args.includes("--dry-run");
  for (const a of args) if (a !== "--dry-run") throw new Error(`Unknown option ${a}. Usage: npm run release [-- --dry-run]`);

  const origin = sh("git", ["remote", "get-url", "--push", "origin"]);
  if (!/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)fraktul\/fraktul(?:\.git)?$/.test(origin))
    throw new Error(`origin must be ${REPO}, not ${origin}.`);
  sh("git", ["fetch", "--quiet", "--no-tags", "origin", "refs/heads/main:refs/remotes/origin/main"]);
  const sha = sh("git", ["rev-parse", "origin/main"]);
  const version = JSON.parse(sh("git", ["show", `${sha}:package.json`])).version as string;
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?$/.test(version)) throw new Error(`"${version}" in package.json is not a version.`);
  const tag = `v${version}`;

  const versions = await onNpm();
  const first = versions === null;
  if (versions?.includes(version)) throw new Error(`${NAME}@${version} is already on npm. Bump "version" in package.json in a pull request, merge it, then run this again.`);
  const onlyPlaceholder = versions?.length === 1 && versions[0] === PLACEHOLDER;
  const tagged = sh("git", ["ls-remote", "--tags", "origin", `refs/tags/${tag}`]);

  // CI on main is what the release stands on; release.yml runs the tests again before it publishes.
  const ci = JSON.parse(sh("gh", ["run", "list", "--repo", REPO, "--workflow", "ci.yml", "--commit", sha, "--json", "status,conclusion,url", "--limit", "5"])) as { status: string; conclusion: string; url: string }[];
  if (!ci.some((r) => r.conclusion === "success")) {
    const last = ci[0];
    throw new Error(last ? `CI on origin/main (${sha.slice(0, 7)}) has not passed: ${last.status === "completed" ? last.conclusion : last.status}, ${last.url}` : `CI has not run on origin/main (${sha.slice(0, 7)}).`);
  }

  log(`${dry ? "Would release" : "Releasing"} ${NAME} ${version} from origin/main (${sha.slice(0, 7)}), dist-tag ${channel(version)}.`);
  const steps = [
    ...(first ? [`publish ${NAME}@${PLACEHOLDER} by hand (dist-tag placeholder), so npm can trust the release workflow`] : []),
    ...(first || onlyPlaceholder ? ["trust .github/workflows/release.yml to publish, unless it already does (no npm token)"] : []),
    tagged ? `${tag} is already on origin: wait for its release run` : `push ${tag}; release.yml tests, builds and publishes it with provenance`,
    `wait for ${NAME}@${version} on npm`,
    ...(first || onlyPlaceholder ? [`deprecate ${PLACEHOLDER} and remove its dist-tag`] : []),
  ];
  steps.forEach((s, i) => log(`  ${i + 1}. ${s}`));
  if (dry) return;

  // The setup is done when CI can publish: the package exists and trusts release.yml. A rerun after a failed first
  // release finds the placeholder on npm and does only what is missing.
  const setup = first || onlyPlaceholder;
  if (setup) {
    const v = sh("npm", ["--version"]).split(".").map(Number);
    if (v[0] < NPM_TRUST[0] || (v[0] === NPM_TRUST[0] && v[1] < NPM_TRUST[1]))
      throw new Error(`The first release needs npm ${NPM_TRUST.join(".")} or later for \`npm trust\`; this is npm ${v.join(".")}. Run: npm install -g npm@latest`);
    try {
      log(`Logged in to npm as ${sh("npm", ["whoami"])}.`);
    } catch {
      log("Log in to npm (the account that will own the package, with two-factor auth on):");
      sh("npm", ["login"], { interactive: true });
    }
  }
  if (first) {
    const dir = build(sha);
    try {
      const pkg = join(dir, "package");
      const manifest = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
      writeFileSync(join(pkg, "package.json"), JSON.stringify({ ...manifest, version: PLACEHOLDER }, null, 2) + "\n");
      log(`Publishing ${NAME}@${PLACEHOLDER}. npm may ask for a one-time code.`);
      sh("npm", ["publish", "--access", "public", "--tag", "placeholder"], { cwd: pkg, interactive: true });
    } finally {
      sh("git", ["worktree", "remove", "--force", dir]);
      rmSync(dir, { recursive: true, force: true });
    }
  }
  if (setup && (first || !sh("npm", ["trust", "list", NAME]).includes("release.yml"))) {
    log("Trusting release.yml to publish. npm may ask for a one-time code.");
    sh("npm", ["trust", "github", NAME, "--repo", REPO, "--file", "release.yml", "--allow-publish", "--yes"], { interactive: true });
  }

  const pushedAt = now();
  if (!tagged) {
    sh("git", ["push", "origin", `${sha}:refs/tags/${tag}`]);
    log(`Pushed ${tag}.`);
  }

  async function waitFor(ready: () => Promise<boolean> | boolean, ms: number, what: string) {
    const until = pushedAt + ms;
    while (!(await ready())) {
      if (now() >= until) throw new Error(`Gave up waiting for ${what}. Look at https://github.com/${REPO}/actions/workflows/release.yml, then run this again.`);
      await pause(10_000);
    }
  }
  log(`Waiting for release.yml to publish ${tag}...`);
  await waitFor(() => {
    const runs = JSON.parse(sh("gh", ["run", "list", "--repo", REPO, "--workflow", "release.yml", "--branch", tag, "--json", "status,conclusion,url,headSha", "--limit", "5"])) as { status: string; conclusion: string; url: string; headSha: string }[];
    const r = runs.find((x) => x.headSha === sha);
    if (!r || r.status !== "completed") return false;
    if (r.conclusion !== "success") throw new Error(`The release run for ${tag} ended ${r.conclusion}: ${r.url}. Fix it, rerun the job, then run this again.`);
    return true;
  }, 30 * 60_000, `the ${tag} release run`);
  await waitFor(async () => (await onNpm())?.includes(version) ?? false, 35 * 60_000, `${NAME}@${version} on npm`);

  // Once, after the first real version is out. npm view prints nothing for a version that is not deprecated.
  if ((await onNpm())?.includes(PLACEHOLDER) && !sh("npm", ["view", `${NAME}@${PLACEHOLDER}`, "deprecated"])) {
    sh("npm", ["deprecate", `${NAME}@${PLACEHOLDER}`, `Placeholder for npm's setup. Use ${version} or later.`], { interactive: true });
    try {
      sh("npm", ["dist-tag", "rm", NAME, "placeholder"]);
    } catch {
      // Already removed on an earlier run.
    }
    // npm points latest at the first version published, the placeholder, until a stable version replaces it.
    if (channel(version) !== "latest") log(`latest still names ${PLACEHOLDER}: \`npm install ${NAME}\` gets it until a stable version is out.`);
  }
  log(`${NAME}@${version} is on npm: https://www.npmjs.com/package/${NAME}/v/${version}`);
}

if (import.meta.main) {
  release(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  });
}
