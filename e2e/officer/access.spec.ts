import { expect, test } from "@playwright/test";

import { signInAdmin, signInOfficer, getToken } from "../lib/auth";
import { getCases } from "../lib/data";
import { en as adminEn } from "../../apps/admin/src/i18n/en";
import { adminOrigin, officerOrigin } from "../lib/origins";

test("T-016: a cross-district case is not disclosed", async ({ page, request, baseURL }) => {
  const jatinToken = await getToken(request, baseURL ?? officerOrigin, "jatin");
  const jatinCases = await getCases(request, baseURL ?? officerOrigin, jatinToken);
  const case201 = jatinCases.find((item) => item.case_number === "C-201");
  if (!case201) throw new Error("Seed case C-201 was not found");
  await page.goto(`/cases/${case201.case_id}`);
  await signInOfficer(page, "asha");
  await expect(page.getByText("Not found", { exact: true }).first()).toBeVisible();
  const body = await page.locator("body").innerText();
  expect(body).not.toContain("C-201");
  expect(body).not.toContain("Rajesh Bhardwaj");
  expect(body).not.toContain("Mamta Malhotra");
  expect(body).not.toContain("Irfan bhai");
});

test("T-017: a junior officer is refused the admin app", async ({ page }) => {
  await page.goto(adminOrigin);
  await signInAdmin(page, "asha");
  await expect(page.getByText(adminEn["shell.notForRole"])).toBeVisible();
});
