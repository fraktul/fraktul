# Can one message open a smaller sequence?

Follow a request from the first message to its reply. Open one exchange to see what happens inside it and stop at its result.

**Build the written sequence first, with participant links.** It answers who called whom and in what order.
Add message links next, once the map can check their boundaries. Keep trace replay experimental.

## Try it offline

Open any file directly. Each starts at Shop checkout. Choose Cheeseburger to switch examples.
The pages use the built map's `example-dist/vendor/mermaid.min.js`, falling back to the same file in the checkout's installed Mermaid.
No server or new dependency is needed.

| File | What to look for |
| --- | --- |
| [Plain](plain.html) | A Mermaid sequence on one level. Check card comes before Charge. Both go to Bank. |
| [Drill](drill.html) | Bank and Grill open their block summaries. Charge and Turn grill on open their own exchanges. Up or Escape returns. |
| [Trace](trace.html) | The same calls in time order. End gives the span duration. A span ending cannot tell us whether the reply said Paid. |

The level title and arrows matter every time. Sometimes readers switch examples, open underlined details or go up.
The key explains the marks. Leave out the rest of the map controls.

## Measurements · December 30, 2026

Run `node docs/poc/sequence/measure.mjs` from the repository root. It runs the map's Mermaid 13.0.0 bundle in Node,
checks the generated files and tests the two ends, direction and arrowhead of every message. Use `--write` to regenerate the pages.
Use `--browser` for offline Playwright checks in both themes from 360 to 7680 px, including clicks, keyboard, overlap and fit.
Chromium could not start in the sandbox. These are SVG dimensions and calculated colors. Browser checks and visual review remain unrun.

| Three participants per view | Arrows | 360 px page | 1440 px page |
| --- | ---: | ---: | ---: |
| Checkout, plain and drill | 6 | 302 × 363 | 576 × 363 |
| Cheeseburger, plain and drill | 10 | 329 × 550 | 576 × 550 |
| Inside Charge | 4 | 286 × 270 | 576 × 270 |
| Inside Turn grill on | 10 | 330 × 550 | 576 × 550 |
| Checkout from spans | 6 | 310 × 363 | 576 × 363 |
| Cheeseburger from spans | 10 | 307 × 550 | 576 × 550 |

Both default diagrams were 650 px wide. Fitting one into 336 px would shrink 16 px text to 8.3 px.
Below 600 px the pages narrow boxes and gaps instead. All six kept 16 px text. Allow horizontal scrolling for longer labels.
Mermaid's actor and signal CSS variables follow the system theme here. Use the map's theme tokens in the product.
Minimum calculated contrast across text, links and lines on both surfaces was 6.08:1 light and 6.09:1 dark.

**Which clicks survive an edit?** With mirrored footers off, each box has one `g.actor-top[data-id]`.
All three checkout ids survived inserting a call. Each `g.message` groups the label, line and arrowhead.
Its id counts calls in one direction. Inserting Verify moved Charge from `m:Checkout>Bank#2` to `m:Checkout>Bank#3`.
Both sizes gave the same ids. The experiment resolves a unique request when generating the page and checks the label before binding.
Never save the SVG id as a destination.

**Can a summary give the order?** The script feeds invented OTLP through [spansOf and summarize](../../../src/lib/traces.ts).
It pairs each server span with its parent in one trace and sorts starts and ends before aggregation.
Four checkout spans and six burger spans each boiled down to two service pairs.
Swapping Check card and Charge produced identical [summaries](../../../content/docs/11-traces.md) and different sequences.
The script rejects missing parents, mixed traces and tied event times. Keep raw spans out of the map.

## Smallest change

Add an optional Mermaid string beside `diagram:` on a block. Keep the flow as the source of local membership.
A sequence can show just the participants needed for one exchange.

```yaml
sequence: |
  sequenceDiagram
    participant Checkout
    participant Bank
    Checkout->>Bank: Charge
    Bank-->>Checkout: Paid
```

- Start with declared participants, calls and replies. Have `check` require distinct ids for direct blocks on this level or named boundary roles. Only local blocks open. Reject undeclared ends, missing labels, unmatched replies and embedded links.
- Later, put `%% @inside charge` immediately before a request. Resolve the marker at build time. Require a unique child owned by the receiver. Reject cycles, ambiguous matches and jumps to siblings or ancestors.
- Match the child's first input and last reply to the parent exchange. The caller is an inert edge only at those ends. Check every middle message against the child's own blocks. The tests reject Board, Cook and a missing end inside grill setup. Grill ready ends the view. Adding the patty belongs upstairs.
- Use a sequence for repeated calls, waits and replies. Use a flow for cooking steps, decisions and alternate endings. Keep start, end and data shapes in flows. Dashed sequence arrows mean replies in written examples, never build status.
- In 3D keep the same blocks in place. Open the flat sequence in the existing panel with the same selection and Up path. Skip a second world, animated timelines, a new diagram language and any replay inferred from aggregate counts.

## Map controls

Readers come to follow one exchange or one flow. They need to see the first step or message first,
then an unbroken path to the result. They read the arrows every time. Sometimes they open a block
or message, go up, switch between Flow and Sequence, or change the zoom. They rarely need the key
or the planned outlines setting. Keep hints clear of the key, let the sky take clicks through it,
and leave the switch out when there is only one choice.
