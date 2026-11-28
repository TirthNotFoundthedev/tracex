import type { components } from "./api/schema";

type Band = components["schemas"]["Band"];

/**
 * The words for a link follow its band, which the API sets from the match settings (Strong from the high
 * band, Possible from the medium band), not its state. A waiting link in the high band is still a Strong
 * match; "waiting" is a status shown beside it, never a lower strength (T-009).
 */
export const strengthOfBand = (band: Band): "strong" | "possible" =>
  band === "HIGH" ? "strong" : "possible";
