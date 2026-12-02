import { describe, expect, test } from "vitest";

import { factValue } from "./facts";

describe("factValue (T-003)", () => {
  test.each([
    ["accused", "en", "Accused"],
    ["accused", "hi", "आरोपी"],
    ["Accused", "hi", "आरोपी"],
    ["aaropi", "hi", "आरोपी"],
    ["आरोपी", "en", "Accused"],
    ["abhiyukt", "en", "Accused"],
    ["witness", "hi", "गवाह"],
    ["gawah", "en", "Witness"],
    ["complainant", "hi", "शिकायतकर्ता"],
    ["victim", "hi", "पीड़ित"],
    ["suspect", "hi", "संदिग्ध"],
    ["informer", "hi", "मुखबिर"],
    ["arrested", "hi", "गिरफ़्तार"],
  ] as const)("role %s in %s reads %s", (value, lang, expected) => {
    expect(factValue("role", value, lang)).toBe(expected);
  });

  test("an unknown role is shown as it came, not hidden", () => {
    expect(factValue("role", "bystander", "hi")).toBe("bystander");
  });

  test("gender and date follow the language", () => {
    expect(factValue("gender", "male", "hi")).toBe("पुरुष");
    expect(factValue("gender", "female", "en")).toBe("Female");
    expect(factValue("dob", "1990-03-05", "hi")).toBe("5 मार्च 1990");
  });

  test("other facts pass through", () => {
    expect(factValue("age", "34", "hi")).toBe("34");
  });
});
