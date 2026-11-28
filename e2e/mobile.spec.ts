import { test, expect } from "@playwright/test";
import { login, createItem, apiCall, T, CONTEXT, PNG_BYTES } from "./helpers.ts";

const PHOTO = `data:image/png;base64,${PNG_BYTES.toString("base64")}`;
const shot = (name: string) => `test-results/mobile/${name}.png`;

/** Phone-size smoke test of the main screens; screenshots in test-results/mobile/ for manual review. */
test("mobile screenshots", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  const { item: house } = await createItem(page, { name: "House" });
  const { item: room } = await createItem(page, { name: "Basement", location: house.id });
  const { item: shelf } = await createItem(page, { name: "Shelf A", location: room.id, photos: [PHOTO] });
  const { item: box } = await createItem(page, {
    name: "Box with Merily's papers", location: shelf.id, photos: [PHOTO, PHOTO],
    description: "<p>Old letters, <b>certificates</b> and photos from the 90s.</p>",
    codes: ["QR_CODE:box-QR7xKp", "EAN_13:4029811454938"],
  });
  await createItem(page, { name: "Woolen gloves", location: box.id, description: "Red, size M" });
  await createItem(page, { name: "Ski goggles with a rather long name that does not fit", location: box.id });
  const { item: trashed } = await createItem(page, { name: "Old phone", location: shelf.id, photos: [PHOTO] });
  await apiCall(page, "POST", `items/${trashed.id}/trash`);

  await page.goto(`${CONTEXT}/#search`);
  await page.reload();
  await page.waitForTimeout(800);
  await page.screenshot({ path: shot("1-search"), fullPage: true });
  await T(page, "search-input").fill("box");
  await page.waitForTimeout(600);
  await page.screenshot({ path: shot("2-search-results"), fullPage: true });

  await page.goto(`${CONTEXT}/#item/${box.id}`);
  await expect(T(page, "item-view")).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: shot("3-item"), fullPage: true });

  await page.goto(`${CONTEXT}/#item/${trashed.id}`);
  await expect(T(page, "in-trash")).toBeVisible();
  await page.screenshot({ path: shot("4-item-in-trash"), fullPage: true });

  await page.goto(`${CONTEXT}/#item/${box.id}`);
  await T(page, "more-actions").click();
  await T(page, "edit").click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: shot("5-edit"), fullPage: true });
  await T(page, "cancel").click();

  await T(page, "put").click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: shot("6-put-dialog"), fullPage: true });
  await page.keyboard.press("Escape");

  await page.goto(`${CONTEXT}/#pack/${box.id}`);
  await page.waitForTimeout(600);
  await page.screenshot({ path: shot("7-pack"), fullPage: true });

  await page.goto(`${CONTEXT}/#item/1`);
  await page.waitForTimeout(400);
  await page.screenshot({ path: shot("8-trash"), fullPage: true });
});

test.describe("touch device", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("scanner collapses while typing so the keyboard does not hide the results", async ({ page }) => {
    await login(page);
    await createItem(page, { name: "Hammer" });
    await page.goto(`${CONTEXT}/#search`);
    await page.reload();
    const scanner = T(page, "qr-scanner");
    await expect(scanner).toBeVisible();
    await T(page, "search-input").tap();
    await expect(scanner).toHaveCount(0);
    await T(page, "search-input").fill("ham");
    await T(page, "search-input").press("Enter");
    // Keyboard closed (field left), scanner stays collapsed, results visible
    await expect(T(page, "search-input")).not.toBeFocused();
    await expect(scanner).toHaveCount(0);
    await expect(T(page, "item-card").filter({ hasText: "Hammer" })).toBeVisible();
    await page.screenshot({ path: shot("9-typing") });
    // Clearing the field brings the scanner back
    await page.getByRole("button", { name: "clear search" }).filter({ visible: true }).tap();
    await expect(scanner).toBeVisible();
    // The camera button also brings it back
    await T(page, "search-input").tap();
    await expect(scanner).toHaveCount(0);
    await T(page, "search-input").fill("x");
    await T(page, "search-input").press("Enter");
    await T(page, "toggle-camera").tap();
    await expect(scanner).toBeVisible();
  });
});
