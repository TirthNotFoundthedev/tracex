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

/** The words for one fact value, in `lang`. */
export function factValue(key: string, value: string, lang: Language): string {
  const word = value.trim().toLowerCase();
  if (key === "role") return ROLE[word]?.[lang] ?? value;
  if (key === "gender") return GENDER[word]?.[lang] ?? value;
  if (key === "dob") return formatDate(value, lang);
  if (key === "locality" || key === "district" || key === "relative_name") return titleCase(value);
  return value;
}

/** Facts that are engine detail with no words for an officer: they are not listed. */
export const HIDDEN_FACT_KEYS: ReadonlySet<string> = new Set([
  "relative_relation",
  "shared_wording",
]);
