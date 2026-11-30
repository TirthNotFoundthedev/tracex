import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import { StrengthBadge, UiProvider, en, hi, type Language } from "../index";

afterEach(cleanup);

function badge(lang: Language, strength: "strong" | "possible", compact: boolean) {
  return render(
    <UiProvider lang={lang} app="admin">
      <StrengthBadge strength={strength} adminScore={91} {...(compact ? { compact: true } : {})} />
    </UiProvider>,
  ).container;
}

describe("StrengthBadge compact (admin tables, T-010)", () => {
  test("compact is one short line: icon, one short word, the score and a small 3-step bar (section 8 keeps its bar)", () => {
    const c = badge("en", "possible", true);
    const bar = c.querySelector(".tx-strength__bar");
    expect(bar).not.toBeNull();
    expect(bar?.getAttribute("aria-label")).toBe(en["strength.bar2"]);
    expect(bar?.querySelectorAll(".tx-strength__step")).toHaveLength(3);
    expect(bar?.querySelectorAll('.tx-strength__step[data-filled="true"]')).toHaveLength(2);
    expect(c.querySelector(".tx-strength__words")?.textContent).toBe(
      en["graph.edge.possibleShort"],
    );
    expect(c.querySelector(".tx-strength__score")?.textContent).toBe("Score: 91");
    expect(c.querySelector(".tx-strength svg")).not.toBeNull();
    expect(c.querySelector(".tx-strength")?.getAttribute("data-compact")).toBe("true");
  });

  test("strength is still shown by icon, words and border style, not by colour alone", () => {
    const strong = badge("en", "strong", true);
    expect(strong.querySelector(".tx-strength__words")?.textContent).toBe("Strong");
    expect(strong.querySelector(".tx-strength")?.getAttribute("data-strength")).toBe("strong");
    cleanup();
    const possible = badge("en", "possible", true);
    expect(possible.querySelector(".tx-strength")?.getAttribute("data-strength")).toBe("possible");
  });

  test("Hindi uses the Hindi short words", () => {
    const c = badge("hi", "strong", true);
    expect(c.querySelector(".tx-strength__words")?.textContent).toBe(hi["graph.edge.strongShort"]);
  });

  test("without compact nothing changes: long words and the bar stay (officer app and link panel)", () => {
    const c = badge("en", "strong", false);
    expect(c.querySelector(".tx-strength__bar")).not.toBeNull();
    expect(c.querySelector(".tx-strength__words")?.textContent).toBe(en["strength.strong"]);
    expect(c.querySelector(".tx-strength")?.getAttribute("data-compact")).toBeNull();
  });
});
