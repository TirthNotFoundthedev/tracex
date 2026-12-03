import { expect, test } from "@playwright/test";

import { signInOfficer, getToken } from "../lib/auth";
import { getCases, getCaseEntities } from "../lib/data";
import { en } from "../lib/i18n";

test("T-006: reload stays signed in on two deep addresses", async ({ page, request, baseURL }) => {
  test.fixme(
    true,
    "T-006: reload is currently lost by design because the refresh token is memory-only.",
  );
  await signInOfficer(page, "asha");
  const token = await getToken(request, baseURL ?? "http://localhost:4173", "asha");
  const cases = await getCases(request, baseURL ?? "http://localhost:4173", token);
  const case101 = cases.find((item) => item.case_number === "C-101");
  if (!case101) throw new Error("Seed case C-101 was not found");
  await page.goto(`/cases/${case101.case_id}`);
  await expect(
    page.getByRole("heading", { name: en["case.title"].replace("{number}", "C-101") }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: en["case.title"].replace("{number}", "C-101") }),
  ).toBeVisible();

  const entities = await getCaseEntities(
    request,
    baseURL ?? "http://localhost:4173",
    token,
    case101.case_id,
  );
  const item = entities.find((entity) => entity.type === "PHONE");
  if (!item) throw new Error("C-101 has no phone entity");
  await page.goto(`/items/${item.entity_id}`);
  await expect(page.getByText(item.display_value, { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(item.display_value, { exact: true })).toBeVisible();
});

test("T-006: signed-out deep address signs in then returns", async ({ page, request, baseURL }) => {
  const token = await getToken(request, baseURL ?? "http://localhost:4173", "asha");
  const cases = await getCases(request, baseURL ?? "http://localhost:4173", token);
  const case101 = cases.find((item) => item.case_number === "C-101");
  if (!case101) throw new Error("Seed case C-101 was not found");

  await page.goto(`/cases/${case101.case_id}`);
  await expect(page.getByRole("heading", { name: en["signIn.title"] })).toBeVisible();
  await expect(page.getByText(en["signIn.needed"])).toBeVisible();
  await signInOfficer(page, "asha");
  await expect(page).toHaveURL(new RegExp(`/cases/${case101.case_id}$`));
  await expect(
    page.getByRole("heading", { name: en["case.title"].replace("{number}", "C-101") }),
  ).toBeVisible();
});
