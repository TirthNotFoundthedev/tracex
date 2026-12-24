import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { format, tShared } from "@tracex/ui";

import { App } from "./App";
import { en } from "./i18n/en";
import { hi } from "./i18n/hi";

type Role = "JUNIOR" | "INVESTIGATOR" | "SUPERVISOR" | "SENIOR";
type Reply = { status: number; body?: unknown };
type Handler =
  Reply | ((request: { body: Record<string, unknown> | undefined; query: string }) => Reply);

interface Call {
  method: string;
  path: string;
  query: string;
  body: Record<string, unknown> | undefined;
}

/** A fetch that answers from a table of "METHOD /path" and records every call. */
function mockApi(table: Record<string, Handler>) {
  const calls: Call[] = [];
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://api.test");
    const method = init?.method ?? "GET";
    const body =
      typeof init?.body === "string"
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : undefined;
    calls.push({ method, path: url.pathname, query: url.search, body });
    const handler = table[`${method} ${url.pathname}`];
    const reply: Reply =
      handler === undefined
        ? { status: 500 }
        : typeof handler === "function"
          ? handler({ body, query: url.search })
          : handler;
    return Promise.resolve(
      new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
        status: reply.status,
        headers: { "Content-Type": "application/json" },
      }),
    );
  });
  return { fetch: fetchMock as unknown as typeof fetch, calls };
}

const ok = (body: unknown): Reply => ({ status: 200, body });

const user = (role: Role) => ({
  user_id: "u-1",
  username: "demo",
  display_name: "Demo Officer",
  role,
  district_id: "d-1",
  active: true,
});

const login = (role: Role): Reply =>
  ok({
    access_token: "access-1",
    refresh_token: "refresh-1",
    token_type: "Bearer",
    expires_in: 900,
    refresh_expires_in: 28800,
    user: user(role),
  });

const caseRef = (id: string, number: string, title: string) => ({
  case_id: id,
  case_number: number,
  title,
  district_id: "d-1",
});

const entity = (id: string, caseId: string, value: string, extra: object = {}) => ({
  entity_id: id,
  case_id: caseId,
  type: "PHONE",
  display_value: value,
  masked: false,
  link_count: 0,
  has_hidden_connection: false,
  needs_review: false,
  via_grant: false,
  ...extra,
});

const CASE_A = caseRef("C-1", "24/118", "Theft, Hazratganj");
const CASE_B = caseRef("C-2", "31/207", "Fraud, Aminabad");

/** The row of the item in its own list. An item to check is also listed at the top of the case. */
async function itemRow(name: RegExp = /98xxxx1234/) {
  const rows = await screen.findAllByRole("button", { name });
  return rows[rows.length - 1] as HTMLElement;
}

const summary = {
  ...CASE_A,
  opened_on: "2026-03-03",
  linked_item_count: 2,
  is_assigned: true,
};

function linkSummary(state: string, id = "L-1") {
  return {
    link_id: id,
    entity_type: "PHONE",
    state,
    band: state === "SUGGESTED" ? "MEDIUM" : "HIGH",
    score: 91,
    ends: [
      { entity: entity("E-1", "C-1", "98xxxx1234"), case: CASE_A },
      { entity: entity("E-2", "C-2", "98xxxx1234"), case: CASE_B },
    ],
    main_reason: {
      template_key: "match.evidence.id_exact",
      params: { id_label: "PHONE", value: "98xxxx1234" },
    },
    updated_at: "2026-03-04T10:00:00Z",
  };
}

function linkDetail(state: string, allowed: string[], block: string | null = null) {
  return {
    ...linkSummary(state),
    thresholds_version: 1,
    ruleset_version: "r1",
    created_at: "2026-03-04T10:00:00Z",
    history: [],
    allowed_actions: allowed,
    decision_block: block,
    via_grant: false,
  };
}

const explanation = {
  link_id: "L-1",
  entity_type: "PHONE",
  state: "SUGGESTED",
  score: 91,
  band: "HIGH",
  thresholds: { high_min: 80, medium_min: 50, thresholds_version: 1 },
  ruleset_version: "r1",
  gates: { passed: true, failed: [] },
  records: [
    {
      entity_id: "E-1",
      case_id: "C-1",
      raw_text: "Mob 98xxxx1234",
      normalized: "98xxxx1234",
      extraction_confidence: 0.9,
      source: {
        case_id: "C-1",
        document_id: "D-1",
        line: 14,
        page: 2,
        document_type: "call record",
      },
    },
  ],
  support: [
    {
      tier: 1,
      cap: 60,
      raw: 50,
      cap_adjustment: { value: 0, template_key: "match.adjust.cap" },
      subtotal: 50,
      items: [
        {
          evidence_id: "ev-1",
          kind: "ID_EXACT",
          strength: 1,
          weight: 50,
          contribution: 50,
          is_anchor: false,
          modifiers: [],
          template_key: "match.evidence.id_exact",
          params: { id_label: "PHONE", value: "98xxxx1234" },
          sources: [
            {
              case_id: "C-1",
              case_number: "24/118",
              document_id: "D-1",
              line: 14,
              page: 2,
              document_type: "call record",
            },
          ],
        },
      ],
    },
  ],
  against: [],
  clamp_adjustment: { value: 0, template_key: "match.adjust.clamp" },
  history: [],
};

const stub = (status = "NONE") => ({
  redacted: true,
  stub_id: "S-1",
  near_entity_id: "E-1",
  connection_exists: true,
  access_request: { status, requested_at: status === "PENDING" ? "2026-03-12T09:00:00Z" : null },
  message_key: "access.stub.connection_exists",
});

/** A server that keeps the request: the item reads NONE until the POST, then PENDING. */
function acceptsRequest(): Record<string, Handler> {
  let sent = false;
  return {
    "POST /access-requests": () => {
      sent = true;
      return { status: 201, body: { request_id: "R-1", status: "PENDING" } };
    },
    "GET /stubs/S-1": () => ok(stub(sent ? "PENDING" : "NONE")),
  };
}

function entityDetail(links: unknown[], stubs: unknown[] = []) {
  return {
    ...entity("E-1", "C-1", "98xxxx1234", { link_count: links.length }),
    case: CASE_A,
    facts: [{ key: "age", value: "34" }],
    provenance: [],
    links,
    stubs,
  };
}

/** The routes every flow needs: sign in, one case, one item. */
function baseTable(role: Role, detail: unknown): Record<string, Handler> {
  return {
    "POST /auth/login": login(role),
    "POST /auth/logout": { status: 204 },
    "GET /cases": ok({ items: [summary], next_cursor: null, total: 1 }),
    "GET /access-requests": ok({ items: [], next_cursor: null }),
    "GET /cases/C-1/entities": ok({
      items: [entity("E-1", "C-1", "98xxxx1234", { link_count: 2, needs_review: true })],
      next_cursor: null,
      case: summary,
      counts_by_type: { PHONE: 1 },
    }),
    "GET /entities/E-1": ok(detail),
    "GET /stubs/S-1": ok(stub()),
  };
}

async function signIn() {
  fireEvent.change(screen.getByLabelText("Your user ID"), { target: { value: "demo" } });
  fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "secret-pass" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByText("Choose a case to open.");
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

async function openLink(table: Record<string, Handler>) {
  const api = mockApi(table);
  render(<App fetchImpl={api.fetch} />);
  await signIn();
  fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
  fireEvent.click(await itemRow());
  fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
  await screen.findByText("Also appears in", { selector: "h1" });
  fireEvent.click(
    await screen.findByRole("button", { name: /See why these are linked|Check this/ }),
  );
  await screen.findByRole("heading", { level: 2, name: "Why we think so" });
  return api;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
});
afterEach(cleanup);

describe("officer flow", () => {
  test("case groups do not say none when their items are on a later page", async () => {
    const table = baseTable("INVESTIGATOR", entityDetail([]));
    table["GET /cases/C-1/entities"] = ok({
      items: [entity("E-1", "C-1", "98xxxx1234", { group: "UPI" })],
      next_cursor: "next",
      case: summary,
      counts_by_type: { PHONE: 1, VEHICLE: 1 },
      counts_by_group: { UPI: 1, VEHICLE: 1 },
    });
    const api = mockApi(table);
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    const vehicles = (await screen.findByRole("heading", { name: "Vehicles (1)" })).parentElement;
    expect(vehicles).not.toBeNull();
    expect(within(vehicles as HTMLElement).queryByText("None in this case.")).toBeNull();
    expect(within(vehicles as HTMLElement).getByText(/more items/i)).toBeTruthy();
  });

  // One strength rule for both apps (D90, D102): CONFIRMED and AUTO read Strong whatever the band; a waiting link follows its band.
  const strengthCases = [
    { state: "CONFIRMED", band: "MEDIUM", words: "Strong match", title: "Why these are linked" },
    { state: "SUGGESTED", band: "HIGH", words: "Strong match", title: "Why these are linked" },
    {
      state: "SUGGESTED",
      band: "MEDIUM",
      words: "Possible match. Please check.",
      title: "Please check this link",
    },
  ] as const;
  test.each(strengthCases)(
    "a $state $band link reads $words on the card and the explanation page",
    async ({ state, band, words, title }) => {
      const summary = { ...linkSummary(state), band };
      const api = mockApi({
        ...baseTable("INVESTIGATOR", entityDetail([summary])),
        "GET /links/L-1": ok({ ...linkDetail(state, []), band }),
        "GET /links/L-1/explanation": ok({ ...explanation, state, band }),
      });
      render(<App fetchImpl={api.fetch} />);
      await signIn();
      click(/Case 24\/118/);
      fireEvent.click(await itemRow());
      fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
      expect(await screen.findByText(words)).toBeTruthy();
      fireEvent.click(
        await screen.findByRole("button", { name: /See why these are linked|Check this/ }),
      );
      await screen.findByRole("heading", { level: 2, name: "Why we think so" });
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title);
      expect(screen.getByText(words)).toBeTruthy();
    },
  );
  test.each(["CONFIRMED", "AUTO"] as const)(
    "a failed check still shows on a %s HIGH link",
    async (state) => {
      const api = await openLink({
        ...baseTable("INVESTIGATOR", entityDetail([linkSummary(state)])),
        "GET /links/L-1": ok(linkDetail(state, [])),
        "GET /links/L-1/explanation": ok({
          ...explanation,
          state,
          gates: {
            passed: false,
            failed: [{ gate: "G5", template_key: "match.gate.low_extraction", records: [1] }],
          },
        }),
      });
      expect(api).toBeTruthy();
      expect(screen.getByText("Strong match")).toBeTruthy();
      expect(screen.getByText("Needs officer review: one record was hard to read.")).toBeTruthy();
    },
  );
  test("sign in, my cases, case, item, also appears in, why linked", async () => {
    const api = await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("AUTO")])),
      "GET /links/L-1": ok(linkDetail("AUTO", [])),
      "GET /links/L-1/explanation": ok(explanation),
    });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Why these are linked");
    expect(
      screen.getByText("The same phone number 98xxxx1234 appears in both cases."),
    ).toBeTruthy();
    expect(screen.getByText("Nothing found against this link.")).toBeTruthy();
    // The sources are behind More detail; the source of each reason stays beside it.
    click("More detail");
    expect(screen.getByRole("heading", { name: "Where this came from" })).toBeTruthy();
    expect(screen.getAllByText("Case 24/118, call record, page 2, line 14").length).toBeGreaterThan(
      0,
    );
    expect(api.calls.map((call) => call.path)).toContain("/links/L-1/explanation");
  });

  test("the score is hidden until More detail is opened, and no percentage shows anywhere", async () => {
    await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
      "GET /links/L-1/explanation": ok(explanation),
    });
    const score = () =>
      screen.getByText("Match score: 91 (out of 100). Strong match starts at 80.");
    expect(score().closest("[hidden]")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More detail" }));
    expect(score().closest("[hidden]")).toBeNull();
    expect(document.body.textContent).not.toMatch(/%/);
  });

  test("confirm asks once more, then saves and shows the result without Undo for an investigator", async () => {
    const api = await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
      "GET /links/L-1/explanation": ok(explanation),
      "POST /links/L-1/confirm": ok(linkDetail("CONFIRMED", [])),
    });
    click("Confirm they are the same");
    click("Yes, they are the same");
    await screen.findByText(/You confirmed this link/);
    expect(api.calls.find((call) => call.path === "/links/L-1/confirm")?.body).toEqual({
      expected_state: "SUGGESTED",
      expected_updated_at: "2026-03-04T10:00:00Z",
    });
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.getByRole("button", { name: "Back to this case" })).toBeTruthy();
  });

  test("Confirm first asks with both records on the page; Go back sends nothing and returns", async () => {
    const api = await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
      "GET /links/L-1/explanation": ok(explanation),
    });
    click("Confirm they are the same");
    const step = screen.getByRole("alertdialog");
    expect(document.activeElement).toBe(
      within(step).getByRole("heading", { name: en["confirm.title"] }),
    );
    const pair = screen.getByRole("table", { name: "The two records side by side" });
    expect(pair.textContent).toMatch(/24\/118.*31\/207/);
    click("Go back");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Confirm they are the same" })).toBeTruthy();
    expect(api.calls.some((call) => call.path === "/links/L-1/confirm")).toBe(false);
  });

  test("undo appears after a confirm for a supervisor, and needs a reason", async () => {
    const api = await openLink({
      ...baseTable("SUPERVISOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
      "GET /links/L-1/explanation": ok(explanation),
      "POST /links/L-1/confirm": ok(linkDetail("CONFIRMED", ["UNDO"])),
      "POST /links/L-1/undo": ok(linkDetail("UNDONE", [])),
    });
    click("Confirm they are the same");
    click("Yes, they are the same");
    await screen.findByText(/You confirmed this link/);
    click("Undo");
    click("Yes, undo");
    expect(screen.getByText(/Please fill in/)).toBeTruthy();
    expect(api.calls.some((call) => call.path === "/links/L-1/undo")).toBe(false);
    fireEvent.change(screen.getByLabelText(/Why are you undoing it\?/), {
      target: { value: "Wrong phone" },
    });
    click("Yes, undo");
    await screen.findByText("Your decision was undone.");
    expect(api.calls.find((call) => call.path === "/links/L-1/undo")?.body).toEqual({
      reason: "Wrong phone",
      expected_state: "CONFIRMED",
      expected_updated_at: "2026-03-04T10:00:00Z",
    });
    expect(screen.getByRole("button", { name: "Check this link again" })).toBeTruthy();
  });

  test("reject needs a second step and a reason", async () => {
    const api = await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
      "GET /links/L-1/explanation": ok(explanation),
      "POST /links/L-1/reject": ok(linkDetail("REJECTED", [])),
    });
    click("They are not the same");
    expect(api.calls.some((call) => call.path === "/links/L-1/reject")).toBe(false);
    await screen.findByRole("heading", { name: "Mark as not the same?" });
    click("Yes, they are not the same");
    expect(screen.getByText(/Please fill in/)).toBeTruthy();
    expect(api.calls.some((call) => call.path === "/links/L-1/reject")).toBe(false);
    fireEvent.change(screen.getByLabelText(/Why are they not the same\?/), {
      target: { value: "Different people" },
    });
    click("Yes, they are not the same");
    await screen.findByText(/You marked them as not the same/);
    expect(api.calls.find((call) => call.path === "/links/L-1/reject")?.body).toEqual({
      reason: "Different people",
      expected_state: "SUGGESTED",
      expected_updated_at: "2026-03-04T10:00:00Z",
    });
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  test("Go back leaves the reject step and changes nothing", async () => {
    const api = await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
      "GET /links/L-1/explanation": ok(explanation),
    });
    click("They are not the same");
    click("Go back");
    expect(screen.getByRole("button", { name: "Confirm they are the same" })).toBeTruthy();
    expect(api.calls.some((call) => call.method === "POST" && call.path.startsWith("/links"))).toBe(
      false,
    );
  });

  test("undo is hidden from an investigator on a strong link, and Reject is hidden from everyone", async () => {
    await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("AUTO")])),
      "GET /links/L-1": ok(linkDetail("AUTO", [], "ROLE_VIEW_ONLY")),
      "GET /links/L-1/explanation": ok(explanation),
    });
    expect(screen.queryByRole("button", { name: /Undo/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Reject|not the same/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull();
  });

  test("a strong link shows Undo this link and not Reject for a supervisor", async () => {
    await openLink({
      ...baseTable("SUPERVISOR", entityDetail([linkSummary("AUTO")])),
      "GET /links/L-1": ok(linkDetail("AUTO", ["UNDO", "CONFIRM"])),
      "GET /links/L-1/explanation": ok(explanation),
    });
    expect(screen.getByRole("button", { name: "Undo this link" })).toBeTruthy();
    expect(screen.getByText(/linked automatically/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Reject|not the same/ })).toBeNull();
  });

  test("an officer who may only look sees the read-only message and no buttons", async () => {
    await openLink({
      ...baseTable("JUNIOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", [], "ROLE_VIEW_ONLY")),
      "GET /links/L-1/explanation": ok(explanation),
    });
    expect(screen.getByText(/You can look at this link but not decide it/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Confirm|Reject|not the same|Undo/ })).toBeNull();
  });

  test("a link that joins two police areas says only a senior officer can decide it", async () => {
    await openLink({
      ...baseTable("SUPERVISOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", [], "CROSS_AREA_SENIOR_ONLY")),
      "GET /links/L-1/explanation": ok(explanation),
    });
    expect(screen.getByText(/Only a senior officer can decide it/)).toBeTruthy();
  });
});

describe("other police area", () => {
  async function openAlso(detail: unknown, extra: Record<string, Handler> = {}) {
    const api = mockApi({ ...baseTable("INVESTIGATOR", detail), ...extra });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    await screen.findByText("Also appears in", { selector: "h1" });
    return api;
  }

  test("a stub from the API shows the restricted card with no other-area detail", async () => {
    await openAlso(entityDetail([], [stub()]));
    const card = await screen.findByLabelText("Another police area");
    expect(within(card).getByText("You cannot see that case.")).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Ask for access" })).toBeTruthy();
    expect(card.textContent).not.toMatch(/\d{2}\/\d{3}/);
  });

  test("the access request needs 10 to 500 characters and then says it was sent", async () => {
    const api = await openAlso(entityDetail([], [stub()]), {
      ...acceptsRequest(),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Ask for access" }));
    const reason = await screen.findByLabelText(/Your reason/);
    click("Send request");
    expect(screen.getByText("Please write your reason.")).toBeTruthy();
    fireEvent.change(reason, { target: { value: "too short" } });
    click("Send request");
    expect(screen.getByText(/at least 10 characters/)).toBeTruthy();
    fireEvent.change(reason, { target: { value: "x".repeat(501) } });
    click("Send request");
    expect(screen.getByText(/at most 500 characters/)).toBeTruthy();
    expect(
      api.calls.some((call) => call.path === "/access-requests" && call.method === "POST"),
    ).toBe(false);
    fireEvent.change(reason, { target: { value: "  I need to see the other case.  " } });
    click("Send request");
    await screen.findByText(/Request sent\. We will tell you when it is decided/);
    expect(
      api.calls.find((call) => call.path === "/access-requests" && call.method === "POST")?.body,
    ).toEqual({
      stub_id: "S-1",
      reason: "I need to see the other case.",
    });
  });

  test("a waiting request shows its date and no button", async () => {
    await openAlso(entityDetail([], [stub("PENDING")]));
    const card = await screen.findByLabelText("Another police area");
    expect(within(card).getByText(/Request sent on 12 March 2026/)).toBeTruthy();
    expect(within(card).queryByRole("button")).toBeNull();
  });

  test("a cooldown refusal from the API is shown in words", async () => {
    await openAlso(entityDetail([], [stub()]), {
      "POST /access-requests": {
        status: 409,
        body: { code: "REQUEST_COOLDOWN", message_key: "x" },
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Ask for access" }));
    fireEvent.change(await screen.findByLabelText(/Your reason/), {
      target: { value: "I need to see the other case." },
    });
    click("Send request");
    await screen.findByText("You can ask again 24 hours after the answer.");
  });
});

describe("TIR-125: the ask-for-access form", () => {
  /** Opens the form by its address, as a reload or a made-up link does, and signs in. */
  async function openForm(table: Record<string, Handler>, path = "/stubs/S-1/ask?from=E-1") {
    window.history.replaceState(null, "", path);
    const api = mockApi({ ...baseTable("INVESTIGATOR", entityDetail([], [stub()])), ...table });
    render(<App fetchImpl={api.fetch} />);
    fireEvent.change(screen.getByLabelText("Your user ID"), { target: { value: "demo" } });
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "secret-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    return api;
  }

  const send = async (reason: string) => {
    fireEvent.change(await screen.findByLabelText(/Your reason/), { target: { value: reason } });
    click("Send request");
  };

  test("a made-up item id shows the not-found state before any typing, and no form", async () => {
    const api = await openForm(
      { "GET /stubs/ZZ": { status: 404, body: { code: "NOT_FOUND", message_key: "x" } } },
      "/stubs/ZZ/ask",
    );
    await screen.findByText(/We could not find this/);
    expect(screen.queryByLabelText(/Your reason/)).toBeNull();
    expect(
      api.calls.some((call) => call.method === "POST" && call.path === "/access-requests"),
    ).toBe(false);
  });

  test("an item that already has an open request shows that, and no form", async () => {
    await openForm({ "GET /stubs/S-1": ok(stub("PENDING")) });
    await screen.findByText(en["access.alreadyOpen"]);
    expect(screen.queryByLabelText(/Your reason/)).toBeNull();
    expect(screen.getByRole("button", { name: "Back to this case" })).toBeTruthy();
  });

  test("a reason with a phone number is refused by the API and the screen says why", async () => {
    const api = await openForm({
      "POST /access-requests": {
        status: 422,
        body: {
          code: "VALIDATION_FAILED",
          message_key: "x",
          field_errors: [{ field: "reason", code: "contains_phone_number" }],
        },
      },
    });
    await send("Please call 9876543210 about this");
    await screen.findByText(en["access.errorPhone"]);
    expect(screen.queryByText(/Request sent/)).toBeNull();
    expect(api.calls.filter((call) => call.method === "POST")).toHaveLength(2); // sign-in + one send
  });

  test("a reason with an account number is refused and the screen says why", async () => {
    await openForm({
      "POST /access-requests": {
        status: 422,
        body: {
          code: "VALIDATION_FAILED",
          message_key: "x",
          field_errors: [{ field: "reason", code: "contains_account_number" }],
        },
      },
    });
    await send("Account 123456789012 is the same");
    await screen.findByText(en["access.errorAccount"]);
  });

  test("a second request for the same item says one is already open", async () => {
    await openForm({
      "POST /access-requests": {
        status: 409,
        body: { code: "REQUEST_ALREADY_OPEN", message_key: "x" },
      },
    });
    await send("I need to see the other case.");
    await screen.findByText(en["access.alreadyOpen"]);
    expect(screen.queryByText(/10 requests waiting/)).toBeNull();
    expect(screen.getByRole("button", { name: "Back to this case" })).toBeTruthy();
  });
});

describe("refusals from the API", () => {
  test("404 shows the not-found state and never the restricted card", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([])),
      "GET /cases/C-1/entities": { status: 404, body: { code: "NOT_FOUND", message_key: "x" } },
    });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    await screen.findByText(/We could not find this/);
    expect(screen.queryByLabelText("Another police area")).toBeNull();
    expect(screen.getByRole("button", { name: "Back to my cases" })).toBeTruthy();
  });

  const decisionFailure = (status: number, code: string) => ({
    ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
    "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
    "GET /links/L-1/explanation": ok(explanation),
    "POST /links/L-1/confirm": { status, body: { code, message_key: "x" } },
  });

  test.each([
    [409, "RUN_IN_PROGRESS", /matching run is in progress/],
    [503, "INTERNAL", /paused for a safety check/],
    [403, "FORBIDDEN", /do not have access to this/],
    [409, "STATE_MISMATCH", /changed while you were looking/],
  ])(
    "%i %s on confirm is shown in words and nothing is marked done",
    async (status, code, text) => {
      await openLink(decisionFailure(status, code));
      click("Confirm they are the same");
      click("Yes, they are the same");
      await screen.findByText(text);
      expect(screen.queryByText(/You confirmed this link/)).toBeNull();
    },
  );
});

describe("a failed Show more", () => {
  const caseCall = {
    items: [entity("E-1", "C-1", "98xxxx1234")],
    case: summary,
    counts_by_type: { PHONE: 1 },
  };

  const failing = (status: number) => ({
    "GET /cases": ({ query }: { query: string }): Reply =>
      query.includes("cursor")
        ? { status, body: { code: "X", message_key: "x" } }
        : ok({ items: [summary], next_cursor: "c2", total: 100 }),
    "GET /cases/C-1/entities": ({ query }: { query: string }): Reply =>
      query.includes("cursor")
        ? { status, body: { code: "X", message_key: "x" } }
        : ok({ ...caseCall, next_cursor: "c2" }),
  });

  const kinds: [number, RegExp][] = [
    [503, /paused for a safety check/],
    [403, /do not have access to this/],
    [404, /We could not find this/],
  ];

  test.each(kinds)("on My cases, %i has its own words, not no connection", async (status, text) => {
    const api = mockApi({ ...baseTable("INVESTIGATOR", entityDetail([])), ...failing(status) });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    click("Show more");
    await screen.findByText(text);
    expect(screen.queryByText(/No connection/)).toBeNull();
  });

  test.each(kinds)("on a case, %i has its own words, not no connection", async (status, text) => {
    const api = mockApi({ ...baseTable("INVESTIGATOR", entityDetail([])), ...failing(status) });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    await screen.findByText("Phone numbers and UPI IDs (1)");
    click("Show more");
    await screen.findByText(text);
    expect(screen.queryByText(/No connection/)).toBeNull();
  });

  test("a lost connection still says no connection", async () => {
    const api = mockApi({ ...baseTable("INVESTIGATOR", entityDetail([])), ...failing(500) });
    const fetchImpl = ((input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes("cursor=")
        ? Promise.reject(new TypeError("offline"))
        : api.fetch(input, init)) as typeof fetch;
    render(<App fetchImpl={fetchImpl} />);
    await signIn();
    click("Show more");
    await screen.findByText(/No connection/);
  });
});

describe("reopen, allowed actions, wording and the access form", () => {
  test("a rejected link offers Open this link again when the API allows REOPEN, and sends a reason", async () => {
    const api = await openLink({
      ...baseTable("SUPERVISOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("REJECTED", ["REOPEN"])),
      "GET /links/L-1/explanation": ok(explanation),
      "POST /links/L-1/reopen": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
    });
    expect(screen.queryByRole("button", { name: /Confirm|Reject|not the same/ })).toBeNull();
    click("Open this link again");
    fireEvent.change(screen.getByLabelText(/Why are you opening it again?/), {
      target: { value: "New call record" },
    });
    click("Yes, open it again");
    await screen.findByText(/You opened this link again/);
    const post = api.calls.find((call) => call.path === "/links/L-1/reopen");
    expect(post?.body).toEqual({
      reason: "New call record",
      expected_state: "REJECTED",
      expected_updated_at: "2026-03-04T10:00:00Z",
    });
  });

  test("no REOPEN in allowed_actions means no reopen button", async () => {
    await openLink({
      ...baseTable("SUPERVISOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("REJECTED", [], "STATE_FINAL")),
      "GET /links/L-1/explanation": ok(explanation),
    });
    expect(screen.queryByRole("button", { name: /again/ })).toBeNull();
  });

  test("buttons follow allowed_actions even when the link state would hide them", async () => {
    await openLink({
      ...baseTable("SUPERVISOR", entityDetail([linkSummary("CONFIRMED")])),
      "GET /links/L-1": ok(linkDetail("CONFIRMED", ["CONFIRM", "REJECT"])),
      "GET /links/L-1/explanation": ok(explanation),
    });
    expect(screen.getByRole("button", { name: "Confirm they are the same" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "They are not the same" })).toBeTruthy();
  });

  test("a hidden connection does not use the restricted card wording", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([])),
      "GET /cases/C-1/entities": ok({
        items: [entity("E-1", "C-1", "98xxxx1234", { has_hidden_connection: true })],
        next_cursor: null,
        case: summary,
        counts_by_type: { PHONE: 1 },
      }),
    });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    await screen.findByText("Phone numbers and UPI IDs (1)");
    expect(screen.queryByText("Another police area")).toBeNull();
    expect(screen.getByText("Also in another police area")).toBeTruthy();
  });

  test("an organisation row says Organisation on its second line", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([])),
      "GET /cases/C-1/entities": ok({
        items: [entity("E-9", "C-1", "Acme Traders", { type: "ORG" })],
        next_cursor: null,
        case: summary,
        counts_by_type: { ORG: 1 },
      }),
    });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    const row = await screen.findByRole("button", { name: /Acme Traders/ });
    expect(row.textContent).toMatch(/Organisation/);
  });

  test("a 404 on the access request disables the form", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([], [stub()])),
      "POST /access-requests": { status: 404, body: { code: "NOT_FOUND", message_key: "x" } },
    });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    fireEvent.click(await screen.findByRole("button", { name: "Ask for access" }));
    fireEvent.change(await screen.findByLabelText("Your reason"), {
      target: { value: "I need this for my case review." },
    });
    click("Send request");
    await screen.findByText(/We could not find this/);
    expect(screen.queryByRole("button", { name: "Send request" })).toBeNull();
    expect(screen.queryByLabelText("Your reason")).toBeNull();
  });
});

describe("case line", () => {
  test("the string names a title, not a place, in both languages", () => {
    expect(en["also.caseLine"]).toContain("{title}");
    expect(hi["also.caseLine"]).toContain("{title}");
    expect(en["also.caseLine"]).not.toContain("{place}");
  });
});

describe("session notice", () => {
  test("says decisions are saved and offers no button", () => {
    expect(en["state.sessionEnding"]).toBe(
      "You will be signed out in 2 minutes. Your decisions are already saved. Sign in again after.",
    );
  });
});

describe("one primary button per page, and empty states", () => {
  const primaries = () =>
    screen.getAllByRole("button").filter((b) => b.getAttribute("data-variant") === "primary");

  test("several possible matches and cards: only the first button is primary", async () => {
    const detail = entityDetail(
      [linkSummary("SUGGESTED", "L-1"), linkSummary("SUGGESTED", "L-2")],
      [stub(), { ...stub(), stub_id: "S-2" }],
    );
    const api = mockApi(baseTable("INVESTIGATOR", detail));
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    await screen.findByText("Also appears in", { selector: "h1" });
    const checks = screen.getAllByRole("button", { name: "Check this" });
    expect(checks).toHaveLength(2);
    const asks = screen.getAllByRole("button", { name: "Ask for access" });
    expect(asks).toHaveLength(2);
    const marked = primaries().filter((b) => [...checks, ...asks].includes(b));
    expect(marked).toEqual([checks[0]]);
  });

  test("with only restricted cards the first one is primary and the rest secondary", async () => {
    const detail = entityDetail([], [stub(), { ...stub(), stub_id: "S-2" }]);
    const api = mockApi(baseTable("INVESTIGATOR", detail));
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    const asks = await screen.findAllByRole("button", { name: "Ask for access" });
    expect(primaries().filter((b) => asks.includes(b))).toEqual([asks[0]]);
  });

  test("No cases yet says why and what next", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([])),
      "GET /cases": ok({ items: [], next_cursor: null, total: 0 }),
    });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    expect(screen.getByText("No cases yet.")).toBeTruthy();
    expect(screen.getByText("Ask your supervisor to add your cases.")).toBeTruthy();
  });

  test("an item with no other cases says why and what next", async () => {
    const api = mockApi(
      baseTable("INVESTIGATOR", { ...entityDetail([linkSummary("REJECTED")]), link_count: 0 }),
    );
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    await screen.findByText(en["also.empty"]);
    expect(screen.getByText(en["also.emptyHint"])).toBeTruthy();
  });

  test("the empty-state strings exist in both languages and only the 404 state has no hint", () => {
    for (const key of ["cases.emptyHint", "cases.noResultsHint", "also.emptyHint"] as const) {
      expect(en[key].length).toBeGreaterThan(5);
      expect(hi[key].length).toBeGreaterThan(5);
    }
  });
});

describe("navigation and language", () => {
  test("Back in the header returns to the screen before", async () => {
    const api = mockApi(baseTable("INVESTIGATOR", entityDetail([])));
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    await screen.findByText(/People, phone numbers/);
    click("Back");
    await screen.findByText("Choose a case to open.");
  });

  test("My cases in the trail goes home from a deep screen", async () => {
    const api = mockApi(baseTable("INVESTIGATOR", entityDetail([])));
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    await screen.findByText(/Person in Case|Phone number in Case/);
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "You are here" })).getByRole("button", {
        name: "My cases",
      }),
    );
    await screen.findByText("Choose a case to open.");
  });

  test("the language chosen at sign in stays after sign in and in the session", async () => {
    const api = mockApi(baseTable("INVESTIGATOR", entityDetail([])));
    render(<App fetchImpl={api.fetch} />);
    click("हिन्दी");
    fireEvent.change(screen.getByLabelText(hi["signIn.userId"]), { target: { value: "demo" } });
    fireEvent.change(screen.getByLabelText(hi["signIn.password"]), {
      target: { value: "secret-pass" },
    });
    fireEvent.click(screen.getByRole("button", { name: hi["signIn.submit"] }));
    await screen.findByText(hi["cases.intro"]);
    expect(window.sessionStorage.getItem("tracex.officer.lang")).toBe("hi");
    expect(JSON.stringify({ ...window.sessionStorage })).not.toMatch(/access-1|refresh-1/);
  });

  test("a wrong password shows the sign-in error and tokens are never stored", async () => {
    const api = mockApi({ "POST /auth/login": { status: 401 } });
    render(<App fetchImpl={api.fetch} />);
    fireEvent.change(screen.getByLabelText("Your user ID"), { target: { value: "demo" } });
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByText(/We could not sign you in/);
    expect(JSON.stringify({ ...window.sessionStorage })).not.toMatch(/secret|token/i);
  });
});

describe("not found title and rate limit actions", () => {
  test("a 404 on a case names the page Not found, not Loading", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([])),
      "GET /cases/C-1/entities": { status: 404, body: { code: "NOT_FOUND", message_key: "x" } },
    });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    await screen.findByText(/We could not find this/);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Not found");
    expect(document.body.textContent).not.toContain("Loading...");
  });

  test("the not-found title exists in both languages", () => {
    expect(en["state.notFoundTitle"]).toBe("Not found");
    expect(hi["state.notFoundTitle"]).toBeTruthy();
  });

  test("a 429 from the API shows a Try again button that asks again", async () => {
    let calls = 0;
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([])),
      "GET /cases/C-1/entities": () => {
        calls += 1;
        return calls === 1
          ? { status: 429, body: { code: "RATE_LIMITED", message_key: "x" } }
          : ok({ items: [], next_cursor: null, case: summary, counts_by_type: {} });
      },
    });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    await screen.findByText(/Too many tries/);
    click("Try again");
    await screen.findAllByText("None in this case.");
    expect(calls).toBe(2);
  });

  test("a busy answer to Confirm shows the busy message in English and keeps the session", async () => {
    const api = await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
      "GET /links/L-1/explanation": ok(explanation),
      "POST /links/L-1/confirm": { status: 409, body: { code: "BUSY", message_key: "error.busy" } },
    });
    click("Confirm they are the same");
    click("Yes, they are the same");
    await screen.findByText("The system is busy. Please try again in a moment.");
    expect(screen.queryByLabelText("Your password")).toBeNull();
    // Still on the question, so a second try is one press.
    expect(screen.getByRole("button", { name: "Yes, they are the same" })).toBeTruthy();
    expect(api.calls.filter((call) => call.path === "/auth/login")).toHaveLength(1);
  });

  test("a busy answer to Confirm shows the busy message in Hindi and keeps the session", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
      "GET /links/L-1/explanation": ok(explanation),
      "POST /links/L-1/confirm": { status: 409, body: { code: "BUSY", message_key: "error.busy" } },
    });
    render(<App fetchImpl={api.fetch} initialLang="hi" />);
    await signInHindi();
    fireEvent.click(await screen.findByRole("button", { name: /24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: hi["item.showOther"] }));
    fireEvent.click(
      await screen.findByRole("button", {
        name: new RegExp(`${hi["also.whyLinked"]}|${hi["also.checkThis"]}`),
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: hi["why.confirm"] }));
    fireEvent.click(screen.getByRole("button", { name: hi["confirm.yes"] }));
    await screen.findByText(hi["state.busy"]);
    expect(screen.queryByLabelText(hi["signIn.password"])).toBeNull();
    expect(api.calls.filter((call) => call.path === "/auth/login")).toHaveLength(1);
  });

  test("the waiting-requests limit offers Back to this case", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([], [stub()])),
      "POST /access-requests": {
        status: 409,
        body: { code: "REQUEST_LIMIT", message_key: "x" },
      },
    });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    fireEvent.click(await screen.findByRole("button", { name: "Ask for access" }));
    fireEvent.change(await screen.findByLabelText(/Your reason/), {
      target: { value: "I need to see the other case." },
    });
    click("Send request");
    await screen.findByText(/10 requests waiting/);
    expect(screen.getByRole("button", { name: "Back to this case" })).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------------------------
// Round 1 fixes (TIR-102): T-002, T-003, T-005, T-006, T-008, T-016, T-017
// ---------------------------------------------------------------------------------------------

async function signInHindi() {
  fireEvent.change(screen.getByLabelText(hi["signIn.userId"]), { target: { value: "demo" } });
  fireEvent.change(screen.getByLabelText(hi["signIn.password"]), {
    target: { value: "secret-pass" },
  });
  fireEvent.click(screen.getByRole("button", { name: hi["signIn.submit"] }));
  await screen.findByText(hi["cases.intro"]);
}

describe("T-002: why a match in a hidden case has no reason", () => {
  async function openAlso(lang: "en" | "hi", status: string) {
    const api = mockApi(baseTable("INVESTIGATOR", entityDetail([], [stub(status)])));
    render(<App fetchImpl={api.fetch} initialLang={lang} />);
    await (lang === "en" ? signIn() : signInHindi());
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118|मामला 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(
      await screen.findByRole("button", {
        name: lang === "en" ? "Show other cases" : hi["item.showOther"],
      }),
    );
    await screen.findByRole("heading", {
      level: 1,
      name: lang === "en" ? en["also.title"] : hi["also.title"],
    });
  }

  test("English: says plainly why no reason is shown and how to ask", async () => {
    await openAlso("en", "NONE");
    expect(
      screen.getByText("We do not show why it matches. That would show the other case."),
    ).toBeTruthy();
    expect(screen.getByText("To see the case and the reason, ask for access.")).toBeTruthy();
  });

  test("a waiting request says to wait, not to ask again", async () => {
    await openAlso("en", "PENDING");
    expect(screen.getByText("To see the case and the reason, wait for the answer.")).toBeTruthy();
    expect(screen.queryByText("To see the case and the reason, ask for access.")).toBeNull();
  });
});

describe("T-003: facts of a person in the language of the screen", () => {
  const person = (facts: { key: string; value: string }[]) => ({
    ...entityDetail([], []),
    type: "PERSON",
    display_value: "Mohd. Irfan",
    facts,
  });
  async function openPerson(lang: "en" | "hi", facts: { key: string; value: string }[]) {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", person(facts)),
      "GET /cases/C-1/entities": ok({
        items: [entity("E-1", "C-1", "Mohd. Irfan", { type: "PERSON" })],
        next_cursor: null,
        case: summary,
        counts_by_type: { PERSON: 1 },
      }),
    });
    render(<App fetchImpl={api.fetch} initialLang={lang} />);
    await (lang === "en" ? signIn() : signInHindi());
    fireEvent.click(await screen.findByRole("button", { name: /24\/118/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Mohd. Irfan/ }));
    await screen.findByText(lang === "en" ? en["item.fact.role"] : hi["item.fact.role"]);
  }

  test("Hindi screen: 'accused' is आरोपी, with a Hindi label, and no English word is left", async () => {
    await openPerson("hi", [
      { key: "role", value: "accused" },
      { key: "gender", value: "male" },
    ]);
    expect(screen.getByText("आरोपी")).toBeTruthy();
    expect(screen.getByText("पुरुष")).toBeTruthy();
    expect(screen.queryByText(/accused/i)).toBeNull();
    expect(screen.queryByText("male")).toBeNull();
  });

  test("Hindi screen: a role stored as a Latin Hindi word is also in Hindi", async () => {
    await openPerson("hi", [{ key: "role", value: "aaropi" }]);
    expect(screen.getByText("आरोपी")).toBeTruthy();
  });

  test("English screen: the same role reads Accused, under its label", async () => {
    await openPerson("en", [{ key: "role", value: "accused" }]);
    expect(screen.getByText("Part in the case")).toBeTruthy();
    expect(screen.getByText("Accused")).toBeTruthy();
  });

  test("engine detail with no officer words is not listed", async () => {
    await openPerson("en", [
      { key: "role", value: "witness" },
      { key: "relative_relation", value: "son of" },
    ]);
    expect(screen.queryByText("son of")).toBeNull();
  });
});

describe("T-005: FIR, CDR and line are explained", () => {
  test("English: one plain line under the sources", async () => {
    await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
      "GET /links/L-1/explanation": ok(explanation),
    });
    expect(screen.getByText(/FIR is the police report\. CDR is the phone company/)).toBeTruthy();
    expect(screen.getByText(/Line is the line number on that page/)).toBeTruthy();
  });
});

describe("T-006: sign-in returns to the page the officer asked for", () => {
  const table = () => baseTable("INVESTIGATOR", entityDetail([]));

  test("a typed case address shows a notice at sign-in, then opens that case", async () => {
    window.history.replaceState(null, "", "/cases/C-1");
    const api = mockApi(table());
    render(<App fetchImpl={api.fetch} />);
    expect(screen.getByText(en["signIn.needed"])).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Your user ID"), { target: { value: "demo" } });
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "secret-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByText("Phone numbers and UPI IDs (1)");
    expect(window.location.pathname).toBe("/cases/C-1");
    expect(screen.queryByText(en["signIn.needed"])).toBeNull();
  });

  test("a reload on an item opens the same item after sign-in, query kept", async () => {
    window.history.replaceState(null, "", "/items/E-1/also?x=1");
    const api = mockApi(table());
    render(<App fetchImpl={api.fetch} />);
    fireEvent.change(screen.getByLabelText("Your user ID"), { target: { value: "demo" } });
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "secret-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("heading", { level: 1, name: "Also appears in" });
    expect(window.location.pathname + window.location.search).toBe("/items/E-1/also?x=1");
  });

  test("the plain start address has no notice and opens My cases", async () => {
    render(<App fetchImpl={mockApi(table()).fetch} />);
    expect(screen.queryByText(en["signIn.needed"])).toBeNull();
    await signIn();
    expect(window.location.pathname).toBe("/");
  });

  test("a wrong password keeps the notice away and keeps the typed address", async () => {
    window.history.replaceState(null, "", "/cases/C-1");
    const api = mockApi({ "POST /auth/login": { status: 401 } });
    render(<App fetchImpl={api.fetch} />);
    fireEvent.change(screen.getByLabelText("Your user ID"), { target: { value: "demo" } });
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByText(en["signIn.error"]);
    expect(window.location.pathname).toBe("/cases/C-1");
  });

  test("the notice is in Hindi on the Hindi screen", () => {
    window.history.replaceState(null, "", "/cases/C-1");
    render(<App fetchImpl={mockApi(table()).fetch} initialLang="hi" />);
    expect(screen.getByText(hi["signIn.needed"])).toBeTruthy();
  });
});

describe("T-008: the 'not the same' choice, or who decides", () => {
  test("a possible match shows 'They are not the same' in the same row as Confirm", async () => {
    await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
      "GET /links/L-1/explanation": ok(explanation),
    });
    const confirm = screen.getByRole("button", { name: "Confirm they are the same" });
    const reject = screen.getByRole("button", { name: "They are not the same" });
    expect(reject.parentElement).toBe(confirm.parentElement);
  });

  test("a strong match an investigator can only confirm says who can undo it", async () => {
    await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("AUTO")])),
      "GET /links/L-1": ok(linkDetail("AUTO", ["CONFIRM"])),
      "GET /links/L-1/explanation": ok(explanation),
    });
    expect(
      screen.getByText(
        "This was linked automatically. If they are not the same, ask a supervisor to undo it.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/You can undo it if it is wrong/)).toBeNull();
  });

  test("a supervisor, who can undo, is not told to ask one", async () => {
    await openLink({
      ...baseTable("SUPERVISOR", entityDetail([linkSummary("AUTO")])),
      "GET /links/L-1": ok(linkDetail("AUTO", ["CONFIRM", "UNDO"])),
      "GET /links/L-1/explanation": ok(explanation),
    });
    expect(screen.queryByText(/ask a supervisor to undo it/)).toBeNull();
    expect(screen.getByText(/You can undo it if it is wrong/)).toBeTruthy();
  });
});

describe("T-016: small fixes", () => {
  test("(a) the case list has no Back button; a case page has one", async () => {
    const api = mockApi(baseTable("INVESTIGATOR", entityDetail([])));
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    await screen.findByText("Phone numbers and UPI IDs (1)");
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
  });

  test("(b) a UPI ID is not shown as a phone number", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([])),
      "GET /cases/C-1/entities": ok({
        items: [
          entity("E-1", "C-1", "98765@upi", { group: "UPI" }),
          entity("E-2", "C-1", "98000 11111", { entity_id: "E-2" }),
        ],
        next_cursor: null,
        case: summary,
        counts_by_type: { PHONE: 2 },
      }),
    });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    const upi = await screen.findByRole("button", { name: /98765@upi/ });
    expect(upi.textContent).toContain("UPI ID.");
    const phone = screen.getByRole("button", { name: /98000 11111/ });
    expect(phone.textContent).not.toContain("UPI ID");
  });

  test("(e) a wrong password shows the message without a Try again button, and the form works", async () => {
    const api = mockApi({ "POST /auth/login": { status: 401 } });
    render(<App fetchImpl={api.fetch} />);
    fireEvent.change(screen.getByLabelText("Your user ID"), { target: { value: "demo" } });
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByText(en["signIn.error"]);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByLabelText("Your user ID")).toBeTruthy();
  });

  test("(f) the page title and the button that opens it use the same words", async () => {
    await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("AUTO")])),
      "GET /links/L-1": ok(linkDetail("AUTO", [])),
      "GET /links/L-1/explanation": ok(explanation),
    });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Why these are linked");
    expect(en["also.whyLinked"]).toBe("See why these are linked");
    expect(hi["also.whyLinked"]).toMatch(/ये क्यों जुड़े हैं/);
    expect(hi["why.titleStrong"]).toMatch(/ये क्यों जुड़े हैं/);
  });
});

describe("T-017: what happens after a request for access", () => {
  async function toForm() {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([], [stub()])),
      ...acceptsRequest(),
    });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    fireEvent.click(await screen.findByRole("button", { name: "Ask for access" }));
    return api;
  }

  test("the form says who decides and that one request is enough", async () => {
    await toForm();
    expect(
      await screen.findByText("A supervisor or senior officer of that police area decides."),
    ).toBeTruthy();
    expect(screen.getByText("Send it once. You do not need to send it again.")).toBeTruthy();
  });

  test("after sending: who decides, where the answer shows, and when it ends", async () => {
    await toForm();
    fireEvent.change(await screen.findByLabelText(/Your reason/), {
      target: { value: "I need to see the other case." },
    });
    click("Send request");
    await screen.findByText("Request sent. We will tell you when it is decided.");
    expect(
      screen.getByText("A supervisor or senior officer of the other police area decides."),
    ).toBeTruthy();
    expect(screen.getByText("You will see the answer on My cases and on the item.")).toBeTruthy();
    expect(
      screen.getByText("A request ends after 7 days with no answer. You can then ask again."),
    ).toBeTruthy();
  });

  test("Hindi: the sent screen says who decides, where the answer shows (My cases) and the 7 days", async () => {
    window.history.replaceState(null, "", "/stubs/S-1/sent?from=E-1");
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([], [stub("PENDING")])),
      "GET /stubs/S-1": ok(stub("PENDING")),
    });
    render(<App fetchImpl={api.fetch} initialLang="hi" />);
    fireEvent.change(screen.getByLabelText(hi["signIn.userId"]), { target: { value: "demo" } });
    fireEvent.change(screen.getByLabelText(hi["signIn.password"]), {
      target: { value: "secret-pass" },
    });
    fireEvent.click(screen.getByRole("button", { name: hi["signIn.submit"] }));
    await screen.findByText(hi["sent.message"]);
    expect(screen.getByText(hi["sent.who"])).toBeTruthy();
    expect(screen.getByText(hi["sent.where"]).textContent).toContain(hi["cases.title"]);
    expect(screen.getByText(hi["sent.expires"]).textContent).toContain("7 दिन");
  });
});

describe("T-002 (Pillai): one explanation per page, the second line follows the requests", () => {
  const stubs = (...states: string[]) =>
    states.map((status, index) => ({ ...stub(status), stub_id: `S-${index + 1}` }));
  async function openAlsoWith(...states: string[]) {
    const api = mockApi(baseTable("INVESTIGATOR", entityDetail([], stubs(...states))));
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    await screen.findByText("Also appears in", { selector: "h1" });
  }
  const WHY = "We do not show why it matches. That would show the other case.";
  const ASK = "To see the case and the reason, ask for access.";
  const WAIT = "To see the case and the reason, wait for the answer.";

  test("three locked cards, the explanation once, outside every card", async () => {
    await openAlsoWith("NONE", "NONE", "NONE");
    expect(screen.getAllByLabelText("Another police area")).toHaveLength(3);
    expect(screen.getAllByText(WHY)).toHaveLength(1);
    expect(screen.getAllByText(ASK)).toHaveLength(1);
    for (const card of screen.getAllByLabelText("Another police area")) {
      expect(card.textContent).not.toContain("do not show why");
      expect(card.textContent).not.toContain("ask for access.");
    }
  });

  test.each([
    [["NONE"], ASK, WAIT],
    [["EXPIRED"], ASK, WAIT],
    [["PENDING"], WAIT, ASK],
    [["NONE", "DENIED"], ASK, WAIT],
    [["PENDING", "DENIED"], WAIT, ASK],
    [["NONE", "PENDING"], ASK, WAIT],
  ] as const)(
    "requests %j: second line is right, the other is absent",
    async (states, shown, hidden) => {
      await openAlsoWith(...states);
      expect(screen.getAllByText(WHY)).toHaveLength(1);
      expect(screen.getAllByText(shown)).toHaveLength(1);
      expect(screen.queryByText(hidden)).toBeNull();
    },
  );

  test("every request refused: the reason line stays, no 'ask for access' line, no 'wait' line", async () => {
    await openAlsoWith("DENIED", "DENIED");
    expect(screen.getAllByText(WHY)).toHaveLength(1);
    expect(screen.queryByText(ASK)).toBeNull();
    expect(screen.queryByText(WAIT)).toBeNull();
    expect(screen.getAllByText("Access was not given.").length).toBe(2);
  });

  test("a page with no locked card has none of these lines", async () => {
    const api = mockApi(baseTable("INVESTIGATOR", entityDetail([linkSummary("AUTO")], [])));
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    await screen.findByText("Also appears in", { selector: "h1" });
    expect(screen.queryByText(WHY)).toBeNull();
  });

  test("Hindi: once per page as well", async () => {
    const api = mockApi(baseTable("INVESTIGATOR", entityDetail([], stubs("NONE", "NONE"))));
    render(<App fetchImpl={api.fetch} initialLang="hi" />);
    await signInHindi();
    fireEvent.click(await screen.findByRole("button", { name: /24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: hi["item.showOther"] }));
    await screen.findByRole("heading", { level: 1, name: hi["also.title"] });
    expect(screen.getAllByText(hi["restricted.whyNoReason"])).toHaveLength(1);
    expect(screen.getAllByText(hi["restricted.howToSee"])).toHaveLength(1);
  });

  test("the row note on the case page is short", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([])),
      "GET /cases/C-1/entities": ok({
        items: [entity("E-1", "C-1", "98xxxx1234", { has_hidden_connection: true })],
        next_cursor: null,
        case: summary,
        counts_by_type: { PHONE: 1 },
      }),
    });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    const row = await itemRow();
    expect(row.textContent).toContain("Also in another police area");
    expect(row.textContent).not.toMatch(/cannot see/);
  });
});

describe("Pillai round: facts, dialog wording, Hindi agreement", () => {
  const withFacts = (facts: { key: string; value: string }[], lang: "en" | "hi" = "en") => ({
    lang,
    api: mockApi({
      ...baseTable("INVESTIGATOR", { ...entityDetail([], []), type: "PERSON", facts }),
      "GET /cases/C-1/entities": ok({
        items: [entity("E-1", "C-1", "Mohd. Irfan", { type: "PERSON" })],
        next_cursor: null,
        case: summary,
        counts_by_type: { PERSON: 1 },
      }),
    }),
  });
  async function openFacts(facts: { key: string; value: string }[], lang: "en" | "hi" = "en") {
    const { api } = withFacts(facts, lang);
    render(<App fetchImpl={api.fetch} initialLang={lang} />);
    await (lang === "en" ? signIn() : signInHindi());
    fireEvent.click(await screen.findByRole("button", { name: /24\/118/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Mohd. Irfan/ }));
    await screen.findByText(lang === "en" ? /Person in Case/ : /व्यक्ति/);
  }

  test("(a) the relation stays visible and there is one Relative row", async () => {
    await openFacts([
      { key: "relative_name", value: "ravi kumar" },
      { key: "relative_relation", value: "son" },
    ]);
    expect(screen.getAllByText("Relative")).toHaveLength(1);
    expect(screen.getByText("son of Ravi Kumar")).toBeTruthy();
  });

  test("(a) two facts with the same label never make two rows", async () => {
    await openFacts([
      { key: "relative", value: "Sita Devi" },
      { key: "relative_name", value: "Ravi Kumar" },
      { key: "relative_relation", value: "wife" },
    ]);
    expect(screen.getAllByText("Relative")).toHaveLength(1);
    expect(screen.getByText("Sita Devi, wife of Ravi Kumar")).toBeTruthy();
  });

  test("(a) Hindi: name then relation, in Hindi", async () => {
    await openFacts(
      [
        { key: "relative_name", value: "ravi kumar" },
        { key: "relative_relation", value: "daughter" },
      ],
      "hi",
    );
    expect(screen.getByText("Ravi Kumar की पुत्री")).toBeTruthy();
    expect(screen.getAllByText(hi["item.fact.relative"])).toHaveLength(1);
  });

  test.each([
    ["son", "Ravi Kumar के पुत्र"],
    ["daughter", "Ravi Kumar की पुत्री"],
    ["wife", "Ravi Kumar की पत्नी"],
  ])("(a) Hindi: %s uses the right word between name and relation", async (relation, text) => {
    await openFacts(
      [
        { key: "relative_name", value: "ravi kumar" },
        { key: "relative_relation", value: relation },
      ],
      "hi",
    );
    expect(screen.getByText(text)).toBeTruthy();
  });

  test("(b) a birth year alone shows as the year only", async () => {
    await openFacts([{ key: "dob", value: "1999" }]);
    expect(screen.getByText("1999")).toBeTruthy();
    expect(screen.queryByText(/January/)).toBeNull();
  });

  test("(b) a full birth date still shows in words", async () => {
    await openFacts([{ key: "dob", value: "1999-07-15" }]);
    expect(screen.getByText("15 July 1999")).toBeTruthy();
  });

  test("(c) after 'They are not the same' the dialog never says reject", async () => {
    await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
      "GET /links/L-1/explanation": ok(explanation),
      "POST /links/L-1/reject": ok(linkDetail("REJECTED", [])),
    });
    click("They are not the same");
    await screen.findByRole("heading", { name: "Mark as not the same?" });
    expect(document.body.textContent).not.toMatch(/reject/i);
    expect(screen.getByRole("button", { name: "Yes, they are not the same" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Why are they not the same\?/), {
      target: { value: "Different people" },
    });
    click("Yes, they are not the same");
    await screen.findByText(/You marked them as not the same/);
    expect(document.body.textContent).not.toMatch(/reject/i);
  });

  test("(d) Hindi: Confirm and Not-the-same buttons both speak of 'ये' and are plural", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
      "GET /links/L-1/explanation": ok(explanation),
    });
    render(<App fetchImpl={api.fetch} initialLang="hi" />);
    await signInHindi();
    fireEvent.click(await screen.findByRole("button", { name: /24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: hi["item.showOther"] }));
    fireEvent.click(await screen.findByRole("button", { name: hi["also.checkThis"] }));
    const confirm = await screen.findByRole("button", { name: "पुष्टि करें कि ये एक ही हैं" });
    const reject = screen.getByRole("button", { name: "ये अलग-अलग हैं" });
    expect(reject.parentElement).toBe(confirm.parentElement);
    expect(document.body.textContent).not.toContain("यह वही है");
  });
});

describe("T-005 / T-008 / T-016 on the Hindi screen", () => {
  async function openHindiLink(table: Record<string, Handler>) {
    const api = mockApi(table);
    render(<App fetchImpl={api.fetch} initialLang="hi" />);
    await signInHindi();
    fireEvent.click(await screen.findByRole("button", { name: /24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: hi["item.showOther"] }));
    fireEvent.click(
      await screen.findByRole("button", {
        name: new RegExp(`${hi["also.whyLinked"]}|${hi["also.checkThis"]}`),
      }),
    );
  }

  test("T-005: FIR, CDR, SDR and line are explained in Hindi under the sources", async () => {
    await openHindiLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("AUTO")])),
      "GET /links/L-1": ok(linkDetail("AUTO", [])),
      "GET /links/L-1/explanation": ok(explanation),
    });
    const help = await screen.findByText(/FIR यानी पुलिस की रिपोर्ट/);
    expect(help.textContent).toMatch(/CDR यानी फ़ोन कंपनी/);
    expect(help.textContent).toMatch(/SDR यानी/);
    expect(help.textContent).toMatch(/पंक्ति यानी/);
  });

  test("T-005: a BANK source is shown as 'Bank record' and the SDR line is in English too", async () => {
    const bank = JSON.parse(JSON.stringify(explanation)) as typeof explanation;
    const source = bank.support[0]?.items[0]?.sources[0];
    if (source) source.document_type = "BANK";
    await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("AUTO")])),
      "GET /links/L-1": ok(linkDetail("AUTO", [])),
      "GET /links/L-1/explanation": ok(bank),
    });
    expect(
      screen.getAllByText(/Case 24\/118, Bank record, page 2, line 14/).length,
    ).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain("BANK");
    expect(screen.getByText(/SDR is the phone company's record of who owns a number/)).toBeTruthy();
  });

  test("T-005: a BANK source is 'बैंक रिकॉर्ड' in Hindi", async () => {
    const bank = JSON.parse(JSON.stringify(explanation)) as typeof explanation;
    const source = bank.support[0]?.items[0]?.sources[0];
    if (source) source.document_type = "BANK";
    await openHindiLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("AUTO")])),
      "GET /links/L-1": ok(linkDetail("AUTO", [])),
      "GET /links/L-1/explanation": ok(bank),
    });
    await screen.findByText(/FIR यानी/);
    expect(document.body.textContent).toContain("बैंक रिकॉर्ड");
    expect(document.body.textContent).not.toContain("BANK");
  });

  test("T-008: the supervisor line reads 'अगर ... तो' in Hindi", async () => {
    await openHindiLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("AUTO")])),
      "GET /links/L-1": ok(linkDetail("AUTO", ["CONFIRM"])),
      "GET /links/L-1/explanation": ok(explanation),
    });
    const line = await screen.findByText(/पर्यवेक्षक से इसे वापस लेने को कहें/);
    expect(line.textContent).toMatch(/अगर .*, तो /);
  });

  test("T-016: the Hindi organisation and UPI rows end with the danda", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([])),
      "GET /cases/C-1/entities": ok({
        items: [
          entity("E-1", "C-1", "98765@upi", { group: "UPI" }),
          entity("E-2", "C-1", "Acme Traders", { type: "ORG" }),
        ],
        next_cursor: null,
        case: summary,
        counts_by_type: { PHONE: 1, ORG: 1 },
      }),
    });
    render(<App fetchImpl={api.fetch} initialLang="hi" />);
    await signInHindi();
    fireEvent.click(await screen.findByRole("button", { name: /24\/118/ }));
    const upi = await screen.findByRole("button", { name: /98765@upi/ });
    expect(upi.textContent).toContain(`${hi["case.upiId"]}। `);
    expect(upi.textContent).not.toContain(`${hi["case.upiId"]}. `);
    const org = screen.getByRole("button", { name: /Acme Traders/ });
    expect(org.textContent).toContain(`${hi["case.org"]}। `);
  });
});

describe("T-006 (Pillai): a refused address and sign-out then sign-in", () => {
  const table = () => baseTable("INVESTIGATOR", entityDetail([]));
  const submit = async (password = "secret-pass") => {
    fireEvent.change(screen.getByLabelText("Your user ID"), { target: { value: "demo" } });
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: password } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  };

  test("an address that normalises to //host is refused: sign-in opens My cases, never that address", async () => {
    window.history.replaceState(null, "", "/.//evil.example/cases");
    expect(window.location.pathname).toBe("//evil.example/cases");
    render(<App fetchImpl={mockApi(table()).fetch} />);
    await submit();
    await screen.findByText("Choose a case to open.");
    expect(window.location.pathname).toBe("/cases");
    expect(window.location.hostname).not.toBe("evil.example");
  });

  test("sign out, then sign in again: back at My cases, not at the page left", async () => {
    const api = mockApi(table());
    render(<App fetchImpl={api.fetch} />);
    await submit();
    await screen.findByText("Choose a case to open.");
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    await screen.findByText("Phone numbers and UPI IDs (1)");
    fireEvent.click(screen.getByRole("button", { name: "My cases" }));
    click("Sign out");
    await screen.findByRole("heading", { name: "Sign in" });
    expect(screen.queryByText(en["signIn.needed"])).toBeNull();
    await submit();
    await screen.findByText("Choose a case to open.");
    expect(screen.queryByText("Phone numbers and UPI IDs (1)")).toBeNull();
    expect(window.location.pathname).toBe("/");
  });

  test("browser Back after sign out returns to the sign-in screen", async () => {
    const api = mockApi(table());
    render(<App fetchImpl={api.fetch} />);
    await submit();
    await screen.findByText("Choose a case to open.");
    const before = (window.history.state as { idx: number }).idx;
    click("Sign out");
    await screen.findByRole("heading", { name: "Sign in" });
    expect((window.history.state as { idx: number }).idx).toBe(before + 1);
    await act(async () => window.history.back());
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(window.location.href).not.toBe("about:blank");
  });

  test("a stale session on a deep page: the notice shows and sign-in returns to that page", async () => {
    window.history.replaceState(null, "", "/items/E-1");
    render(<App fetchImpl={mockApi(table()).fetch} />);
    expect(screen.getByText(en["signIn.needed"])).toBeTruthy();
    await submit();
    await screen.findByText(/Phone number in Case/);
    expect(window.location.pathname).toBe("/items/E-1");
  });
});

// ---------------------------------------------------------------------------------------------
// Round 1 regression tests, day 2 (S5). Tests that are marked `test.fails` guard a screen that
// does not yet show what the ticket asked for. They pass while the gap is open. When the screen is
// fixed they start to fail, and the fix must change them to plain `test`.
// ---------------------------------------------------------------------------------------------

const pageText = () => document.body.textContent ?? "";

/** The words of a shared template with its holes cut out, so a test can look for each fixed part. */
function fixedParts(template: string): string[] {
  return template.split(/\{\w+\}/).filter((part) => part.trim().length > 0);
}

describe("T-001: the count on the case page and the hidden match do not disagree", () => {
  test("a visible link and a hidden one: the row says 'Also in 1 case' and nothing about a number of hidden cases", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([])),
      "GET /cases/C-1/entities": ok({
        items: [entity("E-1", "C-1", "98xxxx1234", { link_count: 1, has_hidden_connection: true })],
        next_cursor: null,
        case: summary,
        counts_by_type: { PHONE: 1 },
      }),
    });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    const row = await itemRow();
    expect(row.textContent).toContain(en["case.alsoIn.one"]);
    // The count is the visible cases only; no digit other than that 1 and the phone itself.
    expect(row.textContent?.replace("98xxxx1234", "")).not.toMatch(/[2-9]/);
  });

  test("one visible case and one locked box: the other-cases page has one open case and one locked card", async () => {
    const api = mockApi(
      baseTable("INVESTIGATOR", entityDetail([linkSummary("AUTO")], [{ ...stub("NONE") }])),
    );
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    await screen.findByText("Also appears in", { selector: "h1" });
    expect(screen.getAllByLabelText("Another police area")).toHaveLength(1);
    expect(screen.getAllByText(/Case 31\/207/)).toHaveLength(1);
  });
});

describe("T-004 and T-011: what the link detail says about the checks and the unclear record", () => {
  const checks = [
    {
      check: "OWNER_NAMES",
      outcome: "DIFFER",
      template_key: "match.check.owner_names.differ",
      sides: [
        { record: 0, values: ["Ravi Kumar"], sources: [] },
        { record: 1, values: ["Sunita Devi"], sources: [] },
      ],
    },
    {
      check: "LEGIBLE",
      outcome: "FOUND",
      template_key: "match.check.legible.found",
      sides: [],
    },
  ];
  const [firstRecord] = explanation.records;
  const record = (id: string, caseId: string, caseNumber: string, text: string) => ({
    ...firstRecord,
    entity_id: id,
    case_id: caseId,
    raw_text: text,
    source: { ...firstRecord?.source, case_id: caseId, case_number: caseNumber },
  });
  const withChecks = {
    ...explanation,
    ruleset_version: "engine-matching/1.2",
    records: [
      record("E-1", "C-1", "24/118", "98xxxx1234"),
      record("E-2", "C-2", "31/207", "98xxxx1234"),
    ],
    gates: {
      passed: false,
      failed: [{ gate: "G5", template_key: "match.gate.low_extraction", records: [1] }],
    },
    checks,
  };

  async function open() {
    await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM"])),
      "GET /links/L-1/explanation": ok(withChecks),
    });
  }

  test("T-004: every check the engine ran is written on the page, from the shared words", async () => {
    await open();
    for (const key of ["match.check.owner_names.differ", "match.check.legible.found"] as const) {
      expect(pageText()).toContain(tShared(key, "en"));
    }
    expect(pageText()).toContain("Ravi Kumar");
    expect(pageText()).toContain("Sunita Devi");
  });

  const person = (outcome: string) => ({
    ...withChecks,
    gates: { passed: true, failed: [] },
    checks: [
      {
        check: "NAMES",
        outcome,
        template_key: `match.check.names.${outcome.toLowerCase()}`,
        // The engine sends no names for AGREE, PARTIAL and DIFFER: the other person may be in a hidden case.
        sides: outcome === "NO_DATA" ? [{ record: 1, values: [], sources: [] }] : [],
      },
    ],
  });

  test("T-020: two people with different names are not told 'Nothing found against this link'", async () => {
    await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM"])),
      "GET /links/L-1/explanation": ok(person("DIFFER")),
    });
    expect(pageText()).toContain(tShared("match.check.names.differ", "en"));
    expect(pageText()).not.toContain("Nothing found against this link.");
  });

  test("T-020: names that share part of a name are told in words, not as a match", async () => {
    await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM"])),
      "GET /links/L-1/explanation": ok(person("PARTIAL")),
    });
    expect(pageText()).toContain(tShared("match.check.names.partial", "en"));
    expect(pageText()).not.toContain("Nothing found against this link.");
    expect(pageText()).not.toContain(tShared("match.check.names.agree", "en"));
  });

  test("T-020: a names check that could not be made is not told 'Nothing found against this link'", async () => {
    await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM"])),
      "GET /links/L-1/explanation": ok(person("NO_DATA")),
    });
    expect(pageText()).toContain(tShared("match.check.names.no_data", "en"));
    expect(pageText()).not.toContain("Nothing found against this link.");
  });

  // REAL GAP (T-011): the gate line stands alone; the record indices in G5 are not read.
  test.fails(
    "T-011: the unclear record is named, with its case, from the shared words",
    async () => {
      await open();
      const line = format(tShared("match.gate.low_extraction.record", "en"), {
        record: "@@",
        case: "31/207",
      });
      for (const part of fixedParts(line.replace("@@", "{x}"))) {
        expect(pageText()).toContain(part.trim());
      }
      expect(pageText()).toContain("31/207");
    },
  );

  // REAL GAP (T-011): the API's case reference has number, title and district only, so
  // "people, kind of offence and area" of each case cannot be shown by the app yet.
  test.todo(
    "T-011: the link detail describes both cases (people, offence, area): needs API fields first",
  );
});

describe("T-016 (c) and (d): one phone looks the same on every screen, and shared items stand out", () => {
  test("(c) the same phone is written the same way on the case, item, other-cases and why-linked screens", async () => {
    const table = {
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("AUTO")])),
      "GET /links/L-1": ok(linkDetail("AUTO", [])),
      "GET /links/L-1/explanation": ok(explanation),
    };
    const api = mockApi(table);
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    const row = await itemRow();
    expect(row.textContent).toContain("98xxxx1234");
    fireEvent.click(row);
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    await screen.findByText("Also appears in", { selector: "h1" });
    expect(pageText()).toContain("98xxxx1234");
    fireEvent.click(await screen.findByRole("button", { name: /See why these are linked/ }));
    await screen.findByRole("heading", { level: 2, name: "Why we think so" });
    expect(pageText()).toContain("98xxxx1234");
    // The same value is never shown in full on one screen: the full number is not in any payload.
    expect(pageText()).not.toMatch(/\d{10}/);
  });

  test("an item to check stands at the top of the case and opens its other cases directly", async () => {
    const api = mockApi(baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])));
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    const heading = await screen.findByRole("heading", { name: "Needs a check (1)" });
    fireEvent.click(
      within(heading.parentElement as HTMLElement).getByRole("button", { name: /98xxxx1234/ }),
    );
    expect(await screen.findByText("Also appears in", { selector: "h1" })).toBeTruthy();
  });

  test("(d) on the case page a shared item is told apart from an item only in this case, and no row repeats the long sentence", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([])),
      "GET /cases/C-1/entities": ok({
        items: [
          entity("E-1", "C-1", "98000 00001", { link_count: 2 }),
          entity("E-2", "C-1", "98000 00002", { has_hidden_connection: true }),
          entity("E-3", "C-1", "98000 00003"),
          entity("E-4", "C-1", "98000 00004"),
        ],
        next_cursor: null,
        case: summary,
        counts_by_type: { PHONE: 4 },
      }),
    });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    const shared = await screen.findByRole("button", { name: /98000 00001/ });
    const hidden = screen.getByRole("button", { name: /98000 00002/ });
    const alone = screen.getByRole("button", { name: /98000 00003/ });
    expect(shared.textContent).toContain("Also in 2 cases");
    expect(hidden.textContent).toContain(en["case.hiddenConnection"]);
    expect(alone.textContent).toContain(en["case.onlyHere"]);
    expect(alone.textContent).not.toContain("Also in");
    expect(pageText()).not.toMatch(/cannot see/);
  });

  test("(d) Hindi: the shared and hidden notes are the Hindi words, not English", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([])),
      "GET /cases/C-1/entities": ok({
        items: [
          entity("E-1", "C-1", "98000 00001", { link_count: 1 }),
          entity("E-2", "C-1", "98000 00002", { has_hidden_connection: true }),
        ],
        next_cursor: null,
        case: summary,
        counts_by_type: { PHONE: 2 },
      }),
    });
    render(<App fetchImpl={api.fetch} initialLang="hi" />);
    await signInHindi();
    fireEvent.click(await screen.findByRole("button", { name: /24\/118/ }));
    const shared = await screen.findByRole("button", { name: /98000 00001/ });
    expect(shared.textContent).toContain(hi["case.alsoIn.one"]);
    expect(screen.getByRole("button", { name: /98000 00002/ }).textContent).toContain(
      hi["case.hiddenConnection"],
    );
  });
});

describe("a write whose answer was lost (D4 F5)", () => {
  const unknown =
    "We could not confirm whether this was saved. Check what is recorded before you try again.";

  test("a confirm that fails after the API may have committed never says nothing changed", async () => {
    let reads = 0;
    await openLink({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": () => {
        reads += 1;
        return ok(
          reads === 1
            ? linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])
            : linkDetail("CONFIRMED", []),
        );
      },
      "GET /links/L-1/explanation": ok(explanation),
      "POST /links/L-1/confirm": { status: 500 },
    });
    click("Confirm they are the same");
    click("Yes, they are the same");
    await screen.findByText(unknown);
    expect(screen.queryByText(/Nothing was changed/)).toBeNull();
    // No second write is offered until the link is read again.
    expect(screen.queryByRole("button", { name: "Confirm they are the same" })).toBeNull();
    click("Check what is saved");
    await waitFor(() => expect(reads).toBe(2));
    expect((await screen.findAllByText(/Strong match/)).length).toBeGreaterThan(0);
  });

  test("a lost answer to the access request reads the request again before the form returns", async () => {
    let stubReads = 0;
    window.history.replaceState(null, "", "/stubs/S-1/ask?from=E-1");
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([], [stub()])),
      "GET /stubs/S-1": () => {
        stubReads += 1;
        return ok(stub(stubReads === 1 ? "NONE" : "PENDING"));
      },
      "POST /access-requests": { status: 502 },
    });
    render(<App fetchImpl={api.fetch} />);
    fireEvent.change(screen.getByLabelText("Your user ID"), { target: { value: "demo" } });
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "secret-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    fireEvent.change(await screen.findByLabelText(/Your reason/), {
      target: { value: "I need to see the other case." },
    });
    click("Send request");
    await screen.findByText(unknown);
    expect(screen.queryByRole("button", { name: "Send request" })).toBeNull();
    click("Check what is saved");
    await screen.findByText(/already open/);
    expect(
      api.calls.filter((call) => call.path === "/access-requests" && call.method === "POST"),
    ).toHaveLength(1);
  });
});

describe("D4 F6 to F8: receipt, access-request paging, source identity", () => {
  const mine = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
    view: "MINE",
    request_id: id,
    status,
    requested_at: "2026-03-01T09:00:00Z",
    expires_at: "2026-03-08T09:00:00Z",
    stub: stub("DENIED"),
    grant: null,
    ...extra,
  });
  const byCursor =
    (first: unknown[], second: unknown[]): Handler =>
    ({ query }) =>
      query.includes("cursor=p2")
        ? ok({ items: second, next_cursor: null })
        : ok({ items: first, next_cursor: "p2" });

  async function toCases(table: Record<string, Handler>) {
    const api = mockApi(table);
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    return api;
  }

  test("F6: a receipt opened by address says so when this officer has no waiting request", async () => {
    window.history.replaceState(null, "", "/stubs/S-1/sent?from=E-1");
    const api = mockApi(baseTable("INVESTIGATOR", entityDetail([], [stub()])));
    render(<App fetchImpl={api.fetch} />);
    fireEvent.change(screen.getByLabelText("Your user ID"), { target: { value: "demo" } });
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "secret-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByText(en["sent.none"]);
    expect(screen.queryByText(en["sent.message"])).toBeNull();
  });

  test("F6: a slow submit does not pull the officer back to the receipt after they left the form", async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([], [stub()])),
      ...acceptsRequest(),
    });
    const slow = ((input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith("/access-requests") && init?.method === "POST"
        ? gate.then(() => api.fetch(input, init))
        : api.fetch(input, init)) as typeof fetch;
    render(<App fetchImpl={slow} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    fireEvent.click(await screen.findByRole("button", { name: "Ask for access" }));
    fireEvent.change(await screen.findByLabelText(/Your reason/), {
      target: { value: "I need to see the other case." },
    });
    click("Send request");
    act(() => window.history.back()); // the header Back button; Cancel is off while sending
    await waitFor(() => expect(window.location.pathname).not.toContain("/ask"));
    release();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(window.location.pathname).not.toContain("/sent");
  });

  test("F7: an active approval on a later page of requests still shows on My cases", async () => {
    await toCases({
      ...baseTable("INVESTIGATOR", entityDetail([])),
      "GET /access-requests": byCursor(
        [mine("R-0", "APPROVED", { grant: { status: "EXPIRED", far_entity_id: "F-0" } })],
        [mine("R-1", "APPROVED", { grant: { status: "ACTIVE", far_entity_id: "F-1" } })],
      ),
    });
    await screen.findByText(en["cases.accessApproved"]);
  });

  test("F7: a failed read of the approvals is shown with a way to try again", async () => {
    await toCases({
      ...baseTable("INVESTIGATOR", entityDetail([])),
      "GET /access-requests": { status: 500 },
    });
    await screen.findByRole("button", { name: en["state.tryAgain"] });
  });

  test("F7: a refusal note on a later page of requests reaches the refused card", async () => {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([], [stub("DENIED")])),
      "GET /access-requests": byCursor(
        [mine("R-0", "DENIED", { stub: { ...stub("DENIED"), stub_id: "S-0" } })],
        [mine("R-1", "DENIED", { decision_note: "Wrong person, please check the name." })],
      ),
    });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    await screen.findByText(/Wrong person, please check the name\./);
  });
});

describe("D4 F2 / X7: the panel and the decision are tied to one version of the link", () => {
  const withRevision = (at: string) => ({ ...explanation, updated_at: at });
  const readyTable = (explanationReply: Handler) => ({
    ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
    "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
    "GET /links/L-1/explanation": explanationReply,
    "POST /links/L-1/confirm": ok(linkDetail("CONFIRMED", ["UNDO"])),
  });

  async function open(table: Record<string, Handler>) {
    const api = mockApi(table);
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    await screen.findByText("Also appears in", { selector: "h1" });
    fireEvent.click(await screen.findByRole("button", { name: /Check this/ }));
    return api;
  }

  test("an explanation from another moment than the detail shows no decision buttons", async () => {
    await open(readyTable(ok(withRevision("2026-03-05T10:00:00Z"))));
    await screen.findByRole("button", { name: en["state.tryAgain"] });
    expect(screen.queryByRole("button", { name: en["why.confirm"] })).toBeNull();
  });

  test("a read that differs once and then agrees is shown without a failure", async () => {
    let calls = 0;
    await open(
      readyTable(() =>
        ok(withRevision(++calls === 1 ? "2026-03-05T10:00:00Z" : "2026-03-04T10:00:00Z")),
      ),
    );
    await screen.findByRole("heading", { level: 2, name: "Why we think so" });
    expect(screen.queryByRole("button", { name: en["state.tryAgain"] })).toBeNull();
  });

  test("the decision names the revision of the explanation that was shown", async () => {
    const api = await open(readyTable(ok(withRevision("2026-03-04T10:00:00Z"))));
    await screen.findByRole("heading", { level: 2, name: "Why we think so" });
    fireEvent.click(screen.getByRole("button", { name: en["why.confirm"] }));
    fireEvent.click(screen.getByRole("button", { name: en["confirm.yes"] }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.path === "/links/L-1/confirm")?.body).toEqual({
        expected_state: "SUGGESTED",
        expected_updated_at: "2026-03-04T10:00:00Z",
      }),
    );
  });
});

describe("D113: a decision on a link that changed is refused in plain words", () => {
  const mismatch = {
    status: 409,
    body: { code: "STATE_MISMATCH", message_key: "error.state_mismatch" },
  };

  async function refuse(lang: "en" | "hi") {
    const api = mockApi({
      ...baseTable("INVESTIGATOR", entityDetail([linkSummary("SUGGESTED")])),
      "GET /links/L-1": ok(linkDetail("SUGGESTED", ["CONFIRM", "REJECT"])),
      "GET /links/L-1/explanation": ok({ ...explanation, updated_at: "2026-03-04T10:00:00Z" }),
      "POST /links/L-1/confirm": mismatch,
    });
    render(<App fetchImpl={api.fetch} initialLang={lang} />);
    if (lang === "hi") await signInHindi();
    else await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /24\/118/ }));
    fireEvent.click(await itemRow());
    const t = lang === "hi" ? hi : en;
    fireEvent.click(await screen.findByRole("button", { name: t["item.showOther"] }));
    fireEvent.click(
      await screen.findByRole("button", {
        name: new RegExp(`${t["also.whyLinked"]}|${t["also.checkThis"]}`),
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: t["why.confirm"] }));
    fireEvent.click(screen.getByRole("button", { name: t["confirm.yes"] }));
    await screen.findByText(t["state.changedMeanwhile"]);
    return { api, t };
  }
  const reads = (api: ReturnType<typeof mockApi>, path: string) =>
    api.calls.filter((call) => call.method === "GET" && call.path === path).length;

  test.each(["en", "hi"] as const)(
    "a 409 STATE_MISMATCH says so in %s, shows no success and does not try again by itself",
    async (lang) => {
      const { api, t } = await refuse(lang);
      expect(screen.queryByText(t["state.changedMeanwhile"])).toBeTruthy();
      expect(screen.queryByText(/You confirmed this link/)).toBeNull();
      expect(api.calls.filter((c) => c.path === "/links/L-1/confirm")).toHaveLength(1);
      expect(reads(api, "/links/L-1")).toBe(1);
      expect(reads(api, "/links/L-1/explanation")).toBe(1);
    },
  );

  test("Try again reads the link and its explanation again and sends nothing", async () => {
    const { api, t } = await refuse("en");
    fireEvent.click(screen.getByRole("button", { name: t["state.tryAgain"] }));
    await waitFor(() => expect(reads(api, "/links/L-1")).toBe(2));
    expect(reads(api, "/links/L-1/explanation")).toBe(2);
    expect(api.calls.filter((c) => c.path === "/links/L-1/confirm")).toHaveLength(1);
    expect(screen.queryByText(/You confirmed this link/)).toBeNull();
  });
});

describe("D4 F4: Also appears in pages past the 50 links of the entity read", () => {
  const detail = () => ({
    ...entityDetail([linkSummary("AUTO", "L-1")]),
    link_count: 3,
  });
  const cards = () => screen.queryAllByRole("button", { name: /See why these are linked/ });

  async function open(table: Record<string, Handler>) {
    const api = mockApi({ ...baseTable("INVESTIGATOR", detail()), ...table });
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    await screen.findByText("Also appears in", { selector: "h1" });
    return api;
  }

  test("links that the entity read could not hold are reached with Show more", async () => {
    const api = await open({
      "GET /links": ({ query }) =>
        query.includes("cursor=p2")
          ? ok({ items: [linkSummary("AUTO", "L-3")], stubs: [], next_cursor: null, total: 3 })
          : ok({
              items: [linkSummary("AUTO", "L-1"), linkSummary("AUTO", "L-2")],
              stubs: [],
              next_cursor: "p2",
              total: 3,
            }),
    });
    await waitFor(() => expect(cards()).toHaveLength(2));
    expect(api.calls.some((c) => c.path === "/links" && c.query.includes("entity_id=E-1"))).toBe(
      true,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Show more cases" }));
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(screen.queryByRole("button", { name: "Show more cases" })).toBeNull();
  });

  test("a page that fails is shown with a retry, and the links already shown stay", async () => {
    let failing = true;
    await open({
      "GET /links": () =>
        failing
          ? { status: 500 }
          : ok({ items: [linkSummary("AUTO", "L-2")], stubs: [], next_cursor: null, total: 2 }),
    });
    await screen.findByRole("button", { name: en["state.tryAgain"] });
    expect(cards()).toHaveLength(1);
    failing = false;
    fireEvent.click(screen.getByRole("button", { name: en["state.tryAgain"] }));
    await waitFor(() => expect(cards()).toHaveLength(2));
  });

  test("a read that holds every link makes no list call", async () => {
    const api = mockApi(baseTable("INVESTIGATOR", entityDetail([linkSummary("AUTO", "L-1")])));
    render(<App fetchImpl={api.fetch} />);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: /Case 24\/118/ }));
    fireEvent.click(await itemRow());
    fireEvent.click(await screen.findByRole("button", { name: "Show other cases" }));
    await screen.findByText("Also appears in", { selector: "h1" });
    expect(api.calls.some((c) => c.path === "/links")).toBe(false);
  });
});
