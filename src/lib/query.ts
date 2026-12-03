// `fraktul query` and `fraktul show`: find things on a map, and everything the map knows about one of them. Everything
// here works on a MapJson alone, so a map read from fraktul.json (--from) and one worked out from the model (--model)
// give the same answers. Frontdesk ranks with the same recipe in its own code, so results feel the same there.

import { join } from "node:path";
import type { MapBlock, MapFile, MapFunction, MapJson, MapNote, MapStep, MapTour } from "./mapjson.ts";

export type HitType = "block" | "file" | "function" | "note" | "tour" | "step";
export const HIT_TYPES: HitType[] = ["block", "file", "function", "note", "tour", "step"];

export type Hit = {
  type: HitType;
  /** node:<id> | file:... | fn:... | note:<note id> | tour:<id> | tour:<id>/<n>. Pass it to `fraktul show`. */
  key: string;
  title: string;
  /** At most 300 characters: a block's summary, a file's or function's doc, a note's text, a tour's summary, a step's text. */
  summary: string;
  /** Higher is better. Only the order matters. */
  score: number;
  /** The block it belongs to (itself for a block; the first of `blocks` for code; the view for a step), or null. */
  block: string | null;
  repo: string | null;
  /** Repo-relative path for a file or function, else null. */
  path: string | null;
  /** First line for a function, else null. */
  line: number | null;
  link: string;
  /** Where it sits, for a person: "Shop › API", a repo title, a path, a block title, a tour title. */
  where: string;
};
export type QueryResult = { query: string; map: { title: string; root: string; built: string }; count: number; hits: Hit[] };

export type Ref = { id: string; title: string };
export type ShowResult =
  | { type: "block"; key: string; title: string; link: string; where: Ref[];
      block: MapBlock; notes: MapNote[]; parents: Ref[]; children: (Ref & { summary: string })[];
      files: { key: string; repo: string; path: string; lines: number; doc: string }[];
      functions: { key: string; name: string; path: string; line: number; end: number; doc: string }[];
      tours: { tour: string; title: string; step: number; stepTitle: string }[] }
  | { type: "file"; key: string; title: string; link: string; where: Ref[];
      file: MapFile; blocks: Ref[]; notes: MapNote[];
      functions: { key: string; name: string; line: number; end: number; doc: string; exported: boolean }[];
      /** Absolute path on the build machine, or null (public, or repo not present). */
      absolutePath: string | null }
  | { type: "function"; key: string; title: string; link: string; where: Ref[];
      function: MapFunction; blocks: Ref[]; notes: MapNote[];
      calls: { key: string; name: string; path: string; line: number }[];
      calledBy: { key: string; name: string; path: string; line: number }[];
      absolutePath: string | null }
  | { type: "tour"; key: string; title: string; link: string; where: Ref[]; tour: MapTour }
  | { type: "step"; key: string; title: string; link: string; where: Ref[]; tour: MapTour; step: MapStep }
  | { type: "note"; key: string; title: string; link: string; where: Ref[]; note: MapNote; block: Ref };
export type ShowMiss = { error: "not_found"; target: string; suggestions: Hit[] };

// ───────────── ranking ─────────────

/** Words that say how a question is asked, not what it is about. Dropped while other words remain. */
const FILLER = new Set("the a an of in on to for and is are do does how what where why which show me about work works play tour".split(" "));

export function wordsOf(query: string): string[] {
  const all = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const kept = all.filter((w) => !FILLER.has(w));
  return kept.length ? kept : all;
}

type Field = [text: string, weight: number, name?: boolean];
const ORDER: HitType[] = ["block", "tour", "note", "step", "file", "function"];
const BONUS: Record<HitType, number> = { block: 2, tour: 2, note: 1, step: 0, file: 0, function: 0 };
const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);

/** How well an item's fields match the words: 0 when none does. */
function scoreOf(words: string[], whole: string, fields: Field[]): number {
  let total = 0, matched = 0;
  for (const w of words) {
    // "notes" finds "note", and "notes" in a field is found by "note".
    const forms = w.length > 1 && w.endsWith("s") ? [w, w.slice(0, -1)] : [w];
    let best = 0;
    for (const [text, weight] of fields) {
      const t = text.toLowerCase();
      for (const f of forms) {
        const i = t.indexOf(f);
        if (i < 0) continue;
        // At the start of a word counts more: "pay" in "payment" beats "pay" in "repay".
        const start = new RegExp(`(^|[^\\p{L}\\p{N}])${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").test(t);
        best = Math.max(best, weight * (start ? 1.5 : 1));
      }
    }
    if (best) { total += best; matched++; }
  }
  if (!matched) return 0;
  if (matched === words.length) total += 5;
  if (fields.some(([text, , name]) => name && text.toLowerCase() === whole)) total += 10;
  return total;
}

/** The map's things that match the words, best first. */
export function search(map: MapJson, query: string, opts: { kinds?: HitType[]; limit?: number } = {}): Hit[] {
  const words = wordsOf(query);
  if (!words.length) return [];
  const whole = query.trim().toLowerCase();
  const kinds = new Set(opts.kinds?.length ? opts.kinds : HIT_TYPES);
  const hits: Hit[] = [];
  const consider = (type: HitType, fields: Field[], hit: Omit<Hit, "type" | "score">, bonus = BONUS[type]) => {
    if (!kinds.has(type)) return;
    const s = scoreOf(words, whole, fields);
    if (s) hits.push({ type, ...hit, summary: cut(hit.summary, 300), score: Math.round((s + bonus) * 100) / 100 });
  };
  const blocks = new Map(map.blocks.map((b) => [b.id, b]));
  const repoTitle = (r: string | null) => (r ? map.repos[r]?.title ?? r : "");
  for (const b of map.blocks) consider("block", [[b.title, 5, true], [b.id, 5, true], [b.summary, 2]], { key: b.key, title: b.title, summary: b.summary, block: b.id, repo: b.repo, path: null, line: null, link: b.link, where: trailText(map, b) });
  for (const f of map.files) consider("file", [[f.path.split("/").pop()!, 5, true], [f.path, 3], [f.doc, 2]], { key: f.key, title: f.path, summary: f.doc, block: f.blocks[0] ?? null, repo: f.repo, path: f.path, line: null, link: f.link, where: repoTitle(f.repo) });
  for (const f of map.functions) consider("function", [[f.name, 5, true], [f.path, 3], [f.doc, 2]], { key: f.key, title: `${f.name}()`, summary: f.doc, block: f.blocks[0] ?? null, repo: f.repo, path: f.path, line: f.line, link: f.link, where: f.path }, f.exported ? 0.3 : 0);
  for (const n of map.notes) consider("note", [[n.text, 3]], { key: `note:${n.id}`, title: cut(n.text, 80), summary: n.text, block: n.block, repo: blocks.get(n.block)?.repo ?? null, path: null, line: null, link: n.link, where: blocks.get(n.block)?.title ?? n.block });
  for (const t of map.tours) {
    consider("tour", [[t.title, 5, true], [t.id, 5, true], [t.summary, 2]], { key: `tour:${t.id}`, title: t.title, summary: t.summary, block: null, repo: null, path: null, line: null, link: t.link, where: t.section ?? "Tours" });
    for (const s of t.steps) consider("step", [[s.title, 2], [s.text, 1], [s.say ?? "", 1]], { key: `tour:${t.id}/${s.n}`, title: s.title, summary: s.text, block: s.view, repo: blocks.get(s.view)?.repo ?? null, path: null, line: null, link: s.link, where: t.title });
  }
  hits.sort((a, b) => b.score - a.score || ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || a.title.length - b.title.length);
  return hits.slice(0, opts.limit ?? 10);
}

export function query(map: MapJson, q: string, opts: { kinds?: HitType[]; limit?: number } = {}): QueryResult {
  const hits = search(map, q, opts);
  return { query: q, map: { title: map.title, root: map.root, built: map.built }, count: hits.length, hits };
}

// ───────────── one thing ─────────────

const trailText = (map: MapJson, b: MapBlock) => b.trail.map((id) => map.blocks.find((x) => x.id === id)?.title ?? id).join(" › ");

/**
 * The key a target names: any Hit key, else a block id, `tour:<id>[/<n>]`, `note:<id>`, `[<repo>:]<path>#<function>`,
 * `[<repo>:]<path>`, tried in that order. A path without a repo is looked for in every repo, in the map's order.
 */
export function resolve(map: MapJson, target: string): string | null {
  const t = target.trim();
  if (map.blocks.some((b) => b.key === t) || map.files.some((f) => f.key === t) || map.functions.some((f) => f.key === t)) return t;
  if (map.blocks.some((b) => b.id === t)) return `node:${t}`;
  const tour = t.match(/^tour:([^/]+)(?:\/(\d+))?$/);
  if (tour) { const found = map.tours.find((x) => x.id === tour[1]); return found && (!tour[2] || found.steps[Number(tour[2]) - 1]) ? t : null; }
  if (t.startsWith("note:")) return map.notes.some((n) => n.id === t.slice(5)) ? t : null;
  const m = t.match(/^([a-z][\w-]*):(.+)$/);
  const [repos, rest] = m && map.repos[m[1]] ? [[m[1]], m[2]] : [Object.keys(map.repos), t];
  const [path, fn] = rest.split("#");
  for (const repo of repos) {
    const key = fn ? `fn:${repo}:${path}#${fn}` : `file:${repo}:${path}`;
    if ((fn ? map.functions : map.files).some((x) => x.key === key)) return key;
  }
  return null;
}

/** Everything the map knows about one thing, or the closest matches when it has no such thing. */
export function show(map: MapJson, target: string): ShowResult | ShowMiss {
  const key = resolve(map, target);
  if (!key) return { error: "not_found", target, suggestions: search(map, target, { limit: 5 }) };
  const block = (id: string) => map.blocks.find((b) => b.id === id)!;
  const ref = (id: string): Ref => ({ id, title: block(id)?.title ?? id });
  const trailOf = (id: string | undefined) => (id ? block(id).trail.map(ref) : []);
  const fnByKey = new Map(map.functions.map((f) => [f.key, f]));
  const abs = (repo: string, path: string) => (map.repos[repo]?.root ? join(map.repos[repo].root!, path) : null);
  const fnLine = (k: string) => { const f = fnByKey.get(k); return f ? { key: k, name: f.name, path: f.path, line: f.line } : { key: k, name: k.split("#").pop()!, path: "", line: 0 }; };

  if (key.startsWith("node:")) {
    const b = block(key.slice(5));
    return {
      type: "block", key, title: b.title, link: b.link, where: trailOf(b.id), block: b,
      notes: map.notes.filter((n) => n.block === b.id), parents: b.parents.map(ref),
      children: b.children.map((id) => ({ ...ref(id), summary: block(id)?.summary ?? "" })),
      files: b.files.flatMap((k) => { const f = map.files.find((x) => x.key === k); return f ? [{ key: k, repo: f.repo, path: f.path, lines: f.lines, doc: f.doc }] : []; }),
      functions: b.functions.flatMap((k) => { const f = fnByKey.get(k); return f ? [{ key: k, name: f.name, path: f.path, line: f.line, end: f.end, doc: f.doc }] : []; }),
      tours: b.tours.map((v) => { const t = map.tours.find((x) => x.id === v.tour)!; return { tour: t.id, title: t.title, step: v.step, stepTitle: t.steps[v.step - 1].title }; }),
    };
  }
  if (key.startsWith("file:")) {
    const f = map.files.find((x) => x.key === key)!;
    return {
      type: "file", key, title: f.path, link: f.link, where: trailOf(f.blocks[0]), file: f, blocks: f.blocks.map(ref),
      notes: map.notes.filter((n) => n.anchors.some((a) => a === key || (a.startsWith("fn:") && fnByKey.get(a)?.file === key))),
      functions: f.functions.flatMap((k) => { const x = fnByKey.get(k); return x ? [{ key: k, name: x.name, line: x.line, end: x.end, doc: x.doc, exported: x.exported }] : []; }),
      absolutePath: abs(f.repo, f.path),
    };
  }
  if (key.startsWith("fn:")) {
    const f = fnByKey.get(key)!;
    return {
      type: "function", key, title: `${f.name}()`, link: f.link, where: trailOf(f.blocks[0]), function: f, blocks: f.blocks.map(ref),
      notes: map.notes.filter((n) => n.anchors.includes(key)), calls: f.calls.map(fnLine), calledBy: f.calledBy.map(fnLine),
      absolutePath: abs(f.repo, f.path),
    };
  }
  if (key.startsWith("note:")) {
    const n = map.notes.find((x) => x.id === key.slice(5))!;
    return { type: "note", key, title: cut(n.text, 80), link: n.link, where: trailOf(n.block), note: n, block: ref(n.block) };
  }
  const [, id, n] = key.match(/^tour:([^/]+)(?:\/(\d+))?$/)!;
  const t = map.tours.find((x) => x.id === id)!;
  if (!n) return { type: "tour", key, title: t.title, link: t.link, where: [], tour: t };
  const s = t.steps[Number(n) - 1];
  return { type: "step", key, title: s.title, link: s.link, where: [{ id: t.id, title: t.title }], tour: t, step: s };
}

// ───────────── as text, for a person or an assistant to read ─────────────

const HIT_LABEL: Record<HitType, string> = { block: "block", file: "file", function: "function", note: "note", tour: "tour", step: "tour stop" };

export function formatQuery(r: QueryResult): string {
  if (!r.hits.length) return `Nothing on the map "${r.map.title}" matches "${r.query}".`;
  const lines = [`${r.count} on the map "${r.map.title}" for "${r.query}":`, ""];
  r.hits.forEach((h, i) => {
    lines.push(`${i + 1}. [${HIT_LABEL[h.type]}] ${h.title}${h.where && h.where !== h.title ? `  (${h.where})` : ""}`);
    if (h.summary) lines.push(`   ${cut(h.summary, 160)}`);
    lines.push(`   fraktul show ${h.key}${h.path ? `   ${h.path}${h.line ? `:${h.line}` : ""}` : ""}`);
  });
  return lines.join("\n");
}

export function formatShow(r: ShowResult | ShowMiss): string {
  if ("error" in r) {
    return [`Nothing on the map is "${r.target}".`, ...(r.suggestions.length ? ["", "Did you mean:", ...r.suggestions.map((h) => `  ${h.key}  ${h.title}`)] : [])].join("\n");
  }
  const out: string[] = [];
  const where = r.where.length ? r.where.map((x) => x.title).join(" › ") : "";
  const list = (title: string, items: string[]) => { if (items.length) out.push("", `${title}:`, ...items.map((x) => `  ${x}`)); };
  const notes = (ns: MapNote[]) => list("Notes", ns.map((n) => `${n.kind}: ${n.text}${n.anchors.length ? ` (${n.anchors.join(", ")})` : ""}`));
  if (r.type === "block") {
    const b = r.block;
    out.push(`${b.title}  [block ${b.id}${b.kind ? `, ${b.kind}` : ""}${b.status ? `, ${b.status}` : ""}]`, `Where: ${where}${b.repo ? `   Repo: ${b.repo}` : ""}`, `Defined in: ${b.source}`);
    if (b.summary) out.push("", b.summary);
    notes(r.notes);
    list("Inside it", r.children.map((c) => `${c.id}: ${c.title}${c.summary ? `. ${cut(c.summary, 120)}` : ""}`));
    list("Shown in", r.parents.map((p) => `${p.id}: ${p.title}`));
    list("Files", r.files.map((f) => `${f.repo}:${f.path} (${f.lines} lines)${f.doc ? `. ${cut(f.doc, 100)}` : ""}`));
    list("Functions", r.functions.map((f) => `${f.name}() ${f.path}:${f.line}-${f.end}${f.doc ? `. ${cut(f.doc, 100)}` : ""}`));
    if (b.data.length || b.docs.length) list("Data and docs", [...b.data, ...b.docs]);
    list("On tours", r.tours.map((t) => `${t.title}, stop ${t.step}: ${t.stepTitle}  (fraktul show tour:${t.tour}/${t.step})`));
    if (b.diagram) out.push("", "Diagram:", ...b.diagram.split("\n").map((l) => `  ${l}`));
    if (b.missing.length) list("Not found on the build machine", b.missing);
  } else if (r.type === "file") {
    const f = r.file;
    out.push(`${f.path}  [file in ${f.repo}, ${f.lines} lines]`, `Where: ${where || "(no block names it)"}`, `On disk: ${r.absolutePath ?? "(not on this machine, or a public map)"}`);
    if (f.doc) out.push("", f.doc);
    notes(r.notes);
    list("Blocks", r.blocks.map((b) => `${b.id}: ${b.title}`));
    list("Functions", r.functions.map((x) => `${x.name}() lines ${x.line}-${x.end}${x.exported ? ", exported" : ""}${x.doc ? `. ${cut(x.doc, 100)}` : ""}`));
    list("Imports", f.imports);
    list("Imported by", f.importedBy);
  } else if (r.type === "function") {
    const f = r.function;
    out.push(`${f.name}(${f.params})  [function in ${f.repo}:${f.path}, lines ${f.line}-${f.end}${f.exported ? ", exported" : ""}]`, `Where: ${where || "(no block names it)"}`, `On disk: ${r.absolutePath ? `${r.absolutePath}:${f.line}` : "(not on this machine, or a public map)"}`);
    if (f.doc) out.push("", f.doc);
    notes(r.notes);
    list("Calls", r.calls.map((c) => `${c.name}() ${c.path}:${c.line}`));
    list("Called by", r.calledBy.map((c) => `${c.name}() ${c.path}:${c.line}`));
    out.push("", ...(f.code ? ["Source:", ...f.code.split("\n").map((l, i) => `${String(f.line + i).padStart(5)}  ${l}`)] : ["Source: not in this map (a public build, or a private repo)."]));
  } else if (r.type === "note") {
    out.push(`${r.note.kind}: ${r.note.text}`, `On block: ${r.block.id} (${r.block.title})   Where: ${where}`);
    list("About", r.note.anchors);
  } else {
    const t = r.tour;
    out.push(`${t.title}  [tour ${t.id}, ${t.steps.length} stops${t.narrated ? `, narrated, ${Math.round(t.seconds)} s` : ""}]`, t.summary);
    const steps = r.type === "step" ? [r.step] : t.steps;
    for (const s of steps) out.push("", `${s.n}. ${s.title}  (view ${s.view}${s.focus.length ? `, focus ${s.focus.join(", ")}` : ""})`, `   ${s.text}`, ...(s.say ? [`   Says: ${s.say}`] : []));
  }
  out.push("", `Link: #${r.link}`);
  return out.join("\n");
}
