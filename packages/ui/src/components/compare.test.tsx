import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, test } from "vitest";

import { en, hi } from "../i18n";
import { compareRows, saidAlready, type ComparableExplanation } from "./compare";
import { UiProvider } from "./context";
import { PasswordField } from "./fields";
import { LinkPair } from "./LinkPair";

afterEach(cleanup);

const words = {
  lang: "en" as const,
  name: (value: string) => value.toUpperCase(),
  date: (value: string) => `date ${value}`,
};

const evidence = (kind: string, params: object) => ({
  template_key: `match.evidence.${kind}`,
  params,
});

const base: ComparableExplanation = {
  records: [{ entity_id: "E-1" }, { entity_id: "E-2" }],
  support: [],
  against: [],
};

describe("compareRows", () => {
  const conflict = {
    ...base,
    against: [evidence("per_dob_conflict", { dob_a: "1990", dob_b: "1985" })],
  };

  test("each value stands under its own record, also when the page shows them the other way round", () => {
    expect(compareRows(conflict, ["E-1", "E-2"], words)[0]?.values).toEqual([
      "date 1990",
      "date 1985",
    ]);
    expect(compareRows(conflict, ["E-2", "E-1"], words)[0]?.values).toEqual([
      "date 1985",
      "date 1990",
    ]);
  });

  test("owner names follow the same order", () => {
    const owners = {
      ...base,
      checks: [
        {
          check: "OWNER_NAMES",
          outcome: "DIFFER",
          sides: [
            { record: 1, values: ["sunita"] },
            { record: 0, values: ["ravi", "r kumar"] },
          ],
        },
      ],
    };
    const [row] = compareRows(owners, ["E-2", "E-1"], words);
    expect(row).toMatchObject({ values: ["SUNITA", "RAVI, R KUMAR"], outcome: "differs" });
  });

  test("without a sure match of both records there are no rows", () => {
    expect(compareRows(conflict, ["E-1", "E-9"], words)).toEqual([]);
    expect(compareRows(conflict, ["E-1"], words)).toEqual([]);
    expect(compareRows(conflict, ["E-1", "E-1"], words)).toEqual([]);
    const same = { ...conflict, records: [{ entity_id: "E-1" }, { entity_id: "E-1" }] };
    expect(compareRows(same, ["E-1", "E-1"], words)).toEqual([]);
  });

  test("differences come first, and a match never hides a conflict on the same fact", () => {
    const mixed = {
      ...conflict,
      support: [
        {
          items: [
            evidence("per_relative_name", { rel_a: "mohan", rel_b: "mohan" }),
            evidence("per_dob_match", { dob: "1990" }),
          ],
        },
      ],
    };
    const rows = compareRows(mixed, ["E-1", "E-2"], words);
    expect(rows.map((row) => [row.id, row.outcome])).toEqual([
      ["dob", "differs"],
      ["relative", "agrees"],
    ]);
  });

  test("evidence with a missing value makes no row", () => {
    const partial = { ...base, against: [evidence("per_age_conflict", { age_a: 30 })] };
    expect(compareRows(partial, ["E-1", "E-2"], words)).toEqual([]);
  });

  test("saidAlready is true only when the same finding is in the list", () => {
    expect(saidAlready("match.check.dob.found", conflict.against)).toBe(true);
    expect(saidAlready("match.check.age.found", conflict.against)).toBe(false);
    expect(saidAlready("match.check.newer.found", conflict.against)).toBe(false);
  });
});

describe("LinkPair", () => {
  test("is a table: a column per case, a row per fact, and words that say how the values stand", () => {
    render(
      <UiProvider app="officer" lang="en">
        <LinkPair
          strength="possible"
          records={[
            { id: "E-1", icon: "person", typeLabel: "Person", value: "Ravi", caseLabel: "Case 1" },
            {
              id: "E-2",
              icon: "person",
              typeLabel: "Person",
              value: "R Kumar",
              caseLabel: "Case 2",
            },
          ]}
          rows={[
            { id: "dob", label: "Date of birth", values: ["1990", "1985"], outcome: "differs" },
          ]}
        />
      </UiProvider>,
    );
    expect(screen.getByRole("table")).toBeTruthy();
    expect(
      screen
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent)
        .join(" "),
    ).toMatch(/Case 1.*Case 2/);
    const row = screen.getByRole("rowheader", { name: /Date of birth/ }).closest("tr");
    expect(row?.textContent).toMatch(/1990.*1985/);
    expect(row?.textContent).toContain(en["compare.differs"]);
  });
});

describe("PasswordField", () => {
  function Field() {
    const [value, setValue] = useState("");
    return <PasswordField label="Password" value={value} onChange={setValue} />;
  }
  test.each([
    ["en", en],
    ["hi", hi],
  ] as const)("shows and hides what was typed, in words (%s)", (lang, t) => {
    render(
      <UiProvider app="officer" lang={lang}>
        <Field />
      </UiProvider>,
    );
    const input = screen.getByLabelText("Password");
    expect(input.getAttribute("type")).toBe("password");
    fireEvent.change(input, { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: t["password.showLabel"] }));
    expect(input.getAttribute("type")).toBe("text");
    fireEvent.click(screen.getByRole("button", { name: t["password.hideLabel"] }));
    expect(input.getAttribute("type")).toBe("password");
    expect((input as HTMLInputElement).value).toBe("abc");
  });
});
