import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "./App";
import { createApi } from "./api";
import { setupHandoffFor } from "./api/setupHandoff";
import { t } from "./i18n";

const DISTRICT = "22222222-2222-4222-8222-222222222222";

function json(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function person(role: string, district: string | null = DISTRICT) {
  return {
    user_id: "00000000-0000-4000-8000-000000000009",
    username: "u",
    display_name: "Charu Singh",
    role,
    district_id: district,
    active: true,
  };
}

type MeAnswer = () => Response;

/** Answers a path the helper does not know, or returns undefined to fall through to the 404. */
type Extra = (url: string) => Response | Promise<Response> | undefined;

function setup(me: MeAnswer, extra?: Extra) {
  const fetchImpl = vi.fn((input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/auth/login")) {
      return Promise.resolve(
        json(200, {
          access_token: "a",
          refresh_token: "r",
          token_type: "Bearer",
          expires_in: 900,
          refresh_expires_in: 28800,
          user: person("ADMIN"),
        }),
      );
    }
    if (url.endsWith("/auth/logout")) return Promise.resolve(json(204));
    if (url.endsWith("/auth/refresh"))
      return Promise.resolve(json(401, { code: "UNAUTHENTICATED" }));
    if (url.endsWith("/jurisdictions")) {
      return Promise.resolve(
        json(200, {
          items: [
            {
              state_id: "s",
              name: "Rivergate State",
              districts: [{ district_id: DISTRICT, name: "Rivergate" }],
            },
          ],
        }),
      );
    }
    if (url.endsWith("/me")) return Promise.resolve(me());
    const more = extra?.(url);
    if (more) return Promise.resolve(more);
    return Promise.resolve(json(404));
  }) as unknown as typeof fetch;
  return createApi({ baseUrl: "http://api.test", fetch: fetchImpl });
}

async function signIn(api: ReturnType<typeof setup>, lang: "en" | "hi" = "en") {
  render(<App api={api} lang={lang} />);
  fireEvent.change(screen.getByLabelText(/user ID|यूज़र आईडी/), { target: { value: "charu" } });
  fireEvent.change(screen.getByLabelText(/^(Your password|आपका पासवर्ड)/), {
    target: { value: "pw" },
  });
  fireEvent.click(
    screen.getAllByRole("button", { name: /^(Sign in|साइन इन करें)$/ }).at(0) as HTMLElement,
  );
}

const navLabels = () =>
  within(screen.getByRole("navigation", { name: /Main sections/i }))
    .getAllByRole("button")
    .map((b) => b.textContent);

beforeEach(() => window.history.replaceState(null, "", "/"));
afterEach(cleanup);

test("signed out: the sign-in page with a title, a language switch and admin density", () => {
  render(<App api={setup(() => json(200, person("ADMIN")))} />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Sign in");
  // The product name is on the page once, above the form.
  expect(screen.getAllByText("TraceX Admin")).toHaveLength(1);
  expect(document.querySelector('[data-app="admin"]')).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "हिन्दी" }));
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t("signIn.title", "hi"));
  expect(screen.getByText("ट्रेसएक्स एडमिन")).toBeTruthy();
  expect(document.documentElement.lang).toBe("hi");
});

test("empty fields are named, not sent", async () => {
  const api = setup(() => json(200, person("ADMIN")));
  render(<App api={api} />);
  fireEvent.click(screen.getAllByRole("button", { name: "Sign in" }).at(0) as HTMLElement);
  expect(await screen.findByText("Please write your user ID and your password.")).toBeTruthy();
});

test("a wrong password shows the plain sign-in message", async () => {
  const fetchImpl = vi.fn(() =>
    Promise.resolve(json(401, { code: "UNAUTHENTICATED" })),
  ) as unknown as typeof fetch;
  render(<App api={createApi({ baseUrl: "http://api.test", fetch: fetchImpl })} />);
  fireEvent.change(screen.getByLabelText(/user ID/), { target: { value: "x" } });
  fireEvent.change(screen.getByLabelText(/^Your password/), { target: { value: "y" } });
  fireEvent.click(screen.getAllByRole("button", { name: "Sign in" }).at(0) as HTMLElement);
  expect(await screen.findByText(/We could not sign you in/)).toBeTruthy();
});

test("ADMIN sees upload and matching but no review queue or graph; header shows name and area", async () => {
  await signIn(setup(() => json(200, person("ADMIN", null))));
  await screen.findByRole("navigation", { name: /Main sections/i });
  expect(navLabels()).toEqual([
    "Users and roles",
    "Approvals",
    "Audit log",
    "Thresholds",
    "Upload",
    "Matching",
  ]);
  expect(screen.getByText("Charu Singh")).toBeTruthy();
});

test("ADMIN starts on Users and roles, not on case upload (T-018)", async () => {
  await signIn(setup(() => json(200, person("ADMIN", null))));
  await screen.findByRole("navigation", { name: /Main sections/i });
  expect(window.location.pathname).toBe("/users");
});

test("header area agrees with the users list: an administrator has No area (T-018)", async () => {
  await signIn(setup(() => json(200, person("ADMIN", null))));
  await screen.findByRole("navigation", { name: /Main sections/i });
  const header = screen.getByText("Charu Singh").parentElement as HTMLElement;
  expect(within(header).getByText("No area")).toBeTruthy();
  expect(within(header).queryByText("All areas")).toBeNull();
});

test("header area: a senior officer with all-state coverage says All areas (T-018)", async () => {
  const withCoverage = () =>
    json(200, {
      ...person("SENIOR", null),
      coverage: { all_states: true, state_ids: [], district_ids: [] },
    });
  await signIn(setup(withCoverage));
  await screen.findByRole("navigation", { name: /Main sections/i });
  const header = screen.getByText("Charu Singh").parentElement as HTMLElement;
  expect(within(header).getByText("All areas")).toBeTruthy();
});

test("header area: a district officer shows the district name (T-018)", async () => {
  await signIn(setup(() => json(200, person("SUPERVISOR"))));
  await screen.findByRole("navigation", { name: /Main sections/i });
  const header = screen.getByText("Charu Singh").parentElement as HTMLElement;
  expect(await within(header).findByText("Rivergate")).toBeTruthy();
});

test("header area: a district that cannot be found says the same words as the lists (T-018)", async () => {
  const lost = "99999999-9999-4999-8999-999999999999";
  await signIn(setup(() => json(200, person("SUPERVISOR", lost))));
  await screen.findByRole("navigation", { name: /Main sections/i });
  const header = screen.getByText("Charu Singh").parentElement as HTMLElement;
  expect(await within(header).findByText("unknown area")).toBeTruthy();
});

test("SENIOR sees approvals and the review queue, not upload", async () => {
  await signIn(setup(() => json(200, person("SENIOR", null))));
  await screen.findByRole("navigation", { name: /Main sections/i });
  const labels = navLabels();
  expect(labels).toContain("Approvals");
  expect(labels).toContain("Review queue");
  expect(labels).not.toContain("Upload");
});

test("SUPERVISOR shows the area name and no system pages", async () => {
  await signIn(setup(() => json(200, person("SUPERVISOR"))));
  await screen.findByRole("navigation", { name: /Main sections/i });
  expect(navLabels()).toEqual(["Review queue", "Approvals", "Audit log", "Network graph"]);
  // The Area filter on the review queue lists the same name, so look in the header.
  expect(await within(screen.getByRole("banner")).findByText("Rivergate")).toBeTruthy();
  expect(window.location.pathname).toBe("/review");
});

test("a role outside the panel gets one line and a way to sign out", async () => {
  await signIn(setup(() => json(200, person("JUNIOR"))));
  expect(await screen.findByText(/This panel is for supervisors/)).toBeTruthy();
  expect(screen.queryByRole("navigation", { name: /Main sections/i })).toBeNull();
  expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
});

test("a role outside the panel is told what to do next, in English and in Hindi", async () => {
  await signIn(setup(() => json(200, person("JUNIOR"))));
  expect(await screen.findByText(/Use the officer app for your cases/)).toBeTruthy();
  expect(screen.getByText(/ask a senior officer/i)).toBeTruthy();
  expect(t("shell.notForRole.next", "hi").length).toBeGreaterThan(10);
});

test("a page the role may not open goes to its first page", async () => {
  window.history.replaceState(null, "", "/upload");
  await signIn(setup(() => json(200, person("SUPERVISOR"))));
  await screen.findByRole("navigation", { name: /Main sections/i });
  expect(window.location.pathname).toBe("/review");
});

test("a supervisor has no users page: the address goes to the first page", async () => {
  window.history.replaceState(null, "", "/users");
  const api = setup(() => json(200, person("SUPERVISOR")));
  await signIn(api);
  await screen.findByRole("navigation", { name: /Main sections/i });
  expect(window.location.pathname).toBe("/review");
  expect(screen.queryByRole("button", { name: "Users and roles" })).toBeNull();
  expect(screen.queryByText("Users and roles", { selector: "h2" })).toBeNull();
});

test("menu clicks use browser history: Back returns to the earlier page", async () => {
  window.history.replaceState(null, "", "/review");
  await signIn(setup(() => json(200, person("SUPERVISOR"))));
  await screen.findByRole("navigation", { name: /Main sections/i });
  fireEvent.click(screen.getByRole("button", { name: "Audit log" }));
  expect(window.location.pathname).toBe("/audit");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Audit log");
  window.history.back();
  await waitFor(() => expect(window.location.pathname).toBe("/review"));
  await waitFor(() =>
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Links to check"),
  );
});

test("language switch redraws the menu in Hindi without leaving the page", async () => {
  await signIn(setup(() => json(200, person("SUPERVISOR"))));
  await screen.findByRole("navigation", { name: /Main sections|मुख्य/i });
  const before = window.location.pathname;
  fireEvent.click(screen.getByRole("button", { name: "हिन्दी" }));
  expect(window.location.pathname).toBe(before);
  expect(screen.getByRole("button", { name: "जाँच की कतार" })).toBeTruthy();
});

test.each([
  [503, "The system is paused for a safety check. Try again later."],
  [404, "We could not find this. Go back and try again."],
  [403, "You do not have access to do this."],
  [500, "Something went wrong on our side. Nothing was changed. Try again."],
])("when /me answers %s the shell shows the mapped message and a retry", async (status, text) => {
  await signIn(setup(() => json(status, { code: "X" })));
  expect(await screen.findByText(text)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
});

test("a session the server ends returns to sign-in with a message", async () => {
  await signIn(setup(() => json(401, { code: "UNAUTHENTICATED" })));
  expect(await screen.findByText("Your session has ended. Please sign in again.")).toBeTruthy();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Sign in");
});

test("sign out returns to the sign-in page", async () => {
  const api = setup(() => json(200, person("SUPERVISOR")));
  await signIn(api);
  await screen.findByRole("navigation", { name: /Main sections/i });
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await waitFor(() =>
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Sign in"),
  );
  expect(api.session.accessToken()).toBeUndefined();
  expect(screen.queryByText("Your session has ended. Please sign in again.")).toBeNull();
});

test("a 429 on sign-in is the lockout text, not the plain busy text", async () => {
  const fetchImpl = vi.fn(() =>
    Promise.resolve(json(429, { code: "RATE_LIMITED" })),
  ) as unknown as typeof fetch;
  render(<App api={createApi({ baseUrl: "http://api.test", fetch: fetchImpl })} />);
  fireEvent.change(screen.getByLabelText(/user ID/), { target: { value: "x" } });
  fireEvent.change(screen.getByLabelText(/^Your password/), { target: { value: "y" } });
  fireEvent.click(screen.getAllByRole("button", { name: "Sign in" }).at(0) as HTMLElement);
  expect(
    await screen.findByText("Too many tries. Please wait 15 minutes, then try again."),
  ).toBeTruthy();
});

test("ADMIN who opens /graph directly sees a plain not-available page and no graph or search call", async () => {
  window.history.replaceState(null, "", "/graph");
  const urls: string[] = [];
  const fetchImpl = vi.fn((input: RequestInfo | URL) => {
    const url = String(input);
    urls.push(url);
    if (url.endsWith("/auth/login")) {
      return Promise.resolve(
        json(200, {
          access_token: "a",
          refresh_token: "r",
          token_type: "Bearer",
          expires_in: 900,
          refresh_expires_in: 28800,
          user: person("ADMIN", null),
        }),
      );
    }
    if (url.endsWith("/me")) return Promise.resolve(json(200, person("ADMIN", null)));
    return Promise.resolve(json(404));
  }) as unknown as typeof fetch;
  await signIn(createApi({ baseUrl: "http://api.test", fetch: fetchImpl }));
  expect(await screen.findByText("The network is for officers with case access.")).toBeTruthy();
  expect(window.location.pathname).toBe("/graph");
  expect(navLabels()).not.toContain("Network graph");
  expect(urls.filter((u) => /\/(search|entities|links|stubs)/.test(u))).toEqual([]);
});

test("the graph page heading is 'Network of links' (A8), not the short menu label", async () => {
  window.history.replaceState(null, "", "/graph");
  await signIn(setup(() => json(200, person("SENIOR", null))));
  await screen.findByRole("navigation", { name: /Main sections/i });
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Network of links");
  expect(navLabels()).toContain("Network graph");
});

test("the menu has a visible 'Menu' button that opens and closes the section list", async () => {
  await signIn(setup(() => json(200, person("ADMIN", null))));
  const nav = await screen.findByRole("navigation", { name: /Main sections/i });
  const toggle = screen.getByRole("button", { name: "Menu" });
  expect(toggle.textContent).toContain("Menu");
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  const controls = toggle.getAttribute("aria-controls") as string;
  expect(document.getElementById(controls)?.contains(nav)).toBe(true);
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(within(nav).getByRole("button", { name: "Matching" }));
  expect(screen.getByRole("button", { name: "Menu" }).getAttribute("aria-expanded")).toBe("false");
});

test("aria-controls points at the element that holds only the section list, not the button", async () => {
  await signIn(setup(() => json(200, person("ADMIN", null))));
  const nav = await screen.findByRole("navigation", { name: /Main sections/i });
  const toggle = screen.getByRole("button", { name: "Menu" });
  const list = document.getElementById(toggle.getAttribute("aria-controls") as string);
  expect(list?.contains(nav)).toBe(true);
  expect(list?.contains(toggle)).toBe(false);
});

test("choosing a section from the open menu returns focus to the Menu button", async () => {
  await signIn(setup(() => json(200, person("ADMIN", null))));
  const nav = await screen.findByRole("navigation", { name: /Main sections/i });
  const toggle = screen.getByRole("button", { name: "Menu" });
  fireEvent.click(toggle);
  const matching = within(nav).getByRole("button", { name: "Matching" });
  matching.focus();
  fireEvent.click(matching);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(toggle);
});

test("Escape closes the open menu and returns focus to the Menu button", async () => {
  await signIn(setup(() => json(200, person("ADMIN", null))));
  const nav = await screen.findByRole("navigation", { name: /Main sections/i });
  const toggle = screen.getByRole("button", { name: "Menu" });
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  const item = within(nav).getByRole("button", { name: "Matching" });
  item.focus();
  fireEvent.keyDown(item, { key: "Escape" });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(toggle);
});

test("Escape with the menu closed does nothing", async () => {
  await signIn(setup(() => json(200, person("ADMIN", null))));
  const nav = await screen.findByRole("navigation", { name: /Main sections/i });
  const item = within(nav).getByRole("button", { name: "Matching" });
  item.focus();
  fireEvent.keyDown(item, { key: "Escape" });
  expect(document.activeElement).toBe(item);
});

test("the menu button reads in Hindi", async () => {
  await signIn(
    setup(() => json(200, person("ADMIN", null))),
    "hi",
  );
  await screen.findByRole("navigation", { name: /Main sections|मुख्य/i });
  expect(screen.getByRole("button", { name: "मेन्यू" })).toBeTruthy();
});

// ------------------------------------------------------------------ T-006: back to the typed address after sign-in

test("a typed address shows a plain note on the sign-in page, and the same address opens after sign-in", async () => {
  window.history.replaceState(null, "", "/review?show=rejected");
  const api = setup(() => json(200, person("SENIOR", null)));
  render(<App api={api} lang="en" />);
  expect(screen.getByText("Sign in to open this page.")).toBeTruthy();
  expect(window.location.pathname + window.location.search).toBe("/review?show=rejected");
  fireEvent.change(screen.getByLabelText(/user ID/), { target: { value: "meena" } });
  fireEvent.change(screen.getByLabelText(/^Your password/), { target: { value: "pw" } });
  fireEvent.click(screen.getAllByRole("button", { name: /^Sign in$/ }).at(0) as HTMLElement);
  await screen.findByRole("navigation", { name: /Main sections/i });
  expect(window.location.pathname + window.location.search).toBe("/review?show=rejected");
});

test("the front page has no such note", () => {
  window.history.replaceState(null, "", "/");
  render(<App api={setup(() => json(200, person("SENIOR", null)))} lang="en" />);
  expect(screen.queryByText("Sign in to open this page.")).toBeNull();
});

test("the sign-in note is in Hindi too", () => {
  window.history.replaceState(null, "", "/audit");
  render(<App api={setup(() => json(200, person("SENIOR", null)))} lang="hi" />);
  expect(screen.getByText(t("signIn.returnNote", "hi"))).toBeTruthy();
  expect(t("signIn.returnNote", "hi")).not.toBe(t("signIn.returnNote", "en"));
});

test("an address the role may not open still goes to its first page after sign-in", async () => {
  window.history.replaceState(null, "", "/upload");
  await signIn(setup(() => json(200, person("SUPERVISOR"))));
  await screen.findByRole("navigation", { name: /Main sections/i });
  expect(window.location.pathname).toBe("/review");
});

test("the audit log opened from the menu marks the signed-in person's own rows (T-012)", async () => {
  const SELF = "00000000-0000-4000-8000-000000000009";
  const OTHER = "00000000-0000-4000-8000-0000000000aa";
  const named = (id: string, name: string) => ({
    user_id: id,
    username: name.toLowerCase().split(" ")[0],
    display_name: name,
    role: "SENIOR",
    district_id: null,
    coverage: null,
    active: true,
  });
  const row = (ref: string, id: string, role: string) => ({
    row_ref: ref,
    occurred_at: "2026-03-12T14:05:07Z",
    event_type: "LINK_CONFIRMED",
    outcome: "SUCCESS",
    actor: { kind: "USER", user_id: id, role, district_id: null },
    refs: [],
    target_type: "LINK",
    target_id: "e0000000-0000-4000-8000-0000000000aa",
  });
  const api = setup(
    () => json(200, { ...person("SENIOR", null), user_id: SELF }),
    (url) => {
      if (url.includes("/audit")) {
        return json(200, {
          items: [row("r1", SELF, "SENIOR"), row("r2", OTHER, "JUNIOR")],
          next_cursor: null,
          result_count: 2,
        });
      }
      if (url.includes("/users")) {
        return json(200, {
          items: [named(SELF, "Charu Singh"), { ...named(OTHER, "Asha Devi"), role: "JUNIOR" }],
          next_cursor: null,
          total: 2,
        });
      }
      return undefined;
    },
  );
  await signIn(api);
  await screen.findByRole("navigation", { name: /Main sections/i });
  fireEvent.click(screen.getByRole("button", { name: "Audit log" }));
  const table = await screen.findByRole("table");
  expect(
    await within(table).findByText(t("audit.person.you", "en", { name: "Charu Singh" })),
  ).toBeTruthy();
  expect(within(table).getByText("Asha Devi")).toBeTruthy();
  // The time is exact to the second.
  expect(within(table).getAllByText(/:07$/).length).toBeGreaterThan(0);
});

const UPLOAD_KEY = "tracex.admin.unfinishedUploads";
const OLD_BATCH = "33333333-3333-4333-8333-333333333333";

test("a reload keeps the stored unfinished upload IDs: after sign-in the old batch is tracked again", async () => {
  // A reload signs the person out (tokens are in memory only), so the first render is signed out.
  window.sessionStorage.setItem(UPLOAD_KEY, JSON.stringify([OLD_BATCH]));
  const api = setup(
    () => json(200, person("ADMIN")),
    (url) => {
      if (url.endsWith(`/uploads/${OLD_BATCH}`)) {
        return json(200, {
          batch_id: OLD_BATCH,
          file_name: "old.pdf",
          file_sha256: "a".repeat(64),
          byte_count: 10,
          status: "WAITING",
          created_at: "2026-03-12T14:05:00Z",
        });
      }
      if (url.includes("/uploads")) return json(200, { items: [], next_cursor: null });
      return undefined;
    },
  );
  await signIn(api);
  expect(window.sessionStorage.getItem(UPLOAD_KEY)).toBe(JSON.stringify([OLD_BATCH]));
  await screen.findByRole("navigation", { name: /Main sections/i });
  fireEvent.click(screen.getByRole("button", { name: "Upload" }));
  expect(await screen.findByText("old.pdf")).toBeTruthy();
});

test("sign out clears the stored unfinished upload IDs", async () => {
  const api = setup(() => json(200, person("ADMIN")));
  await signIn(api);
  await screen.findByRole("navigation", { name: /Main sections/i });
  window.sessionStorage.setItem(UPLOAD_KEY, JSON.stringify([OLD_BATCH]));
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await waitFor(() =>
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Sign in"),
  );
  expect(window.sessionStorage.getItem(UPLOAD_KEY)).toBeNull();
});

test("a session the server ends clears the stored unfinished upload IDs", async () => {
  window.sessionStorage.setItem(UPLOAD_KEY, JSON.stringify([OLD_BATCH]));
  await signIn(setup(() => json(401, { code: "UNAUTHENTICATED" })));
  expect(await screen.findByText("Your session has ended. Please sign in again.")).toBeTruthy();
  expect(window.sessionStorage.getItem(UPLOAD_KEY)).toBeNull();
});

// ---------------------------------------------------------------- setup code and the session (G8b review)

const CHANGE_ID = "40000000-0000-4000-8000-000000000005";
const LATE_CODE = "K7QM-2XPD-9TVA-HC4R-ZJ8N-6B";
const newUserChange = {
  change_id: CHANGE_ID,
  kind: "USER_CREATE",
  state: "PENDING",
  subject: null,
  old_value: null,
  new_value: {
    username: "sunil",
    display_name: "Sunil Rao",
    role: "SUPERVISOR",
    district_id: DISTRICT,
  },
  proposer: {
    user_id: "60000000-0000-4000-8000-000000000006",
    display_name: "Hari",
    role: "ADMIN",
  },
  change_hash: "a".repeat(64),
  proposed_at: "2026-03-12T14:05:00Z",
};

/** A senior officer whose approve answer waits until the test lets it go. */
function lateApproval() {
  let answer: (response: Response) => void = () => {};
  const api = setup(
    () => json(200, person("SENIOR")),
    (url) => {
      if (url.endsWith(`/pending-changes/${CHANGE_ID}/approve`))
        return new Promise<Response>((resolve) => {
          answer = resolve;
        });
      if (url.includes("/pending-changes"))
        return json(200, { items: [newUserChange], next_cursor: null, total: 1 });
      return undefined;
    },
  );
  const release = () =>
    act(async () =>
      answer(
        json(200, {
          ...newUserChange,
          state: "APPROVED",
          setup: { code: LATE_CODE, expires_at: "2099-01-01T00:00:00Z" },
        }),
      ),
    );
  return { api, release };
}

async function approveAndGoBack() {
  fireEvent.click(await screen.findByRole("button", { name: "Approvals" }));
  fireEvent.click(await screen.findByRole("button", { name: /Changes/ }));
  const cell = (await screen.findAllByText("Add user Sunil Rao"))[0] as HTMLElement;
  fireEvent.click(within(cell.closest("tr") as HTMLElement).getByRole("button", { name: /^Open/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Approve this change" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, approve" }));
  fireEvent.click(screen.getByRole("button", { name: "Back to the list" }));
}

async function signOutAndBackIn(api: ReturnType<typeof setup>) {
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await waitFor(() =>
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Sign in"),
  );
  cleanup();
  await signIn(api);
  await screen.findByRole("navigation", { name: /Main sections/i });
}

test("a setup code that is on screen is gone after sign-out and a new sign-in", async () => {
  const { api, release } = lateApproval();
  await signIn(api);
  await approveAndGoBack();
  await release();
  expect(await screen.findByText(LATE_CODE)).toBeTruthy();
  await signOutAndBackIn(api);
  fireEvent.click(await screen.findByRole("button", { name: "Approvals" }));
  await screen.findByRole("button", { name: /Changes/ });
  expect(document.body.textContent).not.toContain("K7QM");
  expect(document.body.textContent).not.toContain("Sunil Rao");
});

test("an approval that answers after sign-out is dropped and never reaches the next person", async () => {
  const { api, release } = lateApproval();
  await signIn(api);
  await approveAndGoBack();
  await signOutAndBackIn(api);
  await release();
  fireEvent.click(await screen.findByRole("button", { name: "Approvals" }));
  await screen.findByRole("button", { name: /Changes/ });
  expect(document.body.textContent).not.toContain("K7QM");
  expect(screen.queryByRole("button", { name: "I have sent the code" })).toBeNull();
  expect(screen.queryByRole("button", { name: "I have read this" })).toBeNull();
});

test("a session that ends by itself also clears a held setup code", async () => {
  const { api, release } = lateApproval();
  await signIn(api);
  await approveAndGoBack();
  await release();
  expect(await screen.findByText(LATE_CODE)).toBeTruthy();
  await act(async () => api.session.endLocally(api.session.lease()));
  expect(document.body.textContent).not.toContain("K7QM");
  expect(setupHandoffFor(api).list()).toEqual([]);
});

test("a code that arrived while the officer was on another page is cleared at sign-out", async () => {
  const { api, release } = lateApproval();
  await signIn(api);
  await approveAndGoBack();
  fireEvent.click(screen.getByRole("button", { name: "Audit log" }));
  await release();
  expect(setupHandoffFor(api).list()).toHaveLength(1);
  await signOutAndBackIn(api);
  expect(setupHandoffFor(api).list()).toEqual([]);
  fireEvent.click(await screen.findByRole("button", { name: "Approvals" }));
  await screen.findByRole("button", { name: /Changes/ });
  expect(document.body.textContent).not.toContain("K7QM");
});
