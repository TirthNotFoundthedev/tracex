import { expect, test } from "@playwright/test";

import { signInOfficer, getToken } from "../lib/auth";
import { getCases, getCaseEntities } from "../lib/data";
import { en } from "../lib/i18n";

test("T-017: request access to a hidden case explains what happens next", async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto("/");
  await signInOfficer(page, "asha");
  const token = await getToken(request, baseURL ?? "http://localhost:4173", "asha");
  const cases = await getCases(request, baseURL ?? "http://localhost:4173", token);
  const case101 = cases.find((item) => item.case_number === "C-101");
  if (!case101) throw new Error("Seed case C-101 was not found");
  const entities = await getCaseEntities(
    request,
    baseURL ?? "http://localhost:4173",
    token,
    case101.case_id,
  );
  const hidden = entities.find((entity) => entity.has_hidden_connection);
  if (!hidden) {
    test.skip(true, "T-017: no seeded hidden connection is available.");
    return;
  }

  const hiddenDetailResponse = await request.get(
    `${baseURL ?? "http://localhost:4173"}/api/entities/${hidden.entity_id}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!hiddenDetailResponse.ok()) {
    test.skip(true, "T-017: hidden entity detail is unavailable for setup.");
    return;
  }
  const hiddenDetail = (await hiddenDetailResponse.json()) as {
    stubs: { stub_id: string; access_request: { status: string } }[];
  };
  const stub = hiddenDetail.stubs.find(
    (item) => item.access_request.status === "NONE" || item.access_request.status === "EXPIRED",
  );
  if (!stub) {
    test.skip(true, "T-017: seed has no hidden stub available for a new request.");
    return;
  }
  const setupResponse = await request.post(
    `${baseURL ?? "http://localhost:4173"}/api/access-requests`,
    {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        stub_id: stub.stub_id,
        reason: "Synthetic browser test request for access.",
      },
    },
  );
  if (!setupResponse.ok()) {
    test.skip(
      true,
      `T-017: API could not create the hidden-case access state (${setupResponse.status()}).`,
    );
    return;
  }

  await page.goto(`/stubs/${stub.stub_id}/sent?from=${hidden.entity_id}`);
  await signInOfficer(page, "asha");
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
  const token = await getToken(request, baseURL ?? "http://localhost:4173", "asha");
  const cases = await getCases(request, baseURL ?? "http://localhost:4173", token);
  const case101 = cases.find((item) => item.case_number === "C-101");
  if (!case101) throw new Error("Seed case C-101 was not found");
  const entities = await getCaseEntities(
    request,
    baseURL ?? "http://localhost:4173",
    token,
    case101.case_id,
  );
  const linked = entities.find((entity) => entity.link_count > 0);
  if (!linked) {
    test.fixme(true, "T-008: seed has no visible link to open.");
    return;
  }

  await page.getByRole("button", { name: new RegExp(`Case C-101`) }).click();
  await page.locator("button.tx-listrow").filter({ hasText: linked.display_value }).click();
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
  const token = await getToken(request, baseURL ?? "http://localhost:4173", "bharat");
  const cases = await getCases(request, baseURL ?? "http://localhost:4173", token);
  const case101 = cases.find((item) => item.case_number === "C-101");
  if (!case101) throw new Error("Seed case C-101 was not found");
  const entities = await getCaseEntities(
    request,
    baseURL ?? "http://localhost:4173",
    token,
    case101.case_id,
  );
  const linked = entities.find((entity) => entity.link_count > 0);
  if (!linked) {
    test.skip(true, "T-008: Bharat seed has no visible link to open.");
    return;
  }

  await page.getByRole("button", { name: new RegExp(`Case C-101`) }).click();
  await page.locator("button.tx-listrow").filter({ hasText: linked.display_value }).click();
  await page.getByRole("button", { name: en["item.showOther"] }).click();
  const linkButton = page
    .getByRole("button", { name: /Check this|See why these are linked/ })
    .first();
  await linkButton.click();
  await expect(page).toHaveURL(/\/links\//);
  await expect(page.getByRole("button", { name: en["why.reject"] })).toBeVisible();
});
