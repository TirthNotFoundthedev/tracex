import type { AdminApi } from "./index";
import type { components } from "./schema";

type SetupCode = components["schemas"]["SetupCode"];

/**
 * How long the API's setup code lives: `SETUP_CODE_HOURS = 72` in `backend/tracex_api/security.py`. A held code
 * is dropped at its own `expires_at` and, whatever that says, no later than this.
 */
export const SETUP_CODE_HOLD_MS = 72 * 60 * 60 * 1000;

/**
 * The API sends no server time, so the device clock cannot be checked. An `expires_at` that is already past, or
 * under this many minutes away, shows a wrong clock (a real code lives 72 hours): the code is then held to the
 * 72 hour cap, timed from arrival by a timer, not by the clock.
 */
export const SETUP_CODE_CLOCK_DOUBT_MS = 5 * 60 * 1000;

/** A setup code from an approval, held in memory until the officer sends it (D110): right after approve, or late. */
export interface HeldSetup {
  /** The change it belongs to: two late answers never replace each other. */
  id: string;
  setup: SetupCode;
  name: string;
  reissue: boolean;
}

/** A late answer that was not a success: the officer must check the list, because the outcome is not known. */
export interface LateNotice {
  id: string;
  name: string;
}

export interface SetupHandoff {
  list(): readonly HeldSetup[];
  notices(): readonly LateNotice[];
  add(held: HeldSetup): void;
  addNotice(notice: LateNotice): void;
  dismiss(id: string): void;
  dismissNotice(id: string): void;
  /** Drops every code and note, and their timers. */
  clear(): void;
  subscribe(listener: () => void): () => void;
}

const stores = new WeakMap<AdminApi, SetupHandoff>();

/**
 * Plain memory for every setup code, whether the answer came before or after its view closed. It belongs to the signed-in session (the App
 * clears it at sign-out; leaving the Approvals page does not, because the API shows a code only once) and is never written to storage, the
 * address, a log or the audit trail. Each code also ends at its own `expires_at`, and at the API's lifetime.
 */
export function setupHandoffFor(api: AdminApi): SetupHandoff {
  const found = stores.get(api);
  if (found) return found;
  // Snapshots are replaced, never changed, so `useSyncExternalStore` sees a new value only on a change.
  let codes: readonly HeldSetup[] = [];
  let notes: readonly LateNotice[] = [];
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());

  const stop = (id: string) => {
    const timer = timers.get(id);
    if (timer !== undefined) clearTimeout(timer);
    timers.delete(id);
  };
  const dismiss = (id: string) => {
    stop(id);
    if (!codes.some((c) => c.id === id)) return;
    codes = codes.filter((c) => c.id !== id);
    notify();
  };

  const made: SetupHandoff = {
    list: () => codes,
    notices: () => notes,
    add: (next) => {
      stop(next.id);
      codes = [...codes.filter((c) => c.id !== next.id), next];
      const left = Date.parse(next.setup.expires_at) - Date.now();
      const wait =
        Number.isNaN(left) || left < SETUP_CODE_CLOCK_DOUBT_MS
          ? SETUP_CODE_HOLD_MS
          : Math.min(left, SETUP_CODE_HOLD_MS);
      timers.set(
        next.id,
        setTimeout(() => dismiss(next.id), wait),
      );
      notify();
    },
    addNotice: (next) => {
      notes = [...notes.filter((n) => n.id !== next.id), next];
      notify();
    },
    dismiss,
    dismissNotice: (id) => {
      if (!notes.some((n) => n.id === id)) return;
      notes = notes.filter((n) => n.id !== id);
      notify();
    },
    clear: () => {
      for (const id of [...timers.keys()]) stop(id);
      if (codes.length === 0 && notes.length === 0) return;
      codes = [];
      notes = [];
      notify();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  stores.set(api, made);
  return made;
}
