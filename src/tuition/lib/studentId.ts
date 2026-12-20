const ID_PATTERN = /^[A-Za-z0-9-]{6,20}$/;

export const normalizeStudentId = (value: string) => value.trim();

/** Admission batch from the 4th to 6th characters, or null if unrecognisable. */
export function parseBatch(value: string): string | null {
  const id = normalizeStudentId(value);
  if (!ID_PATTERN.test(id)) return null;
  const batch = id.slice(3, 6);
  return /^\d{3}$/.test(batch) ? batch : null;
}
