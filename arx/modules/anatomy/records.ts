import { mirrorId } from './anatomy-labels';
import { painColor, type RegionPaint } from './anatomy-meta';

export interface Note { id: string; date: string; text: string }
export interface Pain { intensity: number; note: string }
export interface BodyRecords { notes: Record<string, Note[]>; pain: Record<string, Pain> }

export const EMPTY: BodyRecords = { notes: {}, pain: {} };
const KEY = 'arx-anatomy-records';

const sides = (id: string, mirror: boolean) => {
  const other = mirror ? mirrorId(id) : null;
  return other ? [id, other] : [id];
};

export function setPain(records: BodyRecords, id: string, pain: Pain | null, mirror: boolean): BodyRecords {
  const next = { ...records.pain };
  for (const region of sides(id, mirror)) {
    if (pain && pain.intensity > 0) next[region] = pain;
    else delete next[region];
  }
  return { ...records, pain: next };
}

export function addNote(records: BodyRecords, id: string, note: Note, mirror: boolean): BodyRecords {
  const next = { ...records.notes };
  for (const region of sides(id, mirror)) next[region] = [...(next[region] ?? []), note];
  return { ...records, notes: next };
}

/** A mirrored note keeps one id on both sides, so removing it clears both copies. */
export function removeNote(records: BodyRecords, noteId: string): BodyRecords {
  const next: Record<string, Note[]> = {};
  for (const [region, list] of Object.entries(records.notes)) {
    const kept = list.filter(note => note.id !== noteId);
    if (kept.length) next[region] = kept;
  }
  return { ...records, notes: next };
}

/** Pain wins over selection, selection over notes. */
export function paintsFor(records: BodyRecords, selected: string | null): Record<string, RegionPaint> {
  const out: Record<string, RegionPaint> = {};
  for (const [id, list] of Object.entries(records.notes)) if (list.length) out[id] = { color: '#f97316', strength: 0.6 };
  if (selected) out[selected] = { color: '#22d3ee', strength: 0.95 };
  for (const [id, pain] of Object.entries(records.pain)) out[id] = { color: painColor(pain.intensity), strength: 0.45 + pain.intensity / 20 };
  return out;
}

export function parseRecords(raw: string | null): BodyRecords {
  if (!raw) return EMPTY;
  try {
    const data = JSON.parse(raw);
    const notes: BodyRecords['notes'] = {};
    const pain: BodyRecords['pain'] = {};
    for (const [id, list] of Object.entries(data?.notes ?? {})) {
      const valid = (Array.isArray(list) ? list : []).filter(n => typeof n?.id === 'string' && typeof n?.text === 'string' && n.text.trim());
      if (valid.length) notes[id] = valid.map(n => ({ id: n.id, text: n.text, date: String(n.date ?? '') }));
    }
    for (const [id, value] of Object.entries(data?.pain ?? {})) {
      const intensity = Number((value as Pain)?.intensity);
      if (intensity >= 1 && intensity <= 10) pain[id] = { intensity, note: String((value as Pain).note ?? '') };
    }
    return { notes, pain };
  } catch {
    return EMPTY;
  }
}

export function loadRecords(): BodyRecords {
  try { return parseRecords(localStorage.getItem(KEY)); } catch { return EMPTY; }
}

export function saveRecords(records: BodyRecords): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(records)); return true; } catch { return false; }
}
