import { expect, test } from "vitest";

import { dateTime } from "./format";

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

test("midnight is 00:xx, not 12:xx am, in both languages", () => {
  expect(dateTime("2026-03-12T00:05:00", "en")).toMatch(/00:05$/);
  expect(dateTime("2026-03-12T00:05:00", "hi")).toMatch(/00:05$/);
});
