import { expect, test } from "vitest";

import { dateTimeExact } from "./format";

// Built from local parts so the test does not depend on the machine time zone.
const evening = new Date(2026, 2, 12, 19, 35, 7).toISOString();

test("the exact time uses the 24-hour clock in Hindi", () => {
  const text = dateTimeExact(evening, "hi");
  expect(text).toContain("19:35:07");
  expect(text).not.toMatch(/\b(am|pm)\b/i);
});

test("the exact time uses the 24-hour clock in English", () => {
  expect(dateTimeExact(evening, "en")).toContain("19:35:07");
});
