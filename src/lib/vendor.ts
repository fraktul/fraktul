// The browser files a map serves beside its page (vendor/): Mermaid, three.js and the fonts. The map loads no code
// from a CDN. The npm package carries these files itself, in its own vendor/ folder (scripts/build-package.ts), so
// installing fraktul does not install those libraries; in this repository they come from node_modules.
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { FONTS } from "./fonts.ts";

/** One vendored file: the package it comes from, its path inside that package, and its path under vendor/. */
export type Vendored = { pkg: string; file: string; to: string };

export const VENDORED: Vendored[] = [
  { pkg: "mermaid", file: "dist/mermaid.min.js", to: "mermaid.min.js" },
  { pkg: "three", file: "build/three.module.min.js", to: "three.module.min.js" },
  ...FONTS.map((f) => ({ pkg: f.pkg, file: `files/${f.file}`, to: `fonts/${f.file}` })),
];

/** fraktul's own vendor/ folder: there in the npm package, absent in the repository. */
export const OWN_VENDOR = join(import.meta.dirname, "..", "..", "vendor");

/** The folder an installed package lives in. Walks up from its entry file, since not every package exports package.json. */
export function packageDir(pkg: string): string {
  let dir = dirname(createRequire(import.meta.url).resolve(pkg));
  while (dir !== dirname(dir) && !existsSync(join(dir, "package.json"))) dir = dirname(dir);
  return dir;
}

/** Where a vendored file is read from: fraktul's own copy when it has one, else the installed package. */
export function vendorSource(v: Vendored, own = OWN_VENDOR): string {
  const mine = join(own, v.to);
  return existsSync(mine) ? mine : join(packageDir(v.pkg), v.file);
}
