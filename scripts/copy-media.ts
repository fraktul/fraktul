// Post-build: copies fraktul's own Mermaid, three.js and fonts (vendor/, no CDN), narration audio (<model dir>/.fraktul/voice/*.mp3) and recorded walkthroughs
// (<model dir>/recordings/*.webm) into the built site, beside the page, and writes fraktul.json, the map as data, and
// for a map too big to carry its data inside the page, fraktul-data.js.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { buildSite } from "../src/lib/build.ts";
import { FONTS } from "../src/lib/fonts.ts";
import { mapJson } from "../src/lib/mapjson.ts";
import { loadModel } from "../src/lib/model.ts";
import { DATA_FILE, DATA_FILE_TAG, dataFileScript, dataFileSrc } from "../src/lib/pagedata.ts";

const modelDir = dirname(resolve(process.env.FRAKTUL_MODEL ?? "example/model.yaml"));
const out = process.env.BASCIK_OUT_DIR ?? "dist";
const voice = join(modelDir, ".fraktul", "voice");
if (existsSync(voice)) for (const tour of readdirSync(voice)) {
  const dir = join(voice, tour);
  if (tour === "cache" || !statSync(dir).isDirectory() || !readdirSync(dir).some((f) => f.endsWith(".mp3"))) continue;
  mkdirSync(join(out, "voice", tour), { recursive: true });
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".mp3"))) cpSync(join(dir, f), join(out, "voice", tour, f));
}
const rec = join(modelDir, "recordings");
if (existsSync(rec)) {
  mkdirSync(join(out, "recordings"), { recursive: true });
  for (const f of readdirSync(rec).filter((x) => /\.(webm|m4a|mp3|ogg)$/.test(x))) cpSync(join(rec, f), join(out, "recordings", f));
}

// Mermaid and three.js from fraktul's own dependencies, served beside the page: the map loads no code from a CDN.
function vendor(pkg: string, file: string) {
  let dir = dirname(createRequire(import.meta.url).resolve(pkg));
  while (dir !== dirname(dir) && !existsSync(join(dir, file))) dir = dirname(dir);
  mkdirSync(join(out, "vendor"), { recursive: true });
  cpSync(join(dir, file), join(out, "vendor", file.split("/").pop()!));
}
vendor("mermaid", "dist/mermaid.min.js");
// The fonts too (src/lib/fonts.ts), under vendor/fonts/.
for (const f of FONTS) {
  let dir = dirname(createRequire(import.meta.url).resolve(`${f.pkg}/package.json`));
  mkdirSync(join(out, "vendor", "fonts"), { recursive: true });
  cpSync(join(dir, "files", f.file), join(out, "vendor", "fonts", f.file));
}
vendor("three", "build/three.module.min.js");

// fraktul.json beside the page, for tools that read the map instead of showing it (`fraktul query --from`, an
// assistant). Written here because this script already runs after every build, dev included; fraktul.dev's own pages
// are not a map. The site is worked out a second time (about 0.3 s): the page has its own copy.
if (!process.env.FRAKTUL_SITE) {
  const model = loadModel();
  const site = await buildSite(model);
  writeFileSync(join(out, "fraktul.json"), JSON.stringify(mapJson(site, model)) + "\n");
  // A page whose data did not fit inside it (src/components/fraktul-map/data.ts) loads it from fraktul-data.js. This
  // run worked the site out again, so the page's tag gets this data's version.
  const page = join(out, "index.html");
  const html = existsSync(page) ? readFileSync(page, "utf8") : "";
  if (DATA_FILE_TAG.test(html)) {
    const json = JSON.stringify(site);
    writeFileSync(join(out, DATA_FILE), dataFileScript(json));
    writeFileSync(page, html.replace(DATA_FILE_TAG, `<script src="${dataFileSrc(json)}"></script>`));
  } else rmSync(join(out, DATA_FILE), { force: true });
}
