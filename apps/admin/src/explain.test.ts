import { expect, test } from "vitest";

import { renderTemplate } from "./explain";

const params = {
  value: "9000014471",
  how_a: "holder",
  how_b: "holder",
  case_a: "C-258",
  case_b: "31/207",
};

test.each(["en", "hi"] as const)(
  "a case number in an explanation sentence cannot break at its hyphen (%s)",
  (lang) => {
    const text = renderTemplate("match.evidence.shared_phone", params, lang) ?? "";
    expect(text).toContain("C\u2011258");
    expect(text).not.toContain("C-258");
    // Other text is untouched.
    expect(text).toContain("31/207");
  },
);

test("a sentence without case numbers is not changed", () => {
  const text = renderTemplate(
    "match.evidence.id_exact",
    { id_label: "phone", value: "9000014471" },
    "en",
  );
  expect(text).toContain("90000 14471");
});
