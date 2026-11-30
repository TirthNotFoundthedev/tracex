import { describe, expect, test } from "vitest";

import { areaWords } from "./areaWords";

const names = {
  districts: new Map([
    ["d1", "Rivergate"],
    ["d2", "Lakeside"],
  ]),
  states: new Map([["s1", "Northvale"]]),
};

describe("areaWords: one set of words for the header, Users and Approvals (T-018)", () => {
  test("a district officer: the district name", () => {
    expect(areaWords({ districtId: "d1" }, names, "en")).toEqual({
      text: "Rivergate",
      known: true,
    });
  });

  test("an administrator: No area, in both languages", () => {
    expect(areaWords({ districtId: null, coverage: null }, names, "en").text).toBe("No area");
    expect(areaWords({}, names, "hi").text).toBe("कोई क्षेत्र नहीं");
  });

  test("all-state coverage: All areas", () => {
    const area = areaWords(
      { coverage: { all_states: true, state_ids: [], district_ids: [] } },
      names,
      "en",
    );
    expect(area).toEqual({ text: "All areas", known: true });
  });

  test("a coverage list: the names, joined", () => {
    const area = areaWords(
      { coverage: { all_states: false, state_ids: ["s1"], district_ids: ["d2"] } },
      names,
      "en",
    );
    expect(area).toEqual({ text: "Northvale, Lakeside", known: true });
  });

  test("an empty coverage is No area", () => {
    const area = areaWords(
      { coverage: { all_states: false, state_ids: [], district_ids: [] } },
      names,
      "en",
    );
    expect(area.text).toBe("No area");
  });

  test("an unknown district or name gets the same words everywhere and is marked unknown", () => {
    const district = areaWords({ districtId: "gone" }, names, "en");
    expect(district).toEqual({ text: "unknown area", known: false });
    const list = areaWords(
      { coverage: { all_states: false, state_ids: [], district_ids: ["d1", "gone"] } },
      names,
      "en",
    );
    expect(list).toEqual({ text: "Rivergate, unknown area", known: false });
    expect(areaWords({ districtId: "gone" }, names, "hi").text).toBe("अज्ञात क्षेत्र");
  });
});
