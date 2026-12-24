import { format, tShared, type Language, type SharedMessageKey } from "../i18n";
import type { CheckLine } from "./explanation";

/** How the two values of one row stand to each other. Left out when the engine made no statement. */
export type CompareOutcome = "differs" | "agrees";

/** One fact of the two records, in the order the records are shown. */
export interface CompareRow {
  id: string;
  label: string;
  values: [string, string];
  outcome?: CompareOutcome;
}

interface EvidenceItem {
  template_key: string;
  params: unknown;
}

/** The parts of a stored explanation that the comparison reads. */
export interface ComparableExplanation {
  records: readonly { entity_id: string }[];
  support: readonly { items: readonly EvidenceItem[] }[];
  against: readonly EvidenceItem[];
  checks?:
    | readonly {
        check: string;
        outcome: string;
        sides: readonly { record: number; values: readonly string[] }[];
      }[]
    | undefined;
}

export interface CompareWords {
  lang: Language;
  /** Names arrive in lower case from matching. */
  name: (value: string) => string;
  date: (value: string) => string;
}

/** The evidence that names a value for each record. Anything else stays a sentence below the comparison. */
const PAIRED: Record<
  string,
  { id: string; label: SharedMessageKey; a: string; b: string; kind: "name" | "date" | "years" }
> = {
  per_dob_conflict: { id: "dob", label: "compare.dob", a: "dob_a", b: "dob_b", kind: "date" },
  per_dob_mismatch: { id: "dob", label: "compare.dob", a: "dob_a", b: "dob_b", kind: "date" },
  per_dob_match: { id: "dob", label: "compare.dob", a: "dob", b: "dob", kind: "date" },
  per_age_conflict: { id: "age", label: "compare.age", a: "age_a", b: "age_b", kind: "years" },
  per_age_close: { id: "age", label: "compare.age", a: "age_a", b: "age_b", kind: "years" },
  per_relative_conflict: {
    id: "relative",
    label: "compare.relative",
    a: "rel_a",
    b: "rel_b",
    kind: "name",
  },
  per_relative_name: {
    id: "relative",
    label: "compare.relative",
    a: "rel_a",
    b: "rel_b",
    kind: "name",
  },
};

const kindOf = (templateKey: string) => templateKey.slice(templateKey.lastIndexOf(".") + 1);

/**
 * The facts that the explanation gives for both records, side by side. `order` is the entity ids as they are
 * shown: the explanation has its own order (engine-matching section 7), and a swapped column would put one
 * person's date of birth under the other person's case. Without a sure match of both ids there are no rows.
 */
export function compareRows(
  explanation: ComparableExplanation,
  order: readonly string[],
  words: CompareWords,
): CompareRow[] {
  const ids = explanation.records.map((record) => record.entity_id);
  if (ids.length !== 2 || order.length !== 2 || ids[0] === ids[1]) return [];
  const swapped = ids[0] === order[1] && ids[1] === order[0];
  if (!swapped && !(ids[0] === order[0] && ids[1] === order[1])) return [];
  const inOrder = (a: string, b: string): [string, string] => (swapped ? [b, a] : [a, b]);

  const rows = new Map<string, CompareRow>();
  const add = (item: EvidenceItem, outcome: CompareOutcome) => {
    const spec = PAIRED[kindOf(item.template_key)];
    if (!spec || typeof item.params !== "object" || item.params === null) return;
    const params = item.params as Record<string, unknown>;
    const [a, b] = [params[spec.a], params[spec.b]];
    if (a == null || b == null) return;
    const text = (value: unknown) =>
      spec.kind === "date"
        ? words.date(String(value))
        : spec.kind === "name"
          ? words.name(String(value))
          : format(tShared("compare.years", words.lang), { n: String(value) });
    // The first statement wins, and `against` is read first: a conflict is never hidden by a softer match.
    if (rows.has(spec.id)) return;
    rows.set(spec.id, {
      id: spec.id,
      label: tShared(spec.label, words.lang),
      values: inOrder(text(a), text(b)),
      outcome,
    });
  };
  for (const item of explanation.against) add(item, "differs");

  const owners = explanation.checks?.find((check) => check.check === "OWNER_NAMES");
  if (owners) {
    const side = (record: number) =>
      (owners.sides.find((s) => s.record === record)?.values ?? []).map(words.name).join(", ");
    const [a, b] = [side(0), side(1)];
    if (a && b) {
      const row: CompareRow = {
        id: "owners",
        label: tShared("compare.owners", words.lang),
        values: inOrder(a, b),
      };
      if (owners.outcome === "DIFFER") row.outcome = "differs";
      if (owners.outcome === "AGREE") row.outcome = "agrees";
      rows.set("owners", row);
    }
  }
  for (const tier of explanation.support) for (const item of tier.items) add(item, "agrees");

  const all = [...rows.values()];
  return [
    ...all.filter((row) => row.outcome === "differs"),
    ...all.filter((row) => row.outcome !== "differs"),
  ];
}

/** Which evidence says the same thing as a check that found a difference. */
const SAME_FINDING: Record<string, string[]> = {
  "match.check.dob.found": ["per_dob_conflict", "per_dob_mismatch"],
  "match.check.age.found": ["per_age_conflict"],
  "match.check.gender.found": ["per_gender_conflict"],
  "match.check.relative_name.found": ["per_relative_conflict"],
  "match.check.bank.found": ["acct_bank_conflict"],
};

/** True when the "Why it may be wrong" list already says what this check found, so the page says it once. */
export function saidAlready(checkKey: string, against: readonly EvidenceItem[]): boolean {
  const kinds = SAME_FINDING[checkKey];
  return kinds !== undefined && against.some((item) => kinds.includes(kindOf(item.template_key)));
}

/** The checks to read before deciding; the rest are routine and go under "More detail". */
export const openChecks = (checks: readonly CheckLine[]): CheckLine[] =>
  checks.filter((check) => check.tone !== "clear" && !check.repeated);
