// Reads a Mermaid flowchart once, at build time, into a template the browser can re-assemble with different ids.
//
// The explorer's Mermaid conventions (plain Mermaid otherwise):
//   - A child block can open or expand in place. A block from another level marks a handoff.
//   - `block/inner` in an edge points at a box inside another block: the inner box when that block is expanded here,
//     the block itself when it is collapsed.
//   - `%% @link <box> <anchor>` makes a plain box open a file, a function (`path#name`) or an ADR (`adr:0012`).
//   - `%% @expand <box>` shows that block expanded when the diagram opens.
// `click` and `linkStyle` lines are dropped: the explorer wires clicks itself, and index-based link styles break when
// diagrams are combined.

import type { Model } from "./model.ts";

export type Token = { id: string; inner?: string; shape: string; cls: string };
export type Line = { number?: number; t: string; tok: Token[]; bare?: string; kind?: "class" | "style" };
export type Parsed = {
  header: string;
  direction: string;
  lines: Line[];
  ids: string[];
  links: Record<string, string>;
  expand: string[];
  refs: { block: string; inner: string }[];
};

export const MARK = (i: number) => `\u0001${i}\u0002`;

/**
 * Starts the small second line of a box (a file's name under a function, a count under a group). Mermaid draws
 * labels as plain SVG text, so the build writes this invisible character at the head of the line and the page gives
 * every line from there on the small style (decorate in fraktul-map.ts).
 */
export const SMALL = "\u2063";

/**
 * Text made safe to sit inside a quoted Mermaid label. A file name or a comment in a mapped repo is written by
 * whoever contributes to that repo, and Mermaid reads more than quotes specially: `%%` starts a comment, and
 * `%%{init: …}%%` anywhere in the text, even inside a label, sets Mermaid's configuration (colours, fonts,
 * layout). A label that starts and ends with a backtick is read as Markdown, links included. A line break would
 * start a new statement. Each is written as an entity or a space. The invisible character that marks a box's small
 * line (SMALL) is fraktul's to write, so one in the text is dropped.
 */
export const labelText = (s: string) =>
  s.replace(/[\r\n]+/g, " ").replace(/\u2063/g, "").replace(/["<>%`]/g, (c) => ({ '"': "#quot;", "<": "#lt;", ">": "#gt;", "%": "#37;", "`": "#96;" })[c]!);
const KEYWORDS = new Set(["end", "subgraph", "direction", "classDef", "class", "style", "linkStyle", "click", "flowchart", "graph", "TD", "TB", "LR", "RL", "BT"]);
/**
 * Mermaid keywords a box must not be named: Mermaid fails to draw the diagram, and a reference to the box without a
 * shape reads here as the keyword (`fraktul check` says so).
 */
export const RESERVED_IDS: ReadonlySet<string> = new Set(["end", "subgraph", "direction", "classDef", "class", "style", "linkStyle", "click", "flowchart", "graph"]);
const OPEN: Record<string, string> = { "[": "]", "(": ")", "{": "}" };

function skipQuoted(s: string, i: number): number {
  const q = s[i];
  let j = i + 1;
  while (j < s.length && s[j] !== q) j++;
  return Math.min(j + 1, s.length);
}

/** End (exclusive) of a node shape that starts at s[i]: [..], (..), {..}, [(..)], ((..)), >..], with quotes skipped. */
function skipShape(s: string, i: number): number {
  if (s[i] === ">") {
    let j = i + 1;
    while (j < s.length && s[j] !== "]") j = s[j] === '"' ? skipQuoted(s, j) : j + 1;
    return Math.min(j + 1, s.length);
  }
  const stack: string[] = [];
  let j = i;
  while (j < s.length) {
    const c = s[j];
    if (c === '"') { j = skipQuoted(s, j); continue; }
    if (OPEN[c]) stack.push(OPEN[c]);
    else if (c === stack[stack.length - 1]) { stack.pop(); if (!stack.length) return j + 1; }
    j++;
  }
  return s.length;
}

const LABELLED_ARROW = /^(?:--|-\.|==)(?!\s*[-=.>])(.+?)(?:-->|---|-\.->|\.->|==>|===|--x|--o)/;

/** One statement line → template + tokens. */
export function parseStatement(src: string): Line {
  const tok: Token[] = [];
  let out = "";
  let i = 0;
  const s = src;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c) || c === "&" || c === ";") { out += c; i++; continue; }
    if (c === '"') { const j = skipQuoted(s, i); out += s.slice(i, j); i = j; continue; }
    if (c === "|") { let j = s.indexOf("|", i + 1); j = j < 0 ? s.length : j + 1; out += s.slice(i, j); i = j; continue; }
    if (/[-=.<~]/.test(c)) {
      let j = i;
      while (j < s.length && /[-=.<>~ox]/.test(s[j]) && !(/[ox]/.test(s[j]) && (s[j - 1] === ">" || /\w/.test(s[j + 1] ?? "")))) j++;
      const run = s.slice(i, j);
      // A labelled edge written as `A -- text --> B`: copy the label with its closing arrow.
      if (/^(--|-\.|==)$/.test(run)) {
        const arrow = s.slice(i).match(LABELLED_ARROW);
        if (arrow) {
          out += arrow[0];
          i += arrow[0].length;
          continue;
        }
      }
      out += run || c;
      i = j > i ? j : i + 1;
      continue;
    }
    const m = s.slice(i).match(/^([A-Za-z0-9_]+)(?:\/([A-Za-z0-9_]+))?/);
    if (m) {
      let j = i + m[0].length;
      let shape = "", cls = "";
      if (s.startsWith("@{", j)) { const k = skipShape(s, j + 1); shape = s.slice(j, k); j = k; }
      else if (j < s.length && /[[({>]/.test(s[j])) { const k = skipShape(s, j); shape = s.slice(j, k); j = k; }
      const cm = s.slice(j).match(/^:::[A-Za-z0-9_-]+/);
      if (cm) { cls = cm[0]; j += cm[0].length; }
      if (KEYWORDS.has(m[1]) && !m[2] && !shape) { out += m[0] + cls; i = j; continue; }
      tok.push({ id: m[1], ...(m[2] ? { inner: m[2] } : {}), shape, cls });
      out += MARK(tok.length - 1);
      i = j;
      continue;
    }
    out += c;
    i++;
  }
  const line: Line = { t: out, tok };
  if (tok.length === 1 && out.trim() === MARK(0)) line.bare = tok[0].id;
  return line;
}

export function parseFlowchart(text: string): Parsed {
  const raw = text.replace(/\r/g, "").split("\n");
  let header = "flowchart TD";
  const lines: Line[] = [];
  const links: Record<string, string> = {};
  const expand: string[] = [];
  let seenHeader = false;
  for (const [index, r] of raw.entries()) {
    const s = r.trim();
    if (!s) continue;
    const d = s.match(/^%%\s*@(link|expand)\s+(\S+)(?:\s+(\S+))?/);
    if (d) {
      if (d[1] === "link" && d[3]) links[d[2]] = d[3];
      if (d[1] === "expand") expand.push(d[2]);
      continue;
    }
    if (s.startsWith("%%")) continue;
    if (!seenHeader && /^(flowchart|graph)\b/.test(s)) { header = s; seenHeader = true; continue; }
    if (/^(click|linkStyle)\b/.test(s)) continue;
    if (/^classDef\b/.test(s) || /^direction\b/.test(s) || s === "end") { lines.push({ t: s, tok: [] }); continue; }
    let m = s.match(/^class\s+([\w,/ ]+?)\s+([\w-]+)\s*;?$/);
    if (m) {
      const ids = m[1].split(",").map((x) => x.trim()).filter(Boolean);
      lines.push({ t: `class ${ids.map((_, i) => MARK(i)).join(",")} ${m[2]}`, tok: ids.map((id) => ({ id, shape: "", cls: "" })), kind: "class" });
      continue;
    }
    m = s.match(/^style\s+(\w+)\s+(.*)$/);
    if (m) { lines.push({ t: `style ${MARK(0)} ${m[2]}`, tok: [{ id: m[1], shape: "", cls: "" }], kind: "style" }); continue; }
    m = s.match(/^subgraph\s+(.*)$/);
    if (m) {
      const st = parseStatement(m[1]);
      lines.push({ number: index + 1, t: `subgraph ${st.t}`, tok: st.tok });
      continue;
    }
    lines.push({ ...parseStatement(s), number: index + 1 });
  }
  const ids = new Set<string>();
  const refs: { block: string; inner: string }[] = [];
  for (const l of lines) for (const t of l.tok) {
    ids.add(t.id);
    if (t.inner) refs.push({ block: t.id, inner: t.inner });
  }
  const direction = header.split(/\s+/)[1] ?? "TD";
  return { header, direction, lines, ids: [...ids], links, expand, refs };
}

/** Plain text back from a parsed diagram (ids unchanged, `a/b` written as `a`): used by tests and the no-JS fallback. */
export function plain(p: Parsed): string {
  return [p.header, ...p.lines.map((l) => l.t.replace(/\u0001(\d+)\u0002/g, (_, i) => { const k = l.tok[Number(i)]; return k.id + k.shape + k.cls; }))].join("\n");
}

/** Keep the label with its arrow, including chains and groups such as a & b -->|order| c & d. */
export function arrows(p: Parsed) {
  const out: { from: string; to: string; label: string }[] = [];
  for (const line of p.lines) {
    if (line.kind || line.tok.length < 2 || /^subgraph\b/.test(line.t)) continue;
    const parts = line.t.split(/\u0001(\d+)\u0002/);
    let group: string[] = [], prev: string[] = [], label = "";
    for (let i = 1; i < parts.length; i += 2) {
      const between = parts[i - 1].trim();
      if (i > 1 && between !== "&") {
        prev = /[-=.]{2}/.test(between) ? group : [];
        group = [];
        const text = between.match(/\|(.+)\|$/)?.[1] ?? between.match(LABELLED_ARROW)?.[1] ?? "";
        label = text.trim().replace(/^"(.*)"$/, "$1");
      }
      const to = line.tok[Number(parts[i])].id;
      group.push(to);
      for (const from of prev) out.push({ from, to, label });
    }
  }
  return out;
}

export function names(value?: string | string[]) {
  return (Array.isArray(value) ? value : [value]).flatMap((v) => typeof v === "string" && v.trim() ? [v.trim()] : []);
}

/** The same breadth-first order as the crumbs. An explicitly named handoff never claims a block. */
export function levels(model: Model, root = model.root) {
  const sequences = new Map<string, Sequence>();
  const charts = new Map<string, Parsed>();
  const edges = new Map<string, ReturnType<typeof arrows>>();
  const marked = new Map<string, Set<string>>();
  const parent = new Map<string, string | null>([[root, null]]);
  const ports = new Map<string, { inputs: Set<string>; outputs: Set<string> }>();
  for (const [id, n] of Object.entries(model.nodes)) {
    ports.set(id, { inputs: new Set(), outputs: new Set() });
    if (n.sequence !== undefined) sequences.set(id, parseSequence(n.sequence));
    if (!n.diagram && !sequences.has(id)) continue;
    const p = parseFlowchart(n.diagram || "");
    // A flow owns its children. Without one, the local participants take its place.
    if (!n.diagram) p.ids = sequences.get(id)!.actors.filter(a => !a.edge).map(a => a.id);
    charts.set(id, p);
    edges.set(id, arrows(p));
    const explicit = new Set<string>();
    for (const l of p.lines) for (const t of l.tok) if (t.cls === ":::handoff" || (l.kind === "class" && l.t.endsWith(" handoff"))) explicit.add(t.id);
    marked.set(id, explicit);
  }
  const queue = [root];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i], p = charts.get(id);
    if (!p) continue;
    for (const b of p.ids) {
      if (!ports.has(b) || parent.has(b) || Object.hasOwn(p.links, b) || marked.get(id)!.has(b)) continue;
      parent.set(b, id);
      queue.push(b);
    }
    for (const { from, to, label } of edges.get(id)!) {
      if (!label || from === to) continue;
      if (parent.get(to) === id) ports.get(to)!.inputs.add(label);
      if (parent.get(from) === id) ports.get(from)!.outputs.add(label);
    }
  }
  for (const [id, io] of ports) {
    for (const side of ["inputs", "outputs"] as const) for (const name of names(model.nodes[id][side])) io[side].add(name);
  }
  const outside = (id: string, box: string) => id !== box && ports.has(box) && !Object.hasOwn(charts.get(id)!.links, box) && parent.get(box) !== id;
  const linked = new Set<string>();
  for (const [id, seq] of sequences) {
    const locals = new Set<string>();
    for (const a of seq.actors) {
      if (a.edge) continue;
      if (parent.get(a.id) === id) locals.add(a.id);
      else seq.errors.push({ line: a.line, fix: `Use a block inside ${id} or mark the outside participant with %% @edge ${a.id}.` });
    }
    for (const m of seq.messages) {
      const b = m.inside;
      if (!b) continue;
      const fail = (fix: string) => seq.errors.push({ line: m.marker ?? m.line, fix });
      if (!locals.has(m.to) || (b !== m.to && parent.get(b) !== m.to) || !charts.has(b)) {
        fail(`Give ${b} a level and link only the local receiver ${m.to} or one of its own steps with %% @inside.`);
        continue;
      }
      if (!m.result) { fail(`End this exchange with ${m.to}-->>${m.from}: Result.`); continue; }
      if (linked.has(b)) { fail(`More than one request opens ${b}. Give each exchange its own block.`); continue; }
      linked.add(b);
      const child = sequences.get(b);
      if (child) {
        const first = child.messages[0], last = child.messages.at(-1);
        const inside = new Set(child.actors.filter(a => !a.edge && parent.get(a.id) === b).map(a => a.id));
        if (!child.actors.some(a => a.id === m.from && a.edge) ||
            !first || first.reply || first.from !== m.from || first.label !== m.label ||
            !last?.reply || last.to !== m.from || last.from !== first.to || last.label !== m.result ||
            !inside.has(first.to)) {
          fail(`In ${b}, mark %% @edge ${m.from}, start with ${m.from}->>local: ${m.label} and finish with local-->>${m.from}: ${m.result}.`);
        }
        for (const actor of child.actors) if (actor.edge && actor.id !== m.from)
          child.errors.push({ line: actor.line, fix: `Keep only the caller ${m.from} at the edge of ${b}.` });
        for (const middle of child.messages.slice(1, -1)) {
          if (!inside.has(middle.from) || !inside.has(middle.to))
            child.errors.push({ line: middle.line, fix: `Between request and reply use only participants inside ${b}.` });
        }
      }
      if (!seq.errors.length && !child?.errors.length) {
        ports.get(b)!.inputs.add(m.label);
        ports.get(b)!.outputs.add(m.result);
      }
    }
  }
  return { charts, edges, parent, ports, marked, outside, sequences };
}

type Message = { from: string; to: string; label: string; line: number; reply: boolean; inside?: string; marker?: number; result?: string };
export type Sequence = {
  source: string;
  actors: { id: string; line: number; edge: boolean }[];
  messages: Message[];
  errors: { line: number; fix: string }[];
};

// Only declarations and labelled exchanges go to Mermaid. Resolve comments before rendering,
// since inserting one call can renumber every later message in the SVG.
export function parseSequence(text: string): Sequence {
  const seq: Sequence = { source: "", actors: [], messages: [], errors: [] };
  const error = (line: number, fix: string) => seq.errors.push({ line, fix });
  const source: string[] = [], calls: Message[] = [];
  const actors = new Map<string, number>(), edges = new Map<string, number>();
  let pending: { id: string; line: number } | undefined;
  for (const [i, raw] of (typeof text === "string" ? text : "").split("\n").entries()) {
    const s = raw.trim().replace(/[ \t]+/g, " "), line = i + 1;
    if (!s || /^%%(?!\s*[@{])/.test(s)) continue;
    if (!source.length) {
      if (s !== "sequenceDiagram") error(line, "Start with sequenceDiagram on a line of its own.");
      source.push("sequenceDiagram");
      continue;
    }
    const message = s.match(/^(\w+)\s*(--?>>)\s*(\w+)\s*:\s*(.+)$/);
    if (pending && (!message || message[2] !== "->>")) {
      error(pending.line, "Put just one %% @inside block immediately before a request such as cart->>shop: Buy.");
      pending = undefined;
    }
    const mark = s.match(/^%%\s*@(edge|inside)\s+(\w+)$/);
    if (mark) {
      if (mark[1] === "edge") edges.set(mark[2], line);
      else pending = { id: mark[2], line };
      continue;
    }
    const actor = s.match(/^participant\s+(\w+)(?:\s+as\s+(.+))?$/);
    if (/[;<>]/.test(actor?.[2] ?? message?.[4] ?? "") || s.includes("%%") || s.includes("\r")) {
      error(line, "Use plain labels and one statement per line. Mark an edge with %% @edge id or a request with %% @inside block.");
    } else if (actor) {
      const id = actor[1];
      if (actors.has(id) || seq.messages.length) error(line, "Declare each participant once before the messages.");
      actors.set(id, line);
      source.push(s);
    } else if (message) {
      const [, from, arrow, to, label] = message;
      for (const id of [from, to]) if (!actors.has(id)) error(line, `Declare participant ${id} above the messages or use a declared id.`);
      const m: Message = { from, to, label, line, reply: arrow === "-->>" };
      if (m.reply) {
        const call = calls.at(-1);
        if (!call || call.from !== to || call.to !== from)
          error(line, call ? `Reply to the last request with ${call.to}-->>${call.from}: Result.` : `Write ${to}->>${from}: Request before this reply.`);
        else { call.result = label; calls.pop(); }
      } else {
        if (pending) { m.inside = pending.id; m.marker = pending.line; }
        calls.push(m);
      }
      seq.messages.push(m);
      source.push(`${from}${arrow}${to}: ${label}`);
    } else error(line, "Write participant id, a request such as cart->>shop: Buy or a reply such as shop-->>cart: Receipt.");
    pending = undefined;
  }
  if (pending) error(pending.line, "Add the request after %% @inside or remove the link.");
  if (!seq.messages.length) error(1, "Write sequenceDiagram, declare participants and add a message such as cart->>shop: Buy.");
  for (const [id, line] of edges) if (!actors.has(id)) error(line, `Add participant ${id} or remove %% @edge ${id}.`);
  for (const [id, line] of actors) seq.actors.push({ id, line, edge: edges.has(id) });
  // Mermaid treats a literal # as a comment, even in the middle of a message.
  seq.source = source.join("\n").replaceAll("#", "#35;");
  return seq;
}
