---
name: fraktul
description: Map a software system with fraktul - write or update the model file (docs/arch/model.yaml) that fraktul turns into a clickable map from the whole system down to the source. Use when asked to map, diagram or document an architecture or codebase; to explain how a system, service or feature works; to prepare a handover, onboarding or knowledge-transfer walkthrough; to write or narrate a tour; when `fraktul check` fails or lists unmapped files, undrawn calls or unmapped services; when code was added, moved or renamed and the fraktul must follow; or when adding OpenTelemetry traces to the fraktul.
license: MIT
metadata:
  author: Rinsesoft
  homepage: https://fraktul.dev
---

# Mapping a system with fraktul

fraktul draws a map of a software system that people click through, from the whole system down to a line of source.
You write the top of it: one YAML file of blocks, each with a summary and a plain Mermaid diagram. fraktul reads
everything below (files, functions, who calls whom, source) from the code, and `fraktul check` fails when the file
names something that is not there. Your job is the part code cannot say: what the parts are, why they exist, and
how they connect.

Docs: https://fraktul.dev/docs. Every field: https://fraktul.dev/docs/model.

## The loop

Run fraktul with `npx fraktul <command>` (it is a dev dependency; `npm install --save-dev fraktul` if it is missing).

1. `npx fraktul init` when there is no model yet. It writes `docs/arch/model.yaml` from the project's folders: a
   starting point that already passes the check. Without a path, every command uses `./model.yaml`, then
   `./docs/arch/model.yaml`.
2. **Read before you write.** Read the README, the entry points, the routes, the deploy files (compose, Helm,
   Terraform), and the main modules. Find what a newcomer needs first: who uses the system, what it is for, the
   three to seven big parts, and the path one request takes.
3. Write the levels, top down (below). Replace every `TODO` the starter left.
4. `npx fraktul check`. Fix every broken reference it names. Repeat until it prints `All references resolve.`
5. `npx fraktul check --strict` lists files the model does not mention. Mention the ones that matter (add them to
   a block's `anchors.files`); narrow `coverage:` for the ones that do not (generated code, tests, vendored files).
   Coverage globs are paths from the repo's top folder: `dir/**` (or `dir/`) is every file below `dir`, `dir/*.ts`
   only the ones directly in it, and `*.md` only the top folder (write `**/*.md` for any depth). `--strict` also fails
   on an `include` that matches no file: fix the pattern, or remove it if the folder is gone.
6. Write at least one tour (below): the path a newcomer should walk first.
7. Tell the person to run `npx fraktul dev` and open http://localhost:8080. Do not start a long-running server
   yourself unless asked.

Never invent a file, function or decision record. An anchor must be a real, git-tracked path: fraktul reads only
files git tracks, so `git add` a new file before checking.

## The levels

A fraktul has as many levels as the system needs. Name each block's level with `kind`:

| Level | `kind` | What it is | What its diagram shows |
|---|---|---|---|
| System | `system` | The whole thing, from 30,000 feet. The root. A company with several systems has one per system under a root. | People, the services (or big parts), outside systems, data stores |
| Service | `service` | Something deployed and running: an API, a worker, a web app | Its features or main parts, and what it talks to |
| Feature | `feature` | Something the product does: "checkout", "search", "password reset". Often crosses services. | The steps of the feature, in order, as a flow |
| Code | (none) | Files and functions | Nothing to draw: fraktul generates these levels from `anchors` |

Other kinds say what a box stands for: `component`, `module`, `data`, `person`, `repo`, `doc`, `step`,
`manual`, `decision`, `start`, `end`, `input`, `output`.

Always set `kind`. It decides how a block is drawn: a service is a hexagon (a server rack in 3D), a feature a rounded
box (a puzzle piece), `data` the stored data shape (`bow-rect`), a `person` a figure, each in its colour. Write a block's box by its id alone or
as a plain `id["Title"]` box and let the kind draw it; write a Mermaid shape or a `:::class` only to say something the
kind does not.

Rules that make a fraktul readable:

- **Five to nine boxes per diagram.** More than that, group some into a block and give it its own diagram.
- **One sentence a non-engineer understands** in every `summary`. Say what the part is for, not how it is built.
  "Takes the customer's card and asks the bank for the money", not "Wraps the Stripe SDK".
- **Draw only the steps inside this block.** Give each block one parent. The shortest path from the root wins,
  in diagram order. Label the parent arrows to name inputs and outputs. Add `inputs` or `outputs` (one name or a
  list) for missing names. Named flows get start and end shapes. See https://fraktul.dev/docs/diagrams.
- **Draw the flow, not the folder tree.** Arrows mean "calls", "sends", "reads from". Label an arrow when the
  label says something ("order placed", "over gRPC").
- **Stop the hand-written levels where the code can take over.** A block with `anchors.files` and no `diagram`
  gets generated file and function levels. Do not draw functions by hand.
- A small monolith needs two levels (system, then features). A platform of services needs three or four.

## Sequences

Use `sequence: |` for who calls whom, repeated calls and replies. Use `diagram: |` for steps, decisions
and alternate endings. A block can carry both. A trace summary loses order, so never infer a sequence from it.
Start with `sequenceDiagram`. Declare each local `participant id as Label` or mark an outside role with
`%% @edge id`. Without a flow the local participants define the children. Write `a->>b: Request` and
`b-->>a: Result`. Put `%% @inside block` just above a request to open the receiver or one of its steps.
Keep the caller at the two ends of an inner sequence. Run the check. See https://fraktul.dev/docs/diagrams#sequences.

## The model file

```yaml
version: 1
title: Shop system map
root: shop                       # the node the fraktul opens on
repos:
  main: { path: "." }            # more repos: other: { path: "../other", github: owner/other }
coverage:                        # files `check --strict` expects the model to mention
  - repo: main
    include: ["src/**/*.ts"]
    exclude: ["**/*.test.ts"]

nodes:
  shop:                          # id: lowercase letters, digits, _  (it is also the Mermaid box id)
    title: Shop
    kind: system
    summary: Customers browse products, pay, and get their order delivered.
    diagram: |
      flowchart LR
        customer["A customer"]:::human --> web
        web --> checkout --> payments
        checkout --> orders_db[("Orders")]:::data
        payments --> bank["The bank"]:::ext
  checkout:
    title: Checkout
    kind: service
    status: built                # built | prototype | planned | proposed | external
    service: checkoutservice     # its name in traces (OpenTelemetry service.name), if any
    summary: Turns a cart into a paid order.
    diagram: |
      flowchart LR
        cart["Read the cart"] --> price["Work out the total"] --> pay["Ask payments for the money"] --> save["Save the order"]
        %% @link price src/checkout/pricing.ts#total
        %% @link save src/checkout/orders.ts
    anchors:
      files: [src/checkout/index.ts, src/checkout/pricing.ts]
      functions: ["src/checkout/pricing.ts#total"]
      adrs: ["0007"]             # needs adrs_dir: docs/adr at the top of the file
```

Diagram conventions (plain Mermaid otherwise):

- Use a child block's id to open it. Elsewhere the same id marks a handoff. Remove it and label the arrow above,
  or use `id:::handoff` to keep an exact connection. Readers can leave via the panel.
- Use `kind: step` for a step (double sides if it opens), `manual` for work by hand, `decision` for a diamond,
  `doc` for a document, `data` for a store or queue, `start` and `end` for terminators and `input` and `output` for
  slanted boxes. The legend names the shapes and lets readers hide planned dashes in both views.
- `%% @link <box> <path>` or `<path>#<function>` or `adr:0007`: a plain box opens that code or decision.
- `%% @expand <box>`: draw that block's own diagram inside this one.
- `block/inner` in an arrow: point at a box inside another block.
- Classes: `:::human` (a person), `:::data` (a store), `:::ext` (outside the system), `:::model` (an AI model),
  `:::code`. Planned blocks are drawn dashed by their `status`.
- Paths are relative to the project root (the git checkout holding the model). Another repo: `other:path/file.ts`.

### Notes: what the code will not tell a reader

Add `notes:` to a block for what someone new would trip over or ask about. A note is worth writing only when reading
the code would not tell you: a gotcha is something the code will not warn you about.

```yaml
    notes:
      - kind: gotcha        # a trap: "the card is charged before the order row is written"
        text: The card is charged before the order row is written.
        anchors: ["src/api/orders.ts#createOrder"]   # the code it is about (files or functions)
      - kind: decision      # why it is this way, when the reason is not in the code
        text: Prices are kept in cents because the bank rounds differently.
      - kind: question      # open: nobody has decided yet. Say who could.
        text: Should a declined card keep the cart?
```

- `todo` is known work; `scope` is what the block does not do, on purpose.
- One fact per note, in a sentence or two. Do not repeat the summary or describe what the code plainly does.
- Never invent a decision or a reason. If you do not know why, write a `question`.

### Requirements: where a block or a step comes from

When the project has written requirements, or the map is of something not built yet, point the model at them and name
them on the map:

```yaml
requirements:
  files: [docs/requirements.md]        # Markdown (ids at the start of headings, list items or rows), or a YAML list
  id: "REQ-\\d+"                       # the pattern of an id
  needed_on: { tours: ["*"] }          # every stop of these tours must name one; kinds: [feature] for blocks
  not_on_map: { REQ-12: Why it has no place on the map. }
```

Then `requirements: [REQ-1]` on a block or a tour step. `fraktul check` lists requirements nothing names and steps
that name none. Do not make the list empty by naming a requirement the step does not show: a gap is what the person
wants to see. Report it. Write `not_on_map` or `no_requirement: <reason>` only for a reason you were given.

### A map written in parts

When several agents (or people) map a system together, for example one per repo, give each its own file and list
them in the main model with `include: ["parts/*.yaml"]`. An included file holds only `nodes`, `tours`, `repos` and
`coverage`; the main file keeps the root, the title and the rest.

- One file per repo or per team: `parts/billing.yaml`. Write only in your own file.
- Prefix every id with the part's name (`billing_api`, `billing-one-invoice`): a block, tour or repo defined in two
  files fails the check, and prefixed ids cannot collide.
- The root diagram in the main file draws each part's top block by its id, so the parts are connected.
- `fraktul check` names the file in front of every error about a block or tour in it.

## Tours

A tour is how a person learns the system without you in the room. Write the one a new teammate needs first.

```yaml
tours:
  - id: place-an-order
    title: Follow one order
    summary: From the customer's click to the money arriving.
    steps:
      - id: order-starts           # names the step's audio file; letters, digits, - and _
        view: shop                 # whose diagram is on screen (a node with a diagram)
        focus: [web, checkout]     # boxes in that diagram to light up
        title: It starts in the browser
        text: The web app sends the cart to checkout.
        say: >-                    # optional narration; say more than the card shows
          Everything starts in the browser. [[web]] The web app holds the cart,
          [[checkout]] and hands it to checkout when the customer pays.
```

- For something not built yet, write a tour as a whole journey: `for:` and `goal:` on the tour, `screen:` on a step
  (the exact words the person sees: a text, or `{ title, text, choices }`), and `ends: <how it ends>` on the last step
  of the main path and of every side path. Side paths go after the main path and are reached by `branches`. The map
  draws the whole journey as one diagram. Give every step an `id`.
- Many tours (one set per repo or audience): give each a `section: <heading>`, such as `Start here`, so the Tours
  dialog groups them.
- Five to nine steps. One idea per step. `text` is one or two sentences; `say` can be four or five.
- Start at the top level, go down into the part that matters, come back up.
- `[[box]]` in `say` moves the highlight at that word. Every cue and every `focus` must be a box in that step's
  `view`; the check fails otherwise.
- Write for someone who does not know the code. Explain a term the first time it appears.
- Give every step with `say:` an `id` (`fraktul check` lists the ones without): its audio file is named after it, and a
  step named by position is renamed when a step is added before it.
- `npx fraktul voice` speaks `say:` with a local neural voice (Apple silicon only). Do not run it unless asked. When it
  has run, commit `.fraktul/voice/` (only changed steps' MP3s change; `.fraktul/voice/cache/` stays in `.gitignore`).

## Keeping the fraktul true

A fraktul is only worth having while it is right. When you change code in a project that has a model:

- **Same change, same pull request.** Moved or renamed a file or function the model names: fix the anchor. Added a
  module: add it to a block, or add a block. Changed how two parts talk: redraw the arrow.
- Run `npx fraktul check` before you finish. A failing check is a real bug in the fraktul, never something to silence.
- If a tour step's box is gone, rewrite the step, do not delete the tour.
- Do not paste numbers into summaries (counts, versions, dates): they go stale. Use `live:` facts for those
  (https://fraktul.dev/docs/live-facts).

## What the running system says (OpenTelemetry)

Code shows what a service contains. Traces show which services really talk to each other.

```bash
npx fraktul traces http://localhost:16686            # a Jaeger address
npx fraktul traces ./otel-export/                    # OTLP JSON from the Collector's file exporter
npx fraktul traces ./otel-export/ --mermaid          # print the observed service graph as a first diagram
```

It writes `traces.json` beside the model: service names, calls between them, error counts and latency. No
payloads and no attribute values. Commit it.

- Give each service block `service: <name>` with the exact name from the traces.
- `fraktul check` then lists calls the traces show that no diagram draws, and services nobody mapped. Draw the
  missing arrows or map the services; `--strict` fails until you do.
- A database or queue shows up under its system name (`postgresql`, `kafka`, `redis`); map it with `service:` too.
- "Unseen" arrows (drawn, never traced) are worth a second look, but a short capture misses rare calls.

## Reading a map

When the project already has a map, read it before you read code. To answer "how does X work", "where is Y" or
"why", start with:

```bash
npx fraktul query how does checkout pay     # best matches: blocks, files, functions, notes, tours
npx fraktul show checkout                    # one of them in full: trail, summary, notes, files, tour stops, diagram
npx fraktul show src/pay.ts#charge           # a function: path and lines on disk, callers, callees, notes, source
```

Then open the files it names and check them: the map is a guide, the code is the truth. When they differ, say so,
and fix the map in the same change. `--json` gives the same as one JSON object; `--from <built folder>` reads a
built map's `fraktul.json` without the repos.

## Commands

| Command | Does |
|---|---|
| `fraktul init [model]` | A starter model from the project's folders |
| `fraktul check [model] [--strict] [--json]` | Every reference must exist; `--strict` also fails on misplaced blocks, unmapped files, calls and services, and on requirement gaps |
| `fraktul dev [model] [--port 8080]` | The live fraktul, rebuilt when anything in the model's folder changes |
| `fraktul build [model] [--out dir]` | A static folder for any host. `FRAKTUL_PUBLIC=1` leaves the source out |
| `fraktul query <words> [--kind block,note,...]` | Find blocks, files, functions, notes, requirements and tours on the map |
| `fraktul show <target>` | Everything the map knows about one block, file, function, tour, note or requirement |
| `fraktul traces <source>... [--model path] [--mermaid]` | Traces into `traces.json` |
| `fraktul voice [model]` | Speak the tours' narration (Apple silicon) |
| `fraktul skill` | Install or update this skill in a project |

`fraktul check --json` prints `misplaced` (strict), `missingIO` (advice), `errors`, `unmentioned`, `requirements`, `traces`, `skipped`, `unreachable` and `stats` for you to
read instead of the text report.

## When you are done

Report what you mapped in a few lines: the levels, the number of blocks, the tours, what the check says, and what
you were not sure about (a part you could not read, an arrow you guessed). Guesses belong in the report, not hidden
in the model.
