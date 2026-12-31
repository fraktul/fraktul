---
title: Diagrams that chain
summary: Plain Mermaid flowcharts, with four small conventions that turn boxes into doors.
section: Concepts
---
Every block can carry an ordinary Mermaid flowchart in `diagram:`. fraktul adds no new syntax to Mermaid. It reads the
ids you already write and comments that Mermaid ignores. A block can also show a [sequence](#sequences).

## A block opens on its own level

```yaml
diagram: |
  flowchart TD
    question["Customer asks"] --> api
    api --> billing
```

`api` and `billing` are ids of other blocks, so their boxes get a badge, a hover peek of what's inside, and open on
click. You can leave out their labels; fraktul fills in the block's title. Give a label when you want different words
on the box.

## Making a cheeseburger

The top level has five steps. Open **Turn the grill on** and the last of its seven steps is closing the lid.
The hot grill is the output. Go up to put the burger on it.

```yaml
version: 1
root: burger
repos: {}
nodes:
  burger:
    title: Make a cheeseburger
    inputs: Ingredients
    outputs: Cheeseburger
    sequence: |
      sequenceDiagram
        %% @edge cook
        participant cook as Cook
        participant light as Grill
        participant put as Grate
        %% @inside light
        cook->>light: Cold grill
        light-->>cook: Hot grill
        cook->>put: Add patty
        put-->>cook: Cooking
    diagram: |
      flowchart TD
        light -->|Hot grill| put --> take["Take the burger off the grill"]
        take --> assemble["Assemble"] --> off["Turn the grill off"]
  light:
    title: Turn the grill on
    kind: step
    inputs: Cold grill
    diagram: |
      flowchart TD
        wheel["Wheel the grill out from underneath the patio"] --> hood["Open the hood"]
        hood --> doors["Open the doors underneath"] --> gas["Turn the propane tank on"]
        gas --> close["Close the doors"] --> burners["Turn the burners on to light"]
        burners --> lid["Close the grill lid"]
  put:
    title: Put the burger on the grill
    kind: step
```

On both levels fraktul draws **Start**, the input, the steps, the output and **End**.
An arrow label supplies the output of the block it leaves and the input of the one it reaches.
Use `inputs` and `outputs` on the block for names the arrows leave out. Each takes a name or a list.
If you draw the input or output yourself, beside the start or the end, yours stands.
Repeated names appear once. Without names, fraktul adds nothing. These ends apply to flows you draw.
Generated code diagrams keep just their files, functions and connections.

## Sequences

Use a sequence to follow who asks whom, in what order. Use a flow for choices and the steps of a job.
A block can have either or both. **Flow / Sequence** switches between them. The map remembers the
choice in this browser and includes it in the link. In 3D, open the flat view to read the sequence.

In the burger above, **Grill** opens the local block `light`. **Cook** is outside and stays on the edge.
The comment `%% @inside light` just above the request makes **Cold grill** open that work too.
The reply, **Hot grill**, ends it. Putting the burger on the grill stays upstairs.

- Declare each participant once. Use its block id and optionally `as` followed by a short label.
  With a flow, use its direct children. With only a sequence the participants define the children.
  Mark each outside role with `%% @edge id`. Edges never open.
- Write one labelled request (`->>`) or reply (`-->>`) per line. Reply to the last open request first.
  Put one `%% @inside block` immediately before a request to open the receiver or one of its own steps.
  Give each linked exchange a separate block and a reply. The two labels become its input and output.
- A linked inner sequence starts with the same request from the caller, marked as an edge.
  Use local participants in between and finish with the same reply to the caller.
  Use plain text. Embedded links and other Mermaid commands are outside this subset.

In the [shop checkout](/fraktuls/shop/#checkout?diagram=sequence), checkout reads the cart before payment
and empties it afterwards. These roles belong to the surrounding system. The order is written by hand.
A trace summary counts calls and loses their order.

```yaml
    sequence: |
      sequenceDiagram
        %% @edge cart
        %% @edge checkout
        %% @edge payment
        participant cart as Cart
        participant checkout as Checkout
        participant payment as Payment
        checkout->>cart: Read
        cart-->>checkout: Items
        checkout->>payment: Charge
        payment-->>checkout: Paid
        checkout->>cart: Empty
        cart-->>checkout: Done
```

## Where a step belongs

Each block belongs to the first diagram that reaches it, starting at the top and visiting every diagram
at one depth before the next. Diagram order breaks ties. A plain box local to a diagram can reuse a
local name. A box with `@link` still opens its code.

If you also draw `lid --> put` inside `light`, **To Put the burger on the grill** marks the way out.
It has no badge. Select it and use **Leave this level** to go there. Links, search, tours and embedded
maps use the same breadcrumbs. Old links such as `#light/put` still select the box.

Usually just remove that arrow and label the one above. To show exactly which step hands work off,
write `lid --> put:::handoff`. This keeps the arrow and makes the boundary explicit, as in the shop map.
`fraktul check` warns about an unmarked repeat with its file and line. `--strict` fails on it.
Missing names are suggestions only. The JSON lists are `misplaced` and `missingIO`.

## `block/inner` reaches inside

```yaml
diagram: |
  flowchart LR
    web --> api/charge
```

The edge lands on the `charge` box inside `api` when `api` is drawn open in this diagram, and on `api` itself
otherwise. The check makes sure `api` has a diagram and that it has a box called `charge`.

## `%% @link` opens code

```yaml
diagram: |
  flowchart LR
    charge["Charge the card"] --> policy["Refund policy"]
    %% @link charge src/api/payments.ts#charge
    %% @link policy adr:0007
```

A plain box can open a file (`path`), a function (`path#name`), a file in another repo (`billing:path`) or a decision
record (`adr:0007`). The check verifies every target.

## `%% @expand` builds bigger pictures

```yaml
diagram: |
  flowchart LR
    web --> api --> billing
    %% @expand api
```

Draws `api`'s own diagram inside this one, as a subgraph, when the diagram opens. That's how you compose a large
picture out of small blocks without copying anything. The expanded block must be in this diagram and have a diagram of
its own.

## Below the model

You don't draw the code levels. A block with file or function anchors and no diagram gets a generated one:

- **The block's code:** its files and functions, with imports and calls between them.
- **A file:** its functions and who calls whom, plus the functions it calls in other files.
- **A function:** its callers and callees. The panel shows its source, with each call a link into the function it calls.

None of this is written by hand, so it can't go out of date.

Functions call each other in every direction, so a function's level shows both sides: **who calls it on the left,
what it calls on the right**. Clicking either one swaps the function you are looking at; it does not take you deeper.
The breadcrumbs always say where a function lives (block, file, group, function), not the calls you followed to reach
it, so **Up** takes you to its file however long you have been wandering.

### Big files stay readable

A file with dozens of functions, drawn with every call as a line, is a hairball. fraktul draws a file of more than 20
functions the way a careful person would by hand:

- **The functions are gathered into named groups.** When the file has section headings, the groups are its sections.
  A heading is a comment at the left margin that is a title between rules (`// ───── Drawing ─────`,
  `# ==== Reading files ====`), a `// MARK: Title` line or a `#region Title` line. Without headings, fraktul follows
  the calls: each entry point (a function nothing else in the file calls) owns what only it reaches, and what
  several entry points reach is shared.
- **Two groups are joined by one line**, however many calls there are, drawn heavier when there are four or more.
- **Lines to helpers used all over the file are left out.** They say nothing about the flow. A function's own level
  still shows every caller and every call.

Click a group to open it: its functions and the calls between them, with the rest of the file as single boxes around
it. To get good groups, give a long file a few section headings. They help its human readers too.

## Links to any view

The address bar always says where you are, so any moment of the fraktul can be shared:

| Link | Opens |
|---|---|
| `#check` | The level of the block `check` |
| `#check/refs` | That level, with the box `refs` selected and its details in the panel |
| `#fraktul?tour=how-it-works&step=2` | The second stop of the tour `how-it-works` |
| `#checkout?diagram=sequence` | The checkout sequence |
| `#check?view=3d` | The level in 3D, from the ground |
| `#check?view=3d&cam=bird` | The level in 3D, from a bird's eye |

A block's id is written with `-` for `_`. File, group and function levels have links too: open one and copy the
address. Without `view=3d` a link opens the flat, 2D view.

## Shapes and colours

A box that is a block needs neither: fraktul draws it as what the model says it is. The block's `kind` decides,
whatever words its title has.

| The block is | Drawn as | Colour |
|---|---|---|
| `kind: service` | a hexagon | code |
| `kind: feature` | a rounded box | code |
| `kind: data` | stored data (`bow-rect`, curved sides) | data |
| `kind: data` with a title that says queue, stream or events | a horizontal cylinder | data |
| `kind: person` | a person | a person |
| `kind: step` | a box with double sides if it opens a level, a plain box otherwise | a step |
| `kind: doc` | a document with a wavy bottom | a file |
| `kind: start` or `kind: end` | a terminator (pill) | plain |
| `kind: input` or `kind: output` | a slanted box | plain |
| `kind: decision` | a diamond | plain |
| `kind: manual` | a trapezoid, wide at the top | plain |
| `kind: repo` | a box | a file |
| `kind: component`, `kind: module` or no kind | a box | code |
| `status: external`, whatever its kind | a box | outside |
| `kind: system` | a heavy box | its own |

Write the box by its id alone (`checkout`) or as a plain box (`checkout["Checkout"]`) and it takes that shape and
colour. A Mermaid shape or a class you write yourself is kept, on the box or on a line of its own
(`checkout:::model`, `class checkout model`): `checkout{{"Checkout"}}:::model` stays as written.
The [3D view](/docs/3d-view) draws the same things in full, and the legend under the diagram lists only the shapes
and colours on screen. Dashed outlines mean planned. Clear **Show what is planned** in the legend to
see solid boxes instead. The same setting applies in both views and stays in this browser.

For a local step use [Mermaid shapes](https://mermaid.js.org/syntax/flowchart.html), including
`note@{ shape: doc, label: "Receipt" }` and `pack@{ shape: trap-t, label: "Pack by hand" }`.

Boxes that are not blocks (the steps of a flow) are plain until you say more. Use Mermaid's shapes for them, a
diamond `{ }` for a decision, a cylinder `[( )]` for a database, and add a class to say who or what does the work:

| Class | Use it for |
|---|---|
| `:::model` | a step an AI model takes |
| `:::code` | plain code |
| `:::human` | a person decides or acts |
| `:::data` | stored data |
| `:::ext` | an outside system |

```yaml
diagram: |
  flowchart LR
    ask["Customer"]:::human --> sort["Sort the question"]:::model --> rules[("Rules")]:::data
```

The colours come from the current style and theme, so they work in light and dark. Your own `classDef` lines are
ignored for the same reason. `click` and `linkStyle` lines are dropped too: fraktul wires clicks itself, and
numbered link styles break when diagrams are combined.

## Tips

- Keep each diagram small: five to nine boxes. Put the detail one level down.
- Use the system's own words for labels, and the block's summary for the why.
- Write the direction you prefer. In 2D the map compares both directions at the available size and folds a plain chain into left-to-right rows when that makes small labels easier to read.
