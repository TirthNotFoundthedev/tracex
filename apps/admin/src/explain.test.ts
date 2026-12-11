import { tShared } from "@tracex/ui";
import { describe, expect, test } from "vitest";

import type { components } from "./api/schema";
import { panelContent, renderTemplate } from "./explain";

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

describe("the checks of an explanation become lines on the page (T-020, D115)", () => {
  const withChecks = (checks?: unknown) =>
    ({
      records: [],
      gates: { passed: true, failed: [] },
      support: [],
      against: [],
      ...(checks === undefined ? {} : { checks }),
    }) as unknown as components["schemas"]["Explanation"];
  const names = (outcome: string, values: string[][] = []) => ({
    check: "NAMES",
    outcome,
    template_key: `match.check.names.${outcome.toLowerCase()}`,
    sides: values.map((v, record) => ({ record, values: v, sources: [] })),
  });

  test.each(["en", "hi"] as const)(
    "a names check that differs is a line in the words of the shared catalog (%s)",
    (lang) => {
      const { checks } = panelContent(withChecks([names("DIFFER")]), lang, {}, "paper");
      expect(checks).toEqual([
        { text: tShared("match.check.names.differ", lang), tone: "differs" },
      ]);
    },
  );

  test("outcomes AGREE, PARTIAL, DIFFER and NO_DATA give the tones clear, neutral, differs and unknown", () => {
    const { checks } = panelContent(
      withChecks([names("AGREE"), names("PARTIAL"), names("DIFFER"), names("NO_DATA")]),
      "en",
      {},
      "paper",
    );
    expect(checks.map((c) => c.tone)).toEqual(["clear", "neutral", "differs", "unknown"]);
  });

  test("the names an owner check lists are written with capitals, one side after the other", () => {
    const owner = {
      check: "OWNER_NAMES",
      outcome: "DIFFER",
      template_key: "match.check.owner_names.differ",
      sides: [
        { record: 1, values: ["kamla devi"], sources: [] },
        { record: 0, values: ["vikram chauhan"], sources: [] },
      ],
    };
    const { checks } = panelContent(withChecks([owner]), "en", {}, "paper");
    expect(checks[0]?.detail).toBe("Vikram Chauhan / Kamla Devi");
  });

  test("an explanation stored before the checks existed still builds, with no check lines", () => {
    expect(panelContent(withChecks(), "en", {}, "paper").checks).toEqual([]);
  });

  test("a check the catalog has no words for has no text and no key, but is not clean", () => {
    const unknown = {
      check: "NEW",
      outcome: "FOUND",
      template_key: "match.check.new.found",
      sides: [],
    };
    expect(panelContent(withChecks([unknown]), "en", {}, "paper").checks).toEqual([
      { text: "", tone: "unknown" },
    ]);
  });
});
