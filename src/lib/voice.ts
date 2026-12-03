// Narration audio that a project commits: one MP3 per step, rewritten only when what it would say changed. The text is
// split here, not in the Python renderer, so the hash that decides whether a step is spoken again covers exactly what
// the renderer is given.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { PLAIN_ID, tourIdErrors, type Model, type Tour, type TourStep } from "./model.ts";

/** How the renderer mixes and encodes a step. Part of every step's hash: change one and every step is spoken again. */
export const RENDER = {
  /** Bump when voice/render.py puts a step together differently. */
  version: 1,
  rate: 24000,
  /** Pause after each sentence, seconds. */
  gap: 0.32,
  /** Extra pause where a cue moves the map, so the eye can follow. */
  cue_gap: 0.18,
  /** ffmpeg output options. No tags and no encoder version in the file, so the same audio gives the same bytes. */
  encoder: ["-map_metadata", "-1", "-bitexact", "-ac", "1", "-b:a", "64k"],
};

export const DEFAULT_VOICE = { model: "mlx-community/Kokoro-82M-bf16", voice: "af_heart", speed: 1 };

/** A step's narration as the renderer takes it: a cue moves the highlight, a line is one sentence spoken on its own. */
export type Line = { cue: string[] } | { caption: string; speak: string };
export type StepAudio = { file: string; duration: number; cues: { t: number; focus: string[] }[]; captions: { t: number; end: number; text: string }[]; hash?: string; words?: string };
export type Manifest = { tours: Record<string, { voice: string; model: string; steps: Record<string, StepAudio> }> };
export type RenderJob = { model: string; voice: string; speed: number; render: typeof RENDER; out: string; manifest: string; steps: { tour: string; step: string; lines: Line[] }[] };

// Python's \b, which counts any letter or digit as part of a word (JavaScript's counts only ASCII ones).
const W = "[\\p{L}\\p{N}_]";
const B = `(?:(?<=${W})(?!${W})|(?<!${W})(?=${W}))`;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function sentences(text: string): string[] {
  const t = text.replace(/\s+/g, " ").trim();
  return t ? t.split(/(?<=[.!?:;])\s+(?=["'(A-Z0-9])/).map((p) => p.trim()).filter(Boolean) : [];
}

/** Split at cues, `[[box, other]]`: [cue or null, the text that follows it]. */
function chunks(text: string): [string[] | null, string][] {
  const out: [string[] | null, string][] = [];
  let cue: string[] | null = null, pos = 0;
  for (const m of text.matchAll(/\[\[([^\]]*)\]\]/g)) {
    out.push([cue, text.slice(pos, m.index)]);
    cue = m[1].split(",").map((c) => c.trim()).filter(Boolean);
    pos = m.index + m[0].length;
  }
  out.push([cue, text.slice(pos)]);
  return out.filter(([c, t]) => c !== null || t.trim());
}

/**
 * Two- and three-letter words written in capitals for weight ("do NOT", "NO data"): words, not letters. "AI", "ID",
 * "UI" or "US" are not here, so they are spelled.
 */
const CAPITAL_WORDS = new Set((
  "NO DO GO SO TO IN ON OR IF IS BE WE MY UP BY OF ME HE AN AT AS AM " +
  "AND ALL ANY ARE CAN HAS HAD WAS MAY WAY THAT WHAT THAN SAME LAST EACH WHY TRY"
).split(" "));
const VOWEL = /[AEIOU]/;
/** Two consonants a word may start with and still be read as a word: "STAR", "PRO", "SHA". */
const ONSET = /^(?:BL|BR|CH|CL|CR|DR|FL|FR|GL|GR|KN|PH|PL|PR|SC|SH|SK|SL|SM|SN|SP|ST|SW|TH|TR|TW|WH|WR)/;

/**
 * Whether Kokoro can read an acronym as a word and be right: three letters or more, with a vowel, no three consonants
 * in a row, and a start a word could have ("ZEN", "BRIEF", "TOML"). "CPT", "HTTP", "PHI" ("fy"), "SDK" are not. When it
 * gets it wrong anyway ("SOW" is a pig), `say_as` says what it is.
 */
function pronounceable(w: string): boolean {
  if (w.length < 3 || !VOWEL.test(w)) return false;
  if (/[^AEIOUY]{3}/.test(w.replace(/Y(?=[^AEIOU]|$)/g, "I"))) return false;
  // The last letter is the one to read after an I or a Y: "PHI" and "SPY" sound like other words, "TIE" does not.
  if (/^[^AEIOU]{2}/.test(w) && !ONSET.test(w)) return false;
  return !/^[^AEIOU]+[IY]$/.test(w);
}

/** One letter as Kokoro should say it: a capital A alone is the article ("uh"); "eh" is always the letter. */
const letter = (c: string) => (c === "A" ? "eh" : c);

/**
 * Acronyms Kokoro would misread, spelled letter by letter: a word of 2 to 5 capitals that has an A ("BAA", "API": a
 * lone A is read as "uh") or that cannot be read as a word ("CPT", "PHI"); a plural keeps its s with the last letter
 * ("IDs" is "I D's": "I Ds" says "I dee ess"). Letters a sentence already spells ("B A A", "I Ds") get the same. A
 * lone capital A (the article) and words such as "NOT" are left as they are.
 */
export function spellAcronyms(s: string): string {
  // First the letters a sentence already spells, two or more single capitals in a row: "B A A review", "G A", "trace
  // I Ds". A first A of only two ("A T-shirt", "A B-tree", "A C library") is the article.
  s = s.replace(new RegExp(`${B}[A-Z](?: [A-Z])*(?: [A-Z]s)?${B}(?![-'])`, "gu"), (run) => {
    const parts = run.split(" ");
    if (parts.length < 2) return run;
    return parts.map((p, i) => (p.length === 2 ? `${letter(p[0])}'s` : i === 0 && parts.length === 2 ? p : letter(p))).join(" ");
  });
  return s.replace(new RegExp(`${B}([A-Z]{2,5})(s?)${B}`, "gu"), (all, caps: string, plural: string) => {
    if (!plural && CAPITAL_WORDS.has(caps)) return all;
    if (!caps.includes("A") && pronounceable(caps)) return all;
    return `${[...caps].map(letter).join(" ")}${plural ? "'s" : ""}`;
  });
}

/**
 * What the voice is given for a sentence: `say_as` words replaced, acronyms spelled (spellAcronyms), codes read digit
 * by digit, symbols in words. `say_as` comes first, so it is the way to say an acronym any other way.
 */
export function spoken(s: string, sayAs: Record<string, string> = {}): string {
  // What say_as wrote is kept from spellAcronyms (between \uE000 and \uE001): "A PDF" with PDF as "P D F" is not "eh P D F".
  for (const [k, v] of Object.entries(sayAs)) s = s.replace(new RegExp(`${B}${escape(k)}${B}`, "gu"), () => `\uE000${v}\uE001`);
  s = s.split(/(\uE000[^\uE001]*\uE001)/u).map((part, i) => (i % 2 ? part : spellAcronyms(part))).join("").replace(/[\uE000\uE001]/gu, "");
  // 77427 → 7 7 4 2 7, G2212 → G 2 2 1 2. Years stay years.
  s = s.replace(new RegExp(`${B}[A-Z]?\\p{Nd}{4,5}${B}`, "gu"), (w) => (/^(19|20)\d\d$/.test(w) ? w : [...w].join(" ")));
  return s.replaceAll("→", " to ").replaceAll("×", " times ").replaceAll("≥", " at least ").replaceAll("–", " to ");
}

export function linesOf(say: string, sayAs: Record<string, string> = {}): Line[] {
  const lines: Line[] = [];
  for (const [cue, text] of chunks(say)) {
    if (cue) lines.push({ cue });
    for (const s of sentences(text)) lines.push({ caption: s, speak: spoken(s, sayAs) });
  }
  return lines;
}

export function voiceOf(m: Model, t: Tour, override?: string): typeof DEFAULT_VOICE {
  return { ...DEFAULT_VOICE, ...(m.voice ?? {}), ...(t.voice ?? {}), ...(override ? { voice: override } : {}) } as typeof DEFAULT_VOICE;
}

/** Everything a step's MP3 depends on. Same hash, same file: the step is not spoken again. */
export function stepHash(lines: Line[], v: { model: string; voice: string; speed: number }): string {
  return createHash("sha256").update(JSON.stringify({ model: v.model, voice: v.voice, speed: v.speed, render: RENDER, lines })).digest("hex").slice(0, 24);
}

/**
 * What a step says, without how it is spoken. The build compares this one, not the full hash: a later fraktul that
 * mixes or encodes differently (RENDER) must not drop narration a project committed and cannot render again in CI.
 */
export function wordsHash(lines: Line[]): string {
  return createHash("sha256").update(JSON.stringify(lines)).digest("hex").slice(0, 24);
}

/** The narrated steps of a tour, with what each would say and its hashes. A step with no sentence has no audio. */
export function narration(m: Model, t: Tour, override?: string) {
  const v = voiceOf(m, t, override);
  const sayAs = m.voice?.say_as ?? {};
  return t.steps
    .filter((s): s is TourStep & { id: string; say: string } => !!s.say)
    .map((s) => ({ id: s.id, lines: linesOf(s.say, sayAs) }))
    .filter((s) => s.lines.some((l) => "speak" in l))
    .map((s) => ({ ...s, hash: stepHash(s.lines, v), words: wordsHash(s.lines) }));
}

export const voiceDir = (m: Model) => join(m.dir, ".fraktul", "voice");

/**
 * Brings `<model dir>/.fraktul/voice/` up to date: speaks only the steps whose hash changed or whose file is missing,
 * and removes the audio of steps and tours that are gone. With nothing changed it writes nothing new, so a committed
 * voice folder stays byte for byte the same.
 */
export function updateVoice(m: Model, opts: { tour?: string; voice?: string; render: (job: RenderJob) => Record<string, StepAudio>; log?: (s: string) => void }) {
  const log = opts.log ?? (() => {});
  // Ids become paths, and pruning deletes MP3s: a tour id like `../..` would reach outside the voice folder.
  const bad = [...tourIdErrors(m), ...m.tours.flatMap((t) => t.steps.map((s) => s.id).filter((id, i, all) => all.indexOf(id) !== i).map((id) => `tour ${t.id}: step id ${id} used twice`))];
  if (bad.length) throw new Error(`fraktul voice: fix the model first (fraktul check):\n  ${bad.join("\n  ")}`);
  const out = resolve(voiceDir(m));
  mkdirSync(out, { recursive: true });
  const path = join(out, "voice.json");
  const manifest: Manifest = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : { tours: {} };
  manifest.tours ??= {};
  const spokenSteps: string[] = [], removed: string[] = [], skipped: string[] = [];
  // voice.json can be edited by hand or come from anywhere; a key that is not a plain name inside the folder is left be.
  const plain = (tid: string) => PLAIN_ID.test(tid) && resolve(out, tid).startsWith(out + sep);

  // Audio in a tour's folder that `keep` does not list is fraktul's leftover: a step that was renamed or removed.
  const prune = (tid: string, keep: Set<string>) => {
    const d = join(out, tid);
    if (!existsSync(d)) return;
    for (const f of readdirSync(d)) if (f.endsWith(".mp3") && !keep.has(f.slice(0, -4))) { rmSync(join(d, f)); removed.push(`${tid}/${f.slice(0, -4)}`); }
    if (!readdirSync(d).length) rmdirSync(d);
  };

  for (const t of m.tours) {
    if (opts.tour && t.id !== opts.tour) continue;
    const steps = narration(m, t, opts.voice);
    if (!steps.length) {
      if (manifest.tours[t.id]) { prune(t.id, new Set()); delete manifest.tours[t.id]; }
      log(`${t.id}: no narration (add say: to its steps)`);
      continue;
    }
    const v = voiceOf(m, t, opts.voice);
    const prev = manifest.tours[t.id]?.steps ?? {};
    const todo = steps.filter((s) => prev[s.id]?.hash !== s.hash || !existsSync(join(out, t.id, `${s.id}.mp3`)));
    const made = todo.length ? opts.render({ model: v.model, voice: v.voice, speed: v.speed, render: RENDER, out, manifest: join(out, `.${t.id}.json`), steps: todo.map((s) => ({ tour: t.id, step: s.id, lines: s.lines })) }) : {};
    const next: Record<string, StepAudio> = {};
    for (const s of steps) {
      const fresh = todo.includes(s);
      if (fresh && !made[s.id]) throw new Error(`fraktul voice: the renderer wrote no audio for ${t.id}/${s.id}`);
      // A kept step said the same lines (its full hash covers them), so audio from before the words hash gets one.
      next[s.id] = fresh ? { ...made[s.id], hash: s.hash, words: s.words } : { ...prev[s.id], words: s.words };
      if (fresh) spokenSteps.push(`${t.id}/${s.id}`);
    }
    prune(t.id, new Set(steps.map((s) => s.id)));
    manifest.tours[t.id] = { voice: v.voice, model: v.model, steps: next };
    log(`${t.id}: ${steps.length} steps, voice ${v.voice}, ${todo.length ? `${todo.length} spoken` : "unchanged"}`);
  }
  // Tours that left the model. With --tour only that one tour is looked at, so nothing else is removed.
  if (!opts.tour) {
    const live = new Set(m.tours.map((t) => t.id));
    for (const tid of Object.keys(manifest.tours)) {
      if (live.has(tid)) continue;
      if (!plain(tid)) { skipped.push(tid); log(`voice.json: left tour "${tid}" alone, its name is not a folder in ${out}`); continue; }
      prune(tid, new Set());
      delete manifest.tours[tid];
    }
  }
  writeFileSync(path, JSON.stringify(manifest, null, 1) + "\n");
  return { path, spoken: spokenSteps, removed, skipped };
}
