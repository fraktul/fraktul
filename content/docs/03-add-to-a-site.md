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

Inside the frame, search, tours, hover cards, 3D and keyboard keys all work once the reader clicks into it. The brand
opens what is on screen as the full fraktul in a new tab. An embedded fraktul saves no preferences, so it never
changes how the full page opens for the same reader. A height of 480 to 640 pixels suits most pages; the page around
it stays where it is while the reader moves through levels.

The frame can also show a fraktul hosted somewhere else, for example a separate docs site, as long as that host lets
other sites put its pages in a frame. Static hosts allow this unless you have turned it off.

## Before you publish

A built page contains the source of every function it shows. If the site is public and the code is not, build with
`FRAKTUL_PUBLIC=1`, which keeps the blocks, files, functions and calls but leaves out the source:

```json
"fraktul": "FRAKTUL_PUBLIC=1 fraktul build docs/arch/model.yaml --out public/fraktuls/arch"
```

To keep the published fraktul in step with the code, run [the check in CI](/docs/ci): it fails a pull request that
moves a file or renames a function the model points at. [Publishing](/docs/publishing) covers what a build contains
and hosting a fraktul on its own.
