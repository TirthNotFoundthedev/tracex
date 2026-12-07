import { expect, test } from "@playwright/test";

import { getToken, signInAdmin } from "../lib/auth";
import { en } from "../../apps/admin/src/i18n/en";
import { adminOrigin } from "../lib/origins";

test("a senior outside the district cannot see or approve its pending change by URL", async ({
  page,
  request,
  baseURL,
}) => {
  const url = baseURL ?? adminOrigin;
  const adminToken = await getToken(request, url, "hari");
  const jurisdictionsResponse = await request.get(`${url}/api/jurisdictions`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  if (!jurisdictionsResponse.ok()) {
    throw new Error(`Jurisdiction list failed: ${jurisdictionsResponse.status()}`);
  }
  const jurisdictions = (await jurisdictionsResponse.json()) as {
    items: { districts: { district_id: string; name: string }[] }[];
  };
  const lakeside = jurisdictions.items
    .flatMap((state) => state.districts)
    .find((district) => district.name === "Lakeside");
  if (!lakeside) throw new Error("Seed district Lakeside was not found");

  const suffix = Date.now().toString(36);
  const username = `scope${suffix}`;
  const displayName = `Scope Walk ${suffix}`;
  const proposal = await request.post(`${url}/api/pending-changes`, {
    headers: { Authorization: `Bearer ${adminToken}` },
    data: {
      kind: "USER_CREATE",
      new_value: {
        username,
        display_name: displayName,
        role: "JUNIOR",
        district_id: lakeside.district_id,
      },
    },
  });
  expect(proposal.status()).toBe(201);
  const change = (await proposal.json()) as { change_id: string; change_hash: string };

  await page.goto("/approvals");
  await signInAdmin(page, "deepak");
  await expect(page.getByRole("heading", { level: 2, name: en["approvals.title"] })).toBeVisible();
  await page.getByRole("button", { name: en["approvals.tab.changes"] }).click();
  // The list has loaded when it shows a data row or its empty message; only then is an absent
  // forbidden row evidence. Without this wait a slow list would pass the check unseen.
  await expect(
    page
      .getByRole("row")
      .nth(1)
      .or(page.getByText(en["approvals.change.empty"]))
      .or(page.getByText(en["approvals.change.emptyState"])),
  ).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: displayName })).toHaveCount(0);

  const seniorToken = await getToken(request, url, "deepak");
  const detail = await request.get(`${url}/api/pending-changes/${change.change_id}`, {
    headers: { Authorization: `Bearer ${seniorToken}` },
  });
  expect(detail.status()).toBe(404);
  const approval = await request.post(`${url}/api/pending-changes/${change.change_id}/approve`, {
    headers: { Authorization: `Bearer ${seniorToken}` },
    data: { change_hash: change.change_hash },
  });
  expect(approval.status()).toBe(404);
});
