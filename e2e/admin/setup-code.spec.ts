import { expect, test } from "@playwright/test";

import { getToken, signInAdmin } from "../lib/auth";
import { getPendingChanges } from "../lib/data";
import { en as adminEn } from "../../apps/admin/src/i18n/en";
import { en as officerEn } from "../../apps/officer/src/i18n/en";
import { adminOrigin, officerOrigin } from "../lib/origins";

test("T-014: the approving senior alone gets the setup code for a new user", async ({
  page,
  context,
  request,
  baseURL,
}) => {
  const suffix = Date.now().toString(36);
  // Long on purpose: a sign-in name has no spaces, so it must wrap at 375px (TIR-23).
  const username = `walk${suffix}`.padEnd(60, "x");
  const displayName = `Walk User ${suffix}`;
  const url = baseURL ?? adminOrigin;
  const consoleOutput: string[] = [];
  page.on("console", (message) => consoleOutput.push(message.text()));
  const approverPage = await context.newPage();
  approverPage.on("console", (message) => consoleOutput.push(message.text()));

  await page.goto("/users");
  await signInAdmin(page, "hari");
  // The top bar shows an h1 with this name. The page shows an h2 with the same name once it loads.
  // Match the page h2 so the check holds while the page loads and after.
  await expect(page.getByRole("heading", { level: 2, name: adminEn["users.title"] })).toBeVisible();
  await page.getByRole("button", { name: adminEn["users.add"] }).click();
  await page.getByLabel(adminEn["users.field.name"]).fill(displayName);
  await page.getByLabel(adminEn["users.field.userId"]).fill(username);
  await page
    .getByLabel(adminEn["users.field.role"])
    .selectOption({ label: adminEn["users.role.investigator"] });
  await page
    .getByLabel(adminEn["users.field.area"])
    .selectOption({ label: "Rivergate (Northvale)" });
  await page.getByRole("button", { name: adminEn["users.save"] }).click();
  await expect(page.getByText(adminEn["approvals.sent"])).toBeVisible();

  const approverToken = await getToken(request, url, "meena");
  const changes = await getPendingChanges(request, url, approverToken);
  const change = changes.find(
    (item) =>
      item.kind === "USER_CREATE" &&
      item.state === "PENDING" &&
      item.new_value.username === username,
  );
  if (!change) throw new Error(`Pending user creation for ${username} was not found`);

  await approverPage.goto("/approvals");
  await signInAdmin(approverPage, "meena");
  await expect(
    approverPage.getByRole("heading", { level: 2, name: adminEn["approvals.title"] }),
  ).toBeVisible();
  await approverPage.getByRole("button", { name: adminEn["approvals.tab.changes"] }).click();
  const changeRow = approverPage.getByRole("row").filter({ hasText: displayName });
  await expect(changeRow).toBeVisible();
  await changeRow.getByRole("button").click();
  await approverPage.getByRole("button", { name: adminEn["approvals.approve"] }).click();
  await approverPage.getByRole("button", { name: adminEn["approvals.approve.yes"] }).click();

  const codeElement = approverPage.locator(".admin-setup__code");
  await expect(codeElement).toBeVisible();
  const setupCode = (await codeElement.innerText()).trim();
  await approverPage.setViewportSize({ width: 375, height: 812 });
  // The Proposed box holds the long sign-in name, so it must be on screen when we measure.
  const proposed = approverPage
    .locator(".admin-compare__side")
    .filter({ has: approverPage.getByRole("heading", { name: adminEn["approvals.newValue"] }) });
  await expect(proposed.getByText(username)).toBeVisible();
  const phone = await approverPage.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    boxes: [...document.querySelectorAll<HTMLElement>(".admin-compare__side")].map((box) => ({
      scrollWidth: box.scrollWidth,
      clientWidth: box.clientWidth,
    })),
  }));
  expect(phone.scrollWidth).toBeLessThanOrEqual(phone.innerWidth);
  expect(phone.boxes.length).toBe(2);
  for (const box of phone.boxes) expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth);
  await approverPage.setViewportSize({ width: 1280, height: 720 });
  expect(setupCode).not.toBe("");
  await expect(page.getByText(setupCode, { exact: true })).toHaveCount(0);
  expect(page.url()).not.toContain(setupCode);
  expect(approverPage.url()).not.toContain(setupCode);
  expect(consoleOutput.join("\n")).not.toContain(setupCode);
  const adminStorage = await approverPage.evaluate(() =>
    JSON.stringify({
      local: Object.entries(localStorage),
      session: Object.entries(sessionStorage),
    }),
  );
  expect(adminStorage).not.toContain(setupCode);

  // T-019: the code stays when the approver leaves by "Back to the list" or by the menu.
  await expect(
    approverPage.getByRole("button", { name: adminEn["approvals.setup.dismiss"] }),
  ).toBeVisible();
  await approverPage.getByRole("button", { name: adminEn["state.backToList"] }).click();
  await expect(codeElement).toHaveText(setupCode);
  const menu = approverPage.locator("nav.tx-sidenav");
  await menu.getByRole("button", { name: adminEn["nav.audit"] }).click();
  await menu.getByRole("button", { name: adminEn["nav.approvals"] }).click();
  await expect(codeElement).toHaveText(setupCode);
  expect(approverPage.url()).not.toContain(setupCode);

  await page.goto(officerOrigin);
  await expect(page.getByRole("heading", { name: officerEn["signIn.title"] })).toBeVisible();
  await page.getByRole("button", { name: officerEn["signIn.setPassword"] }).click();
  await expect(page.getByRole("heading", { name: officerEn["setup.title"] })).toBeVisible();
  await page.getByLabel(officerEn["setup.userId"]).fill(username);
  await page.getByLabel(officerEn["setup.code"]).fill(setupCode);
  const password = `E2ePass-${Date.now()}-Complex!`;
  await page.getByLabel(officerEn["setup.newPassword"]).fill(password);
  await page.getByRole("button", { name: officerEn["setup.submit"] }).click();
  await expect(page.getByText(officerEn["setup.done"])).toBeVisible();

  await page.getByLabel(officerEn["signIn.userId"]).fill(username);
  await page.getByLabel(officerEn["signIn.password"]).fill(password);
  await page.getByRole("button", { name: officerEn["signIn.submit"] }).click();
  await expect(page.getByRole("heading", { name: officerEn["cases.title"] })).toBeVisible();

  await approverPage.getByRole("button", { name: adminEn["approvals.setup.dismiss"] }).click();
  await expect(codeElement).toHaveCount(0);

  const browserStorage = await page.evaluate(() =>
    JSON.stringify({
      local: Object.entries(localStorage),
      session: Object.entries(sessionStorage),
    }),
  );
  expect(browserStorage).not.toContain(setupCode);
  const cookies = await context.cookies([adminOrigin, officerOrigin]);
  expect(JSON.stringify(cookies)).not.toContain(setupCode);
  expect(consoleOutput.join("\n")).not.toContain(setupCode);
});
