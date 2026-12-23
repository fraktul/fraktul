import assert from "node:assert/strict";
import { test } from "node:test";
import { docPage, plainText } from "../src/lib/docs.ts";

test("docs: code is coloured, and a Mermaid diagram inside YAML is coloured as Mermaid", () => {
  const page = String(docPage("diagrams"));
  const yaml = page.slice(page.indexOf('class="language-yaml"'));
  assert.match(yaml, /<span style="color:var\(--hl-token-keyword\)">diagram<\/span>/, "a YAML key");
  assert.match(yaml, /<span style="color:var\(--hl-token-keyword\)">flowchart<\/span> <span style="color:var\(--hl-token-constant\)">TD<\/span>/, "the diagram's first line");
  assert.match(yaml, /<span style="color:var\(--hl-token-function\)">--&gt;<\/span> api/, "an arrow, with the box after it left plain");
  const shell = String(docPage("getting-started"));
  assert.match(shell.slice(shell.indexOf('class="language-bash"')), /<span style="color:var\(--hl-token-[a-z-]+\)">/, "shell");
});

test("docs: plain text of a heading drops every tag and decodes each entity once", () => {
  assert.equal(plainText("The <code>check</code> &amp; the <em>build</em>"), "The check & the build");
  // Stripping one tag must not leave another put together from its pieces.
  for (const h of ["a <scr<b>ipt>alert(1)</scr</b>ipt> b", "<<b>script>x</script>", "<scr<script>ipt>x"]) assert.doesNotMatch(plainText(h), /<[^>]+>/, h);
  // Text that was itself about an entity stays text: one level of decoding, not two.
  assert.equal(plainText("write &amp;lt; for a less-than sign"), "write &lt; for a less-than sign");
  assert.equal(plainText("a &lt;b&gt; &quot;c&quot; &#39;d&#39;"), `a <b> "c" 'd'`);
});
