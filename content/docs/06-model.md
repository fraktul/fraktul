---
title: The model file
summary: Every field of model.yaml, with an example of each part.
section: Concepts
---
The model is one YAML file in the project it describes, usually `docs/arch/model.yaml`. Paths in it are relative to
the project root: the git checkout that holds the model, or `project_root` if you set it.

## A complete example

```yaml
version: 1
title: Shop system map              # the page title
brand: Shop                         # the name in the top bar (default: title)
root: shop                          # the block the fraktul opens on
default_repo: main                  # anchors that name no repo use this one
adrs_dir: docs/adr                  # decision records (optional)
live_module: live.ts                # facts read at build time (optional)
voice: { voice: bf_emma, speed: 1, say_as: { SKU: "S K U" } }
expect: { tours: 1, depth: { "*": 1 } }

repos:
  main: { path: ".", github: you/shop }
  billing: { path: "~/github/billing", remote: "https://gitlab.com/you/billing" }

coverage:
  - repo: main
    include: ["src/**/*.ts"]
    exclude: ["**/*.test.ts"]

nodes:
  shop:
    title: Shop
    kind: system
    summary: Customers browse, pay and get their order.
    diagram: |
      flowchart LR
        web["Web app"] --> api --> invoices

  api:
    title: API
    kind: component
    status: built
    summary: Takes orders and payments.
    anchors:
      files: [src/api/orders.ts]
      functions: ["src/api/payments.ts#charge"]

  invoices:
    title: Invoices
    kind: component
    status: planned
    summary: Turns finished orders into invoices.
    anchors:
      repo: billing
      files: [src/invoice.ts]

tours:
  - id: one-order
    title: Follow one order
    summary: From the cart to the invoice.
    steps:
      - view: shop
        focus: [web, api]
        title: The customer checks out
        text: The web app sends the cart to the API.
```

## Top-level fields

| Field | Required | What it does |
|---|---|---|
| `version` | yes | Always `1`. |
| `root` | yes | Id of the block the fraktul opens on. |
| `repos` | yes | Where the code lives. See [Repos](#repos). |
| `nodes` | yes | The blocks. See [Blocks](#blocks). |
| `title` | no | Page title. Default: `System map`. |
| `brand` | no | Name in the top bar. Default: the title. |
| `home` | no | Address the brand leads to, for a fraktul that is part of a bigger site (`home: /docs`). Default: the top of the fraktul. |
| `project_root` | no | Project root, relative to the model file. Default: the git checkout that holds the model. |
| `default_repo` | no | Repo for anchors that name none. Default: the repo whose `path` is `"."`, else `main`. |
| `adrs_dir` | no | Folder of decision records. See [Live facts](/docs/live-facts). |
| `requirements` | no | Where the requirements are written, and which blocks and steps must name one. See [Requirements](/docs/requirements). |
| `live_module` | no | A TypeScript file, relative to the model, that returns live facts. |
| `traces` | no | The summary `fraktul traces` wrote, relative to the model. Default: `traces.json` beside the model, when there is one. See [Traces](/docs/traces). |
| `voice` | no | Narration settings. See [Tours and narration](/docs/tours). |
| `expect` | no | Promises the check enforces. See [Expectations](#expectations). |
| `coverage` | no | Files the check expects the model to mention. See [Coverage](#coverage). |
| `tours` | no | Guided paths through the fraktul, each with an optional `section` heading. See [Tours and narration](/docs/tours). |
| `include` | no | More model files to read, such as one per repo. See [Several files](#several-files). |

## Several files

A big map is easier to write in parts: one file per repo or per team, so several people (or several AI assistants)
can each work on their own file at the same time. List them in the main model:

```yaml
include: ["parts/*.yaml"]
```

`parts/billing.yaml` then holds only the parts that are its own:

```yaml
repos:
  billing: { path: "~/github/billing" }
nodes:
  billing_api:
    title: Billing API
    anchors: { repo: billing, files: [src/api.ts] }
tours:
  - id: billing-one-invoice
    title: One invoice
    summary: From a finished order to the invoice.
    steps: [{ view: billing_api, title: The order arrives, text: ... }]
```

- Patterns are relative to the main model's folder and use the [coverage](#coverage) glob syntax. They must name files
  below that folder: no `/` or `~` at the start, no `..`. Only `.yaml` and `.yml` files are read, in path order.
- An included file may hold `nodes`, `tours`, `repos` and `coverage`, nothing else, and cannot include more files.
  Blocks and repos are added by key; tours and coverage are added after the main file's, file by file.
- A block, tour or repo defined in two files is an error, and the first definition is kept. Give each part's ids a
  prefix (`billing_api`, `billing-one-invoice`) and they cannot collide.
- A file that does not parse, a key that does not belong, a pattern without a wildcard that names no file, or an
  entry that is only half written (a block with nothing under it, a tour with no `steps` list yet, `tours` written as a
  mapping) is reported by `fraktul check` and fails it. A half-written entry is left out until it is whole. Nothing else stops on it: `fraktul dev` keeps drawing the rest, and redraws
  when you save the file, because it watches the model's folder. A wildcard that matches no file yet is fine.
- The check names the file in front of every error about a block or tour from an included file
  (`parts/billing.yaml: node billing_api: file src/api.ts is not in the repo`), and counts the included files.

## Repos

A system often spans several repos. Each entry gives a repo a short key that anchors use as a prefix:
`billing:src/invoice.ts`.

```yaml
repos:
  main: { path: ".", github: you/shop }
  billing: { path: "~/github/billing", remote: "https://gitlab.com/you/billing" }
  infra: { path: "~/src/infra", remote: "https://git.example.com/ops/infra", remote_kind: gitlab, remote_private: true }
  notes: { path: "~/notes", private: true, include: ["scripts/*.py"] }
```

| Field | What it does |
|---|---|
| `path` | Where the checkout is. Relative to the project root, or starting with `~/`. It can be a folder inside a bigger checkout: see [A folder of a monorepo](#a-folder-of-a-monorepo). |
| `title` | Display name. Default: the key. |
| `github` | Shorthand for `remote: https://github.com/<owner/repo>`. |
| `remote` | The repo's clone or web URL, on any host. Default: the checkout's `origin`. |
| `remote_kind` | `github`, `gitlab`, `bitbucket`, `azure` or `gitea`, for a self-hosted server whose name doesn't say. |
| `remote_private` | Marks source links with a lock, so readers know the host will ask them to sign in. |
| `private` | Show file names only, never their contents. |
| `include` | Globs that limit which files fraktul reads, written as in [Coverage](#coverage). A folder that is not a git repo is read only through them. |

In a map of several repos, the details panel names the repo of every block, file and function, and search results
say it too. A block is in the repo all its files, functions, data and docs share; else the one its `anchors.repo`
names; else the repo of the nearest block above it.

A repo that isn't checked out (on CI, say) is skipped and named in the check's output. Set
`FRAKTUL_REPO_<KEY>=/some/path` to point a repo somewhere else for one run, for example `FRAKTUL_REPO_BILLING`.

### A folder of a monorepo

A repo's `path` can be a folder inside a bigger git checkout, at any depth:

```yaml
repos:
  api: { path: "../mono/apps/api" }
  web: { path: "../mono/apps/web" }
```

Anchors are then relative to that folder (`api:src/orders.ts` is `apps/api/src/orders.ts`), and fraktul reads only
the files git tracks below it. Source links add the folder back, since the host names files from the top of the repo.
That needs the folder checked out when the map is built: a repo that isn't links without the folder. Decision records
link through the default repo when they are in its checkout, in its folder or not (`docs/adr` at the top of the
monorepo, say).

### Source links

Every file, function and decision record in the fraktul links to its source on the repo's host, pinned to the commit that
was read, so a deployed fraktul keeps pointing at the code it was built from. GitHub, GitLab, Bitbucket, Azure DevOps and
Gitea or Forgejo (including Codeberg) are supported. A username, password or token in a remote URL is dropped and
never printed. A repo with no remote has no source links. A repo that isn't checked out links to its default branch.

## Blocks

```yaml
nodes:
  api:
    title: API
    kind: component
    status: built
    summary: One paragraph in plain words.
    live: [run]
    anchors:
      repo: main
      files: [src/api/orders.ts]
      functions: ["src/api/orders.ts#createOrder"]
      data: [schema/orders.sql]
      docs: [docs/api.md]
      adrs: ["0004"]
    diagram: |
      flowchart LR
        validate --> charge --> store
```

| Field | What it does |
|---|---|
| `title` | Required. Shown on the box when the box has no label, and in the panel. |
| `kind` | The level: `system`, `service` or `feature` (see [Levels](/docs/levels)). Or what the box stands for: `component`, `module`, `data`, `person`, `repo`, `doc`, `step`, `start`, `end`, `input`, `output`, `decision`, `manual`. `district` is an older word for `system`. The check rejects anything else. |
| `status` | `built`, `prototype`, `planned`, `proposed` or `external`. Planned blocks have dashed outlines by default. |
| `inputs`, `outputs` | A name or list of names to add to those on the arrows above. See [Making a cheeseburger](/docs/diagrams#making-a-cheeseburger). |
| `summary` | One paragraph, shown in the panel and the hover peek. |
| `sequence` | A Mermaid `sequenceDiagram`, alone or alongside a flow. See [Sequences](/docs/diagrams#sequences). |
| `diagram` | A Mermaid flowchart. See [Diagrams that chain](/docs/diagrams). |
| `anchors` | The code behind the block (below). |
| `service` | The block's name in traces (OpenTelemetry's `service.name`), or a list of names. See [Traces](/docs/traces). |
| `live` | Names of live fact blocks to show in the panel. See [Live facts](/docs/live-facts). |
| `requirements` | Ids of the requirements the block comes from, or `no_requirement` with the reason it has none. See [Requirements](/docs/requirements). |
| `notes` | What the code will not tell a reader: gotchas, decisions, open questions. See [Notes](#notes). |

The id is also the box's id in every diagram, so it must be lowercase letters, digits and underscores, starting with
a letter: `billing_api`, not `billing-api`. No box in a diagram may be named a Mermaid keyword (`graph`, `end`,
`subgraph`, `style`, `class`, `classDef`, `click`, `linkStyle`, `direction`, `flowchart`): Mermaid draws nothing, so
`fraktul check` fails on one.

### Anchors

| Field | Holds |
|---|---|
| `files` | Source files. Each one becomes a level of its own. |
| `functions` | `path#name`. Must name a function the code reader finds in that file. |
| `data` | Data files, schemas, fixtures. |
| `docs` | Documentation files. |
| `adrs` | Decision record numbers, as strings: `"0004"`. |
| `repo` | Default repo for this block's paths. |

Any path can name another repo with a prefix: `billing:src/invoice.ts`.

fraktul reads functions, imports and calls from TypeScript and JavaScript (`.ts`, `.mts`, `.js`, `.mjs`) and Python
(`.py`). Other files are anchored and checked like any file, and the panel shows their first lines.

### Notes

A note is something a reader needs that the code does not say: a trap, why something is the way it is, a question
nobody has answered yet. It sits on the block it is about, and can point at the code it means.

```yaml
nodes:
  api:
    title: API
    notes:
      - kind: gotcha
        text: The card is charged before the order row is written, so a crash in between leaves a charge with no order.
        anchors: ["src/api/orders.ts#createOrder"]
      - id: keep-the-cart
        kind: question
        text: Should a declined card keep the cart?
```

| Field | What it does |
|---|---|
| `kind` | Required. `gotcha` (a trap the code will not warn you about), `decision` (why it is this way), `question` (open, nobody has decided), `todo` (known work), `scope` (what it does not do, on purpose). |
| `text` | Required. A sentence or two. |
| `anchors` | Files and functions the note is about, written like a block's `files` and `functions` (`path`, `repo:path`, `path#name`). The block's `anchors.repo` is the default repo. |
| `id` | Optional, letters, digits, `-` and `_`. Default: `<block id>-<n>`, by its place in the block. Give one when other tools refer to the note. |

The panel shows a block's notes under its summary, gotchas first. Search finds notes by their text. The **Notes**
button in the top bar (shown when the map has notes) lists every note in the map under the block it is on, with a
filter for each kind, a count, and a text box whose words may be anywhere in the note, its block or its repo; a row
opens its block. In a map of several repos a menu shows one repo's notes. A link can open that list:
`#?notes=gotcha` (or `notes=all`), and `&notes-repo=<repo>` picks the repo; an unknown kind, or a repo with no notes,
shows them all. While it is open the address says so, and
going to an address without `notes=` closes it.

The check fails on an unknown kind, a note with no text, a note id used twice, and an anchor that no longer exists,
like any other anchor. A file a note names counts as mentioned for [coverage](#coverage).

## Coverage

```yaml
coverage:
  - repo: main
    include: ["src/**/*.ts"]
    exclude: ["**/*.test.ts"]
```

The check lists every matching file the model doesn't mention yet. With `--strict` it fails until they are all
placed, so new modules can't stay off the fraktul unnoticed.

Patterns are paths from the repo's top folder. This is fraktul's own small glob syntax, not `.gitignore`'s:

| Pattern | Matches |
|---|---|
| `*` | Any name, or part of one, inside one folder: `src/*.ts` is `src/a.ts`, not `src/x/a.ts` |
| `?` | One character other than `/` |
| `**/` | Any number of folders, or none: `src/**/*.ts` is `src/a.ts` and `src/x/y/a.ts` |
| `**` elsewhere | Anything, across folders: `src/chat/**` is `src/chat/a.ts` and `src/chat/x/a.css` |
| `/` at the end | Every file below that folder: `src/chat/` is the same as `src/chat/**` |
| `/` at the start | Nothing: paths already start at the top folder, so `/src/**` is `src/**` |

A pattern without a `/` is a name in the top folder only: `*.md` is `README.md`, not `docs/a.md`. Write `**/*.md`
for any depth. There are no `[...]` classes: a bracket is just a bracket.

A file counts when it matches an `include` and no `exclude`. In a git repo, only files git tracks count. A folder
that is not a git repo is read only through its repo's `include`: fraktul lists the folders or files those patterns
start with (`scripts` for `scripts/*.py`) and nothing else, so a pattern like `**/*.py` there reads nothing.

An `include` that matches no file covers nothing, so the check names it (`Coverage patterns that match no file`), and
`--strict` fails on it like on an unmentioned file. A typo or a folder that moved can't make the check pass by
looking at nothing.

When a repo that is on this machine has no file fraktul can read at all, the check names the repo once, with the
reason, instead of each pattern (`Repos with no file to read`, for example `repo notes: not a git repo, and it has
no include`). `--strict` fails on that too.

## Expectations

```yaml
expect:
  tours: 2
  depth: { api: 3, "*": 2 }
```

`expect` is a promise the check holds you to. `tours` is the least number of tours. `depth` is how many levels each
block in the root diagram must drill down through model diagrams (`"*"` for the ones not named). A block with code
anchors and no diagram counts as one level.
