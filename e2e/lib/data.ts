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
