import {
  createSession as createSharedSession,
  type FetchLike,
  type Session as SharedSession,
  type SessionState as SharedSessionState,
  type SetupResult,
  type SignInResult as SharedSignInResult,
} from "@tracex/ui";

import type { components } from "./schema";

export type User = components["schemas"]["User"];
export type Session = SharedSession<User>;
export type SessionState = SharedSessionState<User>;
export type SignInResult = SharedSignInResult<User>;
export type { SetupResult };

export interface SessionOptions {
  baseUrl: string;
  fetch?: FetchLike;
  now?: () => number;
}

/** Sign-in generations, refresh, expiry and the acting-user header are shared in @tracex/ui. */
export function createSession(options: SessionOptions): Session {
  return createSharedSession<User>(options);
}
