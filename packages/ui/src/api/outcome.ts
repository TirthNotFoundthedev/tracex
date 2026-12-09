/**
 * Why a 409 refused a write, in the words a person needs. Every one of these means nothing was applied.
 * - `stale`: what the person was looking at changed. Reload, look again, decide again.
 * - `alreadyDone`: the action was already taken (by this person in another tab, or by someone else).
 * - `other`: a rule of that screen (cooldown, pending request, last approver); the screen reads `code`.
 * `BUSY` and `RUN_IN_PROGRESS` are never conflicts: they have their own result kinds.
 */
type ConflictReason = "stale" | "alreadyDone" | "other";

const STALE = new Set(["STATE_MISMATCH", "CHANGE_HASH_STALE", "OLD_VALUE_CHANGED"]);
const ALREADY_DONE = new Set(["NOT_PENDING"]);

export function conflictReason(code: string | undefined): ConflictReason {
  if (code !== undefined && STALE.has(code)) return "stale";
  if (code !== undefined && ALREADY_DONE.has(code)) return "alreadyDone";
  return "other";
}
