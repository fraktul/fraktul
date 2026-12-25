#!/usr/bin/env node
// fraktul: an explorable map of a software system, drawn from one model file and the code itself.
//
//   fraktul init   [model] [--force] [--no-skill] a starter model from the project's folders, and the agent skill
//   fraktul check  [model] [--strict] [--json]   every anchor, diagram box and tour step must exist
//   fraktul dev    [model] [--port 8080]         live fraktul, rebuilt when anything in the model's folder changes
//   fraktul build  [model] [--out dir]           a static folder for any host (index.html, vendor/, voice/, recordings/)
//   fraktul artifact [model] [--out dir]         the page without <html>/<head>, for a claude.ai Artifact
//   fraktul voice  [model] [--tour id] [--voice name] [--setup]   speak the tours' narration (local, Kokoro on MLX)
//   fraktul import-recording <file.json> [model] a walkthrough saved from the fraktul's recorder → recordings/
//   fraktul query  <words...> [--model path | --from dir] [--kind block,tour,...] [--limit 10] [--json]   find things on the map
//   fraktul show   <target> [--model path | --from dir] [--json]   everything the map knows about a block, file, function, tour, note or requirement
//   fraktul traces <file|folder|jaeger-url>... [--model path] [--lookback 1h] [--limit 200] [--mermaid]   → traces.json
//   fraktul example shop [--force]               put the demo shop's map into a checkout of the OpenTelemetry Demo
//   fraktul skill  [--dir path]                  install the fraktul agent skill, so an AI assistant can write the fraktul
//
// [model] defaults to ./model.yaml, then ./docs/arch/model.yaml.  --from reads a built map's fraktul.json instead.
// --version prints the version.
// Installed from npm: `npx fraktul check`, or `fraktul` from a package.json script. Docs: https://fraktul.dev/docs

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const FRAKTUL = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [first, ...rest] = process.argv.slice(2);
// `fraktul --help` and `fraktul help` print the commands; `--version` and `-v` the version.
const cmd = first === "--help" || first === "-h" || first === "help" ? undefined : first === "-v" ? "--version" : first;
// Only these flags take a value; any other flag is a switch, so `check --strict path/model.yaml` keeps its path.
const VALUED = new Set(["port", "out", "dir", "model", "tour", "voice", "lookback", "limit", "from", "kind"]);
const flags = new Map<string, string | true>();
const args: string[] = [];
for (let i = 0; i < rest.length; i++) {
  const a = rest[i];
  if (!a.startsWith("--")) { args.push(a); continue; }
  const eq = a.indexOf("=");
  const name = a.slice(2, eq < 0 ? undefined : eq);
  if (eq >= 0) flags.set(name, a.slice(eq + 1));
  else if (VALUED.has(name) && rest[i + 1] !== undefined && !rest[i + 1].startsWith("--")) flags.set(name, rest[++i]);
  else flags.set(name, true);
}
/** The flags as given, for a script that reads them itself; the positional words are left out. */
const flagArgs = () => [...flags].flatMap(([k, v]) => (v === true ? [`--${k}`] : [`--${k}`, v]));

function modelPath(arg?: string): string {
  const c = arg ? [arg] : ["model.yaml", "docs/arch/model.yaml"];
  for (const p of c) if (existsSync(p)) return resolve(p);
  console.error(`No model file: ${c.join(" or ")}. Pass its path: fraktul ${cmd} ${["query", "show", "traces"].includes(cmd!) ? "--model " : ""}path/to/model.yaml`);
  process.exit(2);
}
/** Bascik's CLI: found the way Node finds packages, so it works from a checkout and from an installed package. */
function bascikBin(): string | null {
  try {
    let dir = dirname(createRequire(import.meta.url).resolve("@bascik/bascik"));
    while (dir !== dirname(dir) && !existsSync(join(dir, "bin", "bascik.js"))) dir = dirname(dir);
    return existsSync(join(dir, "bin", "bascik.js")) ? join(dir, "bin", "bascik.js") : null;
  } catch { return null; }
}
function ensureDeps() {
  // A fresh checkout installs its own dependencies once; an installed package already has them.
  if (!bascikBin() && existsSync(join(FRAKTUL, "package-lock.json"))) {
    console.log("fraktul: installing its dependencies (npm ci)…");
    const r = spawnSync("npm", ["ci", "--no-audit", "--no-fund"], { cwd: FRAKTUL, stdio: "inherit" });
    if (r.status) process.exit(r.status);
  }
}
/** .ts in a checkout, .js in the published package. */
const EXT = import.meta.url.endsWith(".js") ? ".js" : ".ts";
// Bascik builds only inside its project, so pages are built in fraktul's own folder (which must be writable). The voice
// engine, big and slow to install, lives in a per-user cache instead, where an upgrade of fraktul leaves it.
const CACHE = process.env.FRAKTUL_CACHE ?? join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "fraktul");
const outFor = (model: string) => join(FRAKTUL, ".out", process.env.FRAKTUL_SITE ? "site" : createHash("sha1").update(model).digest("hex").slice(0, 10));
function bascik(model: string, bArgs: string[]) {
  ensureDeps();
  const bin = bascikBin();
  if (!bin) { console.error("fraktul: cannot find @bascik/bascik. Run npm install."); process.exit(1); }
  return spawnSync(process.execPath, [bin, ...bArgs], { cwd: FRAKTUL, stdio: "inherit", env: { ...process.env, FRAKTUL_MODEL: model, FRAKTUL_OUT: outFor(model) } });
}
function build(model: string, out: string) {
  const r = bascik(model, ["--build"]);
  if (r.status) process.exit(r.status);
  rmSync(out, { recursive: true, force: true });
  cpSync(outFor(model), out, { recursive: true });
  console.log(`fraktul: built ${join(out, "index.html")}`);
}

switch (cmd) {
  case "--version": {
    console.log(JSON.parse(readFileSync(join(FRAKTUL, "package.json"), "utf8")).version);
    break;
  }
  case "init": {
    const target = resolve(args[0] ?? "docs/arch/model.yaml");
    if (existsSync(target) && !flags.has("force")) { console.error(`fraktul: ${relative(process.cwd(), target)} already exists. Pass --force to replace it.`); process.exit(2); }
    const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    let top: string;
    try { top = git("rev-parse", "--show-toplevel"); } catch { console.error("fraktul: this folder is not in a git repository. fraktul reads only files git tracks: run `git init` and commit first."); process.exit(2); }
    const { starterModel } = await import(`../src/lib/init${EXT}`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, starterModel(basename(top), git("-C", top, "ls-files").split("\n").filter(Boolean)));
    // The agent skill comes along (unless --no-skill), so an AI assistant can do the writing.
    if (!flags.has("no-skill")) for (const dir of [".claude/skills", ".agents/skills"]) cpSync(join(FRAKTUL, "skills", "fraktul"), join(top, dir, "fraktul"), { recursive: true });
    const shown = relative(process.cwd(), target);
    const arg = ["model.yaml", join("docs", "arch", "model.yaml")].includes(shown) ? "" : ` ${shown}`;
    console.log(`fraktul: wrote ${shown}\n\n  Replace the TODOs and draw the arrows, then:\n    fraktul check${arg}   every file it names must exist\n    fraktul dev${arg}     open the fraktul\n\n  The model file: https://fraktul.dev/docs/model${flags.has("no-skill") ? "" : `\n  Or let an AI assistant write it: the fraktul skill is in .claude/skills and .agents/skills. Ask: "Map this system with fraktul."`}`);
    break;
  }
  case "check": {
    const model = modelPath(args[0]);
    const r = spawnSync(process.execPath, [join(FRAKTUL, "scripts", `check-model${EXT}`), ...flagArgs()], { stdio: "inherit", env: { ...process.env, FRAKTUL_MODEL: model } });
    process.exit(r.status ?? 1);
  }
  case "dev": {
    const model = modelPath(args[0]);
    const port = String(flags.get("port") ?? "8080");
    process.exit(bascik(model, ["--port", port, "--no-pin"]).status ?? 1);
  }
  case "build": {
    const model = modelPath(args[0]);
    build(model, resolve(String(flags.get("out") ?? "fraktul-dist")));
    break;
  }
  case "artifact": {
    const model = modelPath(args[0]);
    const out = resolve(String(flags.get("out") ?? "fraktul-dist"));
    build(model, out);
    const page = readFileSync(join(out, "index.html"), "utf8");
    const head = (page.match(/<head[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? "").replace(/<meta charset[^>]*>/i, "").replace(/<meta name="viewport"[^>]*>/i, "");
    let body = page.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? "";
    // A map too big to carry its data inside the page loads fraktul-data.js; an Artifact has nothing beside it, so the
    // file goes inside (it escapes every <, so it cannot end the tag early).
    const { DATA_FILE, DATA_FILE_TAG } = await import(`../src/lib/pagedata${EXT}`);
    if (DATA_FILE_TAG.test(body)) {
      const data = readFileSync(join(out, DATA_FILE), "utf8");
      body = body.replace(DATA_FILE_TAG, () => `<script>${data}</script>`);
    }
    // An Artifact runs its page alone, so Mermaid goes inside it (a fraktul on a host loads it from vendor/ after painting).
    const mermaidJs = readFileSync(join(out, "vendor", "mermaid.min.js"), "utf8").replace(/<\/script/gi, "<\\/script");
    writeFileSync(join(out, "artifact.html"), `${head}\n<script>${mermaidJs}</script>\n${body}\n`);
    console.log(`fraktul: ${join(out, "artifact.html")} (Mermaid inlined); publish voice/ and recordings/ beside it`);
    break;
  }
  case "voice": {
    const model = modelPath(args[0]);
    // A checkout keeps its engine in voice/.venv; an installed fraktul keeps it in the cache, where upgrades leave it.
    const venv = existsSync(join(FRAKTUL, "voice", ".venv")) ? join(FRAKTUL, "voice", ".venv") : join(CACHE, "voice-venv");
    const py = join(venv, "bin", "python");
    if (flags.has("setup") || !existsSync(py)) {
      console.log("fraktul voice: setting up the local voice engine (uv venv + mlx-audio + Kokoro, first time only)…");
      const steps: [string, string[]][] = [
        ["uv", ["venv", "-q", "-p", "3.13", venv]],
        ["uv", ["pip", "install", "-q", "-p", py, "-r", join(FRAKTUL, "voice", "requirements.txt")]],
      ];
      for (const [c, a] of steps) {
        const r = spawnSync(c, a, { stdio: "inherit" });
        if ((r.error as { code?: string } | undefined)?.code === "ENOENT") { console.error("fraktul voice needs uv (https://docs.astral.sh/uv/) and an Apple silicon Mac."); process.exit(1); }
        if (r.error || r.status !== 0) process.exit(r.status || 1);
      }
    }
    const r = spawnSync(process.execPath, [join(FRAKTUL, "scripts", `voice${EXT}`), ...flagArgs()], { stdio: "inherit", env: { ...process.env, FRAKTUL_MODEL: model, FRAKTUL_PY: py } });
    process.exit(r.status ?? 1);
  }
  case "query":
  case "show": {
    // The map as data: read from a built map's fraktul.json (--from, which needs no repos), or worked out from the
    // model here, through the same function the build uses, so both give the same answers.
    const usage = cmd === "query"
      ? "Usage: fraktul query <words...> [--model path | --from dir] [--kind block,file,function,note,tour,step,requirement] [--limit 10] [--json]"
      : "Usage: fraktul show <target> [--model path | --from dir] [--json]   (a key from fraktul query, a block id, tour:<id>/<n>, note:<id>, a requirement id, path or path#function)";
    const fail = (msg: string) => { console.error(`${msg}\n${usage}`); process.exit(2); };
    if (!args.length) fail(`fraktul ${cmd}: say what to look for.`);
    if (flags.has("from") && flags.has("model")) fail(`fraktul ${cmd}: give --from or --model, not both.`);
    const q = await import(`../src/lib/query${EXT}`);
    let map;
    if (flags.has("from")) {
      const from = resolve(String(flags.get("from")));
      const file = existsSync(join(from, "fraktul.json")) ? join(from, "fraktul.json") : from;
      try { map = JSON.parse(readFileSync(file, "utf8")); } catch { fail(`fraktul ${cmd}: no fraktul.json at ${from}. Build the map first: fraktul build.`); }
      if (map.format !== "fraktul-map" || ![1, 2].includes(map.version)) fail(`fraktul ${cmd}: ${file} is not a fraktul map this fraktul can read.`);
    } else {
      const { loadModel } = await import(`../src/lib/model${EXT}`);
      const { buildSite } = await import(`../src/lib/build${EXT}`);
      const { mapJson } = await import(`../src/lib/mapjson${EXT}`);
      const model = loadModel(modelPath(flags.has("model") ? String(flags.get("model")) : undefined));
      map = mapJson(await buildSite(model), model);
    }
    if (cmd === "query") {
      const kinds = flags.has("kind") ? String(flags.get("kind")).split(",").map((k) => k.trim()).filter(Boolean) : undefined;
      const bad = kinds?.filter((k) => !q.HIT_TYPES.includes(k));
      if (bad?.length) fail(`fraktul query: unknown --kind ${bad.join(", ")}.`);
      const limit = Math.min(50, Math.max(1, Number(flags.get("limit") ?? 10) || 10));
      const r = q.query(map, args.join(" "), { kinds, limit });
      console.log(flags.has("json") ? JSON.stringify(r) : q.formatQuery(r));
      break;
    }
    const r = q.show(map, args.join(" "));
    console.log(flags.has("json") ? JSON.stringify(r) : q.formatShow(r));
    process.exit("error" in r ? 1 : 0);
  }
  case "traces": {
    // Traces in (OTLP JSON files, a folder of them, or a Jaeger address), a small summary out: services and the calls
    // between them. The check and the fraktul compare it with what the model draws.
    const { fetchJaeger, observedMermaid, readSpans, summarize } = await import(`../src/lib/traces${EXT}`);
    if (!args.length) { console.error("Usage: fraktul traces <otlp.json | folder | http://jaeger:16686>... [--model path] [--lookback 1h] [--limit 200] [--mermaid]"); process.exit(2); }
    const spans = [];
    for (const src of args) {
      if (/^https?:\/\//.test(src)) spans.push(...await fetchJaeger(src, { lookback: flags.get("lookback") as string | undefined, limit: flags.has("limit") ? Number(flags.get("limit")) : undefined }));
      else if (existsSync(src)) spans.push(...readSpans(src));
      else { console.error(`fraktul traces: no such file or folder: ${src}`); process.exit(2); }
    }
    if (!spans.length) { console.error("fraktul traces: no spans found. Expected OTLP JSON (the Collector's file exporter) or Jaeger's API JSON."); process.exit(1); }
    const observed = summarize(spans, args.join(", "));
    if (flags.has("mermaid")) { console.log(observedMermaid(observed)); break; }
    const model = flags.has("model") ? modelPath(String(flags.get("model"))) : modelPath();
    const out = join(dirname(model), "traces.json");
    writeFileSync(out, JSON.stringify(observed, null, 2) + "\n");
    const real = Object.values(observed.services).filter((s: any) => !s.external).length;
    console.log(`fraktul: ${relative(process.cwd(), out)}: ${real} services, ${observed.edges.length} calls between them, from ${observed.traces.toLocaleString("en")} traces (${observed.spans.toLocaleString("en")} spans)\n\n  Give each block its service name (service: <name>), then:\n    fraktul check   lists calls the traces show that no diagram draws`);
    break;
  }
  case "example": {
    // The demo shop's map (example/shop), written into a checkout of the OpenTelemetry Demo so anyone can run it.
    if (args[0] !== "shop") { console.error("Usage: fraktul example shop   (run it inside a checkout of github.com/open-telemetry/opentelemetry-demo)"); process.exit(2); }
    if (!existsSync(join("src", "checkout")) || !existsSync(join("src", "frontend"))) { console.error("fraktul example shop: this does not look like the OpenTelemetry Demo (no src/checkout and src/frontend here).\n  git clone --depth 1 --branch 2.1.3 https://github.com/open-telemetry/opentelemetry-demo.git && cd opentelemetry-demo"); process.exit(2); }
    const dir = join("docs", "arch");
    if (existsSync(join(dir, "model.yaml")) && !flags.has("force")) { console.error(`fraktul: ${join(dir, "model.yaml")} already exists. Pass --force to replace it.`); process.exit(2); }
    mkdirSync(dir, { recursive: true });
    // In fraktul's own repo the demo sits in .demo/ and the fraktul links home to fraktul.dev; here the repo is this folder.
    const model = readFileSync(join(FRAKTUL, "example", "shop", "model.yaml"), "utf8").replace('path: ".demo/opentelemetry-demo"', 'path: "."').replace(/^home: .*\n/m, "");
    writeFileSync(join(dir, "model.yaml"), model);
    cpSync(join(FRAKTUL, "example", "shop", "traces.json"), join(dir, "traces.json"));
    console.log(`fraktul: wrote ${join(dir, "model.yaml")} and ${join(dir, "traces.json")}\n\n    fraktul check   the fraktul against the code and the traces\n    fraktul dev     open the fraktul\n\n  About this fraktul: https://fraktul.dev/demo`);
    break;
  }
  case "skill": {
    // The agent skill ships with fraktul; this copies it where coding assistants look for skills.
    const from = join(FRAKTUL, "skills", "fraktul");
    const base = resolve(String(flags.get("dir") ?? "."));
    for (const dir of [".claude/skills", ".agents/skills"]) {
      rmSync(join(base, dir, "fraktul"), { recursive: true, force: true });
      cpSync(from, join(base, dir, "fraktul"), { recursive: true });
      console.log(`fraktul: ${join(relative(process.cwd(), base) || ".", dir, "fraktul")}`);
    }
    console.log(`\n  Ask your assistant: "Map this system with fraktul." It reads the code, writes ${join("docs", "arch", "model.yaml")},\n  and runs fraktul check until every reference resolves.`);
    break;
  }
  case "import-recording": {
    const file = args[0];
    if (!file || !existsSync(file)) { console.error("Usage: fraktul import-recording <walkthrough.json> [model]"); process.exit(2); }
    const model = modelPath(args[1]);
    const rec = JSON.parse(readFileSync(file, "utf8"));
    const dir = join(dirname(model), "recordings");
    mkdirSync(dir, { recursive: true });
    const id = String(rec.id).replace(/[^a-z0-9-]/gi, "-");
    const ext = rec.mime?.includes("mp4") ? "m4a" : "webm";
    writeFileSync(join(dir, `${id}.${ext}`), Buffer.from(rec.audio, "base64"));
    delete rec.audio;
    rec.file = `${id}.${ext}`;
    writeFileSync(join(dir, `${id}.json`), JSON.stringify(rec, null, 2) + "\n");
    console.log(`fraktul: saved ${join(dir, `${id}.json`)} and ${rec.file}. Rebuild the fraktul to include it.`);
    break;
  }
  default:
    if (cmd) console.error(`fraktul: unknown command "${cmd}"\n`);
    (cmd ? console.error : console.log)(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 19).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
    process.exit(cmd ? 2 : 0);
}
