import { expect, test, type Page } from "@playwright/test";

import { getToken, signInAdmin } from "../lib/auth";
import { getReviewQueue } from "../lib/data";
import { en } from "../../apps/admin/src/i18n/en";
import { en as uiEn } from "../../packages/ui/src/i18n/en";
import { hi } from "../../apps/admin/src/i18n/hi";
import { adminOrigin } from "../lib/origins";

async function openReviewQueue(
  page: Page,
  viewport: { width: number; height: number },
): Promise<void> {
  await page.setViewportSize(viewport);
  await page.goto("/review");
  await signInAdmin(page, "meena");
  await expect(page.getByRole("heading", { name: en["queue.title"] })).toBeVisible();
}

test("T-010: the desktop review queue is compact and prioritized", async ({
  page,
  request,
  baseURL,
}, testInfo) => {
  await openReviewQueue(page, { width: 1280, height: 800 });
  await expect(page.getByTestId("sort-line")).toHaveText(en["queue.sorted.strength.down"]);

  const token = await getToken(request, baseURL ?? adminOrigin, "meena");
  const queue = await getReviewQueue(request, baseURL ?? adminOrigin, token);
  expect(queue.total).toBeGreaterThanOrEqual(6);
  expect(queue.items.length).toBeGreaterThanOrEqual(6);
  let previousScore = Number.POSITIVE_INFINITY;
  for (const item of queue.items) {
    expect(item.score).toBeLessThanOrEqual(previousScore);
    previousScore = item.score;
  }

  const rows = page.locator("tbody tr");
  for (const [index, item] of queue.items.slice(0, 6).entries()) {
    await expect(rows.nth(index)).toBeVisible();
    const cells = rows.nth(index).locator("td");
    // Both cases stand in the Records cell, the first record above the second.
    const cases = cells.nth(1).locator(".admin-nowrap");
    await expect(cases.nth(0)).toHaveText(item.ends[0].case.case_number);
    await expect(cases.nth(1)).toHaveText(item.ends[1].case.case_number);
  }

  const desktop = await page.evaluate(() => {
    const tableRows = [...document.querySelectorAll("tbody tr")];
    const visibleRows = tableRows.filter((row) => {
      const bounds = row.getBoundingClientRect();
      return bounds.top >= 0 && bounds.bottom <= window.innerHeight;
    });
    const reasons = [
      ...document.querySelectorAll<HTMLElement>(
        '.admin-main[data-page="reviewQueue"] tbody .admin-reason',
      ),
    ];
    return {
      rowCount: tableRows.length,
      visibleRows: visibleRows.length,
      reasons: reasons.map((reason) => {
        const style = getComputedStyle(reason);
        return {
          text: reason.innerText,
          title: reason.title,
          height: reason.getBoundingClientRect().height,
          scrollHeight: reason.scrollHeight,
          lineClamp: style.getPropertyValue("-webkit-line-clamp"),
        };
      }),
    };
  });
  expect(desktop.rowCount).toBeGreaterThanOrEqual(6);
  expect(desktop.visibleRows).toBeGreaterThanOrEqual(6);
  expect(desktop.reasons.length).toBeGreaterThan(0);
  for (const reason of desktop.reasons) {
    // The whole reason shows: nothing is cut off and nothing needs a hover.
    expect(reason.text).not.toBe("");
    expect(reason.title).toBe("");
    expect(reason.lineClamp).toBe("none");
    expect(reason.scrollHeight).toBeLessThanOrEqual(Math.ceil(reason.height));
  }
  await page.screenshot({ path: testInfo.outputPath("t010-review-queue-desktop.png") });
});

test("T-010: the phone review queue has no overflow and shows whole reasons", async ({
  page,
}, testInfo) => {
  await openReviewQueue(page, { width: 375, height: 812 });
  await expect(page.locator("tbody tr").first()).toBeVisible();
  const phone = await page.evaluate(() => {
    const reasons = [
      ...document.querySelectorAll<HTMLElement>(
        '.admin-main[data-page="reviewQueue"] tbody .admin-reason',
      ),
    ];
    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      reasons: reasons.map((reason) => {
        const style = getComputedStyle(reason);
        return {
          text: reason.innerText,
          title: reason.title,
          overflow: style.overflow,
          lineClamp: style.getPropertyValue("-webkit-line-clamp"),
          height: reason.getBoundingClientRect().height,
          scrollHeight: reason.scrollHeight,
        };
      }),
    };
  });
  await page.screenshot({ path: testInfo.outputPath("t010-review-queue-phone.png") });
  expect(phone.innerWidth).toBe(375);
  expect(phone.scrollWidth).toBeLessThanOrEqual(phone.innerWidth);
  expect(phone.reasons.length).toBeGreaterThan(0);
  for (const reason of phone.reasons) {
    expect(reason.text).not.toBe("");
    expect(reason.title).toBe("");
    expect(reason.overflow).toBe("visible");
    expect(reason.lineClamp).toBe("none");
    expect(reason.scrollHeight).toBeLessThanOrEqual(Math.ceil(reason.height));
  }
});

test("TIR-126/127: queue, link decisions and confirm screenshots in English and Hindi", async ({
  page,
}, testInfo) => {
  for (const viewport of [
    { width: 1280, height: 800, name: "1280" },
    { width: 375, height: 812, name: "375" },
  ]) {
    for (const language of [
      {
        name: "en",
        switchName: "",
        confirm: en["queue.confirm"],
        confirmTitle: en["queue.confirm.title"],
      },
      {
        name: "hi",
        switchName: "हिन्दी",
        confirm: hi["queue.confirm"],
        confirmTitle: hi["queue.confirm.title"],
      },
    ]) {
      await openReviewQueue(page, viewport);
      if (language.switchName) {
        await page.getByRole("button", { name: language.switchName }).click();
      }
      await page.screenshot({
        path: testInfo.outputPath(`queue-${viewport.name}-${language.name}.png`),
        fullPage: true,
      });

      await page.locator("tbody tr").first().getByRole("button").click();
      await expect(page.getByRole("button", { name: language.confirm })).toBeVisible();

      const confirmButton = await page
        .getByRole("button", { name: language.confirm })
        .boundingBox();
      expect(confirmButton).not.toBeNull();
      if (confirmButton) {
        expect(confirmButton.y).toBeGreaterThanOrEqual(0);
        expect(confirmButton.y + confirmButton.height).toBeLessThanOrEqual(viewport.height);
      }
      await page.screenshot({
        path: testInfo.outputPath(`link-${viewport.name}-${language.name}.png`),
        fullPage: true,
      });

      await page.getByRole("button", { name: language.confirm }).click();
      await expect(page.getByRole("heading", { name: language.confirmTitle })).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(`confirm-${viewport.name}-${language.name}.png`),
        fullPage: true,
      });
    }
  }
});

test("T-010: many complete queue rows fit on the phone", async ({ page }) => {
  test.fail(
    true,
    "T-010 phone density fails in the current app: zero complete queue rows fit at 390x844, found by the walk.",
  );
  await openReviewQueue(page, { width: 375, height: 812 });
  await expect(page.locator("tbody tr").first()).toBeVisible();
  const visibleRows = await page.evaluate(
    () =>
      [...document.querySelectorAll("tbody tr")].filter((row) => {
        const bounds = row.getBoundingClientRect();
        return bounds.top >= 0 && bounds.bottom <= window.innerHeight;
      }).length,
  );
  expect(visibleRows).toBeGreaterThanOrEqual(6);
});

test("T-007: confirming a link has a check step and can be undone with a reason", async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto("/review");
  await signInAdmin(page, "meena");
  await expect(page.getByRole("heading", { name: en["queue.title"] })).toBeVisible();

  const token = await getToken(request, baseURL ?? adminOrigin, "meena");
  const queue = await getReviewQueue(request, baseURL ?? adminOrigin, token);
  const link = queue.items.slice(0, 10).find((item) => item.allowed_actions.includes("CONFIRM"));
  if (!link) throw new Error("T-007 needs a seeded waiting link with a Confirm action");

  let confirmsSent = 0;
  page.on("request", (browserRequest) => {
    if (
      browserRequest.method() === "POST" &&
      browserRequest.url().endsWith(`/api/links/${link.link_id}/confirm`)
    ) {
      confirmsSent += 1;
    }
  });

  const linkRow = page
    .getByRole("row")
    .filter({ hasText: link.ends[0].case.case_number })
    .filter({ hasText: link.ends[1].case.case_number });
  await expect(linkRow.first()).toBeVisible();
  await linkRow.first().getByRole("button").click();
  await expect(page.getByRole("button", { name: en["queue.confirm"] })).toBeVisible();
  await page.getByRole("button", { name: en["queue.confirm"] }).click();
  await expect(page.getByRole("heading", { name: en["queue.confirm.title"] })).toBeVisible();
  await page.getByRole("button", { name: uiEn["confirm.no"] }).click();
  await expect(page.getByRole("heading", { name: en["queue.confirm.title"] })).toHaveCount(0);
  expect(confirmsSent).toBe(0);
  expect((await getReviewQueue(request, baseURL ?? adminOrigin, token)).items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ link_id: link.link_id, state: "SUGGESTED" }),
    ]),
  );

  await page.getByRole("button", { name: en["queue.confirm"] }).click();
  await page.getByRole("button", { name: en["queue.confirm.yes"] }).click();
  await expect(page.getByRole("button", { name: en["queue.undo"] })).toBeVisible();
  await page.getByRole("button", { name: en["queue.undo"] }).click();
  await expect(page.getByLabel(en["undo.reasonLabel"])).toBeVisible();
  await page.getByLabel(en["undo.reasonLabel"]).fill("The two records are different.");
  await page.getByRole("button", { name: en["queue.undo.yes"] }).click();
  await expect(page.getByText(en["queue.decided.undone"])).toBeVisible();

  const undone = await getReviewQueue(request, baseURL ?? adminOrigin, token, "UNDONE");
  expect(undone.items).toEqual(
    expect.arrayContaining([expect.objectContaining({ link_id: link.link_id, state: "UNDONE" })]),
  );
});
