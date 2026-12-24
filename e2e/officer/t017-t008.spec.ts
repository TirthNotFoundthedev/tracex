import { expect, test } from "@playwright/test";

import { signInOfficer, getToken } from "../lib/auth";
import { getCases, getCaseEntities } from "../lib/data";
import { en } from "../lib/i18n";
import { officerOrigin } from "../lib/origins";

test("T-017: request access to a hidden case explains what happens next", async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto("/");
  await signInOfficer(page, "asha");
  const token = await getToken(request, baseURL ?? officerOrigin, "asha");
  const cases = await getCases(request, baseURL ?? officerOrigin, token);
  const case101 = cases.find((item) => item.case_number === "C-101");
  if (!case101) throw new Error("Seed case C-101 was not found");
  const entities = await getCaseEntities(request, baseURL ?? officerOrigin, token, case101.case_id);
  const hidden = entities.find((entity) => entity.has_hidden_connection);
  if (!hidden) throw new Error("Seed C-101 has no item with a hidden connection (T-017 setup)");

  const hiddenDetailResponse = await request.get(
    `${baseURL ?? officerOrigin}/api/entities/${hidden.entity_id}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  expect(hiddenDetailResponse.ok(), "hidden entity detail must load").toBe(true);
  const hiddenDetail = (await hiddenDetailResponse.json()) as {
    stubs: { stub_id: string; access_request: { status: string } }[];
  };
  const stub = hiddenDetail.stubs.find(
    (item) => item.access_request.status === "NONE" || item.access_request.status === "EXPIRED",
  );
  if (!stub) throw new Error("Seed has no hidden stub without an open request (T-017 setup)");

  // The request is sent through the form, so a broken POST /access-requests fails this walk.
  await page.goto(`/stubs/${stub.stub_id}/ask?from=${hidden.entity_id}`);
  await signInOfficer(page, "asha");
  await page
    .getByLabel(en["access.reasonLabel"])
    .fill("Synthetic browser test request for access.");
  await page.getByRole("button", { name: en["access.send"] }).click();
  await expect(page).toHaveURL(/\/stubs\/[^/]+\/sent/);
  await expect(page.getByText(en["sent.message"])).toBeVisible();
  await expect(page.getByText(en["sent.who"])).toBeVisible();
  await expect(page.getByText(en["sent.where"])).toBeVisible();
  await expect(page.getByText(en["sent.expires"])).toBeVisible();
});

test("T-008: junior link page says who decides instead of offering a choice", async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto("/");
  await signInOfficer(page, "asha");
  const token = await getToken(request, baseURL ?? officerOrigin, "asha");
  const cases = await getCases(request, baseURL ?? officerOrigin, token);
  const case101 = cases.find((item) => item.case_number === "C-101");
  if (!case101) throw new Error("Seed case C-101 was not found");
  const entities = await getCaseEntities(request, baseURL ?? officerOrigin, token, case101.case_id);
  const linked = entities.find((entity) => entity.link_count > 0);
  if (!linked) throw new Error("Seed C-101 has no item with a visible link (T-008 junior)");

  await page.getByRole("button", { name: new RegExp(`Case C-101`) }).click();
  // An item to check is listed at the top as well, so take the row in the item's own group.
  await page.locator("button.tx-listrow").filter({ hasText: linked.display_value }).last().click();
  await page.getByRole("button", { name: en["item.showOther"] }).click();
  const linkButton = page
    .getByRole("button", { name: /Check this|See why these are linked/ })
    .first();
  await linkButton.click();
  await expect(page).toHaveURL(/\/links\//);
  await expect(page.getByText(en["why.cannot.lookOnly"])).toBeVisible();
  await expect(page.getByRole("button", { name: en["why.reject"] })).toHaveCount(0);
});

test("T-008: investigator link page offers not-the-same choice", async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto("/");
  await signInOfficer(page, "bharat");
  const token = await getToken(request, baseURL ?? officerOrigin, "bharat");
  const cases = await getCases(request, baseURL ?? officerOrigin, token);
  const case101 = cases.find((item) => item.case_number === "C-101");
  if (!case101) throw new Error("Seed case C-101 was not found");
  const entities = await getCaseEntities(request, baseURL ?? officerOrigin, token, case101.case_id);
  const linked = entities.find((entity) => entity.link_count > 0);
  if (!linked) throw new Error("Seed C-101 has no item with a visible link (T-008 investigator)");

  await page.getByRole("button", { name: new RegExp(`Case C-101`) }).click();
  // An item to check is listed at the top as well, so take the row in the item's own group.
  await page.locator("button.tx-listrow").filter({ hasText: linked.display_value }).last().click();
  await page.getByRole("button", { name: en["item.showOther"] }).click();
  const linkButton = page
    .getByRole("button", { name: /Check this|See why these are linked/ })
    .first();
  await linkButton.click();
  await expect(page).toHaveURL(/\/links\//);
  await expect(page.getByRole("button", { name: en["why.reject"] })).toBeVisible();
});
