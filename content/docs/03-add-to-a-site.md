---
title: Add to your site
summary: Put a fraktul in a site you already have, whether it is built with Bascik, React, Next.js or plain HTML.
section: Start
---
A built fraktul is a folder of static files: one page and the files it loads. It is not a React component and has no
JavaScript API, so it goes into every kind of site the same way. Put the folder where your site serves files, then
link to it or show it inside a page with an iframe.

That works in any site that can serve a file. The fraktul brings its own scripts, styles and fonts, and the iframe
keeps them apart from your site's, so neither changes the other.

## 1. Add fraktul to the site's project

```bash
npm install --save-dev fraktul
npx fraktul init docs/arch/model.yaml
```

The model can live anywhere in the project. When the code it explains is in another repository, point the model's
`repos:` at it (see [The model file](/docs/model)). For a fraktul that is part of a bigger site, set `home:` in the
model to the address its brand should lead back to, for example `home: /docs`.

## 2. Build it into your site

### Bascik

fraktul is built with [Bascik](https://bascik.dev), and so is fraktul.dev, so the two fit together. A Bascik build
starts from an empty `dist/`, so build the site first and then each fraktul into its output:

```json
{
  "scripts": {
    "build": "bascik --build && npm run fraktuls",
    "fraktuls": "fraktul build docs/arch/model.yaml --out dist/fraktuls/arch"
  }
}
```

That is how fraktul.dev ships its live fraktuls. While you work on the model, `npx fraktul dev docs/arch/model.yaml`
runs the fraktul on its own with live reload.

### React, with Vite or Next.js

Build the fraktul into `public/`, the folder whose files Vite and Next.js serve as they are. Run it before the site's
own command, so the dev server and the build both find it:

```json
{
  "scripts": {
    "fraktul": "fraktul build docs/arch/model.yaml --out public/fraktuls/arch",
    "dev": "npm run fraktul && vite",
    "build": "npm run fraktul && vite build"
  }
}
```

With Next.js, the commands are `next dev` and `next build`. The built folder is generated, so add `public/fraktuls/`
to `.gitignore`.

### Plain HTML, or anything else

Build the fraktul into the folder you upload, or into whatever folder your tool copies to the site unchanged.

For more than one fraktul, give each its own model file and its own folder: `fraktuls/checkout`, `fraktuls/search`.

## 3. Link to it, or show it in a page

Use the address of the fraktul's `index.html`:

```html
<a href="/fraktuls/arch/index.html">How the system fits together</a>
```

> [!NOTE]
> Write `/fraktuls/arch/index.html`, not `/fraktuls/arch/` or `/fraktuls/arch`. Not every server opens a folder's
> `index.html` for its address: the Vite dev server answers `/fraktuls/arch/` with your app's own page, and Next.js
> redirects it to `/fraktuls/arch`, which it doesn't serve. The full address works on every server.

### Inside a page

Add `?embed` to the address and open it in an iframe. The fraktul then drops its theme and style controls and gives the
diagram the room:

```html
<iframe src="/fraktuls/arch/index.html?embed&theme=light#checkout"
        title="How checkout works"
        style="width: 100%; height: 520px; border: 0"></iframe>
```

In React, Next.js or any other JSX, it is the same element:

```tsx
export function Architecture() {
  return (
    <iframe
      src="/fraktuls/arch/index.html?embed&theme=light#checkout"
      title="How checkout works"
      style={{ width: "100%", height: 520, border: 0 }}
    />
  );
}
```

The part after `#` picks the level it opens on, as in any link to a fraktul; leave it out to open on the top level.
Options after `?embed`:

| Option | What it does |
|---|---|
| `theme=light` or `theme=dark` | Sets the theme, to match your page. Without it the fraktul follows the system. |
| `style=flat` or `style=y2k` | Sets the style (default `flat`). |
| `panel=1` | Opens the details panel from the start. Otherwise it waits for its button. |
| `host=<origin>` | Turns on [window messages](#talking-to-an-embedded-map) with the page at that origin, percent-encoded: `host=https%3A%2F%2Fdocs.example.com`. |
| `ask=1` | With `host`: shows **Ask about this** on blocks, files and functions, for a page that answers questions. |

After `#`, besides the level: `?tour=<id>&step=<n>` opens a stop of a tour, and adding `&play=1` starts it in Listen
mode, its narration playing (`#?tour=one-order&step=1&play=1`). If the browser will not start audio without a click
first, the stop's play button is there as usual. `?notes=gotcha` (or another kind, or `all`) opens the list of
[notes](/docs/model#notes), and an address without `notes=` closes it.

Inside the frame, search, tours, hover cards, 3D and keyboard keys all work once the reader clicks into it. A frame of 540 px
or lower has no hover cards, which would cover the diagram, unless it has `ask=1`. The brand
opens what is on screen as the full fraktul in a new tab. An embedded fraktul saves no preferences, so it never
changes how the full page opens for the same reader. A height of 480 to 640 pixels suits most pages; the page around
it stays where it is while the reader moves through levels.

The frame can also show a fraktul hosted somewhere else, for example a separate docs site, as long as that host lets
other sites put its pages in a frame. Static hosts allow this unless you have turned it off.

### Talking to an embedded map

A page can follow what the reader does in an embedded fraktul and steer it, for example an assistant that answers
questions and brings the right part of the map up beside its answer. Open the frame with `host=` set to the page's
own origin. The fraktul then talks with that origin, and only with it, through `postMessage`. Without a valid
`host` (an `http:` or `https:` origin, exactly as `new URL(...).origin` writes it) it sends nothing and listens to
nothing.

```html
<iframe id="map" title="How checkout works" allow="autoplay" style="width: 100%; height: 520px; border: 0"></iframe>
<button id="tour">Play the checkout tour</button>
<script>
  const frame = document.getElementById("map");
  const MAP = new URL("/fraktuls/arch/index.html", location.href);
  frame.src = `${MAP.pathname}?embed&host=${encodeURIComponent(location.origin)}#checkout`;
  const send = (msg) => frame.contentWindow.postMessage({ fraktul: 1, ...msg }, MAP.origin);

  window.addEventListener("message", (e) => {
    if (e.source !== frame.contentWindow || e.origin !== MAP.origin || e.data?.fraktul !== 1) return;
    if (e.data.type === "ready") send({ type: "goto", key: "node:payments" });
    if (e.data.type === "location") console.log("now showing", e.data.view.title, e.data.trail);
    if (e.data.type === "audio") console.log("narration", e.data.state);
  });
  document.getElementById("tour").onclick = () => send({ type: "tour", tour: "one-order", play: true });
</script>
```

With `ask=1` as well, the details panel of a block, file or function, and the hover card of a box that opens one,
get an **Ask about this** button. Pressing it does nothing in the map: it sends `ask` with what the reader pointed at,
for the page to answer about.

Every message is a plain object `{ fraktul: 1, type, ...fields }`. Check the sender as above, and ignore a `type`
you do not know. Messages carry ids, titles and paths, never source code. Wait for `ready` before you send: it comes
once the first level is drawn, which on a big map is after Mermaid has loaded.

From the fraktul:

| `type` | When | Fields |
|---|---|---|
| `ready` | Once, when the first level is drawn. Nothing comes before it. | `title`, `root` (the top block's id), `tours` (how many), `ask` (Ask about this is on), `location` |
| `location` | After every change of what is shown: a level drawn, a box selected or cleared, a tour stop shown, a tour ended. Not sent again for the same `link`. | `link` (the address after `#`), `view` and `selected` (`{ key, title }`, `selected` null when the panel shows the level), `trail` (the breadcrumbs, top first), `repo` (of what is on view, or null), `tour` (`{ id, title, step, steps, stepId, stop }` or null). `stop` is what the tour card says: `title`, `text`, `here` (the map is on this stop's level), `back` and `next` (there is one), `branches` (their labels), `ends`, `whole` (the tour has a [whole journey](/docs/tours) diagram, at `journey:<id>`) |
| `audio` | Narration or a recording starts, pauses, ends, or the browser refuses to start it. | `state` (`playing`, `paused`, `ended`, `blocked`), `kind` (`tour` or `recording`), `tour`, `step` (from 1), `more` (true on `ended` when the tour goes on to the next stop by itself in a moment) |
| `ask` | The reader pressed **Ask about this** (with `ask=1`). | `about` (`{ kind, key, title, block, repo, path, function, lines }` of the block, file or function), `link`, `tour` (`{ id, step }` or null) |
| `error` | A message from the page could not be done. | `for` (the type that failed), `message` |

To the fraktul:

| `type` | Fields | Does |
|---|---|---|
| `goto` | `key` or `link`, not both; with `key`, `focus` too | `key` (from [fraktul.json](/docs/publishing#the-map-as-data) or `fraktul query`) brings that thing up, even a block that is only a box on another level. `link` does what setting the address to `#<link>` does. A tour on another level folds its card, as when the reader walks away. An open Notes or Tours list is closed first, so it does not cover what you asked for (a `link` with `notes=` opens Notes again). An unknown key answers `error`. `focus` is a list of boxes on that level to mark, named as in a tour step's `focus`; the next `goto` takes the marks away. |
| `tour` | `tour`, `step` (default 1), `play` (default false) | Starts that tour at that stop; `play: true` in Listen mode. An open Notes or Tours list is closed first. An unknown tour or stop answers `error`. |
| `card` | `shown` | `false` takes the tour card off the map, for a page that shows the stop in a place of its own, from `tour.stop`. `true` puts it back. A recording keeps its card. |
| `control` | `action`: `next`, `back`, `resume` or `branch` | What the tour card's buttons do. `next` on the last stop finishes the tour. `resume` returns to the stop after the reader walked away. `branch` takes `branch`, the number of the branch from 0. Without a tour it does nothing. |
| `control` | `action`: `pause`, `play` or `end` | `pause` pauses the narration and holds back the move to the next stop. `play` goes on, and makes a move that a pause held back. `end` ends the tour or the recording. With nothing playing it does nothing. |

The frame needs `allow="autoplay"` for `play: true` to start narration, and a browser may still refuse until the reader
has clicked or pressed a key in the page: you then get `audio` `blocked`, and the stop's play button works as usual.
Only that refusal is `blocked`. A pause (or a move to another stop) that comes before the audio has started is not:
you get `paused`, or nothing.

## Before you publish

A built page contains the source of every function it shows. If the site is public and the code is not, build with
`FRAKTUL_PUBLIC=1`, which keeps the blocks, files, functions and calls but leaves out the source:

```json
"fraktul": "FRAKTUL_PUBLIC=1 fraktul build docs/arch/model.yaml --out public/fraktuls/arch"
```

To keep the published fraktul in step with the code, run [the check in CI](/docs/ci): it fails a pull request that
moves a file or renames a function the model points at. [Publishing](/docs/publishing) covers what a build contains
and hosting a fraktul on its own.
