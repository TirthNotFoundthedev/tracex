import { expect, test } from "@playwright/test";

import { signInOfficer, getToken } from "../lib/auth";
import { getCases } from "../lib/data";
import { en } from "../lib/i18n";
import { officerOrigin } from "../lib/origins";

test("T-006: reload signs out and returns to the deep case address", async ({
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

  await page.getByRole("button", { name: new RegExp(`Case C-101`) }).click();
  await expect(
    page.getByRole("heading", { name: en["case.title"].replace("{number}", "C-101") }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: en["signIn.title"] })).toBeVisible();
  await signInOfficer(page, "asha");
  await expect(page).toHaveURL(new RegExp(`/cases/${case101.case_id}$`));
  await expect(
    page.getByRole("heading", { name: en["case.title"].replace("{number}", "C-101") }),
  ).toBeVisible();
});

test("T-006: signed-out deep address signs in then returns", async ({ page, request, baseURL }) => {
  const token = await getToken(request, baseURL ?? officerOrigin, "asha");
  const cases = await getCases(request, baseURL ?? officerOrigin, token);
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
