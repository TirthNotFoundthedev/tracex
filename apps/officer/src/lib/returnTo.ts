/**
 * Where sign-in sends the officer back to (T-006). The address comes from the browser bar or a reload, so it is
 * treated as input: only a path inside this app is accepted. It must start with exactly one "/", so "//host",
 * "/\host", "https://host" and "javascript:..." are refused. The refresh token stays in memory only (D64), so a
 * reload always signs in again; this is what returns the officer to the page they had.
 */
/** A control character or a backslash: browsers read "\\" as "/", so "/\host" would leave the app. */
const hasBadChar = (raw: string): boolean =>
  [...raw].some((ch) => ch === "\\" || ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f);

export function safeReturnPath(raw: string): string | undefined {
  if (!raw.startsWith("/") || raw.startsWith("//") || hasBadChar(raw)) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(raw, "http://same-app.invalid");
  } catch {
    return undefined;
  }
  if (parsed.origin !== "http://same-app.invalid") return undefined;
  // Check the result, not only the input: "/.//host" and "/%2e%2e//host" normalise to "//host".
  const result = `${parsed.pathname}${parsed.search}`;
  if (!result.startsWith("/") || result.startsWith("//") || hasBadChar(result)) return undefined;
  return result;
}

/** The start of the app: nothing to say about returning to it. */
export const isStartPath = (path: string): boolean => path === "/" || path === "/cases";
