import { useCallback, useEffect, useRef, useState } from "react";

import type { OfficerClient } from "../api/client";
import type { FailureResult } from "../api/resultKeys";
import type { components } from "../api/schema";

type LinkSummary = components["schemas"]["LinkSummary"];
type EntityDetail = components["schemas"]["EntityDetail"];

const PAGE = 50;
const SHOWN_STATES = new Set(["AUTO", "SUGGESTED", "CONFIRMED"]);

export interface EntityLinks {
  /** The links of the entity read, then any pages loaded after them; one row per link id. */
  links: LinkSummary[];
  /** Another page can be loaded, or the last one failed and can be tried again. */
  hasMore: boolean;
  loading: boolean;
  failure: FailureResult | undefined;
  loadMore: () => void;
}

/**
 * The entity read holds at most 50 links, newest first, and `link_count` says how many there are. When there
 * are more, the rest come from the paged list route, which lists the same set (D4 F4). A page that fails is
 * shown with a retry; nothing is dropped silently.
 */
export function useEntityLinks(client: OfficerClient, entity: EntityDetail): EntityLinks {
  const [extra, setExtra] = useState<LinkSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>();
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<FailureResult>();
  const generation = useRef(0);
  const shownCount = entity.links.filter((link) => SHOWN_STATES.has(link.state)).length;
  const truncated = entity.link_count > shownCount;

  const fetchPage = useCallback(
    (after: string | null | undefined) => {
      const mine = generation.current;
      setLoading(true);
      setFailure(undefined);
      void client
        .listLinks({
          entity_id: entity.entity_id,
          limit: PAGE,
          ...(after ? { cursor: after } : {}),
        })
        .then((result) => {
          if (mine !== generation.current) return;
          setLoading(false);
          if (result.kind !== "ok") {
            setFailure(result);
            return;
          }
          setExtra((now) => [...now, ...result.data.items]);
          setCursor(result.data.next_cursor);
        });
    },
    [client, entity.entity_id],
  );

  useEffect(() => {
    generation.current += 1;
    setExtra([]);
    setCursor(undefined);
    setFailure(undefined);
    setLoading(false);
    if (truncated) fetchPage(undefined);
    // A new entity read (a new object) starts again from the first page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity]);

  const seen = new Set(entity.links.map((link) => link.link_id));
  const links = [...entity.links];
  for (const link of extra) {
    if (!seen.has(link.link_id)) {
      seen.add(link.link_id);
      links.push(link);
    }
  }
  return {
    links,
    hasMore: truncated && (cursor === undefined ? failure !== undefined : cursor !== null),
    loading,
    failure,
    loadMore: () => fetchPage(cursor),
  };
}
