import { test, expect } from "@playwright/test";
import { login, apiCall, createItem, expectSnackbar, PNG_BYTES, CONTEXT, T } from "./helpers.ts";

test("create an item with photo upload, typed code, description; then find and view it", async ({ page }) => {
  await login(page);
  // With the scanner camera off, "New" opens the camera dialog (like the old app); close it.
  // (With the camera on, "New" takes the photo directly, see scan.spec.ts.)
  await T(page, "toggle-camera").click();
  await expect(T(page, "qr-scanner")).toHaveCount(0);
  await T(page, "new-item").click();
  await expect(T(page, "item-editor")).toBeVisible();
  await expect(page.getByRole("button", { name: "Take photo" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).last().click();

  await T(page, "name-input").fill("Roller skates");
  await T(page, "item-editor").getByTestId("photo-upload").setInputFiles({ name: "skates.png", mimeType: "image/png", buffer: PNG_BYTES });
  await expect(T(page, "item-editor").getByTestId("photo-strip").locator("img")).toHaveCount(1);
  await page.getByRole("button", { name: "Type code" }).click();
  await T(page, "manual-code-input").fill("4029811454938");
  await T(page, "manual-code-ok").click();
  await T(page, "description-editor").locator("[contenteditable]").fill("From my favorite grandparent");
  await T(page, "save").click();
  await expectSnackbar(page, "Saved");

  await expect(T(page, "item-view")).toBeVisible();
  await expect(T(page, "item-name")).toHaveText("Roller skates");
  await expect(T(page, "description")).toHaveText("From my favorite grandparent");
  await expect(T(page, "code-chip")).toHaveText("UNKNOWN:4029811454938");
  const img = T(page, "item-view").getByTestId("photo-strip").locator("img");
  await expect(img).toHaveAttribute("src", new RegExp(`^${CONTEXT}/files/.*/photo-.*\\.png$`));
  expect(await img.evaluate(e => (e as HTMLImageElement).naturalWidth)).toBe(2);
  expect(page.url()).toMatch(/#item\/\d+$/);

  // Search finds it (also by code)
  await page.getByRole("link", { name: "search" }).click();
  await T(page, "search-input").fill("roll");
  await expect(T(page, "item-card").filter({ hasText: "Roller skates" })).toBeVisible();
  await T(page, "search-input").fill("4029811");
  await expect(T(page, "item-card")).toHaveCount(1);
  await T(page, "item-card").click();
  await expect(T(page, "item-name")).toHaveText("Roller skates");
});

test("one upload button: images become photos, other files attachments", async ({ page }) => {
  await login(page);
  const { item } = await createItem(page, { name: "Drill" });
  await page.goto(`${CONTEXT}/#item/${item.id}`);
  await T(page, "edit").click();
  await T(page, "item-editor").getByTestId("photo-upload").setInputFiles([
    { name: "drill.png", mimeType: "image/png", buffer: PNG_BYTES },
    { name: "Manual (EN).pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 manual") },
  ]);
  await expect(T(page, "item-editor").getByTestId("photo-strip").locator("img")).toHaveCount(1);
  await expect(T(page, "attachment-chip")).toHaveText("Manual (EN).pdf");
  await T(page, "save").click();
  await expectSnackbar(page, "Saved");
  await expect(T(page, "item-view").getByTestId("photo-strip").locator("img")).toHaveCount(1);
  const link = T(page, "attachment");
  await expect(link).toHaveText("Manual_EN_.pdf");
  const href = await link.getAttribute("href");
  expect(href).toMatch(new RegExp(`^${CONTEXT}/files/.*/${item.id}/Manual_EN_\\.pdf$`));
  const res = await page.request.get(href!);
  expect(await res.text()).toBe("%PDF-1.4 manual");
  // Removing an attachment
  await T(page, "edit").click();
  await T(page, "attachment-chip").locator(".MuiChip-deleteIcon").click();
  await T(page, "save").click();
  await expectSnackbar(page, "Saved");
  await expect(T(page, "attachment")).toHaveCount(0);
});

test("edit, conflict detection, overwrite", async ({ page }) => {
  await login(page);
  const { item } = await createItem(page, { name: "Lamp" });
  await page.goto(`${CONTEXT}/#item/${item.id}`);
  await expect(T(page, "item-name")).toHaveText("Lamp");

  // Simple edit
  await T(page, "edit").click();
  await T(page, "name-input").fill("Desk lamp");
  await T(page, "save").click();
  await expectSnackbar(page, "Saved");
  await expect(T(page, "item-name")).toHaveText("Desk lamp");

  // Start editing, meanwhile the item is changed elsewhere
  await T(page, "edit").click();
  await T(page, "name-input").fill("My edit");
  const current = await apiCall<{ item: Record<string, unknown>; version: string }>(page, "GET", `items/${item.id}`);
  await apiCall(page, "PUT", `items/${item.id}`, { item: { ...current.item, name: "Other device edit" }, baseVersion: current.version });
  await T(page, "save").click();
  await expect(page.getByTestId("conflict-fields")).toBeVisible();
  await expect(page.getByTestId("conflict-fields")).toContainText("Changed elsewhere: name.");
  await expect(page.getByTestId("conflict-fields")).toContainText("Changed in both places: name.");
  // Nothing was overwritten so far
  expect((await apiCall<{ item: { name: string } }>(page, "GET", `items/${item.id}`)).item.name).toBe("Other device edit");
  await T(page, "conflict-overwrite").click();
  await expectSnackbar(page, "Saved");
  await expect(T(page, "item-name")).toHaveText("My edit");
  expect((await apiCall<{ item: { name: string } }>(page, "GET", `items/${item.id}`)).item.name).toBe("My edit");
});

test("conflict: my change is applied on top of a move made elsewhere", async ({ page }) => {
  await login(page);
  const { item: box } = await createItem(page, { name: "Garage box" });
  const { item } = await createItem(page, { name: "Saw" });
  await page.goto(`${CONTEXT}/#item/${item.id}`);
  await T(page, "edit").click();
  await T(page, "name-input").fill("Hand saw");
  // Meanwhile, another device puts the item into the box
  await apiCall(page, "POST", `items/${item.id}/location`, { location: box.id });
  await T(page, "save").click();
  await expect(page.getByTestId("conflict-fields")).toContainText("Changed elsewhere: location.");
  await expect(page.getByTestId("conflict-fields")).toContainText("Changed by you: name.");
  await page.getByTestId("conflict-overwrite").click();
  await expectSnackbar(page, "Saved");
  await expect(T(page, "item-name")).toHaveText("Hand saw");
  await expect(T(page, "location-path")).toHaveText("Garage box");
});

test("failed save keeps the edits and does not claim success", async ({ page }) => {
  await login(page);
  const { item } = await createItem(page, { name: "Robust" });
  await page.goto(`${CONTEXT}/#item/${item.id}`);
  await T(page, "edit").click();
  await T(page, "name-input").fill("Robust edited");
  await page.route("**/api/items/*", route => route.request().method() === "PUT" ? route.abort("failed") : route.continue());
  await T(page, "save").click();
  await expectSnackbar(page, /Failed to save/);
  await expect(page.locator("#notistack-snackbar").filter({ hasText: /^Saved$/ })).toHaveCount(0);
  await expect(T(page, "name-input")).toHaveValue("Robust edited");
  await expect(T(page, "unsaved")).toBeVisible();
  await page.unroute("**/api/items/*");
  await T(page, "save").click();
  await expectSnackbar(page, "Saved");
  await expect(T(page, "item-name")).toHaveText("Robust edited");
});

test("unsaved edits survive navigating away and back; cancel asks", async ({ page }) => {
  await login(page);
  const { item } = await createItem(page, { name: "Chair" });
  await page.goto(`${CONTEXT}/#item/${item.id}`);
  await T(page, "edit").click();
  await T(page, "name-input").fill("Chair (edited)");
  await page.getByRole("link", { name: "search" }).click();
  await expect(T(page, "search-input")).toBeVisible();
  await page.goBack();
  await expect(T(page, "name-input")).toHaveValue("Chair (edited)");
  await T(page, "cancel").click();
  await T(page, "discard").click();
  await expect(T(page, "item-name")).toHaveText("Chair");
});

test("locations: put, path, contents, remove", async ({ page }) => {
  await login(page);
  const { item: room } = await createItem(page, { name: "Basement" });
  await createItem(page, { name: "Box 3", location: room.id });
  const { item: thing } = await createItem(page, { name: "Hammer" });
  await page.goto(`${CONTEXT}/#item/${thing.id}`);
  await T(page, "put").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("search-input").fill("box");
  await dialog.getByTestId("item-card").filter({ hasText: "Box 3" }).click();
  await expectSnackbar(page, "Updated location");
  await expect(T(page, "location-path")).toHaveText("Box 3‹Basement");
  await T(page, "location-path").getByText("Box 3").click();
  await expect(T(page, "item-name")).toHaveText("Box 3");
  await expect(T(page, "contents")).toContainText("Inside (1)");
  await expect(T(page, "contents").getByTestId("item-card")).toHaveText(/Hammer/);
  // Search results show where things are
  await page.getByRole("link", { name: "search" }).click();
  await T(page, "search-input").fill("hammer");
  await expect(T(page, "item-card").filter({ hasText: "Hammer" })).toContainText("in Box 3 ‹ Basement");
});

test("long location paths are truncated to the height of the location picture", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  let location: string | undefined;
  const names = ["House", "Basement", "Shelf", "Box", "Bag", "Very long pocket name", "Another inner pouch", "Tiny case",
    "Wrapping paper", "Small envelope", "Even smaller envelope"];
  for (const name of names) {
    location = (await createItem(page, { name, location })).item.id;
  }
  const { item } = await createItem(page, { name: "Key", location });
  await page.goto(`${CONTEXT}/#item/${item.id}`);
  const path = T(page, "location-path");
  await expect(path).toHaveText([...names].reverse().join("‹"));
  // At most 3 lines (the height of the 64px picture), the rest is cut off with "…"
  expect(await path.evaluate(e => e.clientHeight)).toBeLessThanOrEqual(64);
  expect(await path.evaluate(e => e.scrollHeight > e.clientHeight)).toBe(true);
  // The innermost location is bold
  expect(await path.locator("button").first().evaluate(e => getComputedStyle(e).fontWeight)).toBe("700");
  await T(page, "location").screenshot({ path: "test-results/shots/location-card.png" });
  await page.getByRole("link", { name: "search" }).click();
  await T(page, "search-input").fill("key");
  await expect(T(page, "item-card").filter({ hasText: "Key" })).toContainText("in Even smaller envelope ‹ Small envelope ‹ Wrapping paper ‹ …");
});

test("search preview: lines of the description are separated by spaces", async ({ page }) => {
  await login(page);
  await createItem(page, { name: "Multiline", description: "<p>Line one</p><p>Line two</p><div>Line three<br>Line four</div><ul><li>A</li><li>B</li></ul>" });
  await page.reload();
  await T(page, "search-input").fill("multiline");
  await expect(T(page, "item-card").filter({ hasText: "Multiline" }))
    .toContainText("Line one Line two Line three Line four A B");
});

test("trash: delete, undo, restore, empty", async ({ page }) => {
  await login(page);
  const { item: shelf } = await createItem(page, { name: "Shelf" });
  const { item } = await createItem(page, { name: "Old phone", location: shelf.id });
  await page.goto(`${CONTEXT}/#item/${item.id}`);
  await T(page, "delete").click();
  await expectSnackbar(page, "Moved to trash");
  await expect(T(page, "in-trash")).toBeVisible();
  // Undo from the snackbar
  await page.getByRole("button", { name: "Undo" }).click();
  await expectSnackbar(page, "Undone");
  await expect(T(page, "in-trash")).toHaveCount(0);
  await expect(T(page, "location-path")).toHaveText("Shelf");
  // Delete again, then restore from the trash page
  await T(page, "delete").click();
  await expect(T(page, "in-trash")).toBeVisible();
  await T(page, "trash-button").click();
  await expect(T(page, "item-name")).toHaveText("🗑 Trash");
  await T(page, "contents").getByTestId("item-card").filter({ hasText: "Old phone" }).click();
  await T(page, "restore").click();
  await expectSnackbar(page, "Restored");
  await expect(T(page, "location-path")).toHaveText("Shelf");
  // Not found in normal search when trashed; empty trash deletes permanently
  await T(page, "delete").click();
  await expect(T(page, "in-trash")).toBeVisible();
  await page.getByRole("link", { name: "search" }).click();
  await T(page, "search-input").fill("old phone");
  await expect(T(page, "nothing-found")).toBeVisible();
  await T(page, "trash-button").click();
  await T(page, "empty-trash").click();
  await T(page, "confirm-delete").click();
  await expectSnackbar(page, "Deleted 1 item permanently");
  await expect(T(page, "contents")).toContainText("The trash is empty");
});

test("creating an item inside another, backup download", async ({ page }) => {
  await login(page);
  const { item: box } = await createItem(page, { name: "Toolbox" });
  await page.goto(`${CONTEXT}/#item/${box.id}`);
  await T(page, "new-inside").click();
  await page.getByRole("button", { name: "Cancel" }).last().click();
  await T(page, "name-input").fill("Screwdriver");
  await expect(T(page, "location-editor")).toContainText("Toolbox");
  await T(page, "save").click();
  await expectSnackbar(page, "Saved");
  await expect(T(page, "location-path")).toHaveText("Toolbox");

  await T(page, "account-menu").click();
  const downloadPromise = page.waitForEvent("download");
  await T(page, "backup").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^stuff-backup-\d{4}-\d{2}-\d{2}\.zip$/);
});

test("old URL formats and links between items in descriptions", async ({ page }) => {
  await login(page);
  const { item: target } = await createItem(page, { name: "Target item" });
  const { item } = await createItem(page, { name: "Linking item", description: `See <a href="localstuff:${target.id}">the target</a>.` });
  await page.goto(`${CONTEXT}/#item/${item.id}`);
  await T(page, "description").getByRole("link", { name: "the target" }).click();
  await expect(T(page, "item-name")).toHaveText("Target item");
  // #createcode/<code> (old format) prefills the code
  await page.goto(`${CONTEXT}/#createcode/EAN_13:4029811454938`);
  await page.getByRole("button", { name: "Cancel" }).last().click();
  await expect(T(page, "code-chip")).toHaveText("EAN_13:4029811454938");
  // Saving an item whose description links to another item keeps the localstuff: link
  await page.goto(`${CONTEXT}/#item/${item.id}`);
  await T(page, "edit").click();
  // Opening the editor does not count as a change (the description HTML is not normalized)
  await expect(T(page, "description-editor").locator("[contenteditable]")).toContainText("the target");
  await expect(T(page, "unsaved")).toHaveCount(0);
  await T(page, "name-input").fill("Linking item 2");
  await T(page, "save").click();
  await expectSnackbar(page, "Saved");
  const saved = await apiCall<{ item: { description: string } }>(page, "GET", `items/${item.id}`);
  expect(saved.item.description).toBe(`See <a href="localstuff:${target.id}">the target</a>.`);
});

test("typical old descriptions survive editing with the new editor", async ({ page }) => {
  await login(page);
  const { item: target } = await createItem(page, { name: "Link target" });
  const cases: { html: string; text: string; selectors: string[] }[] = [
    { html: "A pair of roller skates from my <i>favorite</i> grandparent.", text: "A pair of roller skates from my favorite grandparent.", selectors: ["em, i"] },
    { html: `See <a href="https://www.barcodelookup.com/4029811454938">barcodelookup.com</a>.`, text: "See barcodelookup.com.", selectors: [`a[href="https://www.barcodelookup.com/4029811454938"]`] },
    { html: `<b>Bold</b>, <u>underlined</u>, <s>struck</s>`, text: "Bold, underlined, struck", selectors: ["strong, b", "u", "s"] },
    { html: "<div>Line one</div><div>Line two<br>Line three</div>", text: "Line oneLine twoLine three", selectors: ["br"] },
    { html: "<ul><li>First</li><li>Second</li></ul><ol><li>One</li></ol>", text: "FirstSecondOne", selectors: ["ul li", "ol li"] },
    { html: `Inside <a href="localstuff:${target.id}">the target</a>`, text: "Inside the target", selectors: [`a[href="localstuff:${target.id}"]`] },
  ];
  for (const c of cases) {
    const { item } = await createItem(page, { name: "Old description", description: c.html });
    await page.goto(`${CONTEXT}/#item/${item.id}`);
    await T(page, "edit").click();
    // A real edit: append a word at the end
    const editor = T(page, "description-editor").locator("[contenteditable]");
    await editor.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" XYZ");
    await T(page, "save").click();
    await expectSnackbar(page, "Saved");
    const saved = (await apiCall<{ item: { description: string } }>(page, "GET", `items/${item.id}`)).item.description;
    const check = await page.evaluate(({ html, selectors }) => {
      const t = document.createElement("template");
      t.innerHTML = html;
      return { text: t.content.textContent, found: selectors.map(s => t.content.querySelector(s) !== null) };
    }, { html: saved, selectors: c.selectors });
    expect(check.text, saved).toBe(`${c.text} XYZ`);
    expect(check.found, saved).toEqual(c.selectors.map(() => true));
  }
});
