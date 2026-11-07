/**
 * TechDesk DZ — License Parsing Utilities
 * Handles robust UTC SQLite datetime parsing without timezone suffix shifting.
 */

export function parseExpiryTimestamp(expiresAt: string | null | undefined): number | null {
  if (!expiresAt) return null;
  let s = String(expiresAt).trim();
  if (!s) return null;

  // If SQLite format YYYY-MM-DD HH:mm:ss or YYYY-MM-DDTHH:mm:ss without timezone suffix (Z or offset)
  if (/^\d{4}-\d{2}-\d{2}[\sT]\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s)) {
    s = s.replace(' ', 'T') + 'Z';
  } else if (s.includes(' ') && !s.endsWith('Z') && !/[+\-]\d{2}:?\d{2}$/.test(s)) {
    s = s.replace(' ', 'T') + 'Z';
  }

  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : ms;
}
