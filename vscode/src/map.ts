// What the extension needs from a built map (fraktul.json, docs: Publishing, "The map as data"): which code a thing on the
// map stands for, and what on the map a line of code belongs to. Nothing here knows about VS Code.
import { realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";

type FileEntry = { key: string; repo: string; path: string; exists: boolean; blocks: string[]; functions: string[] };
type FnEntry = { key: string; file: string; repo: string; path: string; name: string; line: number; end: number };
type Block = { id: string; title: string; diagram: string | null; files: string[]; functions: string[] };
type Step = { id: string; view: string; focus?: string[] | null };
type Requirement = { id: string; repo?: string; path?: string; line?: number };
export type MapData = {
  title: string; root: string;
  repos: Record<string, { title: string; root?: string }>;
  blocks: Block[]; files: FileEntry[]; functions: FnEntry[];
  tours: { id: string; title: string; steps: Step[] }[];
  requirements?: { list?: Requirement[] } | Requirement[];
};
/** Lines from 1. `end` is there when the thing has one, such as a function. */
export type Place = { path: string; line: number; end?: number };

const real = (p: string) => { try { return realpathSync(p); } catch { return p; } };

export class CodeMap {
  private readonly files: Map<string, FileEntry>;
  private readonly fns: Map<string, FnEntry>;
  private readonly blocks: Map<string, Block>;
  readonly data: MapData;
  constructor(data: MapData) {
    this.data = data;
    this.files = new Map(data.files.map((f) => [f.key, f]));
    this.fns = new Map(data.functions.map((f) => [f.key, f]));
    this.blocks = new Map(data.blocks.map((b) => [b.id, b]));
  }

  /** The code a key stands for: a file, a function, a requirement. A block stands for no one place, so it gives null. */
  placeOf(key: string): Place | null {
    const fn = this.fns.get(key);
    if (fn) return this.at(fn.repo, fn.path, fn.line, fn.end);
    const file = this.files.get(key);
    if (file) return file.exists ? this.at(file.repo, file.path, 1) : null;
    if (key.startsWith("req:")) {
      const list = Array.isArray(this.data.requirements) ? this.data.requirements : this.data.requirements?.list ?? [];
      const r = list.find((x) => x.id === key.slice(4));
      if (r?.path && r.line) return this.at(r.repo ?? "", r.path, r.line);
    }
    return null;
  }

  /** The code a tour stop is about: the first box it lights up that is linked to code, else its block's first file. */
  placeOfStep(tour: string, step: string): Place | null {
    const s = this.data.tours.find((t) => t.id === tour)?.steps.find((x) => x.id === step);
    const block = s && this.blocks.get(s.view);
    if (!s || !block) return null;
    const links = new Map([...(block.diagram ?? "").matchAll(/^\s*%%\s*@link\s+(\S+)\s+(\S+)/gm)].map((m) => [m[1], m[2]]));
    for (const box of s.focus ?? []) {
      const ref = links.get(box);
      const key = ref && [...block.functions, ...block.files].find((k) => k === `fn:${ref}` || k === `file:${ref}` || k.replace(/^(fn|file):[^:]+:/, "") === ref);
      const place = key && this.placeOf(key);
      if (place) return place;
      const inner = this.blocks.get(box);
      if (inner?.files[0]) return this.placeOf(inner.files[0]);
    }
    return block.files[0] ? this.placeOf(block.files[0]) : null;
  }

  /** What on the map a line belongs to: the smallest function around it, else its file. Null when the file is not on the map. */
  keyAt(path: string, line: number): string | null {
    const at = real(path);
    for (const [repo, r] of Object.entries(this.data.repos)) {
      if (!r.root) continue;
      const rel = relative(real(r.root), at);
      if (!rel || rel.startsWith("..") || isAbsolute(rel)) continue;
      const here = rel.split(sep).join("/");
      const inside = this.data.functions.filter((f) => f.repo === repo && f.path === here && f.line <= line && line <= f.end).sort((a, b) => a.end - a.line - (b.end - b.line))[0];
      if (inside) return inside.key;
      const file = this.data.files.find((f) => f.repo === repo && f.path === here);
      if (file) return file.key;
    }
    return null;
  }

  /** Whether a saved file changes the map. */
  has(path: string): boolean { return this.keyAt(path, 0) !== null; }

  private at(repo: string, path: string, line: number, end?: number): Place | null {
    const root = this.data.repos[repo]?.root;
    return root ? { path: join(root, path), line, ...(end ? { end } : {}) } : null;
  }
}

/** Whether a YAML file is a fraktul model, from its text: a cheap look, the build says the rest. */
export const isModel = (text: string): boolean => /^nodes:/m.test(text) && /^root:/m.test(text) && /^repos:/m.test(text);
export const titleOf = (text: string): string => text.match(/^title:\s*["']?(.*?)["']?\s*$/m)?.[1] ?? "";
