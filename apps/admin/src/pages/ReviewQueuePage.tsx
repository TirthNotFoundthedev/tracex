import {
  Button,
  Checkbox,
  EmptyState,
  Loading,
  Pager,
  Select,
  StrengthBadge,
  Table,
  strengthOf,
} from "@tracex/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { AdminApi } from "../api";
import type { FailureResult } from "../api/resultKeys";
import type { components } from "../api/schema";
import { FailureView } from "../components/FailureView";
import { renderTemplate, groupPhone } from "../explain";
import { dateOnly } from "../format";
import { t, type AnyMessageKey, type Language } from "../i18n";
import { usePageSize } from "../pageSize";
import { LinkPanel } from "./LinkPanel";

type Item = components["schemas"]["ReviewQueueItem"];
type EntityType = components["schemas"]["EntityType"];
type State = "SUGGESTED" | "REJECTED" | "UNDONE";
type SortId = "strength" | "item";

const BASE = "/review";
const SHOW: Record<string, State> = { rejected: "REJECTED", undone: "UNDONE" };
const SHOW_PARAM: Record<State, string | undefined> = {
  SUGGESTED: undefined,
  REJECTED: "rejected",
  UNDONE: "undone",
};
const TYPES: [EntityType, AnyMessageKey][] = [
  ["PERSON", "item.person"],
  ["PHONE", "item.phone"],
  ["ACCOUNT", "item.bank"],
  ["VEHICLE", "item.vehicle"],
  ["ORG", "item.org"],
];
const SORT_API: Record<SortId, "score" | "entity_type"> = {
  strength: "score",
  item: "entity_type",
};

interface ReviewQueuePageProps {
  api: AdminApi;
  lang: Language;
  /** The browser address: the list is `/review`, one link is `/review/{id}`. */
  path: string;
  search: string;
  navigate: (to: string) => void;
}

type Load =
  | { state: "loading" }
  | { state: "failed"; result: FailureResult }
  | {
      state: "ready";
      items: Item[];
      next: string | null;
      /** The API's count for this list; absent when the API leaves it out. */
      total: number | undefined;
    };

function safeDecode(text: string): string | undefined {
  try {
    return decodeURIComponent(text);
  } catch {
    return undefined;
  }
}

/**
 * A3 Review queue. The status switch, the Type and Area filters and the waiting-time filter all live in the
 * page address, so Back returns to them. ADMIN has no queue (D47): the menu hides it and the API answers 404,
 * which shows as the plain not-found state like any link the viewer cannot see (D65).
 */
export function ReviewQueuePage({ api, lang, path, search, navigate }: ReviewQueuePageProps) {
  const params = useMemo(() => new URLSearchParams(search), [search]);
  // An address that does not decode (`/review/%`) names no link; it shows the ordinary not-found view.
  const rawId = path.startsWith(`${BASE}/`) ? path.slice(BASE.length + 1) : undefined;
  const linkId = rawId === undefined ? undefined : safeDecode(rawId);
  const malformed = rawId !== undefined && linkId === undefined;
  const state: State = SHOW[params.get("show") ?? ""] ?? "SUGGESTED";
  const entityType = TYPES.find(([type]) => type === params.get("type"))?.[0];
  const area = params.get("area") ?? undefined;
  const old = params.get("old") === "1" && state === "SUGGESTED";

  // The strongest links come first: the list is read for priority (T-010). "down" is high to low.
  const [sort, setSort] = useState<{ id: SortId; dir: "up" | "down" }>({
    id: "strength",
    dir: "down",
  });
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [places, setPlaces] = useState<{ value: string; label: string }[]>([]);
  const [more, setMore] = useState(false);
  const [moreFailure, setMoreFailure] = useState<FailureResult | undefined>();
  // Each refresh starts a new generation; an answer from an older one is dropped, so a slow answer for
  // an earlier filter never overwrites the list for the current one (also for Show more).
  const generation = useRef(0);

  // Rejected and undone links list newest first.
  const direction = state === "SUGGESTED" ? sort.dir : "down";
  const pageSize = usePageSize();
  const queryFor = useCallback(
    (cursor?: string) => ({
      state,
      limit: pageSize,
      ...(entityType ? { entity_type: entityType } : {}),
      ...(area ? { district_id: area } : {}),
      ...(old ? { waiting_days_min: 7 } : {}),
      sort: state === "SUGGESTED" ? SORT_API[sort.id] : ("waiting_since" as const),
      order: direction === "up" ? ("asc" as const) : ("desc" as const),
      ...(cursor ? { cursor } : {}),
    }),
    [state, entityType, area, old, sort.id, direction, pageSize],
  );

  const refresh = useCallback(async () => {
    const mine = ++generation.current;
    setLoad({ state: "loading" });
    setMore(false);
    setMoreFailure(undefined);
    // Only the open list is read. Count-only reads of the other tabs would write audit rows for links the
    // reviewer never saw (D69, D71); a tab shows its count once it is the open one.
    const list = await api.client.listReviewQueue(queryFor());
    if (mine !== generation.current) return;
    if (list.kind !== "ok") return setLoad({ state: "failed", result: list });
    setLoad({
      state: "ready",
      items: list.data.items,
      next: list.data.next_cursor,
      total: list.data.total,
    });
  }, [api, queryFor]);

  useEffect(() => {
    if (!linkId && !malformed) void refresh();
  }, [refresh, linkId, malformed]);

  useEffect(() => {
    void api.client.listJurisdictions().then((result) => {
      if (result.kind !== "ok") return;
      setPlaces(
        result.data.items.flatMap((s) =>
          s.districts.map((d) => ({ value: d.district_id, label: d.name })),
        ),
      );
    });
  }, [api]);

  const go = (next: { show?: State; type?: string; area?: string; old?: boolean }) => {
    const q = new URLSearchParams();
    const show = SHOW_PARAM[next.show ?? state];
    if (show) q.set("show", show);
    const type = "type" in next ? next.type : entityType;
    if (type) q.set("type", type);
    const place = "area" in next ? next.area : area;
    if (place) q.set("area", place);
    const wait = "old" in next ? next.old : old;
    if (wait && (next.show ?? state) === "SUGGESTED") q.set("old", "1");
    const text = q.toString();
    navigate(text ? `${BASE}?${text}` : BASE);
  };

  const here = search; // keeps the filters when a link is opened and closed again
  const back = () => navigate(`${BASE}${here}`);
  const openLink = (id: string) => navigate(`${BASE}/${encodeURIComponent(id)}${here}`);

  if (malformed) {
    return (
      <div className="admin-page">
        <FailureView result={{ kind: "notFound" }} lang={lang} />
        <div className="admin-actions">
          <Button variant="secondary" onClick={back}>
            {t("queue.backToList", lang)}
          </Button>
        </div>
      </div>
    );
  }

  if (linkId) {
    const ready = load.state === "ready" ? load : undefined;
    const ids = ready?.items.map((item) => item.link_id) ?? [];
    const index = ids.indexOf(linkId);
    return (
      <LinkPanel
        key={linkId}
        api={api}
        lang={lang}
        linkId={linkId}
        {...(index >= 0
          ? {
              position: {
                n: index + 1,
                total: ready?.total ?? ids.length,
                totalKnown: ready?.total !== undefined,
                prevId: ids[index - 1],
                nextId: ids[index + 1],
              },
            }
          : {})}
        onBack={back}
        onOpen={openLink}
      />
    );
  }

  // The open tab shows its count once its list has arrived, and only when no filter narrows the list.
  // Other tabs, a list still loading and a failure show just the word, so a missing answer never reads as
  // "nothing waiting".
  const choice = (which: State, key: AnyMessageKey, plainKey: AnyMessageKey) => (
    <Button
      key={which}
      variant="secondary"
      {...(state === which ? { icon: "confirm" as const } : {})}
      aria-pressed={state === which}
      onClick={() => go({ show: which })}
    >
      {state === which && openTotal !== undefined
        ? t(key, lang, { n: openTotal })
        : t(plainKey, lang)}
    </Button>
  );

  const filtered = Boolean(entityType || area || old);
  const openTotal = load.state === "ready" && !filtered ? load.total : undefined;
  const loadMore = async (cursor: string) => {
    const mine = generation.current;
    setMore(true);
    setMoreFailure(undefined);
    const page = await api.client.listReviewQueue(queryFor(cursor));
    if (mine !== generation.current) return;
    setMore(false);
    // The rows already loaded stay; the failure shows under them.
    if (page.kind !== "ok") return setMoreFailure(page);
    setLoad((now) =>
      now.state === "ready"
        ? {
            ...now,
            items: [...now.items, ...page.data.items],
            next: page.data.next_cursor,
            total: page.data.total ?? now.total,
          }
        : now,
    );
  };

  const typeWord = (item: Item) => {
    const key = TYPES.find(([type]) => type === item.entity_type)?.[1];
    return key ? t(key, lang) : "";
  };
  const valueText = (item: Item, value: string) =>
    item.entity_type === "PHONE" ? groupPhone(value) : value;
  const itemText = (item: Item) => {
    const end = item.ends[0]?.entity;
    return `${typeWord(item)} ${end ? valueText(item, end.display_value) : ""}`.trim();
  };

  const decided = state !== "SUGGESTED";
  const strongCount =
    load.state === "ready"
      ? load.items.filter((row) => strengthOf(row.state, row.band) === "strong").length
      : 0;
  const loadedCount = load.state === "ready" ? load.items.length : 0;
  const columnsFor = () => {
    // Both records of the link, each value with its own case, so a difference shows before the link is opened.
    const item = {
      id: "item",
      header: t("queue.col.records", lang),
      sortable: !decided,
      cell: (r: Item) => (
        <span className="admin-records">
          <span className="admin-records__type">{typeWord(r)}</span>
          {r.ends.map((end) => (
            <span key={end.entity.entity_id} className="admin-records__row">
              <span className="admin-nowrap">{end.case.case_number}</span>
              <span className="admin-records__value">{valueText(r, end.entity.display_value)}</span>
            </span>
          ))}
        </span>
      ),
    };
    if (!decided) {
      return [
        {
          id: "strength",
          header: t("queue.col.strength", lang),
          sortable: true,
          cell: (r: Item) => (
            <StrengthBadge strength={strengthOf(r.state, r.band)} adminScore={r.score} compact />
          ),
        },
        item,
        {
          id: "reason",
          header: t("queue.col.mainReason", lang),
          cell: (r: Item) => {
            const text =
              renderTemplate(r.main_reason.template_key, r.main_reason.params, lang) ?? "";
            return <span className="admin-reason">{text}</span>;
          },
        },
      ];
    }
    // `last_decision` comes with each row (D69), so no row needs a call of its own. The actor is null when the
    // viewer may not know that person (D70): plain wording, never a blank cell and never an id.
    return [
      item,
      {
        id: "by",
        header: t("queue.col.by", lang),
        cell: (r: Item) => r.last_decision?.actor?.display_name ?? t("queue.aPerson", lang),
      },
      {
        id: "decisionReason",
        header: t("queue.col.reason", lang),
        cell: (r: Item) => {
          const text = r.last_decision?.reason_text || t("queue.noReason", lang);
          return <span className="admin-reason">{text}</span>;
        },
      },
      {
        id: "decidedOn",
        header: t(state === "REJECTED" ? "queue.col.rejectedOn" : "queue.col.undoneOn", lang),
        numeric: true,
        cell: (r: Item) => dateOnly(r.last_decision?.at ?? r.updated_at, lang),
      },
    ];
  };

  const summary =
    loadedCount === 0
      ? undefined
      : strongCount > 0
        ? t(strongCount === 1 ? "queue.summary.strong.one" : "queue.summary.strong.many", lang, {
            n: strongCount,
            total: loadedCount,
          })
        : t(loadedCount === 1 ? "queue.summary.none.one" : "queue.summary.none.many", lang, {
            total: loadedCount,
          });

  return (
    <div className="admin-page">
      <div className="admin-toolbar">
        <div className="admin-switch" role="group" aria-label={t("queue.show", lang)}>
          {choice("SUGGESTED", "queue.filter.waiting", "queue.filter.waiting.plain")}
          {choice("REJECTED", "queue.filter.rejected", "queue.filter.rejected.plain")}
          {choice("UNDONE", "queue.filter.undone", "queue.filter.undone.plain")}
        </div>
        <div className="admin-filters">
          <Select
            label={t("queue.filter.type", lang)}
            value={entityType ?? ""}
            options={[
              { value: "", label: t("queue.type.all", lang) },
              ...TYPES.map(([value, key]) => ({ value, label: t(key, lang) })),
            ]}
            onChange={(value) => go({ type: value })}
          />
          <Select
            label={t("queue.filter.area", lang)}
            value={area ?? ""}
            options={[{ value: "", label: t("area.all", lang) }, ...places]}
            onChange={(value) => go({ area: value })}
          />
          {state === "SUGGESTED" ? (
            <Checkbox
              label={t("queue.filter.waitingLong", lang)}
              checked={old}
              onChange={(checked) => go({ old: checked })}
            />
          ) : null}
        </div>
      </div>
      {load.state === "loading" ? <Loading /> : null}
      {load.state === "failed" ? (
        <FailureView result={load.result} lang={lang} onRetry={() => void refresh()} />
      ) : null}
      {load.state === "ready" ? (
        <>
          {decided ? (
            <p className="admin-body">
              {t(state === "REJECTED" ? "queue.rejected.intro" : "queue.undone.intro", lang)}
            </p>
          ) : (
            <div className="admin-sortnote">
              <p className="admin-hint">
                {summary ? <>{summary} </> : null}
                <span data-testid="sort-line">
                  {t(`queue.sorted.${sort.id}.${sort.dir}` as AnyMessageKey, lang)}
                </span>
              </p>
              <p className="admin-hint">{t("queue.levels", lang)}</p>
            </div>
          )}
          {load.items.length === 0 ? (
            <EmptyState
              title={t(
                filtered
                  ? "queue.empty.filtered"
                  : state === "SUGGESTED"
                    ? "queue.empty.waiting"
                    : state === "REJECTED"
                      ? "queue.empty.rejected"
                      : "queue.empty.undone",
                lang,
              )}
              hint=""
              {...(filtered
                ? {
                    action: (
                      <Button
                        variant="secondary"
                        onClick={() => go({ type: "", area: "", old: false })}
                      >
                        {t("queue.clearFilters", lang)}
                      </Button>
                    ),
                  }
                : {})}
            />
          ) : (
            <>
              <Table
                caption={t("queue.title", lang)}
                rows={load.items}
                rowKey={(row) => row.link_id}
                columns={columnsFor()}
                onOpenRow={(row) => openLink(row.link_id)}
                rowName={(row) =>
                  t("queue.rowName", lang, {
                    item: itemText(row),
                    a: row.ends[0]?.case.case_number ?? "",
                    b: row.ends[1]?.case.case_number ?? "",
                  })
                }
                {...(state === "SUGGESTED"
                  ? { sort: { columnId: sort.id, direction: sort.dir } }
                  : {})}
                onSort={(columnId) => {
                  if (state !== "SUGGESTED") return;
                  const id = columnId as SortId;
                  setSort((now) => ({
                    id,
                    dir: now.id === id && now.dir === "up" ? "down" : "up",
                  }));
                }}
              />
              {load.next ? (
                more ? (
                  <Loading />
                ) : (
                  <>
                    {moreFailure ? (
                      <FailureView
                        result={moreFailure}
                        lang={lang}
                        onRetry={() => void loadMore(load.next as string)}
                      />
                    ) : null}
                    {load.total !== undefined ? (
                      <Pager
                        shown={load.items.length}
                        total={load.total}
                        onMore={() => void loadMore(load.next as string)}
                      />
                    ) : (
                      <Button
                        variant="secondary"
                        onClick={() => void loadMore(load.next as string)}
                      >
                        {t("pager.more", lang)}
                      </Button>
                    )}
                  </>
                )
              ) : null}
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
