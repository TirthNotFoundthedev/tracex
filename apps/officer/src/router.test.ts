import { describe, expect, it } from "vitest";

import { parseRoute } from "./router";

describe("parseRoute", () => {
  it("treats malformed percent escapes as unknown routes", () => {
    expect(parseRoute("/cases/%E0%A4%A", "")).toEqual({ name: "unknown" });
    expect(parseRoute("/items/%", "")).toEqual({ name: "unknown" });
  });
});
