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
| `vendor/` | fraktul's own copies of Mermaid, three.js and the fonts. The page loads nothing from a CDN or a font service. |
| `voice/` | Narration audio, when you ran `fraktul voice`. |
| `recordings/` | Audio of recorded walkthroughs, when the model has any. |

Build where the code is checked out. The page carries what the build read: functions, calls, source excerpts and
source links pinned to the commit. A repo that isn't checked out is left out of the code levels.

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

## Static hosting

Upload the whole folder. Some common setups:

- **GitHub Pages, Netlify, Vercel:** publish the output folder as the site root.
- **Cloudflare Workers or Pages:** serve the folder as static assets, for example with Wrangler and an `assets`
  directory set to the output folder.
- **Any web server:** copy the folder under the document root.

Audio files need to be served with their normal content types (`audio/mpeg`, `audio/webm`), which every common host
does.

## In an existing site

A fraktul can be a site of its own, or part of a site you already have: a folder of it, or a view inside one of its
pages. Add fraktul to that site's project (`npm install --save-dev fraktul`) and build each fraktul into the folder
your site publishes.

### A folder of the site

Build the site first, then each fraktul into its output, so the site's own build never touches it:

```json
{
  "scripts": {
    "build": "bascik --build && npm run fraktuls",
    "fraktuls": "fraktul build docs/fraktuls/router.yaml --out dist/fraktuls/router && fraktul build docs/fraktuls/cache.yaml --out dist/fraktuls/cache"
  }
}
```

That example is a [Bascik](https://bascik.dev) site; with any other tool, use its build command and output folder.
Every path in a built fraktul is relative, so it works under any address: `/fraktuls/router/` here. Give each
concept its own model file, with `repos:` pointing at the code it explains. Set `home:` in a model to the address its
brand should lead back to (`home: /docs`); without it, the brand goes to the top of the fraktul.

### Inside a page

Open the built fraktul with `?embed` in an iframe, and it becomes part of the page around it:

```html
<iframe src="/fraktuls/router/?embed&theme=dark#router" title="How the router works"
        style="width: 100%; height: 520px; border: 0"></iframe>
```

The part after `#` picks the level it opens on, as in any link to a fraktul. With `?embed`:

| Option | What it does |
|---|---|
| `theme=light` or `theme=dark` | Sets the theme, to match your page. Without it the fraktul follows the system. The theme button is hidden. |
| `style=flat` or `style=y2k` | Sets the style (default `flat`). The style picker is hidden. |
| `panel=1` | Opens the details panel from the start. Otherwise it waits for its button, and the diagram gets the room. |

The brand opens what is on screen as the full fraktul in a new tab. An embedded fraktul saves no preferences, so it
never changes how the full page opens for the same reader. Search, tours, hover cards, 3D and keyboard keys all work
inside the frame once the reader clicks into it.

## Build in CI

Building in CI keeps the published fraktul in step with the code. In GitHub Actions, after the check:

```yaml
- run: npx fraktul build --out fraktul-dist
- uses: actions/upload-pages-artifact@v5
  with: { path: fraktul-dist }
```

See [The check in CI](/docs/ci) for getting fraktul into the workflow. Narration can't be rendered on a Linux runner,
so a fraktul built in CI has no **Listen** buttons. To publish narration, build on the Mac that ran `fraktul voice`.
