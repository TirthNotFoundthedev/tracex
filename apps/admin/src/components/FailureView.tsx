import { Button, Message } from "@tracex/ui";

import { messageKeyFor, type FailureResult } from "../api/resultKeys";
import { t, type Language } from "../i18n";

interface FailureViewProps {
  result: FailureResult;
  lang: Language;
  /** Offers "Try again" when given. */
  onRetry?: () => void;
}

/**
 * Every failed call on every page renders here, so the status mapping (404 plain not-found, 403 not allowed,
 * 409 run in progress, any 503 the safety pause, 429, 422) lives in `resultKeys` only.
 */
export function FailureView({ result, lang, onRetry }: FailureViewProps) {
  const action =
    result.kind === "signedInElsewhere" ? (
      <Button onClick={() => window.location.reload()}>{t("error.reload", lang)}</Button>
    ) : onRetry ? (
      <Button onClick={onRetry}>
        {t(result.kind === "outcomeUnknown" ? "error.checkAgain" : "state.tryAgain", lang)}
      </Button>
    ) : undefined;
  return (
    <>
      <Message kind="error" {...(action ? { action } : {})}>
        {t(messageKeyFor(result), lang)}
      </Message>
      {result.kind === "busy" && result.retryAfterSeconds ? (
        <p className="tx-body">{t("error.retryIn", lang, { seconds: result.retryAfterSeconds })}</p>
      ) : null}
    </>
  );
}
