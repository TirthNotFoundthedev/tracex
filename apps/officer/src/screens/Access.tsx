import { Button, Icon, Loading, Message, TextField, useUi } from "@tracex/ui";
import { useEffect, useRef, useState } from "react";

import { isValidReason, REASON_MAX, REASON_MIN, type OfficerClient } from "../api/client";
import type { FailureResult } from "../api/resultKeys";
import { useApp } from "../app-context";
import { FailureView } from "../components/FailureView";
import { Await, Screen, titleFor } from "../components/Screen";
import type { MessageKey } from "../i18n";
import { entityIcon, isName, typeKey } from "../lib/entity";
import { useLoad } from "../lib/useLoad";
import { displayValue } from "../lib/value";
import { paths, useNav, type Nav } from "../router";

function reasonProblem(trimmed: string): MessageKey | undefined {
  if (trimmed.length === 0) return "access.errorEmpty";
  if (trimmed.length < REASON_MIN) return "access.errorShort";
  if (trimmed.length > REASON_MAX) return "access.errorLong";
  return undefined;
}

/** Back to the case the officer came from, or to My cases when that is unknown or gone. */
async function backToCase(
  client: OfficerClient,
  from: string | undefined,
  nav: Nav,
): Promise<void> {
  if (from) {
    const result = await client.getEntity(from);
    if (result.kind === "ok") {
      nav.go(paths.case(result.data.case.case_id));
      return;
    }
  }
  nav.home();
}

/** The reason codes the API gives when it refuses a reason (TIR-125), and the words for each. */
const REASON_REFUSALS: Record<string, MessageKey> = {
  contains_phone_number: "access.errorPhone",
  contains_account_number: "access.errorAccount",
};

/**
 * The officer's own item that the request is about. Nothing of the other case is known here, and nothing is
 * shown when the item cannot be read: the form works without it.
 */
function OwnItem({ entityId }: { entityId: string }) {
  const { client, tt } = useApp();
  const { t: shared } = useUi();
  const [loaded] = useLoad(() => client.getEntity(entityId), entityId);
  if (loaded.status !== "ok") return null;
  const item = loaded.data;
  return (
    <dl className="officer-facts">
      <div className="officer-fact">
        <dt>{tt("access.yourItem")}</dt>
        <dd className="officer-group">
          <Icon name={entityIcon[item.type]} />
          <span>
            {shared(typeKey[item.type])}:{" "}
            <span className={isName(item.type) ? undefined : "tx-mono"}>
              {displayValue(item.type, item.display_value)}
            </span>
          </span>
        </dd>
      </div>
      <div className="officer-fact">
        <dt>{tt("access.yourCase")}</dt>
        <dd>{tt("case.title", { number: item.case.case_number })}</dd>
      </div>
    </dl>
  );
}

/** O10: the reason is 10 to 500 characters. The API checks it again; this only saves a round trip. */
export function AskForAccess({ stubId, from }: { stubId: string; from: string | undefined }) {
  const { client, tt } = useApp();
  const nav = useNav();
  // Look the item up first: a made-up id or an item that already has an open request needs no form.
  const [stub, reloadStub] = useLoad(() => client.getStub(stubId), stubId);
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<MessageKey>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<FailureResult>();
  // A slow submit must not pull the officer back to the receipt after they left this form.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function send() {
    const trimmed = reason.trim();
    const problem = reasonProblem(trimmed);
    setFieldError(problem);
    if (problem || !isValidReason(trimmed)) return;
    setFailure(undefined);
    setBusy(true);
    const result = await client.createAccessRequest({ stub_id: stubId, reason: trimmed });
    if (!mounted.current) return;
    setBusy(false);
    if (result.kind === "ok") {
      nav.replace(paths.sent(stubId, from));
      return;
    }
    const refused =
      result.kind === "invalid"
        ? result.fieldErrors.find((e) => e.field === "reason" && e.code in REASON_REFUSALS)
        : undefined;
    if (refused) setFieldError(REASON_REFUSALS[refused.code]);
    else setFailure(result);
  }

  const cooldown =
    failure?.kind === "conflict" && failure.code === "REQUEST_COOLDOWN"
      ? "restricted.cooldown"
      : failure?.kind === "conflict" && failure.code === "REQUEST_LIMIT"
        ? "restricted.tooManyWaiting"
        : failure?.kind === "conflict" && failure.code === "REQUEST_ALREADY_OPEN"
          ? "access.alreadyOpen"
          : undefined;
  const back = (
    <Button variant="primary" onClick={() => void backToCase(client, from, nav)}>
      {tt("sent.back")}
    </Button>
  );

  return (
    <Screen title={titleFor(stub, tt, () => tt("access.title"))}>
      <Await loaded={stub} onRetry={reloadStub}>
        {(item) =>
          failure?.kind === "notFound" ? (
            // The item went away since the form opened (404): there is nothing to ask for, so no form.
            <FailureView result={failure} />
          ) : failure?.kind === "outcomeUnknown" ? (
            // The request may have been created: read it again before the form is offered a second time.
            <FailureView
              result={failure}
              onRetry={() => {
                setFailure(undefined);
                reloadStub();
              }}
            />
          ) : item.access_request.status === "PENDING" ? (
            <Message kind="info" action={back}>
              {tt("access.alreadyOpen")}
            </Message>
          ) : (
            <>
              <OwnItem entityId={item.near_entity_id} />
              <p className="tx-body">{tt("access.intro")}</p>
              <p className="tx-body">{tt("access.who")}</p>
              <p className="tx-body">{tt("access.once")}</p>
              {cooldown ? (
                <Message kind={cooldown === "access.alreadyOpen" ? "info" : "error"} action={back}>
                  {tt(cooldown)}
                </Message>
              ) : failure ? (
                <FailureView result={failure} />
              ) : null}
              <TextField
                label={tt("access.reasonLabel")}
                hint={tt("access.reasonHint")}
                multiline
                value={reason}
                {...(fieldError ? { error: tt(fieldError) } : {})}
                onChange={(value) => {
                  setReason(value);
                  setFieldError(undefined);
                }}
              />
              {busy ? <Loading label={tt("access.sending")} /> : null}
              <div className="tx-actions">
                <Button variant="primary" disabled={busy} onClick={() => void send()}>
                  {tt("access.send")}
                </Button>
                <Button variant="secondary" disabled={busy} onClick={nav.back}>
                  {tt("access.cancel")}
                </Button>
              </div>
            </>
          )
        }
      </Await>
    </Screen>
  );
}

/**
 * O11: the receipt is a page of its own that can be opened from history or under another account, so it checks
 * that this officer has a waiting request for the item before it says "Request sent".
 */
export function RequestSent({ stubId, from }: { stubId: string; from: string | undefined }) {
  const { client, tt } = useApp();
  const nav = useNav();
  const [stub, reloadStub] = useLoad(() => client.getStub(stubId), stubId);
  const back = (
    <Button variant="primary" onClick={() => void backToCase(client, from, nav)}>
      {tt("sent.back")}
    </Button>
  );

  return (
    <Screen title={tt("access.title")}>
      <Await loaded={stub} onRetry={reloadStub}>
        {(item) =>
          item.access_request.status === "PENDING" ? (
            <>
              <Message kind="success">{tt("sent.message")}</Message>
              <p className="tx-body">{tt("sent.who")}</p>
              <p className="tx-body">{tt("sent.where")}</p>
              <p className="tx-body">{tt("sent.expires")}</p>
              <div className="tx-actions">{back}</div>
            </>
          ) : (
            <Message kind="info" action={back}>
              {tt("sent.none")}
            </Message>
          )
        }
      </Await>
    </Screen>
  );
}
