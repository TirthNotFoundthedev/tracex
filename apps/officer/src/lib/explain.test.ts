import { tShared } from "@tracex/ui";
import { describe, expect, test } from "vitest";

import type { components } from "../api/schema";
import { panelContent, renderTemplate } from "./explain";

describe("reason sentences show values the way an officer reads them", () => {
  test("names and places are written with capitals", () => {
    expect(
      renderTemplate(
        "match.evidence.per_name_sim",
        { name_a: "arjun mehra", name_b: "arjun mehra" },
        "en",
      ),
    ).toBe("Names sound alike: Arjun Mehra / Arjun Mehra");
    expect(renderTemplate("match.evidence.per_locality", { place: "shivpuri" }, "en")).toBe(
      "Both are linked to the same area: Shivpuri.",
    );
  });

  test("dates of birth use the full date format in both languages, never 1990-04-12", () => {
    expect(
      renderTemplate(
        "match.evidence.per_dob_conflict",
        { dob_a: "1990-04-12", dob_b: "1978-09-30" },
        "en",
      ),
    ).toBe("Dates of birth differ: 12 April 1990 and 30 September 1978.");
    const hindi = renderTemplate("match.evidence.per_dob_match", { dob: "1990-04-12" }, "hi");
    expect(hindi).toContain("12 अप्रैल 1990");
    expect(hindi).not.toContain("1990-04-12");
  });

  test("a phone number in a sentence has the same grouping as in a title", () => {
    expect(
      renderTemplate("match.evidence.id_exact", { id_label: "PHONE", value: "9000046120" }, "en"),
    ).toBe("The same phone number 90000 46120 appears in both cases.");
  });
});

describe("evidence sources keep the document they come from", () => {
  test("two documents with the same label, page and line are two sources", () => {
    const source = (document_id: string) => ({
      case_id: "C-1",
      document_id,
      line: 4,
      page: 2,
      document_type: "NOTE",
      case_number: "24/118",
    });
    const item = {
      template_key: "match.evidence.id_exact",
      params: { id_label: "PHONE", value: "9000046120" },
      sources: [source("D-1"), source("D-2"), source("D-1")],
    };
    const explanation = {
      records: [],
      gates: { passed: true, failed: [] },
      support: [{ items: [item] }],
      against: [],
    } as unknown as components["schemas"]["Explanation"];
    expect(panelContent(explanation, "en", {}, "paper").sources).toHaveLength(2);
  });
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
