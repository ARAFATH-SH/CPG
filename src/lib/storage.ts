import {
  COVER_TYPES,
  SEASONS,
  emptyCoverData,
  type CoverDataInput,
  type CoverType,
} from './coverData';

const KEY = 'cover-page-generator:v1';

export interface Saved {
  type: CoverType | null;
  values: CoverDataInput;
}

/** Last-used form values (never the uploaded file). */
export function loadSaved(now = new Date()): Saved {
  const fresh: Saved = { type: null, values: emptyCoverData(now) };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fresh;
    const parsed = JSON.parse(raw) as Partial<Saved>;
    const v = { ...fresh.values, ...(parsed.values ?? {}) } as CoverDataInput;
    if (!SEASONS.includes(v.season)) v.season = fresh.values.season;
    for (const k of Object.keys(v) as (keyof CoverDataInput)[]) {
      if (!(k in fresh.values)) delete (v as Record<string, unknown>)[k];
    }
    // A stale submission date is more likely wrong than useful: default to today.
    v.submissionDate = fresh.values.submissionDate;
    const type = parsed.type && COVER_TYPES.includes(parsed.type) ? parsed.type : null;
    return { type, values: v };
  } catch {
    return fresh;
  }
}

export function save(saved: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    /* private mode or full storage: ignore */
  }
}

export function clearSaved(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
