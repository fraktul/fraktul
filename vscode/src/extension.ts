// fraktul in VS Code: the map in a panel, tied to the code both ways. Click a box that stands for code, or step through a
// tour, and the code opens beside it; from a file, "Show This on the Map" goes to where it fits. The map is the same page
// `fraktul build` makes; the panel only talks with it (media/host.html).
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import * as vscode from "vscode";
import { CodeMap, isModel, titleOf, type Place } from "./map.js";
import { MapServer } from "./server.js";

const OLDEST = [24, 21];
const NOT_IN = "**/{node_modules,.git,dist,site-dist,.out,worktrees}/**";
const setting = <T>(name: string) => vscode.workspace.getConfiguration("fraktul").get<T>(name)!;

export function activate(context: vscode.ExtensionContext): void {
  const log = vscode.window.createOutputChannel("fraktul");
  const server = new MapServer(join(context.extensionPath, "media", "host.html"));
  const marked = vscode.window.createTextEditorDecorationType({ isWholeLine: true, backgroundColor: new vscode.ThemeColor("editor.rangeHighlightBackground"), overviewRulerColor: new vscode.ThemeColor("editorOverviewRuler.rangeHighlightForeground") });
  let panel: vscode.WebviewPanel | null = null;
  let model = "";
  let map: CodeMap | null = null;
  let ready = false;
  let waiting: object | null = null; // asked for before the map was drawn
  let last = ""; // what the map last opened code for, so the same thing isn't opened twice
  let quiet = 0; // until when the map's moves are answers to ours, and open nothing
  let building: Promise<boolean> | null = null, again = false;
  context.subscriptions.push(log, marked, { dispose: () => server.stop() });

  const send = (msg: object) => { if (panel && ready) void panel.webview.postMessage({ fraktul: 1, ...msg }); else waiting = msg; };

  // --- Which map

  async function models(): Promise<{ path: string; title: string }[]> {
    const found = await vscode.workspace.findFiles("**/*.{yaml,yml}", NOT_IN, 5000);
    const out: { path: string; title: string }[] = [];
    await Promise.all(found.map(async (uri) => {
      try {
        if ((await vscode.workspace.fs.stat(uri)).size > 5_000_000) return;
        const text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString("utf8");
        if (isModel(text)) out.push({ path: uri.fsPath, title: titleOf(text) || basename(uri.fsPath) });
      } catch { /* gone meanwhile */ }
    }));
    return out.sort((a, b) => (a.path < b.path ? -1 : 1));
  }
  async function choose(ask: boolean): Promise<string | null> {
    const kept = context.workspaceState.get<string>("model");
    if (!ask && kept && existsSync(kept)) return kept;
    const all = await models();
    if (!all.length) {
      void vscode.window.showInformationMessage("There is no fraktul map in this workspace. A map is a YAML file with root:, repos: and nodes: (docs: fraktul.dev/docs).");
      return null;
    }
    const one = all.length === 1 && !ask ? all[0] : (await vscode.window.showQuickPick(all.map((m) => ({ label: m.title, description: vscode.workspace.asRelativePath(m.path), m })), { placeHolder: "Which map?" }))?.m;
    // Only a real choice is remembered. With one map there was none, and another branch may bring a second.
    if (one) await context.workspaceState.update("model", all.length > 1 ? one.path : undefined);
    return one?.path ?? null;
  }

  // --- Building it

  const versionOf = (node: string, env: NodeJS.ProcessEnv): Promise<number[] | null> => new Promise((done) => execFile(node, ["-p", "process.versions.node"], { env, timeout: 10_000 }, (e, out) => done(e ? null : out.trim().split(".").map(Number))));
  /** Node to run fraktul with: the one that is set, on the PATH, in the usual places, or the one inside VS Code. */
  async function findNode(): Promise<{ node: string; env: NodeJS.ProcessEnv }> {
    const own = setting<string>("nodePath"), plain = { ...process.env };
    delete plain.ELECTRON_RUN_AS_NODE; delete plain.NODE_OPTIONS;
    const inside = { ...plain, ELECTRON_RUN_AS_NODE: "1" };
    const tries: [string, NodeJS.ProcessEnv][] = own ? [[own.replace(/^~(?=\/)/, homedir()), plain]] : [["node", plain], ["/opt/homebrew/bin/node", plain], ["/usr/local/bin/node", plain], [process.execPath, inside]];
    const seen: string[] = [];
    for (const [node, env] of tries) {
      const v = await versionOf(node, env);
      if (v && (v[0] > OLDEST[0] || (v[0] === OLDEST[0] && v[1] >= OLDEST[1]))) return { node, env };
      if (v) seen.push(`${node === process.execPath ? "VS Code's own" : node} is ${v.join(".")}`);
    }
    throw new Error(`fraktul needs Node ${OLDEST.join(".")} or later${seen.length ? ` (${seen.join("; ")})` : ""}. Install it, or set fraktul.nodePath.`);
  }
  async function buildOnce(): Promise<boolean> {
    const cli = join(context.extensionPath, "fraktul", "node_modules", "fraktul", "bin", "fraktul.js"), file = model;
    const out = join(context.globalStorageUri.fsPath, createHash("sha1").update(file).digest("hex").slice(0, 12));
    try {
      const { node, env } = await findNode();
      log.appendLine(`Building ${file}`);
      const tail: string[] = [];
      const code = await new Promise<number | null>((done, fail) => {
        const p = spawn(node, [cli, "build", file, "--out", out], { cwd: dirname(file), env });
        for (const s of [p.stdout, p.stderr]) s.on("data", (d: Buffer) => { log.append(d.toString()); tail.push(d.toString()); });
        p.on("error", fail);
        p.on("close", done);
      });
      if (code !== 0) throw new Error(tail.join("").trim().split("\n").filter((l) => /✗|error|broken|cannot|not /i.test(l)).at(0)?.trim() || `the build ended with ${code}`);
      if (file !== model) return false; // another map was chosen meanwhile
      map = new CodeMap(JSON.parse(readFileSync(join(out, "fraktul.json"), "utf8")));
      server.folder = out;
      return true;
    } catch (e) {
      log.appendLine(String((e as Error).message));
      void vscode.window.showErrorMessage(`The map could not be built: ${(e as Error).message}`, "Show the log").then((x) => { if (x) log.show(); });
      return false;
    }
  }
  /** One build at a time; a change during a build gets one more after it. */
  async function build(): Promise<boolean> {
    if (building) { again = true; return building; }
    building = (async () => {
      let ok: boolean;
      do { again = false; ok = await buildOnce(); } while (again);
      return ok;
    })();
    try { return await building; } finally { building = null; }
  }

  // --- The panel

  let shown = "";
  const theme = () => ([vscode.ColorThemeKind.Dark, vscode.ColorThemeKind.HighContrast].includes(vscode.window.activeColorTheme.kind) ? "dark" : "light");
  async function open(ask = false): Promise<boolean> {
    if (panel && !ask) { panel.reveal(undefined, true); return true; }
    const chosen = await choose(ask);
    if (!chosen) return false;
    const other = chosen !== model;
    model = chosen;
    if (panel && !other) { panel.reveal(undefined, true); return true; }
    const ok = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "fraktul: drawing the map" }, () => build());
    if (!ok || !map) return false;
    last = "";
    if (panel) { panel.title = map.data.title; ready = false; void panel.webview.postMessage({ fraktul: 1, type: "reload", top: true }); return true; }
    // Asked through VS Code, so it also works when the project is on another computer.
    const page = vscode.Uri.parse(await server.start()), outside = await vscode.env.asExternalUri(page);
    const src = `${outside.toString(true)}${outside.query ? "&" : "?"}theme=${(shown = theme())}`, origin = `${outside.scheme}://${outside.authority}`;
    const nonce = createHash("sha256").update(src + Math.random()).digest("base64url");
    panel = vscode.window.createWebviewPanel("fraktul", map.data.title, { viewColumn: vscode.window.activeTextEditor ? vscode.ViewColumn.Beside : vscode.ViewColumn.Two, preserveFocus: true }, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] });
    panel.iconPath = vscode.Uri.file(join(context.extensionPath, "media", "icon.png"));
    panel.webview.html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${origin}; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<style nonce="${nonce}">html,body{margin:0;padding:0;height:100%;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}</style></head>
<body><iframe id="f" title="The map" allow="autoplay" src="${src.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"></iframe>
<script nonce="${nonce}">const vs=acquireVsCodeApi(),f=document.getElementById("f"),o=${JSON.stringify(origin)};
addEventListener("message",(e)=>{if(e.source===f.contentWindow){if(e.origin===o)vs.postMessage(e.data)}else f.contentWindow.postMessage(e.data,o)})</script></body></html>`;
    panel.webview.onDidReceiveMessage(heard);
    panel.onDidDispose(() => { panel = null; ready = false; waiting = null; last = ""; for (const e of vscode.window.visibleTextEditors) e.setDecorations(marked, []); });
    return true;
  }

  type Heard = { fraktul?: number; type?: string; href?: string; message?: string; view?: { key: string }; selected?: { key: string } | null; tour?: { id: string; stepId: string } | null };
  function heard(m: Heard): void {
    if (m?.fraktul !== 1) return;
    if (m.type === "ready") { ready = true; if (waiting) { const w = waiting; waiting = null; send(w); } }
    else if (m.type === "external" && /^https?:\/\//.test(m.href ?? "")) void vscode.env.openExternal(vscode.Uri.parse(m.href!));
    else if (m.type === "error") vscode.window.setStatusBarMessage(`fraktul: ${m.message}`, 5000);
    else if (m.type === "location" && map && setting<boolean>("openCode")) {
      const key = m.selected?.key ?? m.view?.key ?? "", code = map.placeOf(key);
      const now = code ? key : m.tour ? `${m.tour.id}/${m.tour.stepId}` : key;
      if (now === last) return;
      last = now;
      if (Date.now() < quiet) return;
      const place = code ?? (m.tour ? map.placeOfStep(m.tour.id, m.tour.stepId) : null);
      if (place) void openCode(place);
    }
  }
  async function openCode(p: Place): Promise<void> {
    if (!existsSync(p.path)) { vscode.window.setStatusBarMessage(`fraktul: ${p.path} is not on this computer`, 5000); return; }
    const doc = await vscode.workspace.openTextDocument(p.path), top = Math.min(p.line - 1, doc.lineCount - 1), end = Math.min((p.end ?? p.line) - 1, doc.lineCount - 1);
    // Beside the map, in the group the code was in already.
    const mine = panel?.viewColumn, other = vscode.window.visibleTextEditors.find((e) => e.viewColumn && e.viewColumn !== mine)?.viewColumn;
    const column = other ?? (mine === vscode.ViewColumn.One ? vscode.ViewColumn.Two : vscode.ViewColumn.One);
    const at = new vscode.Position(top, 0);
    const editor = await vscode.window.showTextDocument(doc, { viewColumn: column, preserveFocus: true, preview: true, selection: new vscode.Range(at, at) });
    editor.revealRange(new vscode.Range(top, 0, end, 0), p.end ? vscode.TextEditorRevealType.InCenterIfOutsideViewport : vscode.TextEditorRevealType.AtTop);
    for (const e of vscode.window.visibleTextEditors) e.setDecorations(marked, e === editor && p.end ? [new vscode.Range(top, 0, end, 0)] : []);
  }

  // --- From the code to the map

  function goTo(editor: vscode.TextEditor, say: boolean): void {
    const key = map?.keyAt(editor.document.uri.fsPath, editor.selection.active.line + 1);
    if (!key) { if (say) vscode.window.setStatusBarMessage(`fraktul: ${basename(editor.document.uri.fsPath)} is not on this map`, 5000); return; }
    if (key === last) return;
    quiet = Date.now() + 1500;
    send({ type: "goto", key });
  }
  async function showHere(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return void open();
    if (await open()) goTo(editor, true);
  }

  let soon: NodeJS.Timeout | undefined;
  const refresh = () => { clearTimeout(soon); soon = setTimeout(async () => { if (panel && (await build())) { ready = false; void panel?.webview.postMessage({ fraktul: 1, type: "reload" }); } }, 600); };
  context.subscriptions.push(
    vscode.commands.registerCommand("fraktul.open", () => open()),
    vscode.commands.registerCommand("fraktul.chooseMap", () => open(true)),
    vscode.commands.registerCommand("fraktul.showHere", showHere),
    vscode.commands.registerCommand("fraktul.rebuild", () => (panel ? refresh() : open())),
    vscode.workspace.onDidSaveTextDocument((d) => { if (panel && (d.uri.fsPath === model || (/\.ya?ml$/.test(d.uri.fsPath) && d.uri.fsPath.startsWith(dirname(model))) || map?.has(d.uri.fsPath))) refresh(); }),
    vscode.window.onDidChangeActiveTextEditor((e) => { if (e && panel && setting<boolean>("followEditor") && e.document.uri.scheme === "file") goTo(e, false); }),
    vscode.window.onDidChangeActiveColorTheme(() => { if (!panel || theme() === shown) return; shown = theme(); ready = false; void panel?.webview.postMessage({ fraktul: 1, type: "theme", theme: theme() }); }),
    { dispose: () => clearTimeout(soon) },
  );
}
export function deactivate(): void { /* the server stops with the subscriptions */ }
