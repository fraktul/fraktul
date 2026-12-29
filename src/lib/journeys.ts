// Journeys: a tour written as everything one person can go through to get one thing done. It says who it is `for` and
// their `goal`; a step can show the `screen` that person sees, word for word; and `ends` says how the journey is over
// there, so a side path stops where it stops instead of running on into the next step of the list. The whole journey,
// with its side paths and its ends, is drawn as one diagram from the steps themselves.
//
//   - id: pay-by-card
//     title: Pay by card
//     for: A shopper
//     goal: Get the telescope sent home
//     steps:
//       - { id: pay, view: checkout, title: Pay, text: ..., screen: { title: Checkout, text: "Total: $89", choices: [Pay] },
//           branches: [{ label: Card declined, to: declined }] }
//       - { id: done, view: checkout, title: The receipt, text: ..., ends: Order placed }
//       - { id: declined, view: checkout, title: The bank says no, text: ..., ends: Nothing is bought }

import { labelText, SMALL } from "./mermaid.ts";
import type { Model, Tour, TourStep } from "./model.ts";
import { isMapping } from "./parts.ts";

/** What a person sees at a step: the exact words, with the screen's name and the buttons they can press. */
export type Screen = { title?: string; text: string; choices?: string[] };
export const screenOf = (s: TourStep): Screen | null => (s.screen === undefined ? null : typeof s.screen === "string" ? { text: s.screen } : s.screen);

/** The tour uses something only a journey has. */
export const isJourney = (t: Tour) => t.for !== undefined || t.goal !== undefined || t.steps.some((s) => s.ends !== undefined || s.screen !== undefined);
/** Worth a diagram of its own: it has more than one way through, or says how it ends. */
export const isDrawn = (t: Tour) => t.steps.some((s) => s.ends !== undefined || s.branches?.length);

/** Where a step leads: its `next` or the step after it, unless the journey ends there, then its branches. */
export function waysOn(t: Tour, i: number): { label: string; to: string }[] {
  const s = t.steps[i], on = s.ends !== undefined ? undefined : s.next ?? t.steps[i + 1]?.id;
  return [...(on ? [{ label: "", to: on }] : []), ...(s.branches ?? [])];
}

export function journeyErrors(m: Model): string[] {
  const errors: string[] = [];
  const words = (x: unknown) => typeof x === "string" && !!x.trim();
  const reachedFromOutside = new Set(m.tours.flatMap((t) => t.steps.flatMap((_, i) => waysOn(t, i).map((w) => w.to).filter((to) => !t.steps.some((s) => s.id === to)))));
  for (const t of m.tours) {
    for (const k of ["for", "goal"] as const) if (t[k] !== undefined && !words(t[k])) errors.push(`tour ${t.id}: ${k} must be text`);
    for (const s of t.steps) {
      const where = `tour ${t.id} step ${s.id}`, screen = s.screen as unknown;
      if (s.ends !== undefined && !words(s.ends)) errors.push(`${where}: ends must say how the journey ends there, such as "Order placed"`);
      if (s.ends !== undefined && s.next) errors.push(`${where}: has both ends and next; keep one (a way on from an ending is a branch)`);
      if (screen === undefined || words(screen)) continue;
      if (!isMapping(screen) || !words(screen.text)) { errors.push(`${where}: screen must be the words on it, or { title, text, choices }`); continue; }
      for (const k of Object.keys(screen)) if (!["title", "text", "choices"].includes(k)) errors.push(`${where}: screen "${k}" is not one of title, text, choices`);
      if (screen.title !== undefined && !words(screen.title)) errors.push(`${where}: screen title must be text`);
      if (screen.choices !== undefined && !(Array.isArray(screen.choices) && screen.choices.every(words))) errors.push(`${where}: screen choices must be a list of texts`);
    }
    // Once a tour says how it ends, every step has to lie on a way from the start to an end. Other tours are left alone:
    // a stop nobody reaches may be there on purpose.
    if (!t.steps.some((s) => s.ends !== undefined)) continue;
    const at = new Map(t.steps.map((s, i) => [s.id!, i]));
    const reached = spread(t.steps.flatMap((s, i) => (i === 0 || reachedFromOutside.has(s.id!) ? [i] : [])), (i) => waysOn(t, i).flatMap((w) => at.get(w.to) ?? []));
    const over = t.steps.flatMap((s, i) => { const on = waysOn(t, i); return s.ends !== undefined || !on.length || on.some((w) => !at.has(w.to)) ? [i] : []; });
    const ending = spread(over, (i) => t.steps.flatMap((_, j) => (waysOn(t, j).some((w) => at.get(w.to) === i) ? [j] : [])));
    t.steps.forEach((s, i) => {
      if (!reached.has(i)) errors.push(`tour ${t.id} step ${s.id}: nothing leads to it; name it in a branch or a next`);
      else if (!ending.has(i)) errors.push(`tour ${t.id} step ${s.id}: no way on from it reaches an end`);
    });
  }
  return errors;
}
/** Everything reached from `from` by going `on` and on. */
function spread(from: number[], on: (i: number) => number[]): Set<number> {
  const seen = new Set(from), queue = [...from];
  while (queue.length) for (const n of on(queue.shift()!)) if (!seen.has(n)) { seen.add(n); queue.push(n); }
  return seen;
}

/** The whole journey as Mermaid lines: a box for each step, a pill for the person and for each end. */
export function journeyDiagram(t: Tour, tours: Tour[]): { body: string[]; targets: Record<string, string> } {
  const body: string[] = [], targets: Record<string, string> = {};
  const at = new Map(t.steps.map((s, i) => [s.id!, `s${i + 1}`]));
  if (t.for) body.push(`who(["${labelText(t.for)}${t.goal ? `<br/>${SMALL}${labelText(t.goal)}` : ""}"]):::human`);
  t.steps.forEach((s, i) => { body.push(`s${i + 1}["${i + 1}. ${labelText(s.title)}"]`); targets[`s${i + 1}`] = `stop:${s.id}`; });
  // Another tour is one box, opened from there: this picture stays the size of its own tour.
  const others = new Map<string, string>(), ends = new Map<string, string>();
  const box = (to: string) => {
    if (at.has(to)) return at.get(to)!;
    const known = others.get(to);
    if (known) return known;
    const id = `o${others.size + 1}`, step = tours.flatMap((x) => x.steps.map((s) => ({ x, s }))).find((v) => v.s.id === to);
    const tour = to.startsWith("tour:") ? tours.find((x) => `tour:${x.id}` === to) : step?.x;
    others.set(to, id);
    targets[id] = tour && isDrawn(tour) ? `journey:${tour.id}` : step ? `stop:${to}` : `stop:${tour?.steps[0]?.id}`;
    body.push(`${id}[["${labelText(tour?.title ?? to)}<br/>${SMALL}${step ? labelText(step.s.title) : "another tour"}"]]`);
    return id;
  };
  const end = (name: string) => {
    if (!ends.has(name)) { const id = `e${ends.size + 1}`; ends.set(name, id); body.push(`${id}(["${labelText(name)}"]):::focus`); targets[id] = `end:${t.id}:${name}`; }
    return ends.get(name)!;
  };
  if (t.for) body.push("who --> s1");
  t.steps.forEach((s, i) => {
    const on = waysOn(t, i);
    if (s.ends !== undefined) body.push(`s${i + 1} --> ${end(s.ends)}`);
    else if (!s.next && i === t.steps.length - 1) body.push(`s${i + 1} --> ${end("The end")}`);
    for (const w of on) body.push(w.label ? `s${i + 1} -->|"${labelText(w.label)}"| ${box(w.to)}` : `s${i + 1} --> ${box(w.to)}`);
  });
  return { body, targets };
}
