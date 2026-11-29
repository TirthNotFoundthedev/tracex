import { useState } from "react";

const DESKTOP_ROWS = 50;
const PHONE_ROWS = 10;
/** The width below which the tables turn into one block per row (40em at 16px). */
const PHONE_WIDTH = 640;

/**
 * How many rows one page asks for. A phone gets a short page and "Show more", so a long list does not
 * make a very long page. Read once when the page opens, so turning the phone never reloads the list
 * (a reload would write another audit row).
 */
export function usePageSize(): number {
  const [size] = useState(() =>
    typeof window !== "undefined" && window.innerWidth < PHONE_WIDTH ? PHONE_ROWS : DESKTOP_ROWS,
  );
  return size;
}
