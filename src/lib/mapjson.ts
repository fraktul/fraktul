// fraktul.json: the map as data, beside the page in every build, for tools that read a map instead of showing it
// (`fraktul query` and `fraktul show`, an assistant, Frontdesk). The types below are a contract other programs copy as
// they are: add a field only with a new version, and a reader ignores fields it does not know.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { trails, type Site } from "./build.ts";
import { isJourney, screenOf, type Screen } from "./journeys.ts";
import { requirementsOf } from "./requirements.ts";
import { FRAKTUL, repoRoot, type Model } from "./model.ts";

export type NoteKind = "gotcha" | "decision" | "question" | "todo" | "scope";

export type MapJson = {
  format: "fraktul-map";
  /** 2 for a map with requirements or journeys, which adds the fields marked "version 2"; every other map is still 1. */
  version: 1 | 2;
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
  /** Version 2: the project's requirements, in the order its files list them. */
  requirements?: MapRequirement[];
};

export type MapRequirement = {
  /** As written: "REQ-12". */
  id: string;
  /** "req:<id>". */
  key: string;
  /** "" when it has none, or its repo is marked private. */
  title: string;
  repo: string;
  path: string;
  /** Line it is written on, 1-based. */
  line: number;
  /** Ids of the blocks that name it. */
  blocks: string[];
  /** Tour steps that name it; step is 1-based. */
  steps: { tour: string; step: number }[];
  /** Why it is left off the map on purpose, or null. */
  reason: string | null;
  /** Source link, or null (always null when public). */
  url: string | null;
  link: string;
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
  /** The parent block, if any. Handoffs do not count. */
  parents: string[];
  /** Children in its flow or, without a flow, its local participants. */
  children: string[];
  /** Its Mermaid text with ids as written, or null when it has no diagram. */
  diagram: string | null;
  sequence?: string;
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
  /** Version 2: ids of the requirements it comes from. */
  requirements?: string[];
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
  /** Version 2: who goes through it, and what they want; null when the model does not say. */
  for?: string | null;
  goal?: string | null;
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
  /** Step id or "tour:<id>" this step goes on to; null means the next step in order, or the end (last step, or `ends`). */
  next: string | null;
  branches: { label: string; to: string }[];
  /** Version 2: how the journey is over here, or null. With one, the step does not go on to the next. */
  ends?: string | null;
  /** Version 2: what the person sees here, or null. */
  screen?: Screen | null;
  /** Version 2: ids of the requirements it comes from. */
  requirements?: string[];
  /** "?tour=<id>&step=<n>". */
  link: string;
};

const VERSION: string = JSON.parse(readFileSync(join(FRAKTUL, "package.json"), "utf8")).version;

/** What follows "#" in the map's address to bring a thing up: the same grammar the page reads. */
const blockLink = (id: string) => id.replace(/_/g, "-");
const keyLink = (key: string) => encodeURIComponent(key);
const tourLink = (id: string, step = 1) => `?tour=${encodeURIComponent(id)}&step=${step}`;
/** The file a function key lives in: `fn:repo:path#name` → `file:repo:path`. */
const fileOfFn = (key: string) => `file:${key.slice(3, key.lastIndexOf("#"))}`;

/** The map as data, from what buildSite read: nothing here reads a file of the project again. */
export function mapJson(site: Site, model: Model): MapJson {
  const pub = !!process.env.FRAKTUL_PUBLIC;
  const journeys = site.tours.some(isJourney);
  const diagrams = site.diagrams;
  const trail = trails(site.meta.root, diagrams);
  const order = [...Object.keys(trail), ...Object.keys(site.nodes).filter((id) => !trail[id])];

  // Who names what. A file belongs to the blocks that name it or one of its functions; a function to those that name
  // it or its file itself, not to those that name another function beside it.
  const fileBlocks = new Map<string, string[]>(), fileNamed = new Map<string, string[]>(), fnBlocks = new Map<string, string[]>();
  const add = (m: Map<string, string[]>, key: string, id: string) => { const l = m.get(key) ?? []; if (!l.includes(id)) m.set(key, [...l, id]); };
  const blocks: MapBlock[] = order.map((id) => {
    const n = site.nodes[id];
    const own = model.nodes[id].diagram || model.nodes[id].sequence ? diagrams[`node:${id}`] : undefined;
    const linked = Object.values(own?.targets ?? {});
    const keysOf = (kind: string) => n.anchors.filter((a) => a.kind === kind).map((a) => a.key);
    const code = [...new Set([...keysOf("files"), ...keysOf("functions"), ...linked.filter((k) => k.startsWith("file:") || k.startsWith("fn:"))])];
    const files = code.filter((k) => k.startsWith("file:")), functions = code.filter((k) => k.startsWith("fn:"));
    for (const k of files) { add(fileBlocks, k, id); add(fileNamed, k, id); }
    for (const k of functions) { add(fnBlocks, k, id); add(fileBlocks, fileOfFn(k), id); }
    return {
      id, key: `node:${id}`, title: n.title, kind: n.kind ?? null, status: n.status ?? null, summary: n.summary ?? "", repo: n.repo,
      source: model.sources.nodes[id], trail: trail[id] ?? [id], parents: n.usedIn,
      children: [...new Set(linked.filter((k) => k.startsWith("node:") && k !== `node:${id}`).map((k) => k.slice(5)))],
      diagram: model.nodes[id].diagram?.trim() ?? null,
      ...(own?.sequence ? { sequence: model.nodes[id].sequence!.trim() } : {}),
      files, functions, data: keysOf("data"), docs: keysOf("docs"), adrs: [...new Set([...keysOf("adrs"), ...linked.filter((k) => k.startsWith("adr:"))])].map((k) => k.slice(4)),
      missing: n.anchors.filter((a) => a.missing).map((a) => a.key), notes: n.notes.map((x) => x.id),
      tours: n.tours, ...(site.requirements ? { requirements: n.requirements ?? [] } : {}), link: blockLink(id),
    };
  });

  return {
    format: "fraktul-map", version: site.requirements || journeys ? 2 : 1, fraktul: VERSION, built: site.meta.built, public: pub,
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
        exported: f.exported, calls: f.calls, calledBy: f.calledBy, blocks: [...new Set([...(fnBlocks.get(f.key) ?? []), ...(fileNamed.get(f.file) ?? [])])],
        url: f.url, link: keyLink(f.key), ...(f.code && !pub ? { code: f.code } : {}),
      };
    }),
    tours: site.tours.map((t) => {
      const audio = site.voice[t.id]?.steps ?? {};
      const steps: MapStep[] = t.steps.map((s, i) => ({
        id: s.id!, n: i + 1, view: s.view, focus: s.focus ?? [], title: s.title, text: s.text,
        say: s.say ? s.say.replace(/\[\[[^\]]*\]\]/g, " ").replace(/\s+/g, " ").trim() : null,
        audio: audio[s.id!] ? { file: audio[s.id!].file, duration: audio[s.id!].duration } : null,
        next: s.next ?? null, branches: s.branches ?? [], ...(journeys ? { ends: s.ends ?? null, screen: screenOf(s) } : {}), ...(site.requirements ? { requirements: requirementsOf(s) } : {}), link: tourLink(t.id, i + 1),
      }));
      const seconds = steps.reduce((sum, s) => sum + (s.audio?.duration ?? 0), 0);
      return { id: t.id, title: t.title, summary: t.summary, section: t.section ?? null, ...(journeys ? { for: t.for ?? null, goal: t.goal ?? null } : {}), source: model.sources.tours[t.id], narrated: steps.some((s) => s.audio), seconds: Math.round(seconds * 100) / 100, link: tourLink(t.id), steps };
    }),
    ...(site.requirements ? { requirements: site.requirements.list.map((r) => ({ id: r.id, key: r.key, title: r.title, repo: r.repo, path: r.path, line: r.line, blocks: r.blocks, steps: r.steps, reason: r.reason, url: r.url, link: keyLink(r.key) })) } : {}),
  };
}
