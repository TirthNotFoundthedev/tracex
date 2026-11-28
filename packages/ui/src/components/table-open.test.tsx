import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import { Table, UiProvider, type Language } from "../index";

afterEach(cleanup);

const rows = [
  { id: "1", name: "Ravi Sharma" },
  { id: "2", name: "Asha Devi" },
];

function table(lang: Language, withNames: boolean) {
  return render(
    <UiProvider lang={lang} app="admin">
      <Table
        caption="Users"
        rows={rows}
        rowKey={(r) => r.id}
        columns={[{ id: "name", header: "Name", cell: (r) => r.name }]}
        onOpenRow={() => {}}
        {...(withNames ? { rowName: (r: (typeof rows)[number]) => r.name } : {})}
      />
    </UiProvider>,
  );
}

describe("Table open buttons name their row (T-018)", () => {
  test("English: the accessible name says which row", () => {
    table("en", true);
    expect(screen.getByRole("button", { name: "Open Ravi Sharma" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open Asha Devi" })).toBeTruthy();
    // the visible word stays the short one
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Open", "Open"]);
  });

  test("Hindi: the accessible name carries the person and the Hindi word", () => {
    table("hi", true);
    expect(screen.getByRole("button", { name: "Ravi Sharma खोलें" })).toBeTruthy();
  });

  test("without rowName the button keeps the plain word (backward compatible)", () => {
    table("en", false);
    expect(screen.getAllByRole("button", { name: "Open" })).toHaveLength(2);
  });
});
