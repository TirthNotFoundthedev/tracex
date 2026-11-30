import { t, type Language } from "./i18n";

/** Area names by id. The header, Users and Approvals each build these from the same jurisdictions answer. */
export interface AreaNames {
  districts: ReadonlyMap<string, string>;
  states: ReadonlyMap<string, string>;
}

export interface AreaInput {
  districtId?: string | null | undefined;
  coverage?:
    | {
        all_states?: boolean | undefined;
        state_ids?: readonly string[] | undefined;
        district_ids?: readonly string[] | undefined;
      }
    | null
    | undefined;
}

/**
 * The one place that turns a person's area into words, so no screen words it its own way (T-018 came from two
 * copies drifting apart): a district name; "All areas" for all-state coverage; the covered names; or "No area"
 * for an administrator. A name that cannot be found reads "unknown area" on every screen, and `known` is false
 * so a page can hold back an action that depends on it (Approve does).
 */
export function areaWords(
  input: AreaInput,
  names: AreaNames,
  lang: Language,
): { text: string; known: boolean } {
  const unknown = t("area.unknown", lang);
  if (input.districtId) {
    const name = names.districts.get(input.districtId);
    return name ? { text: name, known: true } : { text: unknown, known: false };
  }
  const coverage = input.coverage;
  if (coverage) {
    if (coverage.all_states === true) return { text: t("area.all", lang), known: true };
    const found = [
      ...(coverage.state_ids ?? []).map((id) => names.states.get(id)),
      ...(coverage.district_ids ?? []).map((id) => names.districts.get(id)),
    ];
    if (found.length > 0) {
      return {
        text: found.map((name) => name ?? unknown).join(", "),
        known: found.every((name) => name !== undefined),
      };
    }
  }
  return { text: t("area.none", lang), known: true };
}
