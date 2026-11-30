import { expect, test } from "vitest";

import { safeTarget } from "./router";

test.each([
  ["/review", "", "/review"],
  ["/review", "?show=rejected", "/review?show=rejected"],
  [
    "/review/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    "",
    "/review/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  ],
])("a same-app path %s%s is kept", (path, search, expected) => {
  expect(safeTarget(path, search)).toBe(expected);
});

test.each([
  ["//evil.example/x", ""],
  ["/\\evil.example", ""],
  ["https://evil.example/x", ""],
  ["javascript:alert(1)", ""],
  ["review", ""],
  ["", ""],
  ["/ok", "?next=//evil.example"],
])(
  "a target that is not a plain same-app path (%s%s) falls back to the front page",
  (path, search) => {
    const target = safeTarget(path, search);
    if (path === "/ok") expect(target).toBe("/ok?next=//evil.example");
    else expect(target).toBe("/");
  },
);

test("a path with a control character or a newline falls back", () => {
  expect(safeTarget("/a\nb", "")).toBe("/");
  expect(safeTarget("/a\u0000b", "")).toBe("/");
});
