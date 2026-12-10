const KEY = "tracex.admin.unfinishedUploads";

/**
 * The one place in the admin app that touches browser storage. D64 and D95 ban tokens and setup codes there;
 * this file keeps only upload batch IDs (no content, no token) so an unfinished upload is not lost on a
 * reload (TIR-23). The disable covers this single line and only this rule.
 */
function store(): Storage {
  // eslint-disable-next-line no-restricted-properties -- batch IDs only, see the note above.
  return window.sessionStorage;
}

/**
 * The IDs of upload batches that are not finished, kept in sessionStorage so a reload or a tab change does
 * not lose them. IDs only: no file name, no content, no token. Every access is wrapped because storage can
 * be blocked or full; the page works without it.
 */
export function readTrackedUploads(): string[] {
  try {
    const raw = store().getItem(KEY);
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
    if (ids.length === 0) store().removeItem(KEY);
    else store().setItem(KEY, JSON.stringify(ids));
  } catch {
    // Storage is not available: tracking then lasts only while the page stays open.
  }
}

export function clearTrackedUploads(): void {
  writeTrackedUploads([]);
}
