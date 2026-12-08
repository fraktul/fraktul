// Build-once script: the whole site's data (model, code, live facts) as one JSON block in the page. A map too big for
// that gets an empty block and a script tag instead, and scripts/copy-media.ts writes the data beside the page
// (src/lib/pagedata.ts says why).
import { html, json } from "@bascik/bascik/html";
import { buildSite } from "../../lib/build.ts";
import { dataFileSrc, fitsInPage } from "../../lib/pagedata.ts";

export default async function () {
  const site = await buildSite();
  const inline = html`<script type="application/json" id="fraktul-data">${json(site)}</script>`;
  if (fitsInPage(String(inline))) return inline;
  return html`<script type="application/json" id="fraktul-data" data-file></script><script src="${dataFileSrc(JSON.stringify(site))}"></script>`;
}
