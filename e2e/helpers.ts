import { expect, type Page } from "@playwright/test";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import QRCode from "qrcode";

export const CONTEXT = "/people/test/stuff";

let userCounter = 0;

/** Visible element by test id (hidden pages are kept alive in the DOM). */
export function T(page: Page, testId: string) {
  return page.getByTestId(testId).filter({ visible: true });
}

/** Logs in as a fresh user (dev login), registering if needed. */
export async function login(page: Page, email = `user${Date.now()}-${userCounter++}@example.com`): Promise<string> {
  await page.goto(`${CONTEXT}/login`);
  await page.fill("#dev-email", email);
  await page.click("#dev-login");
  if (page.url().includes("/register")) {
    await page.check("#agree");
    await page.click("#register");
  }
  await expect(T(page, "search-input")).toBeVisible();
  return email;
}

/** Calls the JSON API with the page's session (like the app does). */
export async function apiCall<T>(page: Page, method: string, path: string, body?: unknown): Promise<T> {
  return page.evaluate(async ({ method, path, body, context }) => {
    const res = await fetch(`${context}/api/${path}`, {
      method,
      headers: { "Content-Type": "application/json", "Csrf-Token": window.STUFF_CONFIG!.csrfToken },
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return res.json();
  }, { method, path, body, context: CONTEXT }) as Promise<T>;
}

export async function createItem(page: Page, item: Record<string, unknown>): Promise<{ item: { id: string; name: string }; version: string }> {
  return apiCall(page, "POST", "items", { item: { description: "", photos: [], codes: [], files: [], ...item } });
}

export async function expectSnackbar(page: Page, text: string | RegExp) {
  await expect(page.locator("#notistack-snackbar").filter({ hasText: text }).first()).toBeVisible();
}

/**
 * Writes a Y4M video file (for Chrome's --use-file-for-fake-video-capture) that shows a QR code.
 * Returns the path.
 */
export function qrVideo(content: string): string {
  const qr = QRCode.create(content, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const scale = 8;
  const margin = 4;
  const dim = (n + 2 * margin) * scale;
  const size = dim + (dim % 2);
  const y = Buffer.alloc(size * size, 235);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.modules.get(r, c)) continue;
      for (let dy = 0; dy < scale; dy++) {
        const row = (r + margin) * scale + dy;
        y.fill(16, row * size + (c + margin) * scale, row * size + (c + margin + 1) * scale);
      }
    }
  }
  const chroma = Buffer.alloc((size / 2) * (size / 2) * 2, 128);
  const frames = [];
  const header = Buffer.from(`YUV4MPEG2 W${size} H${size} F10:1 Ip A1:1 C420jpeg\n`);
  for (let i = 0; i < 10; i++) frames.push(Buffer.from("FRAME\n"), y, chroma);
  const dir = join("test-results", "videos");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `qr-${content.replace(/[^A-Za-z0-9]/g, "_")}.y4m`);
  writeFileSync(path, Buffer.concat([header, ...frames]));
  return path;
}

/** A small valid PNG (red 2x2) */
export const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==",
  "base64");
