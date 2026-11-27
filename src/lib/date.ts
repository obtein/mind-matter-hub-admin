import { format } from 'date-fns';

/** Parses a timestamp from the database. Returns null for missing or invalid values. */
export function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Formats a timestamp for display; shows "—" instead of throwing on missing or invalid values. */
export function formatDate(value: string | null | undefined, pattern = 'yyyy-MM-dd HH:mm:ss'): string {
  const date = parseDate(value);
  return date ? format(date, pattern) : '—';
}

/**
 * Converts a <input type="date"> value (yyyy-MM-dd) to the UTC instant of local midnight
 * on that day, shifted by `dayOffset` days. Returns null for an invalid value.
 */
export function localDayStartIso(value: string, dayOffset = 0): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + dayOffset);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
