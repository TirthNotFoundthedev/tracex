import { expect, test } from "vitest";

import { strengthOf } from "./strength";

test("a link still waiting for review follows its band", () => {
  expect(strengthOf("SUGGESTED", "HIGH")).toBe("strong");
  expect(strengthOf("SUGGESTED", "MEDIUM")).toBe("possible");
});

test("a confirmed or automatic link reads as made, whatever its band", () => {
  expect(strengthOf("CONFIRMED", "MEDIUM")).toBe("strong");
  expect(strengthOf("CONFIRMED", "HIGH")).toBe("strong");
  expect(strengthOf("AUTO", "MEDIUM")).toBe("strong");
});
