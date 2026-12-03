// The voice folder a project commits: a step is spoken again only when what it says changed, and audio of steps that
// are gone is removed. The renderer here is a stand-in for voice/render.py (which needs Kokoro on Apple silicon): it
// writes what it was asked to say, so a changed file means a step was spoken again.
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { parse, stringify } from "yaml";
import { buildSite } from "../src/lib/build.ts";
import { checkModel } from "../src/lib/check.ts";
import { loadModel, tourIdErrors } from "../src/lib/model.ts";
import { linesOf, narration, spellAcronyms, spoken, updateVoice, voiceDir, type RenderJob, type StepAudio } from "../src/lib/voice.ts";

const EXAMPLE = join(import.meta.dirname, "..", "example", "model.yaml");

function project(tours: unknown[], voice: unknown = { voice: "bf_emma" }) {
  const dir = mkdtempSync(join(tmpdir(), "fraktul-voice-"));
  writeFileSync(join(dir, "model.yaml"), stringify({ version: 1, root: "sys", repos: { main: { path: "." } }, voice, nodes: { sys: { title: "Sys" } }, tours }));
  return dir;
}
const write = (dir: string, tours: unknown[], voice?: unknown) => {
  const raw = parse(readFileSync(join(dir, "model.yaml"), "utf8"));
  writeFileSync(join(dir, "model.yaml"), stringify({ ...raw, tours, ...(voice ? { voice } : {}) }));
};

/** Runs fraktul voice with the stand-in renderer; returns the steps it was asked to speak. */
function run(dir: string, opts: { tour?: string; voice?: string } = {}) {
  const asked: string[] = [];
  const render = (job: RenderJob) => {
    const made: Record<string, StepAudio> = {};
    for (const s of job.steps) {
      asked.push(`${s.tour}/${s.step}`);
      mkdirSync(join(job.out, s.tour), { recursive: true });
      writeFileSync(join(job.out, s.tour, `${s.step}.mp3`), JSON.stringify([job.voice, s.lines]));
      made[s.step] = { file: `voice/${s.tour}/${s.step}.mp3`, duration: 1, cues: [], captions: [] };
    }
    return made;
  };
  const r = updateVoice(loadModel(join(dir, "model.yaml")), { ...opts, render });
  return { asked, removed: r.removed };
}

/** Every file in the voice folder and its bytes. */
function snapshot(dir: string): Record<string, string> {
  const root = voiceDir(loadModel(join(dir, "model.yaml")));
  const out: Record<string, string> = {};
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else out[relative(root, p)] = readFileSync(p, "utf8"); } };
  walk(root);
  return out;
}
const manifest = (dir: string) => JSON.parse(readFileSync(join(voiceDir(loadModel(join(dir, "model.yaml"))), "voice.json"), "utf8"));

const step = (id: string, say?: string) => ({ id, view: "sys", title: id, text: id, ...(say ? { say } : {}) });
const TOURS = [
  { id: "a", title: "A", summary: "A", steps: [step("a-one", "First. [[sys]] Second."), step("a-two", "The SKU is here."), step("a-quiet")] },
  { id: "b", title: "B", summary: "B", steps: [step("b-one", "Only one.")] },
];

test("voice: a second run with nothing changed speaks nothing and leaves the folder byte for byte the same", () => {
  const dir = project(TOURS);
  assert.deepEqual(run(dir).asked, ["a/a-one", "a/a-two", "b/b-one"]);
  const before = snapshot(dir);
  assert.deepEqual(Object.keys(before).sort(), ["a/a-one.mp3", "a/a-two.mp3", "b/b-one.mp3", "voice.json"]);
  assert.ok(!("rendered" in manifest(dir).tours.a), "no time stamp that changes on every run");
  assert.deepEqual(run(dir).asked, []);
  assert.deepEqual(snapshot(dir), before);
});

test("voice: changing one step speaks that step only; so does a say_as word only that step uses", () => {
  const dir = project(TOURS);
  run(dir);
  const before = snapshot(dir);
  const tours = structuredClone(TOURS);
  tours[0].steps[0].say = "First. [[sys]] Second, changed.";
  write(dir, tours);
  assert.deepEqual(run(dir).asked, ["a/a-one"]);
  const after = snapshot(dir);
  for (const f of ["a/a-two.mp3", "b/b-one.mp3"]) assert.equal(after[f], before[f], f);
  assert.notEqual(after["a/a-one.mp3"], before["a/a-one.mp3"]);

  write(dir, tours, { voice: "bf_emma", say_as: { SKU: "S K U" } });
  assert.deepEqual(run(dir).asked, ["a/a-two"]);
  write(dir, tours, { voice: "am_michael", say_as: { SKU: "S K U" } });
  assert.deepEqual(run(dir).asked, ["a/a-one", "a/a-two", "b/b-one"], "a new voice speaks every step");
});

test("voice: a step whose file is missing is spoken again", () => {
  const dir = project(TOURS);
  run(dir);
  const root = voiceDir(loadModel(join(dir, "model.yaml")));
  rmSync(join(root, "a", "a-two.mp3"));
  assert.deepEqual(run(dir).asked, ["a/a-two"]);
});

test("voice: audio of removed steps and tours is deleted and voice.json stops listing it", () => {
  const dir = project(TOURS);
  run(dir);
  const tours = structuredClone(TOURS);
  tours[0].steps.splice(1, 1); // a-two
  write(dir, tours);
  // --tour looks at that tour only: b stays even though it is about to go.
  assert.deepEqual(run(dir, { tour: "a" }).removed, ["a/a-two"]);
  assert.deepEqual(Object.keys(manifest(dir).tours.a.steps), ["a-one"]);
  write(dir, [tours[0]]);
  const r = run(dir);
  assert.deepEqual([r.asked, r.removed], [[], ["b/b-one"]]);
  assert.ok(!existsSync(join(voiceDir(loadModel(join(dir, "model.yaml"))), "b")), "the tour's folder is gone");
  assert.deepEqual(Object.keys(manifest(dir).tours), ["a"]);
  assert.deepEqual(Object.keys(snapshot(dir)).sort(), ["a/a-one.mp3", "voice.json"]);
});

test("voice: narration is split into cues and sentences as it is spoken", () => {
  assert.deepEqual(linesOf("Hello there. [[a, b]] Order 77427 shipped in 2024.", { Hello: "Hi" }), [
    { caption: "Hello there.", speak: "Hi there." },
    { cue: ["a", "b"] },
    { caption: "Order 77427 shipped in 2024.", speak: "Order 7 7 4 2 7 shipped in 2024." },
  ]);
  assert.equal(spoken("G2212 → done", {}), "G 2 2 1 2  to  done");
  assert.equal(spoken("SKUs and SKU", { SKU: "S K U" }), "SKUs and S K U", "say_as replaces whole words only");
  assert.equal(spoken("3D view", { "3D": "three D" }), "three D view");
});

test("voice: acronyms are spelled for Kokoro, with A as eh and a plural as 's; words, the article and say_as are left be", () => {
  const cases: [string, string][] = [
    // An A in an acronym: a lone A is read as "uh".
    ["the API and the BAA", "the eh P I and the B eh eh"],
    ["AI, not a", "eh I, not a"],
    // Not a word Kokoro can read: letter by letter.
    ["a CPT code over HTTP, with PHI", "a C P T code over H T T P, with P H I"],
    ["the UI, the ID and the DB", "the U I, the I D and the D B"],
    // Plurals keep the s with the last letter.
    ["trace IDs and APIs", "trace I D's and eh P I's"],
    // Letters the narration already spells.
    ["a B A A review", "a B eh eh review"],
    ["trace I Ds", "trace I D's"],
    ["press W A S D", "press W eh S D"],
    // Left be: the article, acronyms read as words, capitals for weight, mixed and longer words, codes.
    ["A diagnosis. A CPT code. A T-shirt, A B-tree.", "A diagnosis. A C P T code. A T-shirt, A B-tree."],
    ["ZEN, BRIEF and TOML", "ZEN, BRIEF and TOML"],
    ["do NOT run it, NO data, ALL of them", "do NOT run it, NO data, ALL of them"],
    ["GA4, SHA1, NEED_INPUT, ReveLution, iOS, CAPTCHA", "GA4, SHA1, NEED_INPUT, ReveLution, iOS, CAPTCHA"],
  ];
  for (const [said, heard] of cases) assert.equal(spellAcronyms(said), heard, said);
  // say_as comes first and what it writes is kept: "A PDF" with PDF as "P D F" is the article and three letters.
  assert.equal(spoken("A PDF and the HIPAA rules", { PDF: "P D F", HIPAA: "hippa" }), "A P D F and the hippa rules");
  assert.equal(spoken("the SOW", { SOW: "S O W" }), "the S O W");
  assert.equal(spoken("the HTML file", { HTML: "HTML" }), "the HTML file", "a word given as itself stays as written");
  assert.equal(spoken("CPT 77427 → done"), "C P T 7 7 4 2 7  to  done");
});

test("voice: the rule leaves fraktul's own committed narration as it was spoken", () => {
  for (const path of [EXAMPLE, join(import.meta.dirname, "..", "example", "shop", "model.yaml")]) {
    const m = loadModel(path);
    const had = JSON.parse(readFileSync(join(voiceDir(m), "voice.json"), "utf8"));
    const stale = m.tours.flatMap((t) => narration(m, t).filter((s) => had.tours[t.id]?.steps?.[s.id]?.words !== s.words).map((s) => `${t.id}/${s.id}`));
    assert.deepEqual(stale, [], `${path}: these steps no longer say what their audio says`);
  }
});

test("check: a narrated step without an id is named, since its audio file is named by its position", () => {
  const raw = parse(readFileSync(EXAMPLE, "utf8"));
  raw.project_root = join(import.meta.dirname, "..");
  delete raw.tours[0].steps[0].id; // narrated
  raw.tours[0].steps.push({ view: raw.tours[0].steps[0].view, title: "Quiet", text: "No narration." }); // no id, no say
  const dir = mkdtempSync(join(tmpdir(), "fraktul-"));
  writeFileSync(join(dir, "model.yaml"), stringify(raw));
  const r = checkModel(loadModel(join(dir, "model.yaml")));
  assert.deepEqual(r.unnamedNarration, [`${raw.tours[0].id}-1`]);
  assert.deepEqual(checkModel(loadModel(EXAMPLE)).unnamedNarration, [], "fraktul's own narrated steps all have ids");
});

test("build: audio spoken with --voice is kept, since the build hashes with the voice the audio was spoken in", async () => {
  const dir = project(TOURS);
  run(dir, { voice: "am_michael" });
  const site = await buildSite(loadModel(join(dir, "model.yaml")));
  assert.deepEqual(Object.keys(site.voice.a.steps), ["a-one", "a-two"]);
  assert.deepEqual(Object.keys(site.voice.b.steps), ["b-one"]);
});

test("build: only the words decide whether audio is kept, so a release that renders differently keeps committed audio", async () => {
  const dir = project(TOURS);
  run(dir);
  const path = join(voiceDir(loadModel(join(dir, "model.yaml"))), "voice.json");
  const m = manifest(dir);
  assert.ok(m.tours.a.steps["a-one"].words, "each step records a hash of its words");
  m.tours.a.steps["a-one"].hash = "spoken-by-an-older-fraktul"; // RENDER changed since
  delete m.tours.a.steps["a-two"].words; // a manifest from before the words hash
  writeFileSync(path, JSON.stringify(m));
  const tours = structuredClone(TOURS);
  tours[0].steps[1].say = "The SKU moved.";
  tours[1].steps[0].say = "Only one, changed.";
  write(dir, tours);
  const site = await buildSite(loadModel(join(dir, "model.yaml")));
  assert.deepEqual(Object.keys(site.voice.a.steps), ["a-one", "a-two"]);
  assert.deepEqual(Object.keys(site.voice.b.steps), [], "a step that now says something else is dropped");
});

test("voice: a manifest without words hashes gets them without speaking anything", () => {
  const dir = project(TOURS);
  run(dir);
  const path = join(voiceDir(loadModel(join(dir, "model.yaml"))), "voice.json");
  const words = manifest(dir);
  assert.ok(words.tours.a.steps["a-one"].words);
  const old = structuredClone(words);
  for (const t of Object.values(old.tours) as any[]) for (const s of Object.values(t.steps) as any[]) delete s.words;
  writeFileSync(path, JSON.stringify(old, null, 1) + "\n");
  assert.deepEqual(run(dir).asked, []);
  assert.deepEqual(manifest(dir), words);
});

test("check: tour and step ids must be plain names, and a tour id is used once", () => {
  const dir = project([
    { id: "../..", title: "Up", summary: "Up", steps: [step("fine", "Hi.")] },
    { id: "a", title: "A", summary: "A", steps: [step("a/b", "Hi.")] },
    { id: "a", title: "A again", summary: "A", steps: [step("c", "Hi.")] },
  ]);
  const errors = checkModel(loadModel(join(dir, "model.yaml"))).errors;
  assert.ok(errors.some((e) => e.startsWith('tour "../..": a tour id must use only')), errors.join("\n"));
  assert.ok(errors.some((e) => e.startsWith('tour a step "a/b": a step id must use only')), errors.join("\n"));
  assert.ok(errors.includes("tour id a used twice"), errors.join("\n"));
  for (const p of [EXAMPLE, join(import.meta.dirname, "..", "example", "shop", "model.yaml")]) {
    assert.deepEqual(tourIdErrors(loadModel(p)), [], p);
  }
});

test("voice: a tour or step id that is not a plain name, or is used twice, stops the run before anything is spoken", () => {
  for (const tours of [
    [{ id: "../..", title: "Up", summary: "Up", steps: [step("fine", "Hi.")] }],
    [{ id: "a", title: "A", summary: "A", steps: [step("../b", "Hi.")] }],
    [TOURS[1], TOURS[1]],
    [{ id: "a", title: "A", summary: "A", steps: [step("x", "Hi."), step("x", "Again.")] }],
  ]) {
    const dir = project(tours);
    const asked: string[] = [];
    assert.throws(() => updateVoice(loadModel(join(dir, "model.yaml")), { render: (job) => { asked.push(...job.steps.map((s) => s.step)); return {}; } }), /fix the model first/);
    assert.deepEqual(asked, []);
  }
});

test("voice: a voice.json tour that names a folder outside the voice folder is left alone, not pruned", () => {
  const dir = project(TOURS);
  run(dir);
  const outside = join(dir, "victim");
  mkdirSync(outside);
  writeFileSync(join(outside, "keep.mp3"), "not fraktul's");
  const path = join(voiceDir(loadModel(join(dir, "model.yaml"))), "voice.json");
  const m = manifest(dir);
  m.tours["../../victim"] = { voice: "x", model: "x", steps: {} };
  writeFileSync(path, JSON.stringify(m));
  const r = updateVoice(loadModel(join(dir, "model.yaml")), { render: () => ({}) });
  assert.ok(existsSync(join(outside, "keep.mp3")), "the file outside the voice folder is still there");
  assert.deepEqual([r.removed, r.skipped], [[], ["../../victim"]]);
});

test("voice: a missing voice engine ends with what to install, not a stack trace", () => {
  const dir = project(TOURS);
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "..", "scripts", "voice.ts")], { encoding: "utf8", env: { ...process.env, FRAKTUL_MODEL: join(dir, "model.yaml"), FRAKTUL_PY: join(dir, "no-python") } });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /no-python is missing\. fraktul voice needs uv \(https:\/\/docs\.astral\.sh\/uv\/\) on an Apple silicon Mac/);
  assert.doesNotMatch(r.stderr, /\n\s+at /, "no stack trace");
});
