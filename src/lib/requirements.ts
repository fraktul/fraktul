// Requirements: what the system is supposed to do, written in the project's own files, and where the map says each one
// is met. The model's `requirements:` names the files; blocks and tour steps name the ids they come from. A requirement
// nothing names, and a step that names none, are the gaps `fraktul check` lists.
//
//   requirements:
//     files: [docs/requirements.md, "docs/specs/**/*.md", docs/more.yaml]
//     id: "REQ-\\d+"
//     needed_on: { tours: ["checkout-*"], kinds: [feature] }
//     not_on_map: { REQ-9: Kept by the company that runs the warehouse. }

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isSeq, LineCounter, parseDocument } from "yaml";
import { filesOf, KINDS, matches, parseRef, repoRoot, type Kind, type Model, type ModelNode, type TourStep } from "./model.ts";
import { isMapping } from "./parts.ts";

/** The model's `requirements:`. */
export type RequirementsConf = {
  /** Markdown, YAML or JSON files, written like coverage patterns; `repo:pattern` reads another repo. */
  files: string[];
  /** Regular expression for an id in Markdown. */
  id?: string;
  /** The tour steps (by tour id, as patterns) and blocks (by kind) that must name a requirement. */
  needed_on?: { tours?: string[]; kinds?: Kind[] };
  /** Requirements that are left off the map on purpose, each with the reason. */
  not_on_map?: Record<string, string>;
};
export type Requirement = { id: string; title: string; repo: string; path: string; line: number };
/** Where the map names a requirement; `step` from 1. */
export type Places = { blocks: string[]; steps: { tour: string; step: number }[] };

/** Asks for the word REQ, so a heading that starts with "UTF-8" or "ISO-9001" is not taken for a requirement. */
export const DEFAULT_ID = "REQ(?:-[A-Z0-9]+)*-\\d+";
const MARKDOWN = /\.(?:md|mdx|markdown)$/i, DATA = /\.(?:ya?ml|json)$/i;
const list = (x: unknown): string[] => [x ?? []].flat().map(String);

/** The requirement ids a block or a step names, each once. One id may be written without a list. */
export const requirementsOf = (x: ModelNode | TourStep): string[] => [...new Set(list(x.requirements))];

type Found = Requirement & { heading: boolean };

/** Every requirement the model's files define, what is wrong with them, and the repos that are not on this machine. */
export function readRequirements(m: Model): { list: Requirement[]; files: string[]; errors: string[]; skipped: string[] } {
  const out = { list: [] as Requirement[], files: [] as string[], errors: [] as string[], skipped: [] as string[] };
  if (m.requirements === undefined) return out;
  const conf = m.requirements, bad = (e: string) => { out.errors.push(`requirements: ${e}`); };
  if (!isMapping(conf)) { bad("must be a mapping (files, id, needed_on, not_on_map)"); return out; }
  for (const k of Object.keys(conf)) if (!["files", "id", "needed_on", "not_on_map"].includes(k)) bad(`"${k}" is not one of files, id, needed_on, not_on_map`);
  let id: RegExp;
  // What follows an id must not carry it on, so REQ-1 is not found in REQ-12 or REQ-1.2.
  try { id = new RegExp(`^(?:<a [^>]*></a>\\s*)?[*_\`\\[]*(${conf.id ?? DEFAULT_ID})(?!\\w|[.-]\\w)`); } catch (e) { bad(`id is not a regular expression (${(e as Error).message})`); return out; }
  if (!list(conf.files).length) bad("files is empty; name the files that hold the requirements");

  const found: Found[] = [];
  for (const pattern of list(conf.files)) {
    const { repo, path: glob } = parseRef(pattern, m.default_repo!);
    if (!m.repos[repo]) { bad(`unknown repo "${repo}" in ${pattern}`); continue; }
    const root = repoRoot(m, repo);
    if (!root) { if (!out.skipped.includes(repo)) out.skipped.push(repo); continue; }
    const paths = filesOf(m, repo).filter((f) => matches(f, [glob]) && (MARKDOWN.test(f) || DATA.test(f)) && existsSync(join(root, f)));
    if (!paths.length) bad(`${pattern} matches no Markdown, YAML or JSON file in the repo (moved, renamed, deleted, or not tracked by git)`);
    for (const path of paths) {
      const key = `${repo}:${path}`;
      if (out.files.includes(key)) continue;
      out.files.push(key);
      const text = readFileSync(join(root, path), "utf8");
      if (MARKDOWN.test(path)) found.push(...inMarkdown(text, id).map((r) => ({ ...r, repo, path })));
      else found.push(...inData(text, (e) => bad(`${path}: ${e}`)).map((r) => ({ ...r, repo, path })));
    }
  }
  // A long document often lists its requirements in a table as well: the heading is the requirement, and the row
  // points at it. Two headings, or two rows and no heading, are two requirements with one id.
  const byId = new Map<string, Found[]>();
  for (const r of found) byId.set(r.id, [...(byId.get(r.id) ?? []), r]);
  for (const [rid, all] of byId) {
    const heads = all.filter((r) => r.heading), same = heads.length ? heads : all;
    if (same.length > 1) bad(`${rid} is defined twice, at ${same[0].path}:${same[0].line} and ${same[1].path}:${same[1].line}`);
    const { heading: _h, ...r } = same[0];
    out.list.push(r);
  }
  return out;
}

/**
 * Requirements in Markdown: an id that starts a heading, a list item, a table row, or a paragraph (in bold), with its
 * title after it. An id anywhere else, or alone in a list or table, only mentions one.
 */
function inMarkdown(text: string, id: RegExp): Omit<Found, "repo" | "path">[] {
  const lines = withoutCode(text).split("\n");
  const out: Omit<Found, "repo" | "path">[] = [];
  const starts = (l: string) => !l.trim() || /^\s*(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|\||>)/.test(l);
  /** The rest of a paragraph or list item that starts on line `i`, on one line. */
  const joined = (first: string, i: number) => { const all = [first]; for (let j = i + 1; j < lines.length && !starts(lines[j]); j++) all.push(lines[j].trim()); return all.join(" "); };
  lines.forEach((l, i) => {
    const heading = l.match(/^ {0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/), row = l.match(/^\s*\|(.*)$/);
    const item = l.match(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/);
    const cells = row?.[1].split(/(?<!\\)\|/).map((c) => c.trim());
    const bold = /^ {0,3}(?:\*\*|__)/.test(l) && !lines[i - 1]?.trim() ? l.trim() : null;
    const body = heading?.[1] ?? cells?.[0] ?? item?.[1] ?? bold;
    const m = body?.match(id);
    if (!m?.[1]) return;
    const after = heading ? body!.slice(m[0].length) : cells ? cells.slice(1).find(Boolean) ?? "" : joined(body!, i).slice(m[0].length);
    let title = heading || cells ? plainText(after) : firstSentence(after);
    if (!title && heading) { const next = lines.findIndex((x, j) => j > i && x.trim()); if (next > 0 && !starts(lines[next])) title = firstSentence(joined(lines[next], next)); }
    if (title || heading) out.push({ id: m[1], title, line: i + 1, heading: !!heading });
  });
  return out;
}

/** The text with fenced code and comments blanked, line numbers kept: an example in either is not a requirement. */
function withoutCode(text: string): string {
  let fence = "";
  const blank = text.replace(/\r\n?/g, "\n").split("\n").map((l) => {
    const f = l.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (!fence && f) { fence = f; return ""; }
    if (!fence) return l;
    if (f?.startsWith(fence) && !l.trim().slice(f.length)) fence = "";
    return "";
  }).join("\n");
  return blank.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ""));
}

/** What follows an id, as a title: without the marks between the two, links, bold or code marks. */
function plainText(s: string): string {
  return s.replace(/^\]\([^)]*\)/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").replace(/\\(\W)/g, "$1")
    .replace(/^[\s\]*_:.,;|–—-]+/, "").replace(/[\s*_]+$/, "").replace(/\s+/g, " ");
}
/** The words that are bold with the id ("**REQ-1 Pay by card.** The shop ..."), else the first sentence. */
function firstSentence(s: string): string {
  const bold = /^\s*(?:\*\*|__)/.test(s) ? "" : plainText(s.match(/^([^*]+?)(?:\*\*|__)(?=[\s.,:;]|$)/)?.[1] ?? "");
  if (bold) return bold;
  const t = plainText(s), one = t.match(/^.+?[.!?](?=\s+\p{Lu})/u)?.[0] ?? t;
  return one.length > 200 ? `${one.slice(0, 199)}…` : one;
}

/** Requirements in a YAML or JSON file: a list of `{ id, title }`. */
function inData(text: string, bad: (e: string) => void): Omit<Found, "repo" | "path">[] {
  const at = new LineCounter(), doc = parseDocument(text, { lineCounter: at });
  if (doc.errors.length) { bad(doc.errors[0].message.split("\n")[0]); return []; }
  if (!isSeq(doc.contents)) { bad("must be a list of { id, title }"); return []; }
  const rows = doc.toJS() as unknown[];
  return doc.contents.items.flatMap((item, i) => {
    const r = rows[i], line = at.linePos((item as { range?: number[] | null })?.range?.[0] ?? 0).line;
    if (!isMapping(r) || !/^\S+$/.test(String(r.id ?? "")) || !String(r.title ?? "").trim()) { bad(`line ${line}: needs an id (with no spaces) and a title`); return []; }
    return [{ id: String(r.id), title: String(r.title).trim(), line, heading: true }];
  });
}

/** Where the map names each requirement. */
export function placesOf(m: Model): Map<string, Places> {
  const out = new Map<string, Places>();
  const at = (id: string) => out.get(id) ?? out.set(id, { blocks: [], steps: [] }).get(id)!;
  for (const [id, n] of Object.entries(m.nodes)) for (const r of requirementsOf(n)) at(r).blocks.push(id);
  for (const t of m.tours) t.steps.forEach((s, i) => { for (const r of requirementsOf(s)) at(r).steps.push({ tour: t.id, step: i + 1 }); });
  return out;
}

/** The blocks and steps `needed_on` asks a requirement of, that name none and do not say why (`no_requirement`). */
export function unsourced(m: Model): Places {
  const need = isMapping(m.requirements) ? m.requirements.needed_on : undefined;
  const lacks = (x: ModelNode | TourStep) => !requirementsOf(x).length && !x.no_requirement;
  const kinds = list(need?.kinds), tours = list(need?.tours);
  return {
    blocks: Object.entries(m.nodes).filter(([, n]) => n.kind && kinds.includes(n.kind) && lacks(n)).map(([id]) => id),
    steps: m.tours.filter((t) => matches(t.id, tours)).flatMap((t) => t.steps.flatMap((s, i) => (lacks(s) ? [{ tour: t.id, step: i + 1 }] : []))),
  };
}

/** What `fraktul check` says about requirements, only for a model that has them. */
export type RequirementsReport = {
  total: number;
  /** Named by no block or step, and not in not_on_map. */
  unplaced: Requirement[];
  /** Left off the map on purpose. */
  notOnMap: { id: string; reason: string }[];
  /** Blocks and steps that must name a requirement and name none. */
  unsourced: Places;
};

/** Checks the ids blocks and steps name, and works out the two lists of gaps. */
export function checkRequirements(m: Model): { errors: string[]; files: string[]; skipped: string[]; report?: RequirementsReport } {
  const { list: all, files, errors, skipped } = readRequirements(m);
  const known = new Set(all.map((r) => r.id)), conf = isMapping(m.requirements) ? m.requirements : undefined;
  const from = list(conf?.files).join(", ");
  const missing = from ? `is not in ${from} (renamed or removed?)` : "does not exist (say where requirements are written: requirements.files)";
  const named = (where: string, x: ModelNode | TourStep) => {
    // With a source missing on this machine, an id not found may well be in it.
    for (const r of requirementsOf(x)) if (!known.has(r) && !skipped.length) errors.push(`${where}: requirement ${r} ${missing}`);
    if (x.no_requirement === undefined) return;
    if (typeof x.no_requirement !== "string" || !x.no_requirement.trim()) errors.push(`${where}: no_requirement needs a reason`);
    else if (requirementsOf(x).length) errors.push(`${where}: names a requirement and says no_requirement; keep one`);
  };
  for (const [id, n] of Object.entries(m.nodes)) {
    named(`node ${id}`, n);
    if (conf && n.anchors && "requirements" in n.anchors) errors.push(`node ${id}: requirements go on the block itself, not under anchors`);
  }
  for (const t of m.tours) for (const s of t.steps) named(`tour ${t.id} step ${s.id}`, s);
  if (!conf) return { errors, files, skipped };

  const places = placesOf(m), off = isMapping(conf.not_on_map) ? conf.not_on_map : {};
  if (conf.not_on_map !== undefined && !isMapping(conf.not_on_map)) errors.push("requirements: not_on_map must be a mapping of ids to reasons");
  for (const [id, reason] of Object.entries(off)) {
    const where = `requirements: not_on_map ${id}`, p = places.get(id);
    if (!known.has(id) && !skipped.length) errors.push(`${where} ${missing}`);
    if (typeof reason !== "string" || !reason.trim()) errors.push(`${where} needs a reason`);
    if (p) errors.push(`${where}: ${p.blocks.length ? `node ${p.blocks[0]}` : `tour ${p.steps[0].tour} stop ${p.steps[0].step}`} names it, so it is on the map`);
  }
  for (const k of Object.keys(conf.needed_on ?? {})) if (!["tours", "kinds"].includes(k)) errors.push(`requirements: needed_on "${k}" is not one of tours, kinds`);
  for (const k of list(conf.needed_on?.kinds)) if (!KINDS.includes(k as Kind)) errors.push(`requirements: needed_on kind "${k}" is not one of ${KINDS.join(", ")}`);
  for (const t of list(conf.needed_on?.tours)) if (!m.tours.some((x) => matches(x.id, [t]))) errors.push(`requirements: needed_on tours "${t}" matches no tour`);
  return {
    errors, files, skipped,
    report: {
      total: all.length,
      unplaced: all.filter((r) => !places.has(r.id) && !Object.hasOwn(off, r.id)),
      notOnMap: Object.entries(off).map(([id, reason]) => ({ id, reason: String(reason) })),
      unsourced: unsourced(m),
    },
  };
}
