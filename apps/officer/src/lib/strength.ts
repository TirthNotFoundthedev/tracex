import type { components } from "../api/schema";

export function linkStrength(band: components["schemas"]["Band"]): "strong" | "possible" {
  return band === "HIGH" ? "strong" : "possible";
}
