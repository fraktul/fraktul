// The shape of what an included model file holds, checked before anything in it merges (see readIncluded in
// model.ts). Its own file because model.ts is at the size where fraktul's own map would start drawing it as groups.

export const isMapping = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
/** A part's mapping, or {} with an error when it is something else. Left out (or empty) is fine. */
export function mappingOf(x: unknown, error: string, errors: string[]): Record<string, unknown> {
  if (x === undefined || x === null) return {};
  if (isMapping(x)) return x;
  errors.push(error);
  return {};
}
/** A part's list, or [] with an error when it is something else. */
export function listOf(x: unknown, error: string, errors: string[]): any[] {
  if (x === undefined || x === null) return [];
  if (Array.isArray(x)) return x;
  errors.push(error);
  return [];
}
/** Why a tour from a part cannot be merged yet, or null. loadModel walks every step, so each must be a mapping. */
export function tourShape(t: unknown, i: number): string | null {
  if (!isMapping(t)) return `tour ${i + 1} is not a mapping (id, title, steps), so it is left out`;
  const name = t.id === undefined ? `tour ${i + 1}` : `tour "${String(t.id)}"`;
  if (!Array.isArray(t.steps)) return `${name} has no steps list yet, so it is left out`;
  const s = t.steps.findIndex((x) => !isMapping(x));
  return s < 0 ? null : `${name} step ${s + 1} is not a mapping (view, title, text), so the tour is left out`;
}
