import { conflictReason, type ApiResult } from "@tracex/ui";

import type { AnyMessageKey } from "../i18n";

export type FailureResult = Exclude<ApiResult<unknown>, { kind: "ok" }>;
type FailureKind = FailureResult["kind"];

/**
 * The one place that turns a failed API result into a string key. Screens call `messageKeyFor` and never
 * pick keys by hand. The record is complete on purpose: a new result kind will not compile until it has a
 * key. A 404 is a plain not-found, never access wording (D65). The busy-system and safety-pause texts are
 * the shared strings from packages/ui.
 */
export const failureKeys: Record<FailureKind, AnyMessageKey> = {
  sessionExpired: "state.sessionEnded",
  signedInElsewhere: "error.signedElsewhere",
  busy: "state.tooManyRequests",
  outcomeUnknown: "error.outcomeUnknown",
  notFound: "state.notFound",
  notAllowed: "state.notAllowed",
  tryAgainShortly: "error.runInProgress",
  conflict: "state.changedMeanwhile",
  invalid: "state.somethingMissing",
  tooManyAttempts: "state.tooManyRequests",
  networkError: "state.noConnection",
  safetyPause: "error.safetyPause",
  serverError: "state.serverProblem",
};

export function messageKeyFor(result: FailureResult): AnyMessageKey {
  if (result.kind === "conflict" && result.code === "INVALID_TRANSITION") {
    return "error.noLongerEligible";
  }
  if (result.kind === "conflict" && result.code === "DECISIONS_NOT_DELIVERED") {
    return "error.decisionsNotDelivered";
  }
  if (result.kind === "conflict" && conflictReason(result.code) === "alreadyDone") {
    return "error.alreadyDone";
  }
  return failureKeys[result.kind];
}

/**
 * Failed sign-in or first-password call: one rule for both forms. A 429 is the lockout; a 409 `BUSY` is a plain
 * "busy" (the lock wait ran out, nothing was applied); every other kind follows `messageKeyFor`.
 */
export function authFailureKey(result: FailureResult): AnyMessageKey {
  if (result.kind === "tooManyAttempts") return "signIn.tooManyTries";
  if (result.kind === "conflict" && result.code === "BUSY") return "state.tooManyRequests";
  return messageKeyFor(result);
}
