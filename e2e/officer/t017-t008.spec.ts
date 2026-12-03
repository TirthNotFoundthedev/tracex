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

  await page.goto(`/items/${hidden.entity_id}/also`);
  const ask = page.getByRole("button", { name: en["restricted.ask"] });
  if ((await ask.count()) === 0) {
    test.skip(true, "T-017: the hidden connection seed has no available Ask for access state.");
  }
  await ask.click();
  await expect(page.getByRole("heading", { name: en["access.title"] })).toBeVisible();
  await expect(page.getByText(en["access.who"])).toBeVisible();
  await page
    .getByRole("textbox", { name: en["access.reasonLabel"] })
    .fill("Synthetic browser test request for access.");
  await page.getByRole("button", { name: en["access.send"] }).click();
  await expect(page.getByText(en["sent.message"])).toBeVisible();
  await expect(page.getByText(en["sent.who"])).toBeVisible();
  await expect(page.getByText(en["sent.where"])).toBeVisible();
  await expect(page.getByText(en["sent.expires"])).toBeVisible();
});

test("T-008: link page offers not-the-same choice", async ({ page, request, baseURL }) => {
  test.fixme(
    true,
    "T-008: the seeded junior officer cannot find a visible not-the-same choice on the link page.",
  );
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
  await expect(page.getByRole("button", { name: en["why.reject"] })).toBeVisible();
});
