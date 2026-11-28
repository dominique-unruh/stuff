/** Scanning QR codes with a (fake) camera that shows a QR code. */
import { test, expect } from "@playwright/test";
import { login, createItem, expectSnackbar, qrVideo, T, CONTEXT } from "./helpers.ts";

const CODE = "box-QR7xKp";

test.use({
  launchOptions: {
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${qrVideo(CODE)}`],
  },
});

test("scanning an unknown code offers to create an item with it; scanning again finds it", async ({ page }) => {
  await login(page);
  await expect(T(page, "search-input")).toHaveValue(`code:${encodeURIComponent(`QR_CODE:${CODE}`)} `, { timeout: 15000 });
  await T(page, "create-with-code").click();
  await page.getByRole("button", { name: "Cancel" }).last().click();
  await expect(T(page, "code-chip")).toHaveText(`QR_CODE:${CODE}`);
  await T(page, "name-input").fill("Scanned box");
  await T(page, "save").click();
  await expectSnackbar(page, "Saved");
  await expect(T(page, "item-name")).toHaveText("Scanned box");
  await page.goto(`${CONTEXT}/#search`);
  await page.reload();
  await expect(T(page, "item-card").filter({ hasText: "Scanned box" })).toBeVisible({ timeout: 15000 });
  await expect(T(page, "item-card")).toHaveCount(1);
});

test("pack mode: scanned item is put into the container", async ({ page }) => {
  await login(page);
  const { item: container } = await createItem(page, { name: "Moving box" });
  const { item } = await createItem(page, { name: "Book", codes: [`UNKNOWN:${CODE}`] });
  await page.goto(`${CONTEXT}/#item/${container.id}`);
  await T(page, "pack").click();
  await expect(T(page, "pack-page")).toBeVisible();
  await expect(T(page, "packed-list")).toContainText("Book", { timeout: 15000 });
  await expectSnackbar(page, "Put Book inside");
  await T(page, "pack-done").click();
  await expect(T(page, "contents")).toContainText("Inside (1)");
  await T(page, "contents").getByTestId("item-card").click();
  await expect(T(page, "item-name")).toHaveText("Book");
  expect(page.url()).toContain(`#item/${item.id}`);
  await expect(T(page, "location-path")).toHaveText("Moving box");
});

test("adding a code to an item by scanning", async ({ page }) => {
  await login(page);
  const { item } = await createItem(page, { name: "Drill" });
  await page.goto(`${CONTEXT}/#item/${item.id}`);
  await T(page, "edit").click();
  await page.getByRole("button", { name: "Scan code" }).click();
  await expect(T(page, "code-chip")).toHaveText(`QR_CODE:${CODE}`, { timeout: 15000 });
  await T(page, "save").click();
  await expectSnackbar(page, "Saved");
  await expect(T(page, "code-chip")).toHaveText(`QR_CODE:${CODE}`);
});

test("taking a photo with the camera", async ({ page }) => {
  await login(page);
  await T(page, "new-item").click();
  // Camera dialog opens automatically for new items
  await expect(page.getByRole("button", { name: "Take photo" })).toBeEnabled({ timeout: 15000 });
  await page.getByRole("button", { name: "Take photo" }).click();
  await expect(T(page, "item-editor").getByTestId("photo-strip").locator("img")).toHaveCount(1);
  await T(page, "name-input").fill("Photographed");
  await T(page, "save").click();
  await expectSnackbar(page, "Saved");
  const img = T(page, "item-view").getByTestId("photo-strip").locator("img");
  await expect(img).toHaveAttribute("src", /\/files\/.*\/photo-.*\.jpg$/);
  expect(await img.evaluate(e => (e as HTMLImageElement).naturalWidth)).toBeGreaterThan(50);
});

test("New on the search page takes a photo with the running scanner camera", async ({ page }) => {
  await login(page);
  await expect(T(page, "qr-scanner").locator("video")).toBeVisible();
  // Wait until the camera delivers pictures
  await expect.poll(() => T(page, "qr-scanner").locator("video").evaluate(v => (v as HTMLVideoElement).videoWidth)).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  await T(page, "new-item").click();
  await expect(T(page, "item-editor").getByTestId("photo-strip").locator("img")).toHaveCount(1);
  // No camera dialog
  await expect(page.getByRole("button", { name: "Take photo" })).toHaveCount(0);
  await T(page, "name-input").fill("Snapshot item");
  await T(page, "save").click();
  await expectSnackbar(page, "Saved");
  await expect(T(page, "item-view").getByTestId("photo-strip").locator("img")).toHaveAttribute("src", /photo-.*\.jpg$/);
});
