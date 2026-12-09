import { buildUrl, type FetchLike, type HttpResult, send } from "./http";

/** The part of the API `User` the session needs. */
export interface SessionUserBase {
  user_id: string;
}

/** The contract `TokenPair`, as far as the session reads it. */
interface TokenPair<U> {
  access_token: string;
  refresh_token: string;
  /** Seconds left of the 8 hour absolute lifetime. */
  refresh_expires_in: number;
  user: U;
}

type FailedHttp = Exclude<HttpResult<never>, { kind: "ok" | "unauthorized" }>;

export type SignInResult<U> = { kind: "ok"; data: U } | { kind: "badCredentials" } | FailedHttp;
/** Every 401 from POST /auth/setup is one result: the screen must not say which part was wrong. */
export type SetupResult = { kind: "ok"; data: undefined } | { kind: "badCredentials" } | FailedHttp;

export type RefreshOutcome =
  | { kind: "refreshed"; token: string }
  /** The sign-in this request belonged to is over (signed out, expired, or replaced by a new sign-in). */
  | { kind: "signedOut" }
  | { kind: "unavailable"; result: FailedHttp };

export interface SessionState<U> {
  user: U;
  /** When the refresh token dies for good (8 hour absolute lifetime), in ms since epoch. */
  endsAt: number;
}

/**
 * What a request holds while it is in flight: the sign-in it started under (`generation`), and the token and
 * user it was built for. A response, a retry or a refresh that arrives under another generation is dropped.
 */
export interface Lease {
  readonly generation: number;
  readonly token: string | undefined;
  readonly userId: string | undefined;
}

export interface SessionOptions {
  baseUrl: string;
  fetch?: FetchLike;
  now?: () => number;
}

export interface Session<U extends SessionUserBase> {
  signIn(username: string, password: string): Promise<SignInResult<U>>;
  /**
   * First password with a setup code (POST /auth/setup). Public: no token is sent, no session starts, and the
   * code and the password are used for this one request only. Nothing is stored.
   */
  setupPassword(username: string, setupCode: string, newPassword: string): Promise<SetupResult>;
  signOut(): Promise<void>;
  /** Current access token, or undefined when signed out. Requests take it through `lease()`. */
  accessToken(): string | undefined;
  /** Binds a new request to the current sign-in. */
  lease(): Lease;
  /** True while the sign-in the lease was taken under is still the current one. */
  isCurrent(lease: Lease): boolean;
  /**
   * Called after a 401 made with `failedToken`. Refreshes only inside the lease's own sign-in: a lease from an
   * earlier sign-in gets `signedOut`, and its refresh result is never published.
   */
  refreshAfter(lease: Lease, failedToken: string | undefined): Promise<RefreshOutcome>;
  /** Drops the tokens at once (the server already refused them). Does nothing for a lease from an earlier sign-in. */
  endLocally(lease: Lease): void;
  state(): SessionState<U> | undefined;
  subscribe(listener: (state: SessionState<U> | undefined) => void): () => void;
}

const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * Tokens live in memory only. The contract returns the refresh token in the response body (no cookie), so a
 * page reload signs the person out; nothing is written to storage.
 *
 * Every sign-in, sign-out and expiry starts a new generation. Rotating the tokens inside one sign-in keeps its
 * generation. The session also ends itself when `endsAt` passes, even if the tab was idle.
 */
export function createSession<U extends SessionUserBase>(options: SessionOptions): Session<U> {
  const fetchImpl: FetchLike = options.fetch ?? ((...args) => fetch(...args));
  const now = options.now ?? Date.now;
  const listeners = new Set<(state: SessionState<U> | undefined) => void>();
  let tokens: { access: string; refresh: string } | undefined;
  let current: SessionState<U> | undefined;
  let generation = 0;
  let inFlight: { generation: number; promise: Promise<RefreshOutcome> } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function publish(): void {
    for (const listener of listeners) listener(current);
  }

  function stopTimer(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }

  function startTimer(): void {
    stopTimer();
    if (!current) return;
    const wait = Math.max(0, current.endsAt - now());
    timer = setTimeout(expireIfDue, Math.min(wait, MAX_TIMER_MS));
  }

  function expireIfDue(): void {
    if (current && now() >= current.endsAt) clear();
    else startTimer();
  }

  function adopt(pair: TokenPair<U>, newSignIn: boolean): void {
    if (newSignIn) generation += 1;
    tokens = { access: pair.access_token, refresh: pair.refresh_token };
    current = { user: pair.user, endsAt: now() + pair.refresh_expires_in * 1000 };
    startTimer();
    publish();
  }

  function clear(): void {
    generation += 1;
    inFlight = undefined;
    tokens = undefined;
    current = undefined;
    stopTimer();
    publish();
  }

  async function rotate(startedUnder: number): Promise<RefreshOutcome> {
    const refreshToken = tokens?.refresh;
    if (!refreshToken) return { kind: "signedOut" };
    const result = await send<TokenPair<U>>(fetchImpl, {
      method: "POST",
      url: buildUrl(options.baseUrl, "/auth/refresh"),
      body: { refresh_token: refreshToken },
    });
    // Signed out or signed in again while this refresh was in flight: its answer belongs to nobody now.
    if (startedUnder !== generation) return { kind: "signedOut" };
    if (result.kind === "ok") {
      adopt(result.data, false);
      return { kind: "refreshed", token: result.data.access_token };
    }
    // Only a 401 (the server refused this refresh token) ends the session. Every other answer says nothing
    // about the token, so the session stays and the screen shows the matching message.
    if (result.kind !== "unauthorized") return { kind: "unavailable", result };
    clear();
    return { kind: "signedOut" };
  }

  // A backgrounded tab may not run its timer on time: check again when the tab comes back.
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") expireIfDue();
    });
  }

  return {
    async signIn(username, password) {
      const result = await send<TokenPair<U>>(fetchImpl, {
        method: "POST",
        url: buildUrl(options.baseUrl, "/auth/login"),
        body: { username, password },
      });
      if (result.kind === "ok") {
        adopt(result.data, true);
        return { kind: "ok", data: result.data.user };
      }
      if (result.kind === "unauthorized") return { kind: "badCredentials" };
      return result;
    },

    async setupPassword(username, setupCode, newPassword) {
      const result = await send<undefined>(fetchImpl, {
        method: "POST",
        url: buildUrl(options.baseUrl, "/auth/setup"),
        body: { username, setup_code: setupCode, new_password: newPassword },
      });
      if (result.kind === "unauthorized") return { kind: "badCredentials" };
      return result;
    },

    async signOut() {
      const token = tokens?.access;
      const refreshToken = tokens?.refresh;
      const userId = current?.user.user_id;
      clear();
      if (token && refreshToken) {
        await send<undefined>(fetchImpl, {
          method: "POST",
          url: buildUrl(options.baseUrl, "/auth/logout"),
          accessToken: token,
          actingUser: userId,
          body: { refresh_token: refreshToken },
        });
      }
    },

    accessToken: () => tokens?.access,
    lease: () => ({ generation, token: tokens?.access, userId: current?.user.user_id }),
    isCurrent: (lease) => lease.generation === generation,
    state: () => current,

    async refreshAfter(lease, failedToken) {
      if (lease.generation !== generation || !tokens) return { kind: "signedOut" };
      // Another request of this same sign-in already rotated the tokens: use the new one.
      if (tokens.access !== failedToken) return { kind: "refreshed", token: tokens.access };
      if (inFlight?.generation !== generation) {
        const startedUnder = generation;
        const promise: Promise<RefreshOutcome> = rotate(startedUnder).finally(() => {
          if (inFlight?.promise === promise) inFlight = undefined;
        });
        inFlight = { generation: startedUnder, promise };
      }
      return inFlight.promise;
    },

    endLocally(lease) {
      if (lease.generation === generation && current) clear();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
