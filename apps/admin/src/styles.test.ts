import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const css = readFileSync(`${import.meta.dirname}/app.css`, "utf8");

/** Body of the first rule whose selector text matches `selector`. */
function rule(selector: string, from = 0): string {
  const at = css.indexOf(selector, from);
  expect(at, `rule ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
}

/** Everything from the first phone media query after `anchor`. */
function phone(anchor: string): string {
  const from = css.indexOf(anchor);
  expect(from, `anchor ${anchor}`).toBeGreaterThanOrEqual(0);
  const at = css.indexOf("@media (max-width: 40em)", from);
  expect(at, `phone query after ${anchor}`).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf("\n}\n", at));
}

test("body has no browser margin and uses the token font, colour and background", () => {
  const body = rule("\nbody {");
  expect(body).toMatch(/margin:\s*0/);
  expect(body).toMatch(/font-family:\s*var\(--font-sans\)/);
  expect(body).toMatch(/color:\s*var\(--color-ink\)/);
  expect(body).toMatch(/background:\s*var\(--color-paper\)/);
});

test("the table caption repeats the page title, so it is visually hidden but stays readable", () => {
  const caption = rule(".admin-main .tx-table__caption");
  expect(caption).toMatch(/position:\s*absolute/);
  expect(caption).toMatch(/clip-path:\s*inset\(50%\)/);
});

test("the setup code breaks only at its dashes, never inside a group of four", () => {
  const code = rule(".admin-setup__code {");
  expect(code).not.toMatch(/overflow-wrap:\s*anywhere/);
  expect(code).not.toMatch(/word-break:\s*break-all/);
});

test("long sign-in names in the before and after boxes wrap, so a phone has no sideways scroll", () => {
  expect(rule(".admin-values dd {")).toMatch(/overflow-wrap:\s*anywhere/);
  expect(rule(".admin-values dd {")).toMatch(/min-inline-size:\s*0/);
  expect(rule(".admin-values {")).toMatch(
    /grid-template-columns:\s*max-content minmax\(0,\s*1fr\)/,
  );
  // The before and after boxes put each label and value in a row div, which is the grid cell.
  expect(rule(".admin-compare__side .admin-values {")).toMatch(
    /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/,
  );
  const row = rule(".admin-values__row {");
  expect(row).toMatch(/min-inline-size:\s*0/);
  expect(row).toMatch(/overflow-wrap:\s*anywhere/);
});

test("the three score zones wrap or stack on a phone", () => {
  expect(rule(".admin-zones {")).toMatch(/flex-wrap:\s*wrap/);
  expect(phone(".admin-zones {")).toMatch(/\.admin-zone\b/);
});

test("link actions stack one per row on a phone, in order, full width", () => {
  const block = phone(".admin-actions {");
  expect(block).toMatch(/\.admin-actions\s*\{[^}]*flex-direction:\s*column/);
  expect(block).toMatch(/\.admin-actions \.tx-button\s*\{[^}]*inline-size:\s*100%/);
});

test("the menu collapses on a phone and its button shows only there", () => {
  expect(rule(".admin-menu__toggle {")).toMatch(/display:\s*none/);
  const block = phone(".admin-menu__toggle {");
  expect(block).toMatch(/\.admin-menu__toggle\s*\{[^}]*display:\s*block/);
  expect(block).toMatch(/\.admin-menu\[data-open="false"\] \.tx-sidenav\s*\{[^}]*display:\s*none/);
});

test("case numbers and dates in tables do not break", () => {
  expect(rule(".admin-nowrap {")).toMatch(/white-space:\s*nowrap/);
});

test("the status word and its tag are one inline group with a token gap", () => {
  const block = rule(".admin-status {");
  expect(block).toMatch(/display:\s*inline-flex/);
  expect(block).toMatch(/gap:\s*var\(--space-2\)/);
});

test("the case list wraps between numbers inside a bounded column", () => {
  const block = rule(".admin-case-list {");
  expect(block).toMatch(/max-inline-size:\s*\d+(\.\d+)?rem/);
});

test("the phone header is compact: smaller gaps and button padding in the top bar", () => {
  const block = phone(".admin-menu__toggle {");
  expect(block).toMatch(/\.tx-topbar\s*\{[^}]*gap:/);
  expect(block).toMatch(/\.tx-topbar \.tx-button\s*\{[^}]*padding-inline:/);
});

test("a reason in the review queue wraps and is never cut off (T-010)", () => {
  const reason = rule("\n.admin-reason {");
  expect(reason).toMatch(/max-inline-size:\s*30rem/);
  expect(reason).toMatch(/overflow-wrap:\s*anywhere/);
  expect(css).not.toMatch(/line-clamp|text-overflow/);
});

test("the two records of a queue row share their columns, so the values line up", () => {
  expect(rule(".admin-records__row {")).toMatch(/grid-template-columns:\s*subgrid/);
  expect(rule(".admin-records__value {")).toMatch(/overflow-wrap:\s*anywhere/);
});

test("on a narrow screen the decision stays at the bottom edge and never hides what has focus", () => {
  const from = css.indexOf("@media (max-width: 64em) and (min-height: 40em)");
  expect(from).toBeGreaterThan(-1);
  const block = css.slice(from, css.indexOf("\n}\n", from));
  expect(block).toMatch(/\.admin-link__decide\s*\{[^}]*position:\s*sticky/);
  expect(block).toMatch(/inset-block-end:\s*0/);
  expect(block).toMatch(/scroll-padding-block-end/);
});

test("the sign-in fields and buttons use the full form width at every size (from the #93 review)", () => {
  expect(rule(".admin-signin form {")).toMatch(/align-items:\s*stretch/);
});
