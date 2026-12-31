# Changelog

## 0.3.0

- **Sequences.** Write a Mermaid `sequenceDiagram` in `sequence` alone or beside a flow. Open local participants
  and linked requests. The check verifies each boundary and reply. Shared links keep the view.
- **Readable flows.** The flat map folds long chains into rows. In 3D they stay straight.
- **Inside a step.** Each block opens in one place. Elsewhere it marks where work comes from or goes next.
  Select it to leave for its own level. Old links and tour cues still work.
- **Inputs and outputs.** Label the arrows above a block or give it `inputs` and `outputs`. Its diagram shows the
  names between Start and End. The legend names the shapes and lets you hide planned dashes in 2D and 3D.
- **The check** warns when a diagram repeats another level's step. Remove it or mark the handoff with
  `:::handoff`. `--strict` fails on the warning. Missing input and output names are suggestions.

## 0.2.0

- **Requirements.** `requirements:` in the model names the files that hold a project's requirements (ids and titles in
  Markdown, or a YAML or JSON list), and blocks and tour steps name the ones they come from. `fraktul check` fails on an
  id that does not exist, lists requirements that nothing names and, where `needed_on` asks, blocks and steps that name
  none; `--strict` fails on both. `not_on_map` and `no_requirement` leave one out with a reason. The map shows them on a
  block's panel and a tour stop's card with a link to the source line, opens one to every place that names it, and finds
  them in search, `fraktul query` and `fraktul show`.
- **The hover preview shows what opens.** Boxes in the small drawing carry the same badge as on the map, so you see how
  far down a block goes before you open it.
- **Whole journeys.** A tour can say who it is `for` and their `goal`, a step can show the `screen` a person sees, word
  for word, and `ends` says how the journey is over there, so a side path stops instead of running on into the next step.
  Any tour with branches or endings has a **Whole journey** diagram: every step, side path and ending, each step a click
  away. In a tour with `ends`, the check fails on a step nothing leads to and on one that can never end.
- **fraktul for VS Code.** The map beside the code, tied together both ways: click a box and its code opens at the line, or
  go from the line you are on to its place on the map. It is in `vscode/`, installed from a `.vsix` for now.
- **A tour card that never covers the diagram.** In a frame of 540 px or lower, the card is a strip along the bottom with
  Back and Next always on screen, and the diagram is fitted above it. Such a frame has no hover previews either, which
  covered the boxes to go to next (it keeps them with `ask=1`).
- **More for a page around the map.** `card` takes the tour card off the map, for a page that shows the stop itself from
  `tour.stop`, and `control` does what the card's buttons do (`next`, `back`, `resume`, `branch`). `goto` takes a `focus`,
  the boxes to mark on that level.
- **`fraktul.json` version 2.** A map with requirements or journeys writes `version: 2`, with a `requirements` list, the
  ids each block and step names, and a journey's `for`, `goal`, `screen` and `ends`. Every other map is still version 1.

## 0.1.0

The first release on npm.

- **Blocks are drawn as what they are.** A block written as a plain box takes its shape and colour from the model:
  a service is a hexagon, a feature a rounded box, data a cylinder, a person a pill, in the code, data and person
  colours. A stated kind decides, whatever words the title has. A shape or class the diagram writes itself is kept. The legend lists only what is on screen. A box with a
  colour class no longer has smaller text than the others.
- **3D shows the level.** A block's stated level decides its 3D shape, whatever its title says: a system is a
  campus, a service a server rack, a feature a puzzle piece (a feature called "Check" is no longer a gear). A queue
  is a pipe with messages moving through it. A key in the corner names the shapes in the level on screen. Labels are
  set in the page's own typeface, and the key hints keep a margin on both sides.
- **Mermaid 13.** Diagrams are drawn by Mermaid 13. Labels are plain SVG text, with no HTML inside the drawing.
  Mermaid's `<b>`, `<i>`, `<u>`, `<s>`, `<sub>`, `<sup>` and `<br/>` still work
  in a label. A link in a label keeps its words and is no longer a link, and other HTML is shown as written; Mermaid
  says in the browser's console what it did not draw. Every box answers Enter and Space. The install no longer
  carries KaTeX or DOMPurify. A map needs a browser from 2023 or later (Safari 16.4, which on an iPhone or iPad means
  iOS 16.4; or a current Chrome, Edge or Firefox on a computer or Android); an older one is told so in place of the
  diagram.
- **A file name cannot restyle a map.** Mermaid reads `%%{init: …}%%` as its settings wherever it stands, so a file
  or a heading comment in a mapped repo could carry one into a diagram. Percent signs and backticks in labels are
  written as entities, and Mermaid is told that no diagram may change its colours, fonts or layout settings.
- **A menu on a phone.** The map's bar is one row on a phone: the mark, search, Tours and a menu button. Style,
  the theme switch and Notes are rows of the menu, and the list of search hits is as wide as the screen. A browser too old for the menu keeps
  the controls in the bar.
- **3D labels you can read.** The small line under a block's name (its size, and "click to enter") was too faint
  where it stood in front of a coloured shape. It is lighter now, and every label sits on a dark plate, so both
  lines pass AA at full strength whatever is behind them (a label far off fades out on purpose).
- **Functions named `$`.** The code reader lost the calls of a one-line function named `$`, because `$` means
  something else in the pattern it used to cut the name off the line.
- **A small install.** The npm package carries Mermaid, three.js and the fonts as the files a map serves, not as
  dependencies: an install is 16 MB instead of 194 MB, and `npm audit` on a project that uses fraktul is clean.
- **The check finishes on a big map.** The drill-down depth counts each block once, instead of every path through the
  map, so a map whose blocks open many shared blocks no longer runs for minutes (or for ever) on `fraktul check`.
- **A model in several files.** `include: ["parts/*.yaml"]` reads more files below the model's folder, each holding
  `nodes`, `tours`, `repos` and `coverage`, so several people or agents can each write their own part. A broken part
  never stops `fraktul dev`; the check reports it, and names the file in front of every error about a block or tour
  from it.
- **Notes.** A block's `notes:` hold what the code will not tell a reader: gotchas, decisions, open questions, known
  work and scope, each with the code it is about. The panel shows them, search finds them, and the **Notes** view
  lists every note in the map by kind (`#?notes=gotcha`), under the block each is on, with a count and, in a map of
  several repos, a menu for one repo's notes (`&notes-repo=<repo>`). A list of thousands opens and filters at once:
  the first rows come straight away and the rest a frame later. The check holds their anchors to the code like any
  other.
- **The map as data.** Every build (and `fraktul dev`) writes `fraktul.json` beside the page: blocks with their
  trail, notes, code and tour stops, files, functions, and tours with their narration. A public build leaves out the
  source, the source links and the folders on disk.
- **`fraktul query` and `fraktul show`.** Find things on a map, and print everything it knows about one of them, as
  text for a person or an assistant, or as JSON. They read the model, or a built map's `fraktul.json` with no repos
  at hand (`--from`). A question ranks by its topic, not the place it names: each word counts by how rare it is on
  the map, words match whole with their endings ("fees", never "feedback"), a name in code reads as words
  (`createOrder` is "create order"), a hyphenated name is one name, and "why" or "not built" asks for a decision or
  a to-do note. A file with no lines to count (a PDF, an image) shows no line count.
- **Talking to an embedded map.** `?embed&host=<origin>` lets the page around the map follow it and steer it with
  window messages: `ready`, `location` and `audio` from the map; `goto`, `tour` and `control` to it.
  `#?tour=<id>&step=<n>&play=1` starts a stop with its narration playing, embedded or not. With `ask=1`, blocks,
  files and functions get **Ask about this**, which hands the thing to the page (an assistant's chat, say) as an
  `ask` message.
- **Acronyms in narration.** The voice spells a word of two to five capitals letter by letter when it has an A or
  cannot be read as a word, with the letter A as "eh" (Kokoro reads a lone A as "uh") and a plural as "I D's";
  letters a sentence already spells get the same. `say_as` still comes first. fraktul's own map pins `HTML`, `GPU`
  and `W A S D` to themselves in `say_as`, so its committed audio stays.
- **A tour in a small frame.** Each stop's diagram is fitted to the area the open tour card leaves, beside it or
  under it, on any page size. On a short page or frame (a fraktul in a chat, 560 pixels tall) the card is tighter
  and the search shares the bar's row; a narrow but wide frame keeps the card over the diagram instead of pushing it
  below the frame, and on a phone the diagram takes the height the card leaves on screen.
- **Tours by section.** A tour's `section:` puts it under that heading in the Tours dialog, which also gets a box
  that filters the tours by title and summary. Each tour remembers, in the browser, the furthest stop reached and
  whether it was finished: the dialog says `3 of 7` or done, and **Continue** goes on from there. With more than twelve
  tours the dialog is an index: the sections down its side to jump to, a count of tours and of those done, and a
  button that continues the last tour left unfinished.
- **Tours from a block.** A block's panel lists the tour stops that show it, under **On tours**, one line per tour
  with its stops as numbers and the tours past eight folded away; a click starts the tour there.
- **Which repo.** In a map of several repos, the panel names the repo of each block, file and function, and search
  results say it too. A long repo title is cut short in the panel, with the whole of it in its tooltip.
- **Search for a big map.** Every word of a query must match, in any order (`version by date`), and words find names
  in camelCase or snake_case (`trace id` finds `traceId()`). A whole word ranks above the same letters starting a
  longer one, tours are found and start when picked, and a note shows the part of its text that matched.
- **Phones.** A note with a long unbroken path wraps instead of widening the Notes list past the screen, and a
  search result's name gets the whole width, with where it is under it.
- **No bytes as text.** A picture, PDF or Word file that a block names is listed with its link, but the build no
  longer reads it as text: its panel showed binary "first lines" and the page and `fraktul.json` carried them.
- **Leaf blocks open where they are drawn.** Opening a block that has no diagram of its own (from a note, a decision
  record's "Where it applies", search, a link) selects its box on the level that shows it, instead of landing on the
  top of the map. A link to a file with no functions shows it in the panel.
- **A folder of a monorepo.** A repo whose `path` is a folder inside a bigger git checkout (`../mono/apps/api`) read
  as empty, so every anchor in it failed the check. Now fraktul reads the files git tracks below that folder, at any
  depth, and source links put the folder back in front of the path. Names with spaces or accents are read as they are.
  Decision records anywhere in the same checkout link to their place in it.
- **Big maps build.** A map whose data was over about 10 MB failed to build: Bascik caps what a build script may put
  in a page. Such a page now loads its data from `fraktul-data.js` beside it. It is a plain script, so the page still
  opens from disk. A smaller map keeps its data inside the page, and `fraktul artifact` always does.
  `FRAKTUL_DATA_FILE=1` uses the file for any map.
- **The map.** One model file (`model.yaml`) describes a system as blocks with plain Mermaid diagrams. A box whose id
  is another block opens that block. Files, functions, who calls whom and the source are read from the code.
- **The check.** `fraktul check` fails on a missing file, function, decision record, diagram box, narration cue or
  tour step, and on a box named a Mermaid keyword (`graph`, `end`, ...), which Mermaid does not draw; it lists the
  files the model does not mention yet.
- **Coverage globs.** `coverage:` and a repo's `include:` are paths from the repo's top folder: `dir/**` and `dir/`
  are every file below `dir`, `*` stays inside one folder, and `*.md` is the top folder only (`**/*.md` is any depth).
  The check names an `include` that matches no file, and a repo with no file to read, with the reason; `--strict`
  fails on both.
- **`fraktul init`.** Writes a starter model from the project's folders that passes the check as written.
- **An agent skill.** `fraktul skill` installs instructions that teach an AI coding assistant to write and update the
  model.
- **Levels.** `kind: system | service | feature` names the level of a block; files and functions come from the code.
- **Traces.** `fraktul traces` reads OpenTelemetry traces (a Jaeger address or OTLP JSON) into `traces.json`. Service
  panels show real traffic, and the check lists calls and services the map does not draw.
- **A demo.** `fraktul example shop` puts a finished map of the OpenTelemetry Demo, with its traces, into a checkout
  of the demo.
- **Big files stay readable.** A file with more than 20 functions is drawn as named groups, with one line between two
  groups and no lines to helpers used everywhere.
- **Tours.** Step-by-step paths with branches, narrated by a local neural voice (Kokoro on MLX, Apple silicon), and
  walkthroughs you record yourself.
- **Narration you commit.** `fraktul voice` speaks again only the steps whose narration or voice changed and deletes
  the audio of removed steps, so `.fraktul/voice/` goes into git and editing one step changes one MP3. The check lists
  narrated steps without an `id`, whose file would be renamed when a step is added before them. The build drops a
  step's audio only when its words changed, so a later fraktul that renders differently keeps committed audio playing.
- **Links to any view.** The address carries the level, the selected box, the tour stop, and 2D or 3D.
- **3D.** The level on screen as a place to walk through, from the ground or a bird's eye.
- **Publishing.** `fraktul build` writes a static folder that loads nothing from a CDN (Mermaid, three.js and the fonts
  ship with fraktul); `fraktul artifact` also writes `artifact.html`, the page as one fragment with Mermaid inside it;
  `FRAKTUL_PUBLIC=1` leaves out the source.
- **Inside an existing site.** A built fraktul works in any folder of a site (`home:` leads its brand back), and
  `?embed` shows it inside a page's iframe in the host's theme, keeping no preferences.
