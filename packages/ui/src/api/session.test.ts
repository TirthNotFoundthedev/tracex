import { afterEach, describe, expect, test, vi } from "vitest";

import { callWithSession } from "./call";
import { ACTING_USER_HEADER } from "./contract";
import { send, type FetchLike } from "./http";
import { createSession } from "./session";

interface User {
  user_id: string;
}

const pair = (name: string, extra: { expires?: number; access?: string } = {}) => ({
  access_token: extra.access ?? `access-${name}`,
  refresh_token: `refresh-${name}`,
  token_type: "Bearer",
  expires_in: 900,
  refresh_expires_in: extra.expires ?? 28_800,
  user: { user_id: name },
});

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

type Call = { url: string; init: RequestInit; reply: (response: Response) => void };

/** A fetch whose every call waits until the test answers it. */
function manualFetch() {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = (input, init) =>
    new Promise<Response>((resolve) => {
      calls.push({ url: String(input), init: init ?? {}, reply: resolve });
    });
  const to = (path: string) => calls.filter((c) => c.url.endsWith(path));
  return { calls, fetchImpl, to };
}

const headerOf = (call: Call, name: string) => (call.init.headers as Record<string, string>)[name];

async function signIn(
  session: ReturnType<typeof createSession<User>>,
  m: ReturnType<typeof manualFetch>,
  name: string,
) {
  const done = session.signIn(name, "pw");
  m.to("/auth/login")
    .at(-1)
    ?.reply(json(200, pair(name)));
  await done;
}

afterEach(() => vi.useRealTimers());

describe("a request stays inside the sign-in that started it", () => {
  test("a 401 after another person signed in is not retried under the new sign-in", async () => {
    const m = manualFetch();
    const session = createSession<User>({ baseUrl: "", fetch: m.fetchImpl });
    await signIn(session, m, "alice");

    const decision = callWithSession(session, (auth) =>
      send<{ done: true }>(m.fetchImpl, {
        method: "POST",
        url: "/links/L/confirm",
        accessToken: auth.accessToken,
        actingUser: auth.actingUser,
      }),
    );
    expect(m.to("/links/L/confirm")).toHaveLength(1);

    const out = session.signOut();
    m.to("/auth/logout")[0]?.reply(json(204));
    await out;
    await signIn(session, m, "bob");

    m.to("/links/L/confirm")[0]?.reply(json(401, { code: "UNAUTHENTICATED" }));
    const result = await decision;

    expect(result.kind).toBe("sessionExpired");
    // The write was sent once, as alice. It was never sent again with bob's token.
    expect(m.to("/links/L/confirm")).toHaveLength(1);
    expect(m.to("/auth/refresh")).toHaveLength(0);
    expect(session.state()?.user.user_id).toBe("bob");
  });

  test("sign-out sends the refresh token and acting user even if the access token expired", async () => {
    const m = manualFetch();
    const session = createSession<User>({ baseUrl: "", fetch: m.fetchImpl });
    await signIn(session, m, "alice");

    const out = session.signOut();
    const request = m.to("/auth/logout")[0];
    expect(JSON.parse(String(request?.init.body))).toEqual({ refresh_token: "refresh-alice" });
    expect(request?.init.headers).toMatchObject({
      Authorization: "Bearer access-alice",
      "X-Acting-User": "alice",
    });
    expect(session.state()).toBeUndefined();
    request?.reply(json(204));
    await out;
  });

  test("a late refresh does not sign the first person back in after sign-out", async () => {
    const m = manualFetch();
    const session = createSession<User>({ baseUrl: "", fetch: m.fetchImpl });
    await signIn(session, m, "alice");
    const lease = session.lease();

    const refreshing = session.refreshAfter(lease, lease.token);
    const out = session.signOut();
    m.to("/auth/logout")[0]?.reply(json(204));
    await out;

    m.to("/auth/refresh")[0]?.reply(json(200, pair("alice", { access: "late" })));
    expect((await refreshing).kind).toBe("signedOut");
    expect(session.state()).toBeUndefined();
    expect(session.accessToken()).toBeUndefined();
  });

  test("a late refresh refusal does not wipe a newer sign-in", async () => {
    const m = manualFetch();
    const session = createSession<User>({ baseUrl: "", fetch: m.fetchImpl });
    await signIn(session, m, "alice");
    const lease = session.lease();
    const refreshing = session.refreshAfter(lease, lease.token);

    const out = session.signOut();
    m.to("/auth/logout")[0]?.reply(json(204));
    await out;
    await signIn(session, m, "bob");

    m.to("/auth/refresh")[0]?.reply(json(401, { code: "UNAUTHENTICATED" }));
    await refreshing;
    expect(session.state()?.user.user_id).toBe("bob");
    expect(session.accessToken()).toBe("access-bob");
  });

  test("the second person's 401 does not join the first person's refresh", async () => {
    const m = manualFetch();
    const session = createSession<User>({ baseUrl: "", fetch: m.fetchImpl });
    await signIn(session, m, "alice");
    const aliceLease = session.lease();
    void session.refreshAfter(aliceLease, aliceLease.token);

    const out = session.signOut();
    m.to("/auth/logout")[0]?.reply(json(204));
    await out;
    await signIn(session, m, "bob");
    const bobLease = session.lease();
    const bobRefresh = session.refreshAfter(bobLease, bobLease.token);

    expect(m.to("/auth/refresh")).toHaveLength(2);
    expect(JSON.parse(String(m.to("/auth/refresh")[1]?.init.body))).toEqual({
      refresh_token: "refresh-bob",
    });
    m.to("/auth/refresh")[1]?.reply(json(200, pair("bob", { access: "bob-2" })));
    expect(await bobRefresh).toEqual({ kind: "refreshed", token: "bob-2" });
  });

  test("a refresh inside one sign-in is shared and keeps the sign-in", async () => {
    const m = manualFetch();
    const session = createSession<User>({ baseUrl: "", fetch: m.fetchImpl });
    await signIn(session, m, "alice");
    const lease = session.lease();
    const first = session.refreshAfter(lease, lease.token);
    const second = session.refreshAfter(lease, lease.token);
    expect(m.to("/auth/refresh")).toHaveLength(1);
    m.to("/auth/refresh")[0]?.reply(json(200, pair("alice", { access: "rotated" })));
    expect(await first).toEqual({ kind: "refreshed", token: "rotated" });
    expect(await second).toEqual({ kind: "refreshed", token: "rotated" });
    expect(session.isCurrent(lease)).toBe(true);
  });
});

describe("X-Acting-User", () => {
  test("every authenticated request carries the signed-in user id", async () => {
    const m = manualFetch();
    const session = createSession<User>({ baseUrl: "", fetch: m.fetchImpl });
    await signIn(session, m, "alice");
    const pending = callWithSession(session, (auth) =>
      send(m.fetchImpl, { method: "GET", url: "/me", ...authOptions(auth) }),
    );
    const call = m.to("/me")[0];
    expect(headerOf(call as Call, ACTING_USER_HEADER)).toBe("alice");
    expect(headerOf(call as Call, "Authorization")).toBe("Bearer access-alice");
    call?.reply(json(200, {}));
    await pending;
  });

  test("a public request sends no acting user", async () => {
    const m = manualFetch();
    const pending = send(m.fetchImpl, { method: "POST", url: "/auth/login", body: {} });
    expect(headerOf(m.calls[0] as Call, ACTING_USER_HEADER)).toBeUndefined();
    m.calls[0]?.reply(json(401));
    await pending;
  });

  test("409 ACTOR_MISMATCH is 'signed in elsewhere', not a plain conflict", async () => {
    const m = manualFetch();
    const pending = send(m.fetchImpl, { method: "POST", url: "/x", accessToken: "t" });
    m.calls[0]?.reply(json(409, { code: "ACTOR_MISMATCH", message_key: "x" }));
    expect((await pending).kind).toBe("signedInElsewhere");
  });
});

describe("an idle tab ends with its session", () => {
  test("the session clears itself at the 8 hour deadline", async () => {
    vi.useFakeTimers();
    let clock = 1_000_000;
    const m = manualFetch();
    const session = createSession<User>({
      baseUrl: "",
      fetch: m.fetchImpl,
      now: () => clock,
    });
    const seen: (string | undefined)[] = [];
    session.subscribe((state) => seen.push(state?.user.user_id));
    await signIn(session, m, "alice");
    expect(session.state()).toBeDefined();

    clock += 28_800_000;
    vi.advanceTimersByTime(28_800_000);
    expect(session.state()).toBeUndefined();
    expect(seen).toEqual(["alice", undefined]);
  });

  test("a tab that wakes up after the deadline ends the session at once", async () => {
    let clock = 5_000;
    const m = manualFetch();
    const session = createSession<User>({
      baseUrl: "",
      fetch: m.fetchImpl,
      now: () => clock,
    });
    await signIn(session, m, "alice");
    clock += 28_800_001;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(session.state()).toBeUndefined();
  });
});

function authOptions(auth: { accessToken: string | undefined; actingUser: string | undefined }) {
  return {
    ...(auth.accessToken ? { accessToken: auth.accessToken } : {}),
    ...(auth.actingUser ? { actingUser: auth.actingUser } : {}),
  };
}
