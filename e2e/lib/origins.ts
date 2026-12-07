/** The two app origins, from one place: Playwright projects and cross-app navigation both use it. */
export const officerOrigin = process.env.E2E_OFFICER_URL ?? "http://localhost:4173";
export const adminOrigin = process.env.E2E_ADMIN_URL ?? "http://localhost:4174";
