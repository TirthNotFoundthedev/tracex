import type { Language } from "../i18n";
import { formatDate } from "./format";
import { titleCase } from "./value";

/**
 * The plain facts of an item arrive as stored words: a person's part in the case ("accused", "आरोपी",
 * "aaropi") and a gender ("male") are codes of the matching engine, not text for a screen. Each is mapped
 * to one word in the language of the screen (T-003). A value this map does not know is shown as it came.
 */
const ROLE: Record<string, { en: string; hi: string }> = {};
const group = (en: string, hi: string, ...spellings: string[]) => {
  for (const spelling of [en.toLowerCase(), ...spellings]) ROLE[spelling] = { en, hi };
};
group("Accused", "आरोपी", "aaropi", "abhiyukt", "आरोपी", "अभियुक्त");
group("Suspect", "संदिग्ध", "sandigdh", "संदिग्ध");
group("Complainant", "शिकायतकर्ता", "shikayatkarta", "शिकायतकर्ता");
group("Witness", "गवाह", "gawah", "गवाह");
group("Victim", "पीड़ित", "पीड़ित");
group("Informant", "मुखबिर", "informer", "मुखबिर");
group("Arrested", "गिरफ़्तार", "गिरफ्तार");

const GENDER: Record<string, { en: string; hi: string }> = {
  male: { en: "Male", hi: "पुरुष" },
  female: { en: "Female", hi: "महिला" },
};

/** A year alone ("1999") is a year, not "1 January 1999"; a year and month show as that month. */
function birthDate(value: string, lang: Language): string {
  if (/^\d{4}$/.test(value)) return value;
  const month = /^(\d{4})-(\d{2})$/.exec(value);
  if (month) {
    const date = new Date(Number(month[1]), Number(month[2]) - 1, 1);
    if (!Number.isNaN(date.getTime()))
      return new Intl.DateTimeFormat(lang === "hi" ? "hi-IN" : "en-IN", {
        month: "long",
        year: "numeric",
      }).format(date);
  }
  return formatDate(value, lang);
}

/** The words for one fact value, in `lang`. */
export function factValue(key: string, value: string, lang: Language): string {
  const word = value.trim().toLowerCase();
  if (key === "role") return ROLE[word]?.[lang] ?? value;
  if (key === "gender") return GENDER[word]?.[lang] ?? value;
  if (key === "dob") return birthDate(value, lang);
  if (key === "locality" || key === "district" || key === "relative_name") return titleCase(value);
  return value;
}

/** Facts that are engine detail with no words for an officer: they are not listed. */
export const HIDDEN_FACT_KEYS: ReadonlySet<string> = new Set([
  "relative_relation",
  "shared_wording",
]);

export interface FactRow {
  /** The i18n key suffix of the label (`item.fact.<label>`). */
  label: string;
  value: string;
}

type Fact = { key: string; value: string };

/**
 * The rows of the facts list. The relation ("son") is kept, joined to the relative's name in one value, and rows
 * with the same label are joined, so two rows never both read "Relative".
 */
export function factRows(
  facts: Fact[],
  lang: Language,
  words: (key: string, params?: Record<string, string>) => string | undefined,
): FactRow[] {
  const relation = facts
    .find((f) => f.key === "relative_relation")
    ?.value.trim()
    .toLowerCase();
  const relationWords = relation ? words(`item.relation.${relation}`) : undefined;
  const rows: FactRow[] = [];
  for (const fact of facts) {
    if (HIDDEN_FACT_KEYS.has(fact.key)) continue;
    const name = factValue(fact.key, fact.value, lang);
    const value =
      fact.key === "relative_name" && relationWords
        ? (words("item.relative.value", { relation: relationWords, name }) ?? name)
        : name;
    const label = fact.key === "relative_name" ? "relative" : fact.key;
    const same = rows.find((row) => row.label === label);
    if (!same) rows.push({ label, value });
    else if (!same.value.split(", ").includes(value)) same.value = `${same.value}, ${value}`;
  }
  return rows;
}
