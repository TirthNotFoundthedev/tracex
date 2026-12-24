import {
  Button,
  ConfirmStep,
  EvidenceSource,
  LinkPair,
  Loading,
  MoreDetail,
  Message,
  ReasonList,
  RoutineChecks,
  strengthOf,
  useUi,
  type ApiResult,
} from "@tracex/ui";
import { useState } from "react";

import type { FailureResult } from "../api/resultKeys";
import type { components } from "../api/schema";
import { useApp } from "../app-context";
import { FailureView } from "../components/FailureView";
import { Await, Screen, titleFor } from "../components/Screen";
import { entityIcon, isName, typeKey } from "../lib/entity";
import { comparison, panelContent } from "../lib/explain";
import { displayValue } from "../lib/value";
import { useLoad } from "../lib/useLoad";
import type { MessageKey } from "../i18n";
import { paths, useNav } from "../router";

type LinkDetail = components["schemas"]["LinkDetail"];
type Explanation = components["schemas"]["Explanation"];

/** Same limits as the contract for a decision reason (LinkReasonRequest). */
const REASON_MIN = 3;
const REASON_MAX = 1000;

type Outcome = "confirmed" | "rejected" | "undone" | "reopened";
type View =
  | { name: "panel" }
  | { name: "confirm" }
  | { name: "reject" }
  | { name: "undo" }
  | { name: "reopen" }
  | { name: "decided"; outcome: Outcome; detail: LinkDetail };

interface Loaded {
  detail: LinkDetail;
  explanation: Explanation;
}

/**
 * The detail and the explanation are two reads. A matching run between them gives evidence of one moment beside
 * actions of another (D4 F2), so they must carry the same `updated_at`. On a mismatch both are read again once;
 * if they still differ the panel is not shown, and a decision is never offered on evidence that may be old.
 */
async function loadBoth(
  getLink: () => Promise<ApiResult<LinkDetail>>,
  getExplanation: () => Promise<ApiResult<Explanation>>,
  tries = 2,
): Promise<ApiResult<Loaded>> {
  const [detail, explanation] = await Promise.all([getLink(), getExplanation()]);
  if (detail.kind !== "ok") return detail;
  if (explanation.kind !== "ok") return explanation;
  if (
    explanation.data.updated_at !== undefined &&
    explanation.data.updated_at !== detail.data.updated_at
  ) {
    return tries > 1
      ? loadBoth(getLink, getExplanation, tries - 1)
      : { kind: "conflict", code: "STATE_MISMATCH" };
  }
  return { kind: "ok", data: { detail: detail.data, explanation: explanation.data } };
}

/** The sentence for a role that cannot decide (design-flows O6). Nothing for "no decision is legal now". */
function blockedKey(detail: LinkDetail, role: string): MessageKey | undefined {
  switch (detail.decision_block) {
    case "CROSS_AREA_SENIOR_ONLY":
      return "why.cannot.twoAreas";
    case "COVERAGE_INCOMPLETE":
      return "why.cannot.notBothAreas";
    case "GRANT_READ_ONLY":
      return "why.cannot.notBothCases";
    case "ROLE_VIEW_ONLY":
      return role === "JUNIOR" ? "why.cannot.lookOnly" : undefined;
    default:
      return undefined;
  }
}

/** O6 the explanation panel, O7 the reject and undo check, O8 the result. All of it stays on one page. */
export function WhyLinked({ linkId, from }: { linkId: string; from: string | undefined }) {
  const { client, tt, lang, user } = useApp();
  const { t: shared } = useUi();
  const nav = useNav();
  const [epoch, setEpoch] = useState(0);
  const [loaded] = useLoad(
    () =>
      loadBoth(
        () => client.getLink(linkId),
        () => client.getLinkExplanation(linkId),
      ),
    `${linkId}|${epoch}`,
  );
  const [view, setView] = useState<View>({ name: "panel" });
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<FailureResult>();
  /** The link as the last decision left it, so a later step names the state it saw (expected_state). */
  const [latest, setLatest] = useState<LinkDetail>();

  const refresh = () => {
    setFailure(undefined);
    setLatest(undefined);
    setView({ name: "panel" });
    setEpoch((n) => n + 1);
  };

  async function decide(
    outcome: Outcome,
    run: () => Promise<ApiResult<LinkDetail>>,
  ): Promise<void> {
    setBusy(true);
    setFailure(undefined);
    const result = await run();
    setBusy(false);
    if (result.kind === "ok") {
      setLatest(result.data);
      setView({ name: "decided", outcome, detail: result.data });
    } else setFailure(result);
  }

  const title = titleFor(loaded, tt, (both) =>
    tt(
      strengthOf(both.detail.state, both.detail.band) === "possible"
        ? "why.titlePossible"
        : "why.titleStrong",
    ),
  );

  const fromCase =
    loaded.status === "ok"
      ? loaded.data.detail.ends.find((end) => end.entity.entity_id === from)?.case
      : undefined;
  const trail = fromCase
    ? [
        {
          label: tt("case.title", { number: fromCase.case_number }),
          onClick: () => nav.go(paths.case(fromCase.case_id)),
        },
      ]
    : [];

  return (
    <Screen title={title} trail={trail}>
      <Await loaded={loaded} onRetry={refresh}>
        {({ detail: link, explanation }) => {
          const state = latest?.state ?? link.state;
          // What this officer was shown: every decision names it, and the API refuses if it has moved on.
          const seen = { expected_state: state, expected_updated_at: (latest ?? link).updated_at };
          const caseNumbers: Record<string, string> = {};
          for (const end of link.ends) caseNumbers[end.case.case_id] = end.case.case_number;
          const ownCase =
            link.ends.find((end) => end.entity.entity_id === from)?.case ?? link.ends[0]?.case;
          const backToCase = () => nav.go(ownCase ? paths.case(ownCase.case_id) : paths.cases);

          if (failure?.kind === "notFound") return <FailureView result={failure} />;
          // The answer to a decision was lost: show no confirm step until the link is read again.
          if (failure?.kind === "outcomeUnknown") {
            return <FailureView result={failure} onRetry={refresh} />;
          }
          const problem = failure ? <FailureView result={failure} onRetry={refresh} /> : null;

          // The officer's own case stands first, so "mine" and "the other one" never change sides.
          const ends = [...link.ends].sort(
            (x, y) => Number(y.entity.entity_id === from) - Number(x.entity.entity_id === from),
          );
          const strength = strengthOf(link.state, link.band);
          const content = panelContent(explanation, lang, caseNumbers, shared("item.case"));
          const rows = comparison(
            explanation,
            ends.map((end) => end.entity.entity_id),
            lang,
          );
          const records = ends.map((end) => ({
            id: end.entity.entity_id,
            icon: entityIcon[end.entity.type],
            typeLabel: shared(typeKey[end.entity.type]),
            value: displayValue(end.entity.type, end.entity.display_value),
            mono: !isName(end.entity.type),
            caseLabel: shared("evidence.case", { case: end.case.case_number }),
            caseTitle: end.case.title ?? undefined,
          }));

          if (view.name !== "panel" && view.name !== "decided") {
            const toPanel = () => setView({ name: "panel" });
            // Words only: after a confirm, `allowed_actions` decides if an Undo button is shown.
            const canUndoLater = user.role === "SUPERVISOR" || user.role === "SENIOR";
            // The two records stay on the page through every second step, so nobody decides from memory.
            const pair = <LinkPair strength={strength} records={records} rows={rows} />;
            const reasonFor = (key: MessageKey) => ({
              label: tt(key),
              min: REASON_MIN,
              max: REASON_MAX,
            });
            return (
              <>
                {problem}
                {busy ? (
                  <Loading label={tt("why.saving")} />
                ) : view.name === "confirm" ? (
                  <ConfirmStep
                    title={tt("confirm.title")}
                    body={tt(canUndoLater ? "confirm.body" : "confirm.bodyNoUndo")}
                    confirmLabel={tt("confirm.yes")}
                    confirmIcon="confirm"
                    onConfirm={() =>
                      void decide("confirmed", () => client.confirmLink(linkId, seen))
                    }
                    onCancel={toPanel}
                  >
                    {pair}
                  </ConfirmStep>
                ) : view.name === "reject" ? (
                  <ConfirmStep
                    title={tt("reject.title")}
                    body={tt("reject.body")}
                    confirmLabel={tt("reject.confirm")}
                    confirmIcon="reject"
                    confirmVariant="danger"
                    cancelVariant="secondary"
                    reason={reasonFor("reject.reasonLabel")}
                    onConfirm={(reason) =>
                      void decide("rejected", () =>
                        client.rejectLink(linkId, { reason: reason ?? "", ...seen }),
                      )
                    }
                    onCancel={toPanel}
                  >
                    {pair}
                  </ConfirmStep>
                ) : view.name === "reopen" ? (
                  <ConfirmStep
                    title={tt("reopen.title")}
                    body={tt("reopen.body")}
                    confirmLabel={tt("reopen.confirm")}
                    reason={reasonFor("reopen.reasonLabel")}
                    onConfirm={(reason) =>
                      void decide("reopened", () =>
                        client.reopenLink(linkId, { reason: reason ?? "", ...seen }),
                      )
                    }
                    onCancel={toPanel}
                  >
                    {pair}
                  </ConfirmStep>
                ) : (
                  <ConfirmStep
                    title={tt("undo.title")}
                    body={tt("undo.body")}
                    confirmLabel={tt("undo.confirm")}
                    reason={reasonFor("undo.reasonLabel")}
                    onConfirm={(reason) =>
                      void decide("undone", () =>
                        client.undoLink(linkId, { reason: reason ?? "", ...seen }),
                      )
                    }
                    onCancel={toPanel}
                  >
                    {pair}
                  </ConfirmStep>
                )}
              </>
            );
          }

          if (view.name === "decided") {
            const canUndo =
              view.outcome === "confirmed" && view.detail.allowed_actions.includes("UNDO");
            return (
              <>
                <Message kind={view.outcome === "rejected" ? "info" : "success"}>
                  {tt(`decided.${view.outcome}`)}
                </Message>
                <div className="tx-actions">
                  {view.outcome === "undone" || view.outcome === "reopened" ? (
                    <>
                      <Button variant="primary" onClick={refresh}>
                        {tt("decided.checkAgain")}
                      </Button>
                      <Button variant="secondary" onClick={backToCase}>
                        {tt("decided.backToCase")}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button variant="primary" onClick={backToCase}>
                        {tt("decided.backToCase")}
                      </Button>
                      {canUndo ? (
                        <Button variant="secondary" onClick={() => setView({ name: "undo" })}>
                          {tt("decided.undo")}
                        </Button>
                      ) : null}
                    </>
                  )}
                </div>
              </>
            );
          }

          const allowed = new Set(link.allowed_actions);
          // The API list already encodes role, state and area. The screen follows it and adds no state check.
          const canConfirm = allowed.has("CONFIRM");
          const canReject = allowed.has("REJECT");
          const canUndo = allowed.has("UNDO");
          const canReopen = allowed.has("REOPEN");
          const blocked =
            !canConfirm && !canReject && !canUndo && !canReopen
              ? blockedKey(link, user.role)
              : undefined;
          const caseNumberOf = (caseId: string, own?: string) => own ?? caseNumbers[caseId] ?? "";

          return (
            <>
              {problem}
              <LinkPair strength={strength} records={records} rows={rows} notes={content.gates} />
              <ReasonList
                support={content.support}
                against={content.against}
                checks={content.checks}
              />
              <MoreDetail>
                <RoutineChecks checks={content.checks} />
                {content.sources.length > 0 ? (
                  <>
                    <EvidenceSource sources={content.sources} />
                    <p className="tx-body">{tt("why.sourcesHelp")}</p>
                  </>
                ) : null}
                <p className="tx-body">
                  {tt("why.moreScore", {
                    score: explanation.score,
                    high: explanation.thresholds.high_min,
                  })}
                </p>
                <ul className="tx-plainlist">
                  {explanation.records.map((record) => (
                    <li key={record.entity_id}>
                      {tt("why.rawValue", {
                        number: caseNumberOf(
                          record.case_id,
                          record.source.case_number ?? undefined,
                        ),
                        text: record.raw_text,
                      })}
                    </li>
                  ))}
                </ul>
              </MoreDetail>
              {link.state === "AUTO" && canUndo ? (
                <p className="tx-body">{tt("why.autoNote")}</p>
              ) : null}
              {link.state === "AUTO" && canConfirm && !canUndo ? (
                <p className="tx-body">{tt("why.autoAskSupervisor")}</p>
              ) : null}
              {blocked ? <Message kind="info">{tt(blocked)}</Message> : null}
              {busy ? <Loading label={tt("why.saving")} /> : null}
              {canConfirm || canReject || canUndo || canReopen ? (
                <div className="tx-actions officer-decisions">
                  {canConfirm ? (
                    <Button
                      variant="primary"
                      icon="confirm"
                      disabled={busy}
                      onClick={() => setView({ name: "confirm" })}
                    >
                      {tt("why.confirm")}
                    </Button>
                  ) : null}
                  {canReject ? (
                    <Button
                      variant="secondary"
                      icon="reject"
                      disabled={busy}
                      onClick={() => setView({ name: "reject" })}
                    >
                      {tt("why.reject")}
                    </Button>
                  ) : null}
                  {canUndo ? (
                    <Button
                      variant={canConfirm ? "secondary" : "primary"}
                      disabled={busy}
                      onClick={() => setView({ name: "undo" })}
                    >
                      {tt("why.undo")}
                    </Button>
                  ) : null}
                  {canReopen ? (
                    <Button
                      variant={canConfirm || canReject || canUndo ? "secondary" : "primary"}
                      disabled={busy}
                      onClick={() => setView({ name: "reopen" })}
                    >
                      {tt("why.reopen")}
                    </Button>
                  ) : null}
                </div>
              ) : null}
              {canConfirm && canReject ? (
                <div className="officer-later">
                  <Button variant="quiet" disabled={busy} onClick={backToCase}>
                    {tt("why.later")}
                  </Button>
                </div>
              ) : null}
            </>
          );
        }}
      </Await>
    </Screen>
  );
}
