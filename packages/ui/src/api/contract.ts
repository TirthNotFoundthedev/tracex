/** Contract strings shared by both apps. */

/** Request header on every authenticated request: the id of the signed-in user the request was built for. */
export const ACTING_USER_HEADER = "X-Acting-User";

/** 409 error code: the token's owner is not the user in `X-Acting-User` (another tab signed in as someone else). */
export const ERROR_ACTOR_MISMATCH = "ACTOR_MISMATCH";
