import { describe, expect, test } from "vitest";

import { send, type FetchLike } from "./http";
import { conflictReason } from "./outcome";

const answer =
  (status: number, body?: string, headers: Record<string, string> = {}): FetchLike =>
  () =>
    Promise.resolve(new Response(body ?? null, { status, headers }));
const lost: FetchLike = () => Promise.reject(new TypeError("Failed to fetch"));

const write = (fetchImpl: FetchLike) =>
  send(fetchImpl, { method: "POST", url: "/links/L/confirm", accessToken: "t", write: true });
const read = (fetchImpl: FetchLike) =>
  send(fetchImpl, { method: "GET", url: "/links/L", accessToken: "t" });

describe("a write whose answer was lost is outcomeUnknown", () => {
  test("no answer at all", async () => {
    expect((await write(lost)).kind).toBe("outcomeUnknown");
    expect((await read(lost)).kind).toBe("networkError");
  });

  test("a success whose body cannot be read", async () => {
    expect((await write(answer(200, "not json"))).kind).toBe("outcomeUnknown");
    expect((await read(answer(200, "not json"))).kind).toBe("serverError");
  });

  test("500, 502 and 504 after the write may have committed", async () => {
    for (const status of [500, 502, 504]) {
      expect((await write(answer(status))).kind).toBe("outcomeUnknown");
      expect((await read(answer(status))).kind).toBe("serverError");
    }
  });

  test("answers that guarantee nothing was written stay as they were", async () => {
    expect((await write(answer(503))).kind).toBe("safetyPause");
    expect((await write(answer(404))).kind).toBe("notFound");
    expect((await write(answer(429))).kind).toBe("tooManyAttempts");
    const invalid = await write(
      answer(422, JSON.stringify({ code: "VALIDATION_FAILED", field_errors: [] })),
    );
    expect(invalid.kind).toBe("invalid");
  });
});

describe("409 answers are told apart", () => {
  const conflict = (code: string, headers: Record<string, string> = {}) =>
    write(answer(409, JSON.stringify({ code, message_key: "x" }), headers));

  test("BUSY is retryable and keeps the Retry-After delay", async () => {
    expect(await conflict("BUSY", { "Retry-After": "7" })).toEqual({
      kind: "busy",
      retryAfterSeconds: 7,
    });
    expect(await conflict("BUSY")).toEqual({ kind: "busy" });
    expect(await conflict("BUSY", { "Retry-After": "soon" })).toEqual({ kind: "busy" });
  });

  test("a stale state, an action already taken and any other rule are three reasons", async () => {
    expect(conflictReason("STATE_MISMATCH")).toBe("stale");
    expect(conflictReason("CHANGE_HASH_STALE")).toBe("stale");
    expect(conflictReason("OLD_VALUE_CHANGED")).toBe("stale");
    expect(conflictReason("INVALID_TRANSITION")).toBe("alreadyDone");
    expect(conflictReason("NOT_PENDING")).toBe("alreadyDone");
    expect(conflictReason("REQUEST_COOLDOWN")).toBe("other");
    expect(conflictReason(undefined)).toBe("other");
    expect(await conflict("STATE_MISMATCH")).toEqual({ kind: "conflict", code: "STATE_MISMATCH" });
  });
});
