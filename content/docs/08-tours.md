---
title: Tours and narration
summary: Walk someone through the system in writing, or in a real voice spoken on your own Mac.
section: Guides
---
A tour is a path through the fraktul. Each step shows one diagram, highlights a few boxes and shows a short card of text.
Readers open tours from **Tours** in the fraktul's top bar.

## Write a tour

```yaml
tours:
  - id: one-order
    title: Follow one order
    summary: From the cart to the receipt.
    steps:
      - id: checkout
        view: shop
        focus: [web, api]
        title: The customer checks out
        text: The web app sends the cart to the API.
      - id: pay
        view: api
        focus: [charge]
        title: Payment
        text: The API charges the card before anything is stored.
        branches:
          - { label: "Card declined", to: "tour:declined" }
      - view: api
        focus: [store]
        title: The order is stored
        text: Only a paid order is written to the database.
  - id: declined
    title: A declined card
    summary: What happens when payment fails.
    steps:
      - view: api
        focus: [charge]
        title: The card is declined
        text: Nothing is stored, and the customer can try another card.
        next: pay
```

These tours assume `shop`'s diagram has boxes `web` and `api`, and `api`'s diagram has `charge` and `store`. The
branch jumps into the second tour, whose step goes back to `pay` with `next`.

### Sections

A map with many tours, one set per repo or per audience, is easier to pick from in sections. Give a tour a
`section`, and the Tours dialog lists it under that heading:

```yaml
tours:
  - id: one-order
    title: Follow one order
    summary: From the cart to the receipt.
    section: Start here
```

Sections appear in the order the model first names them, and tours keep their model order inside each. Tours without
a section come first, under **Tours**; when no tour has a section there are no headings at all. Each heading says
how many tours it holds and how many you finished. The box at the top of the dialog filters the tours by title and
summary; every word you type must be in one of them, in any order.

With more than twelve tours the dialog becomes an index: the sections are listed down its side (along the top on a
phone) to jump to, a count says how many tours the filter leaves, and a button continues the tour you were on most
recently and have not finished.

The dialog also keeps track of how far you got: a tour you left part way says `3 of 7` and has a **Continue** button
that goes on from the furthest stop you reached, and a tour you finished (with **Finish**, or by listening to its last
stop to the end) is marked done. This is kept in your browser only, one record per map, also when the map is
embedded in another page.

A block's details panel lists the tour stops that show it, **On tours**: every stop whose view is the block's own
diagram, or whose `focus` or narration cues name the block. Each tour is one line with its stops as numbers, and
past eight tours the rest fold away. A click starts that tour at that stop.

### Step fields

| Field | What it does |
|---|---|
| `view` | Required. The block whose diagram is shown. It must have a diagram. |
| `title`, `text` | Required. The card's heading and text. |
| `focus` | Boxes to highlight. `block/inner` highlights a box inside an expanded block. |
| `expand` | Blocks to draw open in this step, so `focus` can reach inside them. |
| `id` | Needed when something jumps to this step, and on a step with `say:`, whose audio file is named after it. Default: `<tour id>-<n>`. Unique across all tours. Letters, digits, `-` and `_`, starting with a letter or digit, like a tour's `id`. |
| `next` | The step that follows. Default: the next one in the list. |
| `branches` | Other ways on: `{ label, to }`, where `to` is a step id or `tour:<id>`. |
| `say` | Narration to speak (below). |
| `screen` | What the person sees here, word for word: a text, or `{ title, text, choices }`. See [A whole journey](#a-whole-journey). |
| `ends` | How the journey is over here, such as `Order placed`. The tour does not go on to the next step in the list. |
| `requirements` | Ids of the requirements this step comes from, or `no_requirement` with the reason it has none. See [Requirements](/docs/requirements). |

The check fails on a missing view, focus box, expanded block, narration cue or target step.

> [!TIP]
> Write a tour for each question people actually ask: "what happens when an order comes in?", "where does this number
> come from?". A tour that follows one piece of data through the system is easier to follow than a tour of components.

### A whole journey

To design something before it is built, write the tour as everything one person can go through to get one thing done,
the ways it goes wrong included. Say who it is `for` and their `goal`, show the `screen` they see, and say where it
`ends`:

```yaml
tours:
  - id: pay-by-card
    title: Pay by card, or not
    summary: One order, whichever way it goes.
    for: A shopper
    goal: Get a telescope sent home
    steps:
      - id: order
        view: shop
        title: The shopper places the order
        text: There is one thing left to press.
        screen: { title: Checkout, text: "Total: $101.96", choices: [Place order] }
        branches: [{ label: The card is refused, to: refused }]
      - id: sent
        view: shop
        title: The order is on its way
        text: The page shows a tracking number.
        ends: Order placed
      - id: refused
        view: shop
        title: The card is refused
        text: The cart is still there.
        screen: "Your card was refused. You have not been charged."
        branches: [{ label: Another card, to: order }]
        ends: Nothing is bought
```

Write the main path first and the side paths after it. `ends` keeps them apart: `sent` does not run on into `refused`.
An ending can still offer a way on, as a branch. Two steps with the same `ends` share one ending.

**Whole journey**, in the Tours dialog and on each stop's card, draws every step, side path and ending in one diagram.
Click a step to stand on it. The panel lists the ways it ends. Another tour is drawn as one box, so the diagram stays
the size of its own journey. A tour with branches gets the diagram too, without any of these fields. A link opens it:
`#journey%3Apay-by-card`.

The words in `screen` are drawn as a plain screen on the card. Its `choices` are a picture of the buttons, not buttons:
use `branches` for where they lead.

Once a tour has an `ends`, the check fails on a step nothing leads to and on one from which no way reaches an end.

## Narration

Give a step `say:` and fraktul can speak it. Write what a guide would say out loud, which is usually more than the card
shows:

```yaml
      - id: checkout
        view: shop
        focus: [web, api]
        title: The customer checks out
        text: The web app sends the cart to the API.
        say: >-
          Everything starts when the customer presses pay. [[web]] The web app sends the cart to the API.
          [[api]] The API charges the card first, so a failed payment never leaves a half-made order.
```

`[[box, other]]` is a **cue**: from that point of the speech, those boxes are highlighted. A cue must name boxes in the
step's `view`, like `focus` does.

## Render the voice

```bash
fraktul voice
```

fraktul speaks every step that has `say:` with Kokoro, a small neural voice model, running locally through MLX. Nothing
is sent anywhere. The first run sets up a Python environment with uv (Python 3.13, mlx-audio and the Kokoro model).

Every sentence is spoken on its own, so captions and cues land exactly on time. Audio goes to `.fraktul/voice/` next to
the model: one MP3 per step, named after the step's `id`, and `voice.json` with the captions and cue times.

A step is spoken again only when what it would sound like changed: its narration, a `say_as` word it uses, the voice,
the model or the speed. Every other step's file is left as it is, and the files of steps you removed are deleted. A run
with nothing changed changes nothing.

> [!WARNING]
> Voice needs a Mac with Apple silicon, [uv](https://docs.astral.sh/uv/) and ffmpeg on the `PATH`. The rest of fraktul
> runs anywhere, and a fraktul without rendered audio simply has no **Listen** button.

### Commit the audio

Commit `.fraktul/voice/` with the model, so everyone who builds the fraktul, CI included, has the narration without a
Mac. Leave out its sentence cache, which only makes speaking faster:

```gitignore
.fraktul/voice/cache/
```

Give every narrated step an `id`. A step without one is named by its position, so adding a step before it renames its
file and every one after it. `fraktul check` lists narrated steps that have no `id`.

After you change narration, run `fraktul voice` and commit what changed with the rest of the change. Editing one step
changes one MP3 and its entry in `voice.json`.

Options: `--tour <id>` renders one tour, `--voice <name>` overrides the voice, `--setup` runs the engine's setup again.

## Voice settings

```yaml
voice: { voice: bf_emma, speed: 1, say_as: { SKU: "S K U", SQL: "sequel" } }

tours:
  - id: one-order
    title: Follow one order
    summary: From the cart to the receipt.
    voice: { voice: am_michael }
    steps:
      - id: o-checkout
        view: shop
        title: The customer checks out
        text: The web app sends the cart to the API.
        say: Everything starts when the customer presses pay.
```

- `voice`: a Kokoro voice such as `af_heart` (the default), `am_michael`, `bf_emma` or `am_fenrir`. Names starting
  with `b` speak British English.
- `speed`: `1` is normal.
- `say_as`: words the voice gets wrong, and how to say them. Set it on the model's `voice:`.
- A tour's own `voice:` overrides the model's for that tour.

Codes like `77427` or `G2212` (an order number, a part number) are read digit by digit. Four-digit years starting with 19 or 20 stay years.

### Acronyms

Kokoro reads a capital A on its own as the article ("uh"), and a spelled plural such as "I Ds" as "I dee ess". So
fraktul spells acronyms for it: a word of two to five capitals is given letter by letter when it has an A (`API` is
said "eh P I", `BAA` "B eh eh") or cannot be read as a word (`CPT`, `HTTP`, `PHI`), and a plural keeps its s with the
last letter (`IDs` is "I D's"). Letters the narration already spells get the same (`B A A`, `I Ds`). Left alone: a
lone `A` (the article), acronyms read as words (`ZEN`, `BRIEF`, `TOML`), and capitals written for weight (`NOT`,
`ALL`, `NO`). `say_as` comes first and what it writes is kept as written, so it is the way to say one any other way:
`{ HIPAA: "hippa", SOW: "S O W", NASA: "nasa" }`.

Rules like this change what a step says, so a fraktul that adds one makes the build leave out audio of steps it
changes until `fraktul voice` speaks them again. To keep committed audio as it is, give the word to `say_as` as
itself (`{ HTML: "HTML" }`) until the tour is voiced again.

## Listening

In the fraktul, **Listen** plays a tour. Captions follow the voice, the highlight moves with the cues, and the tour moves on
by itself, pausing at branches so the listener can choose. **Space** pauses and resumes; the right arrow goes to the
next step.

A link can open a stop of a tour: `#?tour=one-order&step=2`. Add `&play=1` to start it in Listen mode, its
narration playing: `#?tour=one-order&step=2&play=1`. The address does not keep `play`, so a reload does not start
talking. A browser may refuse to start audio before the reader has clicked the page; the stop's play button then
starts it.

The tour card is a small window: drag it by its title bar to wherever it's out of the way (the fraktul remembers where),
fold it to its title bar with **–**, and unfold it with the same button. The voice keeps going while it's folded. In 3D,
the camera follows the tour from block to block.

While the card is open where it was put, each stop's diagram is fitted to the area the card leaves, beside it or under
it, whichever shows the diagram bigger, so the card covers none of it. On a short page or frame (under 680 pixels
tall, like a fraktul in a chat or a docs page) the card is tighter: a long stop's text scrolls inside it and the
**Dive in** buttons share one line. On a phone the card sits under the diagram, and the diagram takes the height the
card leaves on screen; a narrow frame that is wider than it is tall keeps the card over the diagram, as on a wide
screen.

If you change a step's `say:` text, run `fraktul voice` again. Until you do, the build leaves out that step's audio
rather than play what it used to say, and the audio of steps that no longer exist. The build looks only at the words:
audio spoken with `--voice`, or by an older fraktul, still plays.
