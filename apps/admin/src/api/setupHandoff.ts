import type { AdminApi } from "./index";
import type { components } from "./schema";

type SetupCode = components["schemas"]["SetupCode"];

/** A setup code whose approval answered after the senior officer had left the detail view (D-F5). */
export interface HeldSetup {
  setup: SetupCode;
  name: string;
  reissue: boolean;
}

export interface SetupHandoff {
  get(): HeldSetup | undefined;
  set(held: HeldSetup): void;
  clear(): void;
  subscribe(listener: () => void): () => void;
}

const stores = new WeakMap<AdminApi, SetupHandoff>();

/**
 * Plain memory for the one answer that can arrive after its view is gone. It belongs to the signed-in
 * session (the App clears it at sign-out) and is never written to storage, the address or a log.
 */
export function setupHandoffFor(api: AdminApi): SetupHandoff {
  const found = stores.get(api);
  if (found) return found;
  let held: HeldSetup | undefined;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());
  const made: SetupHandoff = {
    get: () => held,
    set: (next) => {
      held = next;
      notify();
    },
    clear: () => {
      if (!held) return;
      held = undefined;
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
