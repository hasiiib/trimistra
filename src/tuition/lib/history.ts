import { normalizeStudentId, parseBatch } from "./studentId";

/** Student IDs only, in this browser only. Storage failures are never fatal. */
export const HISTORY_KEY = "uiu-calculator:student-ids";
const LIMIT = 10;

export function loadHistory(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]");
    if (!Array.isArray(stored)) return [];
    const valid = stored.filter((id): id is string => typeof id === "string" && parseBatch(id) !== null);
    return [...new Set(valid.map(normalizeStudentId))].slice(0, LIMIT);
  } catch {
    return [];
  }
}

/** Puts the ID first in the history and returns the list now stored. */
export function saveToHistory(value: string): string[] {
  const id = normalizeStudentId(value);
  if (parseBatch(id) === null) return loadHistory();
  const next = [id, ...loadHistory().filter((other) => other !== id)].slice(0, LIMIT);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    return next;
  } catch {
    return loadHistory();
  }
}

export function clearHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Nothing was stored, so there is nothing to clear.
  }
}
