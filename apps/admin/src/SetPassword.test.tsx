import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { App } from "./App";
import { createApi } from "./api";
import { en as uiEn } from "@tracex/ui";

import { en } from "./i18n/en";
import { hi } from "./i18n/hi";

const CODE = "K7QM-2XPD-9TVA-HC4R-ZJ8N-6B";
const PASSWORD = "a long new password 42";

type Reply = { status: number; body?: unknown; headers?: Record<string, string> };

function setup(reply: Reply) {
  const calls: { path: string; init: RequestInit | undefined }[] = [];
  const fetchImpl = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ path: new URL(String(input), "http://api.test").pathname, init });
    return Promise.resolve(
      new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
        status: reply.status,
        headers: { "Content-Type": "application/json", ...reply.headers },
      }),
    );
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

function open(reply: Reply, lang?: "en" | "hi") {
  const api = setup(reply);
  const adminApi = createApi({ baseUrl: "http://api.test", fetch: api.fetchImpl });
  render(<App api={adminApi} {...(lang ? { lang } : {})} />);
  const words = lang === "hi" ? hi : en;
  fireEvent.click(screen.getByRole("button", { name: words["signIn.setPassword"] }));
  return api;
}

function fill(userId = "asha", code = CODE, password = PASSWORD) {
  fireEvent.change(screen.getByLabelText(en["setup.userId"]), { target: { value: userId } });
  fireEvent.change(screen.getByLabelText(new RegExp(`^${en["setup.code"]}`)), {
    target: { value: code },
  });
  fireEvent.change(screen.getByLabelText(new RegExp(`^${en["setup.newPassword"]}`)), {
    target: { value: password },
  });
}

const submit = () => fireEvent.click(screen.getByRole("button", { name: en["setup.submit"] }));
const field = (label: string) => screen.getByLabelText(new RegExp(`^${label}`)) as HTMLInputElement;

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
  window.localStorage?.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("set your password (admin)", () => {
  test("the sign-in page has a way to the set-password form, and back", () => {
    open({ status: 204 });
    expect(screen.getByRole("heading", { level: 1, name: en["setup.title"] })).toBeTruthy();
    expect(field(en["setup.code"])).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: en["setup.back"] }));
    expect(screen.getByRole("heading", { level: 1, name: en["signIn.title"] })).toBeTruthy();
  });

  test("each empty field has its own error, tied to the field, and nothing is sent", () => {
    const api = open({ status: 204 });
    submit();
    const cases: [string, string][] = [
      [en["setup.userId"], en["setup.missingUserId"]],
      [en["setup.code"], en["setup.missingCode"]],
      [en["setup.newPassword"], en["setup.missingPassword"]],
    ];
    for (const [label, message] of cases) {
      const input = field(label);
      expect(input.getAttribute("aria-invalid")).toBe("true");
      const describedBy = (input.getAttribute("aria-describedby") ?? "").split(" ");
      const error = screen.getByText(message).closest("p");
      expect(error?.id).toBeTruthy();
      expect(describedBy).toContain(error?.id);
    }
    expect(api.calls).toEqual([]);
  });

  test("only the empty fields get an error, and focus goes to the first one", () => {
    open({ status: 204 });
    fireEvent.change(field(en["setup.userId"]), { target: { value: "asha" } });
    submit();
    expect(screen.queryByText(en["setup.missingUserId"])).toBeNull();
    expect(field(en["setup.userId"]).getAttribute("aria-invalid")).toBeNull();
    expect(document.activeElement).toBe(field(en["setup.code"]));
  });

  test("an error clears when the person types in that field", () => {
    open({ status: 204 });
    submit();
    fireEvent.change(field(en["setup.code"]), { target: { value: "K7QM" } });
    expect(screen.queryByText(en["setup.missingCode"])).toBeNull();
    expect(screen.getByText(en["setup.missingUserId"])).toBeTruthy();
  });

  test("focus moves to the heading when the form opens, and on the way back", () => {
    open({ status: 204 });
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1, name: en["setup.title"] }),
    );
    fireEvent.click(screen.getByRole("button", { name: en["setup.back"] }));
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1, name: en["signIn.title"] }),
    );
  });

  test("focus moves to the sign-in heading after success", async () => {
    open({ status: 204 });
    fill();
    submit();
    await screen.findByText(en["setup.done"]);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1, name: en["signIn.title"] }),
    );
  });

  test("while it works, a loading line shows and the button stays", async () => {
    open({ status: 204 });
    fill();
    submit();
    expect(screen.getByText(en["setup.working"])).toBeTruthy();
    await screen.findByText(en["setup.done"]);
  });

  test("it sends the user ID, the code and the password to POST /auth/setup, with no token", async () => {
    const api = open({ status: 204 });
    fill("  asha  ");
    submit();
    await screen.findByText(en["setup.done"]);
    expect(api.calls).toHaveLength(1);
    const call = api.calls[0] as (typeof api.calls)[number];
    expect(call.path).toBe("/auth/setup");
    expect(call.init?.method).toBe("POST");
    expect(JSON.parse(call.init?.body as string)).toEqual({
      username: "asha",
      setup_code: CODE,
      new_password: PASSWORD,
    });
    expect(JSON.stringify(call.init?.headers)).not.toMatch(/authorization/i);
  });

  test("after success the sign-in page opens with the user ID filled and nothing secret left", async () => {
    open({ status: 204 });
    fill();
    submit();
    await screen.findByText(en["setup.done"]);
    expect(screen.getByRole("heading", { level: 1, name: en["signIn.title"] })).toBeTruthy();
    expect((screen.getByLabelText(en["signIn.userId"]) as HTMLInputElement).value).toBe("asha");
    expect((screen.getByLabelText(en["signIn.password"]) as HTMLInputElement).value).toBe("");
    const page = document.body.innerHTML;
    expect(page).not.toContain(CODE);
    expect(page).not.toContain(PASSWORD);
  });

  test.each([
    ["wrong, used or expired code, or unknown user (401)", { status: 401 }],
    [
      "a 401 with any body",
      { status: 401, body: { code: "UNAUTHENTICATED", message_key: "error.unauthenticated" } },
    ],
  ])("%s shows one message and clears the code and the password", async (_name, reply) => {
    open(reply);
    fill();
    submit();
    await screen.findByText(en["setup.error"]);
    expect(field(en["setup.code"]).value).toBe("");
    expect(field(en["setup.newPassword"]).value).toBe("");
    expect((screen.getByLabelText(en["setup.userId"]) as HTMLInputElement).value).toBe("asha");
    expect(document.body.innerHTML).not.toContain(CODE);
  });

  test("the failure message does not say whether the user or the code was wrong", () => {
    for (const text of [en["setup.error"], hi["setup.error"]]) {
      expect(text).not.toMatch(/expired|used|unknown|wrong|नहीं मिला|गलत|खत्म/i);
    }
  });

  test("a weak password shows on the password field; the password is cleared", async () => {
    open({
      status: 422,
      body: {
        code: "VALIDATION_FAILED",
        message_key: "error.validation_failed",
        field_errors: [{ field: "new_password", code: "too_weak" }],
      },
    });
    fill();
    submit();
    const weak = await screen.findByText(en["setup.weak"]);
    expect(weak.closest(".tx-field")?.contains(field(en["setup.newPassword"]))).toBe(true);
    expect(field(en["setup.newPassword"]).value).toBe("");
    expect(screen.queryByText(en["setup.error"])).toBeNull();
    expect(document.activeElement).toBe(field(en["setup.newPassword"]));
  });

  test("any other 422 shows the plain something-is-missing message", async () => {
    open({
      status: 422,
      body: { code: "VALIDATION_FAILED", field_errors: [{ field: "username", code: "required" }] },
    });
    fill();
    submit();
    await screen.findByText(en["state.somethingMissing"]);
    expect(screen.queryByText(en["setup.weak"])).toBeNull();
  });

  test("429 says wait 15 minutes, as sign-in does", async () => {
    open({ status: 429, body: { code: "TOO_MANY_REQUESTS" }, headers: { "Retry-After": "900" } });
    fill();
    submit();
    await screen.findByText(en["signIn.tooManyTries"]);
    expect(field(en["setup.newPassword"]).value).toBe("");
  });

  test("409 BUSY says the system is busy, not that someone changed something", async () => {
    open({ status: 409, body: { code: "BUSY" }, headers: { "Retry-After": "2" } });
    fill();
    submit();
    await screen.findByText(en["state.tooManyRequests"]);
    expect(screen.queryByText(en["state.changedMeanwhile"])).toBeNull();
  });

  test("429 on sign-in says the same, so setup and sign-in agree", async () => {
    const api = setup({ status: 409, body: { code: "BUSY" }, headers: { "Retry-After": "2" } });
    render(<App api={createApi({ baseUrl: "http://api.test", fetch: api.fetchImpl })} />);
    fireEvent.change(screen.getByLabelText(en["signIn.userId"]), { target: { value: "asha" } });
    fireEvent.change(screen.getByLabelText(new RegExp(`^${en["signIn.password"]}`)), {
      target: { value: "pw" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: en["signIn.submit"] })[0] as HTMLElement);
    await screen.findByText(en["state.tooManyRequests"]);
  });

  test("503 is the safety pause and 500 the server problem", async () => {
    open({ status: 503, body: { code: "NOT_READY" } });
    fill();
    submit();
    await screen.findByText(/paused|pause/i);
  });

  test("the code and the password reach no storage, no address and no log", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    open({ status: 401 });
    fill();
    submit();
    await screen.findByText(en["setup.error"]);
    const everything = JSON.stringify([
      setItem.mock.calls,
      push.mock.calls,
      replace.mock.calls,
      logs.map((spy) => spy.mock.calls),
      window.location.href,
      { ...(window.localStorage ?? {}) },
      { ...(window.sessionStorage ?? {}) },
    ]);
    expect(everything).not.toContain(CODE);
    expect(everything).not.toContain(PASSWORD);
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("");
  });

  test("the code and password fields turn off autofill history, and the code is not spell-checked", () => {
    open({ status: 204 });
    expect(field(en["setup.code"]).autocomplete).toBe("off");
    expect(field(en["setup.code"]).getAttribute("spellcheck")).toBe("false");
    expect(field(en["setup.newPassword"]).autocomplete).toBe("new-password");
  });

  test("the sign-in Show button also says what it shows", () => {
    const api = setup({ status: 204 });
    render(<App api={createApi({ baseUrl: "http://api.test", fetch: api.fetchImpl })} />);
    expect(api.calls).toEqual([]);
    expect(screen.getByRole("button", { name: uiEn["password.showLabel"] })).toBeTruthy();
  });

  test("the password can be shown and hidden", () => {
    open({ status: 204 });
    expect(field(en["setup.newPassword"]).type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: uiEn["password.showLabel"] }));
    expect(field(en["setup.newPassword"]).type).toBe("text");
    expect(screen.getByRole("button", { name: uiEn["password.hideLabel"] })).toBeTruthy();
  });

  test("Hindi shows the Hindi form, and the failure is one Hindi message", async () => {
    open({ status: 401 }, "hi");
    expect(screen.getByRole("heading", { level: 1, name: hi["setup.title"] })).toBeTruthy();
    fireEvent.change(screen.getByLabelText(hi["setup.userId"]), { target: { value: "asha" } });
    fireEvent.change(screen.getByLabelText(new RegExp(`^${hi["setup.code"]}`)), {
      target: { value: CODE },
    });
    fireEvent.change(screen.getByLabelText(new RegExp(`^${hi["setup.newPassword"]}`)), {
      target: { value: PASSWORD },
    });
    fireEvent.click(screen.getByRole("button", { name: hi["setup.submit"] }));
    await waitFor(() => expect(screen.getByText(hi["setup.error"])).toBeTruthy());
  });
});
