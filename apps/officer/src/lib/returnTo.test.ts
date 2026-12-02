import { describe, expect, test } from "vitest";

import { isStartPath, safeReturnPath } from "./returnTo";

describe("safeReturnPath (T-006)", () => {
  test.each([
    ["/cases", "/cases"],
    ["/cases/C-1", "/cases/C-1"],
    ["/items/E-1/also", "/items/E-1/also"],
    ["/links/L-1?from=E-1", "/links/L-1?from=E-1"],
    ["/cases/a%20b", "/cases/a%20b"],
  ])("accepts the path %s inside the app", (raw, expected) => {
    expect(safeReturnPath(raw)).toBe(expected);
  });

  test.each([
    ["//evil.example/cases"],
    ["//evil.example"],
    ["///evil.example"],
    ["/\\evil.example"],
    ["/cases\\..\\x"],
    ["https://evil.example/cases"],
    ["http:evil.example"],
    ["javascript:alert(1)"],
    ["data:text/html,x"],
    ["evil.example/cases"],
    ["cases"],
    [""],
    ["/cases/\n//evil.example"],
    ["/cases/\u0000"],
    ["/.//evil.example"],
    ["/a/..//evil.example"],
    ["/%2e%2e//evil.example"],
    ["/%2E%2E//evil.example"],
    ["/././/evil.example/x?y=1"],
    ["\t//evil.example"],
  ])("refuses %j", (raw) => {
    expect(safeReturnPath(raw)).toBeUndefined();
  });

  test("a fragment is dropped and never reaches the result", () => {
    expect(safeReturnPath("/cases/C-1#//evil.example")).toBe("/cases/C-1");
  });

  test("the start of the app needs no notice", () => {
    expect(isStartPath("/")).toBe(true);
    expect(isStartPath("/cases")).toBe(true);
    expect(isStartPath("/cases/C-1")).toBe(false);
  });
});
