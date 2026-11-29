---
title: FAQ and troubleshooting
summary: Common questions, and what to do when the check, a build or the voice fails.
section: Reference
---
## The check says a file "is not in the repo"

```text
✗ node api: file src/api/orders.ts is not in the repo (moved, renamed, deleted, or not tracked by git)
```

Either the path is wrong or git doesn't track the file. fraktul reads only git-tracked files, so a new file counts once
you `git add` it, and an ignored file never does. Paths are relative to the root of the repo, not to the model file.
If the repo has `include:` globs, the file must match one of them too.

## The check says a function is missing

```text
✗ node api: function charge() is not in src/api/payments.ts (renamed or removed?)
```

The code reader looks for functions at the top level and one level in. In TypeScript and JavaScript that means
`function` declarations and `const` or `let` arrow functions; class methods aren't listed. In Python it means `def`,
which includes methods of a top-level class. For anything else, anchor the file instead, or a function that calls it.

## A block id is rejected

Ids are Mermaid box ids, so they must be lowercase letters, digits and underscores, starting with a letter. Rename
`billing-api` to `billing_api` and use the new id in every diagram and tour.

## A repo is "not checked"

```text
Not checked (repo not on this machine): billing
```

The repo's `path` doesn't exist here. This is normal on CI, where only the project is checked out: the check still
verifies everything else. Check the repo out and set `FRAKTUL_REPO_BILLING` to its folder to include it.

## The fraktul shows no source links

Source links come from `remote:`, `github:`, or the checkout's `origin`. A repo with none of them has no links. A
self-hosted server whose name doesn't say what it runs needs `remote_kind`. A build with `FRAKTUL_PUBLIC=1` has no
source links on purpose.

## My code is private. Can I publish the fraktul?

Yes. Build with `FRAKTUL_PUBLIC=1` and the page keeps the blocks, files, functions and who calls whom, but leaves out
source code, file excerpts and links into the repos. For a repo whose contents should never be read at all, set
`private: true`: the fraktul shows its file names only. See [Publishing](/docs/publishing).

## How do I install fraktul?

`npm install --save-dev fraktul`, then `npx fraktul init`. It needs Node 24.21 or newer. fraktul is written in
TypeScript; the npm package is a JavaScript build of the same code, because Node does not strip TypeScript inside
`node_modules`. See the [Quickstart](/docs/getting-started).

## Can I put a fraktul in my React site, or any other site?

Yes. A built fraktul is a folder of static files, not a component, so any site that serves files can hold it: React,
Next.js, Vue, Astro, Docusaurus, plain HTML. Build it into the site's static folder and link to its `index.html`, or show
it in an iframe with `?embed`. See [Add to your site](/docs/add-to-a-site).

## Does fraktul send my code anywhere?

No. The check, the build and the voice all run on your machine. The fraktul is a static page that loads no code from a
CDN or a font service: Mermaid, three.js and the fonts ship with fraktul and are served beside the page, so a fraktul works
on an internal network or offline. The one exception is `fraktul artifact`'s single page, which has nothing served
beside it: its 3D view loads three.js from cdn.jsdelivr.net.

## `fraktul voice` fails

- **On Intel Macs, Linux or Windows:** the voice runs on MLX, which needs Apple silicon. Everything else works; the
  map just has no **Listen** buttons.
- **`uv` not found:** install [uv](https://docs.astral.sh/uv/). fraktul uses it to set up the voice engine's Python.
- **`ffmpeg` not found:** install ffmpeg (`brew install ffmpeg`). It turns each step's audio into MP3.
- **A broken setup:** run `fraktul voice --setup` to set the engine up again.

## A word is pronounced wrong

Add it to `say_as` under the model's `voice:`, spelled the way it should sound:

```yaml
voice: { voice: af_heart, say_as: { SKU: "S K U", kubectl: "cube control" } }
```

## The record button is missing

Recording needs the microphone, which browsers allow only on `localhost` or `https://` pages, and a browser with
`MediaRecorder`. Open the fraktul with `fraktul dev` or from an https host.

## A step has no narration

Audio is rendered from `say:` when you run `fraktul voice`. A step whose text changed since then has its audio left out
of the build, so it never plays the old text. Run `fraktul voice`, commit the MP3 it changed and `voice.json`, and
rebuild.
