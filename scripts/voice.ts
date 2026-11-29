// fraktul voice: speaks the tour steps whose narration (`say:`) changed and keeps <model dir>/.fraktul/voice/ in step
// with the model, so a project can commit it. Voice settings: `voice:` in the model (engine, model, voice, speed,
// say_as), a tour's own `voice:`, or --voice.
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { loadModel } from "../src/lib/model.ts";
import { updateVoice } from "../src/lib/voice.ts";

const argv = process.argv.slice(2);
const opt = (k: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
const r = updateVoice(loadModel(), {
  tour: opt("tour"),
  voice: opt("voice"),
  log: (s) => console.log(s),
  render: (job) => {
    const bin = process.env.FRAKTUL_PY!;
    const py = spawnSync(bin, [join(import.meta.dirname, "..", "voice", "render.py")], { input: JSON.stringify(job), encoding: "utf8", stdio: ["pipe", "inherit", "inherit"], maxBuffer: 64 << 20 });
    // A missing program gives no status, only an error: without this the run ends reading a manifest never written.
    if ((py.error as { code?: string } | undefined)?.code === "ENOENT") {
      console.error(`fraktul voice: ${bin} is missing. fraktul voice needs uv (https://docs.astral.sh/uv/) on an Apple silicon Mac; then run fraktul voice --setup`);
      process.exit(1);
    }
    if (py.error || py.status !== 0) process.exit(py.status ?? 1);
    const made = JSON.parse(readFileSync(job.manifest, "utf8"));
    rmSync(job.manifest);
    return made;
  },
});
for (const s of r.removed) console.log(`  removed ${s}.mp3 (no longer in the model)`);
console.log(`fraktul voice: ${r.path} (${r.spoken.length ? `${r.spoken.length} step${r.spoken.length === 1 ? "" : "s"} spoken` : "nothing changed"}${r.removed.length ? `, ${r.removed.length} removed` : ""})`);
