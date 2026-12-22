/** Where «Перегляд рейтингу» lives */
export const INSPECTION_PATH = '/rating-inspection';

/** Every parameter the page reads; anything else in the URL is dropped */
export const INSPECTION_PARAMS = [
  'year',
  'section',
  'ind',
  'q',
  'faculty',
  'dept',
  'sort',
  'dir',
  'person',
] as const;

export type InspectionParam = (typeof INSPECTION_PARAMS)[number];
export type InspectionQuery = Partial<Record<InspectionParam, string>>;

/**
 * A link to the page with the current view kept and `changes` applied — `null`
 * or `''` removes a parameter. Every link on the page goes through here:
 * choosing a person must not drop the year, the indicator or the search that
 * put them on screen.
 */
export function inspectionHref(
  current: InspectionQuery,
  changes: Partial<Record<InspectionParam, string | null>>
): string {
  const sp = new URLSearchParams();
  for (const key of INSPECTION_PARAMS) {
    const value = key in changes ? changes[key] : current[key];
    if (value) sp.set(key, value);
  }
  const qs = sp.toString();
  return qs ? `${INSPECTION_PATH}?${qs}` : INSPECTION_PATH;
}

/** The page's own parameters out of Next's `searchParams`, strings only */
export function inspectionQuery(
  params: Record<string, string | string[] | undefined>
): InspectionQuery {
  const out: InspectionQuery = {};
  for (const key of INSPECTION_PARAMS) {
    const v = params[key];
    if (typeof v === 'string' && v) out[key] = v;
  }
  return out;
}
