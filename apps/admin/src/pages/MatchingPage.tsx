import { Button, Loading, Message } from "@tracex/ui";
import { useCallback, useEffect, useState } from "react";

import type { AdminApi } from "../api";
import type { FailureResult } from "../api/resultKeys";
import type { components } from "../api/schema";
import { FailureView } from "../components/FailureView";
import { dateTime } from "../format";
import { t, type Language } from "../i18n";

import { useOutcomeCheck } from "./useOutcomeCheck";

type Run = components["schemas"]["MatchRun"];
type Totals = components["schemas"]["LinkTotals"];

interface MatchingPageProps {
  api: AdminApi;
  lang: Language;
  /** How often a running run is checked. Tests pass a small number. */
  pollMs?: number;
  /** After this long a running run gets the shared slow line (DESIGN_RULES: over 10 seconds). */
  slowAfterMs?: number;
}

type Load =
  | { state: "loading" }
  | { state: "failed"; result: FailureResult }
  | { state: "ready"; last: Run | undefined; totals: Totals; latest: Run | undefined };

type Outcome = { kind: "finished"; run: Run } | { kind: "failed" } | undefined;

/**
 * A2 Matching. The contract returns only the status and the totals of links made (auto and suggested), so
 * that is all this page shows: no progress count, no band or per-pair numbers (D49), and no stop button
 * because a run cannot be stopped.
 */
export function MatchingPage({
  api,
  lang,
  pollMs = 3000,
  slowAfterMs = 10_000,
}: MatchingPageProps) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [running, setRunning] = useState<Run | undefined>();
  const [outcome, setOutcome] = useState<Outcome>();
  const [problem, setProblem] = useState<FailureResult | undefined>();
  const [starting, setStarting] = useState(false);

  const { checking, checkFailure, check } = useOutcomeCheck();
  const unknown = problem?.kind === "outcomeUnknown";
  const [recoveredRun, setRecoveredRun] = useState<string>();

  const refresh = useCallback(
    async (previous?: { runId: string | undefined }) => {
      const [runs, totals] = await Promise.all([
        api.client.listMatchingRuns({ limit: 5 }),
        api.client.getLinkTotals(),
      ]);
      const failed = (result: FailureResult) => {
        if (!previous) setLoad({ state: "failed", result });
        return result;
      };
      if (runs.kind !== "ok") return failed(runs);
      if (totals.kind !== "ok") return failed(totals);
      const items = runs.data.items;
      const current = items.find((run) => run.status === "RUNNING");
      const latest = items[0];
      if (previous) {
        if (latest && latest.run_id !== previous.runId) setRecoveredRun(latest.run_id);
        if (latest && latest.run_id !== previous.runId && latest.status !== "RUNNING") {
          setOutcome(
            latest.status === "SUCCEEDED" ? { kind: "finished", run: latest } : { kind: "failed" },
          );
        }
        setProblem(undefined);
      }
      setRunning(current);
      setLoad({
        state: "ready",
        last: items.find((run) => run.status === "SUCCEEDED"),
        totals: totals.data,
        latest,
      });
    },
    [api],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const runId = running?.run_id;
  const [pollTick, setPollTick] = useState(0);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!runId) return;
    const timer = setTimeout(() => setSlow(true), slowAfterMs);
    return () => clearTimeout(timer);
  }, [runId, slowAfterMs]);
  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        const result = await api.client.getMatchingRun(runId);
        if (cancelled) return;
        if (result.kind !== "ok") {
          setProblem(result);
          return;
        }
        // A working check clears an earlier failed one; the run id is kept the whole time.
        setProblem(undefined);
        if (result.data.status === "RUNNING") {
          setPollTick((n) => n + 1);
          return;
        }
        setRunning(undefined);
        setOutcome(
          result.data.status === "SUCCEEDED"
            ? { kind: "finished", run: result.data }
            : { kind: "failed" },
        );
        await refresh();
      })();
    }, pollMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, runId, pollMs, pollTick, refresh]);

  const recoveredSuccess = outcome?.kind === "finished" && outcome.run.run_id === recoveredRun;
  const busy = running !== undefined || starting || unknown || recoveredSuccess;

  const start = async () => {
    if (load.state !== "ready" || busy) return;
    setStarting(true);
    setProblem(undefined);
    setOutcome(undefined);
    const result = await api.client.startMatchingRun();
    setStarting(false);
    if (result.kind !== "ok") {
      setProblem(result);
      // Another run is already going: show it.
      if (result.kind === "tryAgainShortly") await refresh();
      return;
    }
    if (result.data.status === "RUNNING") {
      setRunning(result.data);
    } else {
      setOutcome(
        result.data.status === "SUCCEEDED"
          ? { kind: "finished", run: result.data }
          : { kind: "failed" },
      );
      await refresh({ runId: result.data.run_id });
    }
  };

  if (load.state === "loading") return <Loading label={t("loading.default", lang)} />;
  if (load.state === "failed") {
    return (
      <FailureView
        result={load.result}
        lang={lang}
        onRetry={() => {
          setLoad({ state: "loading" });
          void refresh();
        }}
      />
    );
  }

  const { last, totals } = load;
  return (
    <div className="admin-page">
      <h2>{t("matching.title", lang)}</h2>
      <p>
        {last
          ? t("matching.last", lang, {
              date: dateTime(last.finished_at ?? last.started_at, lang),
              strong: last.auto_created,
              possible: last.suggested_created,
            })
          : t("matching.never", lang)}
      </p>
      <p>
        {t("matching.totals", lang, {
          strong: totals.auto,
          possible: totals.waiting,
          confirmed: totals.confirmed,
        })}
      </p>
      <div className="admin-actions">
        <Button variant="primary" icon="alsoAppearsIn" disabled={busy} onClick={() => void start()}>
          {t("matching.start", lang)}
        </Button>
      </div>
      {problem ? (
        <FailureView
          result={problem}
          lang={lang}
          {...(unknown
            ? !checking && {
                onRetry: () => void check(() => refresh({ runId: load.latest?.run_id })),
              }
            : runId && { onRetry: () => setPollTick((n) => n + 1) })}
        />
      ) : null}
      {checking ? <Loading label={t("loading.default", lang)} /> : null}
      {unknown && checkFailure ? <FailureView result={checkFailure} lang={lang} /> : null}
      {starting ? <Loading label={t("loading.default", lang)} slowAfterMs={slowAfterMs} /> : null}
      {running ? (
        <Message kind="info">
          <span>{t("matching.running", lang)}</span> <span>{t("matching.noStop", lang)}</span>
          {slow ? (
            <>
              {" "}
              <span>{t("loading.slow", lang)}</span>
            </>
          ) : null}
        </Message>
      ) : null}
      {outcome?.kind === "finished" ? (
        <Message kind="success">
          {t("matching.finished", lang, { n: outcome.run.suggested_created })}
        </Message>
      ) : null}
      {outcome?.kind === "failed" ? (
        <Message kind="error">{t("matching.failed", lang)}</Message>
      ) : null}
    </div>
  );
}
