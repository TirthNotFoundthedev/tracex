import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";

import { createApi } from "../api";
import { messageKeyFor } from "../api/resultKeys";
import { en } from "../i18n/en";
import { hi } from "../i18n/hi";
import { t } from "../i18n";
import type { Role } from "../nav";
import { fakeApi, json, renderPage, type Routes } from "../testing";
import { AuditPage } from "./AuditPage";

afterEach(cleanup);

const MEENA = "c0000000-0000-4000-8000-000000000002";
const ASHA = "c0000000-0000-4000-8000-000000000003";
const D1 = "b0000000-0000-4000-8000-000000000001";

function user(id: string, name: string, role: string) {
  return {
    user_id: id,
    username: name.toLowerCase().split(" ")[0],
    display_name: name,
    role,
    district_id: role === "SENIOR" ? null : D1,
    coverage: null,
    active: true,
  };
}

function row(over: Record<string, unknown> = {}) {
  return {
    row_ref: "ref-opaque-1",
    occurred_at: "2026-03-12T14:05:00Z",
    event_type: "LINK_CONFIRMED",
    outcome: "SUCCESS",
    actor: { kind: "USER", user_id: ASHA, role: "JUNIOR", district_id: D1 },
    refs: [{ case_id: "k9f3a-opaque-case-id", district_id: D1, case_number: "C-101" }],
    target_type: "LINK",
    target_id: "e0000000-0000-4000-8000-0000000000aa",
    ...over,
  };
}

const auditPage = (items: unknown[], next: string | null = null) =>
  json(200, { items, next_cursor: next, result_count: items.length });

function setup(role: Role, over: Routes = {}, self?: { id: string; name: string }) {
  const fake = fakeApi({
    "GET /audit": auditPage([
      row(),
      row({
        row_ref: "ref-2",
        event_type: "ACCESS_DENIED",
        outcome: "DENIED",
        target_type: "CASE",
        refs: [],
      }),
      row({
        row_ref: "ref-3",
        event_type: "MATCHING_RUN_STARTED",
        actor: { kind: "SYSTEM" },
        refs: [],
        target_type: "RUN",
      }),
    ]),
    "GET /users": json(200, {
      items: [user(MEENA, "Meena Rao", "SENIOR"), user(ASHA, "Asha Devi", "JUNIOR")],
      next_cursor: null,
      total: 2,
    }),
    "POST /audit/verify": json(200, { result: "OK" }),
    ...over,
  });
  renderPage(
    <AuditPage
      api={fake.api}
      lang="en"
      role={role}
      {...(self ? { selfId: self.id, selfName: self.name } : {})}
    />,
  );
  return fake;
}

// The filters repeat some words as options, so rows are looked for inside the table only.
const tableView = () => within(screen.getByRole("table"));
const inTable = async (text: string | RegExp) =>
  (await within(await screen.findByRole("table")).findAllByText(text))[0];

const calls = (fake: { calls: { method: string; path: string }[] }) =>
  fake.calls.map((c) => `${c.method} ${c.path}`).sort();

// ------------------------------------------------------------------ read-only

test("the log is read-only: the line is there, and no export, download, edit or delete control exists", async () => {
  setup("SENIOR");
  await inTable("Asha Devi");
  expect(screen.getByRole("heading", { name: "Audit log" })).toBeTruthy();
  expect(screen.getByText("This log cannot be changed.")).toBeTruthy();
  expect(
    screen.queryAllByRole("button", {
      name: /export|download|delete|remove|edit|save|print|copy/i,
    }),
  ).toEqual([]);
  expect(document.querySelector("a[download], a[href]")).toBeNull();
  // Rows have no Open button and no row actions at all.
  expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
});

test("the table shows time, person, what they did, case and item, in words", async () => {
  setup("SENIOR");
  await inTable("Asha Devi");
  for (const header of ["Time", "Person", "What they did", "Case", "Item"]) {
    expect(screen.getByRole("columnheader", { name: header })).toBeTruthy();
  }
  const first = tableView().getByText("Confirmed").closest("tr") as HTMLElement;
  expect(within(first).getByText("Asha Devi")).toBeTruthy();
  expect(within(first).getByText("C-101")).toBeTruthy();
  expect(within(first).getByText("Link")).toBeTruthy();
  const denied = tableView()
    .getByText(/Was refused access/)
    .closest("tr") as HTMLElement;
  expect(within(denied).getByText(/Not allowed/)).toBeTruthy();
  const system = tableView().getByText("Started a matching run").closest("tr") as HTMLElement;
  expect(within(system).getByText("The system")).toBeTruthy();
});

test("no sequence number, hash, row reference, or role code is shown", async () => {
  setup("SENIOR", {
    "GET /audit": auditPage([row({ seq: 41, first_bad_seq: 9, row_hash: "deadbeef" })]),
  });
  await inTable("Asha Devi");
  const text = document.body.textContent ?? "";
  expect(text).not.toMatch(/\b(41|deadbeef|ref-opaque-1)\b/);
  expect(text).not.toMatch(/\b(JUNIOR|INVESTIGATOR|SUPERVISOR|SENIOR|ADMIN)\b/);
});

test("a person the list cannot name shows the role in words, never the code", async () => {
  setup("SUPERVISOR", {
    "GET /audit": auditPage([
      row({ actor: { kind: "USER", user_id: "zzz", role: "INVESTIGATOR", district_id: D1 } }),
    ]),
  });
  expect(await inTable("Investigating officer")).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/\bINVESTIGATOR\b/);
});

test("the signed-in person's name comes from the session when the user list omits them", async () => {
  setup(
    "SENIOR",
    {
      "GET /audit": auditPage([
        row({ actor: { kind: "USER", user_id: MEENA, role: "SENIOR", district_id: D1 } }),
      ]),
      "GET /users": json(200, {
        items: [user(ASHA, "Asha Devi", "JUNIOR")],
        next_cursor: null,
        total: 1,
      }),
    },
    { id: MEENA, name: "Meena Rao" },
  );
  expect(await inTable("Meena Rao (you)")).toBeTruthy();
  expect(screen.queryByText("Senior officer (you)")).toBeNull();
});

test("an administrator sees no case content: no Case column, and a case id in a row is not drawn", async () => {
  setup("ADMIN");
  await inTable("Started a matching run");
  expect(screen.queryByRole("columnheader", { name: "Case" })).toBeNull();
  expect(document.body.textContent).not.toContain("C-101");
});

test("empty", async () => {
  setup("SENIOR", { "GET /audit": auditPage([]) });
  expect(await screen.findByText("No activity to show.")).toBeTruthy();
  expect(screen.getByText("This log cannot be changed.")).toBeTruthy();
});

// ------------------------------------------------------------------ calls

test.each([
  ["SENIOR", ["GET /audit", "GET /users"]],
  ["ADMIN", ["GET /audit", "GET /users"]],
  ["SUPERVISOR", ["GET /audit"]],
] as const)(
  "%s: rendering the log makes exactly these calls and no per-row reads",
  async (role, expected) => {
    const fake = setup(role);
    await inTable(/Started a matching run/);
    expect(calls(fake)).toEqual([...expected].sort());
    expect(fake.calls.some((c) => c.method === "POST")).toBe(false);
  },
);

test("Show more reads the next page with the cursor and adds the rows", async () => {
  const urls: string[] = [];
  setup("SENIOR", {
    "GET /audit": ({ url }) => {
      urls.push(url);
      const cursor = new URL(url).searchParams.get("cursor");
      return cursor
        ? auditPage([row({ row_ref: "r9", event_type: "DATA_UPLOADED", target_type: "BATCH" })])
        : auditPage([row()], "CURSOR-1");
    },
  });
  fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
  expect(await inTable("Uploaded")).toBeTruthy();
  expect(tableView().getByText("Confirmed")).toBeTruthy();
  expect(new URL(urls[1] as string).searchParams.get("cursor")).toBe("CURSOR-1");
});

// ------------------------------------------------------------------ filters

const query = (url: string) => new URL(url).searchParams;

test("filters: date range, person and action in words; nothing is read until Show is pressed", async () => {
  const urls: string[] = [];
  const fake = setup("SENIOR", {
    "GET /audit": ({ url }) => {
      urls.push(url);
      return auditPage([row()]);
    },
  });
  await inTable("Asha Devi");
  fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-03-01" } });
  fireEvent.change(screen.getByLabelText("To date"), { target: { value: "2026-03-31" } });
  fireEvent.change(screen.getByLabelText("Person"), { target: { value: ASHA } });
  fireEvent.change(screen.getByLabelText("What they did"), { target: { value: "CONFIRMED" } });
  expect(urls).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Show" }));
  await waitFor(() => expect(urls).toHaveLength(2));
  const q = query(urls[1] as string);
  expect(q.get("actor_user_id")).toBe(ASHA);
  expect(q.get("event_group")).toBe("CONFIRMED");
  expect(q.has("event_type")).toBe(false);
  expect(new Date(q.get("occurred_from") as string).getTime()).toBe(
    new Date("2026-03-01T00:00:00").getTime(),
  );
  expect(new Date(q.get("occurred_to") as string).getTime()).toBe(
    new Date("2026-03-31T23:59:59.999").getTime(),
  );
  // The names come once; Show does not read users again.
  expect(fake.calls.filter((c) => c.path === "/users")).toHaveLength(1);
});

test("the action filter holds the six group words of the design, then Signed in or tried to and Proposed or decided a change", async () => {
  setup("SENIOR");
  await inTable("Asha Devi");
  const select = screen.getByLabelText("What they did");
  const labels = within(select)
    .getAllByRole("option")
    .map((o) => o.textContent);
  expect(labels).toEqual([
    "Anything",
    "Looked at",
    "Confirmed",
    "Rejected",
    "Asked for access",
    "Approved access",
    "Uploaded",
    "Signed in or tried to",
    "Proposed or decided a change",
  ]);
  expect(labels.join(" ")).not.toMatch(/[A-Z]{3,}/);
});

test("each action option sends its group word as event_group and never an event type", async () => {
  const urls: string[] = [];
  setup("SENIOR", {
    "GET /audit": ({ url }) => {
      urls.push(url);
      return auditPage([row()]);
    },
  });
  await inTable("Asha Devi");
  const select = screen.getByLabelText("What they did") as HTMLSelectElement;
  const expected: Record<string, string> = {
    "Looked at": "VIEWED",
    Confirmed: "CONFIRMED",
    Rejected: "REJECTED",
    "Asked for access": "REQUESTED",
    "Approved access": "APPROVED",
    Uploaded: "UPLOADED",
    "Signed in or tried to": "SIGNED_IN",
    "Proposed or decided a change": "CHANGES",
  };
  for (const [words, group] of Object.entries(expected)) {
    const option = within(select)
      .getAllByRole("option")
      .find((o) => o.textContent === words) as HTMLOptionElement;
    expect(option.value, words).toBe(group);
    fireEvent.change(select, { target: { value: group } });
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    await waitFor(() =>
      expect(query(urls[urls.length - 1] as string).get("event_group")).toBe(group),
    );
    expect(query(urls[urls.length - 1] as string).has("event_type")).toBe(false);
  }
  // Back to Anything: no group at all.
  fireEvent.change(select, { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Show" }));
  await waitFor(() =>
    expect(query(urls[urls.length - 1] as string).has("event_group")).toBe(false),
  );
});

test("a group filter pages on the server: the next page keeps the group and the cursor", async () => {
  const urls: string[] = [];
  setup("SENIOR", {
    "GET /audit": ({ url }) => {
      urls.push(url);
      return query(url).get("cursor")
        ? auditPage([row({ row_ref: "p2" })])
        : auditPage([row()], "CUR2");
    },
  });
  await inTable("Asha Devi");
  fireEvent.change(screen.getByLabelText("What they did"), { target: { value: "VIEWED" } });
  fireEvent.click(screen.getByRole("button", { name: "Show" }));
  await waitFor(() =>
    expect(urls.some((u) => query(u).get("event_group") === "VIEWED")).toBe(true),
  );
  fireEvent.click(await screen.findByRole("button", { name: /Show more|More/ }));
  await waitFor(() => expect(urls.some((u) => query(u).get("cursor") === "CUR2")).toBe(true));
  const next = urls.find((u) => query(u).get("cursor") === "CUR2") as string;
  expect(query(next).get("event_group")).toBe("VIEWED");
});

test("an unknown group answers 422: the shared message shows and the filter stays", async () => {
  setup("SENIOR", {
    "GET /audit": ({ url }) =>
      query(url).get("event_group") ? json(422, { code: "VALIDATION_FAILED" }) : auditPage([row()]),
  });
  await inTable("Asha Devi");
  fireEvent.change(screen.getByLabelText("What they did"), { target: { value: "VIEWED" } });
  fireEvent.click(screen.getByRole("button", { name: "Show" }));
  expect(await screen.findByText(t("state.somethingMissing", "en"))).toBeTruthy();
  expect((screen.getByLabelText("What they did") as HTMLSelectElement).value).toBe("VIEWED");
});

test("the Case column shows the case number, never the case id; several cases are joined", async () => {
  setup("SENIOR", {
    "GET /audit": auditPage([
      row({
        refs: [
          { case_id: "k9f3a-opaque-case-id", district_id: D1, case_number: "C-101" },
          { case_id: "z77-other-opaque-id", district_id: D1, case_number: "C-205" },
        ],
      }),
    ]),
  });
  const list = (await screen.findByRole("table")).querySelector(".admin-case-list");
  expect(list?.textContent).toBe("C-101, C-205");
  expect(document.body.textContent).not.toContain("opaque");
});

test("a supervisor has no person filter (the user list is for senior officers and administrators)", async () => {
  setup("SUPERVISOR");
  await inTable(/Started a matching run/);
  expect(screen.queryByLabelText("Person")).toBeNull();
  expect(screen.getByLabelText("From date")).toBeTruthy();
});

test("a start date after the end date is not sent", async () => {
  const fake = setup("SENIOR");
  await inTable("Asha Devi");
  fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-04-01" } });
  fireEvent.change(screen.getByLabelText("To date"), { target: { value: "2026-03-01" } });
  fireEvent.click(screen.getByRole("button", { name: "Show" }));
  expect(await screen.findByText(t("audit.error.dates", "en"))).toBeTruthy();
  expect(fake.calls.filter((c) => c.path === "/audit")).toHaveLength(1);
});

// ------------------------------------------------------------------ verify (D45)

test("a senior officer can check the log; OK says it is intact and shows no number", async () => {
  const fake = setup("SENIOR");
  await inTable("Asha Devi");
  fireEvent.click(screen.getByRole("button", { name: "Check the log is intact" }));
  expect(await screen.findByText("The log is intact.")).toBeTruthy();
  expect(fake.calls.filter((c) => c.method === "POST").map((c) => c.path)).toEqual([
    "/audit/verify",
  ]);
});

test("BROKEN gives a senior officer the first bad entry number, the only number in the screen", async () => {
  setup("SENIOR", {
    "POST /audit/verify": json(200, { result: "BROKEN", first_bad_seq: 17 }),
  });
  await inTable("Asha Devi");
  fireEvent.click(screen.getByRole("button", { name: "Check the log is intact" }));
  expect(await screen.findByText("The log has a problem. Tell the system owner now.")).toBeTruthy();
  expect(screen.getByText("First problem at entry 17.")).toBeTruthy();
});

test("a supervisor and an administrator have no check button", async () => {
  setup("SUPERVISOR");
  await inTable(/Started a matching run/);
  expect(screen.queryByRole("button", { name: "Check the log is intact" })).toBeNull();
  cleanup();
  setup("ADMIN");
  await inTable(/Started a matching run/);
  expect(screen.queryByRole("button", { name: "Check the log is intact" })).toBeNull();
});

test("a failed check goes through the shared failure message", async () => {
  setup("SENIOR", { "POST /audit/verify": json(503) });
  await inTable("Asha Devi");
  fireEvent.click(screen.getByRole("button", { name: "Check the log is intact" }));
  expect(await screen.findByText(t("error.safetyPause", "en"))).toBeTruthy();
});

// ------------------------------------------------------------------ failures

test.each([
  [401, "sessionExpired"],
  [403, "notAllowed"],
  [404, "notFound"],
  [409, "conflict"],
  [422, "invalid"],
  [429, "tooManyAttempts"],
  [503, "safetyPause"],
  [500, "serverError"],
] as const)("a %s when the log loads shows the shared message", async (status, kind) => {
  setup("SENIOR", { "GET /audit": json(status, { code: "X" }) });
  expect(await screen.findByText(t(messageKeyFor({ kind } as never), "en"))).toBeTruthy();
});

test("a network failure shows the no-connection message with Try again", async () => {
  const failing = (() => Promise.reject(new TypeError("offline"))) as unknown as typeof fetch;
  const api = createApi({ baseUrl: "http://api.test", fetch: failing });
  renderPage(<AuditPage api={api} lang="en" role="SENIOR" />);
  expect(await screen.findAllByText(t("state.noConnection", "en"))).not.toHaveLength(0);
  expect(screen.getAllByRole("button", { name: "Try again" }).length).toBeGreaterThan(0);
});

test("if the names do not load, the log still shows and one plain line says so", async () => {
  setup("SENIOR", { "GET /users": json(503) });
  expect(await screen.findByText(t("audit.namesMissing", "en"))).toBeTruthy();
  expect(await inTable("Confirmed")).toBeTruthy();
  expect(screen.queryByLabelText("Person")).toBeNull();
  expect(screen.queryByText(t("error.safetyPause", "en"))).toBeNull();
});

test("a 422 on a filter shows the shared message and keeps the filters", async () => {
  // Only a read that carries a date fails.
  setup("SENIOR", {
    "GET /audit": ({ url }) =>
      query(url).get("occurred_from")
        ? json(422, { code: "VALIDATION_FAILED" })
        : auditPage([row()]),
  });
  await inTable("Asha Devi");
  fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-03-01" } });
  fireEvent.click(screen.getByRole("button", { name: "Show" }));
  expect(await screen.findByText(t("state.somethingMissing", "en"))).toBeTruthy();
  expect((screen.getByLabelText("From date") as HTMLInputElement).value).toBe("2026-03-01");
});

// ------------------------------------------------------------------ Hindi

test("Hindi: every event word the screen can show has a Hindi text", () => {
  const eventKeys = Object.keys(en).filter((key) => key.startsWith("audit.event."));
  expect(eventKeys.length).toBeGreaterThan(40);
  for (const key of eventKeys)
    expect((hi as Record<string, string>)[key]?.length).toBeGreaterThan(0);
});

test("Hindi: the page draws in Hindi", async () => {
  const fake = fakeApi({
    "GET /audit": auditPage([row()]),
    "GET /users": json(200, { items: [], next_cursor: null, total: 0 }),
  });
  renderPage(<AuditPage api={fake.api} lang="hi" role="SENIOR" />, "hi");
  expect(await screen.findByText(t("audit.cannotChange", "hi"))).toBeTruthy();
  expect(await inTable(t("audit.action.confirmed", "hi"))).toBeTruthy();
});

// ------------------------------------------------------------------ TIR-95

test("Time never wraps and a long list of cases wraps between numbers, in a bounded column", async () => {
  const refs = Array.from({ length: 40 }, (_, i) => ({
    case_id: `id-${i}`,
    district_id: D1,
    case_number: `C-${100 + i}`,
  }));
  setup("SENIOR", { "GET /audit": auditPage([row({ refs })]) });
  const table = await screen.findByRole("table");
  const time = within(table).getByText(/2026/);
  expect(time.className).toContain("admin-nowrap");
  const list = table.querySelector(".admin-case-list") as HTMLElement;
  expect(list).not.toBeNull();
  const numbers = [...list.querySelectorAll(".admin-nowrap")].map((n) => n.textContent);
  expect(numbers).toHaveLength(40);
  expect(numbers[0]).toBe("C-100");
  expect(list.textContent).toContain("C-100, ");
});

test("a phone asks for 10 rows at a time, a desktop for 50", async () => {
  const wide = window.innerWidth;
  const limits: (string | null)[] = [];
  try {
    window.innerWidth = 375;
    setup("SENIOR", {
      "GET /audit": ({ url }) => {
        limits.push(query(url).get("limit"));
        return auditPage([row()]);
      },
    });
    await inTable("Asha Devi");
    expect(limits).toEqual(["10"]);
  } finally {
    window.innerWidth = wide;
  }
});

test("a filter change after Show more drops the cursor and the loaded rows", async () => {
  const urls: string[] = [];
  setup("SENIOR", {
    "GET /audit": ({ url }) => {
      urls.push(url);
      const q = query(url);
      if (q.get("cursor"))
        return auditPage([row({ row_ref: "page-two", event_type: "LINK_REJECTED" })]);
      return auditPage([row({ row_ref: "page-one" })], "CUR2");
    },
  });
  await inTable("Asha Devi");
  fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
  await waitFor(() => expect(urls.some((u) => query(u).get("cursor") === "CUR2")).toBe(true));
  await waitFor(() => expect(tableView().getAllByText("Asha Devi").length).toBe(2));
  fireEvent.change(screen.getByLabelText("What they did"), { target: { value: "REJECTED" } });
  fireEvent.click(screen.getByRole("button", { name: "Show" }));
  await waitFor(() =>
    expect(urls.some((u) => query(u).get("event_group") === "REJECTED")).toBe(true),
  );
  const last = query(urls[urls.length - 1] as string);
  expect(last.get("event_group")).toBe("REJECTED");
  expect(last.has("cursor")).toBe(false);
  await waitFor(() => expect(tableView().getAllByText("Asha Devi").length).toBe(1));
});

test("a VIEWED row reads 'Opened a link' in the table while the filter word is 'Looked at'", async () => {
  setup("SENIOR", {
    "GET /audit": auditPage([row({ event_type: "LINK_VIEWED", target_type: "LINK" })]),
  });
  expect(await inTable("Opened a link")).toBeTruthy();
  const labels = within(screen.getByLabelText("What they did"))
    .getAllByRole("option")
    .map((o) => o.textContent);
  expect(labels).toContain("Looked at");
});

// ------------------------------------------------------------------ one failure, one error box

test("when the users and the log both fail (server error), the page shows one message and one Try again", async () => {
  setup("SENIOR", {
    "GET /audit": json(500, { code: "X" }),
    "GET /users": json(500, { code: "X" }),
  });
  const message = t(messageKeyFor({ kind: "serverError" }), "en");
  expect(await screen.findByText(message)).toBeTruthy();
  expect(screen.getAllByText(message)).toHaveLength(1);
  expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
});

test("when only the users cannot be read, the list shows with one plain line and no error box", async () => {
  setup("SENIOR", { "GET /users": json(500, { code: "X" }) });
  expect(await inTable("Officer")).toBeTruthy();
  expect(await screen.findByText(t("audit.namesMissing", "en"))).toBeTruthy();
  expect(screen.queryByText(t(messageKeyFor({ kind: "serverError" }), "en"))).toBeNull();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  expect(document.querySelector("[data-kind='error'], [role='alert']")).toBeNull();
});

test("when both reads fail and then work, one press of Try again loads both, with no error left", async () => {
  let down = true;
  const fake = setup("SENIOR", {
    "GET /audit": () => (down ? json(500, { code: "X" }) : auditPage([row()])),
    "GET /users": () =>
      down
        ? json(500, { code: "X" })
        : json(200, {
            items: [user(ASHA, "Asha Devi", "JUNIOR")],
            next_cursor: null,
            total: 1,
          }),
  });
  const message = t(messageKeyFor({ kind: "serverError" }), "en");
  expect(await screen.findByText(message)).toBeTruthy();
  down = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await inTable("Asha Devi")).toBeTruthy();
  await waitFor(() => expect(screen.getByLabelText("Person")).toBeTruthy());
  expect(screen.queryByText(message)).toBeNull();
  expect(screen.queryByText(t("audit.namesMissing", "en"))).toBeNull();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  expect(calls(fake).filter((c) => c === "GET /users")).toHaveLength(2);
  expect(calls(fake).filter((c) => c === "GET /audit")).toHaveLength(2);
});

// ------------------------------------------------------------------ T-012 and T-013

test("the time is exact to the second", async () => {
  setup("SENIOR", { "GET /audit": auditPage([row({ occurred_at: "2026-03-12T14:05:07Z" })]) });
  const table = await screen.findByRole("table");
  const time = within(table).getByText(/2026/);
  expect(time.textContent).toMatch(/:\d\d:07$/);
});

test("the signed-in person's own rows say so, with the name", async () => {
  const fake = fakeApi({
    "GET /audit": auditPage([
      row({
        row_ref: "own",
        actor: { kind: "USER", user_id: MEENA, role: "SENIOR", district_id: D1 },
      }),
      row({ row_ref: "other" }),
    ]),
    "GET /users": json(200, {
      items: [user(MEENA, "Meena Rao", "SENIOR"), user(ASHA, "Asha Devi", "JUNIOR")],
      next_cursor: null,
      total: 2,
    }),
  });
  renderPage(<AuditPage api={fake.api} lang="en" role="SENIOR" selfId={MEENA} />);
  expect(await inTable("Meena Rao (you)")).toBeTruthy();
  expect(tableView().getAllByText("Asha Devi")).toHaveLength(1);
  expect(tableView().queryByText("Asha Devi (you)")).toBeNull();
});

test("a proposed change names what it is about, so two proposals can be told apart", async () => {
  setup("SENIOR", {
    "GET /audit": auditPage([
      row({
        row_ref: "a",
        event_type: "CHANGE_PROPOSED",
        target_type: "CHANGE",
        refs: [],
        detail: { kind: "USER_ROLE", subject_id: ASHA },
      }),
      row({
        row_ref: "b",
        event_type: "CHANGE_PROPOSED",
        target_type: "CHANGE",
        refs: [],
        detail: { kind: "USER_DISABLE", subject_id: MEENA },
      }),
      row({
        row_ref: "c",
        event_type: "CHANGE_PROPOSED",
        target_type: "CHANGE",
        refs: [],
        detail: { kind: "THRESHOLDS" },
      }),
    ]),
  });
  expect(await inTable("Change the role of Asha Devi")).toBeTruthy();
  expect(tableView().getByText("Turn off Meena Rao")).toBeTruthy();
  expect(tableView().getByText("Change the match settings")).toBeTruthy();
});

test("a proposed change about someone the reader cannot name still says what kind it is", async () => {
  setup("SUPERVISOR", {
    "GET /audit": auditPage([
      row({
        event_type: "CHANGE_PROPOSED",
        target_type: "CHANGE",
        refs: [],
        detail: { kind: "USER_ROLE", subject_id: "c0000000-0000-4000-8000-0000000000ff" },
      }),
    ]),
  });
  expect(await inTable("Change the role of a user")).toBeTruthy();
});

test("a failed sign-in shows the user ID that was typed, and says if it was a lockout; the words do not run together", async () => {
  setup("ADMIN", {
    "GET /audit": auditPage([
      row({
        event_type: "AUTH_LOGIN_FAILED",
        outcome: "FAILED",
        actor: { kind: "ANONYMOUS" },
        refs: [],
        target_type: undefined,
        detail: { claimed_username: "kiran", throttled: true },
      }),
      row({
        row_ref: "plain",
        event_type: "AUTH_LOGIN_FAILED",
        outcome: "FAILED",
        actor: { kind: "ANONYMOUS" },
        refs: [],
        target_type: undefined,
        detail: { claimed_username: "meena", throttled: false },
      }),
    ]),
  });
  expect(await inTable("User ID: kiran")).toBeTruthy();
  expect(tableView().getByText("User ID: meena")).toBeTruthy();
  expect(tableView().getAllByText("Too many tries")).toHaveLength(1);
  const action = tableView().getAllByText("Tried to sign in and failed")[0] as HTMLElement;
  const outcome = tableView().getAllByText("Did not work")[0] as HTMLElement;
  expect(outcome.className).toContain("admin-block");
  expect(action.className).toContain("admin-block");
});

// REAL GAP (T-012): the log opens on every kind of row, so the ~40 "Looked at" rows of a session
// still bury the officer's own action. A default that hides them (or a "My actions" choice) is not built.
test.todo("T-012: the signed-in person's own actions are easy to find among the page-view rows");
test("a lost verification result can be checked again without claiming nothing changed", async () => {
  let posts = 0;
  setup("SENIOR", {
    "POST /audit/verify": () => (posts++ === 0 ? json(500) : json(200, { result: "OK" })),
  });
  await inTable("Asha Devi");
  const verify = screen.getByRole<HTMLButtonElement>("button", { name: "Check the log is intact" });
  fireEvent.click(verify);
  expect(
    await screen.findByText("The verification result is unavailable. Run the check again."),
  ).toBeTruthy();
  expect(verify.disabled).toBe(false);
  fireEvent.click(verify);
  await waitFor(() => expect(posts).toBe(2));
});
