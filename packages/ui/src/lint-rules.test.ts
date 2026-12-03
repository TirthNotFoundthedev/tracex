import path from "node:path";
import { ESLint } from "eslint";
import { describe, expect, test } from "vitest";

const root = path.resolve(process.cwd(), "../..");

async function lint(code: string, filePath: string) {
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: path.join(root, "eslint.config.js"),
  });
  const results = await eslint.lintText(code, { filePath });
  const targetRules = new Set([
    "no-restricted-globals",
    "no-restricted-properties",
    "no-restricted-syntax",
    "tracex/no-hard-coded-ui-text",
    "tracex/no-suggested-state-comparison",
    "tracex/table-row-name",
  ]);
  return results.flatMap((result) =>
    result.messages.filter((message) => message.ruleId && targetRules.has(message.ruleId)),
  );
}

describe("round 1 lint guardrails", () => {
  test("browser storage is flagged except in test files", async () => {
    expect(await lint("localStorage.setItem('x', 'y');", "apps/officer/src/x.tsx")).not.toEqual([]);
    expect(await lint("const key = 'value';", "apps/officer/src/x.tsx")).toEqual([]);
    expect(await lint("localStorage.setItem('x', 'y');", "apps/officer/src/x.test.tsx")).toEqual(
      [],
    );
  });

  test("console leak methods are flagged", async () => {
    expect(await lint("console.log('token');", "apps/admin/src/x.ts")).not.toEqual([]);
    expect(await lint("console.error('failed');", "apps/admin/src/x.ts")).toEqual([]);
  });

  test("hard-coded JSX words and accessible string values are flagged", async () => {
    expect(await lint("const x = () => <p>accused</p>;", "apps/officer/src/x.tsx")).not.toEqual([]);
    expect(
      await lint('const x = () => <button aria-label="Open">·</button>;', "apps/admin/src/x.tsx"),
    ).not.toEqual([]);
    expect(await lint("const x = () => <p>{label}</p>;", "apps/officer/src/x.tsx")).toEqual([]);
    expect(
      await lint("const x = () => <button aria-label={label}>·</button>;", "apps/admin/src/x.tsx"),
    ).toEqual([]);
  });

  test("raw hex colours are flagged outside the token file", async () => {
    expect(await lint("const colour = '#fff';", "apps/admin/src/x.ts")).not.toEqual([]);
    expect(await lint("const colour = 'paper';", "apps/admin/src/x.ts")).toEqual([]);
    expect(await lint("const colour = '#fff';", "packages/ui/src/tokens.ts")).toEqual([]);
  });

  test("TraceX Table onOpenRow requires rowName", async () => {
    const bad =
      'import { Table } from "@tracex/ui"; const x = () => <Table onOpenRow={() => {}} />;';
    const good =
      'import { Table } from "@tracex/ui"; const x = () => <Table onOpenRow={() => {}} rowName={() => "Asha"} />;';
    expect(await lint(bad, "apps/admin/src/x.tsx")).not.toEqual([]);
    expect(await lint(good, "apps/admin/src/x.tsx")).toEqual([]);
  });

  test("link state is not used for strength comparisons", async () => {
    expect(
      await lint('const x = link.state === "SUGGESTED";', "apps/officer/src/x.ts"),
    ).not.toEqual([]);
    expect(await lint('const x = link.band === "HIGH";', "apps/officer/src/x.ts")).toEqual([]);
  });
});
