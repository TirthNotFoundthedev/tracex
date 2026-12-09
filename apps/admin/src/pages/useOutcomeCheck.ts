import { useState } from "react";

import type { FailureResult } from "../api/resultKeys";

export function useOutcomeCheck() {
  const [checking, setChecking] = useState(false);
  const [checkFailure, setCheckFailure] = useState<FailureResult>();

  const check = async (read: () => Promise<FailureResult | undefined>) => {
    if (checking) return;
    setChecking(true);
    setCheckFailure(undefined);
    try {
      setCheckFailure(await read());
    } finally {
      setChecking(false);
    }
  };

  return { checking, checkFailure, check };
}
