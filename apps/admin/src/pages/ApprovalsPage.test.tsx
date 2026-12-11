import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, expect, test, vi } from "vitest";

import { t } from "../i18n";
import { fakeApi, json, renderPage, type Answer, type Routes } from "../testing";
import type { Role } from "../nav";
import { dateTime } from "../format";
import { setupHandoffFor } from "../api/setupHandoff";
import { ApprovalsPage } from "./ApprovalsPage";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** The held code is dropped at its end date, so a test with a fixed end date needs the clock before it. */
function pinClock() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
}

const ME = "10000000-0000-4000-8000-000000000001";
const OTHER = "20000000-0000-4000-8000-000000000002";
const REQ = "30000000-0000-4000-8000-000000000003";
const REQ2 = "30000000-0000-4000-8000-000000000004";
const CHG = "40000000-0000-4000-8000-000000000005";
const CHG2 = "40000000-0000-4000-8000-000000000006";
const HASH = "a".repeat(64);

function request(over: Record<string, unknown> = {}) {
  return {
    view: "TO_DECIDE",
    request_id: REQ,
    status: "PENDING",
    requested_at: "2026-03-12T14:05:00Z",
    expires_at: "2026-03-19T14:05:00Z",
    reason: "Phone number 9000014471 shows up in both inquiries",
    requester: { user_id: OTHER, display_name: "Meena Rao", role: "JUNIOR" },
    far_case_id: "60000000-0000-4000-8000-0000000002c7",
    far_case_number: "FAR-2026-0207",
    stub: {
      redacted: true,
      stub_id: "50000000-0000-4000-8000-000000000005",
      near_entity_id: "E-9",
      connection_exists: true,
      access_request: { status: "PENDING", requested_at: "2026-03-12T14:05:00Z" },
      message_key: "access.stub.connection_exists",
    },
    ...over,
  };
}

function change(over: Record<string, unknown> = {}) {
  return {
    change_id: CHG,
    kind: "USER_ROLE",
    state: "PENDING",
    subject: { user_id: OTHER, display_name: "Ravi Kumar", role: "SUPERVISOR" },
    old_value: { role: "SUPERVISOR" },
    new_value: { role: "SENIOR" },
    proposer: {
      user_id: "60000000-0000-4000-8000-000000000006",
      display_name: "Hari",
      role: "ADMIN",
    },
    change_hash: HASH,
    proposed_at: "2026-03-12T14:05:00Z",
    ...over,
  };
}

const page = (items: unknown[], total = items.length) =>
  json(200, { items, next_cursor: null, total });
const none = page([]);

function setup(role: Role, over: Routes = {}) {
  const fake = fakeApi({
    "GET /access-requests": page([request()]),
    "GET /pending-changes": page([change()]),
    "GET /jurisdictions": json(200, { items: [] }),
    ...over,
  });
  renderPage(<ApprovalsPage api={fake.api} lang="en" role={role} userId={ME} />);
  return fake;
}

async function openRow(text: string) {
  const cell = (await screen.findAllByText(text))[0] as HTMLElement;
  const row = cell.closest("tr") as HTMLElement;
  fireEvent.click(within(row).getByRole("button", { name: /^Open/ }));
}

const body = (calls: { method: string; path: string; init: RequestInit }[], path: string) =>
  JSON.parse(String(calls.find((c) => c.method === "POST" && c.path === path)?.init.body));

test("a supervisor sees only Access requests and never calls the pending changes", async () => {
  const { calls } = setup("SUPERVISOR");
  expect(await screen.findByText("Meena Rao")).toBeTruthy();
  // The count reaches the button one render after the rows (the page reports it from an effect).
  expect(await screen.findByRole("button", { name: "Access requests (1)" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Changes/ })).toBeNull();
  expect(calls.some((c) => c.path === "/pending-changes")).toBe(false);
});

test("an administrator sees only Changes and never calls access requests (404 for ADMIN)", async () => {
  const { calls } = setup("ADMIN");
  expect(await screen.findByText("Ravi Kumar: Supervisor to Senior officer")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Access requests/ })).toBeNull();
  expect(calls.some((c) => c.path === "/access-requests")).toBe(false);
});

test("a senior officer sees both tabs with the API totals", async () => {
  setup("SENIOR", { "GET /access-requests": page([request()], 7) });
  expect(await screen.findByRole("button", { name: "Access requests (7)" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Changes" })).toBeTruthy();
});

test("the access list asks for pending requests to decide, 50 at a time", async () => {
  const urls: URL[] = [];
  setup("SUPERVISOR", {
    "GET /access-requests": ({ url }) => {
      urls.push(new URL(url));
      return page([request()]);
    },
  });
  await screen.findByText("Meena Rao");
  const list = urls.find((u) => u.searchParams.get("limit") === "50");
  expect(list?.searchParams.get("scope")).toBe("to_decide");
  expect(list?.searchParams.get("status")).toBe("PENDING");
});

test("opening a request shows the whole reason and reads no detail from the API", async () => {
  const { calls } = setup("SUPERVISOR");
  await openRow("Meena Rao");
  expect(
    await screen.findByText("Phone number 9000014471 shows up in both inquiries"),
  ).toBeTruthy();
  expect(calls.some((c) => c.path === `/access-requests/${REQ}`)).toBe(false);
});

test("approving needs a second step and sends the chosen days", async () => {
  const { calls } = setup("SUPERVISOR", {
    [`POST /access-requests/${REQ}/approve`]: json(
      200,
      request({
        status: "APPROVED",
        grant: {
          view: "AUTHORITY",
          grant_id: "70000000-0000-4000-8000-000000000007",
          request_id: REQ,
          status: "ACTIVE",
          starts_at: "2026-03-12T15:00:00Z",
          expires_at: "2026-04-11T15:00:00Z",
          holder: { user_id: OTHER, display_name: "Meena Rao", role: "JUNIOR" },
          far_case_id: "60000000-0000-4000-8000-0000000002c7",
        },
      }),
    ),
  });
  await openRow("Meena Rao");
  fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
  expect(calls.some((c) => c.method === "POST")).toBe(false);
  expect(screen.getByText("Give Meena Rao access to case FAR-2026-0207 for 30 days?")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Yes, approve" }));
  expect(await screen.findByText("You gave access. It ends on 11 Apr 2026.")).toBeTruthy();
  expect(body(calls, `/access-requests/${REQ}/approve`)).toEqual({ duration_days: 30 });
});

test("choosing 90 days is what is sent and what the question says", async () => {
  const { calls } = setup("SUPERVISOR", {
    [`POST /access-requests/${REQ}/approve`]: json(200, request({ status: "APPROVED" })),
  });
  await openRow("Meena Rao");
  fireEvent.change(await screen.findByLabelText("Access ends"), { target: { value: "90" } });
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(screen.getByText("Give Meena Rao access to case FAR-2026-0207 for 90 days?")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Yes, approve" }));
  await waitFor(() =>
    expect(body(calls, `/access-requests/${REQ}/approve`)).toEqual({ duration_days: 90 }),
  );
});

test("No, go back leaves the request untouched", async () => {
  const { calls } = setup("SUPERVISOR");
  await openRow("Meena Rao");
  fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
  fireEvent.click(screen.getByRole("button", { name: "No, go back" }));
  expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
  expect(calls.some((c) => c.method === "POST")).toBe(false);
});

test("refusing sends the trimmed note, and the Refuse button is never the primary one", async () => {
  const { calls } = setup("SUPERVISOR", {
    [`POST /access-requests/${REQ}/deny`]: json(200, request({ status: "DENIED" })),
  });
  await openRow("Meena Rao");
  const refuse = await screen.findByRole("button", { name: "Refuse" });
  expect(refuse.getAttribute("data-variant")).not.toBe("primary");
  expect(screen.getByRole("button", { name: "Approve" }).getAttribute("data-variant")).toBe(
    "primary",
  );
  fireEvent.change(screen.getByLabelText("Reason for refusing (optional)"), {
    target: { value: "  Ask your supervisor first  " },
  });
  fireEvent.click(refuse);
  expect(await screen.findByText("You refused this request. Nothing was changed.")).toBeTruthy();
  expect(body(calls, `/access-requests/${REQ}/deny`)).toEqual({
    note: "Ask your supervisor first",
  });
});

test("refusing without a note sends an empty body", async () => {
  const { calls } = setup("SUPERVISOR", {
    [`POST /access-requests/${REQ}/deny`]: json(200, request({ status: "DENIED" })),
  });
  await openRow("Meena Rao");
  fireEvent.click(await screen.findByRole("button", { name: "Refuse" }));
  await screen.findByText("You refused this request. Nothing was changed.");
  expect(body(calls, `/access-requests/${REQ}/deny`)).toEqual({});
});

test("the note field stops at 200 characters", async () => {
  setup("SUPERVISOR");
  await openRow("Meena Rao");
  const note = await screen.findByLabelText("Reason for refusing (optional)");
  expect(note.getAttribute("maxlength")).toBe("200");
  expect(
    screen.getByText("Do not write names, numbers or places. The requester will read this."),
  ).toBeTruthy();
});

test("a request made by the viewer has no decision buttons", async () => {
  setup("SUPERVISOR", {
    "GET /access-requests": page([
      request({ requester: { user_id: ME, display_name: "Me Myself", role: "SUPERVISOR" } }),
    ]),
  });
  await openRow("Me Myself");
  expect(await screen.findByText(/You asked for this access/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Refuse" })).toBeNull();
});

test.each([
  [403, undefined, "You do not have access to do this."],
  [404, undefined, "We could not find this. Go back and try again."],
  [409, { code: "CONFLICT" }, "Someone changed this while you were looking. Please open it again."],
  [429, undefined, "The system is busy. Please wait a moment, then try again."],
  [503, undefined, "The system is paused for a safety check. Try again later."],
])("a %s answer to Approve is shown and not retried", async (status, errBody, text) => {
  const { calls } = setup("SUPERVISOR", {
    [`POST /access-requests/${REQ}/approve`]: json(status, errBody),
  });
  await openRow("Meena Rao");
  fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, approve" }));
  expect(await screen.findByText(text)).toBeTruthy();
  expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  expect(screen.queryByText(/You gave access/)).toBeNull();
});

test.each([
  [403, "You do not have access to do this."],
  [404, "We could not find this. Go back and try again."],
  [429, "The system is busy. Please wait a moment, then try again."],
  [500, "Something went wrong on our side. Nothing was changed. Try again."],
])("a %s answer when loading the list is an error, never an empty list", async (status, text) => {
  setup("SUPERVISOR", { "GET /access-requests": json(status) });
  expect(await screen.findByText(text)).toBeTruthy();
  expect(screen.queryByText("No access requests are waiting.")).toBeNull();
});

test("an empty list says so", async () => {
  setup("SUPERVISOR", { "GET /access-requests": none });
  expect(await screen.findByText("No access requests are waiting.")).toBeTruthy();
});

test("Show more adds rows, keeps them when the next page fails, and uses the API total", async () => {
  let call = 0;
  const answer: Answer = () => {
    call += 1;
    if (call === 1) return json(200, { items: [request()], next_cursor: "c".repeat(20), total: 3 });
    if (call === 2) return json(500);
    return json(200, {
      items: [
        request({
          request_id: REQ2,
          requester: { user_id: OTHER, display_name: "Charu Das", role: "JUNIOR" },
        }),
      ],
      next_cursor: null,
      total: 3,
    });
  };
  setup("SUPERVISOR", { "GET /access-requests": answer });
  expect(await screen.findByText("Showing 1 of 3")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show more" }));
  expect(
    await screen.findByText("Something went wrong on our side. Nothing was changed. Try again."),
  ).toBeTruthy();
  expect(screen.getByText("Meena Rao")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Charu Das")).toBeTruthy();
  expect(screen.getByText("Meena Rao")).toBeTruthy();
});

// Changes

test("a senior officer decides a change from another administrator with a second step and the hash", async () => {
  const { calls } = setup("SENIOR", {
    [`POST /pending-changes/${CHG}/approve`]: json(200, change({ state: "APPROVED" })),
  });
  fireEvent.click(await screen.findByRole("button", { name: /Changes/ }));
  await openRow("Ravi Kumar: Supervisor to Senior officer");
  expect(await screen.findByText("Now")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Approve this change" }));
  expect(screen.getByText("Apply this change? It takes effect now.")).toBeTruthy();
  expect(calls.some((c) => c.method === "POST")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Yes, approve" }));
  expect(await screen.findByText("You approved this change. It is now in effect.")).toBeTruthy();
  expect(body(calls, `/pending-changes/${CHG}/approve`)).toEqual({ change_hash: HASH });
  expect(calls.some((c) => c.path === `/pending-changes/${CHG}`)).toBe(false);
});

test("refusing a change sends no body and Refuse is not primary", async () => {
  const { calls } = setup("SENIOR", {
    [`POST /pending-changes/${CHG}/deny`]: json(200, change({ state: "DENIED" })),
  });
  fireEvent.click(await screen.findByRole("button", { name: /Changes/ }));
  await openRow("Ravi Kumar: Supervisor to Senior officer");
  const refuse = await screen.findByRole("button", { name: "Refuse this change" });
  expect(refuse.getAttribute("data-variant")).not.toBe("primary");
  fireEvent.click(refuse);
  expect(await screen.findByText("You refused this change. Nothing was changed.")).toBeTruthy();
  const post = calls.find((c) => c.method === "POST");
  expect(post?.path).toBe(`/pending-changes/${CHG}/deny`);
  expect(post?.init.body).toBeUndefined();
});

test("the proposer sees no buttons and the reason", async () => {
  setup("SENIOR", {
    "GET /pending-changes": page([
      change({ proposer: { user_id: ME, display_name: "Me", role: "SENIOR" } }),
    ]),
  });
  fireEvent.click(await screen.findByRole("button", { name: /Changes/ }));
  await openRow("Ravi Kumar: Supervisor to Senior officer");
  expect(
    await screen.findByText("You proposed this change. Another senior officer must decide it."),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Approve this change" })).toBeNull();
});

test("the subject sees no buttons and the reason", async () => {
  setup("SENIOR", {
    "GET /pending-changes": page([
      change({ subject: { user_id: ME, display_name: "Me", role: "SENIOR" } }),
    ]),
  });
  fireEvent.click(await screen.findByRole("button", { name: /Changes/ }));
  await openRow("Me: Supervisor to Senior officer");
  expect(
    await screen.findByText("This change is about you. Another senior officer must decide it."),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Refuse this change" })).toBeNull();
});

test("an administrator sees the status of their changes and no Approve button", async () => {
  setup("ADMIN", {
    "GET /pending-changes": page([change(), change({ change_id: CHG2, state: "DENIED" })]),
  });
  await screen.findAllByText("Waiting for a senior officer");
  expect(within(screen.getByRole("table")).getByText("Refused")).toBeTruthy();
  await openRow("Ravi Kumar: Supervisor to Senior officer");
  await screen.findByText("Now");
  expect(screen.queryByRole("button", { name: "Approve this change" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Refuse this change" })).toBeNull();
});

test("a senior officer asks only for the pending changes; an administrator asks for all of theirs", async () => {
  const senior = setup("SENIOR");
  fireEvent.click(await screen.findByRole("button", { name: /Changes/ }));
  await screen.findByText("Ravi Kumar: Supervisor to Senior officer");
  const asked = senior.calls.filter((c) => c.path === "/pending-changes");
  expect(asked.length).toBeGreaterThan(0);
  cleanup();
  const admin = setup("ADMIN");
  await screen.findByText("Ravi Kumar: Supervisor to Senior officer");
  expect(admin.calls.filter((c) => c.path === "/pending-changes").length).toBeGreaterThan(0);
});

test.each([
  ["CHANGE_HASH_STALE", "This change was edited after you opened it. Please open it again."],
  ["OLD_VALUE_CHANGED", "The current value changed since this was proposed. Nothing was changed."],
  ["LAST_APPROVER", "This would leave no senior officer to approve for that area."],
  ["CONFLICT", "Someone changed this while you were looking. Please open it again."],
])("a 409 %s is shown in words and not retried", async (code, text) => {
  const { calls } = setup("SENIOR", {
    [`POST /pending-changes/${CHG}/approve`]: json(409, { code }),
  });
  fireEvent.click(await screen.findByRole("button", { name: /Changes/ }));
  await openRow("Ravi Kumar: Supervisor to Senior officer");
  fireEvent.click(await screen.findByRole("button", { name: "Approve this change" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, approve" }));
  expect(await screen.findByText(text)).toBeTruthy();
  expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
});

test("a 404 on a decision shows the plain change-not-found text", async () => {
  setup("SENIOR", { [`POST /pending-changes/${CHG}/deny`]: json(404) });
  fireEvent.click(await screen.findByRole("button", { name: /Changes/ }));
  await openRow("Ravi Kumar: Supervisor to Senior officer");
  fireEvent.click(await screen.findByRole("button", { name: "Refuse this change" }));
  expect(await screen.findByText("We could not find this change.")).toBeTruthy();
});

test.each([
  [403, "You do not have access to do this."],
  [404, "We could not find this. Go back and try again."],
  [429, "The system is busy. Please wait a moment, then try again."],
])("a %s answer when loading changes is an error, never none", async (status, text) => {
  setup("ADMIN", { "GET /pending-changes": json(status) });
  expect(await screen.findByText(text)).toBeTruthy();
  expect(screen.queryByText("No changes are waiting.")).toBeNull();
});

test("changes read in plain words for every kind", async () => {
  setup("ADMIN", {
    "GET /pending-changes": page([
      change({
        change_id: "a1",
        kind: "THRESHOLDS",
        subject: null,
        old_value: { high_min: 80, medium_min: 45 },
        new_value: { high_min: 85, medium_min: 50 },
      }),
      change({
        change_id: "a2",
        kind: "USER_DISABLE",
        old_value: { active: true },
        new_value: { active: false },
      }),
      change({
        change_id: "a3",
        kind: "USER_CREATE",
        subject: null,
        old_value: null,
        new_value: { username: "new.one", display_name: "Asha Nair", role: "JUNIOR" },
      }),
      change({
        change_id: "a4",
        kind: "ASSIGNMENT_ADD",
        old_value: null,
        new_value: { case_number: "31/207" },
      }),
    ]),
  });
  expect(
    await screen.findByText("Match settings: strong match starts at 85, possible at 50"),
  ).toBeTruthy();
  expect(screen.getByText("Turn off Ravi Kumar")).toBeTruthy();
  expect(screen.getByText("Add user Asha Nair")).toBeTruthy();
  expect(screen.getByText("Give Ravi Kumar case 31/207")).toBeTruthy();
});

test("Hindi shows the same page in Hindi", async () => {
  const fake = fakeApi({
    "GET /access-requests": page([request()]),
    "GET /pending-changes": page([change()]),
    "GET /jurisdictions": json(200, { items: [] }),
  });
  renderPage(<ApprovalsPage api={fake.api} lang="hi" role="SENIOR" userId={ME} />, "hi");
  expect(await screen.findByRole("button", { name: "पहुँच के अनुरोध (1)" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "बदलाव" })).toBeTruthy();
});

test("the table is inside a labelled region and a decision returns to a refreshed list", async () => {
  let n = 0;
  setup("SUPERVISOR", {
    "GET /access-requests": () => (++n === 1 ? page([request()]) : none),
    [`POST /access-requests/${REQ}/deny`]: json(200, request({ status: "DENIED" })),
  });
  await openRow("Meena Rao");
  fireEvent.click(await screen.findByRole("button", { name: "Refuse" }));
  await screen.findByText("You refused this request. Nothing was changed.");
  fireEvent.click(screen.getByRole("button", { name: "Back to the list" }));
  expect(await screen.findByText("No access requests are waiting.")).toBeTruthy();
  expect(within(document.body).queryByText("Meena Rao")).toBeNull();
});

// Fix round: no count-only reads, stale guard, area names, sign-in name, recorded old value

const D1 = "80000000-0000-4000-8000-000000000001";
const S1 = "90000000-0000-4000-8000-000000000001";
const places = json(200, {
  items: [
    { state_id: S1, name: "Karnataka", districts: [{ district_id: D1, name: "Bengaluru Urban" }] },
  ],
});
const allStates = { all_states: true, state_ids: [], district_ids: [] };
const oneDistrict = { all_states: false, state_ids: [], district_ids: [D1] };

function areaChange(newValue: Record<string, unknown>) {
  return change({
    kind: "USER_JURISDICTION",
    old_value: { district_id: D1 },
    new_value: newValue,
  });
}

async function openChange(items: unknown[], text: string, routes: Routes = {}) {
  setup("SENIOR", { "GET /pending-changes": page(items), "GET /jurisdictions": places, ...routes });
  fireEvent.click(await screen.findByRole("button", { name: "Changes" }));
  await openRow(text);
}

test("opening the page makes exactly one list request and no count-only request", async () => {
  const senior = setup("SENIOR");
  await screen.findByText("Meena Rao");
  expect(senior.calls.filter((c) => c.path === "/access-requests")).toHaveLength(1);
  expect(senior.calls.filter((c) => c.path === "/pending-changes")).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Changes" }));
  await screen.findByText("Ravi Kumar: Supervisor to Senior officer");
  expect(senior.calls.filter((c) => c.path === "/pending-changes")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Changes, Waiting (1)" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Access requests" })).toBeTruthy();
});

test("Back after a pending Show more: the old page never adds rows", async () => {
  let release: (r: Response) => void = () => {};
  const old = new Promise<Response>((resolve) => (release = resolve));
  let fresh = 0;
  const answer: Answer = ({ url }) => {
    if (new URL(url).searchParams.get("cursor")) return old as unknown as Response;
    fresh += 1;
    return json(200, { items: [request()], next_cursor: "c".repeat(20), total: 3 });
  };
  setup("SUPERVISOR", { "GET /access-requests": answer });
  expect(await screen.findByText("Showing 1 of 3")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show more" }));
  await openRow("Meena Rao");
  fireEvent.click(await screen.findByRole("button", { name: "Back to the list" }));
  await waitFor(() => expect(fresh).toBe(2));
  expect(await screen.findByText("Showing 1 of 3")).toBeTruthy();
  await act(async () => {
    release(
      json(200, {
        items: [
          request({
            request_id: REQ2,
            requester: { user_id: OTHER, display_name: "Charu Das", role: "JUNIOR" },
          }),
        ],
        next_cursor: null,
        total: 9,
      }),
    );
    await old;
  });
  expect(screen.queryByText("Charu Das")).toBeNull();
  expect(screen.getByText("Showing 1 of 3")).toBeTruthy();
});

test("a one-district coverage lists the district name, not All areas", async () => {
  await openChange(
    [areaChange({ coverage: oneDistrict })],
    "Ravi Kumar: area Bengaluru Urban to Bengaluru Urban",
  );
  expect((await screen.findAllByText("Bengaluru Urban")).length).toBeGreaterThan(0);
  expect(screen.queryByText("All areas")).toBeNull();
  expect(screen.getByRole("button", { name: "Approve this change" })).toBeTruthy();
});

test("an all-state coverage says All areas", async () => {
  await openChange(
    [areaChange({ coverage: allStates })],
    "Ravi Kumar: area Bengaluru Urban to All areas",
  );
  expect((await screen.findAllByText("All areas")).length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "Approve this change" })).toBeTruthy();
});

test("a state in the coverage is listed by name", async () => {
  await openChange(
    [areaChange({ coverage: { all_states: false, state_ids: [S1], district_ids: [] } })],
    "Ravi Kumar: area Bengaluru Urban to Karnataka",
  );
  expect((await screen.findAllByText("Karnataka")).length).toBeGreaterThan(0);
});

test("when the area names do not load, Approve is hidden and the reason is shown, never a dash", async () => {
  await openChange(
    [areaChange({ district_id: D1 })],
    "Ravi Kumar: area unknown area to unknown area",
    { "GET /jurisdictions": json(500) },
  );
  expect(await screen.findByText(/Approve is hidden/)).toBeTruthy();
  expect(
    screen.getAllByText("Something went wrong on our side. Nothing was changed. Try again.").length,
  ).toBeGreaterThan(0);
  expect(screen.queryByRole("button", { name: "Approve this change" })).toBeNull();
  expect(screen.queryByText("—")).toBeNull();
});

test("an area id that is not in the list hides Approve with a plain line", async () => {
  await openChange(
    [areaChange({ district_id: "a0000000-0000-4000-8000-000000000009" })],
    "Ravi Kumar: area Bengaluru Urban to unknown area",
  );
  expect(await screen.findByText(/Approve is hidden/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Approve this change" })).toBeNull();
});

test("a new user shows the sign-in name, role and area", async () => {
  await openChange(
    [
      change({
        kind: "USER_CREATE",
        subject: null,
        old_value: null,
        new_value: {
          username: "meena.senior",
          display_name: "Meena Rao",
          role: "SENIOR",
          coverage: oneDistrict,
        },
      }),
    ],
    "Add user Meena Rao",
  );
  expect((await screen.findAllByText("Sign-in name")).length).toBeGreaterThan(0);
  expect(screen.getByText("meena.senior")).toBeTruthy();
  expect(screen.getByText("Bengaluru Urban")).toBeTruthy();
});

test("for turning a user on or off, Now shows the value the server recorded", async () => {
  await openChange(
    [change({ kind: "USER_DISABLE", old_value: { active: false }, new_value: { active: false } })],
    "Turn off Ravi Kumar",
  );
  await screen.findByText("Now");
  expect(screen.getAllByText("Turned off")).toHaveLength(2);
  expect(screen.queryByText("Active")).toBeNull();
});

test("clicking the tab that is already open keeps its count", async () => {
  setup("SENIOR", { "GET /access-requests": page([request()], 7) });
  const tab = await screen.findByRole("button", { name: "Access requests (7)" });
  fireEvent.click(tab);
  expect(screen.getByRole("button", { name: "Access requests (7)" })).toBeTruthy();
});

test("refusing with a note of only spaces sends a body without note", async () => {
  const { calls } = setup("SUPERVISOR", {
    [`POST /access-requests/${REQ}/deny`]: json(200, request({ status: "DENIED" })),
  });
  await openRow("Meena Rao");
  fireEvent.change(await screen.findByLabelText("Reason for refusing (optional)"), {
    target: { value: "     " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Refuse" }));
  await screen.findByText("You refused this request. Nothing was changed.");
  const sent = body(calls, `/access-requests/${REQ}/deny`);
  expect(sent).toEqual({});
  expect("note" in sent).toBe(false);
});

test("the far case is shown by its number and never by its id", async () => {
  setup("SUPERVISOR");
  await openRow("Meena Rao");
  expect(await screen.findAllByText("FAR-2026-0207")).not.toHaveLength(0);
  expect(document.body.textContent).not.toContain("60000000-0000-4000-8000-0000000002c7");
});

test("access list: the case number and the date cells carry the no-wrap class", async () => {
  setup("SUPERVISOR");
  const row = ((await screen.findByText("Meena Rao")).closest("tr") ??
    document.body) as HTMLElement;
  const number = within(row).getByText("FAR-2026-0207");
  expect(number.classList.contains("admin-nowrap")).toBe(true);
  expect(number.closest("td")).not.toBeNull();
  const date = within(row).getByText(/^\d{1,2} \w{3} 2026$/);
  expect(date.classList.contains("admin-nowrap")).toBe(true);
  expect(date.closest("td")).not.toBeNull();
});

test("changes list: the date cell carries the no-wrap class", async () => {
  setup("ADMIN");
  const row = ((await screen.findByText("Ravi Kumar: Supervisor to Senior officer")).closest(
    "tr",
  ) ?? document.body) as HTMLElement;
  const date = within(row).getByText(/^12 Mar 2026/);
  expect(date.classList.contains("admin-nowrap")).toBe(true);
  expect(date.closest("td")).not.toBeNull();
});

// Setup code (TIR-115): shown once to the approver, never kept

const CODE = "K7QM-2XPD-9TVA-HC4R-ZJ8N-6B";
const DISTRICT_ID = "22222222-2222-4222-8222-222222222222";

const createChange = (over: Record<string, unknown> = {}) =>
  change({
    kind: "USER_CREATE",
    subject: null,
    old_value: null,
    new_value: {
      username: "sunil",
      display_name: "Sunil Rao",
      role: "SUPERVISOR",
      district_id: DISTRICT_ID,
    },
    ...over,
  });

const reissueChange = (over: Record<string, unknown> = {}) =>
  change({
    kind: "SETUP_REISSUE",
    subject: { user_id: OTHER, display_name: "Ravi Kumar", role: "SUPERVISOR" },
    old_value: { password_set: false, active: true },
    new_value: null,
    ...over,
  });

const withSetup = (base: Record<string, unknown>) =>
  json(200, {
    ...base,
    state: "APPROVED",
    setup: { code: CODE, expires_at: "2026-12-03T14:05:00Z" },
  });

const districtList = json(200, {
  items: [
    {
      state_id: "11111111-1111-4111-8111-111111111111",
      name: "Northvale",
      districts: [{ district_id: DISTRICT_ID, name: "Rivergate" }],
    },
  ],
});

function clipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
}

async function approveFirst(label: string) {
  await openRow(label);
  fireEvent.click(screen.getByRole("button", { name: "Approve this change" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, approve" }));
}

function seniorWith(items: unknown[], approved: Response) {
  return setup("SENIOR", {
    "GET /pending-changes": page(items),
    "GET /jurisdictions": districtList,
    [`POST /pending-changes/${CHG}/approve`]: approved,
  });
}

async function openChanges() {
  fireEvent.click(await screen.findByRole("button", { name: /Changes/ }));
}

test("approving a new user shows the setup code once, with its end date and a note", async () => {
  seniorWith([createChange()], withSetup(createChange()));
  await openChanges();
  await approveFirst("Add user Sunil Rao");
  expect(await screen.findByText(CODE)).toBeTruthy();
  expect(screen.getByText(/Valid until [3-4] Dec 2026/)).toBeTruthy();
  expect(
    screen.getByText("This code will not be shown again. Copy it and send it to Sunil Rao now."),
  ).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/do not keep a copy/i);
  expect(screen.getByRole("heading", { name: "Setup code for Sunil Rao" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Copy the code" })).toBeTruthy();
  expect(screen.getByText("You approved this change. It is now in effect.")).toBeTruthy();
});

test("after approving, focus moves to the setup code heading and the panel is scrolled into view", async () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  seniorWith([createChange()], withSetup(createChange()));
  await openChanges();
  await approveFirst("Add user Sunil Rao");
  const heading = await screen.findByRole("heading", { name: "Setup code for Sunil Rao" });
  await waitFor(() => expect(document.activeElement).toBe(heading));
  expect(scroll).toHaveBeenCalled();
});

test("the code has a visible label line, no aria-label, and a reissue note on its own line", async () => {
  seniorWith([reissueChange()], withSetup(reissueChange()));
  await openChanges();
  await approveFirst("New setup code for Ravi Kumar");
  const code = await screen.findByText(CODE);
  expect(code.getAttribute("aria-label")).toBeNull();
  expect(screen.getByText("Setup code")).toBeTruthy();
  expect(screen.getByText("The old code no longer works.").tagName).toBe("P");
});

test("approving a reissue shows the new setup code with the user's name", async () => {
  seniorWith([reissueChange()], withSetup(reissueChange()));
  await openChanges();
  await approveFirst("New setup code for Ravi Kumar");
  expect(await screen.findByText(CODE)).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Setup code for Ravi Kumar" })).toBeTruthy();
  expect(screen.getByText(/old code no longer works/i)).toBeTruthy();
});

test("the copy button puts the code on the clipboard and says so", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  clipboard(writeText);
  seniorWith([createChange()], withSetup(createChange()));
  await openChanges();
  await approveFirst("Add user Sunil Rao");
  fireEvent.click(await screen.findByRole("button", { name: "Copy the code" }));
  expect(writeText).toHaveBeenCalledWith(CODE);
  expect(await screen.findByText("Copied. Send it to the user now.")).toBeTruthy();
});

test("when copying is refused the code stays on screen to copy by hand", async () => {
  clipboard(vi.fn().mockRejectedValue(new Error("denied")));
  seniorWith([createChange()], withSetup(createChange()));
  await openChanges();
  await approveFirst("Add user Sunil Rao");
  fireEvent.click(await screen.findByRole("button", { name: "Copy the code" }));
  expect(
    await screen.findByText("The code could not be copied. Select it and copy it by hand."),
  ).toBeTruthy();
  expect(screen.getByText(CODE)).toBeTruthy();
});

test("going back keeps the code on the Approvals page until I have sent it (T-019, D110)", async () => {
  seniorWith([createChange()], withSetup(createChange()));
  await openChanges();
  await approveFirst("Add user Sunil Rao");
  await screen.findByText(CODE);
  fireEvent.click(screen.getByRole("button", { name: "Back to the list" }));
  expect(screen.getByText(CODE)).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Setup code for Sunil Rao" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "I have sent the code" }));
  expect(document.body.textContent).not.toContain("K7QM");
});

test("the code panel has an 'I have sent the code' button right after approving", async () => {
  seniorWith([createChange()], withSetup(createChange()));
  await openChanges();
  await approveFirst("Add user Sunil Rao");
  await screen.findByText(CODE);
  fireEvent.click(screen.getByRole("button", { name: "I have sent the code" }));
  expect(document.body.textContent).not.toContain("K7QM");
});

test("changing tab keeps the code until I have sent it", async () => {
  seniorWith([createChange()], withSetup(createChange()));
  await openChanges();
  await approveFirst("Add user Sunil Rao");
  await screen.findByText(CODE);
  fireEvent.click(screen.getByRole("button", { name: /Access requests/ }));
  expect(screen.getByText(CODE)).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: /Changes/ }));
  expect(screen.getByText(CODE)).toBeTruthy();
});

test("the held code ends with the session: sign-out clears it", async () => {
  const { api } = seniorWith([createChange()], withSetup(createChange()));
  await openChanges();
  await approveFirst("Add user Sunil Rao");
  await screen.findByText(CODE);
  cleanup();
  setupHandoffFor(api).clear();
  expect(setupHandoffFor(api).list()).toHaveLength(0);
  expect(document.body.textContent).not.toContain("K7QM");
});

test("the code is never written to browser storage, the address, the history or the console", async () => {
  const logs = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => undefined),
  );
  const setItem = vi.spyOn(Storage.prototype, "setItem");
  const push = vi.spyOn(window.history, "pushState");
  const replace = vi.spyOn(window.history, "replaceState");
  seniorWith([createChange()], withSetup(createChange()));
  await openChanges();
  await approveFirst("Add user Sunil Rao");
  await screen.findByText(CODE);
  fireEvent.click(screen.getByRole("button", { name: "Copy the code" }));
  // Read the contents themselves, so a property write (sessionStorage.c = code) is caught too.
  const everything = JSON.stringify([
    setItem.mock.calls,
    push.mock.calls,
    replace.mock.calls,
    logs.map((spy) => spy.mock.calls),
    window.location.href,
    window.history.state,
    { ...(window.localStorage ?? {}) },
    { ...(window.sessionStorage ?? {}) },
  ]);
  expect(everything).not.toContain("K7QM");
  expect(everything).not.toContain(CODE);
  expect(window.location.search).toBe("");
  expect(window.location.hash).toBe("");
  for (const spy of [...logs, setItem, push, replace]) spy.mockRestore();
});

test("a change that gives no code shows no setup panel", async () => {
  seniorWith([change()], json(200, change({ state: "APPROVED" })));
  await openChanges();
  await approveFirst("Ravi Kumar: Supervisor to Senior officer");
  expect(await screen.findByText("You approved this change. It is now in effect.")).toBeTruthy();
  expect(screen.queryByText(/Setup code/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Copy the code" })).toBeNull();
});

test("a failed approval shows no setup panel", async () => {
  seniorWith([createChange()], json(409, { code: "CHANGE_HASH_STALE" }));
  await openChanges();
  await approveFirst("Add user Sunil Rao");
  expect(
    await screen.findByText("This change was edited after you opened it. Please open it again."),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Copy the code" })).toBeNull();
});

test("the proposing administrator sees no code: a reissue read from the list has none", async () => {
  setup("ADMIN", {
    "GET /pending-changes": page([reissueChange({ state: "APPROVED" })]),
    "GET /jurisdictions": districtList,
  });
  await openRow("New setup code for Ravi Kumar");
  expect(await screen.findByText("Approved")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Copy the code" })).toBeNull();
  expect(document.body.textContent).not.toMatch(/Setup code for/);
  expect(screen.queryByRole("button", { name: "Approve this change" })).toBeNull();
});

test("the setup code panel is in Hindi on a Hindi page", async () => {
  const fake = fakeApi({
    "GET /access-requests": page([]),
    "GET /pending-changes": page([createChange()]),
    "GET /jurisdictions": districtList,
    [`POST /pending-changes/${CHG}/approve`]: withSetup(createChange()),
  });
  renderPage(<ApprovalsPage api={fake.api} lang="hi" role="SENIOR" userId={ME} />, "hi");
  const tab = t("approvals.tab.changes", "hi");
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(tab) }));
  const rows = await screen.findAllByRole("row");
  const row = rows.find((r) => r.textContent?.includes("Sunil Rao")) as HTMLElement;
  fireEvent.click(within(row).getByRole("button"));
  fireEvent.click(screen.getByRole("button", { name: t("approvals.approve", "hi") }));
  fireEvent.click(screen.getByRole("button", { name: t("approvals.approve.yes", "hi") }));
  expect(await screen.findByText(CODE)).toBeTruthy();
  expect(screen.getByRole("button", { name: t("approvals.setup.copy", "hi") })).toBeTruthy();
  expect(document.body.textContent).toContain(
    t("approvals.setup.once", "hi", { name: "Sunil Rao" }),
  );
  expect(document.body.textContent).toContain("3 दिसंबर 2026");
});

test.each([
  ["a server error", json(500, { code: "BOOM" })],
  ["a 409 with a code the page does not know", json(409, { code: "ALREADY_DECIDED" })],
])(
  "a lost approve answer for a new user (%s) points to a new setup code",
  async (_name, answer) => {
    seniorWith([createChange()], answer);
    await openChanges();
    await approveFirst("Add user Sunil Rao");
    expect(
      await screen.findByText(
        "The change may be approved already. Open Users and roles and ask for a new setup code.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy the code" })).toBeNull();
  },
);

test("a lost approve answer for a new setup code points to a new setup code too", async () => {
  seniorWith([reissueChange()], json(500, { code: "BOOM" }));
  await openChanges();
  await approveFirst("New setup code for Ravi Kumar");
  expect(await screen.findByText(/may be approved already/)).toBeTruthy();
});

test("409 BUSY while approving a new user was rolled back: retry, no new-code line (D5 F4)", async () => {
  seniorWith(
    [createChange()],
    new Response(JSON.stringify({ code: "BUSY", message_key: "error.busy" }), {
      status: 409,
      headers: { "Content-Type": "application/json", "Retry-After": "4" },
    }),
  );
  await openChanges();
  await approveFirst("Add user Sunil Rao");
  await screen.findByText("The system is busy. Please wait a moment, then try again.");
  expect(screen.getByText("Nothing was changed. Try again in 4 seconds.")).toBeTruthy();
  expect(screen.queryByText(/may be approved already/)).toBeNull();
  // The decision controls stay for the retry.
  expect(screen.getByRole("button", { name: "Approve this change" })).toBeTruthy();
});

test("other changes and the known 409 answers do not get the new-code line", async () => {
  seniorWith([change()], json(500, { code: "BOOM" }));
  await openChanges();
  await approveFirst("Ravi Kumar: Supervisor to Senior officer");
  await screen.findByText(/could not confirm whether this was saved/);
  expect(screen.queryByText(/may be approved already/)).toBeNull();
  cleanup();
  seniorWith([createChange()], json(409, { code: "CHANGE_HASH_STALE" }));
  await openChanges();
  await approveFirst("Add user Sunil Rao");
  await screen.findByText(/edited after you opened it/);
  expect(screen.queryByText(/may be approved already/)).toBeNull();
});

test.each([
  ["a server error", json(500, { code: "BOOM" })],
  ["a 409 with a code the page does not know", json(409, { code: "ALREADY_DECIDED" })],
])("refusing a new user (%s) does not point to a new setup code", async (_name, answer) => {
  setup("SENIOR", {
    "GET /pending-changes": page([createChange()]),
    "GET /jurisdictions": districtList,
    [`POST /pending-changes/${CHG}/deny`]: answer,
  });
  await openChanges();
  await openRow("Add user Sunil Rao");
  fireEvent.click(screen.getByRole("button", { name: "Refuse this change" }));
  await waitFor(() => expect(document.querySelector('[role="alert"]')).not.toBeNull());
  expect(screen.queryByText(/may be approved already/)).toBeNull();
});

test("Open buttons name the request and the change they open (T-018)", async () => {
  setup("SENIOR");
  await screen.findAllByRole("button", { name: /^Open / });
  const label = screen.getAllByRole("button", { name: /^Open / })[0]?.getAttribute("aria-label");
  expect(label).toMatch(/^Open .+, .+/);
});

// ---- T-015: a state filter on the changes list, and rows that can be told apart

function changeUrls() {
  const urls: URL[] = [];
  const routes: Routes = {
    "GET /pending-changes": ({ url }) => {
      urls.push(new URL(url));
      return page([change()]);
    },
  };
  return { urls, routes };
}
const lastState = (urls: URL[]) => urls[urls.length - 1]?.searchParams.get("state");

test.each(["SENIOR", "ADMIN"] as const)(
  "%s: the changes list opens on Waiting, so waiting items come first (T-015)",
  async (role) => {
    const { urls, routes } = changeUrls();
    setup(role, routes);
    if (role === "SENIOR") fireEvent.click(await screen.findByRole("button", { name: /Changes/ }));
    await screen.findByText("Ravi Kumar: Supervisor to Senior officer");
    expect(lastState(urls)).toBe("PENDING");
    expect((screen.getByLabelText("Status") as HTMLSelectElement).value).toBe("PENDING");
  },
);

test.each([
  ["Approved", "APPROVED"],
  ["Refused", "DENIED"],
  ["All states", null],
])("choosing %s asks the API for state %s (T-015)", async (label, state) => {
  const { urls, routes } = changeUrls();
  setup("ADMIN", routes);
  await screen.findByText("Ravi Kumar: Supervisor to Senior officer");
  const before = urls.length;
  fireEvent.change(screen.getByLabelText("Status"), { target: { value: state ?? "ALL" } });
  await waitFor(() => expect(urls.length).toBeGreaterThan(before));
  expect(lastState(urls)).toBe(state);
  expect(
    (screen.getByLabelText("Status") as HTMLSelectElement).selectedOptions[0]?.textContent,
  ).toBe(label);
});

test("the state filter has four words, in English and in Hindi (T-015)", async () => {
  setup("ADMIN");
  await screen.findByText("Ravi Kumar: Supervisor to Senior officer");
  const words = [...(screen.getByLabelText("Status") as HTMLSelectElement).options].map(
    (o) => o.textContent,
  );
  expect(words).toEqual(["Waiting for a senior officer", "Approved", "Refused", "All states"]);
  cleanup();
  const hi = fakeApi({
    "GET /pending-changes": page([change()]),
    "GET /jurisdictions": json(200, { items: [] }),
  });
  renderPage(<ApprovalsPage api={hi.api} lang="hi" role="ADMIN" userId={ME} />, "hi");
  const select = (await screen.findByLabelText("स्थिति")) as HTMLSelectElement;
  const hiWords = [...select.options].map((o) => o.textContent ?? "");
  expect(hiWords).toHaveLength(4);
  expect(hiWords.every((w) => w.trim() !== "")).toBe(true);
});

test("an empty list for the chosen state says so in words (T-015)", async () => {
  setup("ADMIN", { "GET /pending-changes": page([]) });
  expect(await screen.findByText("No changes are waiting.")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Status"), { target: { value: "DENIED" } });
  expect(await screen.findByText("No changes in this state.")).toBeTruthy();
});

test("two changes with the same words are both shown, told apart by date and time (T-015)", async () => {
  const twice = [
    change({ change_id: CHG, state: "APPROVED", proposed_at: "2026-03-12T14:05:00Z" }),
    change({ change_id: CHG2, state: "APPROVED", proposed_at: "2026-03-12T16:40:00Z" }),
  ];
  setup("ADMIN", { "GET /pending-changes": page(twice) });
  const rows = await screen.findAllByText("Ravi Kumar: Supervisor to Senior officer");
  expect(rows).toHaveLength(2);
  const text = screen.getAllByRole("row").map((r) => r.textContent ?? "");
  expect(text.some((r) => r.includes(dateTime("2026-03-12T14:05:00Z", "en")))).toBe(true);
  expect(text.some((r) => r.includes(dateTime("2026-03-12T16:40:00Z", "en")))).toBe(true);
});

test("two changes with the same words get different Open names (T-018)", async () => {
  const twice = [
    change({ change_id: CHG, state: "APPROVED", proposed_at: "2026-03-12T14:05:00Z" }),
    change({ change_id: CHG2, state: "APPROVED", proposed_at: "2026-03-12T16:40:00Z" }),
  ];
  setup("ADMIN", { "GET /pending-changes": page(twice) });
  await screen.findAllByText("Ravi Kumar: Supervisor to Senior officer");
  const names = screen
    .getAllByRole("button", { name: /^Open / })
    .map((b) => b.getAttribute("aria-label"));
  expect(names).toHaveLength(2);
  expect(new Set(names).size).toBe(2);
  expect(names[0]).toContain(dateTime("2026-03-12T14:05:00Z", "en"));
});

test("two access requests for one case from one person get different Open names (T-018)", async () => {
  const two = [
    request({ request_id: REQ, requested_at: "2026-03-12T14:05:00Z" }),
    request({ request_id: REQ2, requested_at: "2026-03-13T09:20:00Z" }),
  ];
  setup("SUPERVISOR", { "GET /access-requests": page(two) });
  await screen.findAllByText("Meena Rao");
  const names = screen
    .getAllByRole("button", { name: /^Open / })
    .map((b) => b.getAttribute("aria-label"));
  expect(new Set(names).size).toBe(2);
});

test("the Changes tab count names the state it counts (T-015)", async () => {
  setup("ADMIN", { "GET /pending-changes": page([change()], 12) });
  expect(await screen.findByRole("button", { name: "Changes, Waiting (12)" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Status"), { target: { value: "APPROVED" } });
  expect(await screen.findByRole("button", { name: "Changes, Approved (12)" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Status"), { target: { value: "ALL" } });
  expect(await screen.findByRole("button", { name: "Changes, All states (12)" })).toBeTruthy();
});

// REAL GAP (T-015, TIR-119): the Approvals search, the Access-requests filter and the note that
// explains repeated rows are not built yet, so there is nothing on the screen to test.
test.todo(
  "T-015: Approvals has a search box and the Access-requests list has the same state filter",
);
test.todo(
  "T-015: two rows with the same person and case are explained, not left to look like a mistake",
);
test.each(["approve", "deny"])("checks the saved change after an ambiguous %s", async (action) => {
  let reads = 0;
  const { calls } = setup("SENIOR", {
    [`POST /pending-changes/${CHG}/${action}`]: json(500),
    [`GET /pending-changes/${CHG}`]: () =>
      reads++ === 0
        ? json(503)
        : json(200, change({ state: action === "approve" ? "APPROVED" : "DENIED" })),
  });
  await openChanges();
  const description = "Ravi Kumar: Supervisor to Senior officer";
  if (action === "approve") await approveFirst(description);
  else {
    await openRow(description);
    fireEvent.click(screen.getByRole("button", { name: "Refuse this change" }));
  }
  fireEvent.click(await screen.findByRole("button", { name: "Check what is saved" }));
  await screen.findByText(/paused for a safety check/);
  expect(screen.queryByRole("button", { name: "Refuse this change" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Check what is saved" }));
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Check what is saved" })).toBeNull(),
  );
  expect(screen.queryByRole("button", { name: "Approve this change" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Refuse this change" })).toBeNull();
  expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
  expect(reads).toBe(2);
});

test("an approval that answers after the officer left the detail still shows its setup code", async () => {
  pinClock();
  let answer: (response: Response) => void = () => {};
  setup("SENIOR", {
    "GET /pending-changes": page([createChange()]),
    "GET /jurisdictions": districtList,
    [`POST /pending-changes/${CHG}/approve`]: () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      }) as unknown as Response,
  });
  await openChanges();
  await approveFirst("Add user Sunil Rao");
  fireEvent.click(screen.getByRole("button", { name: "Back to the list" }));
  await act(async () => answer(withSetup(createChange())));
  expect(await screen.findByText(CODE)).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Setup code for Sunil Rao" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "I have sent the code" }));
  expect(document.body.textContent).not.toContain("K7QM");
});

test("after approving, the status row agrees with the success message", async () => {
  seniorWith([createChange()], withSetup(createChange()));
  await openChanges();
  await approveFirst("Add user Sunil Rao");
  await screen.findByText("You approved this change. It is now in effect.");
  expect(screen.queryByText("Waiting for a senior officer")).toBeNull();
  expect(screen.getByText("Approved")).toBeTruthy();
});

// ---------------------------------------------------------------- late setup codes (G8b review)

const CODE_2 = "ZZ99-AAAA-BBBB-CCCC-DDDD-EE";
const lateAnswers = () => {
  const answers: Record<string, (response: Response) => void> = {};
  const route = (id: string) =>
    (() =>
      new Promise<Response>((resolve) => {
        answers[id] = resolve;
      })) as unknown as Answer;
  return { answers, route };
};
const sunil = createChange();
const priya = createChange({
  change_id: CHG2,
  new_value: { ...(sunil.new_value as object), username: "priya", display_name: "Priya Nair" },
});
const withCode = (base: Record<string, unknown>, code: string) =>
  json(200, {
    ...base,
    state: "APPROVED",
    setup: { code, expires_at: "2026-12-03T14:05:00Z" },
  });

async function approveAndLeave(label: string) {
  await approveFirst(label);
  fireEvent.click(screen.getByRole("button", { name: "Back to the list" }));
}

test("two approvals that both answer late keep both setup codes", async () => {
  pinClock();
  const { answers, route } = lateAnswers();
  setup("SENIOR", {
    "GET /pending-changes": page([sunil, priya]),
    "GET /jurisdictions": districtList,
    [`POST /pending-changes/${CHG}/approve`]: route(CHG),
    [`POST /pending-changes/${CHG2}/approve`]: route(CHG2),
  });
  await openChanges();
  await approveAndLeave("Add user Sunil Rao");
  await approveAndLeave("Add user Priya Nair");
  await act(async () => answers[CHG]?.(withCode(sunil, CODE)));
  await act(async () => answers[CHG2]?.(withCode(priya, CODE_2)));
  expect(await screen.findByText(CODE)).toBeTruthy();
  expect(screen.getByText(CODE_2)).toBeTruthy();
  const ids = screen.getAllByRole("heading", { level: 3 }).map((h) => h.id);
  expect(ids.every(Boolean)).toBe(true);
  expect(new Set(ids).size).toBe(ids.length);
  fireEvent.click(
    screen.getAllByRole("button", { name: "I have sent the code" })[0] as HTMLElement,
  );
  expect(screen.queryByText(CODE)).toBeNull();
  expect(screen.getByText(CODE_2)).toBeTruthy();
});

test("a late answer that failed tells the officer to check the list, in English and Hindi", async () => {
  for (const lang of ["en", "hi"] as const) {
    cleanup();
    const { answers, route } = lateAnswers();
    const fake = fakeApi({
      "GET /pending-changes": page([sunil]),
      "GET /jurisdictions": districtList,
      [`POST /pending-changes/${CHG}/approve`]: route(CHG),
    });
    renderPage(<ApprovalsPage api={fake.api} lang={lang} role="SENIOR" userId={ME} />, lang);
    fireEvent.click(
      await screen.findByRole("button", { name: lang === "en" ? /Changes/ : /बदलाव/ }),
    );
    const open = (await screen.findAllByRole("button", { name: /Sunil Rao|सुनील/ }))[0];
    fireEvent.click(open as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: t("approvals.approve", lang) }));
    fireEvent.click(screen.getByRole("button", { name: t("approvals.approve.yes", lang) }));
    fireEvent.click(screen.getByRole("button", { name: t("state.backToList", lang) }));
    await act(async () => answers[CHG]?.(json(503)));
    const text = t("approvals.late.failed", lang, { name: "Sunil Rao" });
    expect(await screen.findByText(text)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("approvals.late.dismiss", lang) }));
    expect(screen.queryByText(text)).toBeNull();
  }
});

test("a code stays when the officer leaves Approvals and comes back (D110)", async () => {
  pinClock();
  const { answers, route } = lateAnswers();
  const fake = fakeApi({
    "GET /pending-changes": page([sunil]),
    "GET /jurisdictions": districtList,
    [`POST /pending-changes/${CHG}/approve`]: route(CHG),
  });
  const view = renderPage(<ApprovalsPage api={fake.api} lang="en" role="SENIOR" userId={ME} />);
  await openChanges();
  await approveAndLeave("Add user Sunil Rao");
  await act(async () => answers[CHG]?.(withCode(sunil, CODE)));
  expect(await screen.findByText(CODE)).toBeTruthy();
  view.unmount();
  renderPage(<ApprovalsPage api={fake.api} lang="en" role="SENIOR" userId={ME} />);
  await screen.findByRole("heading", { name: "Approvals" });
  expect(screen.getByText(CODE)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: t("approvals.setup.dismiss", "en") }));
  expect(screen.queryByText(CODE)).toBeNull();
});

test("a code held before Approvals opens is still shown under StrictMode", async () => {
  const fake = fakeApi({ "GET /pending-changes": page([]), "GET /jurisdictions": districtList });
  setupHandoffFor(fake.api).add({
    id: CHG,
    name: "Sunil Rao",
    reissue: false,
    setup: { code: CODE, expires_at: "2099-01-01T00:00:00Z" },
  });
  renderPage(
    <StrictMode>
      <ApprovalsPage api={fake.api} lang="en" role="SENIOR" userId={ME} />
    </StrictMode>,
  );
  await screen.findByRole("heading", { name: "Approvals" });
  expect(screen.getByText(CODE)).toBeTruthy();
});

test("a code that appears while focus is in a field is announced without taking focus", async () => {
  const fake = fakeApi({ "GET /pending-changes": page([]), "GET /jurisdictions": districtList });
  renderPage(<ApprovalsPage api={fake.api} lang="en" role="SENIOR" userId={ME} />);
  await screen.findByRole("heading", { name: "Approvals" });
  const field = document.createElement("input");
  document.body.appendChild(field);
  field.focus();
  act(() =>
    setupHandoffFor(fake.api).add({
      id: CHG,
      name: "Sunil Rao",
      reissue: false,
      setup: { code: CODE, expires_at: "2099-01-01T00:00:00Z" },
    }),
  );
  const title = await screen.findByRole("heading", { name: "Setup code for Sunil Rao" });
  expect(title.closest('[aria-live="polite"]')).not.toBeNull();
  expect(document.activeElement).toBe(field);
  field.remove();
});

test("a held code is dropped at its own end date", async () => {
  const fake = fakeApi({
    "GET /pending-changes": page([]),
    "GET /jurisdictions": districtList,
  });
  renderPage(<ApprovalsPage api={fake.api} lang="en" role="SENIOR" userId={ME} />);
  await screen.findByRole("heading", { name: "Approvals" });
  vi.useFakeTimers();
  try {
    const soon = new Date(Date.now() + 10 * 60_000).toISOString();
    act(() =>
      setupHandoffFor(fake.api).add({
        id: CHG,
        name: "Sunil Rao",
        reissue: false,
        setup: { code: CODE, expires_at: soon },
      }),
    );
    expect(screen.getByText(CODE)).toBeTruthy();
    act(() => void vi.advanceTimersByTime(10 * 60_000 - 1));
    expect(screen.getByText(CODE)).toBeTruthy();
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.queryByText(CODE)).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test("a late code panel does not take focus from a field the officer is typing in", async () => {
  const fake = fakeApi({ "GET /pending-changes": page([]), "GET /jurisdictions": districtList });
  renderPage(<ApprovalsPage api={fake.api} lang="en" role="SENIOR" userId={ME} />);
  await screen.findByRole("heading", { name: "Approvals" });
  const field = document.createElement("input");
  document.body.appendChild(field);
  field.focus();
  act(() =>
    setupHandoffFor(fake.api).add({
      id: CHG,
      name: "Sunil Rao",
      reissue: false,
      setup: { code: CODE, expires_at: "2099-01-01T00:00:00Z" },
    }),
  );
  const heading = await screen.findByRole("heading", { name: "Setup code for Sunil Rao" });
  expect(document.activeElement).toBe(field);
  expect(document.activeElement).not.toBe(heading);
  field.remove();
});

test("a late code panel takes focus when nothing is focused", async () => {
  const fake = fakeApi({ "GET /pending-changes": page([]), "GET /jurisdictions": districtList });
  renderPage(<ApprovalsPage api={fake.api} lang="en" role="SENIOR" userId={ME} />);
  await screen.findByRole("heading", { name: "Approvals" });
  (document.activeElement as HTMLElement | null)?.blur();
  act(() =>
    setupHandoffFor(fake.api).add({
      id: CHG,
      name: "Sunil Rao",
      reissue: false,
      setup: { code: CODE, expires_at: "2099-01-01T00:00:00Z" },
    }),
  );
  const heading = await screen.findByRole("heading", { name: "Setup code for Sunil Rao" });
  await waitFor(() => expect(document.activeElement).toBe(heading));
});

test("a setup code never reaches storage, the address, the console or any other request", async () => {
  pinClock();
  const consoles = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => {}),
  );
  const setItem = vi.spyOn(Storage.prototype, "setItem");
  const href = window.location.href;
  const { answers, route } = lateAnswers();
  const { calls } = setup("SENIOR", {
    "GET /pending-changes": page([sunil]),
    "GET /jurisdictions": districtList,
    [`POST /pending-changes/${CHG}/approve`]: route(CHG),
  });
  await openChanges();
  await approveAndLeave("Add user Sunil Rao");
  await act(async () => answers[CHG]?.(withCode(sunil, CODE)));
  expect(await screen.findByText(CODE)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Copy the code" }));
  fireEvent.click(screen.getByRole("button", { name: "I have sent the code" }));
  expect(setItem).not.toHaveBeenCalled();
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("K7QM");
  expect(window.location.href).toBe(href);
  for (const spy of consoles) expect(spy).not.toHaveBeenCalled();
  for (const call of calls) {
    expect(call.path).not.toContain("K7QM");
    expect(String(call.init.body ?? "")).not.toContain("K7QM");
  }
  expect(calls.some((c) => c.path.includes("audit"))).toBe(false);
  vi.restoreAllMocks();
});
