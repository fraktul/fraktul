// Run with --write to refresh the three offline files. No product code loads this.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { runInNewContext, Script } from 'node:vm'
import { html, json } from '@bascik/bascik/html'
import { spansOf, summarize } from '../../../src/lib/traces.ts'
import { VENDORED, vendorSource } from '../../../src/lib/vendor.ts'

const here = name => new URL(name, import.meta.url)
const roots = {
  shop: { title: 'Shop checkout', source: `sequenceDiagram
participant Cart
participant Checkout
participant Bank
Cart->>Checkout: Send cart
Checkout->>Bank: Check card
Bank-->>Checkout: Valid
Checkout->>Bank: Charge
Bank-->>Checkout: Paid
Checkout-->>Cart: Receipt` },
  burger: { title: 'Cheeseburger', source: `sequenceDiagram
participant Grill
participant Cook
participant Board
Cook->>Grill: Turn grill on
Grill-->>Cook: Grill ready
Cook->>Grill: Add patty
Grill-->>Cook: Cooking
Cook->>Grill: Lift patty
Grill-->>Cook: Patty off
Cook->>Board: Assemble
Board-->>Cook: Burger ready
Cook->>Grill: Turn grill off
Grill-->>Cook: Grill off` }
}

// The caller appears only at the boundary. Neither child gets a link table.
const drill = {
  shop: { ...roots.shop, block: 'Bank', summary: 'Checks the card and records the payment against the account.',
    inside: { title: 'Charge', source: `sequenceDiagram
participant Checkout
participant Ledger
participant Account
Checkout->>Ledger: Charge
Ledger->>Account: Debit
Account-->>Ledger: Updated
Ledger-->>Checkout: Paid` } },
  burger: { ...roots.burger, block: 'Grill', summary: 'Uses gas burners to heat the grate. The lid holds the heat in.',
    inside: { title: 'Turn grill on', source: `sequenceDiagram
participant Cook
participant Setup
participant GrillParts as Parts
Cook->>Setup: Turn grill on
Setup->>GrillParts: Roll grill out
Setup->>GrillParts: Open hood
Setup->>GrillParts: Open doors
Setup->>GrillParts: Open valve
Setup->>GrillParts: Close doors
Setup->>GrillParts: Light burners
Setup->>GrillParts: Close lid
GrillParts-->>Setup: Lid closed
Setup-->>Cook: Grill ready` } }
}

// Simulated OTLP. Each row gives service, operation, parent, start and end in ms.
// Deliberately out of time order. No Mermaid, payloads or invented reply names.
const fixtures = {
  shop: [['Cart','Buy',null,1,40], ['Checkout','Send cart',0,2,38],
    ['Bank','Charge',1,16,22], ['Bank','Check card',1,4,10]],
  burger: [['Cook','Make burger',null,1,80], ['Grill','Turn grill off',0,66,70],
    ['Board','Assemble',0,52,60], ['Grill','Lift patty',0,42,47],
    ['Grill','Add patty',0,19,24], ['Grill','Turn grill on',0,4,14]]
}
function read(rows) {
  return spansOf({ resourceSpans: rows.map(([service, name, parent, start, end], i) => ({
    resource: { attributes: [{ key: 'service.name', value: { stringValue: service } }] },
    scopeSpans: [{ spans: [{ traceId: 'sample', spanId: String(i), parentSpanId: parent?.toString(),
      kind: 2, name, startTimeUnixNano: String(start * 1e6), endTimeUnixNano: String(end * 1e6) }] }]
  })) })
}
function sequence(spans) {
  const byId = new Map(spans.map(s => [s.id, s]))
  assert.equal(new Set(spans.map(s => s.trace)).size, 1)
  assert.equal(byId.size, spans.length)
  assert.equal(spans.filter(s => !s.parent).length, 1)
  const events = []
  for (const s of spans) {
    if (!s.parent) continue
    const p = byId.get(s.parent)
    assert(p && s.kind === 'server' && p.service !== s.service && s.ms > 0)
    assert(p.start < s.start && s.start + s.ms < p.start + p.ms)
    events.push([s.start, p.service, s.service, '->>', s.name],
      [s.start + s.ms, s.service, p.service, '-->>', 'End ' + s.ms + ' ms'])
  }
  events.sort((a,b) => a[0] - b[0])
  assert.equal(new Set(events.map(e => e[0])).size, events.length)
  // Put the shared service between its two neighbours in these three-lane examples.
  const lanes = [...new Set(events.flatMap(([,a,b]) => [a,b]))]
  const root = spans.find(s => !s.parent)
  if (spans.filter(s => s.parent === root.id).length > 1)
    [lanes[0], lanes[1]] = [lanes[1], lanes[0]]
  return ['sequenceDiagram', ...lanes.map(x => 'participant ' + x),
    ...events.map(([,a,b,arrow,label]) => a + arrow + b + ': ' + label)].join('\n')
}
const traces = {}
for (const [key, rows] of Object.entries(fixtures)) {
  const spans = read(rows)
  traces[key] = { title: roots[key].title, source: sequence(spans) }
  const calls = source => source.split('\n').filter(line => /^\w+->>/.test(line))
  assert.deepEqual(calls(traces[key].source), calls(roots[key].source))
  const summary = summarize(spans, key)
  console.log(key, spans.length, 'spans,', summary.edges.length, 'summary edges')
}
const swap = read(fixtures.shop)
;[swap[2].start, swap[3].start] = [swap[3].start, swap[2].start]
assert.deepEqual(summarize(swap, 'shop'), summarize(read(fixtures.shop), 'shop'))
assert.notEqual(sequence(swap), traces.shop.source)
assert.throws(() => sequence(swap.slice(1)))
assert.throws(() => sequence([...swap, { ...swap[2], trace: 'other' }]))

const sizes = {
  compact: { width: 68, actorMargin: 17, diagramMarginX: 5 },
  wide: { width: 144, actorMargin: 62, diagramMarginX: 10 }
}
const config = size => ({ startOnLoad: false, securityLevel: 'strict', theme: 'base',
  sequence: { ...size, height: 52, mirrorActors: false, useMaxWidth: false } })

const built = here('../../../example-dist/vendor/mermaid.min.js')
const bundle = existsSync(built) ? built : vendorSource(VENDORED.find(v => v.pkg === 'mermaid'))
const context = { console, TextEncoder, TextDecoder, URL, setTimeout, clearTimeout, structuredClone }
runInNewContext(readFileSync(bundle, 'utf8'), context)
const m = context.mermaid
const render = async source => (await m.render('sample', source)).svg
const ids = (svg, cls) => [...svg.matchAll(new RegExp('<g class="' + cls + '" data-id="([^"]+)"','g'))]
  .map(match => match[1].replaceAll('&gt;', '>'))
const pages = { plain: roots, drill, trace: traces }
m.initialize({ startOnLoad: false, theme: 'base' })
for (const level of Object.values(roots)) {
  const svg = await render(level.source)
  const width = Number(svg.match(/viewBox="[^"]+ (\d+) \d+"/)[1])
  console.log(level.title, 'default width', width, 'fit at 360:', (16 * 336 / width).toFixed(1), 'px')
}
const cases = { ...roots, charge: drill.shop.inside, setup: drill.burger.inside, cartTrace: traces.shop, grillTrace: traces.burger }
for (const [name, level] of Object.entries(cases)) {
  const groups = []
  for (const [mode,size] of Object.entries(sizes)) {
    m.initialize(config(size))
    const svg = await render(level.source)
    const actors = ids(svg, 'actor-top'), messages = ids(svg, 'message')
    const calls = [...level.source.matchAll(/^(\w+)(--?>>)(\w+): (.+)$/gm)]
    assert.deepEqual(actors, [...level.source.matchAll(/^participant (\w+)/gm)].map(x => x[1]))
    assert.equal(messages.length, calls.length)
    assert.equal(new Set(messages).size, calls.length)
    assert.equal(svg.match(/class="arrowhead"/g)?.length, calls.length)
    const x = new Map([...svg.matchAll(/class="actor-line" data-id="(\w+)" x1="([^"]+)"/g)].map(a => [a[1],+a[2]]))
    const lines = [...svg.matchAll(/class="messageLine(\d)"[^>]* x1="([^"]+)" y1="([^"]+)" x2="([^"]+)"/g)]
    assert.equal(lines.length, calls.length)
    calls.forEach(([,a,arrow,b],i) => {
      const [,reply,start,y,end] = lines[i]
      assert.equal(+reply, Number(arrow === '-->>'))
      assert(Math.abs(x.get(a)-start) <= 5 && Math.abs(x.get(b)-end) <= 5)
      assert(!i || y - lines[i-1][3] >= 44)
    })
    const [,width,height] = svg.match(/width="(\d+)" height="(\d+)"/)
    assert(+width <= (mode === 'compact' ? 336 : 576))
    assert.match(svg,/--mermaid-signalTextColor/)
    assert.match(svg,/--mermaid-actorBkg/)
    assert.match(svg,/--mermaid-fontSize,16px/)
    console.log(name, mode, width + '×' + height, actors.length, 'boxes,', messages.length, 'arrows')
    groups.push({ actors, messages })
  }
  assert.deepEqual(groups[0],groups[1])
}
const before = roots.shop.source
const after = before.replace('Checkout->>Bank: Check card', 'Checkout->>Bank: Verify\nCheckout->>Bank: Check card')
for (const source of [before,after]) {
  const svg = await render(source)
  assert.deepEqual(ids(svg,'actor-top'), ['Cart','Checkout','Bank'])
  const target = bind({ ...drill.shop, source }, ['Ledger','Account'])
  const charge = svg.match(/class="messageText" data-id="([^"]+)"[^>]*>Charge<\/text>/)
  assert.equal(charge[1].replace('&gt;', '>'), target)
  assert.equal(ids(svg,'message')[source === before ? 3 : 4], target)
  console.log('Charge', target)
}

// For the straight calls here, the reply immediately follows the marked request.
function bind(level, local) {
  const rows = source => source.split('\n').slice(1).filter(line => !line.startsWith('participant ')).map(line => {
    const message = line.match(/^(\w+)(--?>>)(\w+): (.+)$/)
    assert(message, 'Expected two ends and a label')
    return message.slice(1)
  })
  const outer = rows(level.source)
  const match = ([,arrow,to,text]) => arrow === '->>' && to === level.block && text === level.inside.title
  assert.equal(outer.filter(match).length, 1)
  const index = outer.findIndex(match)
  const [caller,,,input] = outer[index]
  const [from,arrow,to,output] = outer[index+1]
  assert.deepEqual([from,arrow,to], [level.block,'-->>',caller])
  const inner = rows(level.inside.source)
  assert.deepEqual(inner[0], [caller,'->>',local[0],input])
  assert.deepEqual(inner.at(-1), [local[0],'-->>',caller,output])
  assert.deepEqual([...level.inside.source.matchAll(/^participant (\w+)/gm)].map(x => x[1]), [caller,...local])
  for (const [a,,b] of inner.slice(1,-1)) assert(local.includes(a) && local.includes(b))
  const n = outer.slice(0,index+1).filter(([a,,b]) => a === caller && b === level.block).length
  return 'm:' + caller + '>' + level.block + (n > 1 ? '#' + n : '')
}
drill.shop.target = bind(drill.shop, ['Ledger','Account'])
drill.burger.target = bind(drill.burger, ['Setup','GrillParts'])
for (const level of Object.values(drill)) {
  const svg = await render(level.source)
  assert(ids(svg,'actor-top').includes(level.block))
  assert(ids(svg,'message').includes(level.target))
}
for (const bad of ['Board','Cook','']) {
  const copy = structuredClone(drill.burger)
  copy.inside.source = copy.inside.source.replace('GrillParts: Close lid', bad + ': Close lid')
  assert.throws(() => bind(copy, ['Setup','GrillParts']))
}

function page(kind, data) {
  const key = kind === 'trace' ? 'Solid arrows show calls. Dashed arrows mark span ends in milliseconds, without a reply value.'
    : 'Solid arrows show requests. Dashed arrows show replies.'
  return String(html`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>fraktul · ${kind} sequence</title>
<style>
:root { color-scheme: light; --paper:#ffffff; --ink:#111215; --line:#5b5e66; --link:#1d4fd8; --box:#f0f9ff }
@media (prefers-color-scheme:dark) {
  :root { color-scheme: dark; --paper:#17171a; --ink:#ededef; --line:#a0a1a8; --link:#60a5fa; --box:#13233f }
}
body { background:var(--paper); color:var(--ink); font:16px/1.5 system-ui,sans-serif; margin:20px auto; max-width:576px; padding:0 12px }
header { display:flex; align-items:center; justify-content:space-between; gap:8px }
h1 { font-size:clamp(19px,5vw,26px); letter-spacing:-.03em; margin:0 }
button { border:0; font:inherit; font-size:14px; background:none; color:var(--link); min-height:44px; min-width:44px; white-space:nowrap }
section { overflow:auto; margin-top:12px }
svg { display:block; margin:auto; --mermaid-actorBkg:var(--box); --mermaid-actorBorder:var(--line);
  --mermaid-actorTextColor:var(--ink); --mermaid-actorLineColor:var(--line);
  --mermaid-signalTextColor:var(--ink); --mermaid-signalColor:var(--ink) }
button, [role=button] { cursor:pointer }
button, [role=button] text { text-decoration:underline; text-underline-offset:3px; fill:var(--link) }
:focus-visible { outline:2px solid var(--link); outline-offset:2px }
h1:focus { outline:none }
footer { font-size:14px; color:var(--line); margin-top:12px }
</style>
<main>
<header><h1 tabindex="-1">Shop checkout</h1><button type="button">Cheeseburger</button></header>
<section aria-live="polite">Loading the diagram…</section>
<footer>Boxes are participants. Read down each vertical line. ${key}${kind === 'drill' ? html`<span> Underlined names open details.</span>` : ''}</footer>
</main>
<script type="application/json">${json({data,compact:config(sizes.compact),wide:config(sizes.wide)})}</script>
<script src="../../../example-dist/vendor/mermaid.min.js"></script>
${kind === 'drill' ? html`<script>
function wire(level) {
  const actor = board.querySelector('g.actor-top[data-id="' + level.block + '"]')
  const request = [...board.querySelectorAll('g.message')].find(g => g.dataset.id === level.target)
  if (!actor || request?.querySelector('text')?.textContent !== level.inside.title)
    throw Error('The block or request changed. Recheck the diagram.')
  board.querySelector('svg').setAttribute('role','group')
  for (const [group, child] of [[actor,{title:level.block, summary:level.summary}], [request,level.inside]]) {
    const box = group.getBBox()
    const hit = document.createElementNS('http://www.w3.org/2000/svg','rect')
    for (const [attr,value] of Object.entries({x:box.x,y:box.y-(group === actor ? 0 : 5),width:box.width,height:Math.max(44,box.height),fill:'transparent'}))
      hit.setAttribute(attr,value)
    group.append(hit)
    group.setAttribute('role','button')
    group.setAttribute('aria-label','Open ' + child.title)
    group.setAttribute('tabindex','0')
    group.onclick = () => show(child)
    group.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(child) }
    }
  }
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && current !== root) show(root) })
</script>` : ''}
<script>
const {data, compact, wide} = JSON.parse(document.querySelector('script[type="application/json"]').textContent)
const narrow = matchMedia('(max-width:599px)')
const title = document.querySelector('h1'), board = document.querySelector('section')
const button = document.querySelector('button'), key = document.querySelector('footer')
let root = data.shop, current = root, revision = 0
button.onclick = () => {
  if (current === root) root = root === data.shop ? data.burger : data.shop
  show(root)
}
async function show(level, focus = true) {
  const id = ++revision
  current = level
  title.textContent = level.title
  if (focus) title.focus()
  button.textContent = level !== root ? 'Up' : root === data.shop ? data.burger.title : data.shop.title
  key.hidden = !level.source
  if (key.lastElementChild) key.lastElementChild.hidden = !level.inside
  board.textContent = level.source ? 'Loading the diagram…' : level.summary
  if (!level.source) return
  try {
    mermaid.initialize(narrow.matches ? compact : wide)
    const {svg} = await mermaid.render('level' + id, level.source)
    if (id !== revision) return
    board.innerHTML = svg
    if (level.inside) wire(level)
  } catch (error) {
    if (id === revision) board.textContent = 'Cannot draw this sequence. ' + error.message
  }
}
narrow.onchange = () => show(current,false)
if (typeof mermaid !== 'undefined') show(root,false)
else {
  const local = document.createElement('script')
  local.src = '../../../node_modules/mermaid/dist/mermaid.min.js'
  local.onload = () => show(current,false)
  local.onerror = () => { board.textContent = 'Mermaid is missing. Open this file beside a built example map.' }
  document.head.append(local)
}
</script>
</html>
`)
}
for (const [kind,data] of Object.entries(pages)) {
  const file = here(kind + '.html')
  const result = page(kind,data)
  for (const script of result.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Script(script[1])
  if (process.argv.includes('--write')) writeFileSync(file,result)
  assert.equal(readFileSync(file,'utf8'),result, 'Refresh ' + kind + ' with --write')
}

// Contrast from the actual stylesheet. Browser paint and interaction are separate tests.
function luminance(hex) {
  return hex.slice(1).match(/../g).reduce((sum,byte,i) => {
    const c = parseInt(byte,16)/255
    return sum + [0.2126,0.7152,0.0722][i] * (c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4)
  },0)
}
for (const [,theme,rule] of page('plain',roots).matchAll(/:root \{ color-scheme: (\w+); ([^}]+)/g)) {
  const colors = Object.fromEntries([...rule.matchAll(/--(\w+):(#[a-f\d]+)/g)].map(([,k,v]) => [k,luminance(v)+.05]))
  const ratios = ['paper','box'].flatMap(bg => ['ink','line','link'].map(fg => colors[fg]/colors[bg]))
  const minimum = Math.min(...ratios.map(r => Math.max(r,1/r)))
  assert(minimum >= 4.5)
  console.log(theme, 'minimum contrast', minimum.toFixed(2))
}

if (process.argv.includes('--browser')) {
  const { chromium } = await import('@playwright/test')
  const browser = await chromium.launch()
  try {
    for (const colorScheme of ['light','dark']) {
      const tab = await browser.newPage({ colorScheme, offline: true })
      tab.setDefaultTimeout(4000)
      const errors = []
      tab.on('pageerror', e => errors.push(e.message))
      tab.on('request', req => { if (!req.url().startsWith('file:')) errors.push(req.url()) })
      const board = tab.locator('section')
      async function inspect(level) {
        await board.locator('svg').waitFor()
        const result = await board.evaluate(section => {
          const svg = section.querySelector('svg')
          const texts = [...svg.querySelectorAll('text')]
          const rect = el => el.getBoundingClientRect()
          const bounds = rect(svg)
          return {
            background: getComputedStyle(document.body).backgroundColor,
            fill: getComputedStyle(svg.querySelector('rect.actor')).fill,
            fits: document.documentElement.scrollWidth <= innerWidth && section.scrollWidth <= section.clientWidth,
            labels: texts.every(el => {
              const r = rect(el)
              return r.left >= bounds.left && r.right <= bounds.right && r.top >= bounds.top && r.bottom <= bounds.bottom &&
                !texts.some(other => other !== el && rect(other).left < r.right && rect(other).right > r.left &&
                  rect(other).top < r.bottom && rect(other).bottom > r.top)
            }),
            targets: [...document.querySelectorAll('button,[role=button]')].every(el => rect(el).height >= 44 && rect(el).width >= 44),
            messages: [...svg.querySelectorAll('.messageText')].map(el => el.textContent)
          }
        })
        assert(result.fits && result.labels && result.targets, JSON.stringify(result))
        assert.equal(result.background, colorScheme === 'dark' ? 'rgb(23, 23, 26)' : 'rgb(255, 255, 255)')
        assert.equal(result.fill, colorScheme === 'dark' ? 'rgb(19, 35, 63)' : 'rgb(240, 249, 255)')
        assert.deepEqual(result.messages, [...level.source.matchAll(/>>\w+: (.+)$/gm)].map(m => m[1]))
      }
      for (const width of [360,375,480,598,599,600,601,768,1024,1440,1920,2560,3840,7680]) {
        await tab.setViewportSize({width,height:900})
        for (const [kind,data] of Object.entries(pages)) {
          await tab.goto(here(kind + '.html').href)
          for (const level of Object.values(data)) {
            await inspect(level)
            if (level.inside) {
              await tab.getByRole('button',{name:'Open ' + level.block}).click()
              assert.equal(await board.textContent(),level.summary)
              await tab.keyboard.press('Escape')
              await tab.getByRole('button',{name:'Open ' + level.inside.title}).press('Enter')
              await inspect(level.inside)
              assert.equal(await board.locator('[role=button]').count(),0)
              await tab.getByRole('button',{name:'Up'}).click()
              await inspect(level)
            }
            if (level === data.shop) await tab.getByRole('button',{name:'Cheeseburger'}).click()
          }
        }
      }
      assert.deepEqual(errors,[])
      await tab.close()
    }
  } finally { await browser.close() }
}
