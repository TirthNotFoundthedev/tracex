import { useCallback, useEffect, useState } from "react";

/**
 * Minimal browser-history router: the path and the query string are the whole route. `navigate` pushes an
 * entry so Back and Forward work; `replace` swaps the current entry (used to leave a page the role may not
 * open). `to` may carry a query string ("/review?show=rejected"); `search` is the current one.
 */
export function usePath(): {
  path: string;
  search: string;
  navigate: (to: string) => void;
  replace: (to: string) => void;
} {
  const [place, setPlace] = useState(() => ({
    path: window.location.pathname,
    search: window.location.search,
  }));

  useEffect(() => {
    const onPop = () =>
      setPlace({ path: window.location.pathname, search: window.location.search });
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((to: string) => {
    if (to === window.location.pathname + window.location.search) return;
    window.history.pushState(null, "", to);
    setPlace({ path: window.location.pathname, search: window.location.search });
  }, []);

  const replace = useCallback((to: string) => {
    window.history.replaceState(null, "", to);
    setPlace({ path: window.location.pathname, search: window.location.search });
  }, []);

  return { path: place.path, search: place.search, navigate, replace };
}

/**
 * The address to come back to after sign-in. Only a plain path of this app is kept: it must start with a
 * single "/" (not "//", not a scheme) and hold no backslash or control character. Anything else becomes "/".
 * The browser's own address is the only source, never a value from a link or a form.
 */
export function safeTarget(path: string, search: string): string {
  const whole = path + search;
  if (!path.startsWith("/") || path.startsWith("//")) return "/";
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(whole)) return "/";
  return whole;
}
