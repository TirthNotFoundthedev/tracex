/**
 * Plain strings the API contract defines and both apps send or read. They come from open PR #138 (not yet in the
 * generated `schema.d.ts`), so they live here as constants, one place, instead of being typed out in each app.
 */

/** Request header on every authenticated request: the id of the signed-in user the request was built for. */
export const ACTING_USER_HEADER = "X-Acting-User";

/** 409 error code: the token's owner is not the user in `X-Acting-User` (another tab signed in as someone else). */
export const ERROR_ACTOR_MISMATCH = "ACTOR_MISMATCH";
