---
title: Requirements
summary: Say which requirement each block and tour step comes from, and let the check list the ones nobody drew.
section: Guides
---
A map can show a system before it is built: `status: planned` blocks, and a tour for each thing a person wants to get
done, step by step. Such a map is only right if it covers what was asked for. Two things go wrong without anyone
noticing: a requirement that no step shows, and a step that nobody asked for.

Point the model at your requirements, name them on the blocks and steps they lead to, and `fraktul check` lists both.

```yaml
requirements:
  files: [docs/requirements.md]
  needed_on: { tours: ["*"] }

nodes:
  checkout:
    title: Checkout
    kind: feature
    status: planned
    requirements: [REQ-1, REQ-4]

tours:
  - id: pay-by-card
    title: A shopper pays by card
    summary: From the cart to the receipt, and what happens when the bank says no.
    steps:
      - view: checkout
        requirements: [REQ-1]
        title: The shopper presses pay
        text: The shop asks the bank for the money.
```

## Where requirements are written

They stay where they are, in files git tracks. `files` lists them, written like [coverage patterns](/docs/model#coverage):
one long document, a folder of them, or both. A prefix names another repo.

```yaml
requirements:
  files: [docs/requirements.md, "docs/specs/**/*.md", docs/legal.yaml, "design:requirements/*.md"]
  id: "REQ-\\d+"
```

**In Markdown** (`.md`, `.mdx`, `.markdown`), a requirement is an id with its title after it, at the start of a
heading, a list item, a table row, or a paragraph when the id is bold:

```md
## REQ-1: Take a card payment

- **REQ-2** A declined card keeps the cart.

| REQ-3 | Send a receipt |
```

- `id` is the pattern of an id, a regular expression. The default finds `REQ-1`, `REQ-014` and `REQ-PAY-3`. For ids
  such as `R12`, write `id: "R\\d+"`.
- The title is the rest of the heading, the next cell of the row, or the first sentence. A heading with an id alone
  takes the first sentence under it.
- An id anywhere else in the text only mentions a requirement. So does an id alone in a list or a table, and anything
  in a code block or a comment.
- When a document lists its requirements in a table and also gives each a heading, the heading counts. An id with two
  headings, or two rows and no heading, is an error that names both lines.

**In YAML or JSON**, a file is a list, and the ids can be anything without spaces:

```yaml
- id: LEGAL-privacy
  title: Delete a customer's data when they ask
```

## Name them on the map

`requirements` goes on a block or on a tour step, and takes one id or a list. An id that is not in the files fails the
check, and the message names the block or the step:

```text
✗ tour pay-by-card step pay-by-card-1: requirement REQ-9 is not in docs/requirements.md (renamed or removed?)
```

When a file is in a repo that isn't checked out on this machine, the repo is named as not checked, and ids that were
not found are let through.

## The gaps

With `requirements:` in the model, the check says how many are on the map and lists the ones that no block and no step
names. `needed_on` asks for the other side too:

| Field | Which blocks and steps must name a requirement |
|---|---|
| `needed_on.tours` | Every step of these tours, by tour id: `["*"]` for all, `["pay-*", refund]` for some |
| `needed_on.kinds` | Every block of these [kinds](/docs/levels): `[feature]` |

```text
12 requirements: 9 on the map, 1 left off on purpose, 2 not on the map yet
  requirement  REQ-7 Refund part of an order  (docs/requirements.md:48)
  requirement  REQ-11 Gift cards never expire  (docs/requirements.md:71)

No requirement named, where needed_on asks for one (0 blocks, 1 tour step):
  step   pay-by-card stop 3 (pay-by-card-3): The shop offers a loyalty card
```

These are lists, not errors: a map you are still drawing has gaps. With `--strict` they fail the check, like files the
model does not mention.

### Left out on purpose

Some requirements have no place on a map, and some steps come from no requirement. Say why, and they are no longer
gaps:

```yaml
requirements:
  files: [docs/requirements.md]
  needed_on: { tours: ["*"] }
  not_on_map:
    REQ-12: A rule for how the team works, not something the shop does.

tours:
  - id: pay-by-card
    steps:
      - view: shop
        no_requirement: It only says where the story starts.
```

`not_on_map` must name a requirement that exists, that nothing on the map names. `no_requirement` works on a block too.

## On the map

- A block's panel and a tour stop's card list their requirements, each with a link to its line in the source.
- Click one to see every block and every tour stop that names it. A link can open it: `#req%3AREQ-1`.
- A block or stop that should name one and does not says so in a dashed box, and so does a requirement that is not on
  the map yet, so you see the gaps while you step through.
- Search finds requirements by id and by title.
- `live: [requirements]` on a block shows the whole list, with how many places name each one.

On the command line, `fraktul query refund --kind requirement` finds them and `fraktul show REQ-7` prints every place
that names one. The map shows a requirement's id and title, not the rest of its text. For a repo marked `private: true`
it shows only the id.
