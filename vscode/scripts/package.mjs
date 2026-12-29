// Makes the .vsix: the extension, and in it a whole fraktul (this checkout's) with what it needs to run, so a project
// doesn't have to have fraktul installed. Nothing in it is built for one kind of computer.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = join(dirname(fileURLToPath(import.meta.url)), ".."), root = join(here, ".."), inside = join(here, "fraktul"), out = join(here, "out");
const npm = (cwd, ...a) => execFileSync("npm", a, { cwd, stdio: ["ignore", "ignore", "inherit"], shell: process.platform === "win32" });
npm(root, "run", "package");
rmSync(inside, { recursive: true, force: true }); rmSync(out, { recursive: true, force: true }); rmSync(join(here, "dist"), { recursive: true, force: true });
mkdirSync(inside); mkdirSync(out);
npm(join(root, "package"), "pack", "--pack-destination", out);
const packed = readdirSync(out).find((f) => f.endsWith(".tgz"));
writeFileSync(join(inside, "package.json"), JSON.stringify({ private: true }));
npm(inside, "install", "--omit=dev", "--no-package-lock", "--no-audit", "--no-fund", "--no-save", join(out, packed));
rmSync(join(out, packed));
copyFileSync(join(root, "LICENSE"), join(here, "LICENSE"));
npm(here, "run", "build");
execFileSync("npx", ["vsce", "package", "--no-dependencies", "--out", join(out, "fraktul.vsix")], { cwd: here, stdio: "inherit", shell: process.platform === "win32" });
