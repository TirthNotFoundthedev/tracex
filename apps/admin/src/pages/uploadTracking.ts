/* eslint-disable no-restricted-properties -- D64/D95 ban tokens and setup codes in browser storage. This file
   stores only upload batch IDs (no content, no token) so an unfinished upload is not lost on reload (TIR-23). */
const KEY = "tracex.admin.unfinishedUploads";

/**
 * The IDs of upload batches that are not finished, kept in sessionStorage so a reload or a tab change does
 * not lose them. IDs only: no file name, no content, no token. Every access is wrapped because storage can
 * be blocked or full; the page works without it.
 */
export function readTrackedUploads(): string[] {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string").slice(0, 200)
      : [];
  } catch {
    return [];
  }
}

export function writeTrackedUploads(ids: string[]): void {
  try {
    if (ids.length === 0) window.sessionStorage.removeItem(KEY);
    else window.sessionStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    // Storage is not available: tracking then lasts only while the page stays open.
  }
}

export function clearTrackedUploads(): void {
  writeTrackedUploads([]);
}
