import type { ApiResult } from "@tracex/ui";

import type { OfficerClient } from "../api/client";
import type { components } from "../api/schema";

type AccessRequestItem = components["schemas"]["AccessRequestPage"]["items"][number];
type Status = components["schemas"]["AccessRequestStatus"];

/** More pages than any officer has requests; a cursor that never ends must not loop for ever. */
const MAX_PAGES = 20;

/**
 * All of the officer's own requests with one status. The list is paged, so reading only the first page would
 * hide an active approval or a written refusal that sits behind a page of older ones. If any page fails the
 * whole read fails: a partial list would look like a complete one.
 */
export async function listAllMine(
  client: OfficerClient,
  status: Status,
): Promise<ApiResult<AccessRequestItem[]>> {
  const items: AccessRequestItem[] = [];
  let cursor: string | null | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await client.listAccessRequests({
      scope: "mine",
      status,
      ...(cursor ? { cursor } : {}),
    });
    if (result.kind !== "ok") return result;
    items.push(...result.data.items);
    cursor = result.data.next_cursor;
    if (!cursor) return { kind: "ok", data: items };
  }
  return { kind: "serverError" };
}
