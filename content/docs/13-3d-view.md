---
title: The 3D view
summary: Fly through the level on screen as a place: the same boxes and arrows, standing where Mermaid drew them.
section: Guides
---
**3D** in the fraktul's toolbar, or the **3** key, turns the diagram on screen into a place you can fly through. It shows
the same boxes and arrows. A chain folded into rows in 2D runs straight in 3D. Press **3** again to go back.

The flat, 2D view is the default. 3D is on when you switch it on, or when a link says so: the address gains `?view=3d`, so
a link you copy while in 3D opens in 3D for whoever follows it.

3D shows the flow. A level with only a sequence offers **View sequence in 2D**.

## Where you start

Every level opens **on the ground**, in front of the blocks and off to one side, far enough back that all of them are
in view. Blocks tower over you, which is the point: a place you stand in is easier to remember than one you look down
on.

**Bird's eye** (the button at the top right of the 3D view, or <kbd>B</kbd>) starts every level from above instead,
looking across and down, like the two views of a street map. The fraktul remembers which you prefer in this browser, and
a link carries it as `&cam=bird`.

## Moving around

| Input | Does |
|---|---|
| Drag | Look around |
| <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> | Move forward, left, back, right |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Move forward / back |
| <kbd>←</kbd> / <kbd>→</kbd> | Turn |
| <kbd>Q</kbd> / <kbd>E</kbd> | Down / up |
| <kbd>Shift</kbd> | Move faster |
| Scroll | Move forward and back |
| Click a block | Fly into it and open it |
| <kbd>L</kbd> or **Lock mouse** | Lock the mouse: plain mouse moves look around, a click opens the block under the crosshair |
| <kbd>U</kbd> or <kbd>Backspace</kbd> | Up a level, to the diagram this one sits in. Works with the mouse locked |
| <kbd>Esc</kbd> | Unlock the mouse; pressed again, come back out a level |
| <kbd>B</kbd> or **Bird's eye** | Switch between the ground and a bird's eye view |
| <kbd>0</kbd> | Replay the level rising |

## What the shapes mean

Nothing in 3D is decoration that could mislead. Meaning comes from the model and the code:

- **A level looks like its level.** A block whose `kind` names a level is drawn as that level, whatever its title
  says: a system as a campus, a service as a server rack, a feature as a puzzle piece. Files are pages and functions
  are gears, read from the code. One look at a level says how high up you are.
- **A stated kind is believed.** A block of `kind: data`, `person`, `step`, `doc` or `repo` is drawn as that, whatever
  its title says: data called "Model file" is a store, not a page.
- **Everything else looks like what it is.** For any other box (a component, a box that is no block) fraktul reads
  the Mermaid shape it was written with, then the words in it, then its colour class.
- **A key in the corner names the shapes** in the level on screen, so nobody has to learn this table.

| It is | Drawn as | Picked up from |
|---|---|---|
| A whole system | A campus | `kind: system` |
| Service | A server rack with status lights | `kind: service`; in other boxes "api", "service", "server", "worker" |
| Feature | A puzzle piece | `kind: feature` |
| File, doc, report | A page with a folded corner | a file level, "file", "doc", "pdf", "report", `kind: doc` |
| Function, algorithm, rule | A turning gear | a function level, "algorithm", "parse", "rank", "rules", a single `kind: step` |
| Database, table, store, cache | Stacked disks | "db", "database", "store", "cache"…, a `[( )]` box, `kind: data`, `:::data` |
| Disk, bucket, storage | A drive with a spinning platter | "disk", "storage", "bucket", "volume"… |
| Queue, stream, events | A pipe with messages moving through it | "queue", "stream", "topic", "events", "webhook"… |
| Page, app, dashboard | A monitor on a stand | "page", "app", "ui", "dashboard", "site"… |
| CLI, script, job | A terminal with a prompt | "cli", "script", "command", "cron", "job" |
| Model, LLM, agent | A small neural network, turning | "model", "llm", "ai", "agent", "embedding", `:::model` |
| Repo | A folder | "repo", "git", `kind: repo` |
| Person, team | A figure | "user", "customer", "team", `:::human`, `kind: person` |
| Decision | A diamond | a `{ }` box or `kind: decision` |
| Start or end | A pill | A terminator |
| Input or output | A slanted box | Named inputs, outputs and handoffs |
| Manual step | A trapezoid | `kind: manual` |
| Step with its own level | A double-sided box | `kind: step` with a diagram or code |
| Outside service | A cloud | `status: external`, `:::ext` |
| Decision record | A stone tablet | an ADR |
| Component, module | A parcel | `kind: component` or `module`, anything else with a diagram |

- **Size follows lines of code**, where a block is anchored to code: taller, or for a feature, bigger.
- **Solidity follows `status`.** Planned blocks have dashed outlines. Turn off **Show what is planned** in the legend to make them solid in both views.
- **Arrows are streams of light** moving in the direction of flow.
- **Tour steps light their boxes** with a beam, and the camera flies to them and circles them slowly while the voice
  talks. Each narration cue moves the camera on. Ending the tour pulls back to the whole level.

Details (how many disks, rack units, gear teeth, network nodes) come from a hash of the block's id. A block keeps its silhouette when its code changes,
so the place stays familiar.

## Loading

three.js ships with fraktul and is served beside the page in `vendor/`, like Mermaid. It loads the first time someone
switches to 3D, so the 2D map stays light.
