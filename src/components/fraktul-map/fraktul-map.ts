// The explorer in the browser: assembles Mermaid text from the parsed diagrams (with blocks expanded in place), renders
// it, wires open / expand / peek on every box, and runs the tours. Data comes from the build (<script data-fraktul-data>).

type Tok = { id: string; inner?: string; shape: string; cls: string };
type Line = { t: string; tok: Tok[]; bare?: string; kind?: string };
type Diagram = {
  sequence?: { source: string; actors: string[]; links: { index: number; target: string; label: string }[] };
  exits?: Record<string, string>; flow?: Record<string, string>; header: string; direction: string; lines: Line[]; ids: string[]; expand: string[]; title: string; targets: Record<string, string>; generated?: boolean };
type Anchor = { kind: string; key: string; label: string; missing?: boolean };
type NoteInfo = { id: string; kind: string; text: string; anchors: Omit<Anchor, "kind">[] };
type NodeInfo = { id: string; title: string; kind?: string; status?: string; summary?: string; detail?: string; live?: string[]; anchors: Anchor[]; notes: NoteInfo[]; usedIn: string[]; repo: string | null; tours: { tour: string; step: number }[]; requirements?: string[] };
type Requirement = { id: string; key: string; title: string; repo: string; path: string; line: number; url: string | null; reason: string | null; blocks: string[]; steps: { tour: string; step: number }[] };
type FileInfo = { key: string; repo: string; path: string; lang: string; lines: number; doc: string; functions: string[]; imports: string[]; importedBy: string[]; url: string | null; excerpt?: string; exists: boolean };
type FnInfo = { key: string; file: string; name: string; line: number; end: number; doc: string; params: string; exported: boolean; code: string; calls: string[]; calledBy: string[]; url: string | null };
type Step = { id: string; view: string; focus?: string[]; expand?: string[]; title: string; text: string; next?: string; branches?: { label: string; to: string }[]; ends?: string; screen?: string | { title?: string; text: string; choices?: string[] }; requirements?: string | string[] };
type Tour = { id: string; title: string; summary: string; section?: string; for?: string; goal?: string; steps: Step[] };
type Site = {
  meta: { built: string; commit: string | null; root: string; repos: Record<string, { title: string; github: string | null; present: boolean; remote: string | null; host: string | null; restricted: boolean }>; defaultRepo: string; title: string; brand: string; voice: any };
  nodes: Record<string, NodeInfo>;
  diagrams: Record<string, Diagram>;
  files: Record<string, FileInfo>;
  fns: Record<string, FnInfo>;
  parts: Record<string, { key: string; file: string; title: string; note: string; functions: string[] }>;
  live: any;
  tours: Tour[];
  /** Only for a model with requirements; `needed`: the blocks and stops that should name one and do not. */
  requirements?: { list: Requirement[]; needed: { blocks: string[]; steps: { tour: string; step: number }[] } };
};
type View = { key: string; expanded: string[] };
type Box = { exit?: string; flow?: string; shape?: string; rid: string; target: string | null; box: string; title: string; expandable: boolean; expanded: boolean; /** Its colour class was given by fraktul, not written in the diagram. */ autoTone?: boolean };

declare const mermaid: any;
/** A touch screen without a mouse: no hover, no keyboard shortcuts, no mouse lock, no recording. */
const touchy = matchMedia("(hover: none) and (pointer: coarse)").matches;
if (touchy) (document.getElementById("search") as HTMLInputElement).placeholder = "Find a block, file or function";


// The data is inside the page, or, for a map too big for that, in fraktul-data.js beside it, which a plain script tag
// above this one has run already (src/lib/pagedata.ts).
const dataEl = document.getElementById("fraktul-data") as HTMLElement;
const fromFile = dataEl.hasAttribute("data-file");
const SITE: Site = fromFile ? (globalThis as any).fraktulData ?? {} : JSON.parse(dataEl.textContent || "{}");
if (fromFile && !SITE.meta) {
  const missing = Object.assign(document.createElement("p"), { className: "error", textContent: "The map's data did not load (fraktul-data.js is missing next to this page). Rebuild the map and publish the whole folder." });
  missing.setAttribute("role", "alert");
  (document.getElementById("board") as HTMLElement).replaceChildren(missing);
  throw new Error("fraktul: fraktul-data.js did not load");
}
delete (globalThis as any).fraktulData;
// The tables looked up by key hold no prototype: a key from a link or a host's message (#constructor, node:toString)
// must not find an Object member and pass for a block, a diagram or a file.
for (const t of [SITE.nodes, SITE.diagrams, SITE.files, SITE.fns, SITE.parts, SITE.voice, SITE.meta?.repos]) if (t) Object.setPrototypeOf(t, null);
// An embedded fraktul (?embed, set up in src/pages/index.html) is a guest in another page: it keeps no preferences, so
// it never changes how the reader's own full-page fraktul opens.
const EMBED = document.documentElement.hasAttribute("data-embed");
/** A link the page builds from data: only a web address (or one relative to this page), never javascript: or data:. */
function webHref(s: string): string {
  try { const u = new URL(s, location.href); return u.protocol === "https:" || u.protocol === "http:" ? u.href : "#"; } catch { return "#"; }
}
const board = (document.getElementById("board") as HTMLElement), canvas = (document.getElementById("canvas") as HTMLElement), panel = (document.getElementById("panel") as HTMLElement), peek = (document.getElementById("peek") as HTMLElement), crumbsEl = (document.getElementById("crumbs") as HTMLElement);
const tourCard = (document.getElementById("tour-card") as HTMLElement), search = (document.getElementById("search") as HTMLElement) as HTMLInputElement, results = (document.getElementById("results") as HTMLElement), noHits = (document.getElementById("no-hits") as HTMLElement);
const toursDlg = (document.getElementById("tours") as HTMLElement) as HTMLDialogElement;
const notesDlg = document.getElementById("notes") as HTMLDialogElement;

// ───────────── small DOM helper (text only: nothing from the data is parsed as HTML) ─────────────
function el(tag: string, cls?: string | null, ...kids: (Node | string | null | undefined | false)[]): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids) if (k !== null && k !== undefined && k !== false) e.append(typeof k === "string" ? document.createTextNode(k) : k);
  return e;
}
function button(label: string, cls: string, on: () => void, title?: string): HTMLButtonElement {
  const b = el("button", cls, label) as HTMLButtonElement;
  b.type = "button";
  if (title) b.title = title;
  b.addEventListener("click", (ev) => { ev.stopPropagation(); on(); });
  return b;
}

/** Search and filters: every word of the query is somewhere in the text, in any order: "version by date" finds "versions, by their date". */
const hasAll = (text: string, words: string[]) => { const l = text.toLowerCase(); return words.every((w) => l.includes(w)); };

// ───────────── what a key is ─────────────
const kindOf = (key: string) => key.split(":")[0];
const nodeOf = (key: string) => (kindOf(key) === "node" ? SITE.nodes[key.slice(5)] : undefined);
const adrOf = (key: string) => SITE.live.adrs.find((a: any) => `adr:${a.num}` === key);
/** Keys of a whole-journey diagram (src/lib/journeys.ts): `journey:<tour>`, `stop:<step>`, `end:<tour>:<how it ends>`. */
const journeyOf = (key: string) => (kindOf(key) === "journey" ? SITE.tours.find((t) => `journey:${t.id}` === key) : undefined);
const stopOf = (key: string | null) => (key && kindOf(key) === "stop" ? findStep(key.slice(5)) : null);
const reqOf = (key: string) => SITE.requirements?.list.find((r) => r.key === key);
function titleOf(key: string): string {
  const k = kindOf(key);
  if (k === "node") return SITE.nodes[key.slice(5)]?.title ?? key;
  if (k === "file") return SITE.files[key]?.path.split("/").pop() ?? key;
  if (k === "fn") return `${SITE.fns[key]?.name ?? key.split("#")[1]}()`;
  if (k === "part") return SITE.parts?.[key]?.title ?? key.split("#")[1];
  if (k === "adr") { const a = adrOf(key); return a ? `ADR ${a.num}` : key; }
  if (k === "req") return key.slice(4);
  if (k === "journey") return `Whole journey: ${journeyOf(key)?.title ?? key}`;
  if (k === "stop") return stopOf(key)?.s.title ?? key;
  if (k === "end") return key.split(":").slice(2).join(":");
  return key;
}
function statusOf(key: string): string | undefined {
  return nodeOf(key)?.status;
}
const hasDiagram = (key: string | null) => !!key && !!SITE.diagrams[key];
const openable = (key: string | null) => !!key && (hasDiagram(key) || kindOf(key) === "adr" || !!reqOf(key) || !!SITE.files[key] || !!stopOf(key));

// ───────────── assemble Mermaid text: a diagram, with blocks expanded in place ─────────────
// Diagram colours come from the design tokens (tokens.css), read when a diagram is drawn, so light and dark both follow.
function theme() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => cs.getPropertyValue(`--${n}`).trim();
  const box = (n: string, extra = "") => `fill:${v(`n-${n}`)},stroke:${v(`n-${n}-line`)},color:${v("ink")}${extra}`;
  return {
    model: box("model"), code: box("code"), human: box("human"), data: box("data"), ext: box("ext"),
    fn: box("fn"), fnx: box("fn", ",stroke-width:2px"), file: box("file"), part: box("file", ",stroke-width:2px,font-weight:600"),
    focus: box("focus", ",stroke-width:3px"), district: box("district", ",stroke-width:2px,font-weight:600"),
    planned: "stroke-dasharray:6 4", drill: "stroke-width:2.2px",
    base: { primaryColor: v("n-plain"), primaryBorderColor: v("n-plain-line"), primaryTextColor: v("ink"), lineColor: v("ink-2"), clusterBkg: v("paper-2"), clusterBorder: v("line"), edgeLabelBackground: v("paper"), tertiaryColor: v("paper"), fontFamily: v("body"), fontSize: "14px" },
  };
}

type Assembled = { text: string; boxes: Map<string, Box> };
// A title written into a quoted Mermaid label (the same rule as labelText in src/lib/mermaid.ts, which this file
// cannot import): Mermaid reads `%%{init: …}%%` as configuration wherever it stands, so `%` goes in as an entity.
const labelText = (s: string) => s.replace(/[\r\n]+/g, " ").replace(/\u2063/g, "").replace(/["<>%`]/g, (c) => ({ '"': "#quot;", "<": "#lt;", ">": "#gt;", "%": "#37;", "`": "#96;" })[c]!);
/** A box written with plain square brackets, `["Title"]`: not `[[ ]]`, `[( )]`, `[/ /]` or `[\ \]`. */
const PLAIN_BOX = /^\[(?![[(/\\])([\s\S]*)\]$/;

function assemble(key: string, expanded: Set<string>, opts: { mini?: boolean } = {}): Assembled {
  const d = SITE.diagrams[key];
  const boxes = new Map<string, Box>();
  const drill: string[] = [], planned: string[] = [], districts = new Set<string>();
  const levels: Record<string, string[]> = { service: [], feature: [] };
  const out: string[] = [], extra: string[] = [];

  function emit(diag: Diagram, prefix: string, chain: string[], indent: string) {
    const declared = new Set<string>();
    const labeled = new Set<string>();
    const shapedIds = new Set(diag.lines.flatMap((l) => l.tok.filter((t) => t.shape && !t.inner).map((t) => t.id)));
    // Boxes the diagram colours itself, by `id:::name` on any line or a `class a,b name` line: those keep that colour.
    const classed = new Set(diag.lines.flatMap((l) => l.tok.filter((t) => l.kind === "class" || t.cls).map((t) => t.id)));
    // Boxes the diagram gave a Mermaid shape of its own: those keep it, and are not marked as a level they do not look like.
    const ownShape = new Set(diag.lines.flatMap((l) => l.tok.filter((t) => t.shape && !t.inner && !PLAIN_BOX.test(t.shape)).map((t) => t.id)));
    const rid = (id: string) => `${prefix}${id}`;
    const isExp = (id: string) => !opts.mini && expanded.has(rid(id)) && SITE.diagrams[diag.targets[id]]?.lines.length && !chain.includes(diag.targets[id]);
    const block = (id: string) => {
      const target = diag.targets[id];
      const child = SITE.diagrams[target];
      const label = labelText(titleOf(target) || id);
      out.push(`${indent}subgraph ${rid(id)}["${label}"]`);
      out.push(`${indent}  direction ${child.direction === "TD" ? "TB" : child.direction}`);
      emit(child, `${rid(id)}__`, [...chain, target], indent + "  ");
      out.push(`${indent}end`);
      boxes.set(rid(id), { rid: rid(id), target, box: id, title: titleOf(target), expandable: true, expanded: true });
      declared.add(id);
    };
    for (const line of diag.lines) {
      if (line.kind === "class" || line.kind === "style") {
        const keep = line.tok.filter((t) => !isExp(t.id));
        if (!keep.length) continue;
        if (line.kind === "class") { out.push(`${indent}class ${keep.map((t) => rid(t.id)).join(",")} ${line.t.split(" ").pop()}`); continue; }
      }
      // A subgraph may carry a block's id; Mermaid takes no shape or class on that line.
      const group = /^subgraph\b/.test(line.t);
      if (line.bare && isExp(line.bare)) { if (!declared.has(line.bare)) block(line.bare); continue; }
      for (const t of line.tok) if (isExp(t.id) && !declared.has(t.id)) block(t.id);
      const text = line.t.replace(/\u0001(\d+)\u0002/g, (_m, i) => {
        const t = line.tok[Number(i)];
        if (t.inner && isExp(t.id)) return `${rid(t.id)}__${t.inner}`;
        if (isExp(t.id)) return rid(t.id);
        const target = Object.hasOwn(diag.targets, t.id) ? diag.targets[t.id] : null;
        const exit = diag.exits && Object.hasOwn(diag.exits, t.id) ? diag.exits[t.id] : undefined;
        const flow = diag.flow && Object.hasOwn(diag.flow, t.id) ? diag.flow[t.id] : undefined;
        // A block written only by id (or as block/inner) gets its title as label the first time it appears.
        let shape = t.inner ? "" : t.shape;
        if (!shape && !labeled.has(t.id) && !shapedIds.has(t.id) && target) shape = `["${labelText(titleOf(target))}"]`;
        if (shape) labeled.add(t.id);
        // A block drawn as a plain box takes the shape and colour of what it is (drawnAs): a service is a hexagon,
        // data a store. A shape or a class the diagram wrote itself is kept.
        let cls = t.inner ? "" : t.cls;
        const as = target && !group ? drawnAs(target, t.id) : null;
        const autoTone = !!as?.tone && !classed.has(t.id);
        if (as) {
          const plain = shape.match(PLAIN_BOX);
          if (plain && !ownShape.has(t.id)) {
            if (as.wrap) shape = as.wrap[0] + plain[1] + as.wrap[1];
            if (as.named) extra.push(`  ${rid(t.id)}@{ shape: ${as.named} }`);
          }
          if (autoTone && shape) cls = `:::${as.tone}`;
          if (as.level && !ownShape.has(t.id) && !boxes.has(rid(t.id))) levels[as.level].push(rid(t.id));
        }
        if (shape.startsWith("@{") && cls) {
          extra.push(`  class ${rid(t.id)} ${cls.slice(3)}`);
          cls = "";
        }
        if (!boxes.has(rid(t.id))) {
          boxes.set(rid(t.id), { rid: rid(t.id), target, exit, flow, box: t.id, title: target ? titleOf(target) : t.id, expandable: hasDiagram(target) && !chain.includes(target!) && !!target && kindOf(target) === "node", expanded: false, autoTone });
          if (openable(target) && target !== key) drill.push(rid(t.id));
          const st = target ? statusOf(target) : undefined;
          if (st === "planned") planned.push(rid(t.id));
          if (target && ["district", "system"].includes(nodeOf(target)?.kind ?? "") && !t.cls) districts.add(rid(t.id));
        }
        if (shape && !group) {
          const name = shapeName(shape, ownShape.has(t.id) ? undefined : as?.named);
          boxes.get(rid(t.id))!.shape = name === "step" && districts.has(rid(t.id)) ? "system" : name;
        }
        return `${rid(t.id)}${shape}${cls}`;
      });
      if (/^classDef\b/.test(text)) continue;
      out.push(indent + text);
    }
  }
  emit(d, "", [key], "  ");
  const th = theme();
  const defs = Object.entries(th).filter(([k]) => k !== "base").map(([k, v]) => `  classDef ${k} ${v}`);
  const tail: string[] = [];
  if (districts.size) tail.push(`  class ${[...districts].join(",")} district`);
  if (drill.length) tail.push(`  class ${drill.join(",")} drill`);
  if (planned.length) tail.push(`  class ${planned.join(",")} planned`);
  // No colours of their own: the names mark the boxes, so the legend can tell which levels are on screen.
  for (const [level, ids] of Object.entries(levels)) if (ids.length) tail.push(`  class ${ids.join(",")} is-${level}`);
  const header = d.header.replace(/^graph\b/, "flowchart");
  return { text: [header, ...defs, ...out, ...extra, ...tail].join("\n"), boxes };
}

// ───────────── Mermaid ─────────────
let renderCount = 0;
let mermaidReady = false;
function initMermaid() {
  const th = theme();
  // `secure` lists what a directive inside diagram text may not change: Mermaid's own list, plus what colours and
  // lays out the drawing. Labels are escaped so no directive gets in (labelText), and this holds if one ever does.
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", secure: ["secure", "securityLevel", "startOnLoad", "maxTextSize", "suppressErrorRendering", "maxEdges", "theme", "themeVariables", "darkMode", "fontFamily", "altFontFamily", "fontSize", "flowchart", "layout", "curve", "lineHops", "wrap", "groupTitlePosition", "markdownAlwaysOn", "markdownAutoWrap"], theme: "base", themeVariables: th.base,
    sequence: { ...(canvas.clientWidth < 600 ? { width: 68, actorMargin: 17, diagramMarginX: 5 } : { width: 144, actorMargin: 62, diagramMarginX: 10 }),
      height: 52, mirrorActors: false, useMaxWidth: false },
    flowchart: { curve: "basis", useMaxWidth: false, padding: 10, nodeSpacing: 36, rankSpacing: 46, wrappingWidth: 200 } });
  mermaidReady = true;
}
async function render(text: string): Promise<string> {
  if (!mermaidReady) initMermaid();
  const { svg, warnings } = await mermaid.render(`m${++renderCount}`, text);
  // Mermaid says what it refused or could not draw (a tag it shows as text, a link it would not make). The person
  // writing the model finds that in the console; the reader's page has nowhere better for it.
  for (const w of warnings ?? []) console.warn("fraktul: Mermaid:", w.code ?? "", w.message ?? w);
  return svg;
}

// ───────────── state ─────────────
let stack: View[] = [];
let selected: string | null = null; // a target key, or null for the view itself
let selectedRid: string | null = null; // the box it was selected from
let linkRid: string | null = null; // a box named by the link, selected once its level is drawn
let tour: { t: Tour; step: Step; trail: string[] } | null = null;
let current: { boxes: Map<string, Box>; svg: SVGSVGElement | null; els: Map<string, Element> } = { boxes: new Map(), svg: null, els: new Map() };
const view = () => stack[stack.length - 1];

/** The blocks from the root down to a node, both included: breadth-first through the model's diagrams, the usual way. */
function trailTo(nodeId: string): string[] {
  const start = `node:${SITE.meta.root}`, goal = `node:${nodeId}`;
  const prev = new Map<string, string | null>([[start, null]]);
  const q = [start];
  while (q.length) {
    const k = q.shift()!;
    if (k === goal) break;
    // A block without a diagram ends a way down, but it is still reached: it is a box on the level above.
    for (const t of Object.values(SITE.diagrams[k]?.targets ?? {})) if (kindOf(t) === "node" && !prev.has(t)) { prev.set(t, k); if (hasDiagram(t)) q.push(t); }
  }
  if (!prev.has(goal)) return [start, goal].filter((k, i, a) => a.indexOf(k) === i);
  const path: string[] = [];
  for (let k: string | null = goal; k; k = prev.get(k) ?? null) path.unshift(k);
  return path;
}
/** The levels on the way down to a node: its trail, without blocks that have no diagram to show. */
const pathTo = (nodeId: string) => trailTo(nodeId).filter(hasDiagram);

function openKey(key: string, o: { replace?: boolean; expanded?: string[]; push?: boolean } = {}) {
  if (kindOf(key) === "adr" || (!hasDiagram(key) && SITE.files[key])) { select(key); return; }
  if (!hasDiagram(key)) { select(key); return; }
  const v: View = { key, expanded: o.expanded ?? [...(SITE.diagrams[key].expand ?? [])] };
  const at = stack.findIndex((x) => x.key === key);
  if (o.replace) stack = [v];
  // A level already on the way down: go back up to it instead of stacking it a second time.
  else if (at >= 0) stack = stack.slice(0, at + 1);
  // Code: the breadcrumbs say where the thing lives, not every call that was followed to reach it.
  else if (isCode(key) || nodeOf(key)) {
    const path = isCode(key) ? housed(stack.map((x) => x.key), key) : pathTo(key.slice(5));
    stack = path.map((k) => stack.find((x) => x.key === k) ?? (k === key ? v : { key: k, expanded: [] }));
  }
  else stack.push(v);
  selected = null;
  syncHash();
  draw();
}
function goTo(nodeId: string, expanded?: string[]): Promise<void> {
  const path = pathTo(nodeId);
  stack = path.map((k, i) => ({ key: k, expanded: i === path.length - 1 && expanded ? expanded : [...(SITE.diagrams[k]?.expand ?? [])] }));
  selected = null;
  syncHash();
  return draw();
}
function back() {
  if (stack.length > 1) { stack.pop(); selected = null; syncHash(); draw(); }
}
// The address always says where you are, so any moment of the map can be shared as a link:
//   #<view>[/<box>][?tour=<id>&step=<n>][&view=3d[&cam=bird]][&notes=<kind>[&notes-repo=<repo>]]
// <view> is a block's id (with - for _) or, for a file or function level, its key; <box> is the selected box;
// tour and step put the reader on that stop of a tour.
const viewSlug = (k: string) => (kindOf(k) === "node" ? k.slice(5).replace(/_/g, "-") : encodeURIComponent(k));
const mode = document.getElementById("diagram-mode") as HTMLButtonElement;
const only = document.getElementById("sequence-only")!;
const modeKey = `fraktul-diagram:${location.pathname}:${SITE.meta.root}`;
let preferSequence = !EMBED && pref(modeKey, "flow") === "sequence";
let sequenceShown = false;
const bothViews = (d: Diagram) => !!d?.sequence && !!d.lines.length;
mode.addEventListener("click", () => {
  preferSequence = !sequenceShown;
  savePref(modeKey, preferSequence ? "sequence" : "flow");
  selected = null;
  draw();
});
document.getElementById("flat-sequence")!.addEventListener("click", () => set3d(false));
function syncHash() {
  if (!stack.length) return;
  let want = viewSlug(view().key);
  if (selectedRid && current.boxes.has(selectedRid)) want += `/${encodeURIComponent(selectedRid)}`;
  const q: string[] = [];
  if (tour) q.push(`tour=${encodeURIComponent(tour.t.id)}`, `step=${tour.t.steps.indexOf(tour.step) + 1}`);
  if (bothViews(SITE.diagrams[view().key])) q.push("diagram=" + ((in3d ? preferSequence : sequenceShown) ? "sequence" : "flow"));
  if (in3d) q.push("view=3d");
  if (in3d && F3D.bird) q.push("cam=bird");
  if (notesDlg.open) q.push(`notes=${noteFilter}`);
  if (notesDlg.open && noteRepo !== "all") q.push(`notes-repo=${encodeURIComponent(noteRepo)}`);
  if (q.length) want += `?${q.join("&")}`;
  if (location.hash.slice(1) !== want) history.replaceState(null, "", `#${want}`);
  // Embedded, the brand opens what is on screen as the full fraktul, in a new tab.
  if (EMBED) (document.getElementById("home") as HTMLAnchorElement).href = webHref(`./#${want}`);
  // Every change of what is shown ends here (replaceState fires no hashchange), so this is where a host hears of it.
  tellLocation(want);
}
// Functions call each other in every direction: a caller is not "above" the function it calls, and following calls
// could go on for ever. So a code level always sits in the same place, under the block it was reached from:
// block › file › (group of a big file) › function. Opening a caller or a callee swaps the function, it does not go deeper.
const isCode = (key: string) => ["file", "part", "fn"].includes(kindOf(key));
function homeOf(key: string): string[] {
  const k = kindOf(key);
  const file = k === "fn" ? SITE.fns[key]?.file : k === "part" ? SITE.parts?.[key]?.file : key;
  const part = k === "fn" ? Object.values(SITE.parts ?? {}).find((p) => p.functions.includes(key))?.key : k === "part" ? key : undefined;
  return [file, part, k === "fn" ? key : undefined].filter((x): x is string => !!x && hasDiagram(x));
}
/** `path` with its code levels replaced by where `key` lives. */
function housed(path: string[], key: string): string[] {
  let n = path.length;
  while (n > 1 && isCode(path[n - 1])) n--;
  return [...path.slice(0, n), ...homeOf(key)];
}
/** The way down to any level: through the model's diagrams, then through files and functions. */
function stackTo(key: string): string[] {
  if (kindOf(key) === "node") return pathTo(key.slice(5));
  if (kindOf(key) === "journey") return [`node:${SITE.meta.root}`, key];
  const start = `node:${SITE.meta.root}`;
  const prev = new Map<string, string | null>([[start, null]]);
  const q = [start];
  while (q.length) {
    const k = q.shift()!;
    if (k === key) break;
    for (const t of Object.values(SITE.diagrams[k]?.targets ?? {})) if (hasDiagram(t) && !prev.has(t)) { prev.set(t, k); q.push(t); }
  }
  if (!prev.has(key)) return housed([start], key);
  const path: string[] = [];
  for (let k: string | null = key; k; k = prev.get(k) ?? null) path.unshift(k);
  return housed(path.slice(0, -1), key);
}

/**
 * Brings up anything a key names, the way a link to it does: a level of its own when it has one; else its box,
 * selected, on the first level that shows it; else (shown on no level) selected in the panel at the top. False when
 * the map has no such thing.
 */
function reveal(key: string): boolean {
  const k = kindOf(key);
  if (k === "note") {
    const block = noteBlock.get(key.slice(5));
    if (!block) return false;
    if (panel.hidden) setPanel(true);
    return reveal(`node:${block}`);
  }
  const known = k === "node" ? !!SITE.nodes[key.slice(5)] : k === "adr" ? !!adrOf(key) : hasDiagram(key) || !!SITE.files[key] || !!reqOf(key);
  if (!known) return false;
  if (hasDiagram(key)) {
    stack = stackTo(key).map((x) => ({ key: x, expanded: [...(SITE.diagrams[x]?.expand ?? [])] }));
    selected = null;
    syncHash();
    draw();
    return true;
  }
  if (panel.hidden) setPanel(true);
  if ((k === "adr" || k === "req") && stack.length) { select(key); return true; }
  const level = shownOn(key) ?? `node:${SITE.meta.root}`;
  const box = Object.entries(SITE.diagrams[level].targets).find(([, t]) => t === key)?.[0];
  stack = stackTo(level).map((x) => ({ key: x, expanded: [...(SITE.diagrams[x]?.expand ?? [])] }));
  selected = null;
  linkRid = box ?? null;
  syncHash();
  draw().then(() => { if (!box) select(key); });
  return true;
}
/** The first level, going down from the top, with a box for this key. */
function shownOn(key: string): string | null {
  const start = `node:${SITE.meta.root}`;
  const seen = new Set([start]);
  const q = [start];
  while (q.length) {
    const k = q.shift()!;
    const targets = Object.values(SITE.diagrams[k]?.targets ?? {});
    if (targets.includes(key)) return k;
    for (const t of targets) if (hasDiagram(t) && !seen.has(t)) { seen.add(t); q.push(t); }
  }
  return null;
}

// ───────────── drawing ─────────────
let zoom = { s: 1, x: 0, y: 0 };
let variants: SVGSVGElement[] = [];
let revision = 0;
function flip(text: string): string {
  const [head, ...rest] = text.split("\n");
  const swap: Record<string, string> = { LR: "TB", RL: "BT", TB: "LR", TD: "LR", BT: "RL" };
  return [head.replace(/\b(LR|RL|TB|TD|BT)\b/, (d) => swap[d]), ...rest].join("\n");
}
/** Why there is no Mermaid to draw with, once that is known; null while its file may still be on the way. */
let noMermaid: string | null = null;
/** Whether Mermaid is there to draw with. When it is known not to be, the canvas says why, and stays saying it. */
function canDraw(): boolean {
  if (typeof mermaid !== "undefined") return true;
  if (noMermaid && board.firstElementChild?.getAttribute("data-why") !== "no-mermaid") {
    const p = el("p", "error", noMermaid);
    p.setAttribute("role", "alert");
    p.setAttribute("data-why", "no-mermaid");
    board.replaceChildren(p);
  }
  return false;
}
async function draw(keepZoom = false) {
  // The one door every level comes through: a click, a theme switch or a link must not turn "this browser is too
  // old" into an error that blames the diagram. Before Mermaid's file has arrived there is nothing to draw with yet.
  if (!canDraw()) return;
  // The card is about a box of the level being replaced.
  hidePeek();
  const v = view();
  if (!keepZoom) {
    selectedRid = null;
    canvas.classList.remove("key-open");
    keyToggle.setAttribute("aria-expanded", "false");
  }
  const d = SITE.diagrams[v.key];
  const stop = tour && v.key === "node:" + tour.step.view ? tour : null;
  const focus = stop ? stop.step.focus : asked?.key === v.key ? asked.boxes : [];
  const cues = stop && narrationOf(stop.t, stop.step)?.cues;
  const rid = linkRid ?? selectedRid;
  const canFocus = (!rid || d.sequence?.actors.includes(rid)) && !stop?.step.expand?.length &&
    [...(focus ?? []), ...(cues ?? []).flatMap(c => c.focus)].every(id => d.sequence?.actors.includes(id));
  const seq = !d.lines.length || (!in3d && !want3d && preferSequence && canFocus) ? d.sequence : undefined;
  const { text, boxes } = seq ? { text: seq.source, boxes: new Map<string, Box>() } : assemble(v.key, new Set(v.expanded));
  if (seq) {
    mermaidReady = false;
    compactSequence = canvas.clientWidth < 600;
  }
  drawCrumbs();
  const request = ++revision;
  try {
    const first = drawing(await render(text));
    const alternative = seq ? text : flip(text);
    const other = alternative !== text ? drawing(await render(alternative)) : null;
    if (request !== revision) return;
    variants = [first, other].filter((s): s is SVGSVGElement => !!s);
  } catch (err) {
    if (request !== revision) return;
    variants = [];
    current = { boxes: new Map(), svg: null, els: new Map() };
    board.replaceChildren(el("div", "error", el("strong", null, "This diagram has a Mermaid error. "), String((err as Error).message ?? err), el("pre", null, text)));
    return;
  }
  const svg = variants[0];
  if (!svg) { board.replaceChildren(el("div", "error", el("strong", null, "This diagram could not be drawn. "), el("pre", null, text))); return; }
  sequenceShown = !!seq;
  mode.hidden = !bothViews(d) || in3d || want3d;
  mode.setAttribute("aria-pressed", String(sequenceShown));
  canvas.classList.toggle("sequence", sequenceShown);
  board.replaceChildren(svg);
  board.scrollTo(0, 0);
  current = { boxes, svg, els: new Map() };
  if (seq) decorateSequence(svg, seq);
  else decorate(svg, boxes);
  fold = null;
  if (variants.length > 1) {
    const lr = variants[/^flowchart LR/.test(text) ? 0 : 1];
    if (/^flowchart (LR|TD|TB)/.test(text)) foldChain(lr);
  }
  // A link can name a box on this level: select it, as a click on a plain box would.
  if (linkRid) { const b = boxes.get(visibleBox(linkRid)); linkRid = null; if (b) { selected = b.target ?? `box:${b.box}`; selectedRid = b.rid; } }
  if (selectedRid) current.els.get(selectedRid)?.classList.add("is-selected");
  syncHash();
  syncLegend();
  fit(keepZoom);
  applyTourFocus();
  drawPanel();
  logEvent({ kind: "view", stack: JSON.parse(JSON.stringify(stack)) });
  after3d();
  if (!readySent) { readySent = true; tell("ready", { title: SITE.meta.title, root: SITE.meta.root, tours: SITE.tours.length, ask: ASK, location: whereNow(lastHash) }); lastLink = lastHash; }
}

// Paint over the lifeline even in the space between two words.
function backMessages(svg: SVGSVGElement) {
  const messages = svg.querySelector("g.messages");
  if (!messages) return;
  svg.append(messages);
  for (const text of messages.querySelectorAll<SVGTextElement>("text.messageText")) {
    const r = text.getBBox();
    const paper = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    for (const [key, value] of Object.entries({ x: r.x - 3, y: r.y - 1, width: r.width + 6, height: r.height + 2, fill: "var(--paper)" }))
      paper.setAttribute(key, String(value));
    text.before(paper);
  }
}

function decorateSequence(svg: SVGSVGElement, seq: NonNullable<Diagram["sequence"]>) {
  backMessages(svg);
  function bind(g: SVGGElement, rid: string, id: string) {
    const target = "node:" + id;
    current.boxes.set(rid, { rid, box: id, target, title: titleOf(target), expandable: false, expanded: false });
    current.els.set(rid, g);
    g.dataset.rid = rid;
    g.classList.add("node");
    g.setAttribute("role", "button");
    g.setAttribute("tabindex", "0");
    g.setAttribute("aria-label", g.querySelector("text")!.textContent!);
  }
  for (const g of svg.querySelectorAll<SVGGElement>("g.actor-top")) {
    const id = g.dataset.id!;
    if (seq.actors.includes(id)) bind(g, id, id);
  }
  const messages = svg.querySelectorAll<SVGGElement>("g.message");
  for (const link of seq.links) {
    const g = messages[link.index];
    if (g?.querySelector("text")?.textContent?.trim() !== link.label) continue;
    bind(g, "message:" + link.target, link.target);
    const r = g.getBBox(), hit = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    for (const [k,v] of Object.entries({ x: r.x, y: r.y - 5, width: r.width, height: Math.max(40, r.height + 6), fill: "transparent" }))
      hit.setAttribute(k, String(v));
    g.prepend(hit);
  }
  board.append(el("p", "sequence-key", "Solid arrows are requests. Dashed arrows are replies." +
    (current.boxes.size ? " Underlined names open details." : "")));
}

/** What Mermaid 13 draws a flowchart with. A drawing is cut down to these. */
const DRAWN = new Set(["svg", "g", "path", "rect", "circle", "ellipse", "polygon", "polyline", "line", "text", "tspan", "title", "desc", "defs", "marker", "linearGradient", "stop"]);
/** Attributes that only name a thing (a box's id in `data-id`, a class): any words may stand in them. */
const NAMES = /^(id|class|role|data-.+|aria-.+)$/;
/** The functions a `style` may use, and no name at all (a bracket that groups arithmetic). None takes an address. */
const STYLE_FUNCTIONS = new Set(["", "rgb", "rgba", "hsl", "hsla", "color", "var", "calc", "clamp", "min", "max"]);
/**
 * Whether every bracket in a style is opened by a function it may use. Mermaid works its colours out in a style on
 * the drawing itself, with `var()`, `color()`, `calc()` and `clamp()`; without that style a plain box has no fill.
 * A list of what may be used, since CSS will gain functions that fetch and a list of those would fall behind.
 */
function styleFunctionsAllowed(css: string): boolean {
  for (let at = css.indexOf("("); at !== -1; at = css.indexOf("(", at + 1)) {
    let from = at;
    while (from > 0 && /[\w-]/.test(css[from - 1])) from--;
    if (!STYLE_FUNCTIONS.has(css.slice(from, at).toLowerCase())) return false;
  }
  return true;
}
/**
 * Whether an attribute of a drawing is kept. One that handles an event goes; so does a link to anywhere but inside
 * the drawing. A `style` stays if its functions are allowed ones and nothing in it imports, names a script or uses a
 * backslash (which could spell a function's name). Any other value that could fetch goes: `url(` to anywhere but
 * `#id`, CSS's image functions (`image-set('…')` takes a bare address) and `src('…')`, `@import`, a script address,
 * or a backslash. The whole attribute goes, so a `font-family="Image Sans"` on a label is lost with it: safe, and
 * rare.
 */
function attributeStays(a: Attr): boolean {
  if (/^on/i.test(a.name)) return false;
  if (a.localName === "href") return a.value.startsWith("#");
  if (NAMES.test(a.name)) return true;
  const v = a.value.replace(/[\u0000-\u0020]/g, "");
  if (a.name === "style") return styleFunctionsAllowed(a.value) && !/@import|script:|\\/i.test(v);
  return !/url\((?!["']?#)|image|src\(|@import|script:|\\/i.test(v);
}
/**
 * Mermaid's drawing, as an element for the page. Mermaid draws labels as SVG text and refuses links that run script,
 * but it does draw an outside link, an outside image and an animation when diagram text asks for one, and a map
 * sends nothing anywhere. So the text is read as a document of its own, where nothing runs or loads, cut down to
 * plain shapes and text, and only then brought into the page: a link keeps its words and loses the link, anything
 * else outside the list goes, and no attribute handles an event, points outside the drawing or fetches. Null when
 * the text is not a drawing. The small-line marker (SMALL in src/lib/mermaid.ts) becomes the small style here, so
 * the map and the peek card's small drawing both get it; a long small line may wrap, so every line from it on.
 */
function drawing(svgText: string): SVGSVGElement | null {
  const doc = new DOMParser().parseFromString(svgText, "image/svg+xml"), root = doc.documentElement;
  if (root.localName !== "svg" || doc.querySelector("parsererror")) return null;
  root.querySelectorAll("a").forEach((e) => e.replaceWith(...e.childNodes));
  root.querySelectorAll("*").forEach((e) => { if (!DRAWN.has(e.localName)) e.remove(); });
  for (const e of [root, ...root.querySelectorAll("*")]) for (const a of [...e.attributes]) if (!attributeStays(a)) e.removeAttribute(a.name);
  root.querySelectorAll("g.node, g.cluster").forEach((g) => {
    let small = false;
    g.querySelectorAll(":scope > text tspan").forEach((t) => {
      if (t.textContent!.startsWith("\u2063")) { small = true; t.textContent = t.textContent!.slice(1); }
      if (small) t.classList.add("small-line");
    });
  });
  // Mermaid calls the whole drawing one image, which hides the boxes inside it from a screen reader.
  root.setAttribute("role", "group");
  return document.importNode(root, true) as unknown as SVGSVGElement;
}

function ridOf(elem: Element): string | null {
  return elem.getAttribute("data-id");
}

/** What Mermaid draws a box with: everything in its group but the label and the badge fraktul adds. */
const SHAPE = ":scope > :not(text, .drill-badge)";
let gradientCount = 0;
/** y2k style: district and plain boxes get a brushed-metal fill (an SVG gradient made from the --metal-* tokens). */
function chromeMetal(svg: SVGSVGElement) {
  if (document.documentElement.dataset.style !== "y2k") return;
  const NS = "http://www.w3.org/2000/svg";
  const cs = getComputedStyle(document.documentElement);
  const stops = [0, 1, 2, 3, 4].map((i) => cs.getPropertyValue(`--metal-${i}`).trim()).filter(Boolean);
  if (stops.length < 5) return;
  const id = `fk-metal-${++gradientCount}`;
  const defs = document.createElementNS(NS, "defs");
  const lg = document.createElementNS(NS, "linearGradient");
  lg.setAttribute("id", id);
  lg.setAttribute("x1", "0"); lg.setAttribute("y1", "0"); lg.setAttribute("x2", "0"); lg.setAttribute("y2", "1");
  [0, 0.42, 0.5, 0.58, 1].forEach((o, i) => {
    const st = document.createElementNS(NS, "stop");
    st.setAttribute("offset", String(o));
    st.setAttribute("stop-color", stops[i]);
    lg.append(st);
  });
  defs.append(lg);
  svg.prepend(defs);
  const CATEGORY = ["model", "code", "human", "data", "ext", "fn", "fnx", "file", "focus"];
  svg.querySelectorAll("g.node").forEach((g) => {
    if (CATEGORY.some((c) => g.classList.contains(c))) return;
    g.querySelectorAll(SHAPE).forEach((shape) => { if (shape.getAttribute("fill") !== "none") (shape as SVGElement).style.setProperty("fill", `url(#${id})`, "important"); });
    g.classList.add("is-metal");
  });
}

/** The mark at a box's corner that says it opens. `size` keeps it readable in a drawing that is shown smaller. */
function openBadge(g: SVGGraphicsElement, b: Box, size = 1): SVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const bb = g.getBBox();
  const badge = document.createElementNS(NS, "g");
  badge.setAttribute("class", "drill-badge");
  badge.setAttribute("data-testid", "fraktul-map-open-badge");
  badge.setAttribute("transform", `translate(${bb.x + bb.width - 4},${bb.y + 4}) scale(${size})`);
  const c = document.createElementNS(NS, "circle");
  c.setAttribute("r", "9");
  const p = document.createElementNS(NS, "path");
  // Two stacked sheets: "there is a diagram inside".
  p.setAttribute("d", b.expandable || hasDiagram(b.target) ? "M-4.5,-1.5h6v5h-6z M-2,-4h6v5" : "M-3.5,-4h5l2,2v6h-7z");
  badge.append(c, p);
  return badge;
}

function decorate(svg: SVGSVGElement, boxes: Map<string, Box>) {
  svg.dataset.decorated = "1";
  chromeMetal(svg);
  svg.querySelectorAll("g.node").forEach((g) => {
    const rid = ridOf(g);
    const b = rid ? boxes.get(rid) : undefined;
    if (!b) return;
    (g as HTMLElement).dataset.rid = b.rid;
    current.els.set(b.rid, g);
    g.setAttribute("tabindex", "0");
    // Mermaid breaks a long label into lines: at a space, which it drops, or after a hyphen or a slash, which it
    // keeps. The name a screen reader says, and a test looks for, is the label put back together.
    const text = g.querySelector("text");
    if (text) g.setAttribute("aria-label", [...text.querySelectorAll("tspan")].reduce((s, t) => s + (t.hasAttribute("x") && s && !/[-/]$/.test(s) ? " " : "") + t.textContent, "") || text.textContent!);
    g.setAttribute("role", "button");
    if (openable(b.target) && b.target !== view().key) {
      g.classList.add("is-drill");
      g.append(openBadge(g as SVGGraphicsElement, b));
    }
    if (b.target && statusOf(b.target) === "planned") g.classList.add("is-planned");
  });
  svg.querySelectorAll("g.cluster").forEach((g) => {
    const b = boxes.get(g.getAttribute("data-id") ?? "");
    if (!b || !b.expanded) return;
    g.classList.add("is-expanded");
    (g as HTMLElement).dataset.rid = b.rid;
    current.els.set(b.rid, g);
  });
}

// ───────────── zoom and pan ─────────────
function applyZoom() {
  // A card sits beside where its box was: once the diagram moves or scales under it, it could be over the box.
  if (!peek.hidden) hidePeek();
  if (sequenceShown && current.svg) {
    const v = current.svg.viewBox.baseVal;
    current.svg.style.width = v.width * zoom.s + "px";
    current.svg.style.height = v.height * zoom.s + "px";
    return;
  }
  if (current.svg) current.svg.style.transform = `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})`;
}
/** The page around the map shows the tour itself (docs: Add to your site, `card`): then no card is drawn over the diagram. */
let cardAway = false;
const cardSeen = () => !tourCard.hidden && !(cardAway && !replay);
/** The tour card where it covers the diagram (open, over the canvas, not dragged aside), relative to the canvas, or null. */
function cardOver(r: DOMRect): { left: number; top: number; right: number; bottom: number } | null {
  if (!cardSeen() || tourCard.parentElement !== canvas || tourCard.classList.contains("is-min") || tourCard.classList.contains("is-moved")) return null;
  const c = tourCard.getBoundingClientRect();
  return { left: c.left - r.left, top: c.top - r.top, right: c.right - r.left, bottom: c.bottom - r.top };
}
// Keep Mermaid's shapes, arrowheads and spacing. Only the joins between rows need a new route.
let fold: ((scale: number) => { svg: SVGSVGElement; z: typeof zoom } | undefined) | null;
function foldChain(lr: SVGSVGElement) {
  if (lr.querySelector(".cluster, .edge-pattern-dotted, .edge-pattern-dashed")) return;
  const nodes = [...lr.querySelectorAll<SVGGElement>("g.node")];
  const edges = [...lr.querySelectorAll<SVGGElement>("g.flowchart-link")];
  if (nodes.length < 3 || edges.length !== nodes.length - 1 || nodes.some(g => !g.transform.baseVal.numberOfItems)) return;
  const x = (g: SVGGElement) => g.transform.baseVal.getItem(0).matrix.e;
  nodes.sort((a,b) => x(a) - x(b));
  const byPair = new Map(edges.map(g => [g.dataset.ast, g]));
  const joins = nodes.slice(1).map((n,i) => byPair.get(`e:${nodes[i].dataset.id}>${n.dataset.id}`));
  if (joins.some(g => !g || g.querySelectorAll(".marker").length !== 1)) return;
  const paths = joins.map(g => g!.querySelector<SVGPathElement>("path:not(.marker)")!);
  if (paths.some(p => !p)) return;
  const starts = paths.map(p => p.getPointAtLength(0));
  const ends = paths.map(p => p.getPointAtLength(p.getTotalLength()));
  if (starts.some((p,i) => p.y !== ends[i].y || p.x >= ends[i].x)) return;
  const { width, height } = lr.viewBox.baseVal;
  const left = [0, ...ends.map(p => p.x)], right = [...starts.map(p => p.x), width];
  const labelWidth = Math.max(0, ...[...lr.querySelectorAll(".edgeLabel rect")].map(r => Number(r.getAttribute("width"))));
  const gap = labelWidth ? height + 36 : 36;
  const stride = height + gap;
  // One pass per possible row length, stopping once the width alone rules out an improvement.
  fold = scale => {
    let columns = 0, w = 0, h = 0;
    for (let count = 2; count < nodes.length; count++) {
      if (fitSize(right[count - 1] + 64, 1).s <= scale) break;
      let longest = labelWidth;
      for (let i = 0; i < nodes.length; i += count)
        longest = Math.max(longest, right[Math.min(i + count, nodes.length) - 1] - left[i]);
      const size = fitSize(longest + 64, Math.ceil(nodes.length / count) * stride - gap);
      if (size.s > scale) {
        columns = count;
        w = longest + 64;
        h = Math.ceil(nodes.length / count) * stride - gap;
        scale = size.s;
      }
    }
    if (!columns) return;
    const svg = lr.cloneNode(true) as SVGSVGElement;
    svg.removeAttribute("data-decorated");
    svg.querySelectorAll(".drill-badge").forEach(g => g.remove());
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.setAttribute("width", String(w));
    svg.setAttribute("height", String(h));
    const shift = (i: number) => {
      const row = Math.floor(i / columns);
      return { x: 32 - left[row * columns], y: row * stride };
    };
    const move = (g: Element, dx: number, dy: number) =>
      g.setAttribute("transform", `translate(${dx},${dy}) ${g.getAttribute("transform") ?? ""}`);
    const copies = new Map([...svg.querySelectorAll<SVGGElement>("g.node, g.edge")].map(g => [g.dataset.ast, g]));
    const labels = new Map([...svg.querySelectorAll<SVGGElement>("g.edgeLabel")].map(g => [g.dataset.id, g]));
    nodes.forEach((node,i) => {
      const a = shift(i), b = shift(i+1);
      move(copies.get(node.dataset.ast)!, a.x, a.y);
      if (!joins[i]) return;
      const edge = copies.get(joins[i]!.dataset.ast)!;
      const label = labels.get(edge.dataset.id);
      if (a.y === b.y) {
        move(edge, a.x, a.y);
        if (label) move(label, a.x, a.y);
      } else {
        const start = starts[i], end = ends[i], mid = a.y + height + gap / 2;
        edge.querySelector("path:not(.marker)")!.setAttribute("d",
          `M${start.x+a.x},${start.y+a.y} H${w-8} V${mid} H8 V${end.y+b.y} H${end.x+b.x}`);
        move(edge.querySelector(".marker")!, b.x, b.y);
        if (label) move(label, w/2 - (start.x+end.x)/2, mid-start.y);
      }
    });
    return { svg, z: placement(svg) };
  };
}

// Use the same margins, legend and tour card for the comparison and the final placement.
function fit(keepZoom = false) {
  if (!current.svg) return;
  if (sequenceShown) {
    if (!keepZoom) zoom = { s: 1, x: 0, y: 0 };
    const card = cardOver(canvas.getBoundingClientRect());
    board.style.paddingTop = card ? card.bottom + 10 + "px" : "";
    applyZoom();
    return;
  }
  board.style.paddingTop = "";
  let best = variants.map(svg => ({ svg, z: placement(svg) })).sort((a,b) => b.z.s - a.z.s)[0];
  if (!best) return;
  if (fold && !in3d && !want3d && best.z.s * 14 < 12) {
    const candidate = fold(best.z.s);
    if (candidate) best = candidate;
  }
  if (best.svg !== current.svg) {
    board.replaceChildren(best.svg);
    current.svg = best.svg;
    current.els.clear();
    if (!best.svg.dataset.decorated) decorate(best.svg, current.boxes);
    else for (const g of best.svg.querySelectorAll<SVGGElement>("g.node, g.cluster")) if (g.dataset.rid) current.els.set(g.dataset.rid!, g);
    best.svg.querySelectorAll(".is-selected").forEach(g => g.classList.remove("is-selected"));
    if (selectedRid) current.els.get(selectedRid)?.classList.add("is-selected");
    applyTourFocus();
  }
  if (!keepZoom) zoom = best.z;
  applyZoom();
}
function placement(svg: SVGSVGElement) {
  const { width: w, height: h } = svg.viewBox.baseVal;
  svg.style.width = `${w}px`;
  svg.style.height = `${h}px`;
  svg.style.maxWidth = "none";
  return fitSize(w, h);
}
function fitSize(w: number, h: number) {
  const r = canvas.getBoundingClientRect();
  const pad = r.width < 600 ? 14 : 40;
  const legendH = legend.offsetHeight && !keyToggle.offsetHeight ? legend.offsetHeight + 12 : 0;
  type Area = { x: number; y: number; w: number; h: number };
  // A narrow or low area (beside or above the card in a small frame) keeps the narrow margin.
  const padIn = (a: Area) => Math.min(pad, a.w < 600 || a.h < 240 ? (EMBED ? 8 : 14) : pad);
  const fitArea = (a: Area) => {
    const p = padIn(a);
    const s = Math.max(0.15, Math.min(1.25, (a.w - p * 2) / w, (a.h - p * 2) / h));
    return { s, x: a.x + (a.w - w * s) / 2, y: a.y + Math.max(p / 2, (a.h - h * s) / 2) };
  };
  const whole = fitArea({ x: 0, y: 0, w: r.width, h: r.height - legendH });
  let result = whole;
  // While the tour card sits open over the canvas, fit the diagram into the area the card leaves (beside it or under
  // it, whichever shows the diagram bigger) whenever the whole-canvas fit would reach under the card and that area
  // is big enough to read in. showStep fits again once the card holds the stop's text, so its height is known.
  const card = cardOver(r);
  if (card) {
    const under = (z: typeof whole) => z.x < card.right && z.x + w * z.s > card.left && z.y < card.bottom && z.y + h * z.s > card.top;
    if (under(whole)) {
      const gap = 8;
      const areas: Area[] = [
        { x: card.right + gap, y: 0, w: r.width - card.right - gap, h: r.height - legendH },
        { x: 0, y: card.bottom + gap, w: r.width, h: r.height - card.bottom - gap - legendH },
        { x: 0, y: 0, w: r.width, h: card.top - gap }, // the card is a strip along the bottom of a small embedded map
      ].filter((a) => a.w - padIn(a) * 2 >= 240 && a.h - padIn(a) * 2 >= 50);
      const best = areas.map(fitArea).sort((a, b) => b.s - a.s)[0];
      if (best) result = best;
    }
  }
  return result;
}
function zoomAt(f: number, cx?: number, cy?: number) {
  const r = canvas.getBoundingClientRect();
  const x = cx ?? r.width / 2, y = cy ?? r.height / 2;
  const s = Math.min(4, Math.max(0.1, zoom.s * f));
  zoom = { s, x: x - ((x - zoom.x) * s) / zoom.s, y: y - ((y - zoom.y) * s) / zoom.s };
  applyZoom();
}
canvas.addEventListener("wheel", (e) => {
  if (sequenceShown || (e.target as Element).closest(".legend, .space-key")) return;
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > Math.abs(e.deltaX) * 2 && !e.shiftKey) zoomAt(Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top);
  else { zoom.x -= e.deltaX; zoom.y -= e.deltaY; applyZoom(); }
}, { passive: false });
let drag: { x: number; y: number; zx: number; zy: number; moved: boolean } | null = null;
// Two fingers on a touch screen: pinch to zoom around the point between them.
const touches = new Map<number, { x: number; y: number }>();
// The point between the fingers when the pinch began stays between them: the fingers zoom and move the map together.
let pinch: { d: number; s: number; x: number; y: number; cx: number; cy: number } | null = null;
const spread = () => { const [a, b] = [...touches.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; };
canvas.addEventListener("pointerdown", (e) => {
  if (sequenceShown || (e.target as Element).closest(".tour-card, .legend, .space-key, .key-toggle, .peek, .rec-bar")) return;
  // A press is the start of a click or a drag, not a rest: a card about to show would land mid-pan.
  cancelPeekWait();
  if (e.pointerType === "touch") {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2 && !in3d) {
      const p = spread(), r = canvas.getBoundingClientRect();
      pinch = { d: p.d, s: zoom.s, x: zoom.x, y: zoom.y, cx: p.cx - r.left, cy: p.cy - r.top };
      if (drag) drag.moved = true;
      return;
    }
  }
  drag = { x: e.clientX, y: e.clientY, zx: zoom.x, zy: zoom.y, moved: false };
});
const dropTouch = (e: PointerEvent) => { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; };
window.addEventListener("pointerup", dropTouch);
window.addEventListener("pointercancel", dropTouch);
window.addEventListener("pointermove", (e) => {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && touches.size === 2) {
    const p = spread(), r = canvas.getBoundingClientRect();
    const s = Math.min(4, Math.max(0.1, (pinch.s * p.d) / pinch.d)), k = s / pinch.s;
    zoom = { s, x: p.cx - r.left - (pinch.cx - pinch.x) * k, y: p.cy - r.top - (pinch.cy - pinch.y) * k };
    applyZoom();
    return;
  }
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.abs(dx) + Math.abs(dy) > 4) { drag.moved = true; canvas.classList.add("is-panning"); hidePeek(); }
  if (drag.moved) { zoom.x = drag.zx + dx; zoom.y = drag.zy + dy; applyZoom(); }
});
window.addEventListener("pointerup", () => { setTimeout(() => { drag = null; canvas.classList.remove("is-panning"); }, 0); });
(document.getElementById("zoom-in") as HTMLElement).addEventListener("click", () => zoomAt(1.25));
(document.getElementById("zoom-out") as HTMLElement).addEventListener("click", () => zoomAt(0.8));
(document.getElementById("zoom-fit") as HTMLElement).addEventListener("click", () => fit());
let compactSequence = canvas.clientWidth < 600;
window.addEventListener("resize", () => {
  const compact = canvas.clientWidth < 600;
  if (sequenceShown && compact !== compactSequence) draw(true);
  else if (!in3d) fit();
  compactSequence = compact;
});

// ───────────── clicks on boxes ─────────────
/** The box or expanded block an element belongs to (walks up to the element decorate() tagged). */
function ridElement(start: Element | null): HTMLElement | null {
  for (let n: Element | null = start; n && n !== board; n = n.parentElement) if ((n as HTMLElement).dataset?.rid) return n as HTMLElement;
  return null;
}
function boxFromEvent(e: Event): Box | null {
  const g = ridElement(e.target as Element);
  return g ? current.boxes.get(g.dataset.rid!) ?? null : null;
}
// One way down: click a box with the badge to open it. A plain box shows what it is on the right.
board.addEventListener("click", (e) => {
  if (drag?.moved) return;
  clickBox(boxFromEvent(e));
});
function clickBox(b: Box | null) {
  if (!b) { if (selected) { selected = null; drawPanel(); markSelected(); } return; }
  hidePeek();
  // On a whole journey a step is a stop to stand on, and the person it is for is only a name.
  const stop = stopOf(b.target);
  if (stop) { startTour(stop.t.id, stop.s.id); return; }
  if (!b.target && journeyOf(view().key)) return;
  if (b.target && hasDiagram(b.target) && b.target !== view().key) { openKey(b.target); return; }
  // Anything without a level of its own (a plain box, a file with no diagram, an ADR) is shown in the panel, and the
  // box stays marked and named in the address.
  selected = b.target ?? `box:${b.box}`;
  if (panel.hidden) setPanel(true);
  markSelected(b.rid);
  drawPanel();
  logEvent({ kind: "select", key: selected });
}
board.addEventListener("keydown", (e) => {
  const b = boxFromEvent(e);
  if (!b) return;
  // Every box is a button: Enter or Space does what a click does (opens it, or selects it and shows it on the right).
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); clickBox(b); }
})
function markSelected(rid?: string) {
  current.svg?.querySelectorAll(".is-selected").forEach((x) => x.classList.remove("is-selected"));
  if (rid) current.els.get(rid)?.classList.add("is-selected");
  selectedRid = rid ?? null;
  syncHash();
}

// ───────────── peek: hover a box to see what is inside ─────────────
const peekCache = new Map<string, string>();
let peekTimer = 0, hideTimer = 0, peekFor = "", peekG: Element | null = null;
let peekWait: { rid: string; x: number; y: number } | null = null; // the box a card is waiting to show for
const PEEK_DELAY = 380;
// Once the pointer is outside the bridge (below), it has this long to come back before the card goes.
const PEEK_GRACE = 300;
// The way from a box to its card's Open button can be long and need not be straight: it may cross empty canvas, edges
// and other boxes. So while a card is shown, the whole region spanning the box and the card (their convex hull, with
// some slack for a wobbly hand) is a bridge: anywhere on it keeps the card, and another box on it only takes over
// once the pointer rests there.
const BRIDGE_SLACK = 24;
type Pt = { x: number; y: number };
function hull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Pt[]) => {
    const h: Pt[] = [];
    for (const q of list) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); }
    h.pop();
    return h;
  };
  return [...half(p), ...half([...p].reverse())];
}
function onBridge(x: number, y: number): boolean {
  if (peek.hidden || !peekG?.isConnected) return false;
  const corners = (r: DOMRect, m: number) => [{ x: r.left - m, y: r.top - m }, { x: r.right + m, y: r.top - m }, { x: r.right + m, y: r.bottom + m }, { x: r.left - m, y: r.bottom + m }];
  const h = hull([...corners(peekG.getBoundingClientRect(), BRIDGE_SLACK), ...corners(peek.getBoundingClientRect(), BRIDGE_SLACK)]);
  // The hull turns the same way at every corner, so a point inside is on the same side of every edge.
  return h.every((a, i) => { const b = h[(i + 1) % h.length]; return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0; });
}
function cancelPeekWait() { clearTimeout(peekTimer); peekWait = null; }
function waitToPeek(b: Box, g: Element, x: number, y: number) {
  clearTimeout(peekTimer);
  peekWait = { rid: b.rid, x, y };
  peekTimer = window.setTimeout(() => { peekWait = null; showPeek(b, g); }, PEEK_DELAY);
}
board.addEventListener("pointerover", (e) => {
  const pe = e as PointerEvent;
  // A preview on hover needs a mouse: on a touch screen the tap opens the block instead. A pressed button is a drag.
  if (pe.pointerType !== "mouse" || drag || pe.buttons) return;
  // In a low frame the card would cover the very boxes to go to next. A host that is asked questions from it keeps it.
  if (EMBED && lowFrame.matches && !ASK) return;
  const b = boxFromEvent(e);
  if (!b || !b.target || b.expanded) return;
  if (peekFor === b.rid) { keepPeek(); cancelPeekWait(); return; }
  if (peekWait?.rid === b.rid) return;
  waitToPeek(b, ridElement(e.target as Element)!, pe.clientX, pe.clientY);
});
board.addEventListener("pointerout", (e) => {
  const to = (e as PointerEvent).relatedTarget as Element | null;
  const next = to ? ridElement(to) : null;
  if (peekWait && next?.dataset.rid !== peekWait.rid) cancelPeekWait();
});
window.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse") return;
  // Crossing another box on the way to the card is not resting on it: its card waits until the pointer stops.
  if (peekWait && !peek.hidden && Math.hypot(e.clientX - peekWait.x, e.clientY - peekWait.y) > 3) {
    const b = current.boxes.get(peekWait.rid), g = current.els.get(peekWait.rid);
    if (b && g) waitToPeek(b, g, e.clientX, e.clientY);
  }
  if (peek.hidden) return;
  if (onBridge(e.clientX, e.clientY)) keepPeek();
  else if (!hideTimer) laterHidePeek();
});
// Out of the window: no more moves will come to say where the pointer went.
document.documentElement.addEventListener("pointerleave", () => { if (!peek.hidden) laterHidePeek(); });
function keepPeek() { clearTimeout(hideTimer); hideTimer = 0; }
// The grace running out closes only the card: a box the pointer has moved on to may be waiting to show its own.
function laterHidePeek() { clearTimeout(hideTimer); hideTimer = window.setTimeout(closePeek, PEEK_GRACE); }
function closePeek() { keepPeek(); peek.hidden = true; peekFor = ""; peekG = null; }
function hidePeek() { cancelPeekWait(); closePeek(); }

async function showPeek(b: Box, g: Element) {
  const key = b.target!;
  keepPeek();
  peekFor = b.rid;
  peekG = g;
  logEvent({ kind: "point", rid: b.rid });
  const head = el("div", "peek-head", el("strong", null, b.title), chip(key));
  const body: HTMLElement[] = [];
  const sum = summaryOf(key);
  if (sum) body.push(el("p", null, sum.length > 240 ? `${sum.slice(0, 237)}…` : sum));
  const mini = el("div", "peek-mini");
  if (hasDiagram(key)) { mini.append(el("span", "muted", "…")); body.push(mini); }
  const actions = el("div", "peek-actions");
  // Show does what a click on the box does: select it, so it is marked and named in the address.
  if (openable(key)) actions.append(button(hasDiagram(key) ? "Open ↘" : "Show", "btn small primary", () => { hidePeek(); if (hasDiagram(key)) openKey(key); else clickBox(b); }));
  actions.append(el("span", "muted hint", "or click the box"));
  const ask = askButton(key);
  if (ask) actions.prepend(ask);
  peek.replaceChildren(head, ...body, actions);
  peek.hidden = false;
  placePeek(g);
  if (hasDiagram(key)) {
    try {
      let svg = peekCache.get(key);
      if (!svg) { svg = await render(SITE.diagrams[key].sequence?.source ?? assemble(key, new Set(), { mini: true }).text); peekCache.set(key, svg); }
      if (peekFor !== b.rid) return;
      const s = drawing(svg);
      if (s) { mini.replaceChildren(s); backMessages(s); chromeMetal(s); }
      if (s) { s.removeAttribute("width"); s.removeAttribute("height"); s.style.maxWidth = "100%"; s.style.maxHeight = "220px"; }
      if (s) markOpenable(s, key);
      placePeek(g);
    } catch { mini.replaceChildren(el("span", "muted", "(preview failed)")); }
  }
}
/** The preview marks the boxes that open too, so the reader sees how far down it goes before opening it. */
function markOpenable(svg: SVGSVGElement, key: string) {
  const { boxes } = assemble(key, new Set(), { mini: true });
  const shown = svg.getBoundingClientRect().width / (svg.viewBox.baseVal.width || 1);
  svg.style.overflow = "visible"; // a badge stands a little outside its box, and a box can touch the edge
  svg.querySelectorAll<SVGGraphicsElement>("g.node").forEach((g) => {
    const b = boxes.get(ridOf(g) ?? "");
    if (b && openable(b.target) && b.target !== key) g.append(openBadge(g, b, Math.min(2.5, Math.max(1, 0.75 / (shown || 1)))));
  });
}
function placePeek(g: Element) {
  const r = g.getBoundingClientRect(), c = canvas.getBoundingClientRect();
  const w = peek.offsetWidth, h = peek.offsetHeight, gap = 12;
  const box = { left: r.left - c.left, right: r.right - c.left, top: r.top - c.top, bottom: r.bottom - c.top };
  const clampX = (x: number) => Math.max(8, Math.min(c.width - w - 8, x));
  const clampY = (y: number) => Math.max(8, Math.min(c.height - h - 8, y));
  // Beside the box if it fits, else below or above it; never on top of the box the pointer is on. Beside it, the
  // card's foot (where Open is) lines up with the box's foot: Open is a short way from the box, and it stays put
  // when the preview arrives and the card grows (upwards).
  let x: number, y: number;
  if (box.right + gap + w <= c.width - 8) { x = box.right + gap; y = clampY(box.bottom - h); }
  else if (box.left - gap - w >= 8) { x = box.left - gap - w; y = clampY(box.bottom - h); }
  else if (box.bottom + gap + h <= c.height - 8) { x = clampX(box.left); y = box.bottom + gap; }
  else if (box.top - gap - h >= 8) { x = clampX(box.left); y = box.top - gap - h; }
  else { x = clampX(box.right + gap); y = clampY(box.top); }
  peek.style.left = `${x}px`;
  peek.style.top = `${y}px`;
}

// ───────────── breadcrumbs ─────────────
function drawCrumbs() {
  crumbsEl.replaceChildren(...stack.map((v, i) => {
    const last = i === stack.length - 1;
    const li = el("li", last ? "here" : null);
    li.dataset.testid = "fraktul-map-crumb";
    if (last) li.append(el("span", null, titleOf(v.key)));
    else li.append(button(titleOf(v.key), "crumb", () => { stack = stack.slice(0, i + 1); selected = null; syncHash(); draw(); }));
    return li;
  }));
  const up = document.getElementById("back") as HTMLButtonElement;
  up.disabled = stack.length < 2;
  // "Up to <parent>" is a span, so a phone can show the arrow alone; the crumbs beside it already name the parent.
  const label = stack.length > 1 ? `Up to ${titleOf(stack[stack.length - 2].key)}` : "Up";
  up.replaceChildren("↑ ", el("span", "up-text", label));
  up.setAttribute("aria-label", label);
  // On a phone the trail is one line that scrolls sideways: start it at the end, where you are.
  crumbsEl.scrollLeft = crumbsEl.scrollWidth;
}

// ───────────── the details panel ─────────────
function chip(key: string): HTMLElement {
  const st = statusOf(key);
  const k = kindOf(key);
  const label = st ?? (k === "fn" ? "function" : k === "file" ? (SITE.files[key]?.lang === "other" ? "file" : "code") : k === "adr" ? "decision" : k === "req" ? "requirement" : k === "part" ? "group" : k === "journey" ? "journey" : k === "stop" ? "tour stop" : k === "end" ? "an end" : "");
  return el("span", `chip chip-${st ?? k}`, label);
}
/** A map of several repos says which one a block, file or function is in. */
const manyRepos = Object.keys(SITE.meta.repos).length > 1;
const repoTitle = (repo: string | null) => (repo ? SITE.meta.repos[repo]?.title ?? repo : "");
function repoChip(repo: string | null): HTMLElement | null {
  if (!manyRepos || !repo) return null;
  const c = el("span", "chip repo-chip", repoTitle(repo));
  c.dataset.testid = "fraktul-map-repo";
  c.title = `In the repo ${repoTitle(repo)}`;
  return c;
}
function summaryOf(key: string): string {
  const k = kindOf(key);
  if (k === "node") return SITE.nodes[key.slice(5)]?.summary ?? "";
  if (k === "file") return SITE.files[key]?.doc ?? "";
  if (k === "fn") return SITE.fns[key]?.doc ?? "";
  if (k === "part") { const p = SITE.parts?.[key]; return p ? `${p.functions.length} functions of ${titleOf(p.file)}. ${p.note}` : ""; }
  if (k === "adr") { const a = adrOf(key); return a ? `${a.title}. ${a.status}` : ""; }
  if (k === "req") return reqOf(key)?.title ?? "";
  if (k === "stop") return stopOf(key)?.s.text ?? "";
  if (k === "journey") return journeyOf(key)?.summary ?? "";
  return "";
}
function link(label: string, key: string, cls = "a"): HTMLElement {
  const b = button(label, cls, () => (hasDiagram(key) ? openKey(key) : select(key)));
  if (!openable(key)) b.disabled = true;
  return b;
}
/** "Open on GitLab ↗" for a repo's source link; a private remote says so, since many readers cannot open it. */
function sourceLink(repo: string, href: string): HTMLElement {
  const r = SITE.meta.repos[repo];
  const a = ext(`Open on ${r?.host ?? "the repo host"} ↗`, href);
  a.dataset.testid = "fraktul-map-source-link";
  const p = el("p", null, a);
  if (r?.restricted) { const note = el("span", "muted small", " 🔒 private repo: needs access"); note.dataset.testid = "fraktul-map-private-note"; p.append(note); }
  return p;
}
function ext(label: string, href: string): HTMLElement {
  const a = el("a", "ext", label) as HTMLAnchorElement;
  a.href = href; a.target = "_blank"; a.rel = "noopener";
  return a;
}
// Something picked from the panel or the search, not from a box: no box stays marked for it.
function select(key: string) {
  selected = key;
  if (panel.hidden) setPanel(true);
  drawPanel();
  markSelected();
}

function drawPanel() {
  const key = selected ?? view().key;
  const parts: (HTMLElement | null)[] = [];
  const k = kindOf(key);
  const isView = !selected;
  const eyebrow = el("span", "eyebrow", isView ? "You are looking at" : "Selected"), kind = chip(key);
  const hide = button("⟩", "btn icon small panel-hide", () => setPanel(false), "Hide the details panel (\\)");
  eyebrow.dataset.testid = "fraktul-map-panel-eyebrow"; kind.dataset.testid = "fraktul-map-panel-chip"; hide.dataset.testid = "fraktul-map-panel-hide";
  parts.push(el("div", "panel-top", eyebrow, ["node", "file", "fn"].includes(k) ? repoChip(repoOf(key)) : null, kind, hide), askButton(key));
  const box = k === "box" && selectedRid ? current.boxes.get(selectedRid) : undefined;
  if (box?.exit) {
    const destination = box.exit;
    parts.push(el("h2", null, titleOf(destination)), el("p", "muted", trailTo(destination.slice(5)).map(titleOf).join(" › ")),
      testId(button(`Leave this level for ${titleOf(destination)}`, "btn primary", () => { if (tour) endTour(); reveal(destination); }), "leave"));
  } else if (box?.flow) parts.push(el("h2", null, box.flow));
  else if (k === "box") parts.push(el("h2", null, key.slice(4)), el("p", "muted", "A plain box: nothing is linked to it yet. Add a node with this id, or a %% @link line, to make it a block."));
  if (k === "node") parts.push(...nodePanel(SITE.nodes[key.slice(5)], isView));
  if (k === "file") parts.push(...filePanel(SITE.files[key]));
  if (k === "fn") parts.push(...fnPanel(SITE.fns[key]));
  if (k === "part" && SITE.parts?.[key]) parts.push(...partPanel(SITE.parts[key]));
  if (k === "adr") parts.push(...adrPanel(adrOf(key)));
  if (k === "req") parts.push(...reqPanel(key));
  if (k === "journey") parts.push(...journeyPanel(journeyOf(key)!));
  if (k === "end") parts.push(...endPanel(key));
  if (!isView) {
    const back = button(`Back to ${titleOf(view().key)}`, "btn", () => { selected = null; selectedRid = null; drawPanel(); markSelected(); });
    back.dataset.testid = "fraktul-map-panel-back";
    parts.push(el("div", "panel-actions", back));
  }
  if (isView && stack.length === 1 && k === "node") parts.push(intro());
  panel.replaceChildren(...parts.filter(Boolean) as HTMLElement[]);
  panel.querySelector(":scope > h2")?.setAttribute("data-testid", "fraktul-map-panel-title");
  (document.getElementById("main") as HTMLElement).classList.toggle("code-view", k === "fn");
  panel.scrollTop = 0;
}

/** A group of a big file's functions: what the group is, and its functions as links. */
function partPanel(p: Site["parts"][string]): HTMLElement[] {
  return [
    el("h2", null, p.title),
    el("p", "muted", `${p.functions.length} functions of `, link(titleOf(p.file), p.file, "a mono"), `. ${p.note}`),
    el("p", "muted small", "Big files are drawn as groups so the lines stay readable. Calls to helpers used all over the file are not drawn; each function's own page lists every call."),
    el("h3", null, "Functions"),
    el("ul", "anchors cols", ...p.functions.map((k) => el("li", null, link(titleOf(k), k, "a mono")))),
  ];
}

function intro(): HTMLElement {
  const box = el("details", "intro",
    el("summary", null, el("h3", null, "How to explore")),
    el("ul", null,
      sequenceShown ? el("li", null, "Read from the top down. Open an underlined participant or request to see its details.") :
      el("li", null, el("strong", null, touchy ? "Tap" : "Click"), " a box with the ", el("i", "sw sw-drill"), " badge to open it. Keep going down to files, functions and their source."),
      touchy || sequenceShown ? null : el("li", null, el("strong", null, "Hover"), " a box to peek inside before you open it."),
      touchy ? el("li", null, el("strong", null, "↑ Up"), " or the breadcrumbs take you back up.") : el("li", null, el("strong", null, "↑ Up"), " (top left), the breadcrumbs, ", el("kbd", null, "Esc"), " or ", el("kbd", null, "Backspace"), " take you back up."),
      el("li", null, el("strong", null, "Tours"), " (top right) follow one piece of data through the system, with branches."),
      sequenceShown ? null : touchy ? el("li", null, "Drag to pan, pinch to zoom.") : el("li", null, "Drag to pan, scroll to zoom, ", el("kbd", null, "/"), " to search. ", el("kbd", null, "\\"), " hides this panel.")),
    meta()) as HTMLDetailsElement;
  box.dataset.testid = "fraktul-map-intro";
  box.open = pref("fraktul-intro", "1") === "1";
  box.addEventListener("toggle", () => savePref("fraktul-intro", box.open ? "1" : "0"));
  return box;
}
function pref(k: string, d: string) { try { return localStorage.getItem(k) ?? d; } catch { return d; } }
function savePref(k: string, v: string) { if (EMBED) return; try { localStorage.setItem(k, v); } catch { /* private window */ } }
function meta(): HTMLElement {
  const m = SITE.meta;
  const missing = Object.entries(m.repos).filter(([, r]) => !r.present).map(([k]) => k);
  return el("p", "muted small", `Built ${m.built.slice(0, 16).replace("T", " ")} UTC from ${m.repos[m.defaultRepo]?.title ?? m.defaultRepo} ${m.commit ? m.commit.slice(0, 7) : ""} with fraktul. Diagrams come from the model file; file and function levels are generated from the code.${missing.length ? ` Not on the build machine: ${missing.join(", ")}.` : ""}`);
}

function nodePanel(n: NodeInfo, isView: boolean): HTMLElement[] {
  const out: HTMLElement[] = [el("h2", null, n.title)];
  // Which level of the picture this is: a system, a service, a feature. Files and functions say so themselves.
  const level = ({ system: "System", district: "System", service: "Service", feature: "Feature" } as Record<string, string>)[n.kind ?? ""];
  if (level) out.push(el("p", "level", level));
  if (n.summary) out.push(el("p", "summary", n.summary));
  if (n.requirements?.length) out.push(el("h3", null, "Requirements"), reqList(n.requirements));
  else if (SITE.requirements?.needed.blocks.includes(n.id)) out.push(noReq("This block names no requirement yet."));
  if (n.notes.length) out.push(el("h3", null, "Notes"), noteList(n.notes));
  for (const l of n.live ?? []) { const b = liveBlock(l); if (b) out.push(b); }
  const groups: [string, string][] = [["functions", "Functions"], ["files", "Code"], ["data", "Data"], ["docs", "Docs"], ["adrs", "Decisions (ADRs)"]];
  for (const [kind, label] of groups) {
    const items = n.anchors.filter((a) => a.kind === kind);
    if (!items.length) continue;
    out.push(el("h3", null, label), el("ul", "anchors", ...items.map((a) => el("li", a.missing ? "missing" : null, link(a.label, a.key), a.missing ? el("span", "muted", " (not on this machine)") : null))));
  }
  // The tour stops that show this block: a way in that someone already wrote down.
  const stops = n.tours.flatMap((v) => { const t = SITE.tours.find((x) => x.id === v.tour), s = t?.steps[v.step - 1]; return t && s ? [{ t, s, at: v.step }] : []; });
  if (stops.length) {
    // One line per tour, its stops as numbers (the stop's title in the tooltip): a block on thirty stops of twenty
    // tours stays a short list. Past eight tours the rest fold away.
    const tours = [...new Set(stops.map((x) => x.t))];
    const rows = tours.map((t) => {
      const mine = stops.filter((x) => x.t === t);
      const li = el("li", "on-tour", el("span", null, mine.length === 1 ? `${t.title}: ${mine[0].s.title}, ` : `${t.title}, `),
        ...mine.flatMap(({ s, at }, i) => {
          const b = button(mine.length === 1 ? `stop ${at}` : i ? String(at) : `stops ${at}`, "a", () => startTour(t.id, s.id), `Start at stop ${at}: ${s.title}`);
          b.setAttribute("aria-label", `${t.title}, stop ${at}`);
          b.dataset.testid = "fraktul-map-block-tour";
          return i ? [" ", b] : [b];
        }));
      return li;
    });
    const FOLD = 8;
    out.push(el("h3", null, "On tours"), el("ul", "anchors", ...rows.slice(0, FOLD)));
    if (rows.length > FOLD) out.push(el("details", "more-tours", el("summary", "small", `${rows.length - FOLD} more tours`), el("ul", "anchors", ...rows.slice(FOLD))));
  }
  if (!isView && n.usedIn.length) out.push(el("h3", null, "Appears in"), el("ul", "anchors", ...n.usedIn.map((u) => el("li", null, button(SITE.nodes[u].title, "a", () => goTo(u))))));
  if (isView && stack.length > 1) {
    const d = SITE.diagrams[view().key];
    const kids = d.ids.map((i) => d.targets[i]).filter((t) => t && kindOf(t) === "node") as string[];
    if (kids.length) out.push(el("h3", null, "Blocks in this diagram"), el("ul", "anchors", ...kids.map((t) => el("li", null, link(titleOf(t), t), " ", chip(t)))));
  }
  return out;
}

/** Requirements a block or a tour stop comes from: each opens its own panel, with every place that names it. */
function reqList(ids: string[]): HTMLElement {
  return testId(el("ul", "anchors reqs", ...ids.map((id) => {
    const r = reqOf(`req:${id}`);
    const li = el("li", r ? null : "missing", link(r?.title ? `${id}: ${r.title}` : id, `req:${id}`), r ? null : el("span", "muted", " (not found)"));
    if (r?.url) { const a = ext("source ↗", r.url); a.title = `${r.path}, line ${r.line}`; a.setAttribute("aria-label", `Source of ${id}`); li.append(" ", testId(a, "requirement-source")); }
    return li;
  })), "requirements");
}
const noReq = (text: string) => testId(el("p", "req-gap", text), "requirement-gap");
/** A stop's requirements for its card, or that it should name one and does not. */
function stopReqs(t: Tour, s: Step): HTMLElement | null {
  const ids = [...new Set([s.requirements ?? []].flat().map(String))];
  if (ids.length) return el("div", "stop-reqs", el("span", "eyebrow", ids.length === 1 ? "Requirement" : "Requirements"), reqList(ids));
  const at = t.steps.indexOf(s) + 1;
  return SITE.requirements?.needed.steps.some((x) => x.tour === t.id && x.step === at) ? noReq("This stop names no requirement yet.") : null;
}
function reqPanel(key: string): HTMLElement[] {
  const r = reqOf(key);
  if (!r) return [el("h2", null, titleOf(key)), el("p", "muted", "This requirement is not in the project's files.")];
  const out: HTMLElement[] = [el("h2", null, r.title ? `${r.id}: ${r.title}` : r.id), el("p", "muted mono", `${r.path}:${r.line}`)];
  if (r.url) out.push(sourceLink(r.repo, r.url));
  if (r.reason) out.push(el("h3", null, "Left off the map on purpose"), el("p", null, r.reason));
  else if (!r.blocks.length && !r.steps.length) out.push(noReq("Not on the map yet: no block or tour stop names it."));
  if (r.blocks.length) out.push(el("h3", null, "Blocks"), testId(el("ul", "anchors", ...r.blocks.map((id) => el("li", null, button(SITE.nodes[id].title, "a", () => reveal(`node:${id}`)), " ", chip(`node:${id}`)))), "requirement-blocks"));
  if (r.steps.length) out.push(el("h3", null, "Tour stops"), testId(el("ul", "anchors", ...r.steps.flatMap((x) => {
    const t = SITE.tours.find((y) => y.id === x.tour), s = t?.steps[x.step - 1];
    return t && s ? [el("li", null, `${t.title}, `, button(`stop ${x.step}: ${s.title}`, "a", () => startTour(t.id, s.id)))] : [];
  })), "requirement-stops"));
  return out;
}

/** Who a journey is for and what they want, or null when the tour does not say. */
const forWhom = (t: Tour) => (t.for || t.goal ? testId(el("p", "for-whom", t.for ? el("strong", null, t.for) : null, t.for && t.goal ? ": " : null, t.goal), "journey-for") : null);
const stopLink = (t: Tour, s: Step) => button(`${t.steps.indexOf(s) + 1}. ${s.title}`, "a", () => startTour(t.id, s.id));
/** The ends a tour names, each with the stops where it is over that way. */
const endsOf = (t: Tour) => [...new Set(t.steps.flatMap((s) => s.ends ?? []))].map((name) => ({ name, stops: t.steps.filter((s) => s.ends === name) }));
function journeyPanel(t: Tour): HTMLElement[] {
  const ends = endsOf(t);
  return [
    el("h2", null, t.title), forWhom(t), el("p", "summary", t.summary),
    el("div", "panel-actions", testId(button("Step through it →", "btn primary", () => startTour(t.id)), "journey-start")),
    ends.length ? el("h3", null, ends.length === 1 ? "How it ends" : `The ${ends.length} ways it ends`) : null,
    ends.length ? testId(el("ul", "anchors", ...ends.map((e) => el("li", null, el("strong", null, e.name), ": ", ...e.stops.flatMap((s, i) => (i ? [", ", stopLink(t, s)] : [stopLink(t, s)]))))), "journey-ends") : null,
    el("p", "muted small", "Every step, with the ways on from it. Click a step to stand on it."),
  ].filter((x): x is HTMLElement => !!x);
}
function endPanel(key: string): HTMLElement[] {
  const [, id] = key.split(":"), t = SITE.tours.find((x) => x.id === id), name = titleOf(key);
  const stops = t?.steps.filter((s) => s.ends === name) ?? [];
  return [el("h2", null, name), el("p", null, "The journey is over here."), ...(t && stops.length ? [el("h3", null, "Reached from"), el("ul", "anchors", ...stops.map((s) => el("li", null, stopLink(t, s))))] : [])];
}
/** What the person sees at a stop, word for word, drawn as a plain screen. Its buttons are a picture: they do nothing. */
function screenBox(s: Step): HTMLElement | null {
  if (!s.screen) return null;
  const x = typeof s.screen === "string" ? { text: s.screen } : s.screen;
  return testId(el("figure", "screen", el("figcaption", null, x.title ?? "What they see"), el("p", null, x.text), x.choices?.length ? el("div", "screen-choices", ...x.choices.map((c) => el("span", null, c))) : null), "tour-screen");
}

function filePanel(f: FileInfo): HTMLElement[] {
  const repo = SITE.meta.repos[f.repo];
  const out: HTMLElement[] = [el("h2", "mono", f.path), el("p", "muted", `${repo?.title ?? f.repo}${f.lines ? ` · ${f.lines} lines` : ""}${f.lang !== "other" ? ` · ${f.functions.length} functions` : ""}`)];
  if (!f.exists) out.push(el("p", "muted", SITE.meta.repos[f.repo]?.present ? "Listed by name only (this folder is kept private)." : "This repo was not on the machine that built the site."));
  if (f.doc) out.push(el("p", "summary", f.doc));
  if (f.url) out.push(sourceLink(f.repo, f.url));
  if (f.functions.length) out.push(el("h3", null, "Functions"), el("ul", "anchors cols", ...f.functions.map((n) => el("li", null, link(`${n}()`, `${f.key.replace(/^file:/, "fn:")}#${n}`, "a mono")))));
  if (f.imports.length) out.push(el("h3", null, "Imports"), el("ul", "anchors", ...f.imports.map((i) => el("li", null, link(SITE.files[i]?.path ?? i, i, "a mono")))));
  if (f.importedBy.length) out.push(el("h3", null, "Imported by"), el("ul", "anchors", ...f.importedBy.map((i) => el("li", null, link(SITE.files[i]?.path ?? i, i, "a mono")))));
  if (f.excerpt) out.push(el("h3", null, "First lines"), el("pre", "code", f.excerpt));
  return out;
}

function fnPanel(f: FnInfo): HTMLElement[] {
  const file = SITE.files[f.file];
  const out: HTMLElement[] = [el("h2", "mono", `${f.name}(${f.params.length > 60 ? "…" : f.params})`)];
  out.push(el("p", "muted", link(`${file.path}`, f.file, "a mono"), ` · lines ${f.line}–${f.end}${f.exported ? " · exported" : ""}`));
  if (f.doc) out.push(el("p", "summary", f.doc));
  if (f.url) out.push(sourceLink(file.repo, f.url));
  if (f.calls.length) out.push(el("h3", null, "Calls"), el("ul", "anchors cols", ...f.calls.map((c) => el("li", null, link(`${SITE.fns[c].name}()`, c, "a mono")))));
  if (f.calledBy.length) out.push(el("h3", null, "Called by"), el("ul", "anchors cols", ...f.calledBy.map((c) => el("li", null, link(`${SITE.fns[c].name}()`, c, "a mono")))));
  out.push(el("h3", null, "Source"), f.code ? codeView(f) : el("p", "muted", "Source is not included in this public copy of the fraktul."));
  return out;
}

/** Source with line numbers; every function it calls is a link into that function. */
function codeView(f: FnInfo): HTMLElement {
  const callees = new Map(f.calls.map((c) => [SITE.fns[c].name, c]));
  const pre = el("pre", "code numbered");
  pre.dataset.testid = "fraktul-map-source";
  const re = callees.size ? new RegExp(`\\b(${[...callees.keys()].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?=\\s*\\()`, "g") : null;
  f.code.split("\n").forEach((line, i) => {
    const row = el("span", "ln");
    row.dataset.n = String(f.line + i);
    if (!re) row.append(line);
    else {
      let last = 0;
      for (const m of line.matchAll(re)) {
        row.append(line.slice(last, m.index));
        const call = button(m[0], "call", () => openKey(callees.get(m[0])!), `Open ${m[0]}()`);
        call.dataset.testid = "fraktul-map-code-call";
        row.append(call);
        last = (m.index ?? 0) + m[0].length;
      }
      row.append(line.slice(last));
    }
    pre.append(row, "\n");
  });
  return pre;
}

function adrPanel(a: any): HTMLElement[] {
  if (!a) return [el("p", null, "This ADR is not in docs/adr/.")];
  const out: HTMLElement[] = [el("h2", null, `ADR ${a.num}: ${a.title}`)];
  out.push(el("p", "muted mono", a.file));
  if (a.url) out.push(sourceLink(SITE.meta.defaultRepo, a.url));
  out.push(markdown(a.text.replace(/^#.*\n/, "")));
  const users = Object.values(SITE.nodes).filter((n) => n.anchors.some((x) => x.key === `adr:${a.num}`));
  if (users.length) out.push(el("h3", null, "Where it applies"), el("ul", "anchors", ...users.map((n) => el("li", null, button(n.title, "a", () => reveal(`node:${n.id}`))))));
  return out;
}

/** Just enough Markdown for ADRs: headings, bullets (with continuation lines), paragraphs, `code` and **bold**. */
function markdown(src: string): HTMLElement {
  const root = el("div", "md");
  const inline = (s: string) => {
    const span = el("span");
    for (const part of s.split(/(`[^`]+`|\*\*[^*]+\*\*)/)) {
      if (part.startsWith("`") && part.endsWith("`") && part.length > 1) span.append(el("code", null, part.slice(1, -1)));
      else if (part.startsWith("**") && part.endsWith("**")) span.append(el("strong", null, part.slice(2, -2)));
      else span.append(part);
    }
    return span;
  };
  let list: HTMLElement | null = null, item: string | null = null, para: string[] = [];
  const flushItem = () => { if (item !== null && list) list.append(el("li", null, inline(item))); item = null; };
  const flushPara = () => { if (para.length) root.append(el("p", null, inline(para.join(" ")))); para = []; };
  for (const raw of src.split("\n")) {
    const l = raw.trimEnd();
    const h = l.match(/^(#{1,4})\s+(.*)/);
    const b = l.match(/^\s*[-*]\s+(.*)/);
    if (h) { flushItem(); flushPara(); list = null; root.append(el("h4", null, h[2])); }
    else if (b) { flushPara(); if (!list) { list = el("ul"); root.append(list); } flushItem(); item = b[1]; }
    else if (!l.trim()) { flushItem(); flushPara(); list = null; }
    else if (item !== null) item += " " + l.trim();
    else para.push(l.trim());
  }
  flushItem(); flushPara();
  return root;
}

// Facts read from the project at build time (src/lib/live.ts): rows, a stacked bar, a list, groups.
function liveBlock(name: string): HTMLElement | null {
  const b = SITE.live.blocks?.[name];
  if (!b) return null;
  const box = el("div", "live", el("div", "live-head", b.title));
  box.dataset.testid = "fraktul-map-live";
  if (b.bar?.length) {
    box.append(el("div", "runbar", ...b.bar.map((x: any) => { const s = el("span", `seg seg-${x.tone ?? "neutral"}`); s.style.flexGrow = String(x.value); s.title = `${x.label}: ${x.value}`; return s; })));
  }
  if (b.rows?.length) box.append(el("table", "facts", ...b.rows.map((r: any[]) => el("tr", null, el("th", null, String(r[0])), el("td", null, String(r[1]))))));
  if (b.text) box.append(el("p", "small", b.text));
  if (b.list?.length) {
    const ul = el("ul", "anchors small-list", ...b.list.map((x: any) => el("li", null, x.key ? link(x.label, x.key) : x.label, x.note ? el("span", "muted small", ` ${x.note}`) : null)));
    box.append(b.fold ? el("details", null, el("summary", null, "All"), ul) : ul);
  }
  if (b.groups?.length) box.append(el("ol", "wf", ...b.groups.map((g: any) => el("li", null, el("strong", null, g.label), g.note ? el("span", "muted small", ` ${g.note}`) : null, el("ul", null, ...g.items.map((i: string) => el("li", "small", i)))))));
  if (b.source) box.append(el("p", "muted small mono", b.source));
  return box;
}

// ───────────── notes: what the code will not tell a reader, on the blocks they are about ─────────────
const NOTE_KINDS: Record<string, { one: string; many: string }> = {
  gotcha: { one: "Gotcha", many: "Gotchas" }, decision: { one: "Decision", many: "Decisions" }, question: { one: "Open question", many: "Open questions" },
  todo: { one: "To do", many: "To do" }, scope: { one: "Scope", many: "Scope" },
};
/** Every note on the map, in model order, with its block. */
const allNotes = Object.values(SITE.nodes).flatMap((n) => n.notes.map((x) => ({ ...x, block: n.id })));
const noteBlock = new Map(allNotes.map((x) => [x.id, x.block]));
function noteChip(kind: string): HTMLElement {
  const c = el("span", "chip note-chip", NOTE_KINDS[kind]?.one ?? kind);
  c.dataset.kind = kind;
  return c;
}
/** A block's notes, grouped by kind; their anchors are links like the block's own. */
function noteList(notes: NoteInfo[]): HTMLElement {
  const sorted = Object.keys(NOTE_KINDS).flatMap((k) => notes.filter((x) => x.kind === k));
  return el("ul", "block-notes", ...sorted.map((x) => {
    const li = el("li", "note", noteChip(x.kind), el("p", null, x.text),
      x.anchors.length ? el("ul", "anchors", ...x.anchors.map((a) => el("li", a.missing ? "missing" : null, link(a.label, a.key)))) : null);
    li.dataset.testid = "fraktul-map-note";
    li.dataset.kind = x.kind;
    return li;
  }));
}

// The Notes view: every note on the map in one list, to read all the gotchas (or open questions) at once. A big map
// has thousands, so they come under the block they are on, a map of several repos can show one repo's, and the count
// says how many the filters leave.
const notesBtn = document.getElementById("notes-btn") as HTMLButtonElement, notesSearch = document.getElementById("notes-search") as HTMLInputElement;
const notesRepo = document.getElementById("notes-repo") as HTMLSelectElement;
let noteFilter = "all", noteRepo = "all", notesJob = 0;
const NOTES_FIRST = 150;
notesBtn.hidden = !allNotes.length;
const noteRepoOf = (x: { block: string }) => SITE.nodes[x.block].repo ?? "";
function openNotes(kind: string, repo = "all") {
  // Only a kind fraktul knows (not an Object member such as "constructor"), and only a repo that has notes: the menu
  // has no entry for any other, so it would show blank over an empty list.
  noteFilter = Object.hasOwn(NOTE_KINDS, kind) ? kind : "all";
  noteRepo = manyRepos && repo !== "all" && allNotes.some((x) => noteRepoOf(x) === repo) ? repo : "all";
  notesSearch.value = "";
  drawNotes();
  if (!notesDlg.open) notesDlg.showModal();
  notesBtn.setAttribute("aria-expanded", "true");
  syncHash();
}
function drawNotes() {
  const inRepo = allNotes.filter((x) => noteRepo === "all" || noteRepoOf(x) === noteRepo);
  const count = (k: string) => inRepo.filter((x) => k === "all" || x.kind === k).length;
  const filterChip = (k: string, label: string) => {
    const b = button(`${label} ${count(k)}`, "btn small note-filter", () => { noteFilter = k; drawNotes(); syncHash(); });
    b.dataset.testid = "fraktul-map-notes-filter";
    b.dataset.kind = k;
    b.setAttribute("aria-pressed", String(noteFilter === k));
    return b;
  };
  (document.getElementById("note-filters") as HTMLElement).replaceChildren(filterChip("all", "All"), ...Object.entries(NOTE_KINDS).filter(([k]) => count(k) || noteFilter === k).map(([k, l]) => filterChip(k, l.many)));
  // The repos that have notes, by title, each with how many.
  const repos = [...new Set(allNotes.map(noteRepoOf).filter(Boolean))].sort((a, b) => repoTitle(a).localeCompare(repoTitle(b)));
  notesRepo.hidden = !manyRepos || repos.length < 2;
  notesRepo.replaceChildren(new Option(`All repos`, "all"), ...repos.map((r) => new Option(`${repoTitle(r)} (${allNotes.filter((x) => noteRepoOf(x) === r).length})`, r)));
  notesRepo.value = noteRepo;
  const words = notesSearch.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = inRepo.filter((x) => (noteFilter === "all" || x.kind === noteFilter) && hasAll(`${x.text} ${SITE.nodes[x.block].title} ${repoTitle(noteRepoOf(x))}`, words));
  const all = `${allNotes.length.toLocaleString("en")} ${allNotes.length === 1 ? "note" : "notes"}`;
  (document.getElementById("notes-count") as HTMLElement).textContent = rows.length === allNotes.length ? all : `${rows.length.toLocaleString("en")} of ${all}`;
  const items: HTMLElement[] = [];
  let block = "";
  for (const x of rows) {
    // Notes come in model order, so a block's notes are together: its title heads them once.
    if (x.block !== block) {
      block = x.block;
      const repo = noteRepo === "all" && manyRepos ? repoTitle(noteRepoOf(x)) : "";
      const head = el("li", "note-group", el("h3", null, SITE.nodes[block].title, repo ? el("span", "muted", ` · ${repo}`) : null));
      // Not a list item: the list's items are the notes.
      head.setAttribute("role", "presentation");
      head.dataset.testid = "fraktul-map-notes-group";
      items.push(head);
    }
    const row = button("", "note-row", () => { notesDlg.close(); reveal(`note:${x.id}`); });
    row.append(noteChip(x.kind), el("span", "note-text", x.text));
    row.title = `Open ${SITE.nodes[x.block].title}`;
    row.dataset.testid = "fraktul-map-notes-item";
    items.push(el("li", null, row));
  }
  const list = document.getElementById("note-list") as HTMLElement;
  // Thousands of rows: the first screenfuls now, so a keystroke in the filter answers at once, and the rest a frame
  // at a time after it. A newer draw stops an older one's tail.
  const job = ++notesJob;
  list.replaceChildren(...items.slice(0, NOTES_FIRST), ...(rows.length ? [] : [el("li", "muted", "No notes match.")]));
  // Other filters, another list: it starts at its top.
  list.scrollTop = 0;
  const rest = items.slice(NOTES_FIRST);
  const more = () => { if (job === notesJob && rest.length) { list.append(...rest.splice(0, 400)); requestAnimationFrame(more); } };
  requestAnimationFrame(more);
}
notesRepo.addEventListener("change", () => { noteRepo = notesRepo.value; drawNotes(); syncHash(); });
notesBtn.addEventListener("click", () => openNotes("all"));
notesSearch.addEventListener("input", drawNotes);
(document.getElementById("notes-close") as HTMLElement).addEventListener("click", () => notesDlg.close());
notesDlg.addEventListener("click", (e) => { if (e.target === notesDlg) notesDlg.close(); });
notesDlg.addEventListener("close", () => {
  notesBtn.setAttribute("aria-expanded", "false"); syncHash();
  // On a phone the Notes button is inside the closed menu, where focus cannot go back to: the menu's button takes it.
  if (!notesBtn.getClientRects().length) document.getElementById("menu-btn")?.focus();
});

// ───────────── tours ─────────────
// A tour is a path through the map: each step shows one diagram with some boxes highlighted. With narration rendered
// (fraktul voice), "Listen" speaks each step; the narration's cues move the highlight while it talks, then the tour
// moves on by itself. Recorded walkthroughs (a person talking while clicking) replay the same way.
type Narration = { file: string; duration: number; cues: { t: number; focus: string[] }[]; captions: { t: number; end: number; text: string }[] };
const audio = new Audio();
audio.preload = "auto";
let autoTimer = 0;
// A move to the next stop that a pause cancelled: playing again makes it.
let moveOwed = false;
function cancelMove() { clearTimeout(autoTimer); autoTimer = 0; }
/** Play the narration or recording, or make the move to the next stop a pause held back. */
function playAudio() {
  if (moveOwed) { moveOwed = false; const nx = nextOf(); if (nx) { go(nx); return; } }
  // Only an autoplay refusal is "blocked". An AbortError means a pause or a new stop came before the audio started,
  // which the host already heard about; telling it "blocked" would ask the reader to press play for nothing.
  audio.play().catch((e) => { if ((e as Error)?.name === "NotAllowedError") tellAudio("blocked"); });
}
const toggleAudio = () => (audio.paused ? playAudio() : audio.pause());
const narrationOf = (t: Tour, s: Step): Narration | null => (SITE as any).voice?.[t.id]?.steps?.[s.id] ?? null;
const voiced = (t: Tour) => t.steps.some((s) => narrationOf(t, s));
const tourMinutes = (t: Tour) => Math.max(1, Math.round(t.steps.reduce((n, s) => n + (narrationOf(t, s)?.duration ?? 0), 0) / 60));
const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
// A fresh MediaRecorder file reports its duration as Infinity until it has played through, and a file still loading
// reports NaN: the length the data gives stands in until the browser knows a real one.
const audioLength = (fallback: number) => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : fallback);
/** Tests find the tour card's parts by data-testid, which Bascik leaves alone. */
function testId<T extends HTMLElement>(e: T, id: string): T {
  e.dataset.testid = `fraktul-map-${id}`;
  return e;
}

const toursSearch = document.getElementById("tours-search") as HTMLInputElement;
/** Past this many tours the dialog is an index to find your way in: a list of its sections to jump to. */
const MANY_TOURS = 12;
function drawTourList() {
  const recs: any[] = (SITE as any).recordings ?? [];
  const list = document.getElementById("tour-list") as HTMLElement;
  const words = toursSearch.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (title: string, summary?: string) => hasAll(`${title} ${summary ?? ""}`, words);
  const prog = progress();
  // Sections in the order the model first names them, after the tours that have none. A map whose tours have no
  // sections shows no headings at all.
  const sections = [...new Set(SITE.tours.map((t) => t.section ?? ""))].sort((a, b) => Number(!!a) - Number(!!b));
  const headed = sections.some(Boolean);
  const doneIn = (tours: Tour[]) => tours.filter((t) => prog[t.id]?.done).length;
  const heading = (title: string, all: Tour[]) => {
    const done = doneIn(all);
    // Not a list item: the list's items are the tours.
    const li = el("li", "tour-section", el("h3", null, title), el("span", "muted small", `${all.length} ${all.length === 1 ? "tour" : "tours"}${done ? ` · ${done} done` : ""}`));
    li.setAttribute("role", "presentation");
    return li;
  };
  const heads: { title: string; li: HTMLElement; all: Tour[] }[] = [];
  const rows = [...sections.flatMap((sec) => {
    const all = SITE.tours.filter((t) => (t.section ?? "") === sec);
    const tours = all.filter((t) => shown(t.title, t.summary));
    if (!tours.length) return [];
    if (!headed) return tours.map(tourItem);
    const h = heading(sec || "Tours", all);
    heads.push({ title: sec || "Tours", li: h, all });
    return [h, ...tours.map(tourItem)];
  }),
    ...recs.filter((r) => shown(r.title, r.summary)).map((r) => testId(el("li", "rec-item",
      el("span", "eyebrow", "Recorded walkthrough"), el("h3", null, r.title), r.summary ? el("p", null, r.summary) : null,
      el("p", "muted small", `${r.by ? `${r.by} · ` : ""}${fmt(r.duration)}${r.recorded ? ` · ${r.recorded.slice(0, 10)}` : ""}`),
      el("div", "tour-buttons", button("▶ Play", "btn primary", () => { toursDlg.close(); playRecording(r); }))), "recording-item"))];
  list.replaceChildren(...rows, ...(rows.length ? [] : [el("li", "muted", "No tour matches.")]));
  const many = SITE.tours.length > MANY_TOURS;
  // A long index: its sections to jump to, how many tours there are, and the one the reader was last on.
  const jump = document.getElementById("tour-jump") as HTMLElement;
  jump.hidden = !many || heads.length < 2;
  jump.replaceChildren(...heads.map(({ title, li, all }) => {
    const done = doneIn(all);
    const b = button("", "jump", () => li.scrollIntoView({ block: "start" }));
    b.append(el("span", null, title), el("span", "muted small", done === all.length ? "✓" : done ? `${done}/${all.length}` : String(all.length)));
    b.dataset.testid = "fraktul-map-tours-section";
    return b;
  }));
  toursDlg.classList.toggle("is-long", !jump.hidden);
  const total = SITE.tours.length, matching = SITE.tours.filter((t) => shown(t.title, t.summary)).length, done = doneIn(SITE.tours);
  (document.getElementById("tours-count") as HTMLElement).textContent = !many ? "" : `${matching === total ? `${total} tours` : `${matching} of ${total} tours`}${done ? ` · ${done} done` : ""}`;
  const resume = document.getElementById("tours-resume") as HTMLElement;
  const last = lastTour(prog);
  resume.hidden = !many || !last || !!words.length;
  resume.replaceChildren(...(last ? [testId(button(`Continue ${last.t.title}, stop ${last.at} of ${last.t.steps.length}`, "btn primary small", () => { toursDlg.close(); startTour(last.t.id, last.t.steps[last.at - 1].id); }), "tours-continue-last")] : []));
  list.scrollTop = 0;
  const rec = document.getElementById("rec-start") as HTMLButtonElement;
  rec.hidden = !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined";
}
/** The tour the reader was on most recently and has not finished, and how far they got in it. */
function lastTour(p: Progress): { t: Tour; at: number } | null {
  // By `seen`, not by the record's place in the object: a tour id of digits ("2", "10") is an integer key, which
  // JavaScript keeps first, in number order, however recently it was written. Records without `seen` come last.
  const seen = (id: string) => (typeof p[id]?.seen === "number" ? p[id].seen! : 0);
  const ids = Object.keys(p).reverse().sort((a, b) => seen(b) - seen(a));
  for (const id of ids) {
    const t = SITE.tours.find((x) => x.id === id), r = p[id];
    if (t && r && !r.done && r.step >= 1) return { t, at: Math.min(r.step, t.steps.length) };
  }
  return null;
}
/** One tour in the Tours dialog: what it is, how far the reader got, and the ways to start it. */
function tourItem(t: Tour): HTMLElement {
  const p = progress()[t.id];
  const furthest = Math.min(p?.step ?? 0, t.steps.length);
  const mark = p?.done ? "✓ Done" : furthest > 1 ? `${furthest} of ${t.steps.length}` : "";
  const li = testId(el("li", null,
    el("h3", null, t.title), forWhom(t), el("p", null, t.summary),
    el("p", "muted small", `${t.steps.length} stops${t.steps.some((s) => s.branches?.length) ? ", with branches" : ""}${endsOf(t).length > 1 ? ` · ${endsOf(t).length} ways it ends` : ""}${voiced(t) ? ` · narrated, about ${tourMinutes(t)} min` : ""}`),
    mark ? testId(el("p", `tour-progress${p?.done ? " is-done" : ""}`, mark), "tour-progress") : null,
    el("div", "tour-buttons",
      !p?.done && furthest > 1 ? testId(button("Continue", "btn", () => { toursDlg.close(); startTour(t.id, t.steps[furthest - 1].id); }, `Go on from stop ${furthest}`), "tour-continue") : null,
      voiced(t) ? testId(button("▶ Listen", "btn primary", () => { toursDlg.close(); startTour(t.id, undefined, true); }), "tour-listen") : null,
      testId(button(voiced(t) ? "Read" : "Start →", voiced(t) ? "btn" : "btn primary", () => { toursDlg.close(); startTour(t.id); }), "tour-start"),
      hasDiagram(`journey:${t.id}`) ? testId(button("Whole journey", "btn", () => { toursDlg.close(); reveal(`journey:${t.id}`); }, "Every step and side path in one diagram"), "tour-whole") : null)), "tour-item");
  li.dataset.tour = t.id;
  return li;
}
const findStep = (id: string) => { for (const t of SITE.tours) { const s = t.steps.find((x) => x.id === id); if (s) return { t, s }; } return null; };
function startTour(id: string, stepId?: string, listen = false) {
  stopReplay();
  const t = SITE.tours.find((x) => x.id === id)!;
  tour = { t, step: stepId ? t.steps.find((s) => s.id === stepId)! : t.steps[0], trail: [], listen } as any;
  showStep();
}
function nextOf(): string | null {
  if (!tour || tour.step.ends) return null;
  if (tour.step.next) return tour.step.next;
  const i = tour.t.steps.indexOf(tour.step);
  return tour.t.steps[i + 1]?.id ?? null;
}
function go(to: string) {
  if (!tour) return;
  cancelMove();
  tour.trail.push(tour.step.id);
  const listen = (tour as any).listen;
  if (to.startsWith("tour:")) { const t = SITE.tours.find((x) => x.id === to.slice(5))!; tour = { t, step: t.steps[0], trail: tour.trail, listen } as any; }
  else { const f = findStep(to)!; tour = { t: f.t, step: f.s, trail: tour.trail, listen } as any; }
  showStep();
}
function backInTour() {
  const p = tour?.trail.pop();
  if (!tour || !p) return;
  const f = findStep(p)!;
  tour = { t: f.t, step: f.s, trail: tour.trail, listen: (tour as any).listen } as any;
  showStep();
}
function finishTour() { if (tour) { saveProgress(tour.t, tour.t.steps.indexOf(tour.step) + 1, true); endTour(); } }
async function showStep() {
  if (!tour) return;
  cancelMove();
  moveOwed = false;
  audio.pause();
  const s = tour.step;
  tourCard.hidden = false;
  tourCard.classList.remove("is-min");
  await goTo(s.view, s.expand ?? []);
  const t = tour.t;
  const n = t.steps.indexOf(s) + 1;
  saveProgress(t, n);
  const nx = nextOf();
  const nar = narrationOf(t, s);
  const listen = !!(tour as any).listen && !!nar;
  const focusBoxes = (s.focus ?? []).map((f) => f.replace("/", "__"));
  const dives = focusBoxes.map((r) => current.boxes.get(r)).filter((b): b is Box => !!b && !!b.target && hasDiagram(b.target!) && kindOf(b.target!) === "node");
  const caption = testId(el("p", "caption"), "tour-caption");
  const end = testId(button("×", "btn icon", endTour, "End the tour"), "tour-end");
  end.setAttribute("aria-label", "End the tour");
  const prevBtn = testId(button("← Back", "btn", backInTour), "tour-prev");
  prevBtn.disabled = !tour.trail.length;
  tourCard.replaceChildren(...[
    el("div", "tour-head", testId(el("span", "eyebrow", `${t.title} · ${n} of ${t.steps.length}`), "tour-step"), testId(button("Back to the tour", "btn small resume", () => (view().key === `node:${tour!.step.view}` ? toggleCardMin() : showStep())), "tour-resume"), testId(button("", "btn icon card-min", toggleCardMin, "Fold the tour card to its title bar (the voice keeps going)"), "tour-fold"), end),
    n === 1 ? forWhom(t) : null,
    el("h3", null, s.title),
    el("p", null, s.text),
    screenBox(s),
    listen ? player(nar!, caption) : nar ? el("div", "listen-row", testId(button("▶ Listen", "btn small primary", () => { (tour as any).listen = true; showStep(); }), "tour-card-listen"), el("span", "muted small", `${fmt(nar.duration)} narrated`)) : null,
    listen ? caption : null,
    stopReqs(t, s),
    s.branches?.length ? el("div", "branches", el("span", "eyebrow", s.ends ? "Or go on" : "Or branch"), ...s.branches.map((b) => testId(button(`${b.label} →`, "btn branch", () => go(b.to)), "tour-branch"))) : null,
    dives.length ? el("div", "dives", el("span", "eyebrow", "Dive in"), ...dives.slice(0, 4).map((b) => testId(button(`${b.title} ↘`, "btn small", () => { audio.pause(); tourCard.classList.add("is-min"); openKey(b.target!); }), "tour-dive"))) : null,
    s.ends ? testId(el("p", "tour-end", "Ends here: ", el("strong", null, s.ends)), "tour-ends") : null,
    el("div", "tour-nav", prevBtn, hasDiagram(`journey:${t.id}`) ? testId(button("Whole journey", "btn small", () => { audio.pause(); reveal(`journey:${t.id}`); }, "Every step and side path in one diagram"), "tour-whole") : null, nx ? testId(button("Next →", "btn primary", () => go(nx)), "tour-next") : button("Finish", "btn primary", finishTour)),
  ].filter((x): x is HTMLElement => !!x));
  // The card now holds this stop's text: give the diagram the room the card leaves.
  sizeForCard();
  if (!in3d) fit();
  if (listen) {
    audio.src = nar!.file;
    // Setting src resets the rate to the default, so the chosen speed goes on after it.
    audio.playbackRate = speed;
    audio.currentTime = 0;
    // The browser may want a click first: the play button is there, and a host hears "blocked".
    playAudio();
  }
}

/** Play / pause, a seekable bar, time and speed; captions and cues follow the audio. */
let playerBits: { btn: HTMLButtonElement; fill: HTMLElement; time: HTMLElement; caption: HTMLElement; nar: Narration } | null = null;
let speed = 1;
function player(nar: Narration, caption: HTMLElement): HTMLElement {
  const btn = testId(button("❚❚", "btn small play", toggleAudio, "Play or pause (Space)"), "tour-play");
  const fill = el("span", "fill");
  const bar = testId(el("div", "progress", fill), "tour-progress");
  bar.addEventListener("click", (e) => { const r = bar.getBoundingClientRect(); audio.currentTime = ((e.clientX - r.left) / r.width) * audioLength(nar.duration); });
  const time = testId(el("span", "muted small mono", `0:00 / ${fmt(nar.duration)}`), "tour-time");
  const sp = testId(button(`${speed}×`, "btn small", () => { speed = speed === 1 ? 1.25 : speed === 1.25 ? 1.5 : speed === 1.5 ? 0.85 : 1; audio.playbackRate = speed; sp.textContent = `${speed}×`; }, "Speed"), "tour-speed");
  playerBits = { btn, fill, time, caption, nar };
  return el("div", "player", btn, bar, time, sp);
}
/** Old links and cues can point inside a block that is now a handoff. Keep the handoff in focus. */
function visibleBox(ref: string) {
  const rid = ref.replace("/", "__");
  if (current.boxes.has(rid)) return rid;
  const outer = rid.slice(0, rid.lastIndexOf("__"));
  return rid.includes("__") && current.boxes.get(outer)?.exit ? outer : rid;
}
function setFocus(list: string[]) {
  current.svg?.querySelectorAll(".is-focus").forEach((x) => x.classList.remove("is-focus"));
  for (const f of list) current.els.get(visibleBox(f))?.classList.add("is-focus");
  if (in3d) {
    const rids = list.map(visibleBox);
    F3D.focus(rids);
    // Fly the camera only when what the narration points at changes (timeupdate calls this several times a second).
    const key = `${view().key}|${rids.join(",")}`;
    if (key !== flownTo) {
      flownTo = key;
      // With nothing named, look at the whole level; during a tour, circle slowly while the voice talks.
      F3D.flyTo(rids.length ? rids : [...current.boxes.keys()], { orbit: !!tour });
    }
  }
}
let flownTo = "";
audio.addEventListener("play", () => { if (playerBits) playerBits.btn.textContent = "❚❚"; });
audio.addEventListener("pause", () => { if (playerBits) playerBits.btn.textContent = "▶"; });
audio.addEventListener("timeupdate", () => {
  if (replay) { replayTick(); return; }
  if (!playerBits || !tour) return;
  const t = audio.currentTime, nar = playerBits.nar;
  playerBits.fill.style.width = `${Math.min(100, (100 * t) / audioLength(nar.duration))}%`;
  playerBits.time.textContent = `${fmt(t)} / ${fmt(nar.duration)}`;
  const cue = [...nar.cues].reverse().find((c) => c.t <= t + 0.05);
  if (view().key === `node:${tour.step.view}`) setFocus(cue ? cue.focus : tour.step.focus ?? []);
  const cap = nar.captions.find((c) => t >= c.t && t < c.end + 0.3);
  playerBits.caption.textContent = cap ? cap.text : "";
});
audio.addEventListener("ended", () => {
  // The recorded audio can end a little before the last moves' times: those moves are due now, and the replay stops
  // once they are on screen.
  if (replay) { replay.ended = true; replayTick(); return; }
  if (!tour || !(tour as any).listen) return;
  const nx = nextOf();
  if (!nx) { playerBits!.caption.textContent = "End of the tour."; saveProgress(tour.t, tour.t.steps.indexOf(tour.step) + 1, true); return; }
  const wait = tour.step.branches?.length ? 6000 : 1500;
  if (tour.step.branches?.length) playerBits!.caption.textContent = "Pick a branch, or the tour carries on in a few seconds.";
  autoTimer = window.setTimeout(() => { autoTimer = 0; go(nx); }, wait);
});

function endTour() {
  cancelMove(); moveOwed = false; audio.pause(); tour = null; tourCard.hidden = true; applyTourFocus(); syncHash();
  // Pull the camera back to see the whole level again.
  if (in3d) F3D.flyTo([...current.boxes.keys()]);
}
/** The boxes the page around the map asked to have marked, and the level they are on (`goto` with `focus`). */
let asked: { key: string; boxes: string[] } | null = null;
function applyTourFocus() {
  const svg = current.svg;
  if (!svg) return;
  svg.classList.remove("is-asked");
  if (replay) return;
  svg.classList.toggle("in-tour", !!tour && view().key === `node:${tour.step.view}`);
  svg.querySelectorAll(".is-focus").forEach((x) => x.classList.remove("is-focus"));
  if (in3d) { F3D.focus([]); F3D.stopOrbit(); flownTo = ""; }
  if (!tour || view().key !== `node:${tour.step.view}`) {
    if (!tour) {
      const boxes = asked && view().key === asked.key ? asked.boxes.filter((b) => current.els.has(visibleBox(b))) : [];
      if (boxes.length) { svg.classList.add("is-asked"); setFocus(boxes); }
      return;
    }
    tourCard.classList.add("is-min");
    // On the whole journey, the stop the reader came from is marked.
    if (view().key === `journey:${tour.t.id}`) setFocus([`s${tour.t.steps.indexOf(tour.step) + 1}`]);
    return;
  }
  tourCard.classList.remove("is-min");
  setFocus(tour.step.focus ?? []);
}

// How far the reader got in each tour, so a long index of tours can be worked through over days. It is not a
// preference: an embedded map keeps it too. One JSON object per map, in this browser only.
// `seen` counts up with every save, so the Tours dialog knows which tour was read most recently.
type Progress = Record<string, { step: number; done?: boolean; seen?: number }>;
const PROGRESS_KEY = `fraktul-progress:${SITE.meta.root}`;
function progress(): Progress {
  try { const p = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "{}"); return p && typeof p === "object" ? p : {}; } catch { return {}; }
}
function saveProgress(t: Tour, step: number, done = false) {
  const p = progress(), was = p[t.id];
  // The highest `seen` is the tour read most recently: the Tours dialog offers to continue it.
  const seen = 1 + Math.max(0, ...Object.values(p).map((r) => (typeof r?.seen === "number" ? r.seen : 0)));
  p[t.id] = { step: Math.max(was?.step ?? 0, step), ...(done || was?.done ? { done: true } : {}), seen };
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(p)); } catch { /* storage refused: nothing is kept */ }
}

// ───────────── recorded walkthroughs: record (mic + clicks) and replay ─────────────
type RecEvent = { t: number; kind: "view"; stack: View[] } | { t: number; kind: "point"; rid: string | null } | { t: number; kind: "select"; key: string | null };
let recording: { mr: MediaRecorder; chunks: Blob[]; t0: number; events: RecEvent[]; timer: number; mime: string } | null = null;
let replay: { rec: any; next: number; drawing: boolean; ended: boolean } | null = null;
let lastBlob: { blob: Blob; mime: string; events: RecEvent[]; duration: number } | null = null;
const recBar = document.getElementById("rec-bar") as HTMLElement;
const saveDlg = document.getElementById("rec-save") as HTMLDialogElement;
const now = () => (recording ? Math.max(0, (performance.now() - recording.t0) / 1000) : 0);
function logEvent(e: any) { if (recording) recording.events.push({ ...e, t: Number(now().toFixed(2)) }); }

async function startRecording() {
  toursDlg.close();
  endTour();
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { alertBox("The microphone is not available here. Recording works in the local map (fraktul dev) after you allow the microphone."); return; }
  const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
  const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  recording = { mr, chunks: [], t0: performance.now(), events: [], timer: 0, mime: mr.mimeType || mime };
  mr.ondataavailable = (e) => { if (e.data.size) recording?.chunks.push(e.data); };
  // The audio begins when the recorder has started, a moment after start(): the moves' clock begins there too, so a
  // move lands at the same second of the replay as the words said with it.
  const r = recording;
  mr.onstart = () => { r.t0 = performance.now(); };
  mr.start(1000);
  logEvent({ kind: "view", stack: JSON.parse(JSON.stringify(stack)) });
  recBar.hidden = false;
  const clock = document.getElementById("rec-time") as HTMLElement;
  recording.timer = window.setInterval(() => { clock.textContent = fmt(now()); }, 250);
}
function stopRecording() {
  if (!recording) return;
  const r = recording;
  const duration = now();
  r.mr.onstop = () => {
    r.mr.stream.getTracks().forEach((t) => t.stop());
    lastBlob = { blob: new Blob(r.chunks, { type: r.mime }), mime: r.mime, events: r.events, duration };
    (document.getElementById("rec-len") as HTMLElement).textContent = fmt(duration);
    // The note says where the last save went; this recording has not been saved yet.
    const done = document.getElementById("rec-done") as HTMLElement;
    done.hidden = true;
    done.textContent = "";
    saveDlg.showModal();
  };
  r.mr.stop();
  clearInterval(r.timer);
  recording = null;
  recBar.hidden = true;
}
function alertBox(msg: string) {
  panel.prepend(el("div", "notice", msg));
}
async function saveRecording() {
  if (!lastBlob) return;
  const title = ((document.getElementById("rec-title") as HTMLInputElement).value || "Walkthrough").trim();
  const summary = (document.getElementById("rec-summary") as HTMLInputElement).value.trim();
  const by = (document.getElementById("rec-by") as HTMLInputElement).value.trim();
  const buf = new Uint8Array(await lastBlob.blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  const id = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40)}-${new Date().toISOString().slice(0, 10)}`;
  const rec = { id, title, summary, by, recorded: new Date().toISOString(), duration: Number(lastBlob.duration.toFixed(1)), mime: lastBlob.mime, events: lastBlob.events, audio: btoa(bin) };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(rec)], { type: "application/json" }));
  a.download = `${id}.json`;
  a.click();
  const done = document.getElementById("rec-done") as HTMLElement;
  done.hidden = false;
  done.textContent = `Saved ${id}.json to your downloads. Add it to the map: fraktul import-recording ~/Downloads/${id}.json, then rebuild.`;
}
function previewRecording() {
  if (!lastBlob) return;
  saveDlg.close();
  playRecording({ title: "Your recording (not saved yet)", duration: lastBlob.duration, events: lastBlob.events, url: URL.createObjectURL(lastBlob.blob) });
}

function playRecording(rec: any) {
  endTour();
  replay = { rec, next: 0, drawing: false, ended: false };
  const fill = el("span", "fill");
  const bar = testId(el("div", "progress", fill), "tour-progress");
  const time = testId(el("span", "muted small mono", `0:00 / ${fmt(rec.duration)}`), "tour-time");
  const btn = testId(button("❚❚", "btn small play", toggleAudio), "tour-play");
  bar.addEventListener("click", (e) => { const r = bar.getBoundingClientRect(); audio.currentTime = ((e.clientX - r.left) / r.width) * audioLength(rec.duration); replay!.next = 0; });
  playerBits = { btn, fill, time, caption: el("p"), nar: { file: "", duration: rec.duration, cues: [], captions: [] } };
  const stop = testId(button("×", "btn icon", stopReplay, "Stop"), "replay-stop");
  stop.setAttribute("aria-label", "Stop");
  tourCard.replaceChildren(
    el("div", "tour-head", el("span", "eyebrow", "Recorded walkthrough"), testId(button("", "btn icon card-min", toggleCardMin, "Fold the card to its title bar"), "tour-fold"), stop),
    el("h3", null, rec.title), rec.summary ? el("p", null, rec.summary) : el("span"),
    el("div", "player", btn, bar, time));
  tourCard.hidden = false;
  tourCard.classList.remove("is-min");
  sizeForCard();
  audio.src = rec.url ?? rec.file;
  audio.currentTime = 0;
  playAudio();
}
async function replayTick() {
  const r = replay;
  if (!r || r.drawing) return;
  const rec = r.rec;
  if (playerBits) { const t = audio.currentTime; playerBits.fill.style.width = `${Math.min(100, (100 * t) / rec.duration)}%`; playerBits.time.textContent = `${fmt(t)} / ${fmt(rec.duration)}`; }
  // Apply every event up to now (from the start after a seek back). Drawing a level takes a moment, and the audio
  // may end meanwhile, so look again after each one.
  for (;;) {
    const t = r.ended ? Infinity : audio.currentTime;
    const due: RecEvent[] = [];
    while (r.next < rec.events.length && rec.events[r.next].t <= t) due.push(rec.events[r.next++]);
    if (!due.length) break;
    const lastView = [...due].reverse().find((e) => e.kind === "view") as any;
    if (lastView) {
      r.drawing = true;
      stack = lastView.stack.map((v: View) => ({ key: v.key, expanded: [...v.expanded] }));
      selected = null;
      await draw();
      r.drawing = false;
      if (replay !== r) return;
    }
    const after = lastView ? due.slice(due.indexOf(lastView) + 1) : due;
    for (const e of after as any[]) {
      if (e.kind === "point") { current.svg?.querySelectorAll(".is-point").forEach((x) => x.classList.remove("is-point")); if (e.rid) current.els.get(e.rid)?.classList.add("is-point"); }
      if (e.kind === "select") { selected = e.key; drawPanel(); }
    }
  }
  if (r.ended) stopReplay();
}
function stopReplay() {
  if (!replay) return;
  replay = null;
  audio.pause();
  tourCard.hidden = true;
  current.svg?.querySelectorAll(".is-point").forEach((x) => x.classList.remove("is-point"));
}
(document.getElementById("rec-start") as HTMLElement).addEventListener("click", startRecording);
(document.getElementById("rec-stop") as HTMLElement).addEventListener("click", stopRecording);
(document.getElementById("rec-save-btn") as HTMLElement).addEventListener("click", saveRecording);
(document.getElementById("rec-preview") as HTMLElement).addEventListener("click", previewRecording);
(document.getElementById("rec-discard") as HTMLElement).addEventListener("click", () => { lastBlob = null; saveDlg.close(); });

const toursBtn = document.getElementById("tours-btn") as HTMLElement;
toursBtn.addEventListener("click", () => { toursSearch.value = ""; drawTourList(); toursDlg.showModal(); toursBtn.setAttribute("aria-expanded", "true"); });
toursSearch.addEventListener("input", drawTourList);
// Every way the dialog closes (×, Escape, the backdrop, starting a tour) ends in its close event.
toursDlg.addEventListener("close", () => toursBtn.setAttribute("aria-expanded", "false"));
(document.getElementById("tours-close") as HTMLElement).addEventListener("click", () => toursDlg.close());
toursDlg.addEventListener("click", (e) => { if (e.target === toursDlg) toursDlg.close(); });

// ───────────── search ─────────────
type Hit = { sequence?: boolean; key: string; label: string; sub: string; score: number };
let hits: Hit[] = [], hitIndex = 0;
/** "traceId" and "trace_id" read as "trace id", so a query in words finds a name in code. */
const spaced = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_]+/g, " ").toLowerCase();
const wordAt = (l: string, i: number) => i <= 0 || !/[a-z0-9]/.test(l[i - 1]);
/**
 * How well a name fits the query, from 1 (the name itself) down: the query as whole words, as the start of the name,
 * as the start of a word in it, inside a word; then every word of the query somewhere in the name. 0: no fit.
 */
function nameFit(name: string, q: string, words: string[]): number {
  let best = 0;
  for (const l of new Set([name.toLowerCase(), spaced(name)])) {
    if (l === q) return 1;
    const i = l.indexOf(q);
    if (i >= 0) {
      const start = wordAt(l, i), end = !/[a-z0-9]/.test(l[i + q.length] ?? " ");
      best = Math.max(best, start && end ? (i === 0 ? 0.95 : 0.9) : i === 0 ? 0.8 : start ? 0.7 : 0.4);
    } else if (words.length > 1 && words.every((w) => l.includes(w))) {
      best = Math.max(best, words.every((w) => { const j = l.indexOf(w); return wordAt(l, j); }) ? 0.6 : 0.35);
    }
  }
  return best;
}
/** A long text cut to the part around the first word the query found, so the reader sees why it matched. */
function around(text: string, words: string[], n = 80): string {
  if (text.length <= n) return text;
  const l = text.toLowerCase();
  const i = Math.min(...words.map((w) => l.indexOf(w)).filter((x) => x >= 0));
  if (!Number.isFinite(i) || i < n - 30) return `${text.slice(0, n - 1)}…`;
  // From a space a little before the word; with none near (a long path or address), from just before the word, so
  // the word is always in the part shown.
  let from = text.lastIndexOf(" ", i - 24) + 1;
  if (i - from > 40) from = i - 24;
  const bit = text.slice(from, from + n - 2);
  return `${from > 0 ? "…" : ""}${bit}${from + n - 2 < text.length ? "…" : ""}`;
}
function find(qs: string): Hit[] {
  const q = qs.trim().toLowerCase().replace(/\s+/g, " ");
  if (!q) return [];
  const words = q.split(" ");
  const out: Hit[] = [];
  const f = (name: string) => nameFit(name, q, words);
  for (const n of Object.values(SITE.nodes)) {
    const sequence = SITE.diagrams["node:" + n.id]?.sequence;
    if (sequence) {
      const match = sequence.source.replaceAll("#35;", "#").split("\n").slice(1).map(line => line.replace(/^(?:participant \w+ as |participant |.*?>>\w+: )/, ""))
        .find(label => hasAll(label, words));
      if (match) out.push({ key: "node:" + n.id, label: match, sub: n.title + " · Sequence", score: 2 * f(match), sequence: true });
    }
    if (!hasAll(`${n.title} ${spaced(n.id)} ${n.id} ${n.summary ?? ""}`, words)) continue;
    const t = f(n.title), i = f(n.id);
    out.push({ key: `node:${n.id}`, label: n.title, sub: [n.status, manyRepos && repoTitle(n.repo)].filter(Boolean).join(" · "), score: 1 + (t ? 6 * t : i ? 3 * i : 0.5) });
  }
  for (const x of Object.values(SITE.files)) { const sc = hasAll(x.path, words) ? f(x.path) : 0; if (sc) out.push({ key: x.key, label: x.path, sub: SITE.meta.repos[x.repo]?.title ?? x.repo, score: 3 * sc }); }
  for (const x of Object.values(SITE.fns)) { const sc = hasAll(`${x.name} ${spaced(x.name)}`, words) ? f(x.name) : 0; if (sc) out.push({ key: x.key, label: `${x.name}()`, sub: [manyRepos && repoTitle(SITE.files[x.file]?.repo ?? null), SITE.files[x.file]?.path].filter(Boolean).join(" · "), score: 3 * sc + (x.exported ? 0.3 : 0) }); }
  for (const a of SITE.live.adrs) { const sc = hasAll(`${a.title} ${a.num}`, words) ? Math.max(f(a.title), f(String(a.num)), 0.2) : 0; if (sc) out.push({ key: `adr:${a.num}`, label: `ADR ${a.num}: ${a.title}`, sub: "decision", score: 3 * sc }); }
  // Ids mostly start alike (REQ-1, REQ-2, ...), so an id counts only for a query with a number in it: "req" or a word
  // the ids share would otherwise fill the list.
  for (const r of SITE.requirements?.list ?? []) { const sc = hasAll(`${r.id} ${r.title}`, words) ? Math.max(/\d/.test(q) ? f(r.id) : 0, f(r.title), 0.2) : 0; if (sc) out.push({ key: r.key, label: `${r.id} ${r.title}`.trim(), sub: ["requirement", !r.blocks.length && !r.steps.length && (r.reason ? "left off on purpose" : "not on the map yet")].filter(Boolean).join(" · "), score: 3 * sc }); }
  // Tours are a way in too: a match starts the tour.
  for (const t of SITE.tours) {
    if (!hasAll(`${t.title} ${t.summary}`, words)) continue;
    const sc = f(t.title);
    out.push({ key: `tour:${t.id}`, label: t.title, sub: ["tour", `${t.steps.length} stops`, t.section].filter(Boolean).join(" · "), score: sc ? 1 + 3 * sc : 0.75 });
  }
  for (const x of allNotes) {
    if (!hasAll(x.text, words)) continue;
    out.push({ key: `note:${x.id}`, label: around(x.text, words), sub: [x.kind, SITE.nodes[x.block].title, manyRepos && repoTitle(SITE.nodes[x.block].repo)].filter(Boolean).join(" · "), score: x.text.toLowerCase().includes(q) ? 0.5 : 0.4 });
  }
  return out.sort((a, b) => b.score - a.score || a.label.length - b.label.length).slice(0, 14);
}
function drawHits() {
  results.hidden = !hits.length;
  // A query that finds nothing says so, or it looks the same as one still being worked on.
  noHits.hidden = !!hits.length || !search.value.trim() || document.activeElement !== search;
  search.setAttribute("aria-expanded", String(!!hits.length));
  results.replaceChildren(...hits.map((h, i) => {
    const li = el("li", i === hitIndex ? "on" : null, el("span", null, h.label), el("span", "muted small", h.sub));
    // From the list's own (scoped) id, so the box can name the highlighted one in aria-activedescendant.
    li.setAttribute("id", `${results.id}-${i}`);
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", String(i === hitIndex));
    li.dataset.testid = "fraktul-map-search-result";
    li.addEventListener("mousedown", (e) => { e.preventDefault(); pick(h); });
    return li;
  }));
  if (hits[hitIndex]) search.setAttribute("aria-activedescendant", `${results.id}-${hitIndex}`);
  else search.removeAttribute("aria-activedescendant");
}
function pick(h: Hit) {
  search.value = ""; hits = []; drawHits(); search.blur();
  // A block or a note: wherever it is drawn. Code opens under the block on screen, so the breadcrumbs keep the way.
  if (h.sequence) {
    preferSequence = true;
    if (in3d) set3d(false);
  }
  if (kindOf(h.key) === "tour") { startTour(h.key.slice(5)); return; }
  if (kindOf(h.key) === "node" || kindOf(h.key) === "note") reveal(h.key); else openKey(h.key);
}
search.addEventListener("input", () => { hits = find(search.value); hitIndex = 0; drawHits(); });
search.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") { hitIndex = Math.min(hits.length - 1, hitIndex + 1); drawHits(); e.preventDefault(); }
  if (e.key === "ArrowUp") { hitIndex = Math.max(0, hitIndex - 1); drawHits(); e.preventDefault(); }
  if (e.key === "Enter" && hits[hitIndex]) pick(hits[hitIndex]);
  if (e.key === "Escape") { search.blur(); hits = []; drawHits(); }
});
search.addEventListener("blur", () => setTimeout(() => { hits = []; drawHits(); }, 120));

// ───────────── 3D: the same level as a place to fly through (map3d.ts, docs/3d-view.md) ─────────────
type Family = "puzzle" | "database" | "server" | "screen" | "terminal" | "gear" | "neural" | "document" | "person" | "cloud" | "diamond" | "package" | "folder" | "disk" | "queue" | "tablet" | "terrain" | "plain" | "terminator" | "io" | "manual" | "subprocess";
const F3D = (window as any).Fraktul3D;
const space = document.getElementById("space") as HTMLElement;
const btn3d = document.getElementById("view-3d") as HTMLButtonElement;
// The flat map is the default; 3D is on when the link says so (?view=3d) or the reader switches it on.
let in3d = false, entry3d = false, want3d = false;

/** FNV-1a: a block's identity in 3D (crown, setbacks, windows) comes from its id, so it survives code changes. */
function fnv(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
const CATS = ["model", "code", "human", "data", "ext", "fn", "fnx", "file", "district"];
// 3D draws each box as what it is. A block whose model entry states its level is drawn as that level, whatever its
// title says: a system as a campus, a service as a server rack, a feature as a puzzle piece (files are pages and
// functions are gears, from the code). So a feature called "Check" is not a gear, and one look at a level says how
// high up you are. A block that states another kind (data, person, step, doc, repo) is drawn as that kind: a title's
// words never overrule what the model says, so data called "Model file" is not a page. For every other box the words
// in its title say what it is (a database as stacked disks, a page as a screen, a model as a small neural net), then
// its Mermaid shape, then its colour class.
const WORD_SHAPE: [RegExp, Family][] = [
  [/\b(db|database|sql|postgres|mysql|sqlite|mongo|table|tables|index|warehouse|store|cache|redis|ledger)\b/i, "database"],
  [/\b(disk|disks|storage|bucket|blob|s3|volume|drive|archive|backup|filesystem)\b/i, "disk"],
  [/\b(queue|stream|topic|bus|kafka|events?|inbox|outbox|webhook)\b/i, "queue"],
  [/\b(api|apis|endpoint|server|service|backend|gateway|worker|function app|lambda|host)\b/i, "server"],
  [/\b(cli|terminal|shell|command|script|cron|job)\b/i, "terminal"],
  [/\b(page|ui|screen|app|browser|dashboard|site|web|frontend|portal|view|teams|chat|3d|panel|board)\b/i, "screen"],
  [/\b(file|files|doc|docs|document|pdf|yaml|json|csv|mp3|report|readme|manual|deck|spec|html)\b/i, "document"],
  [/\b(model|llm|ai|gpt|claude|neural|embedding|embeddings|kokoro|classifier|agent|voice)\b/i, "neural"],
  [/\b(algorithm|parse|parser|split|sort|rank|match|compute|check|checks|rule|rules|engine|calc|transform|build|generate|reader?)\b/i, "gear"],
  [/\b(repo|repos|repository|git|github|folder)\b/i, "folder"],
  [/\b(user|users|customer|person|people|you|someone|staff|coder|reviewer|team|author|reader|expert)\b/i, "person"],
];
/** The kinds that name a level of the ladder (content/docs/05-levels.md). These decide the shape on their own. */
const LEVEL_SHAPE: Record<string, Family> = { district: "terrain", system: "terrain", service: "server", feature: "puzzle" };
/** The other kinds that say what a block is. Data stays data, but its title may say which store: a disk, a queue. */
const KIND_SHAPE: Record<string, Family> = { data: "database", person: "person", repo: "folder", doc: "document", step: "gear", manual: "manual", decision: "diamond", input: "io", output: "io", start: "terminator", end: "terminator" };
const STORES: Family[] = ["database", "disk", "queue"];
/** The first family the words of a title name, if any. */
function wordFamily(text: string): Family | null {
  for (const [re, f] of WORD_SHAPE) if (re.test(text)) return f;
  return null;
}
/** The shape a block's stated kind gives it, or null when the kind (component, module, none) leaves it open. */
function kindFamily(kind: string | undefined, text: string): Family | null {
  if (!kind) return null;
  if (LEVEL_SHAPE[kind]) return LEVEL_SHAPE[kind];
  if (kind === "data") {
    const w = wordFamily(text);
    return w && STORES.includes(w) ? w : "database";
  }
  return KIND_SHAPE[kind] ?? null;
}
const CLASS_SHAPE: Record<string, Family> = { human: "person", data: "database", ext: "cloud", model: "neural", code: "package", file: "document", fn: "gear", fnx: "gear", district: "terrain" };
const SHAPE_TONE: Partial<Record<Family, string>> = { person: "human", database: "data", disk: "data", queue: "data", cloud: "ext", document: "file", gear: "fn", terrain: "district", neural: "model", tablet: "plain", server: "code", puzzle: "code", screen: "code", terminal: "code", package: "code", folder: "file" };
/** Name the actual brackets, including shapes on a separate declaration after the first reference. */
function shapeName(shape: string, named?: string) {
  const key = named ?? (shape.startsWith("@{") && shape.match(/\bshape:\s*["']?([\w-]+)/)?.[1]);
  if (key) {
    const aliases: Record<string, string> = {
      doc: "document", "h-cyl": "queue", "horizontal-cylinder": "queue", "trap-t": "manual", manual: "manual",
      "lean-r": "io", "lean-l": "io", "in-out": "io", "out-in": "io", stadium: "terminator", terminal: "terminator",
      "fr-rect": "subprocess", subproc: "subprocess", diam: "diamond", decision: "diamond", cyl: "database",
      db: "database", "bow-rect": "stored data", "stored-data": "stored data", rect: "step", hex: "hexagon",
    };
    return Object.hasOwn(aliases, key) ? aliases[key] : key;
  }
  if (shape.startsWith("[\\") && shape.endsWith("/]")) return "manual";
  if (shape.startsWith("[/") && shape.endsWith("\\]")) return "trapezoid";
  for (const [open, name] of [["([", "terminator"], ["[/", "io"], ["[\\", "io"], ["[[", "subprocess"], ["[(", "database"],
    ["{{", "hexagon"], ["{", "diamond"], ["(((", "double circle"], ["((", "circle"], ["(", "rounded box"], [">", "flag"]]) {
    if (shape.startsWith(open)) return name;
  }
  return "step";
}
/** Lines of code behind a box: a file's lines, a function's span, or the files a block is anchored to. */
function linesOf(target: string | null): number | null {
  if (!target) return null;
  if (SITE.files[target]) return SITE.files[target].lines || null;
  if (SITE.fns[target]) return SITE.fns[target].end - SITE.fns[target].line + 1;
  const n = nodeOf(target);
  if (!n) return null;
  const sum = n.anchors.filter((a) => a.key.startsWith("file:")).reduce((t, a) => t + (SITE.files[a.key]?.lines ?? 0), 0);
  return sum || null;
}
/**
 * What a block is, from its model entry alone, for the flat diagram. Its kind decides; a component or a block with no
 * kind is a plain code box. The flat diagram's shapes and colours each claim something (a person, a store), so a word
 * in a title ("user", "index", "events") must not pick one. Only an outside service comes before the kind.
 */
function blockFamily(target: string, box: string): Family | null {
  const n = nodeOf(target);
  if (!n) return null;
  if (n.status === "external") return "cloud";
  return kindFamily(n.kind, `${n.title} ${box.replace(/_/g, " ")}`) ?? "package";
}
// The flat diagram's shape for each family, as Mermaid brackets: the same idea 3D draws in full. The rest stay boxes.
const FLAT_SHAPE: Partial<Record<Family, [string, string]>> = {
  server: ["{{", "}}"], puzzle: ["(", ")"], io: ["[/", "/]"], terminator: ["([", "])"],
  manual: ["[\\", "/]"], diamond: ["{", "}"], subprocess: ["[[", "]]"],
};
const NAMED_SHAPE: Partial<Record<Family, string>> = {
  document: "doc", queue: "h-cyl", database: "bow-rect", disk: "bow-rect", person: "person",
};
/** How the flat diagram draws a block that was written as a plain box: its brackets, its colour class, its level. */
function drawnAs(target: string, box: string): { wrap?: [string, string]; named?: string; tone?: string; level?: string } | null {
  const f = blockFamily(target, box);
  if (!f) return null;
  // A system keeps its own heavy box (the district class, added by assemble). The level is named only for a block
  // drawn as one: an outside service is a plain "outside" box, so the legend must not show a hexagon for it.
  const named = NAMED_SHAPE[f];
  const wrap = f === "gear" && hasDiagram(target) ? FLAT_SHAPE.subprocess : FLAT_SHAPE[f];
  return { wrap, named, tone: f === "terrain" ? undefined : SHAPE_TONE[f], level: f === "server" ? "service" : f === "puzzle" ? "feature" : undefined };
}
function shapeOf(b: Box, cls: string | undefined, title: string): Family {
  const n = b.target ? nodeOf(b.target) : undefined;
  if (b.shape && ["terminator", "manual", "io", "diamond", "subprocess", "document", "queue", "person"].includes(b.shape)) return b.shape as Family;
  if (b.shape === "database") return "database";
  if (b.shape === "stored data") return n?.kind === "data" && kindFamily(n.kind, n.title) === "disk" ? "disk" : "database";
  if (b.exit) return "io";
  if (b.target?.startsWith("adr:")) return "tablet";
  if (b.target?.startsWith("fn:")) return "gear";
  if (b.target?.startsWith("file:")) return "document";
  if (b.target?.startsWith("part:")) return "folder";
  if (n?.status === "external" || cls === "ext") return "cloud";
  if (cls === "human") return "person";
  const text = `${title} ${b.box.replace(/_/g, " ")}`;
  const stated = kindFamily(n?.kind, text);
  if (stated) return stated;
  const w = wordFamily(text);
  if (w) return w;
  if (cls && CLASS_SHAPE[cls]) return CLASS_SHAPE[cls];
  return b.target ? "package" : "plain";
}
// The key in the corner of the 3D view: one row for each shape in the level on screen, so nobody has to guess what a
// rack or a puzzle piece stands for. In ladder order, the levels first.
const SHAPE_KEY: [Family, string, string][] = [
  ["terrain", "System", "M3 20h18M5 20v-7h4v7M11 20V8h4v12M17 20v-5h3v5"],
  ["server", "Service", "M5 4h14v5H5zM5 10h14v5H5zM5 16h14v4H5zM8 6.5h.01M8 12.5h.01M8 18h.01"],
  ["puzzle", "Feature", "M4 9h5.2a2.3 2.3 0 1 1 3.6 0H18v4.2a2.3 2.3 0 1 1 0 3.6V20H4v-3.2a2.3 2.3 0 1 0 0-3.6z"],
  ["package", "Component", "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"],
  ["document", "File or document", "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"],
  ["gear", "Function or step", "M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"],
  ["database", "Database", "M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3v12c0 1.7-3.1 3-7 3s-7-1.3-7-3zM5 6c0 1.7 3.1 3 7 3s7-1.3 7-3M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"],
  ["disk", "Storage", "M4 15h16v5H4zM4 15l3-10h10l3 10M16.5 17.5h.01"],
  ["queue", "Queue or stream", "M5 8h14M5 16h14M5 8a2 4 0 0 0 0 8M19 8a2 4 0 0 1 0 8M19 8a2 4 0 0 0 0 8M9 12h2M13 12h2"],
  ["screen", "Page or app", "M3 4h18v12H3zM12 16v4M8 20h8"],
  ["terminal", "Command line", "M3 4h18v16H3zM7 9l3 3-3 3M12 15h5"],
  ["neural", "Model", "M5 6l7-2M5 6l7 6M5 18l7-6M5 18l7 2M12 4l7 8M12 12h7M12 20l7-8M5 6h.01M5 18h.01M12 4h.01M12 12h.01M12 20h.01M19 12h.01"],
  ["folder", "Repo", "M3 6h6l2 2h10v11H3z"],
  ["person", "Person", "M12 4a3 3 0 1 0 0 6a3 3 0 0 0 0-6zM6 21v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3"],
  ["cloud", "Outside service", "M7 18a4 4 0 0 1-.5-8A5.5 5.5 0 0 1 17 9.5a4.2 4.2 0 0 1 0 8.5z"],
  ["plain", "Step", "M3 6h18v12H3z"],
  ["io", "Input or output", "M7 6h15l-5 12H2z"],
  ["manual", "Manual step", "M2 6h20l-4 12H6z"],
  ["subprocess", "Step with its own level", "M2 6h20v12H2zM6 6v12M18 6v12"],
  ["terminator", "Start or end", "M8 6h8a6 6 0 0 1 0 12H8a6 6 0 0 1 0-12"],
  ["diamond", "Decision", "M12 3l9 9-9 9-9-9z"],
  ["tablet", "Decision record", "M6 21V9a6 6 0 0 1 12 0v12zM9 12h6M9 16h6"],
];
const spaceKey = document.getElementById("space-key") as HTMLElement;
function drawKey(items: { family: Family }[]) {
  const here = new Set(items.map((i) => i.family));
  const rows = SHAPE_KEY.filter(([f]) => here.has(f)).map(([f, name, d]) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
    const row = el("li", null, svg, name);
    row.dataset.shape = f;
    return row;
  });
  if (current.svg?.querySelector("g.node.is-planned")) rows.push(el("li", null, plannedSwitch.parentElement));
  spaceKey.replaceChildren(...rows);
  spaceKey.hidden = !rows.length;
}
/** What 3D needs from the diagram on screen: every box and arrow, placed where Mermaid drew it. */
function scene3d() {
  const svg = current.svg!;
  const toSvg = svg.getScreenCTM()!.inverse();
  const place = (g: SVGGraphicsElement) => {
    const m = toSvg.multiply(g.getScreenCTM()!), bb = g.getBBox();
    const a = new DOMPoint(bb.x, bb.y).matrixTransform(m), c = new DOMPoint(bb.x + bb.width, bb.y + bb.height).matrixTransform(m);
    return { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2, w: Math.abs(c.x - a.x), h: Math.abs(c.y - a.y) };
  };
  const items: any[] = [], groups: any[] = [], edges: any[] = [];
  for (const [rid, g] of current.els) {
    const b = current.boxes.get(rid);
    if (!b) continue;
    const p = place(g as SVGGraphicsElement);
    if (g.classList.contains("cluster")) { groups.push({ rid, title: b.title, ...p }); continue; }
    // A colour fraktul gave the flat box says nothing more than the block's kind; 3D reads the box as if it had none.
    const cls = b.autoTone ? undefined : CATS.find((c) => g.classList.contains(c));
    const title = b.target ? b.title : b.flow ?? (g.getAttribute("aria-label") || b.box).trim().replace(/\s+/g, " ");
    const family = shapeOf(b, cls, title);
    const st = b.target ? statusOf(b.target) : undefined;
    const lines = linesOf(b.target);
    const drill = openable(b.target) && b.target !== view().key;
    const sub = [st && st !== "built" ? st : "", lines ? `${lines.toLocaleString()} lines` : "", drill ? (touchy ? "tap to enter" : "click to enter") : ""].filter(Boolean).join(" · ");
    const tone = cls ?? SHAPE_TONE[family] ?? (b.target ? "code" : "plain");
    items.push({ rid, title, sub, family, status: st === "planned" && !plannedSwitch.checked ? undefined : st, tone, ...p, size: lines ? Math.max(0.08, Math.min(1, Math.log10(lines + 1) / 4)) : null, hash: fnv(b.target ?? rid), drill });
  }
  svg.querySelectorAll(".flowchart-link > path:not(.marker)").forEach((path) => {
    const pe = path as SVGPathElement, len = pe.getTotalLength();
    if (!len) return;
    const m = toSvg.multiply(pe.getScreenCTM()!);
    const n = Math.max(4, Math.min(24, Math.round(len / 25)));
    const pts: [number, number][] = [];
    for (let i = 0; i <= n; i++) { const q = pe.getPointAtLength((len * i) / n).matrixTransform(m); pts.push([q.x, q.y]); }
    edges.push({ pts, tone: "auto" });
  });
  return { key: view().key, items, groups, edges };
}
const legend = document.getElementById("legend") as HTMLElement;
const keyToggle = document.getElementById("key-toggle") as HTMLButtonElement;
keyToggle.addEventListener("click", () => {
  keyToggle.setAttribute("aria-expanded", String(canvas.classList.toggle("key-open")));
});
const plannedSwitch = document.getElementById("show-planned") as HTMLInputElement;
plannedSwitch.checked = pref("fraktul-planned", "1") !== "0";
function showPlanned() {
  canvas.classList.toggle("solid-plans", !plannedSwitch.checked);
}
showPlanned();
plannedSwitch.addEventListener("change", () => {
  savePref("fraktul-planned", plannedSwitch.checked ? "1" : "0");
  showPlanned();
  if (in3d) { after3d(); plannedSwitch.focus(); }
});

// A long label flattens a slant or a rounded end when shrunk to 18 pixels. Use the key's fixed proportions.
function syncLegend() {
  if (sequenceShown) return;
  const setting = plannedSwitch.parentElement!;
  setting.hidden = !current.svg?.querySelector("g.node.is-planned");
  if (!in3d) legend.prepend(setting);
  for (const row of [...legend.children] as HTMLElement[]) if (row.dataset.shape) row.remove();
  const tones = new Set<string>();
  const labels: Record<string, string> = { io: "input or output", terminator: "start or end", manual: "manual step", diamond: "decision",
    subprocess: "step with its own level", queue: "queue or stream" };
  const seen = new Set<string>();
  for (const [rid, g] of current.els) {
    if (g.matches(".cluster")) continue;
    if (g.matches(".drill")) tones.add("drill");
    if (g.matches(".is-feature, .is-service")) {
      tones.add(g.matches(".is-feature") ? "is-feature" : "is-service");
      continue;
    }
    const box = current.boxes.get(rid)!;
    const shape = box.shape ?? "step";
    // A coloured rectangle needs just its colour key. A named shape already says what it is.
    const tone = [...CATS, "part"].find(c => g.classList.contains(c));
    const step = box.target && nodeOf(box.target)?.kind === "step";
    if (tone && !step && tone !== "district" && (shape === "step" || tone === "model" || tone === "ext")) {
      tones.add(tone);
      if (shape === "step") continue;
    }
    if (seen.has(shape)) continue;
    seen.add(shape);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "sw-shape");
    svg.setAttribute("preserveAspectRatio", "none");
    const icon = SHAPE_KEY.find(([id]) => id === (shape === "step" ? "plain" : shape));
    if (icon && ["io", "manual", "diamond", "subprocess", "terminator", "step"].includes(shape)) {
      svg.setAttribute("viewBox", "0 4 24 16");
      if (shape === "diamond") svg.setAttribute("viewBox", "0 1 24 22");
      const path = document.createElementNS(svg.namespaceURI!, "path");
      path.setAttribute("d", icon[2]);
      svg.append(path);
    } else {
      const r = (g as SVGGraphicsElement).getBBox();
      svg.setAttribute("viewBox", [r.x, r.y, r.width, r.height].join(" "));
      for (const part of g.querySelectorAll(SHAPE)) svg.append(part.cloneNode(true));
    }
    const row = el("span", null, svg, Object.hasOwn(labels, shape) ? labels[shape] : shape);
    if (shape === "stored data") row.replaceChildren(svg, el("span", "stored-label", "stored ", el("span", null, "data")));
    row.dataset.shape = shape;
    legend.append(row);
  }
  for (const row of [...legend.children] as HTMLElement[]) {
    if (row.dataset.on) row.hidden = !row.dataset.on.split(" ").some(c => tones.has(c));
  }
  if (tones.has("data")) {
    const data = el("span", null, el("i", "sw sw-data"), "data");
    data.dataset.shape = "data";
    legend.append(data);
  }
}
function after3d() {
  if (want3d) { want3d = false; set3d(true); return; }
  if (in3d && sequenceShown) { only.hidden = false; space.hidden = true; F3D.hide(); return; }
  if (in3d && !only.hidden) { only.hidden = true; startSpace(); return; }
  if (in3d && F3D.shown) { const sc = scene3d(); drawKey(sc.items); F3D.build(sc, { entry: entry3d }); entry3d = false; if (tour || asked) applyTourFocus(); }
}
async function set3d(on: boolean) {
  if (on === in3d) return;
  // 3D is built from the flat drawing; with none, it would hide the canvas's message behind an empty space.
  if (on && !current.svg) return;
  in3d = on;
  btn3d.setAttribute("aria-pressed", String(on));
  btn3d.title = on ? "Back to the flat map (3)" : "Fly through this level in 3D (3)";
  canvas.classList.toggle("is-3d", on);
  space.hidden = !on;
  hidePeek();
  syncHash();
  const d = SITE.diagrams[view().key];
  mode.hidden = on || !bothViews(d);
  only.hidden = true;
  if (!on) {
    F3D.hide();
    if (bothViews(d) && preferSequence) { linkRid = selectedRid; await draw(); }
    else { syncLegend(); fit(); }
    return;
  }
  if (sequenceShown && !d.lines.length) { after3d(); return; }
  if (sequenceShown) { linkRid = selectedRid; await draw(); }
  else if (fold) fit();
  await startSpace();
}
async function startSpace() {
  space.hidden = false;
  try {
    await F3D.show(space, {
      avoid: () => (spaceKey.offsetParent ? spaceKey.getBoundingClientRect() : null),
      pick: (rid: string | null) => {
        const b = rid ? current.boxes.get(rid) ?? null : null;
        // A block that opens a level: fly into it first, then open (the next level lands with its own entry flight).
        if (b?.target && openable(b.target) && b.target !== view().key) { F3D.dive(rid, () => { entry3d = true; clickBox(b); }); return; }
        clickBox(b);
      },
      slow: (on: boolean) => slowBtn.setAttribute("aria-pressed", String(on)),
      bird: (on: boolean) => { birdBtn.setAttribute("aria-pressed", String(on)); syncHash(); },
      locked: (on: boolean) => { lockBtn.setAttribute("aria-pressed", String(on)); lockBtn.textContent = on ? "Unlock mouse (Esc)" : "Lock mouse"; },
    });
  } catch {
    const err = el("p", "space-error", "The 3D view could not load three.js (vendor/three.module.min.js beside this page). Rebuild the map and try again.");
    err.dataset.testid = "fraktul-map-space-error";
    space.append(err);
    return;
  }
  slowBtn.setAttribute("aria-pressed", String(F3D.slow));
  birdBtn.setAttribute("aria-pressed", String(F3D.bird));
  entry3d = true;
  if (current.svg) after3d();
}
btn3d.addEventListener("click", () => set3d(!in3d));
const lockBtn = document.getElementById("lock-btn") as HTMLButtonElement;
lockBtn.addEventListener("click", (e) => { e.stopPropagation(); F3D.lock(!F3D.locked); });
const slowBtn = document.getElementById("slow-btn") as HTMLButtonElement;
slowBtn.addEventListener("click", (e) => { e.stopPropagation(); F3D.setSlow(!F3D.slow); });
const birdBtn = document.getElementById("bird-btn") as HTMLButtonElement;
birdBtn.addEventListener("click", (e) => { e.stopPropagation(); F3D.setBird(!F3D.bird); });

// ───────────── details panel: hide and show (remembered) ─────────────
const stageEl = document.getElementById("main") as HTMLElement, panelBtn = document.getElementById("panel-btn") as HTMLButtonElement;
function setPanel(open: boolean) {
  stageEl.classList.toggle("panel-closed", !open);
  panel.hidden = !open;
  panelBtn.setAttribute("aria-pressed", String(open));
  panelBtn.title = open ? "Hide the details panel (\\)" : "Show the details panel (\\)";
  savePref("fraktul-panel", open ? "1" : "0");
  // The canvas just changed width: refit the flat map (the 3D view follows its own size).
  if (!in3d) requestAnimationFrame(() => fit());
}
panelBtn.addEventListener("click", () => setPanel(panel.hidden));
// Embedded, the map gets the room: the panel opens with its button, or from the start with &panel=1.
setPanel(EMBED ? new URLSearchParams(location.search).get("panel") === "1" : pref("fraktul-panel", "1") === "1");

// ───────────── tour card: drag it by its title bar, fold it to the bar ─────────────
const narrowScreen = matchMedia("(max-width: 860px)"), lowFrame = matchMedia("(max-height: 540px)");
/**
 * On a phone the tour card leaves the diagram and sits in the page right under it, so it never covers the map. A
 * narrow but short and wide page or frame (a map in a chat, 760 by 560) has no height to spare for that: the card
 * stays over the diagram, as on a wide screen, and the diagram is fitted beside or under it.
 */
const cardUnder = () => narrowScreen.matches && !(innerWidth >= 600 && innerWidth >= innerHeight * 1.2);
function homeCard() {
  if (cardUnder()) { if (tourCard.parentElement !== stageEl) stageEl.insertBefore(tourCard, panel); }
  else if (tourCard.parentElement !== canvas) canvas.append(tourCard);
  sizeForCard();
}
/**
 * On a narrow screen the page scrolls, and the diagram gets a fixed height. During a tour it gets the height left on
 * screen: with the card under it, what the card leaves (so the card is not pushed below the fold of a short frame);
 * with the card over it, the rest of the screen. At least 200 px. Run when the card's text or fold changes and on
 * resize, not as the captions change, so the diagram stays put while the voice plays.
 */
function sizeForCard() {
  tourCard.classList.toggle("is-away", cardAway && !replay);
  // Set as the grid's rows on the element itself, over the stylesheet's default heights (explorer.css, narrow screens).
  const was = stageEl.style.gridTemplateRows;
  if (!narrowScreen.matches || !cardSeen()) stageEl.style.gridTemplateRows = "";
  else {
    const top = stageEl.getBoundingClientRect().top + scrollY;
    // Under: the card's margin above it and a little room below it. Over: a little room below the diagram.
    // Low (a tab in an editor): the card is a strip along the bottom edge (explorer.css), and there is less to share.
    const low = lowFrame.matches && EMBED, under = tourCard.parentElement === stageEl;
    const below = low ? (under ? tourCard.offsetHeight : 0) : under ? tourCard.offsetHeight + 20 : 8;
    stageEl.style.gridTemplateRows = `${Math.max(low ? 60 : 200, Math.round(innerHeight - top - below))}px auto auto`;
  }
  if (stageEl.style.gridTemplateRows !== was && !in3d) fit();
}
homeCard();
narrowScreen.addEventListener("change", homeCard);
window.addEventListener("resize", () => homeCard());
function placeCard(x: number, y: number) {
  const r = canvas.getBoundingClientRect();
  const w = tourCard.offsetWidth, h = tourCard.offsetHeight;
  x = Math.max(8, Math.min(r.width - Math.min(w, r.width) - 8 + Math.max(0, w - r.width), x));
  y = Math.max(8, Math.min(r.height - Math.min(h, 44) - 8, y));
  tourCard.style.left = `${x}px`; tourCard.style.top = `${y}px`;
  return { x, y };
}
{
  let d: { x: number; y: number; ox: number; oy: number; moved: boolean } | null = null;
  tourCard.addEventListener("pointerdown", (e) => {
    const head = (e.target as Element).closest(".tour-head");
    if (narrowScreen.matches) return;
    if (!head || (e.target as Element).closest("button, a, input, select")) return;
    e.preventDefault();
    d = { x: e.clientX, y: e.clientY, ox: tourCard.offsetLeft, oy: tourCard.offsetTop, moved: false };
    tourCard.setPointerCapture(e.pointerId);
  });
  tourCard.addEventListener("pointermove", (e) => {
    if (!d) return;
    // A press that stays put is a click (or half of a double-click), not a drag: it must not pin the card.
    if (!d.moved && Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) <= 3) return;
    if (!d.moved) { d.moved = true; tourCard.classList.add("is-dragging"); }
    placeCard(d.ox + e.clientX - d.x, d.oy + e.clientY - d.y);
  });
  const end = () => {
    if (!d) return;
    const moved = d.moved;
    d = null;
    if (!moved) return;
    tourCard.classList.remove("is-dragging");
    tourCard.classList.add("is-moved");
    savePref("fraktul-tour-pos", JSON.stringify([tourCard.offsetLeft, tourCard.offsetTop]));
  };
  tourCard.addEventListener("pointerup", end);
  tourCard.addEventListener("pointercancel", end);
  // The press captured the pointer, so the double-click is aimed at the card itself: look at what is under it.
  tourCard.addEventListener("dblclick", (e) => {
    const at = document.elementFromPoint(e.clientX, e.clientY);
    if (at && tourCard.contains(at) && at.closest(".tour-head") && !at.closest("button")) toggleCardMin();
  });
  try {
    const p = JSON.parse(pref("fraktul-tour-pos", "null"));
    if (Array.isArray(p)) { tourCard.style.left = `${p[0]}px`; tourCard.style.top = `${p[1]}px`; tourCard.classList.add("is-moved"); }
  } catch { /* nothing saved */ }
  window.addEventListener("resize", () => { if (tourCard.classList.contains("is-moved")) placeCard(tourCard.offsetLeft, tourCard.offsetTop); });
}
function toggleCardMin() {
  const min = !tourCard.classList.contains("is-min");
  tourCard.classList.toggle("is-min", min);
  sizeForCard();
  if (!in3d) fit();
}

// ───────────── a page that embeds the map: window messages (docs: Add to your site) ─────────────
// Only embedded (?embed) in a frame, with the embedding page's origin in host=: the map then tells that one origin
// what it shows, and takes goto, tour and control from it. Without a valid host it sends nothing and hears nothing.
const HOST = (() => {
  if (!EMBED || window.parent === window) return null;
  const h = new URLSearchParams(location.search).get("host") ?? "";
  try { const u = new URL(h); return (u.protocol === "http:" || u.protocol === "https:") && u.origin === h ? h : null; } catch { return null; }
})();
/** The host listens for questions: the Ask about this action is shown. */
const ASK = !!HOST && new URLSearchParams(location.search).get("ask") === "1";
let readySent = false, lastLink: string | null = null, lastHash = "", lastAudio = "";
function tell(type: string, fields: object = {}) {
  if (HOST && readySent) window.parent.postMessage({ fraktul: 1, type, ...fields }, HOST);
}
/** The repo a key is in: its block's, or its file's. */
function repoOf(key: string): string | null {
  const k = kindOf(key);
  if (k === "node") return SITE.nodes[key.slice(5)]?.repo ?? null;
  const file = k === "fn" ? SITE.fns[key]?.file : k === "part" ? SITE.parts?.[key]?.file : key;
  return SITE.files[file ?? ""]?.repo ?? null;
}
/** What the card says and offers, for a host that shows it in a place of its own (`card`). */
function stopNow() {
  const s = tour!.step;
  return { title: s.title, text: s.text, here: view().key === `node:${s.view}`, back: tour!.trail.length > 0, next: !!nextOf(), branches: (s.branches ?? []).map((b) => b.label), ends: s.ends ?? null, whole: hasDiagram(`journey:${tour!.t.id}`) };
}
/** What is on screen, as a host hears it. `link` is the address after "#". */
function whereNow(link: string) {
  const v = view();
  const sel = selected && selected !== v.key ? selected : null;
  return {
    link,
    view: { key: v.key, title: titleOf(v.key) },
    selected: sel ? { key: sel, title: kindOf(sel) === "box" ? current.boxes.get(selectedRid ?? "")?.title ?? sel.slice(4) : titleOf(sel) } : null,
    trail: stack.map((x) => ({ key: x.key, title: titleOf(x.key) })),
    repo: repoOf(v.key),
    tour: tour ? { id: tour.t.id, title: tour.t.title, step: tour.t.steps.indexOf(tour.step) + 1, steps: tour.t.steps.length, stepId: tour.step.id, stop: stopNow() } : null,
  };
}
function tellLocation(link: string) {
  lastHash = link;
  if (!readySent || link === lastLink) return;
  lastLink = link;
  tell("location", whereNow(link));
}
function tellAudio(state: "playing" | "paused" | "ended" | "blocked", more = false) {
  // The element says "play" again when it was already playing (a new step's file): the host hears each change once.
  if (state === lastAudio && state !== "blocked") return;
  lastAudio = state;
  tell("audio", { state, kind: replay ? "recording" : "tour", tour: tour?.t.id ?? null, step: tour ? tour.t.steps.indexOf(tour.step) + 1 : null, more });
}
audio.addEventListener("play", () => tellAudio("playing"));
// The element fires pause just before ended: the end is told by ended alone.
audio.addEventListener("pause", () => { if (!audio.ended) tellAudio("paused"); });
audio.addEventListener("ended", () => tellAudio("ended", !replay && !!(tour as any)?.listen && !!nextOf()));
/**
 * Ask about this: hands a block, file or function to the page around the map, which answers questions about it. Shown
 * only when that page said it listens (ask=1).
 */
function askButton(key: string): HTMLButtonElement | null {
  const k = kindOf(key);
  if (!ASK || !["node", "file", "fn"].includes(k)) return null;
  const b = button("Ask about this", "btn small ask", () => {
    const fn = k === "fn" ? SITE.fns[key] : null;
    const file = fn ? SITE.files[fn.file] : SITE.files[key];
    // Code belongs to the block it was reached from: the nearest block on the way down to it.
    const block = k === "node" ? key.slice(5) : stack.toReversed().find((v) => kindOf(v.key) === "node")?.key.slice(5) ?? null;
    const about = { kind: k === "node" ? "block" : k === "fn" ? "function" : "file", key, title: titleOf(key), block, repo: repoOf(key), path: file?.path ?? null, function: fn?.name ?? null, lines: fn ? [fn.line, fn.end] : null };
    tell("ask", { about, link: lastHash, tour: tour ? { id: tour.t.id, step: tour.t.steps.indexOf(tour.step) + 1 } : null });
  }, "Ask the page around the map about this");
  b.dataset.testid = "fraktul-map-ask";
  return b;
}
if (HOST) window.addEventListener("message", (e) => {
  if (e.source !== window.parent || e.origin !== HOST) return;
  const m = e.data;
  if (!m || typeof m !== "object" || m.fraktul !== 1) return;
  const fail = (message: string) => tell("error", { for: m.type, message });
  // The host asked to see something: a Notes or Tours list the reader left open is modal and would cover it.
  if (m.type === "goto" || m.type === "tour") { if (toursDlg.open) toursDlg.close(); if (notesDlg.open && m.link === undefined) notesDlg.close(); }
  if (m.type === "goto") {
    if (typeof m.link === "string" && m.key === undefined) { asked = null; location.hash = m.link; }
    else if (typeof m.key !== "string" || m.link !== undefined) fail("goto takes one of key or link");
    else if (m.focus !== undefined && !(Array.isArray(m.focus) && m.focus.every((x: unknown) => typeof x === "string"))) fail("focus takes a list of boxes");
    else { asked = m.focus?.length ? { key: m.key, boxes: m.focus } : null; if (!reveal(m.key)) fail(`nothing on the map is ${m.key}`); }
  } else if (m.type === "tour") {
    const t = SITE.tours.find((x) => x.id === m.tour), n = m.step ?? 1;
    if (!t) fail(`no tour ${m.tour}`);
    else if (!Number.isInteger(n) || n < 1 || n > t.steps.length) fail(`tour ${t.id} has no step ${n}`);
    else startTour(t.id, t.steps[n - 1].id, m.play === true);
  } else if (m.type === "control") {
    // pause also holds back the move to the next stop, so nothing starts while the host keeps the map quiet.
    // A stop whose audio has ended is already paused: holding its move back is what the host hears as paused.
    if (m.action === "pause") { if (autoTimer) { cancelMove(); moveOwed = true; tellAudio("paused"); } audio.pause(); }
    if (m.action === "play" && (moveOwed || (audio.paused && !audio.ended && audio.src && (replay || (tour as any)?.listen)))) playAudio();
    if (m.action === "end") { if (replay) stopReplay(); else if (tour) endTour(); }
    // What the card's own buttons do.
    if (m.action === "next" && tour) { const n = nextOf(); if (n) go(n); else finishTour(); }
    if (m.action === "back" && tour) backInTour();
    if (m.action === "resume" && tour) showStep();
    if (m.action === "branch" && tour) { const b = tour.step.branches?.[m.branch]; if (b) go(b.to); else fail(`stop ${tour.step.id} has no branch ${m.branch}`); }
  } else if (m.type === "card") {
    // A recording's card stays: it has the player, and a host is told nothing of what is on it.
    cardAway = m.shown === false;
    homeCard(); if (!in3d) fit();
  }
});

// ───────────── keys, hash, theme, start ─────────────
document.addEventListener("keydown", (e) => {
  const t = e.target as HTMLElement;
  // A modal dialog (the tours, saving a recording) has the keys; the map behind it is out of reach.
  // The open phone menu too: its Escape closes it, and must not also climb a level.
  if (t.matches("input, textarea") || document.querySelector("dialog:modal") || barMenu.hasAttribute("data-menu-open")) return;
  if (e.key === "/") { e.preventDefault(); search.focus(); }
  // Up a level: Backspace or U. With the mouse locked in 3D, Esc belongs to the browser (it gives the mouse back),
  // so these are the keys that climb out of a level there.
  if (e.key === "Backspace" || ((e.key === "u" || e.key === "U") && !e.metaKey && !e.ctrlKey && !e.altKey)) { e.preventDefault(); back(); }
  if (e.key === "Escape") { if (!peek.hidden) hidePeek(); else if (selected) { selected = null; drawPanel(); markSelected(); } else back(); }
  if (e.key === "0" && !in3d) fit();
  // With Ctrl or Cmd, + and - are the browser's own page zoom.
  if ((e.key === "+" || e.key === "=") && !in3d && !e.metaKey && !e.ctrlKey && !e.altKey) zoomAt(1.25);
  if (e.key === "-" && !in3d && !e.metaKey && !e.ctrlKey && !e.altKey) zoomAt(0.8);
  if (e.key === "3") set3d(!in3d);
  if (e.key === "\\") setPanel(panel.hidden);
  if (e.key === " " && (tour || replay) && audio.src) { e.preventDefault(); toggleAudio(); }
  if (e.key === "ArrowRight" && tour) { const n = nextOf(); if (n) go(n); }
});
(document.getElementById("back") as HTMLElement).addEventListener("click", back);
// The logo goes to the project's home page when the model names one (fraktul.dev's map: the fraktul.dev home page),
// else to the top of the map.
const homeLink = document.getElementById("home") as HTMLAnchorElement;
if (EMBED) { homeLink.target = "_blank"; homeLink.rel = "noopener"; homeLink.title = "Open this fraktul in a new tab"; }
else if (SITE.meta.home) homeLink.href = webHref(SITE.meta.home);
else homeLink.addEventListener("click", (e) => { e.preventDefault(); endTour(); goTo(SITE.meta.root); });
function fromHash() {
  const [path, query = ""] = location.hash.slice(1).split("?");
  const [slug = "", box = ""] = path.split("/");
  const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
  const params = new URLSearchParams(query);
  // The Notes view, open over whatever the rest of the link shows. A link without notes= closes it: the address
  // says what is on screen, and a modal list left open would hide the place the link asked for.
  if (params.has("notes")) openNotes(params.get("notes")!, params.get("notes-repo") ?? "all");
  else if (notesDlg.open) notesDlg.close();
  const key = decode(slug).includes(":") ? decode(slug) : slug ? `node:${slug.replace(/-/g, "_")}` : "";
  const rid = box ? decode(box) : null;
  const to3d = params.get("view") === "3d";
  const requested = params.get("diagram");
  if (requested === "sequence" || requested === "flow") preferSequence = requested === "sequence";
  // A link that opens in 3D also says which camera; without one, the reader's own last choice stands.
  if (to3d) F3D.setBird(params.get("cam") === "bird");
  // A link to a stop on a tour: the tour takes the reader to its own level.
  const linked = SITE.tours.find((t) => t.id === params.get("tour"));
  const stop = linked?.steps[Math.max(1, Number(params.get("step")) || 1) - 1];
  // play=1 starts the stop in Listen mode. It is never written back into the address.
  const listen = params.get("play") === "1";
  if (linked && stop && (tour?.t !== linked || tour.step !== stop || (listen && !(tour as any).listen))) {
    want3d = to3d && !in3d;
    if (in3d && !to3d) set3d(false);
    stopReplay();
    tour = { t: linked, step: stop, trail: [], listen } as any;
    showStep();
    return;
  }
  const known = !!key && hasDiagram(key) && (kindOf(key) !== "node" || !!SITE.nodes[key.slice(5)]);
  const sequence = preferSequence && (!rid || SITE.diagrams[key]?.sequence?.actors.includes(rid));
  if (known && (view()?.key !== key || (!to3d && bothViews(SITE.diagrams[key]) && sequence !== sequenceShown))) {
    want3d = to3d && !in3d;
    if (in3d && !to3d) set3d(false);
    const path = stackTo(key);
    stack = path.map((k) => ({ key: k, expanded: [...(SITE.diagrams[k]?.expand ?? [])] }));
    selected = null;
    linkRid = rid;
    draw();
    return;
  }
  // A link to something without a level of its own (a block drawn only as a box, a file with no functions): its box.
  if (key && !known && !hasDiagram(key)) { want3d = to3d && !in3d; if (reveal(key)) return; }
  if (!stack.length) { want3d = to3d; goTo(SITE.meta.root); return; }
  if (known && rid !== selectedRid) { const b = rid ? current.boxes.get(visibleBox(rid)) : null; if (b) { selected = b.target ?? `box:${b.box}`; markSelected(b.rid); drawPanel(); } else if (!rid && selected) { selected = null; drawPanel(); markSelected(); } }
  if (to3d !== in3d) set3d(to3d);
}
window.addEventListener("hashchange", fromHash);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { mermaidReady = false; peekCache.clear(); showTheme(); if (stack.length) draw(true); });
new MutationObserver(() => { mermaidReady = false; peekCache.clear(); if (stack.length) draw(true); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-style"] });

// Theme: the system's by default; the reader's switch is kept for this session.
const themeBtn = document.getElementById("theme-btn") as HTMLButtonElement;
function showTheme() {
  const isDark = document.documentElement.dataset.theme === "dark" || (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
  (document.getElementById("theme-icon") as HTMLElement).textContent = isDark ? "☾" : "☀";
  themeBtn.title = isDark ? "Switch to light" : "Switch to dark";
  // The words beside the icon where the switch is a row of the phone menu; its name to a screen reader everywhere,
  // so that what is read out is what is shown.
  // In the bar the icon shows the theme that is on; on the menu row it goes with the words, which name the other one.
  themeBtn.dataset.label = isDark ? "Light theme  ☀" : "Dark theme  ☾";
  themeBtn.setAttribute("aria-label", isDark ? "Switch to light theme" : "Switch to dark theme");
}
themeBtn.addEventListener("click", () => {
  // Flip to the opposite of what is on screen, whether that came from a saved choice or the system.
  const isDark = document.documentElement.dataset.theme === "dark" || (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
  const next = isDark ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  const system = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  // Kept for this session only. Switching back to what the system says hands the choice back to the system.
  try { if (next === system) { sessionStorage.removeItem("fraktul-theme"); delete document.documentElement.dataset.theme; } else sessionStorage.setItem("fraktul-theme", next); } catch { /* private window */ }
  showTheme();
});
showTheme();
// The phone menu: style, theme and Notes, opened by the bar's last button. The browser closes it on Escape, on a
// tap outside it, and when Notes opens its dialog. A browser without popovers keeps the controls in the bar (the
// styles ask for :root[data-menu], set in index.html), so nothing is out of reach there.
const barMenu = document.getElementById("bar-menu") as HTMLElement, menuBtn = document.getElementById("menu-btn") as HTMLButtonElement;
// Set here and not as an attribute, since the menu's id is scoped by the build. The browser then opens and closes
// the menu from the button, without the tap that closes it opening it again.
menuBtn.popoverTargetElement = barMenu;
// Before the toggle and not after it: the event after it comes a moment later, and a key pressed in between would
// read the old state.
barMenu.addEventListener("beforetoggle", (e) => {
  const open = (e as ToggleEvent).newState === "open";
  if (open) barMenu.style.top = `${menuBtn.closest("header")!.getBoundingClientRect().bottom + 4}px`;
  menuBtn.setAttribute("aria-expanded", String(open));
  barMenu.toggleAttribute("data-menu-open", open);
});
// The settled state, in case a toggle that was announced did not happen.
barMenu.addEventListener("toggle", (e) => barMenu.toggleAttribute("data-menu-open", (e as ToggleEvent).newState === "open"));
// A tap outside the menu closes it, and the browser still gives that tap to what is under it. On the map that
// would select or open a box the reader only tapped to put the menu away, so that one click is dropped.
let closingTap = false;
// Every press sets the mark anew, and a click made with a key is never dropped, so a mark left by a drag that
// closed the menu cannot reach a later click.
document.addEventListener("pointerdown", (e) => { closingTap = barMenu.hasAttribute("data-menu-open") && !barMenu.contains(e.target as Node) && !menuBtn.contains(e.target as Node); }, true);
document.addEventListener("click", (e) => { if (closingTap && e.detail > 0 && canvas.contains(e.target as Node)) { e.stopPropagation(); e.preventDefault(); } closingTap = false; }, true);
// A narrow box has room for one word of hint. Wider than a phone, the controls are back in the bar: an open menu
// would be left floating with no button to close it.
const searchBox = document.getElementById("search") as HTMLInputElement, searchHint = searchBox.placeholder;
const forWidth = () => {
  searchBox.placeholder = narrowScreen.matches ? "Search" : searchHint;
  // Asked of the attribute the toggle keeps, not of `:popover-open`: a browser without popovers throws on that
  // selector, and a throw here would stop the page before the map is drawn.
  if (!narrowScreen.matches && barMenu.hasAttribute("data-menu-open")) barMenu.hidePopover();
  // Only as a menu is it a named group; in the wide bar its controls are plain items of the bar.
  if (narrowScreen.matches && document.documentElement.hasAttribute("data-menu")) { barMenu.setAttribute("role", "group"); barMenu.setAttribute("aria-label", "Menu"); }
  else { barMenu.removeAttribute("role"); barMenu.removeAttribute("aria-label"); }
};
narrowScreen.addEventListener("change", forWidth); forWidth();
const stylePick = document.getElementById("style-pick") as HTMLSelectElement;
stylePick.value = document.documentElement.dataset.style === "y2k" ? "y2k" : "flat";
stylePick.addEventListener("change", () => {
  document.documentElement.dataset.style = stylePick.value;
  try { localStorage.setItem("fraktul-style", stylePick.value); } catch { /* private window */ }
});

function start() {
  const brand = document.getElementById("brand-text") as HTMLElement;
  brand.textContent = EMBED ? `${SITE.meta.brand} ↗` : SITE.meta.brand;
  document.title = SITE.meta.title;
  // A page that carries Mermaid itself (a claude.ai Artifact, where nothing can be served beside it) draws at once.
  if (typeof mermaid !== "undefined") { fromHash(); return; }
  // Otherwise the page paints first, then loads fraktul's own copy of Mermaid from beside it (2.9 MB is too much to
  // hold the first paint for).
  // Meanwhile the breadcrumbs and the details panel already say where the link leads.
  try {
    const slug = location.hash.slice(1).split("?")[0].split("/")[0];
    let key = `node:${SITE.meta.root}`;
    try { const d = decodeURIComponent(slug); if (d.includes(":") ? hasDiagram(d) : !!SITE.nodes[slug.replace(/-/g, "_")] && hasDiagram(`node:${slug.replace(/-/g, "_")}`)) key = d.includes(":") ? d : `node:${slug.replace(/-/g, "_")}`; } catch { /* a malformed link opens the top */ }
    stack = stackTo(key).map((k) => ({ key: k, expanded: [] }));
    drawCrumbs();
    drawPanel();
  } catch { /* the map still draws once Mermaid is here */ }
  const s = document.createElement("script");
  s.src = MERMAID_URL;
  // Mermaid's file is written for browsers from 2023 on: it uses a regex look-behind, which Safari before 16.4 (and
  // so every browser on an iPhone or iPad before iOS 16.4) cannot read. Such a browser fetches the file, stops at
  // that syntax and still says it loaded. So the browser is asked whether it reads a look-behind; if it does and
  // Mermaid is still not there, what arrived was not Mermaid's file. The pattern is put together from two pieces so
  // that this script holds no look-behind of its own.
  const readsLookBehind = () => { try { new RegExp("(?" + "<=a)b"); return true; } catch { return false; } };
  const MISSING = "Mermaid did not load (vendor/mermaid.min.js is missing or is not Mermaid's file). Rebuild the map.";
  const TOO_OLD = "This browser is too old to draw the map. It needs Safari 16.4 or later (iOS 16.4 on an iPhone or iPad), or a current Chrome, Edge or Firefox on a computer or Android.";
  // Whichever way Mermaid failed to arrive, an old browser is told it is old: rebuilding would not help it.
  const without = () => { noMermaid = readsLookBehind() ? MISSING : TOO_OLD; canDraw(); };
  s.addEventListener("load", () => {
    if (typeof mermaid === "undefined") { without(); return; }
    stack = []; fromHash();
  });
  s.addEventListener("error", without);
  document.head.append(s);
}
const MERMAID_URL = "vendor/mermaid.min.js";
if (document.readyState !== "loading") start(); else document.addEventListener("DOMContentLoaded", start);
