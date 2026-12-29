---
title: CLI reference
summary: Every fraktul command, flag and environment variable.
section: Reference
---
```text
fraktul <command> [model] [flags]
```

Install it with `npm install --save-dev fraktul` and run it as `npx fraktul`, or as `fraktul` inside a `package.json`
script. Running `fraktul` with no command, or `fraktul --help`, prints the list of commands. `fraktul --version` prints
the version.

**The model argument** is optional. Without it, fraktul uses `./model.yaml`, then `./docs/arch/model.yaml`. When neither
exists it stops with exit code `2` and says so.

## init

```bash
fraktul init [model] [--force] [--no-skill]
```

Writes a starter model from the folders git tracks: one block per big folder with its files anchored, one diagram that
shows the blocks, and a short tour. The result passes the check as written. Replace each `TODO` and draw the arrows.
Without a path it writes `docs/arch/model.yaml`.

| Flag | Does |
|---|---|
| `--force` | Replace a model file that already exists. Without it, `init` stops with exit code `2`. |
| `--no-skill` | Don't install the agent skill. Without it, `init` also copies the skill into `.claude/skills` and `.agents/skills`. |

## check

```bash
fraktul check [model] [--strict] [--json]
```

Checks every anchor, diagram box, narration cue and tour step against the code. See
[The check in CI](/docs/ci).

| Flag | Does |
|---|---|
| `--strict` | Also fail on files and decision records the model doesn't mention, on [requirements](/docs/requirements) nothing names, and on calls and services the traces show that the fraktul does not. |
| `--json` | Print the report as JSON. |

## query

```bash
fraktul query <words...> [--model path | --from dir] [--kind list] [--limit 10] [--json]
```

Finds blocks, files, functions, notes, requirements, tours and tour stops on the map, best first. Words like "how", "does",
"the" or "did we" are left out, so a question works: `fraktul query how does checkout pay`. A title or a name that
matches counts most, then a path, a note's text, a summary or a doc comment, then a stop's narration, then the
titles of the blocks a thing sits in.

On a big map a question names a place and a topic ("how does the coding database work out a fee"), and the place's
words are on hundreds of things. So each word counts by how rare it is on the map, and a thing with every word
beats one whose long title names only the place. A word matches as a whole word with its endings ("fees",
"versions", "corrected"); a word of three letters never matches inside another ("fee" is not "feedback"). A name in
code reads as words (`createOrder` is found by "create order"), and a hyphenated name (`gpt-6-luna`) counts as one.
How a question is asked brings a kind of note first: "why" or "did we pick" a decision, "not built" a to-do,
"what breaks" or "what fails" a gotcha, "still open" an open question.

| Flag | Does |
|---|---|
| `--from <dir or file>` | Read a built map's `fraktul.json` (the folder `fraktul build` wrote, or the file). Needs no repos. |
| `--model <path>` | Work the map out from the model here, as a build would. Default when `--from` is not given: the usual two places. |
| `--kind <list>` | Only these, comma-separated: `block`, `file`, `function`, `note`, `tour`, `step`, `requirement`. Default: all. |
| `--limit <n>` | At most this many results (default `10`, at most `50`). |
| `--json` | Print one JSON object: `{ query, map, count, hits }`, each hit with its `type`, `key`, `title`, `summary`, `where`, `path`, `line` and `link`. |

Each result ends with the `fraktul show` line that prints it in full. A query that finds nothing exits `0`.

## show

```bash
fraktul show <target> [--model path | --from dir] [--json]
```

Prints everything the map knows about one thing. The target is a key from `fraktul query`, or a shorthand, tried in
this order:

| Target | Is |
|---|---|
| `checkout` | A block, by its id |
| `tour:one-order`, `tour:one-order/3`, `note:api-1` | A tour, one of its stops, a note |
| `billing:src/pay.ts#charge`, `src/pay.ts#charge` | A function (without a repo, any repo that has the file) |
| `billing:src/pay.ts`, `src/pay.ts` | A file |
| `REQ-7`, `req:REQ-7` | A requirement, with every block and tour stop that names it |

A block shows its place on the map, summary, notes, what it contains and where it is drawn, its files and functions,
the tour stops that visit it and its diagram. A function shows where it is on disk, its callers and callees, the
notes about it and its source lines. A tour shows every stop with its narration. With `--json` it prints one JSON
object with a `type` field. When the map has no such thing, `show` exits `1` and lists the closest matches.

Both commands exit `2` on wrong usage: no words, `--from` and `--model` together, an unknown `--kind`, or no map.

## traces

```bash
fraktul traces <source>... [--model path] [--lookback 1h] [--limit 200] [--mermaid]
```

Reads OpenTelemetry traces and writes `traces.json` beside the model: the services, the calls between them, error
counts and latency. A source is an OTLP JSON file, a folder of them, or the address of a Jaeger query service. See
[Traces](/docs/traces).

| Flag | Does |
|---|---|
| `--model <path>` | The model to write beside. Default: the usual two places. |
| `--lookback <time>` | From Jaeger: how far back to read (`30m`, `1h`, `2d`). Default `1h`. |
| `--limit <n>` | From Jaeger: traces to read per service. Default `200`. |
| `--mermaid` | Print the observed service graph as a Mermaid flowchart and write nothing. |

## example

```bash
fraktul example shop [--force]
```

Run inside a checkout of the [OpenTelemetry Demo](https://github.com/open-telemetry/opentelemetry-demo): writes the
demo shop's fraktul and its traces summary to `docs/arch/`. See [The demo shop](/docs/demo).

## skill

```bash
fraktul skill [--dir path]
```

Installs the fraktul agent skill into `.claude/skills/fraktul` and `.agents/skills/fraktul`, replacing an older copy.
See [Map it with AI](/docs/ai).

## dev

```bash
fraktul dev [model] [--port 8080]
```

Serves the fraktul at `http://localhost:8080` and rebuilds it when anything in the model's folder changes: the model, the
live module, recordings and narration audio.

| Flag | Does |
|---|---|
| `--port <n>` | Port to serve on. Default `8080`. |

## build

```bash
fraktul build [model] [--out fraktul-dist]
```

Builds the fraktul into a folder for static hosting: `index.html`, `fraktul.json`, `vendor/`, and `voice/` and
`recordings/` when there are any. A map too big to carry its data inside its page also gets `fraktul-data.js`. The folder is replaced on every build. See [Publishing](/docs/publishing).

| Flag | Does |
|---|---|
| `--out <dir>` | Output folder. Default `fraktul-dist`. |

## artifact

```bash
fraktul artifact [model] [--out fraktul-dist]
```

Runs `build`, then also writes `artifact.html` into the same folder: the page as one fragment, without `<html>` and
`<head>` and with Mermaid inside it, for a host that wraps the page in its own document and can't serve files beside
it. Most projects want `build`. Its 3D view loads three.js from cdn.jsdelivr.net, since nothing is served beside it.
To put a fraktul inside a page of your own site, use `build` and an iframe instead: see
[Add to your site](/docs/add-to-a-site).

| Flag | Does |
|---|---|
| `--out <dir>` | Output folder. Default `fraktul-dist`. |

## voice

```bash
fraktul voice [model] [--tour <id>] [--voice <name>] [--setup]
```

Speaks the `say:` narration of tour steps with Kokoro, locally, and writes the audio to `.fraktul/voice/` next to the
model, one MP3 per step. Only steps whose narration or voice changed are spoken again, and the audio of removed steps is
deleted, so the folder can be committed. Needs Apple silicon, uv and ffmpeg. See [Tours and narration](/docs/tours).

| Flag | Does |
|---|---|
| `--tour <id>` | Render only this tour. |
| `--voice <name>` | Use this Kokoro voice for every tour, overriding the model. |
| `--setup` | Set up the voice engine again (a uv environment with mlx-audio and Kokoro). It is set up automatically the first time. |

## import-recording

```bash
fraktul import-recording <walkthrough.json> [model]
```

Takes a walkthrough saved from the fraktul's recorder and writes its events and audio into `recordings/` next to the
model. See [Recorded walkthroughs](/docs/recordings).

## Environment variables

| Variable | Does |
|---|---|
| `FRAKTUL_URL` | The address the fraktul will be published at. Adds a canonical link and `og:url` to the page. |
| `FRAKTUL_PUBLIC=1` | Build without source code, file excerpts or links into the repos. See [Publishing](/docs/publishing#public-builds-of-private-code). |
| `FRAKTUL_DATA_FILE=1` | Put the page's data in `fraktul-data.js` beside it, even for a map small enough to carry it inside. See [Publishing](/docs/publishing#big-maps). |
| `FRAKTUL_REPO_<KEY>` | Read the repo `<key>` from this path instead of its `path:`. The key is upper-cased, with other characters as `_`: `FRAKTUL_REPO_BILLING`. |

## In the fraktul

| Key | Does |
|---|---|
| <kbd>/</kbd> | Search |
| <kbd>Esc</kbd> | Close the peek, clear the selection, then go up a level |
| <kbd>U</kbd> or <kbd>Backspace</kbd> | Go up a level (also with the mouse locked in 3D) |
| <kbd>0</kbd> | Fit the diagram to the screen |
| <kbd>+</kbd> (or <kbd>=</kbd>) and <kbd>-</kbd> | Zoom in and out |
| <kbd>3</kbd> | Switch the 3D view on or off |
| <kbd>Space</kbd> | Pause or resume narration |
| <kbd>→</kbd> | Next tour step |

A link can open the fraktul on a block: add `#billing-api` to the fraktul's URL to open the block `billing_api` (underscores
are written as dashes). The address bar follows as you click, so you can copy a link to any block.
