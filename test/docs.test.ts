import assert from "node:assert/strict";
import { test } from "node:test";
import { docPage } from "../src/lib/docs.ts";

test("docs: code is coloured, and a Mermaid diagram inside YAML is coloured as Mermaid", () => {
  const page = String(docPage("diagrams"));
  const yaml = page.slice(page.indexOf('class="language-yaml"'));
  assert.match(yaml, /<span style="color:var\(--hl-token-keyword\)">diagram<\/span>/, "a YAML key");
  assert.match(yaml, /<span style="color:var\(--hl-token-keyword\)">flowchart<\/span> <span style="color:var\(--hl-token-constant\)">TD<\/span>/, "the diagram's first line");
  assert.match(yaml, /<span style="color:var\(--hl-token-function\)">--&gt;<\/span> api/, "an arrow, with the box after it left plain");
  const shell = String(docPage("getting-started"));
  assert.match(shell.slice(shell.indexOf('class="language-bash"')), /<span style="color:var\(--hl-token-[a-z-]+\)">/, "shell");
});
