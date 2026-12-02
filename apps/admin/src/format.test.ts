import { expect, test } from "vitest";

import { dateTime, dateTimeExact } from "./format";

const evening = "2026-03-12T18:43:00";

test("English and Hindi both use the 24-hour clock", () => {
  const en = dateTime(evening, "en");
  const hi = dateTime(evening, "hi");
  expect(en).toMatch(/18:43$/);
  expect(hi).toMatch(/18:43$/);
  expect(hi).not.toMatch(
    /pm|am|\u092a\u0942\u0930\u094d\u0935\u093e\u0939\u094d\u0928|\u0905\u092a\u0930\u093e\u0939\u094d\u0928/i,
  );
});

test("a Hindi date and time writes the month in full (DESIGN_RULES section 13)", () => {
  expect(dateTime("2026-12-03T10:05:00", "hi")).toContain("दिसंबर");
  expect(dateTime("2026-12-03T10:05:00", "en")).toContain("Dec");
});

test("midnight is 00:xx, not 12:xx am, in both languages", () => {
  expect(dateTime("2026-03-12T00:05:00", "en")).toMatch(/00:05$/);
  expect(dateTime("2026-03-12T00:05:00", "hi")).toMatch(/00:05$/);
});

// Built from local parts so the test does not depend on the machine time zone.
const exactEvening = new Date(2026, 2, 12, 19, 35, 7).toISOString();

test("the exact time uses the 24-hour clock in Hindi", () => {
  const text = dateTimeExact(exactEvening, "hi");
  expect(text).toContain("19:35:07");
  expect(text).not.toMatch(/\b(am|pm)\b/i);
});

test("the exact time uses the 24-hour clock in English", () => {
  expect(dateTimeExact(exactEvening, "en")).toContain("19:35:07");
});
