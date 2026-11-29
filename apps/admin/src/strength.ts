import type { components } from "./api/schema";

type Band = components["schemas"]["Band"];
type LinkState = components["schemas"]["LinkState"];

/**
 * The words for a link. A link that is still waiting for review follows its band, which the API sets from
 * the match settings (Strong from the high band, Possible from the medium band). A waiting link in the
 * high band is still a Strong match; "waiting" is a status shown beside it, never a lower strength (T-009).
 * A link that is already made (confirmed or automatic) shows the made-link wording whatever its band.
 */
export const strengthOf = (state: LinkState, band: Band): "strong" | "possible" =>
  state === "AUTO" || state === "CONFIRMED" ? "strong" : band === "HIGH" ? "strong" : "possible";
