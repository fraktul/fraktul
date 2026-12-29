---
title: Publishing
summary: Build the fraktul into static files and host it anywhere, on its own or inside an existing site, with or without the source code.
section: Guides
---
A built fraktul is static files: no server code, no database. Any host that serves files can serve it.

## Build

```bash
fraktul build --out fraktul-dist
```

`--out` defaults to `fraktul-dist`. The folder holds:

| Path | What it is |
|---|---|
| `index.html` | The fraktul: styles, diagrams and all the model and code data in one page. |
| `fraktul-data.js` | Only for a big map: the page's data, when it is too big to go inside the page. See [Big maps](#big-maps). |
| `fraktul.json` | The same map as data, for tools and AI assistants. See [The map as data](#the-map-as-data). |
| `vendor/` | fraktul's own copies of Mermaid, three.js and the fonts. The page loads nothing from a CDN or a font service. |
| `voice/` | Narration audio, when you ran `fraktul voice`. |
| `recordings/` | Audio of recorded walkthroughs, when the model has any. |

Build where the code is checked out. The page carries what the build read: functions, calls, source excerpts and
source links pinned to the commit. A repo that isn't checked out is left out of the code levels.

### Big maps

The page carries its data inside it while that fits, up to about 10 MB. A bigger map's page loads it from
`fraktul-data.js` beside it instead, so publish the whole folder. It still opens from disk. Set `FRAKTUL_DATA_FILE=1`
to use the file for any map. `fraktul artifact` always puts the data inside `artifact.html`.

## What a build includes

Everything in the page comes from git-tracked files the model points at, plus the files they import, a few levels
deep. Files in a repo marked `private: true` appear by name only.

> [!WARNING]
> A built page contains the source of every function it shows. Publish it only where the source may be read, or
> build with `FRAKTUL_PUBLIC=1` (below).

### Public builds of private code

```bash
FRAKTUL_PUBLIC=1 fraktul build --out fraktul-dist
```

With `FRAKTUL_PUBLIC=1`, the page keeps the fraktul's structure (blocks, files, functions and who calls whom) but leaves out
source code, file excerpts and links into the repos. fraktul.dev publishes fraktul's own map this way.

`fraktul.json` leaves out the same things: no function source (`code`), every source link (`url`) is `null`, and
no repo has its folder on the build machine (`root`), its web address (`remote`) or its host. It says
`"public": true`. Narration text stays, as in the page.

## The map as data

Every build, and `fraktul dev`, also writes `fraktul.json` beside `index.html`: one JSON object with every block (its
summary, diagram, trail from the top, notes, code and the tour stops that show it), every note, file, function (with
its source lines) and tour (with each stop's narration as plain text). `fraktul query --from` and
`fraktul show --from` read it without the repos (see the [CLI](/docs/cli)), and any other tool can too.

```json
{ "format": "fraktul-map", "version": 1, "title": "Demo shop", "root": "shop",
  "blocks": [{ "id": "api", "title": "API", "trail": ["shop", "api"], "notes": ["api-1"], "link": "api", ... }],
  "notes": [...], "files": [...], "functions": [...], "tours": [...] }
```

`fraktul.json` also names each repo's folder on the machine that built it (`root`), so a tool on that machine can
open the files. A public build leaves the folders out.

Each thing has a `link`: what goes after `#` in the map's address to bring it up (`index.html#api`). A reader must
check that `format` is `"fraktul-map"` and `version` is one it reads, and ignore fields it does not know. `version`
is `1`, or `2` for a map with [requirements](/docs/requirements) or [journeys](/docs/tours#a-whole-journey), which
adds a `requirements` list, the ids each block and step names, and a journey's `for`, `goal`, `screen` and `ends`. The
full format is the `MapJson` type in `src/lib/mapjson.ts`.

## Static hosting

Upload the whole folder. Some common setups:

- **GitHub Pages, Netlify, Vercel:** publish the output folder as the site root.
- **Cloudflare Workers or Pages:** serve the folder as static assets, for example with Wrangler and an `assets`
  directory set to the output folder.
- **Any web server:** copy the folder under the document root.

Audio files need to be served with their normal content types (`audio/mpeg`, `audio/webm`), which every common host
does.

## In an existing site

A fraktul can also be a folder of a site you already have, or a view inside one of its pages, whatever the site is
built with. [Add to your site](/docs/add-to-a-site) shows where the folder goes in a Bascik, React or Next.js site,
the address to link to, and the `?embed` options for an iframe.

## Build in CI

Building in CI keeps the published fraktul in step with the code. In GitHub Actions, after the check:

```yaml
- run: npx fraktul build --out fraktul-dist
- uses: actions/upload-pages-artifact@v5
  with: { path: fraktul-dist }
```

See [The check in CI](/docs/ci) for getting fraktul into the workflow. Narration can't be rendered on a Linux runner,
so a fraktul built in CI has no **Listen** buttons. To publish narration, build on the Mac that ran `fraktul voice`.
