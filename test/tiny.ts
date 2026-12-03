// A tiny map in a temp git repo, for the tests that build one: the shop from the fraktul.json example in the docs.
// Not a test itself (node --test runs only *.test.ts).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const ORDERS = `// Orders: create and look up.
import { charge } from "./pay.ts";

/** Charges, then stores. */
export function createOrder(cart: Cart) {
  charge(cart);
  return save(cart);
}

function save(cart: Cart) {
  return cart;
}
`;

/**
 * Writes the shop into a new git repo and returns the model's path. `repo` is the repo's key: fraktul caches the
 * files of a repo by its key for the life of the process, so each test that builds a map passes its own.
 */
export function tinyShop(repo: string, extra: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "fraktul-shop-"));
  const files: Record<string, string> = {
    "src/api/orders.ts": ORDERS,
    "src/api/pay.ts": "/** Asks the bank. */\nexport function charge(cart: Cart) {\n  return cart;\n}\n",
    "model.yaml": `version: 1
title: Demo shop
brand: Shop
root: shop
include: ["parts/*.yaml"]
repos:
  ${repo}: { path: ".", title: shop }
nodes:
  shop:
    title: Shop
    kind: system
    status: built
    summary: Customers browse, pay and get their order.
    diagram: |
      flowchart LR
        web["Web app"] --> api --> refunds
  refunds:
    title: Refunds
    kind: feature
    status: planned
    summary: Gives the money back when an order is cancelled.
tours:
  - id: one-order
    title: Follow one order
    summary: From the cart to the receipt.
    section: Start here
    steps:
      - id: checkout
        view: shop
        focus: [web, api]
        title: The customer checks out
        text: The web app sends the cart to the API.
        say: "Everything starts when the customer presses pay. [[api]]   The web app sends the cart to the API."
`,
    "parts/api.yaml": `nodes:
  api:
    title: API
    kind: service
    status: built
    summary: Takes orders and payments. A failed payment never leaves a half-made order.
    anchors:
      files: [src/api/orders.ts]
      functions: ["src/api/orders.ts#createOrder"]
    notes:
      - kind: gotcha
        text: The card is charged before the order row is written.
        anchors: ["src/api/orders.ts#createOrder"]
      - kind: question
        text: Should a declined card keep the cart?
`,
    ...extra,
  };
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), text);
  }
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["add", "-A"], { cwd: dir });
  return join(dir, "model.yaml");
}
