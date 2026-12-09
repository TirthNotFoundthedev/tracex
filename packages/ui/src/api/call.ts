import type { Session, SessionUserBase } from "./session";

export interface Auth {
  /** Bearer token for this attempt, or undefined when signed out. */
  accessToken: string | undefined;
  /** The user the request was built for; the transport sends it as `X-Acting-User`. */
  actingUser: string | undefined;
}

type Unauthorized = { kind: "unauthorized" };

/**
 * Runs one authenticated request under the sign-in that is current now, and keeps it inside that sign-in:
 * - a 401 gets one refresh and one retry, both only within the same sign-in;
 * - if the person signs out, expires, or signs in as someone else meanwhile, the answer is dropped and the
 *   caller gets `sessionExpired`; a write is never sent again under another sign-in;
 * - a second 401 after a good refresh ends the session.
 */
export async function callWithSession<U extends SessionUserBase, R extends { kind: string }>(
  session: Session<U>,
  attempt: (auth: Auth) => Promise<R | Unauthorized>,
): Promise<Exclude<R, Unauthorized> | { kind: "sessionExpired" }> {
  const lease = session.lease();
  let token = lease.token;
  for (let tries = 0; tries < 2; tries++) {
    const result = await attempt({ accessToken: token, actingUser: lease.userId });
    if (!session.isCurrent(lease)) return { kind: "sessionExpired" };
    if (result.kind !== "unauthorized") return result as Exclude<R, Unauthorized>;
    if (tries === 1) break;
    const outcome = await session.refreshAfter(lease, token);
    if (outcome.kind === "signedOut") return { kind: "sessionExpired" };
    if (outcome.kind === "unavailable")
      return outcome.result as unknown as Exclude<R, Unauthorized>;
    token = outcome.token;
  }
  session.endLocally(lease);
  return { kind: "sessionExpired" };
}
