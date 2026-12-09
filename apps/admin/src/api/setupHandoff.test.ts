import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { createApi } from "./index";
import { SETUP_CODE_HOLD_MS, setupHandoffFor, type HeldSetup } from "./setupHandoff";

const NOW = new Date("2026-12-01T10:00:00Z");
const HOUR = 3_600_000;

const held = (id: string, expiresIn = 10 * HOUR): HeldSetup => ({
  id,
  name: `User ${id}`,
  reissue: false,
  setup: { code: `CODE-${id}`, expires_at: new Date(NOW.getTime() + expiresIn).toISOString() },
});

const store = () => setupHandoffFor(createApi({ baseUrl: "http://api.test" }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

test("two late codes are both kept, and dismissing one leaves the other", () => {
  const s = store();
  s.add(held("a"));
  s.add(held("b"));
  expect(s.list().map((h) => h.id)).toEqual(["a", "b"]);
  s.dismiss("a");
  expect(s.list().map((h) => h.id)).toEqual(["b"]);
});

test("the list keeps the same identity until it changes", () => {
  const s = store();
  s.add(held("a"));
  const first = s.list();
  expect(s.list()).toBe(first);
  s.add(held("b"));
  expect(s.list()).not.toBe(first);
});

test("a code is dropped when its own expires_at passes, and listeners hear it", () => {
  const s = store();
  const heard = vi.fn();
  s.subscribe(heard);
  s.add(held("soon", 2 * HOUR));
  s.add(held("later", 5 * HOUR));
  vi.advanceTimersByTime(2 * HOUR - 1);
  expect(s.list().map((h) => h.id)).toEqual(["soon", "later"]);
  vi.advanceTimersByTime(1);
  expect(s.list().map((h) => h.id)).toEqual(["later"]);
  expect(heard).toHaveBeenCalled();
  vi.advanceTimersByTime(3 * HOUR);
  expect(s.list()).toEqual([]);
});

test("the hard cap is the API's setup code lifetime of 72 hours", () => {
  expect(SETUP_CODE_HOLD_MS).toBe(72 * HOUR);
});

test("a code whose expires_at is far away is still dropped at the hard cap", () => {
  const s = store();
  s.add(held("far", 500 * HOUR));
  vi.advanceTimersByTime(72 * HOUR - 1);
  expect(s.list()).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(s.list()).toEqual([]);
});

test("a past end date (wrong device clock) does not drop the code; the 72 hour cap applies", () => {
  const s = store();
  s.add(held("past", -HOUR));
  vi.advanceTimersByTime(60 * 60_000);
  expect(s.list().map((h) => h.id)).toEqual(["past"]);
  vi.advanceTimersByTime(71 * HOUR - 1);
  expect(s.list()).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(s.list()).toEqual([]);
});

test("an end date less than a few minutes away is not trusted either", () => {
  const s = store();
  s.add(held("near", 60_000));
  vi.advanceTimersByTime(4 * 60_000);
  expect(s.list()).toHaveLength(1);
});

test("a code with an unreadable end date is dropped at the hard cap", () => {
  const s = store();
  s.add({ ...held("bad"), setup: { code: "X", expires_at: "not a date" } });
  vi.advanceTimersByTime(72 * HOUR - 1);
  expect(s.list()).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(s.list()).toEqual([]);
});

test("clear drops every code and note, and stops their timers", () => {
  const s = store();
  s.add(held("a"));
  s.addNotice({ id: "n", name: "Sunil" });
  expect(vi.getTimerCount()).toBeGreaterThan(0);
  s.clear();
  expect(s.list()).toEqual([]);
  expect(s.notices()).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
});

test("notes about a late failure are kept apart from codes and can be dismissed", () => {
  const s = store();
  s.addNotice({ id: "n1", name: "Sunil" });
  s.addNotice({ id: "n2", name: "Ravi" });
  expect(s.notices().map((n) => n.id)).toEqual(["n1", "n2"]);
  s.dismissNotice("n1");
  expect(s.notices().map((n) => n.id)).toEqual(["n2"]);
  expect(s.list()).toEqual([]);
});

test("a setup code is never written to storage, the address or the console", () => {
  const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => {}),
  );
  const setItem = vi.spyOn(Storage.prototype, "setItem");
  const before = window.location.href;
  const s = store();
  s.add(held("secret"));
  s.addNotice({ id: "n", name: "Sunil" });
  vi.advanceTimersByTime(100 * HOUR);
  s.clear();
  expect(setItem).not.toHaveBeenCalled();
  expect(JSON.stringify({ ...localStorage })).not.toContain("CODE-secret");
  expect(JSON.stringify({ ...sessionStorage })).not.toContain("CODE-secret");
  expect(window.location.href).toBe(before);
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});
