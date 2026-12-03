/**
 * The leaderboard class/spec multi-select, kept in the URL as ?class=8,11&spec=priest-holy.
 * A picked class stands for all of its specs. Clicking a spec of a picked class drops just that
 * spec (the class turns into its other specs); picking every spec of a class collapses back to
 * the class. Pure functions, so the picker's links are computed on the server.
 */

export type Selection = { classIds: number[]; specKeys: string[] };
export type PickableSpec = { key: string; classId: number };

export const EMPTY: Selection = { classIds: [], specKeys: [] };

export function parseSelection(classParam: string | undefined, specParam: string | undefined, specs: PickableSpec[]): Selection {
  const classIds = (classParam ?? "")
    .split(",")
    .map((v) => Number(v))
    .filter((n) => Number.isInteger(n) && n > 0 && specs.some((s) => s.classId === n));
  const specKeys = (specParam ?? "").split(",").filter((key) => specs.some((s) => s.key === key));
  return normalize({ classIds, specKeys }, specs);
}

/** Sorted, unique, no spec whose class is already picked, full classes collapsed. */
export function normalize(selection: Selection, specs: PickableSpec[]): Selection {
  const classIds = new Set(selection.classIds);
  let specKeys = new Set(selection.specKeys);
  for (const classId of new Set(specs.map((s) => s.classId))) {
    const ofClass = specs.filter((s) => s.classId === classId);
    if (ofClass.length && ofClass.every((s) => specKeys.has(s.key))) classIds.add(classId);
  }
  specKeys = new Set([...specKeys].filter((key) => !classIds.has(specs.find((s) => s.key === key)?.classId ?? -1)));
  return { classIds: [...classIds].sort((a, b) => a - b), specKeys: [...specKeys].sort() };
}

export function toggleClass(selection: Selection, classId: number, specs: PickableSpec[]): Selection {
  if (selection.classIds.includes(classId)) {
    return normalize({ classIds: selection.classIds.filter((id) => id !== classId), specKeys: selection.specKeys }, specs);
  }
  return normalize({ classIds: [...selection.classIds, classId], specKeys: selection.specKeys }, specs);
}

export function toggleSpec(selection: Selection, spec: PickableSpec, specs: PickableSpec[]): Selection {
  if (selection.classIds.includes(spec.classId)) {
    const others = specs.filter((s) => s.classId === spec.classId && s.key !== spec.key).map((s) => s.key);
    return normalize({ classIds: selection.classIds.filter((id) => id !== spec.classId), specKeys: [...selection.specKeys, ...others] }, specs);
  }
  const specKeys = selection.specKeys.includes(spec.key) ? selection.specKeys.filter((k) => k !== spec.key) : [...selection.specKeys, spec.key];
  return normalize({ classIds: selection.classIds, specKeys }, specs);
}

export function isEmpty(selection: Selection): boolean {
  return !selection.classIds.length && !selection.specKeys.length;
}

/** Every spec the selection covers (picked specs plus all specs of picked classes). */
export function coveredSpecs(selection: Selection, specs: PickableSpec[]): string[] {
  return specs.filter((s) => selection.classIds.includes(s.classId) || selection.specKeys.includes(s.key)).map((s) => s.key);
}

export function toParams(selection: Selection): { class: string | null; spec: string | null } {
  return {
    class: selection.classIds.length ? selection.classIds.join(",") : null,
    spec: selection.specKeys.length ? selection.specKeys.join(",") : null,
  };
}
