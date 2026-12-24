import {
  Button,
  EmptyState,
  Loading,
  RestrictedCard,
  StrengthBadge,
  strengthOf,
  useUi,
} from "@tracex/ui";
import { useEffect, useState } from "react";

import type { components } from "../api/schema";
import { useApp } from "../app-context";
import { Await, Screen } from "../components/Screen";
import { FailureView } from "../components/FailureView";
import type { FailureResult } from "../api/resultKeys";
import { restrictedType } from "../lib/entity";
import { formatDate } from "../lib/format";
import { renderTemplate } from "../lib/explain";
import { displayValue } from "../lib/value";
import { listAllMine } from "../lib/accessRequests";
import { useEntityLinks } from "../lib/useEntityLinks";
import { useLoad } from "../lib/useLoad";
import { paths, useNav } from "../router";

type LinkSummary = components["schemas"]["LinkSummary"];
type Stub = components["schemas"]["Stub"];

/** Possible matches first, then strong ones. Rejected and undone links are not connections. */
function visibleLinks(links: LinkSummary[]): LinkSummary[] {
  const shown = links.filter(
    (link) => link.state === "SUGGESTED" || link.state === "AUTO" || link.state === "CONFIRMED",
  );
  return [
    ...shown.filter((link) => link.state === "SUGGESTED"),
    ...shown.filter((link) => link.state !== "SUGGESTED"),
  ];
}

function CaseCard({
  link,
  entityId,
  primary,
}: {
  link: LinkSummary;
  entityId: string;
  primary: boolean;
}) {
  const { tt, lang } = useApp();
  const { t: shared } = useUi();
  const nav = useNav();
  const other = link.ends.find((end) => end.entity.entity_id !== entityId) ?? link.ends[0];
  const strength = strengthOf(link.state, link.band);
  // Button wording is workflow, not strength: it asks for a check while the link waits for review. The summary has no allowed_actions, so the state is read here.
  // eslint-disable-next-line tracex/no-suggested-state-comparison -- button wording follows workflow state, not strength
  const waiting = link.state === "SUGGESTED";
  const reason = renderTemplate(link.main_reason.template_key, link.main_reason.params, lang);
  const caseNumber = other?.case.case_number ?? "";
  const line = other?.case.title
    ? tt("also.caseLine", { number: caseNumber, title: other.case.title })
    : shared("evidence.case", { case: caseNumber });
  return (
    <section className="officer-card tx-band" data-kind={strength}>
      <StrengthBadge strength={strength} />
      <div className="officer-card__body">
        <div className="officer-card__text">
          <p className="officer-card__title">{line}</p>
          {reason ? <p className="tx-body">{reason}</p> : null}
        </div>
        <Button
          variant={primary ? "primary" : "secondary"}
          onClick={() => nav.go(paths.link(link.link_id, entityId))}
        >
          {tt(waiting ? "also.checkThis" : "also.whyLinked")}
        </Button>
      </div>
    </section>
  );
}

/**
 * The API sends one locked card per hidden link, so the explanation is written once for the page, not once per card (T-002).
 * The second line follows the requests: ask when any card can still be asked, wait when one is waiting,
 * nothing when every request was refused (the card itself says so and when to ask again).
 */
function HiddenMatchNote({ stubs }: { stubs: Stub[] }) {
  const { tt } = useApp();
  if (stubs.length === 0) return null;
  const states = stubs.map((stub) => stub.access_request.status);
  const second = states.some((s) => s === "NONE" || s === "EXPIRED")
    ? "restricted.howToSee"
    : states.some((s) => s === "PENDING")
      ? "restricted.waitForAnswer"
      : undefined;
  return (
    <>
      <p className="tx-body">{tt("restricted.whyNoReason")}</p>
      {second ? <p className="tx-body">{tt(second)}</p> : null}
    </>
  );
}

function StubCard({
  stub,
  entity,
  note,
  emphasis,
}: {
  emphasis: "primary" | "secondary";
  stub: Stub;
  entity: { type: components["schemas"]["EntityType"]; value: string; id: string };
  note: string | undefined;
}) {
  const { tt, lang } = useApp();
  const nav = useNav();
  const status = stub.access_request.status;
  const ask = () => nav.go(paths.ask(stub.stub_id, entity.id));
  return (
    <>
      <RestrictedCard
        emphasis={emphasis}
        itemType={restrictedType[entity.type]}
        itemValue={entity.value}
        {...(status === "PENDING" && stub.access_request.requested_at
          ? { requestedOn: formatDate(stub.access_request.requested_at, lang) }
          : {})}
        {...(status === "DENIED" ? { refused: note ? { note } : {}, onAskAgain: ask } : {})}
        {...(status === "NONE" || status === "EXPIRED" ? { onAskForAccess: ask } : {})}
      />
      {status === "DENIED" ? <p className="tx-body">{tt("restricted.cooldown")}</p> : null}
    </>
  );
}

type EntityDetail = components["schemas"]["EntityDetail"];

/** The cards of one entity read: the links of every page it has, then the restricted markers. */
function Connections({
  entity,
  notes,
  notesFailure,
  onRetryNotes,
}: {
  entity: EntityDetail;
  notes: Record<string, string>;
  notesFailure: FailureResult | undefined;
  onRetryNotes: () => void;
}) {
  const { client, tt } = useApp();
  const paged = useEntityLinks(client, entity);
  const links = visibleLinks(paged.links);
  // One primary button on the page (DESIGN_RULES section 5): the first card that has a button.
  const firstAsk = entity.stubs.find((stub) => stub.access_request.status !== "PENDING");
  return (
    <>
      <p className="tx-body">
        {tt("also.intro", { value: displayValue(entity.type, entity.display_value) })}
      </p>
      {links.length === 0 && entity.stubs.length === 0 && !paged.loading && !paged.failure ? (
        <EmptyState title={tt("also.empty")} hint={tt("also.emptyHint")} />
      ) : null}
      {links.map((link, index) => (
        <CaseCard
          key={link.link_id}
          link={link}
          entityId={entity.entity_id}
          primary={index === 0}
        />
      ))}
      {paged.loading ? <Loading label={tt("also.loadingMore")} /> : null}
      {paged.failure ? <FailureView result={paged.failure} onRetry={paged.loadMore} /> : null}
      {paged.hasMore && !paged.loading && !paged.failure ? (
        <Button variant="secondary" onClick={paged.loadMore}>
          {tt("also.showMore")}
        </Button>
      ) : null}
      {notesFailure ? <FailureView result={notesFailure} onRetry={onRetryNotes} /> : null}
      {entity.stubs.length > 0 ? (
        <section className="tx-section officer-hidden">
          <h2 className="tx-section__title">{tt("also.hiddenTitle")}</h2>
          <HiddenMatchNote stubs={entity.stubs} />
          {entity.stubs.map((stub) => (
            <StubCard
              key={stub.stub_id}
              stub={stub}
              emphasis={
                links.length === 0 && stub.stub_id === firstAsk?.stub_id ? "primary" : "secondary"
              }
              entity={{
                type: entity.type,
                value: displayValue(entity.type, entity.display_value),
                id: entity.entity_id,
              }}
              note={notes[stub.stub_id]}
            />
          ))}
        </section>
      ) : null}
    </>
  );
}

/** O5, with the O9 card for every hidden connection (stubs come from the API; nothing else makes the card). */
export function AlsoAppears({ entityId }: { entityId: string }) {
  const { client, tt } = useApp();
  const nav = useNav();
  const [epoch, setEpoch] = useState(0);
  const [loaded] = useLoad(() => client.getEntity(entityId), `${entityId}|${epoch}`);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [notesFailure, setNotesFailure] = useState<FailureResult>();
  const [notesEpoch, setNotesEpoch] = useState(0);
  const detail = loaded.status === "ok" ? loaded.data : undefined;
  const hasDenied = detail?.stubs.some((stub) => stub.access_request.status === "DENIED") ?? false;

  useEffect(() => {
    if (!hasDenied) return;
    let current = true;
    setNotesFailure(undefined);
    void listAllMine(client, "DENIED").then((result) => {
      if (!current) return;
      if (result.kind !== "ok") {
        setNotesFailure(result);
        return;
      }
      const found: Record<string, string> = {};
      for (const item of result.data) {
        if (item.view === "MINE" && item.decision_note)
          found[item.stub.stub_id] = item.decision_note;
      }
      setNotes(found);
    });
    return () => {
      current = false;
    };
  }, [client, hasDenied, notesEpoch]);

  return (
    <Screen
      title={tt("also.title")}
      trail={
        detail
          ? [
              {
                label: tt("case.title", { number: detail.case.case_number }),
                onClick: () => nav.go(paths.case(detail.case.case_id)),
              },
              {
                label: displayValue(detail.type, detail.display_value),
                onClick: () => nav.go(paths.item(detail.entity_id)),
              },
            ]
          : []
      }
    >
      <Await loaded={loaded} onRetry={() => setEpoch((n) => n + 1)}>
        {(entity) => (
          <Connections
            entity={entity}
            notes={notes}
            notesFailure={notesFailure}
            onRetryNotes={() => setNotesEpoch((n) => n + 1)}
          />
        )}
      </Await>
    </Screen>
  );
}
