// `fraktul query` and `fraktul show`: find things on a map, and everything the map knows about one of them. Everything
// here works on a MapJson alone, so a map read from fraktul.json (--from) and one worked out from the model (--model)
// give the same answers. Frontdesk ranks with the same recipe in its own code, so results feel the same there.

import { join } from "node:path";
import type { MapBlock, MapFile, MapFunction, MapJson, MapNote, MapRequirement, MapStep, MapTour } from "./mapjson.ts";

export type HitType = "block" | "file" | "function" | "note" | "tour" | "step" | "requirement";
export const HIT_TYPES: HitType[] = ["block", "file", "function", "note", "tour", "step", "requirement"];

export type Hit = {
  type: HitType;
  /** node:<id> | file:... | fn:... | note:<note id> | req:<id> | tour:<id> | tour:<id>/<n>. Pass it to `fraktul show`. */
  key: string;
  title: string;
  /** At most 300 characters: a block's summary, a file's or function's doc, a note's text, a tour's summary, a step's text. */
  summary: string;
  /** Higher is better. Only the order matters. */
  score: number;
  /** The block it belongs to (itself for a block; the first of `blocks` for code; the view for a step), or null. */
  block: string | null;
  repo: string | null;
  /** Repo-relative path for a file, function or requirement, else null. */
  path: string | null;
  /** First line for a function, the line a requirement is on, else null. */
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
  | { type: "requirement"; key: string; title: string; link: string; where: Ref[]; requirement: MapRequirement; blocks: Ref[];
      steps: { tour: string; title: string; step: number; stepTitle: string }[]; absolutePath: string | null }
  | { type: "note"; key: string; title: string; link: string; where: Ref[]; note: MapNote; block: Ref };
export type ShowMiss = { error: "not_found"; target: string; suggestions: Hit[] };

// ───────────── ranking ─────────────
//
// A question in speech ("how does the coding database work out a fee") names a place and a topic. On a big map the
// place's words are on hundreds of things and the topic's word on a few, so each word counts by how rare it is on
// the map (inverse document frequency). A word is matched as a whole word with its endings ("fees", "corrected"),
// so "fee" does not find "feedback" first; a name in code is read as words ("scrubPhi" is "scrub phi"), as the map
// page's search does; a hyphenated name ("gpt-6-luna") counts as one; and how a question is asked picks the kind of
// note it wants ("why" a decision, "what breaks" a gotcha). Frontdesk's map search uses the same recipe.

/**
 * Words that say how a question is asked, not what it is about, small words of speech among them ("why did we
 * pick"): on a big map each matches hundreds of things. Dropped while other words remain.
 */
const FILLER = new Set((
  "the a an of in on to for and or is are was were be been being do does did done how what whats where why which who when " +
  "show me about work works working play tour tell explain explains walk through us we our i you your it its this that these those " +
  "there here can could would should will with from by at as so just please s t out up still not yet any some " +
  "pick picked picks chose chosen choose decide decided miss misses missed"
).split(" "));

/** "built" in "not built" asks for a kind of note (a to-do, noteIntent), it does not name a topic. */
const AFTER_NOT = new Set("built done finished made".split(" "));

export function wordsOf(query: string): string[] {
  const all = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const kept = all.filter((w, i) => !FILLER.has(w) && !(AFTER_NOT.has(w) && (all[i - 1] === "not" || all[i - 1] === "yet")));
  return kept.length ? kept : all;
}

/**
 * The kind of note a question is after, from how it is asked: "why did we pick X" wants a decision, "what is not
 * built" a to-do, "what breaks" a gotcha, "what is still open" a question; null when it does not say. Not the
 * word "decision" itself, which often names a place ("the decision model").
 */
export function noteIntent(query: string): MapNote["kind"] | null {
  const t = query.toLowerCase();
  if (/\b(?:why|pick(?:ed|s)?|chose|chosen|choose|decided?|rejected|instead of)\b/.test(t)) return "decision";
  if (/\b(?:not (?:yet )?built|unbuilt|to-?dos?|left to (?:do|build)|missing|not done|unfinished)\b/.test(t)) return "todo";
  if (/\b(?:gotchas?|miss(?:es|ed)?|wrong|risks?|traps?|pitfalls?|break(?:s|ing)?|fail(?:s|ing|ures?)?|careful)\b/.test(t)) return "gotcha";
  if (/\b(?:open questions?|unknowns?|undecided|unsure|still open)\b/.test(t)) return "question";
  return null;
}

/** Hyphenated, dotted or underscored names in a query ("gpt-6-luna", "phi.ts"): a field holding one whole counts it as a name. */
const compounds = (query: string) => [...query.toLowerCase().matchAll(/[\p{L}\p{N}]+(?:[-._][\p{L}\p{N}]+)+/gu)].map((m) => m[0]);

/**
 * Runs of two or more words the query names together ("the Teams bot", "date of service"), with at most one filler
 * word between them: a title that is exactly one of them names what the question is about.
 */
function namedRuns(query: string): string[] {
  const all = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const runs = new Set<string>();
  for (let i = 0; i < all.length; i++) {
    if (FILLER.has(all[i])) continue;
    for (let j = i + 1; j < all.length; j++) {
      if (FILLER.has(all[j])) { if (FILLER.has(all[j - 1])) break; continue; }
      const run = all.slice(i, j + 1);
      runs.add(run.join(" "));
      runs.add(run.filter((w) => !FILLER.has(w)).join(" "));
    }
  }
  return [...runs];
}

/** "scrubPhi" and "scrub_phi" read as "scrub phi", so a query in words finds a name in code (as the map page's search does). */
export const spaced = (s: string) => s.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2").replace(/_+/g, " ");

/** Endings a query word may lose or gain and still be the same word ("corrections", "correcting", "corrected"). */
const ENDINGS = ["ions", "ion", "ings", "ing", "ers", "er", "es", "ed", "s"];
const ENDING = "(?:s|es|ed|d|ing|ings|ion|ions|er|ers|ly)?";
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const B = "(?:^|[^\\p{L}\\p{N}])";

/**
 * Whether `word` may lose `ending`: the stem left must have 4 letters or more, but a short plural loses its "s"
 * down to 3 ("fees" is "fee", "bots" "bot"), unless it is not a plural ("class", "status", "analysis").
 */
function endsWithEnding(word: string, ending: string): boolean {
  if (!word.endsWith(ending)) return false;
  if (ending === "s") return word.length >= 4 && !/(?:ss|us|is)$/.test(word);
  return word.length - ending.length >= 4;
}

type Matcher = { stem: string; whole: RegExp; start: RegExp };
function matcher(word: string): Matcher {
  const ending = ENDINGS.find((e) => endsWithEnding(word, e));
  const stem = ending ? word.slice(0, -ending.length) : word;
  return {
    stem,
    // A short stem takes only a plural: "fee" is "fees", never "feed" or "feeing".
    whole: new RegExp(`${B}(?:${esc(word)}|${esc(stem)}${stem.length < 4 ? "(?:s|es)?" : ENDING})(?![\\p{L}\\p{N}])`, "u"),
    start: new RegExp(`${B}${esc(stem)}`, "u"),
  };
}

type Field = {
  /** Lowercased, and a name in code also spelled as words. */
  text: string;
  weight: number;
  /** A title, name or id: the whole of it equal to the query adds 10. */
  name?: boolean;
  /** Where the thing sits (the titles above it): adds to the score, but a thing must match a word in its own fields. */
  place?: boolean;
};
type WordHit = { score: number; own: boolean; whole: boolean };

/**
 * A word's score in one field: the field's weight times 1.5 as a whole word (with its endings), 0.75 at the start
 * of a longer word ("feedback" for "fee"), 0.4 inside a word, 0 when it is not there.
 */
function wordScore(m: Matcher, f: Field): { score: number; whole: boolean } {
  if (!f.text.includes(m.stem)) return { score: 0, whole: false };
  if (m.whole.test(f.text)) return { score: f.weight * 1.5, whole: true };
  // A short word is only itself: "fee" in "feedback" or "bot" in "both" is another word.
  if (m.stem.length < 4) return { score: 0, whole: false };
  return { score: f.weight * (m.start.test(f.text) ? 0.75 : 0.4), whole: false };
}

function wordHits(words: Matcher[], fields: Field[]): WordHit[] {
  return words.map((m) => {
    const best: WordHit = { score: 0, own: false, whole: false };
    for (const f of fields) {
      const s = wordScore(m, f);
      if (!s.score) continue;
      best.score = Math.max(best.score, s.score);
      if (!f.place) { best.own = true; if (s.whole) best.whole = true; }
    }
    return best;
  });
}

/**
 * How much each word counts, from how many of the map's things have it as a whole word: the rarest word of the
 * query counts fully and a word on nearly everything about a quarter, so a one-word query ranks as it always did.
 */
function wordWeights(matching: number[], total: number): number[] {
  const raw = matching.map((n) => 0.25 + 0.75 * Math.max(0, Math.log((total + 1) / (n + 1)) / Math.log(total + 1)));
  const top = Math.max(...raw);
  return raw.map((w) => (total < 2 || top <= 0 ? 1 : w / top));
}

/** "Coding database (rs-rl-code-data)" is named "coding database": a title's last part in brackets only says where. */
const withoutBrackets = (t: string) => t.replace(/\s*\([^()]*\)\s*$/, "").trim();

function scoreOf(hits: WordHit[], weights: number[], whole: string, runs: string[], phrases: string[], fields: Field[]): number {
  if (!hits.some((h) => h.own)) return 0;
  let total = 0, matched = 0;
  hits.forEach((h, i) => { if (h.score) { matched++; total += h.score * weights[i]; } });
  // Every word there, the more the better: a thing that has the place and the topic beats one with a longer
  // title that only names the place.
  if (matched === hits.length) total += Math.min(11, 3 + 2 * hits.length);
  const named = (t: string) => fields.some((f) => f.name && (f.text === t || withoutBrackets(f.text) === t));
  if (named(whole)) total += 10;
  // A title that is the words the question names together, when it has every word: "the Teams bot" is the block
  // "Teams bot", but "the coding database ... a fee" is not the coding database, which never says "fee".
  else if (matched === hits.length && runs.some(named)) total += 5;
  // "gpt-6-luna" as one name, not three words that each match elsewhere; more when the thing starts with it.
  if (phrases.some((p) => fields.some((f) => !f.place && f.text.includes(p)))) {
    total += 5;
    if (phrases.some((p) => fields[0].text.slice(0, 60).includes(p))) total += 3;
  }
  return total;
}

const ORDER: HitType[] = ["block", "tour", "note", "requirement", "step", "file", "function"];
const BONUS: Record<HitType, number> = { block: 2, tour: 2, note: 1, requirement: 1, step: 0, file: 0, function: 0 };
const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);

type Candidate = { type: HitType; hit: Omit<Hit, "type" | "score">; fields: Field[]; bonus: number; noteKind?: MapNote["kind"] };

/**
 * Every block, tour, stop, note, file and function, with the fields a query is matched against. Besides its own
 * words each is matched (weight 1) against where it sits, the titles above it: "fees in the coding database"
 * then finds the price look-up inside the coding database before the coding database itself.
 */
function candidates(map: MapJson): Candidate[] {
  const blocks = new Map(map.blocks.map((b) => [b.id, b]));
  const repoTitle = (r: string | null) => (r ? map.repos[r]?.title ?? r : "");
  const above = (id: string | null | undefined, self: boolean) => {
    const b = id ? blocks.get(id) : undefined;
    return b ? (self ? b.trail : b.trail.slice(0, -1)).map((x) => blocks.get(x)?.title ?? x).join(" › ") : "";
  };
  const code = (s: string) => { const w = spaced(s); return w === s ? s : `${s} ${w}`; };
  // A name in code as it is written and as words, two name fields: the query "createOrder" is still the whole name.
  const named = (s: string, weight: number): Field[] => { const w = spaced(s); return w === s ? [{ text: s, weight, name: true }] : [{ text: s, weight, name: true }, { text: w, weight, name: true }]; };
  const out: Candidate[] = [];
  const add = (type: HitType, hit: Omit<Hit, "type" | "score">, fields: Field[], bonus = BONUS[type], noteKind?: MapNote["kind"]) =>
    out.push({ type, hit: { ...hit, summary: cut(hit.summary, 300) }, fields: fields.filter((f) => f.text).map((f) => ({ ...f, text: f.text.toLowerCase() })), bonus, noteKind });
  for (const b of map.blocks) add("block", { key: b.key, title: b.title, summary: b.summary, block: b.id, repo: b.repo, path: null, line: null, link: b.link, where: trailText(map, b) },
    [{ text: b.title, weight: 5, name: true }, { text: b.id, weight: 5, name: true }, { text: b.summary, weight: 2 }, { text: b.sequence ?? "", weight: 1 }, { text: (b.requirements ?? []).join(" "), weight: 1 }, { text: above(b.id, false), weight: 1, place: true }]);
  for (const t of map.tours) {
    add("tour", { key: `tour:${t.id}`, title: t.title, summary: t.summary, block: null, repo: null, path: null, line: null, link: t.link, where: t.section ?? "Tours" },
      [{ text: t.title, weight: 5, name: true }, { text: t.id, weight: 5, name: true }, { text: t.summary, weight: 2 }, { text: t.section ?? "", weight: 1, place: true }]);
    for (const s of t.steps) add("step", { key: `tour:${t.id}/${s.n}`, title: s.title, summary: s.text, block: s.view, repo: blocks.get(s.view)?.repo ?? null, path: null, line: null, link: s.link, where: t.title },
      [{ text: s.title, weight: 2 }, { text: s.text, weight: 1 }, { text: s.say ?? "", weight: 1 }, { text: [s.screen?.title, s.screen?.text, s.ends].filter(Boolean).join(" "), weight: 1 }, { text: (s.requirements ?? []).join(" "), weight: 1 }, { text: t.title, weight: 1, place: true }]);
  }
  for (const n of map.notes) add("note", { key: `note:${n.id}`, title: cut(n.text, 80), summary: n.text, block: n.block, repo: blocks.get(n.block)?.repo ?? null, path: null, line: null, link: n.link, where: blocks.get(n.block)?.title ?? n.block },
    [{ text: n.text, weight: 3 }, { text: above(n.block, true), weight: 1, place: true }], BONUS.note, n.kind);
  for (const r of map.requirements ?? []) add("requirement", { key: r.key, title: `${r.id} ${r.title}`.trim(), summary: onMap(r), block: r.blocks[0] ?? null, repo: r.repo, path: r.path, line: r.line, link: r.link, where: repoTitle(r.repo) },
    [{ text: r.id, weight: 5, name: true }, { text: r.title, weight: 4, name: true }, { text: above(r.blocks[0], true), weight: 1, place: true }]);
  for (const f of map.files) add("file", { key: f.key, title: f.path, summary: f.doc, block: f.blocks[0] ?? null, repo: f.repo, path: f.path, line: null, link: f.link, where: repoTitle(f.repo) },
    [...named(f.path.split("/").pop()!, 5), { text: code(f.path), weight: 3 }, { text: f.doc, weight: 2 }, { text: above(f.blocks[0], true), weight: 1, place: true }]);
  for (const f of map.functions) add("function", { key: f.key, title: `${f.name}()`, summary: f.doc, block: f.blocks[0] ?? null, repo: f.repo, path: f.path, line: f.line, link: f.link, where: f.path },
    [...named(f.name, 5), { text: code(f.path), weight: 3 }, { text: f.doc, weight: 2 }, { text: above(f.blocks[0], true), weight: 1, place: true }], f.exported ? 0.3 : 0);
  return out;
}

/** The map's things that match the words, best first. */
export function search(map: MapJson, query: string, opts: { kinds?: HitType[]; limit?: number } = {}): Hit[] {
  const words = wordsOf(query);
  if (!words.length) return [];
  const whole = query.trim().toLowerCase();
  const kinds = new Set(opts.kinds?.length ? opts.kinds : HIT_TYPES);
  const phrases = compounds(query);
  const runs = namedRuns(query);
  const intent = noteIntent(query);
  const matchers = words.map(matcher);
  // Every word in every thing first: how many things have a word decides how much it counts.
  const all = candidates(map).map((c) => ({ c, hits: wordHits(matchers, c.fields) }));
  const weights = wordWeights(words.map((_, i) => all.filter((x) => x.hits[i].whole).length), all.length);
  const out: Hit[] = [];
  for (const { c, hits } of all) {
    if (!kinds.has(c.type)) continue;
    const s = scoreOf(hits, weights, whole, runs, phrases, c.fields);
    // A note of the kind the question asks for comes before one that only shares its words.
    const asked = intent && c.noteKind === intent ? 4 : 0;
    if (s) out.push({ type: c.type, ...c.hit, score: Math.round((s + c.bonus + asked) * 100) / 100 });
  }
  out.sort((a, b) => b.score - a.score || ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || a.title.length - b.title.length);
  return out.slice(0, opts.limit ?? 10);
}

export function query(map: MapJson, q: string, opts: { kinds?: HitType[]; limit?: number } = {}): QueryResult {
  const hits = search(map, q, opts);
  return { query: q, map: { title: map.title, root: map.root, built: map.built }, count: hits.length, hits };
}

// ───────────── one thing ─────────────

/** Where a requirement stands on the map, in a few words. */
const onMap = (r: MapRequirement) => {
  const n = r.blocks.length + r.steps.length;
  return n ? `Named in ${n} place${n === 1 ? "" : "s"} on the map.` : r.reason ? `Left off the map on purpose: ${r.reason}` : "Not on the map yet: no block or tour stop names it.";
};
const trailText = (map: MapJson, b: MapBlock) => b.trail.map((id) => map.blocks.find((x) => x.id === id)?.title ?? id).join(" › ");

/**
 * The key a target names: any Hit key, else a block id, `tour:<id>[/<n>]`, `note:<id>`, `[<repo>:]<path>#<function>`,
 * `[<repo>:]<path>`, a requirement as `req:<id>` or its id, tried in that order. A path without a repo is looked for in every repo, in the map's order.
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
  const req = t.replace(/^req:/, "").toLowerCase();
  const found = map.requirements?.find((r) => `req:${r.id}` === t || r.id === t) ?? map.requirements?.find((r) => r.id.toLowerCase() === req);
  if (found) return found.key;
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
  if (key.startsWith("req:")) {
    const r = map.requirements!.find((x) => x.key === key)!;
    return {
      type: "requirement", key, title: `${r.id} ${r.title}`.trim(), link: r.link, where: trailOf(r.blocks[0]), requirement: r, blocks: r.blocks.map(ref),
      steps: r.steps.map((v) => { const t = map.tours.find((x) => x.id === v.tour)!; return { tour: t.id, title: t.title, step: v.step, stepTitle: t.steps[v.step - 1].title }; }),
      absolutePath: abs(r.repo, r.path),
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

const HIT_LABEL: Record<HitType, string> = { block: "block", file: "file", function: "function", note: "note", tour: "tour", step: "tour stop", requirement: "requirement" };

/** What a person sees at a tour stop, where it leads and how it ends, when the map says. */
const seen = (s: MapStep) => [
  ...(s.screen ? [`   Shows: ${s.screen.title ? `${s.screen.title}: ` : ""}"${s.screen.text}"${s.screen.choices?.length ? `  [${s.screen.choices.join("] [")}]` : ""}`] : []),
  ...s.branches.map((b) => `   Or: ${b.label} (goes to ${b.to})`), ...(s.ends ? [`   Ends: ${s.ends}`] : []),
];
/** The requirements a tour stop comes from, or nothing. */
const named = (ids: string[] | undefined) => (ids?.length ? [`   From: ${ids.join(", ")}`] : []);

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

/** "(12 lines)", or nothing for a file with no lines to count (a PDF, an image, a zip). */
const lineCount = (n: number, before: string, after: string) => (n ? `${before}${n} ${n === 1 ? "line" : "lines"}${after}` : "");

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
    list("Requirements", (b.requirements ?? []).map((x) => `${x}  (fraktul show req:${x})`));
    list("Inside it", r.children.map((c) => `${c.id}: ${c.title}${c.summary ? `. ${cut(c.summary, 120)}` : ""}`));
    list("Shown in", r.parents.map((p) => `${p.id}: ${p.title}`));
    list("Files", r.files.map((f) => `${f.repo}:${f.path}${lineCount(f.lines, " (", ")")}${f.doc ? `. ${cut(f.doc, 100)}` : ""}`));
    list("Functions", r.functions.map((f) => `${f.name}() ${f.path}:${f.line}-${f.end}${f.doc ? `. ${cut(f.doc, 100)}` : ""}`));
    if (b.data.length || b.docs.length) list("Data and docs", [...b.data, ...b.docs]);
    list("On tours", r.tours.map((t) => `${t.title}, stop ${t.step}: ${t.stepTitle}  (fraktul show tour:${t.tour}/${t.step})`));
    if (b.sequence) out.push("", "Sequence:", ...b.sequence.split("\n").map((l) => `  ${l}`));
    if (b.diagram) out.push("", "Diagram:", ...b.diagram.split("\n").map((l) => `  ${l}`));
    if (b.missing.length) list("Not found on the build machine", b.missing);
  } else if (r.type === "file") {
    const f = r.file;
    out.push(`${f.path}  [file in ${f.repo}${lineCount(f.lines, ", ", "")}]`, `Where: ${where || "(no block names it)"}`, `On disk: ${r.absolutePath ?? "(not on this machine, or a public map)"}`);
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
  } else if (r.type === "requirement") {
    const q = r.requirement;
    out.push(`${r.title}  [requirement in ${q.repo}:${q.path}, line ${q.line}]`, `On disk: ${r.absolutePath ? `${r.absolutePath}:${q.line}` : "(not on this machine, or a public map)"}`, "", onMap(q));
    list("Blocks", r.blocks.map((b) => `${b.id}: ${b.title}`));
    list("Tour stops", r.steps.map((t) => `${t.title}, stop ${t.step}: ${t.stepTitle}  (fraktul show tour:${t.tour}/${t.step})`));
  } else if (r.type === "note") {
    out.push(`${r.note.kind}: ${r.note.text}`, `On block: ${r.block.id} (${r.block.title})   Where: ${where}`);
    list("About", r.note.anchors);
  } else {
    const t = r.tour;
    out.push(`${t.title}  [tour ${t.id}, ${t.steps.length} stops${t.narrated ? `, narrated, ${Math.round(t.seconds)} s` : ""}]`, t.summary, ...(t.for || t.goal ? [`For: ${[t.for, t.goal].filter(Boolean).join(". Goal: ")}`] : []));
    const steps = r.type === "step" ? [r.step] : t.steps;
    for (const s of steps) out.push("", `${s.n}. ${s.title}  (view ${s.view}${s.focus.length ? `, focus ${s.focus.join(", ")}` : ""})`, `   ${s.text}`, ...seen(s), ...(s.say ? [`   Says: ${s.say}`] : []), ...named(s.requirements));
  }
  out.push("", `Link: #${r.link}`);
  return out.join("\n");
}
