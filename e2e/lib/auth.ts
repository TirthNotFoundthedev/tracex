import type { APIRequestContext, Page } from "@playwright/test";

import { en } from "../../apps/officer/src/i18n/en";
import { en as adminEn } from "../../apps/admin/src/i18n/en";
import { seedPasswords } from "./seed";

export type SeedOfficer = keyof typeof seedPasswords;

export async function signInOfficer(page: Page, username: SeedOfficer): Promise<void> {
  await page.getByRole("heading", { name: en["signIn.title"] }).waitFor({ state: "visible" });
  await page.getByRole("textbox", { name: en["signIn.userId"] }).fill(username);
  await page.getByLabel(en["signIn.password"]).fill(seedPasswords[username]);
  await page.getByRole("button", { name: en["signIn.submit"] }).click();
  await page.getByRole("heading", { name: en["signIn.title"] }).waitFor({ state: "hidden" });
}

export async function signInAdmin(page: Page, username: SeedOfficer): Promise<void> {
  await page.getByRole("textbox", { name: adminEn["signIn.userId"] }).fill(username);
  await page.getByLabel(adminEn["signIn.password"]).fill(seedPasswords[username]);
  await page.getByRole("button", { name: adminEn["signIn.submit"] }).click();
}

export async function getToken(
  request: APIRequestContext,
  baseURL: string,
  username: SeedOfficer,
): Promise<string> {
  const response = await request.post(`${baseURL}/api/auth/login`, {
    data: { username, password: seedPasswords[username] },
  });
  if (!response.ok()) throw new Error(`Login failed for ${username}: ${response.status()}`);
  const body = (await response.json()) as { access_token: string };
  return body.access_token;
}
