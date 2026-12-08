// How the map's data gets into its page. It goes inside the page while it fits, so a map stays one HTML file (and an
// Artifact). Bascik caps what a build script may return at 10 MiB, so a bigger map gets its data from a script beside
// the page instead. That is a plain <script src>, not fetch(), so the page still opens from disk (file://), where
// browsers refuse fetch.

import { createHash } from "node:crypto";

/** The file beside index.html that holds the data of a map too big to go inside the page. */
export const DATA_FILE = "fraktul-data.js";

/** Bascik's cap on a build script's result, which it tells the script; 10 MiB is its default. */
const DEFAULT_MAX = 10 * 1024 * 1024;
/** Room for the rest of Bascik's result envelope (its own allowance is 100 bytes). */
const MARGIN = 64 * 1024;

/**
 * Whether `html`, a build script's result, fits under Bascik's cap. Bascik measures the result as JSON, where every
 * quote and backslash of the data takes two bytes, so that is what is measured here. `FRAKTUL_DATA_FILE=1` always says
 * no, for anyone who wants the data in its own file (and for the tests of that path).
 */
export function fitsInPage(html: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.FRAKTUL_DATA_FILE && env.FRAKTUL_DATA_FILE !== "0") return false;
  const max = Number(env.BASCIK_DIRECTIVE_MAX_BYTES) || DEFAULT_MAX;
  return Buffer.byteLength(JSON.stringify(html)) <= max - MARGIN;
}

/**
 * Where the page loads the data file from. The version is the data's hash, so a browser never pairs a new page with
 * an old data file it kept from an earlier build.
 */
export function dataFileSrc(json: string): string {
  return `${DATA_FILE}?v=${createHash("sha1").update(json).digest("hex").slice(0, 12)}`;
}

/** The tag that loads the data file, in a built page. */
export const DATA_FILE_TAG = /<script src="fraktul-data\.js\?v=[0-9a-f]+"><\/script>/;

/**
 * The data file: the JSON as a string for JSON.parse, which browsers read faster than the same object written as
 * code and which keeps a key such as `__proto__` an ordinary key. `<` is escaped, so `fraktul artifact` can put the
 * file inside a <script> as it is.
 */
export function dataFileScript(json: string): string {
  return `globalThis.fraktulData = JSON.parse(${JSON.stringify(json).replace(/</g, "\\u003c")});\n`;
}
