---
title: Add to your site
summary: Put a fraktul in a site you already have, built with React, Next.js, Vue, Astro, Docusaurus, plain HTML or anything else that serves files.
section: Start
---
A built fraktul is a folder of static files: one page and the files it loads. It is not a React component and has no
JavaScript API, so it goes into every kind of site the same way. Put the folder where your site serves static files,
then link to it or show it inside a page with an iframe.

That works in any site that can serve a file: plain HTML, React (Vite, Next.js, Create React App), Vue, Svelte, Astro,
Docusaurus, Hugo, Jekyll, a CMS. The fraktul brings its own scripts, styles and fonts, and the iframe keeps them apart
from your site's, so neither changes the other.

## 1. Add fraktul to the site's project

```bash
npm install --save-dev fraktul
npx fraktul init docs/arch/model.yaml
```

The model can live anywhere in the project. When the code it explains is in another repository, point the model's
`repos:` at it (see [The model file](/docs/model)). For a fraktul that is part of a bigger site, set `home:` in the
model to the address its brand should lead back to, for example `home: /docs`.

## 2. Build it into your site's static folder

Every site tool has a folder whose files it serves as they are. Build the fraktul into a folder inside it:

| Your site | Static folder |
|---|---|
| Vite (React, Vue, Svelte, Solid) | `public/` |
| Next.js | `public/` |
| Create React App | `public/` |
| Astro | `public/` |
| Docusaurus | `static/` |
| Hugo | `static/` |
| Plain HTML | the folder you upload |

Run the fraktul build before the site's own build, so the site's dev server and build both find it. In
`package.json`, for a Vite or Next.js site:

```json
{
  "scripts": {
    "fraktul": "fraktul build docs/arch/model.yaml --out public/fraktuls/arch",
    "dev": "npm run fraktul && vite",
    "build": "npm run fraktul && vite build"
  }
}
```

With Next.js, the commands are `next dev` and `next build`. The built folder is generated, so add it to
`.gitignore` (`public/fraktuls/`). For more than one fraktul, give each its own model file and its own folder:
`public/fraktuls/checkout`, `public/fraktuls/search`.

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
