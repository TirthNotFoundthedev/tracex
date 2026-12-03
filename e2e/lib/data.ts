import type { APIRequestContext } from "@playwright/test";

export interface SeedCase {
  case_id: string;
  case_number: string;
  title: string;
}

export interface SeedEntity {
  entity_id: string;
  type: "PERSON" | "PHONE" | "ACCOUNT" | "ORG" | "VEHICLE";
  display_value: string;
  link_count: number;
  has_hidden_connection: boolean;
}

export interface ReviewQueueItem {
  link_id: string;
  score: number;
  state: string;
  allowed_actions: string[];
  main_reason: { template_key: string; params: Record<string, string> };
  ends: [{ case: { case_number: string } }, { case: { case_number: string } }];
}

export interface PendingChange {
  change_id: string;
  change_hash: string;
  kind: string;
  state: string;
  new_value: Record<string, unknown>;
}

export async function getCases(
  request: APIRequestContext,
  baseURL: string,
  token: string,
): Promise<SeedCase[]> {
  const response = await request.get(`${baseURL}/api/cases?limit=100`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok()) throw new Error(`Case list failed: ${response.status()}`);
  const body = (await response.json()) as { items: SeedCase[] };
  return body.items;
}

export async function getCaseEntities(
  request: APIRequestContext,
  baseURL: string,
  token: string,
  caseId: string,
): Promise<SeedEntity[]> {
  const response = await request.get(
    `${baseURL}/api/cases/${encodeURIComponent(caseId)}/entities?limit=100`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok()) throw new Error(`Case entities failed: ${response.status()}`);
  const body = (await response.json()) as { items: SeedEntity[] };
  return body.items;
}

export async function getReviewQueue(
  request: APIRequestContext,
  baseURL: string,
  token: string,
  state: "SUGGESTED" | "UNDONE" = "SUGGESTED",
): Promise<{ items: ReviewQueueItem[]; total: number }> {
  const query = new URLSearchParams({
    state,
    limit: "100",
    sort: "score",
    order: "desc",
  });
  const response = await request.get(`${baseURL}/api/review-queue?${query}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok()) throw new Error(`Review queue failed: ${response.status()}`);
  const body = (await response.json()) as { items: ReviewQueueItem[]; total: number };
  return body;
}

export async function getPendingChanges(
  request: APIRequestContext,
  baseURL: string,
  token: string,
): Promise<PendingChange[]> {
  const response = await request.get(`${baseURL}/api/pending-changes?state=PENDING&limit=100`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok()) throw new Error(`Pending changes failed: ${response.status()}`);
  const body = (await response.json()) as { items: PendingChange[] };
  return body.items;
}
