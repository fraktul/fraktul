// fraktul.json: the map as data, beside the page in every build, for tools that read a map instead of showing it
// (`fraktul query` and `fraktul show`, an assistant, Frontdesk). The types below are a contract other programs copy as
// they are: add a field only with a new version, and a reader ignores fields it does not know.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { trails, type Site } from "./build.ts";
import { FRAKTUL, repoRoot, type Model } from "./model.ts";

export type NoteKind = "gotcha" | "decision" | "question" | "todo" | "scope";

export type MapJson = {
  format: "fraktul-map";
  version: 1;
  /** fraktul's own version (package.json). */
  fraktul: string;
  /** ISO time of the build. */
  built: string;
  /** true when built with FRAKTUL_PUBLIC=1: no source text, no source links, no folders on disk. */
  public: boolean;
  title: string;
  brand: string;
  /** Block id the map opens on. */
  root: string;
  /** HEAD of the default repo, or null. */
  commit: string | null;
  repos: Record<string, MapRepo>;
  /** The root first, then breadth-first in the order diagrams first show them, then blocks no diagram shows. */
  blocks: MapBlock[];
  notes: MapNote[];
  files: MapFile[];
  functions: MapFunction[];
  tours: MapTour[];
};

export type MapRepo = {
  title: string;
  /** The repo was checked out on the build machine. */
  present: boolean;
  /** Its absolute folder on the build machine. Left out when public, or when not present. */
  root?: string;
  /** Web home, or null (always null when public). */
  remote: string | null;
  /** "GitHub", "GitLab", ... or null. */
  host: string | null;
};

export type MapBlock = {
  id: string;
  /** "node:<id>". */
  key: string;
  title: string;
  kind: string | null;
  status: string | null;
  /** "" when the model gives none. */
  summary: string;
  /** The repo it belongs to (rule in B/F6c), or null. */
  repo: string | null;
  /** The model file that defines it, relative to the model's folder: "model.yaml", "parts/cka.yaml". */
  source: string;
  /** Block ids from the root down to this one, both included. [id] alone when no diagram shows it. */
  trail: string[];
  /** Blocks whose diagram shows it. */
  parents: string[];
  /** Blocks its own diagram shows. */
  children: string[];
  /** Its Mermaid text with ids as written, or null when it has no diagram. */
  diagram: string | null;
  /** Keys: files, functions, data and docs it anchors (and files or functions its diagram @links). */
  files: string[];
  functions: string[];
  data: string[];
  docs: string[];
  /** ADR numbers, "0004". */
  adrs: string[];
  /** Anchor keys that were not found on the build machine. */
  missing: string[];
  /** Ids of its notes, in model order. */
  notes: string[];
  /** Tour steps that show it: its diagram is the step's view, or the step's focus or cues name it. step is 1-based. */
  tours: { tour: string; step: number }[];
  link: string;
};

export type MapNote = {
  /** The note's own id from the model, else "<block id>-<n>" with n its 1-based place in the block. */
  id: string;
  /** Block id. */
  block: string;
  kind: NoteKind;
  text: string;
  /** Keys of the files and functions it points at. */
  anchors: string[];
  /** The block's link. */
  link: string;
};

export type MapFile = {
  key: string;
  repo: string;
  path: string;
  lang: "ts" | "py" | "other";
  lines: number;
  /** The file's leading comment, "" when none. */
  doc: string;
  exists: boolean;
  /** Function keys, in file order. */
  functions: string[];
  /** File keys. */
  imports: string[];
  importedBy: string[];
  /** Ids of blocks that anchor or @link this file (not ones that reach it only through imports). */
  blocks: string[];
  /** Source link, or null (always null when public). */
  url: string | null;
  link: string;
};

export type MapFunction = {
  key: string;
  /** File key. */
  file: string;
  repo: string;
  path: string;
  name: string;
  /** First and last line, 1-based, both included. */
  line: number;
  end: number;
  doc: string;
  params: string;
  exported: boolean;
  /** Function keys. */
  calls: string[];
  calledBy: string[];
  /** Ids of blocks that anchor or @link this function or its file. */
  blocks: string[];
  url: string | null;
  link: string;
  /** Its source lines (at most 20,000 characters). Left out when public, and for a repo marked private. */
  code?: string;
};

export type MapTour = {
  id: string;
  title: string;
  summary: string;
  /** The tour's section in the tours index, or null. */
  section: string | null;
  /** The model file that defines it, relative to the model's folder. */
  source: string;
  /** At least one step has rendered audio. */
  narrated: boolean;
  /** Sum of the steps' audio, in seconds (0 when not narrated). */
  seconds: number;
  /** "?tour=<id>&step=1". */
  link: string;
  steps: MapStep[];
};

export type MapStep = {
  id: string;
  /** 1-based place in the tour. */
  n: number;
  /** Block id whose diagram is shown. */
  view: string;
  focus: string[];
  title: string;
  text: string;
  /** The narration as plain text, cues ([[...]]) removed, whitespace collapsed; null when the step has no say. */
  say: string | null;
  /** Rendered audio, relative to index.html, or null. */
  audio: { file: string; duration: number } | null;
  /** Step id or "tour:<id>" this step goes on to; null means the next step in order (or the end). */
  next: string | null;
  branches: { label: string; to: string }[];
  /** "?tour=<id>&step=<n>". */
  link: string;
};

const VERSION: string = JSON.parse(readFileSync(join(FRAKTUL, "package.json"), "utf8")).version;

/** What follows "#" in the map's address to bring a thing up: the same grammar the page reads. */
export const blockLink = (id: string) => id.replace(/_/g, "-");
export const keyLink = (key: string) => encodeURIComponent(key);
export const tourLink = (id: string, step = 1) => `?tour=${encodeURIComponent(id)}&step=${step}`;
/** The file a function key lives in: `fn:repo:path#name` → `file:repo:path`. */
const fileOfFn = (key: string) => `file:${key.slice(3, key.lastIndexOf("#"))}`;
/** The box ids a narration's cues name, `[[a, b/c]]`. */
export const cuesOf = (say: string) => [...say.matchAll(/\[\[([^\]]*)\]\]/g)].flatMap((m) => m[1].split(",").map((x) => x.trim()).filter(Boolean));

/** The map as data, from what buildSite read: nothing here reads a file of the project again. */
export function mapJson(site: Site, model: Model): MapJson {
  const pub = !!process.env.FRAKTUL_PUBLIC;
  const diagrams = site.diagrams;
  const trail = trails(site.meta.root, diagrams);
  const order = [...Object.keys(trail), ...Object.keys(site.nodes).filter((id) => !trail[id])];
  /** The block a box on a level opens, if it opens one: `box` or `box/inner`. */
  const blockAt = (view: string, box: string): string[] => {
    const [outer, inner] = box.split("/");
    const t = diagrams[`node:${view}`]?.targets[outer];
    const innerT = inner && t ? diagrams[t]?.targets[inner] : undefined;
    return [t, innerT].filter((x): x is string => !!x?.startsWith("node:")).map((x) => x.slice(5));
  };

  const visits = new Map<string, { tour: string; step: number }[]>();
  for (const t of site.tours) t.steps.forEach((s, i) => {
    const shown = new Set([s.view, ...[...(s.focus ?? []), ...cuesOf(s.say ?? "")].flatMap((f) => blockAt(s.view, f))]);
    for (const id of shown) visits.set(id, [...(visits.get(id) ?? []), { tour: t.id, step: i + 1 }]);
  });

  const fileBlocks = new Map<string, string[]>(), fnBlocks = new Map<string, string[]>();
  const add = (m: Map<string, string[]>, key: string, id: string) => { const l = m.get(key) ?? []; if (!l.includes(id)) m.set(key, [...l, id]); };
  const blocks: MapBlock[] = order.map((id) => {
    const n = site.nodes[id];
    const own = model.nodes[id].diagram ? diagrams[`node:${id}`] : undefined;
    const linked = Object.values(own?.targets ?? {});
    const keysOf = (kind: string) => n.anchors.filter((a) => a.kind === kind).map((a) => a.key);
    const code = [...new Set([...keysOf("files"), ...keysOf("functions"), ...linked.filter((k) => k.startsWith("file:") || k.startsWith("fn:"))])];
    const files = code.filter((k) => k.startsWith("file:")), functions = code.filter((k) => k.startsWith("fn:"));
    for (const k of files) add(fileBlocks, k, id);
    for (const k of functions) { add(fnBlocks, k, id); add(fileBlocks, fileOfFn(k), id); }
    return {
      id, key: `node:${id}`, title: n.title, kind: n.kind ?? null, status: n.status ?? null, summary: n.summary ?? "", repo: n.repo,
      source: model.sources.nodes[id], trail: trail[id] ?? [id], parents: n.usedIn,
      children: [...new Set(linked.filter((k) => k.startsWith("node:") && k !== `node:${id}`).map((k) => k.slice(5)))],
      diagram: model.nodes[id].diagram?.trim() ?? null,
      files, functions, data: keysOf("data"), docs: keysOf("docs"), adrs: [...new Set([...keysOf("adrs"), ...linked.filter((k) => k.startsWith("adr:"))])].map((k) => k.slice(4)),
      missing: n.anchors.filter((a) => a.missing).map((a) => a.key), notes: n.notes.map((x) => x.id),
      tours: visits.get(id) ?? [], link: blockLink(id),
    };
  });
  // A function's blocks are those that name it or its file itself, not those that name another function beside it.
  const fileDirect = new Map<string, string[]>();
  for (const b of blocks) for (const k of b.files) add(fileDirect, k, b.id);

  return {
    format: "fraktul-map", version: 1, fraktul: VERSION, built: site.meta.built, public: pub,
    title: site.meta.title, brand: site.meta.brand, root: site.meta.root, commit: site.meta.commit,
    repos: Object.fromEntries(Object.entries(site.meta.repos).map(([k, r]) => {
      const root = !pub && r.present ? repoRoot(model, k) : null;
      return [k, { title: r.title, present: r.present, ...(root ? { root } : {}), remote: r.remote, host: r.host }];
    })),
    blocks,
    notes: blocks.flatMap((b) => site.nodes[b.id].notes.map((x) => ({ id: x.id, block: b.id, kind: x.kind, text: x.text, anchors: x.anchors.map((a) => a.key), link: b.link }))),
    files: Object.values(site.files).map((f) => ({
      key: f.key, repo: f.repo, path: f.path, lang: f.lang as MapFile["lang"], lines: f.lines, doc: f.doc, exists: f.exists,
      functions: f.functions.map((name) => `fn:${f.key.slice(5)}#${name}`).filter((k) => site.fns[k]),
      imports: f.imports, importedBy: f.importedBy, blocks: fileBlocks.get(f.key) ?? [], url: f.url, link: keyLink(f.key),
    })),
    functions: Object.values(site.fns).map((f) => {
      const file = site.files[f.file];
      return {
        key: f.key, file: f.file, repo: file.repo, path: file.path, name: f.name, line: f.line, end: f.end, doc: f.doc, params: f.params,
        exported: f.exported, calls: f.calls, calledBy: f.calledBy, blocks: [...new Set([...(fnBlocks.get(f.key) ?? []), ...(fileDirect.get(f.file) ?? [])])],
        url: f.url, link: keyLink(f.key), ...(f.code && !pub ? { code: f.code } : {}),
      };
    }),
    tours: site.tours.map((t) => {
      const audio = site.voice[t.id]?.steps ?? {};
      const steps: MapStep[] = t.steps.map((s, i) => ({
        id: s.id!, n: i + 1, view: s.view, focus: s.focus ?? [], title: s.title, text: s.text,
        say: s.say ? s.say.replace(/\[\[[^\]]*\]\]/g, " ").replace(/\s+/g, " ").trim() : null,
        audio: audio[s.id!] ? { file: audio[s.id!].file, duration: audio[s.id!].duration } : null,
        next: s.next ?? null, branches: s.branches ?? [], link: tourLink(t.id, i + 1),
      }));
      const seconds = steps.reduce((sum, s) => sum + (s.audio?.duration ?? 0), 0);
      return { id: t.id, title: t.title, summary: t.summary, section: t.section ?? null, source: model.sources.tours[t.id], narrated: steps.some((s) => s.audio), seconds: Math.round(seconds * 100) / 100, link: tourLink(t.id), steps };
    }),
  };
}
