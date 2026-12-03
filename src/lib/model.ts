// A fraktul model (a YAML file in the project it describes): its types, where each repo lives, and how anchors are
// written. Paths in the model are relative to the project root: `project_root` (relative to the model file), else the
// git checkout that holds the model.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { originOf, parseRemote, type HostKind, type Remote } from "./remote.ts";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const here = dirname(fileURLToPath(import.meta.url));
/** The fraktul checkout itself. */
export const FRAKTUL = resolve(here, "../..");
/** The model to build: FRAKTUL_MODEL (set by bin/fraktul.ts), else the example in this repo. */
export const MODEL_PATH = resolve(process.env.FRAKTUL_MODEL ?? join(FRAKTUL, "example/model.yaml"));

export type Status = "built" | "prototype" | "planned" | "external" | "proposed";
/**
 * What a block is. The four that name a level of the picture, from 30,000 feet down: `system` (the whole thing, or one
 * of several systems), `service` (something deployed and running), `feature` (something the product does, inside or
 * across services), then files and functions, which fraktul reads from the code. `district` is an older word for
 * system; the rest say what kind of thing a box stands for.
 */
export type Kind = "system" | "district" | "service" | "feature" | "component" | "module" | "data" | "person" | "repo" | "doc" | "step";
export const KINDS: Kind[] = ["system", "district", "service", "feature", "component", "module", "data", "person", "repo", "doc", "step"];

export type Anchors = {
  repo?: string;
  files?: string[];
  functions?: string[];
  data?: string[];
  docs?: string[];
  adrs?: string[];
};

/** What a note on a block is: something the code will not tell a reader. */
export type NoteKind = "gotcha" | "decision" | "question" | "todo" | "scope";
/** In the order the map shows them. */
export const NOTE_KINDS: NoteKind[] = ["gotcha", "decision", "question", "todo", "scope"];
/** `anchors` are files or functions, written like a block's anchors (`path`, `repo:path`, `path#fn`). */
export type Note = { kind: NoteKind; text: string; anchors?: string[]; id?: string };

export type ModelNode = {
  title: string;
  kind?: Kind;
  status?: Status;
  summary?: string;
  detail?: string;
  diagram?: string;
  live?: string[];
  /** The name (or names) this block goes by in traces: OpenTelemetry's `service.name`. See src/lib/traces.ts. */
  service?: string | string[];
  anchors?: Anchors;
  facts?: Record<string, string | number>;
  notes?: Note[];
};

export type TourStep = {
  id?: string;
  view: string;
  focus?: string[];
  expand?: string[];
  title: string;
  text: string;
  next?: string;
  branches?: { label: string; to: string }[];
  /** Spoken narration (fraktul voice): says more than `text`; `[[box, other]]` moves the highlight as it speaks. */
  say?: string;
};

/** `section` groups tours under a heading in the map's list of tours. */
export type Tour = { id: string; title: string; summary: string; section?: string; steps: TourStep[]; voice?: Voice };
export type RepoConf = {
  path: string;
  /** Shorthand for `remote: https://github.com/<owner/repo>`. */
  github?: string;
  /** Where the repo lives on the web (clone or web URL, any host). Default: the checkout's `origin`. */
  remote?: string;
  /** Host type for a self-hosted server whose name does not say it. */
  remote_kind?: HostKind;
  /** The remote needs access most readers may not have: the map marks its links with a lock. */
  remote_private?: boolean;
  title?: string;
  include?: string[];
  private?: boolean;
};
export type Voice = { engine?: "kokoro"; model?: string; voice?: string; speed?: number; say_as?: Record<string, string> };
export type Model = {
  version: number;
  root: string;
  title?: string;
  brand?: string;
  /** Where the logo in the map's top bar goes (a URL); default: the top of the map. */
  home?: string;
  /** Relative to the model file; default: the git checkout that holds the model. */
  project_root?: string;
  /** Repo key for anchors that name no repo; default: the repo whose path is ".". */
  default_repo?: string;
  /** Folder of Markdown ADRs (NNNN-title.md with a "- Status:" line), relative to the project root. */
  adrs_dir?: string;
  /** A module (relative to the model file) whose default export returns live fact blocks: see src/lib/live.ts. */
  live_module?: string;
  /** The summary `fraktul traces` wrote, relative to the model file. Default: traces.json beside the model, if any. */
  traces?: string;
  voice?: Voice;
  /** Requirements the check enforces: drill-down depth per top-level block ("*" for the rest), tours. */
  expect?: { depth?: Record<string, number>; tours?: number };
  /** Set by loadModel. */
  file: string;
  dir: string;
  project: string;
  repos: Record<string, RepoConf>;
  coverage?: { repo: string; include: string[]; exclude?: string[] }[];
  nodes: Record<string, ModelNode>;
  tours: Tour[];
  /** More model files to read, as patterns relative to the model's folder (`parts/*.yaml`). */
  include?: string[];
  /** Set by loadModel: the included files that were read, relative to the model's folder. */
  included: string[];
  /** Set by loadModel: what was wrong with the included files. The check reports them; nothing else stops on them. */
  loadErrors: string[];
  /** Set by loadModel: the file each block and tour comes from, relative to the model's folder. */
  sources: { nodes: Record<string, string>; tours: Record<string, string> };
};

export function loadModel(path = MODEL_PATH): Model {
  const m = parse(readFileSync(path, "utf8")) as Model;
  m.file = resolve(path);
  m.dir = dirname(m.file);
  m.project = m.project_root ? resolve(m.dir, m.project_root) : gitTop(m.dir) ?? m.dir;
  m.nodes ??= {};
  m.tours ??= [];
  readIncluded(m);
  m.default_repo ??= Object.entries(m.repos ?? {}).find(([, r]) => r.path === ".")?.[0] ?? "main";
  for (const t of m.tours) t.steps.forEach((s, i) => { if (!s.id) { s.id = `${t.id}-${i + 1}`; positional.add(s); } });
  return m;
}

/** What an included file may hold: the parts that merge cleanly. Everything else belongs to the main file alone. */
const PART_KEYS = ["nodes", "tours", "repos", "coverage"];

/**
 * Merges the files `include:` names into the model. Several people (or agents) can each write one file without
 * touching the others. A broken part never throws: `fraktul dev` keeps drawing while someone is half-way through a
 * file, and the check reports what is wrong.
 */
function readIncluded(m: Model) {
  const rel = (abs: string) => relative(m.dir, abs).split(sep).join("/");
  const main = rel(m.file);
  m.included = [];
  m.loadErrors = [];
  m.sources = { nodes: Object.fromEntries(Object.keys(m.nodes).map((id) => [id, main])), tours: Object.fromEntries(m.tours.map((t) => [t.id, main])) };
  const repoSource: Record<string, string> = Object.fromEntries(Object.keys(m.repos ?? {}).map((k) => [k, main]));
  // Included files live below the model, which is also why `fraktul dev` reloads on them: it watches that folder.
  const patterns = [m.include ?? []].flat().map(String).filter((p) => {
    const ok = !/^[/~]/.test(p) && !p.split("/").includes("..");
    if (!ok) m.loadErrors.push(`include: ${p} must name files below the model's folder`);
    return ok;
  });
  const found = new Set<string>();
  for (const p of patterns) {
    if (!/[*?]/.test(p)) {
      if (existsSync(join(m.dir, p)) && statSync(join(m.dir, p)).isFile()) found.add(p.replace(/^\.\//, ""));
      else m.loadErrors.push(`include: ${p} does not exist`);
      continue;
    }
    // Walk only the folder the pattern starts with: a model at the top of a big repo need not read the whole tree.
    const top = p.split("/").findIndex((s) => /[*?]/.test(s));
    const from = join(m.dir, ...p.split("/").slice(0, top));
    if (!existsSync(from)) continue;
    for (const f of walk(m.dir, from, 0, 12)) { const r = f.split(sep).join("/"); if (/\.ya?ml$/.test(r) && matches(r, [p])) found.add(r); }
  }
  found.delete(main);
  for (const file of [...found].sort()) {
    let part: Record<string, unknown> | null;
    try { part = parse(readFileSync(join(m.dir, file), "utf8")); } catch (e) { m.loadErrors.push(`${file}: ${(e as Error).message.split("\n")[0]}`); continue; }
    m.included.push(file);
    // A file someone has just created is still empty: nothing to merge yet.
    if (part === null || part === undefined) continue;
    if (typeof part !== "object" || Array.isArray(part)) { m.loadErrors.push(`${file}: an included file must be a mapping of nodes, tours, repos and coverage`); continue; }
    for (const k of Object.keys(part)) if (!PART_KEYS.includes(k)) m.loadErrors.push(`${file}: only nodes, tours, repos and coverage may be in an included file (found "${k}")`);
    // A part is checked for shape before anything in it merges: a half-typed entry (`half:` with nothing under it, a
    // tour with no steps yet) is what an agent leaves mid-edit, and the check, the build and `fraktul dev` read the
    // merged model as if it were whole.
    // The first definition is kept, so a second file can never quietly change a block someone else wrote. Lookups use
    // Object.hasOwn: an id such as `constructor` would otherwise find Object's own member and pass for an earlier one.
    const nodes = mapping(part.nodes, `${file}: nodes must be a mapping of block ids`, m.loadErrors);
    for (const [id, n] of Object.entries(nodes)) {
      if (!isMapping(n)) m.loadErrors.push(`${file}: node "${id}" is not a mapping (title, summary, ...), so it is left out`);
      else if (Object.hasOwn(m.sources.nodes, id)) m.loadErrors.push(`node "${id}" is defined in both ${m.sources.nodes[id]} and ${file}`);
      else { m.nodes[id] = n as ModelNode; m.sources.nodes[id] = file; }
    }
    list(part.tours, `${file}: tours must be a list`, m.loadErrors).forEach((t: Tour, i) => {
      const bad = tourShape(t, i);
      if (bad) m.loadErrors.push(`${file}: ${bad}`);
      else if (Object.hasOwn(m.sources.tours, t.id)) m.loadErrors.push(`tour "${t.id}" is defined in both ${m.sources.tours[t.id]} and ${file}`);
      else { m.tours.push(t); m.sources.tours[t.id] = file; }
    });
    for (const [k, r] of Object.entries(mapping(part.repos, `${file}: repos must be a mapping of repo keys`, m.loadErrors))) {
      if (!isMapping(r)) m.loadErrors.push(`${file}: repo "${k}" is not a mapping (path, ...), so it is left out`);
      else if (Object.hasOwn(repoSource, k)) m.loadErrors.push(`repo "${k}" is defined in both ${repoSource[k]} and ${file}`);
      else { (m.repos ??= {})[k] = r as RepoConf; repoSource[k] = file; }
    }
    const coverage = list(part.coverage, `${file}: coverage must be a list`, m.loadErrors).filter((c, i) => {
      if (!isMapping(c)) m.loadErrors.push(`${file}: coverage entry ${i + 1} is not a mapping (repo, include), so it is left out`);
      return isMapping(c);
    });
    if (coverage.length) m.coverage = [...(m.coverage ?? []), ...(coverage as NonNullable<Model["coverage"]>)];
  }
}

const isMapping = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
/** A part's mapping, or {} with an error when it is something else. Left out (or empty) is fine. */
function mapping(x: unknown, error: string, errors: string[]): Record<string, unknown> {
  if (x === undefined || x === null) return {};
  if (isMapping(x)) return x;
  errors.push(error);
  return {};
}
/** A part's list, or [] with an error when it is something else. */
function list(x: unknown, error: string, errors: string[]): any[] {
  if (x === undefined || x === null) return [];
  if (Array.isArray(x)) return x;
  errors.push(error);
  return [];
}
/** Why a tour from a part cannot be merged yet, or null. loadModel walks every step, so each must be a mapping. */
function tourShape(t: unknown, i: number): string | null {
  if (!isMapping(t)) return `tour ${i + 1} is not a mapping (id, title, steps), so it is left out`;
  const name = t.id === undefined ? `tour ${i + 1}` : `tour "${String(t.id)}"`;
  if (!Array.isArray(t.steps)) return `${name} has no steps list yet, so it is left out`;
  const s = t.steps.findIndex((x) => !isMapping(x));
  return s < 0 ? null : `${name} step ${s + 1} is not a mapping (view, title, text), so the tour is left out`;
}
/** Steps whose id the model left out, so it was made from the step's position. */
export const positional = new WeakSet<TourStep>();

/** Tour and step ids name folders and files under .fraktul/voice/, so they must be plain names: no `/`, no `..`. */
export const PLAIN_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** Tour and step ids that cannot name a file, and tour ids used twice. */
export function tourIdErrors(m: Model): string[] {
  const errors: string[] = [], seen = new Set<string>();
  const rule = "use only letters, digits, - and _, starting with a letter or digit";
  for (const t of m.tours) {
    if (!PLAIN_ID.test(String(t.id))) errors.push(`tour "${t.id}": a tour id must ${rule}`);
    if (seen.has(t.id)) errors.push(`tour id ${t.id} used twice`);
    seen.add(t.id);
    for (const s of t.steps) if (!positional.has(s) && !PLAIN_ID.test(String(s.id))) errors.push(`tour ${t.id} step "${s.id}": a step id must ${rule}`);
  }
  return errors;
}

function gitTop(dir: string): string | null {
  try { return execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; }
}

/** Absolute folder of a repo, or null when it is not checked out on this machine (CI usually has only the project). */
export function repoRoot(m: Model, repo: string): string | null {
  const conf = m.repos[repo];
  if (!conf) return null;
  const p = conf.path.startsWith("~/") ? join(homedir(), conf.path.slice(2)) : resolve(m.project, conf.path);
  const env = process.env[`FRAKTUL_REPO_${repo.replace(/\W/g, "_").toUpperCase()}`];
  const root = env ?? p;
  return existsSync(root) ? root : null;
}

/** A file anchor: `path`, `repo:path`, with an optional `#function`. */
export type Ref = { repo: string; path: string; fn?: string };
export function parseRef(s: string, defaultRepo: string): Ref {
  const [lhs, fn] = s.split("#");
  const m = lhs.match(/^([a-z][\w-]*):(.+)$/);
  return { repo: m ? m[1] : defaultRepo, path: m ? m[2] : lhs, ...(fn ? { fn } : {}) };
}
export const fileKey = (r: Ref) => `file:${r.repo}:${r.path}`;
export const fnKey = (r: Ref) => `fn:${r.repo}:${r.path}#${r.fn}`;

// Paths are read from the repo's top folder, so a leading `/` changes nothing, and a trailing `/` names a folder, so it
// means every file below it (a file path never ends in `/`, so the pattern would otherwise match nothing).
function normGlob(g: string): string {
  const t = g.endsWith("/") ? `${g}**` : g;
  return t.replace(/^\/+/, "");
}
// `*` and `?` stay inside one folder, `**/` is any number of folders or none, and a `**` anywhere else is anything at
// all, so `dir/**` is every file below `dir`. A pattern without `/` is a top-level name. Brackets are literal: there are
// no `[...]` classes.
function globRe(g: string): RegExp {
  const s = normGlob(g).replace(/\*\*\/|\*\*|\*|\?|[.+^${}()|[\]\\]/g, (t) => t === "**/" ? "(?:.*/)?" : t === "**" ? ".*" : t === "*" ? "[^/]*" : t === "?" ? "[^/]" : `\\${t}`);
  return new RegExp(`^${s}$`);
}
export const matches = (path: string, globs: string[]) => globs.some((g) => globRe(g).test(path));

const tracked = new Map<string, string[]>();
/**
 * Files the explorer may read in a repo: git-tracked files only (so gitignored, licensed or sensitive data never enters
 * the site), narrowed by the repo's `include` globs. A folder that is not a git repo is read only through `include`.
 */
export function filesOf(m: Model, repo: string): string[] {
  if (tracked.has(repo)) return tracked.get(repo)!;
  const root = repoRoot(m, repo);
  let files: string[] = [];
  if (root) {
    try {
      files = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter(Boolean);
      const top = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: root, encoding: "utf8" }).trim();
      // Through a symlink (or macOS's /var), `root` and git's own path differ in spelling: compare the real paths.
      const sub = relative(realpathSync(top), realpathSync(root));
      if (sub) files = files.filter((f) => f.startsWith(`${sub}/`)).map((f) => f.slice(sub.length + 1));
    } catch {
      // Not a git repo: list only the folders the include globs name, never the rest.
      files = includeTops(m.repos[repo].include ?? []).flatMap((t) => (existsSync(join(root, t)) && statSync(join(root, t)).isDirectory() ? walk(root, join(root, t)) : existsSync(join(root, t)) ? [t] : []));
    }
    const inc = m.repos[repo].include;
    if (inc) files = files.filter((f) => matches(f, inc));
  }
  tracked.set(repo, files);
  return files;
}

/** The first folder (or file) each include pattern names, which is all a folder that is not a git repo shows. */
function includeTops(inc: string[]): string[] {
  return [...new Set(inc.map((g) => normGlob(g).split("/")[0]).filter((t) => t && !/[*?]/.test(t)))];
}

/** Why filesOf found no file in a checked-out repo, so the check can say it once instead of blaming every pattern. */
export function whyNoFiles(m: Model, repo: string): string {
  const root = repoRoot(m, repo);
  if (!root) return "not on this machine";
  const inc = m.repos[repo].include;
  if (gitTop(root)) return inc ? "its include matches no file git tracks" : "git tracks no file in it";
  if (!inc?.length) return "not a git repo, and it has no include";
  if (!includeTops(inc).length) return "not a git repo, and its include names no folder";
  return "not a git repo, and nothing in the folders its include names matches it";
}

function walk(root: string, dir: string, depth = 0, maxDepth = 4): string[] {
  if (depth > maxDepth) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    if (e.startsWith(".") || e === "node_modules") continue;
    const p = join(dir, e);
    // A link whose target is gone (or a file removed mid-walk) is skipped: one stray entry must not stop the whole map.
    let st;
    try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) out.push(...walk(root, p, depth + 1, maxDepth));
    else out.push(relative(root, p));
  }
  return out;
}

/**
 * A repo's web home for source links: `remote`, else `github`, else the checkout's `origin`. `given` is the URL the
 * model or the checkout supplied, so the check can report one it cannot read.
 */
export function remoteOf(m: Model, repo: string): { remote: Remote | null; given: string | null; from: "model" | "origin" | null } {
  const conf = m.repos[repo];
  if (!conf) return { remote: null, given: null, from: null };
  const stated = conf.remote ?? (conf.github ? `https://github.com/${conf.github}` : null);
  if (stated) return { remote: parseRemote(stated, conf.remote_kind), given: stated, from: "model" };
  const root = repoRoot(m, repo);
  const origin = root ? originOf(root) : null;
  return { remote: origin ? parseRemote(origin, conf.remote_kind) : null, given: origin, from: origin ? "origin" : null };
}

export function headOf(m: Model, repo: string): string | null {
  const root = repoRoot(m, repo);
  if (!root) return null;
  try { return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; }
}

/** A block's notes, each with its id: the one the model gives, else `<block id>-<n>` by its place in the block. */
export function notesOf(id: string, n: ModelNode): (Note & { id: string; anchors: string[] })[] {
  return [n.notes ?? []].flat().map((note, i) => ({ ...note, id: note?.id ? String(note.id) : `${id}-${i + 1}`, anchors: [note?.anchors ?? []].flat().map(String) }));
}

/** Every anchor string a node carries, with its kind. */
export function anchorsOf(n: ModelNode, defaultRepo: string): { kind: keyof Anchors; ref: Ref | string }[] {
  const a = n.anchors ?? {};
  const repo = a.repo ?? defaultRepo;
  const out: { kind: keyof Anchors; ref: Ref | string }[] = [];
  for (const k of ["files", "functions", "data", "docs"] as const) for (const s of a[k] ?? []) out.push({ kind: k, ref: parseRef(s, repo) });
  for (const s of a.adrs ?? []) out.push({ kind: "adrs", ref: String(s).padStart(4, "0") });
  return out;
}
