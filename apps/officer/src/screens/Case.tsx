import { Badge, Button, Icon, ListRow, useUi, type IconName } from "@tracex/ui";
import { useState } from "react";

import type { FailureResult } from "../api/resultKeys";
import type { components } from "../api/schema";
import { useApp } from "../app-context";
import { FailureView } from "../components/FailureView";
import { Await, Screen, titleFor } from "../components/Screen";
import { typeKey } from "../lib/entity";
import { displayValue } from "../lib/value";
import { useLoad } from "../lib/useLoad";
import type { MessageKey } from "../i18n";
import { paths, useNav } from "../router";

type EntitySummary = components["schemas"]["EntitySummary"];

const GROUPS: { id: string; icon: IconName; groups: string[]; key: MessageKey }[] = [
  { id: "person", icon: "person", groups: ["PERSON", "ORG"], key: "case.group.person" },
  { id: "phone", icon: "phone", groups: ["PHONE"], key: "case.group.phone" },
  { id: "account", icon: "bank", groups: ["ACCOUNT", "UPI"], key: "case.group.account" },
  { id: "vehicle", icon: "vehicle", groups: ["VEHICLE"], key: "case.group.vehicle" },
];

/** A UPI ID ("name@bank") is stored as a phone but is not one: no phone icon, and the row says what it is (T-016). */
const isUpi = (item: EntitySummary): boolean => item.group === "UPI";

/** O3: the four groups of items in one case. The rows are the actions, so there is no primary button. */
export function Case({ caseId }: { caseId: string }) {
  const { client, tt, lang } = useApp();
  const { t: shared } = useUi();
  const nav = useNav();
  const [epoch, setEpoch] = useState(0);
  const key = `${caseId}|${epoch}`;
  const [loaded] = useLoad(() => client.listCaseEntities(caseId), key);
  const [tail, setTail] = useState<{
    key: string;
    items: EntitySummary[];
    cursor: string | null;
  }>();
  const [moreFailure, setMoreFailure] = useState<FailureResult>();

  /** Second line of a row. An organisation says so, so the row is not taken for a person. */
  function rowSecondary(item: EntitySummary): string {
    const note =
      item.link_count > 0
        ? tt(item.link_count === 1 ? "case.alsoIn.one" : "case.alsoIn.other", {
            n: item.link_count,
          })
        : item.has_hidden_connection
          ? tt("case.hiddenConnection")
          : tt("case.onlyHere");
    const stop = lang === "hi" ? "।" : ".";
    if (item.type === "ORG") return `${tt("case.org")}${stop} ${note}`;
    return isUpi(item) ? `${tt("case.upiId")}${stop} ${note}` : note;
  }

  const title = titleFor(loaded, tt, (page) => tt("case.title", { number: page.case.case_number }));

  async function showMore(cursor: string, shown: EntitySummary[]) {
    const result = await client.listCaseEntities(caseId, { cursor });
    if (result.kind !== "ok") {
      setMoreFailure(result);
      return;
    }
    setMoreFailure(undefined);
    setTail({ key, items: [...shown, ...result.data.items], cursor: result.data.next_cursor });
  }

  return (
    <Screen title={title}>
      <Await loaded={loaded} onRetry={() => setEpoch((n) => n + 1)}>
        {(page) => {
          const useTail = tail?.key === key;
          const items = useTail ? tail.items : page.items;
          const cursor = useTail ? tail.cursor : page.next_cursor;
          const toCheck = items.filter((item) => item.needs_review);
          return (
            <>
              <p className="tx-body">{tt("case.subtitle")}</p>
              {toCheck.length > 0 ? (
                <section className="tx-section">
                  <h2 className="tx-section__title officer-group">
                    <Icon name="possible" />
                    {tt("case.toCheck", { n: toCheck.length })}
                  </h2>
                  <p className="tx-body">{tt("case.toCheckHelp")}</p>
                  <ul className="officer-list" role="list">
                    {toCheck.map((item) => (
                      <li key={item.entity_id}>
                        <ListRow
                          title={displayValue(item.type, item.display_value)}
                          secondary={isUpi(item) ? tt("case.upiId") : shared(typeKey[item.type])}
                          badge={<span className="officer-count">{tt("case.compare")}</span>}
                          onOpen={() => nav.go(paths.also(item.entity_id))}
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {GROUPS.map((group) => {
                const rows = items.filter((item) => group.groups.includes(item.group ?? item.type));
                const counts = page.counts_by_group ?? page.counts_by_type;
                const counted = group.groups.reduce((sum, type) => sum + (counts?.[type] ?? 0), 0);
                return (
                  <section key={group.id} className="tx-section">
                    <h2 className="tx-section__title officer-group">
                      <Icon name={group.icon} />
                      {tt(group.key, { n: counts ? counted : rows.length })}
                    </h2>
                    {rows.length === 0 ? (
                      <p className="tx-body">
                        {tt(
                          cursor && (!counts || counted > 0) ? "case.groupMore" : "case.groupEmpty",
                        )}
                      </p>
                    ) : (
                      <ul className="officer-list">
                        {rows.map((item) => (
                          <li key={item.entity_id}>
                            <ListRow
                              title={displayValue(item.type, item.display_value)}
                              secondary={rowSecondary(item)}
                              badge={
                                item.needs_review ? (
                                  <Badge icon="pending">{tt("case.pleaseCheck")}</Badge>
                                ) : undefined
                              }
                              onOpen={() => nav.go(paths.item(item.entity_id))}
                            />
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
              {moreFailure ? <FailureView result={moreFailure} /> : null}
              {cursor ? (
                <Button variant="secondary" onClick={() => void showMore(cursor, items)}>
                  {tt("cases.showMore")}
                </Button>
              ) : null}
            </>
          );
        }}
      </Await>
    </Screen>
  );
}
