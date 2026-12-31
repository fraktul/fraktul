# fraktul

Maps of software you can dive into. One model file holds your diagrams: your systems, how they interact, and as many
levels down as you want to document. Point a block at its repositories and it opens into the files, functions and
calls read from the code. fraktul checks the model against the code and builds a page where you click from the whole
system down to a line of source, follow tours, listen to narrated walkthroughs, and record your own. Publish it as a
site of its own, or inside a site you already have.

[![A fraktul of an online shop: a shopper, the storefront and the features behind it, each one a box you can open](https://fraktul.dev/img/shop-1280.webp)](https://fraktul.dev/fraktuls/shop/)

**[fraktul.dev](https://fraktul.dev)** · [Features](https://fraktul.dev/features) ·
[Docs](https://fraktul.dev/docs) · [The live fraktul](https://fraktul.dev/fraktuls/fraktul/) (fraktul, mapped with fraktul) ·
[The demo shop](https://fraktul.dev/fraktuls/shop/) (twenty services, mapped from code and traces)

## Why

Understanding a system is now the slow part of building software: taking over a project, teaching a design to a team,
learning someone else's service before building beside it, and keeping up with code that AI writes faster than anyone
reads it. Diagrams drawn by hand go stale, and reading the code shows every detail but not how the pieces fit.
fraktul keeps both in one place: you draw the diagrams to the depth you want, link them to the code where it helps,
and a check fails the build when the two stop agreeing.

## Install

```bash
npm install --save-dev fraktul
```

Node 24.21 or newer, and a project in git (fraktul reads only files git tracks). Narrated tours also need an Apple
silicon Mac with [uv](https://docs.astral.sh/uv/) and ffmpeg.

The map it builds opens in a browser from 2023 or later: Safari 16.4 (iOS 16.4 on an iPhone or iPad), or a current
Chrome, Edge or Firefox on a computer or Android. An older browser is told so in place of the diagram.

```bash
npx fraktul skill      # install the agent skill: then ask your AI assistant to "map this system with fraktul"
npx fraktul init       # or start by hand: a starter model at docs/arch/model.yaml, from your project's folders
npx fraktul check      # every file, function, diagram box and tour step it names must exist
npx fraktul dev        # the live fraktul at http://localhost:8080
npx fraktul build      # a static folder (fraktul-dist/) for any host, with fraktul.json, the map as data
npx fraktul query how does checkout pay   # find blocks, files, functions, notes and tours on the map
npx fraktul show checkout                 # everything the map knows about one of them
npx fraktul voice      # speak the tours (local; the first run sets up the voice engine)
npx fraktul traces http://jaeger:16686   # what OpenTelemetry traces saw, for the fraktul and the check
```

Every command takes the model's path; without one, fraktul looks for `./model.yaml`, then `./docs/arch/model.yaml`.
The full guide is at [fraktul.dev/docs](https://fraktul.dev/docs/getting-started).

The fraktul is a static folder. Mermaid, three.js and its fonts ship with fraktul and are served beside the page, so it
loads nothing from a CDN and nothing about your code leaves your machine (the one exception: the 3D view of
`fraktul artifact`'s single page loads three.js from a CDN). It can be a site of its own, a folder of an existing site,
or a view inside one of its pages: see [Publishing](https://fraktul.dev/docs/publishing#in-an-existing-site).

## Written by your AI assistant

The model is a text file with a check that says when it is wrong, so an AI coding assistant can write it. `fraktul
skill` (and `fraktul init`) install an agent skill into `.claude/skills` and `.agents/skills` that teaches the
assistant the levels, the conventions and the check loop. Then ask it to map the system. Details:
[Map it with AI](https://fraktul.dev/docs/ai). The skill's source is `skills/fraktul/SKILL.md`.

An assistant also reads the map: `fraktul query` and `fraktul show` print what the map knows (the trail down to a
block, its notes, its files and functions with their lines, the tours that visit it) before it opens the code. They
work from the model, or from a built map's `fraktul.json` with no repos at hand (`--from fraktul-dist`).

## Levels

One fraktul holds every altitude: the **system** from 30,000 feet, each **service**, each **feature**, then the files and
functions fraktul reads from the code. `kind: system | service | feature` says which level a block is.
[Levels](https://fraktul.dev/docs/levels).

## Traces

`fraktul traces <jaeger url | OTLP JSON file or folder>` boils OpenTelemetry traces down to `traces.json` beside the
model: services, the calls between them, error counts and latency (no payloads). Give each block `service: <name>`
and its panel shows the real traffic; `fraktul check` lists calls the traces show that no diagram draws, and
`--strict` fails on them. [Traces](https://fraktul.dev/docs/traces). `example/shop/` is the OpenTelemetry Demo mapped
this way: `npm run shop:setup && npm run shop:dev` shows it, `npm run shop:traces` runs the shop in Docker and reads
fresh traces, and `npx fraktul example shop` puts the fraktul into anyone's checkout of the demo
([example/shop/README.md](example/shop/README.md)).

## The model

```yaml
version: 1
title: Shop system map                # page title
brand: Shop system map                # top-left name
root: shop                            # the node the fraktul opens on
default_repo: main                    # anchors without a repo prefix
requirements: { files: [docs/requirements.md] }   # what the blocks and tour steps come from (optional, see below)
adrs_dir: docs/adr                    # NNNN-title.md files with a "- Status:" line (optional)
live_module: live.ts                  # facts read at build time (optional, see below)
voice: { voice: bf_emma, speed: 1, say_as: { SKU: "S K U" } }
expect: { tours: 3, depth: { checkout: 3, "*": 2 } }       # promises the check enforces (optional)
include: ["parts/*.yaml"]             # more files with nodes, tours, repos and coverage: one per repo or team (optional)

repos:
  main: { path: "." }                                       # source links from the checkout's git origin
  other: { path: "~/github/other", github: owner/other }    # skipped when not checked out (CI)
  billing: { path: "~/src/billing", remote: "https://gitlab.com/acme/billing", remote_private: true }
  local: { path: "~/notes", private: true, include: ["scripts/*.py"] }   # names only, never contents

coverage:                             # files the check expects the model to mention
  - repo: main
    include: ["src/**/*.ts"]
    exclude: ["**/*.test.ts"]

nodes:
  checkout:                           # the id is also the Mermaid box id: lowercase, digits, _
    title: Checkout
    kind: service                     # system · service · feature · component · module · data · person · repo · doc · step · manual · decision · start · end · input · output
    status: built                     # built · prototype · planned · proposed · external
    summary: One paragraph in plain words.
    live: [orders]                    # live fact blocks to show
    requirements: [REQ-1]             # the requirements it comes from; tour steps take them too
    anchors:
      files: [src/checkout/index.ts]
      functions: ["src/checkout/pay.ts#chargeCard"]
      data: [config/shipping-rates.json]
      docs: [src/checkout/README.md]
      adrs: ["0009"]
      repo: main                      # default repo for these paths; `other:path` names another
    notes:                            # what the code will not tell a reader: gotcha · decision · question · todo · scope
      - { kind: gotcha, text: The card is charged before the order is saved., anchors: ["src/checkout/pay.ts#chargeCard"] }
    diagram: |                        # plain Mermaid flowchart
      flowchart LR
        cart["Read the cart"] --> pay["Charge the card"] --> payments
```

### How diagrams chain

- A block opens inside its parent. Elsewhere, mark the handoff with `:::handoff`. The check warns about an
  unmarked repeat and `--strict` fails on it.
- Label the arrows above a flow or add `inputs` and `outputs` to name what comes in and goes out.
- Use `sequence` for requests and replies, alone or alongside a flow. See the [example](example/cheeseburger.yaml).
- **`block/inner`** in an edge points at a box inside another block: the inner box when that block is drawn expanded,
  the block itself otherwise.
- **`%% @link box anchor`** makes a plain box open a file, a function (`path#name`) or an ADR (`adr:0012`).
- **`%% @expand box`** draws that block's diagram inside this one as a subgraph: building a bigger diagram out of
  blocks.
- A node with anchors but no diagram gets a generated diagram of its files and functions. Every file shows its
  functions and who calls whom; every function shows callers, callees and source with clickable calls.
- Classes: `model`, `code`, `human`, `data`, `ext`. Planned blocks are drawn dashed.

Only git-tracked files are read, so ignored, licensed or local data never enters the page.

### Requirements

`requirements:` points at the files that hold them: ids and titles in Markdown (one long file or a folder; `id` is the
pattern of an id), or a YAML or JSON list of `{ id, title }`. Blocks and tour steps name the ids they come from.

```yaml
requirements:
  files: [docs/requirements.md, "docs/specs/**/*.md"]
  id: "REQ-\\d+"
  needed_on: { tours: ["*"], kinds: [feature] }   # every stop of these tours and block of these kinds must name one
  not_on_map: { REQ-12: A rule for how the team works. }
```

The check fails on an id that does not exist, and lists requirements nothing names and stops and blocks that name none
(`--strict` fails on both). `no_requirement: <why>` on a stop or a block says it has none on purpose. On the map, a
requirement opens every place that names it. [Requirements](https://fraktul.dev/docs/requirements).

### Source links

Local paths are only used while building. The page links every file, function and ADR to its source on the repo's
host instead, pinned to the commit that was read, so a deployed fraktul keeps pointing at the code it was built from.

- **Where the repo lives**: `remote:` (any clone or web URL), or `github: owner/repo` as shorthand. With neither,
  fraktul reads the checkout's `git remote get-url origin`. A repo with no remote simply has no links.
- **Hosts**: GitHub, GitLab, Bitbucket, Azure DevOps and Gitea/Forgejo (Codeberg), each in its own line-link format.
  A self-hosted server whose name does not say what it runs needs `remote_kind: gitlab` (or `github`, `bitbucket`,
  `azure`, `gitea`); the check fails on a stated remote it cannot link to.
- **Credentials**: a username, password or token in a URL (common in `origin`) is dropped and never printed.
- **Private repos**: `remote_private: true` marks the links with a lock, so readers without access know why the host
  asks them to sign in. This is separate from `private: true`, which keeps a repo's contents out of the page.
- A repo that is not checked out links to its default branch, since there is no commit to pin to.

### Big files

A file with more than 20 functions is drawn as named groups (its own section headings when it has them, the call flow
when it does not), with one line between two groups and no lines to helpers used all over the file. Open a group to
see its functions. Details: [Diagrams](https://fraktul.dev/docs/diagrams#big-files-stay-readable).

### Links

The address always says where you are, so any view can be shared:
`#check` (a level), `#check/refs` (a box on it), `#fraktul?tour=how-it-works&step=2` (a tour stop),
`#check?view=3d` (3D, from the ground), `#check?view=3d&cam=bird` (3D, from above). The flat map is the default.
`#?tour=how-it-works&step=2&play=1` starts the stop with its narration playing, and `#?notes=gotcha` lists the map's
gotchas. Embedded in another page with `?embed&host=<that page's origin>`, the map tells the page where the reader
is and takes `goto`, `tour` and `control` messages from it ([Add to your site](https://fraktul.dev/docs/add-to-a-site#talking-to-an-embedded-map)).

### The 3D view

**3D** (or the <kbd>3</kbd> key) shows the level on screen as a place you can walk through: the same boxes and arrows,
with folded chains straightened out. You start on the ground with every block in view; **Bird's eye** (<kbd>B</kbd>)
starts from above instead. Drag to look, <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> to move,
<kbd>Q</kbd>/<kbd>E</kbd> down and up, click a block to go inside, <kbd>Esc</kbd> to come back out. Shape follows what
a block is (towers, data disks, people, clouds), height follows lines of code, the legend lets you turn planned dashes off, and each
block's details come from a hash of its id, so it keeps its silhouette when the code changes. three.js ships with
fraktul and loads the first time 3D is switched on. The design is in `docs/3d-view.md`.

### Tours, narration and recordings

```yaml
tours:
  - id: one-order
    title: Follow one order
    summary: One line for the tour list.
    voice: { voice: am_michael }      # optional, per tour
    steps:
      - id: o-pay                     # needed when something jumps here, or the step has say:
        view: checkout                # whose diagram is shown
        expand: [payments]            # optional
        focus: [cart, pay]            # highlighted boxes
        title: Checkout takes the money
        text: Short text on the tour card.
        say: >-                       # narration: say more than the card shows
          Paying is two steps. [[cart]] Checkout reads the cart to get the total,
          [[pay]] then asks payments to charge the card.
        next: o-ship                  # default: the next step
        branches: [{ label: "The card is declined", to: o-declined }]   # step id or tour:<id>
```

- `[[box, other]]` in `say:` moves the highlight at that point of the narration. The check validates every cue.
- `fraktul voice` speaks each step with Kokoro (82M) on Apple silicon through mlx-audio, one sentence at a time, so
  captions and cues are timed exactly. Audio goes to `<model dir>/.fraktul/voice/`, one MP3 per step, and only steps
  whose narration changed are spoken again. Commit that folder, except its sentence cache (`.fraktul/voice/cache/` in
  `.gitignore`), and give narrated steps an `id`, so adding a step doesn't rename the files after it. Numbers like
  77427 are read digit by digit; `say_as` fixes other words. Voices: `af_heart`, `am_michael`, `bf_emma`, `am_fenrir`
  and the rest of Kokoro's list.
- In the fraktul, **Listen** plays a tour: captions follow, the highlight moves with the cues, and the tour moves on by
  itself (pausing at branches).
- **Record a walkthrough** (Tours → Record) captures your microphone and every view you open, box you hover and box
  you click. Save downloads one file; `fraktul import-recording <file>` puts it in `<model dir>/recordings/` (commit
  it), and the next build lists it under the tours.

### Live facts

`live_module` is a TypeScript file next to the model whose default export returns named blocks; a node shows them with
`live: [name]`. The ADR list is built in (`live: [adrs]`).

```ts
export default function (ctx) {          // ctx: { project, modelDir, repoRoot(repo), adrs }
  return { run: { title: "Latest run", bar: [{ label: "passed", value: 631, tone: "good" }], rows: [["Passed", 631]], source: "results/v8.json" } };
}
```

Blocks can carry `rows`, `bar` (tones good, warn, bad, neutral), `list` (items with `key` open things), `groups`,
`text`, `source`, and `fold` to fold a long list.

## Design system

Two styles share one token structure (`src/pages/css/tokens.css`), each in light and dark:
**flat**, the default (a quiet modern UI: flat neutral surfaces, one blue accent, Inter), and **y2k**, opt-in (a
liquid-chrome nav, wide Michroma titles, a holographic foil logo, brushed-metal diagram boxes, modern glass controls). Components read only tokens. Rules:
body text sits on a flat surface; gradients are for bars, buttons, the logo and the tour strip; every text colour meets
WCAG AA. The reference page is internal: `npm run site:dev`, then /design (also on pull request previews; production leaves it out).

## Logo

Dive, golden: a frame with a smaller frame and a solid square tucked into its corner, sized by the golden
ratio, in a pastel iridescent foil (`--mark-shape` and `--foil` in tokens.css).

## fraktul.dev

`npm run site:dev` serves the home page, the features page, the documentation (`content/docs/*.md`), the design system
and the fraktul of fraktul itself; `npm run site:build` writes `site-dist/`. The site's screenshots of the fraktul and its social card
are committed (`npm run site:shots -- <url of a running build>`, `npm run site:images`). Every branch deploys a preview and `main` deploys production on
Cloudflare: see [DEPLOYMENT.md](DEPLOYMENT.md). Tags `v*.*.*` publish to npm: see [RELEASING.md](RELEASING.md).

## Develop

fraktul is TypeScript run by Node's own type stripping; the npm package is a JavaScript build of it
(`npm run package`), because Node does not strip types inside `node_modules`.

```bash
npm ci
npm test            # parser, code reader, grouping, init, the example model, and a broken model the check must catch
npm run dev         # the fraktul of fraktul itself (example/model.yaml)
npm run site:dev    # fraktul.dev
npm run package     # the npm package, in package/
```

Bascik's agent skills are in `.claude/skills` and `.agents/skills` (see `AGENTS.md`).

## License

MIT
