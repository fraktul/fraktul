# Security policy

## Reporting a vulnerability

Please report security problems privately. Do not open a public issue.

1. Open the [Security tab](https://github.com/fraktul/fraktul/security) of the repository.
2. Choose **Report a vulnerability** to start a private security advisory.
3. Describe the version, the impact, and the steps to reproduce.

A maintainer will reply. A confirmed issue is fixed in a patch release and credited in the advisory unless you ask
to stay anonymous.

## Supported versions

Only the latest release of `fraktul` on npm receives security fixes.

## Scope

In scope: the `fraktul` command line tool, the map page it builds, and what it reads and writes. Things worth
reporting include: a model file, source file or traces file that makes fraktul run code, read or write outside the
project, or put something into the built page that executes; a public build (`FRAKTUL_PUBLIC=1`) or a repo marked
`private: true` that leaks source; credentials from a git remote reaching the page or the logs.

Out of scope: vulnerabilities in a system you mapped with fraktul, and findings in dev-only dependencies that never
ship in the published package.

## What fraktul does with your code

It runs on your machine and sends nothing anywhere. The check, the build and the voice are local; the built map is a
static folder that loads no code from a CDN: Mermaid, three.js and the fonts are served beside the page. The one
exception is `fraktul artifact`'s single page, which has no folder beside it: its 3D view loads three.js from
cdn.jsdelivr.net. `fraktul traces` reads from the address or files you give it and keeps
only service names, call counts, error counts and latency.

## The libraries a map serves

Mermaid, three.js and the fonts ship inside the package as files (`vendor/`, with each one's version and licence in
`vendor/README.md`), not as npm dependencies, so `npm audit` in your project does not look inside them. This
repository does: Dependabot watches them here, and a fix reaches you as a patch release of fraktul.

What Mermaid draws reaches the page as shapes and escaped text: Mermaid 13 writes labels as SVG text, never as HTML,
and refuses links that run script. It does draw an outside link, an outside image or an animation when a diagram
asks for one, so the page reads each drawing (the map's and the peek card's) apart from itself, where nothing runs
or loads, and keeps only plain shapes and text: a link keeps its words and loses the link, and scripts, styles,
images, embedded pages, event attributes and anything that fetches are removed before the drawing is shown. A file
name or a comment from a mapped repo is escaped before it becomes a label (quotes, angle brackets, percent signs,
backticks), and the settings that colour, set the type of or lay out a drawing, or turn Markdown on in labels, are
locked against a setting written inside a diagram. Mermaid 13 no longer brings KaTeX or DOMPurify, so no advisory
against either applies to a map.
