import { expect, test } from "vitest";

import { strengthOf, type LinkStrengthBand, type LinkStrengthState } from "../index";

const bands: LinkStrengthBand[] = ["HIGH", "MEDIUM", "LOW"];
const states: LinkStrengthState[] = ["SUGGESTED", "CONFIRMED", "AUTO", "REJECTED", "UNDONE"];

// One table for every state and band pair (D90). Both apps import this function, so they cannot drift.
const expected: Record<LinkStrengthState, Record<LinkStrengthBand, "strong" | "possible">> = {
  SUGGESTED: { HIGH: "strong", MEDIUM: "possible", LOW: "possible" },
  CONFIRMED: { HIGH: "strong", MEDIUM: "strong", LOW: "strong" },
  AUTO: { HIGH: "strong", MEDIUM: "strong", LOW: "strong" },
  REJECTED: { HIGH: "strong", MEDIUM: "possible", LOW: "possible" },
  UNDONE: { HIGH: "strong", MEDIUM: "possible", LOW: "possible" },
};

test("a link still waiting for review follows its band", () => {
  expect(strengthOf("SUGGESTED", "HIGH")).toBe("strong");
  expect(strengthOf("SUGGESTED", "MEDIUM")).toBe("possible");
});

test("a confirmed or automatic link reads as made, whatever its band", () => {
  expect(strengthOf("CONFIRMED", "MEDIUM")).toBe("strong");
  expect(strengthOf("CONFIRMED", "HIGH")).toBe("strong");
  expect(strengthOf("AUTO", "MEDIUM")).toBe("strong");
});

test.each(states.flatMap((state) => bands.map((band) => [state, band] as const)))(
  "%s + %s",
  (state, band) => {
    expect(strengthOf(state, band)).toBe(expected[state][band]);
  },
);
