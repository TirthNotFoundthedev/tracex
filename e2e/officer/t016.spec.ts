import { expect, test } from "@playwright/test";

import { getToken } from "../lib/auth";
import { getCases, getCaseEntities } from "../lib/data";
import { en } from "../lib/i18n";
import { seedPasswords } from "../lib/seed";

test("T-016: case list, UPI icon, wrong password and history", async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto("/cases");
  await page.getByRole("textbox", { name: en["signIn.userId"] }).fill("asha");
  await page.getByLabel(en["signIn.password"]).fill("wrong-password");
  await page.getByRole("button", { name: en["signIn.submit"] }).click();
  await expect(page.getByText(en["signIn.error"])).toBeVisible();
  await page.getByRole("textbox", { name: en["signIn.userId"] }).fill("asha");
  await page.getByLabel(en["signIn.password"]).fill(seedPasswords.asha);
  await page.getByRole("button", { name: en["signIn.submit"] }).click();
  await expect(page.getByRole("heading", { name: en["cases.title"] })).toBeVisible();
  await expect(page.getByRole("button", { name: en["nav.back"] })).toHaveCount(0);

  const token = await getToken(request, baseURL ?? "http://localhost:4173", "asha");
  const cases = await getCases(request, baseURL ?? "http://localhost:4173", token);
  const case101 = cases.find((item) => item.case_number === "C-101");
  if (!case101) throw new Error("Seed case C-101 was not found");
  await page.getByRole("button", { name: new RegExp(`Case C-101`) }).click();
  await expect(
    page.getByRole("heading", { name: en["case.title"].replace("{number}", "C-101") }),
  ).toBeVisible();

  const entities = await getCaseEntities(
    request,
    baseURL ?? "http://localhost:4173",
    token,
    case101.case_id,
  );
  const upi = entities.find(
    (entity) => entity.type === "PHONE" && entity.display_value.includes("@"),
  );
  const phone = entities.find(
    (entity) => entity.type === "PHONE" && !entity.display_value.includes("@"),
  );
  if (!upi) throw new Error("C-101 has no UPI entity");
  if (!phone) throw new Error("C-101 has no phone entity");

  const upiRow = page.locator("button.tx-listrow").filter({ hasText: upi.display_value });
  await expect(upiRow).toBeVisible();
  await expect(upiRow.locator("svg").first()).toHaveClass(/lucide-landmark/);
  await expect(upiRow.locator("svg").first()).not.toHaveClass(/lucide-phone/);

  const phoneRow = page.locator("button.tx-listrow").filter({ hasText: phone.display_value });
  await expect(phoneRow.locator("svg").first()).toHaveClass(/lucide-phone/);

  await phoneRow.click();
  await expect(page).toHaveURL(new RegExp(`/items/${phone.entity_id}$`));
  await page.getByRole("button", { name: en["item.showOther"] }).click();
  await expect(page).toHaveURL(new RegExp(`/items/${phone.entity_id}/also$`));
  const linkButton = page
    .getByRole("button", {
      name: /Check this|See why these are linked/,
    })
    .first();
  await linkButton.click();
  await expect(page).toHaveURL(/\/links\//);

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/items/${phone.entity_id}/also$`));
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/items/${phone.entity_id}$`));
  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`/items/${phone.entity_id}/also$`));
  await page.goForward();
  await expect(page).toHaveURL(/\/links\//);
});
