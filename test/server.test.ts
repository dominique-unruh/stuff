import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { mkdtemp, mkdir, writeFile, readFile, readdir, cp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../server/src/app.ts";
import { loadConfig } from "../server/src/config.ts";
import { escapeFilename } from "../server/src/paths.ts";
import { parseItem } from "../server/src/yaml/itemYaml.ts";
import type { Item } from "../shared/item.ts";
import type { ItemResponse, SearchResponse, StatusResponse, VersionedItem } from "../shared/api.ts";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

let dbRoot: string;
let clientDir: string;
let app: FastifyInstance;

class Client {
  cookie = "";
  csrf = "";
  readonly user: string;
  constructor(user: string) {
    this.user = user;
  }

  private updateCookie(res: { headers: Record<string, unknown> }) {
    const setCookie = res.headers["set-cookie"];
    const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie as string] : [];
    for (const c of list) {
      const m = /^stuff_session=([^;]*)/.exec(c);
      if (m) this.cookie = m[1] === "" ? "" : `stuff_session=${m[1]}`;
    }
  }

  async request(method: string, url: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
    const res = await app.inject({
      method: method as "GET",
      url,
      headers: { cookie: this.cookie, ...(body !== undefined && typeof body !== "string" ? { "content-type": "application/json" } : {}), ...extraHeaders },
      payload: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    this.updateCookie(res);
    return res;
  }

  async login(register = true) {
    const loginPage = await this.request("GET", "/login");
    const csrf = /name="csrf" value="([^"]*)"/.exec(loginPage.body)![1];
    let res = await this.request("POST", "/login/dev", `csrf=${encodeURIComponent(csrf)}&email=${encodeURIComponent(this.user)}`,
      { "content-type": "application/x-www-form-urlencoded" });
    expect(res.statusCode).toBe(302);
    if (res.headers.location === "/register") {
      expect(register).toBe(true);
      const page = await this.request("GET", "/register");
      const csrf2 = /name="csrf" value="([^"]*)"/.exec(page.body)![1];
      res = await this.request("POST", "/register", `csrf=${encodeURIComponent(csrf2)}&agree=yes`,
        { "content-type": "application/x-www-form-urlencoded" });
      expect(res.statusCode).toBe(302);
    }
    expect(res.headers.location).toBe("/");
    const appPage = await this.request("GET", "/");
    expect(appPage.statusCode).toBe(200);
    const config = JSON.parse(/window\.STUFF_CONFIG = (.*?);<\/script>/.exec(appPage.body)![1]);
    expect(config.username).toBe(this.user);
    this.csrf = config.csrfToken;
  }

  async api<T>(method: string, path: string, body?: unknown, expectStatus = 200): Promise<T> {
    const res = await this.request(method, `/api/${path}`, body, method === "GET" ? {} : { "csrf-token": this.csrf });
    if (res.statusCode !== expectStatus) throw new Error(`${method} ${path}: expected ${expectStatus}, got ${res.statusCode}: ${res.body}`);
    return res.json() as T;
  }

  create(fields: Partial<Item>) {
    return this.api<VersionedItem>("POST", "items", { item: { name: "x", description: "", photos: [], codes: [], ...fields } });
  }
  get(id: string) {
    return this.api<ItemResponse>("GET", `items/${id}`);
  }
  search(q: string, extra = "") {
    return this.api<SearchResponse>("GET", `search?q=${encodeURIComponent(q)}${extra}`);
  }
  userDir() {
    return join(dbRoot, escapeFilename(this.user));
  }
}

beforeAll(async () => {
  dbRoot = await mkdtemp(join(tmpdir(), "stuff-test-db-"));
  clientDir = await mkdtemp(join(tmpdir(), "stuff-test-client-"));
  await mkdir(join(clientDir, "assets"));
  await writeFile(join(clientDir, "index.html"), "<html><head><!--STUFF_CONFIG--></head><body></body></html>");
  await writeFile(join(clientDir, "favicon.png"), "x");
  await writeFile(join(clientDir, "no-photo.jpg"), "x");
  const config = loadConfig({ STUFF_DB_ROOT: dbRoot, STUFF_DEV_LOGIN: "1", APPLICATION_SECRET: "x".repeat(40), STUFF_LOG_LEVEL: "silent" });
  process.env.STUFF_LOG_LEVEL = "silent";
  app = await buildApp(config, { clientDir });
});

afterAll(async () => {
  await app?.close();
  await rm(dbRoot, { recursive: true, force: true });
  await rm(clientDir, { recursive: true, force: true });
});

describe("escapeFilename (same as old server)", () => {
  test("cases from the old UtilsTest", () => {
    expect(escapeFilename("hello")).toBe("hello");
    expect(escapeFilename(".test")).toBe("%2etest");
    expect(escapeFilename("привет")).toBe("%d0%bf%d1%80%d0%b8%d0%b2%d0%b5%d1%82");
    expect(escapeFilename("test.2@gmail.com")).toBe("test.2@gmail.com");
    expect(escapeFilename("a\\b")).toBe("a%5cb");
    expect(escapeFilename("a/b")).toBe("a%2fb");
    expect(escapeFilename("")).toBe("%__");
  });
});

describe("authentication", () => {
  test("unauthenticated access", async () => {
    const c = new Client("nobody@example.com");
    expect((await c.request("GET", "/")).headers.location).toBe("/login");
    const res = await c.request("GET", "/api/search?q=");
    expect(res.statusCode).toBe(401);
  });

  test("registration creates the DB directory, CSRF is enforced", async () => {
    const c = new Client("new.user@example.com");
    await c.login();
    expect(existsSync(join(c.userDir(), "items"))).toBe(true);
    expect(existsSync(join(c.userDir(), "files"))).toBe(true);
    const res = await c.request("POST", "/api/items", { item: { name: "a" } }, { "csrf-token": "wrong" });
    expect(res.statusCode).toBe(403);
    const res2 = await c.request("POST", "/api/items", { item: { name: "a" } });
    expect(res2.statusCode).toBe(403);
  });

  test("logout", async () => {
    const c = new Client("logout@example.com");
    await c.login();
    await c.request("GET", "/logout");
    expect((await c.request("GET", "/api/search?q=")).statusCode).toBe(401);
  });
});

describe("items", () => {
  const c = new Client("items@example.com");
  beforeAll(() => c.login());

  test("create with photo, read back, file on disk", async () => {
    const { item, version } = await c.create({ name: "Roller skates", description: "<i>nice</i>", photos: [PNG, "https://example.com/a.jpg"], codes: ["EAN_13:4029811454938"] });
    expect(Number(item.id)).toBeGreaterThan(1);
    expect(item.photos[0]).toMatch(new RegExp(`^localstuff:${item.id}/photo-\\d{8}_\\d{6}_\\d+\\.png$`));
    expect(item.photos[1]).toBe("https://example.com/a.jpg");
    const file = item.photos[0].split("/")[1];
    const bytes = await readFile(join(c.userDir(), "files", item.id, file));
    expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    const yaml = await readFile(join(c.userDir(), "items", `${item.id}.yaml`), "utf-8");
    expect(parseItem(yaml)).toEqual(item);
    const got = await c.get(item.id);
    expect(got.item).toEqual(item);
    expect(got.version).toBe(version);
    const served = await c.request("GET", `/files/${encodeURIComponent(c.user)}/${item.id}/${file}`);
    expect(served.statusCode).toBe(200);
    expect(served.headers["content-type"]).toBe("image/png");
    const other = await c.request("GET", `/files/${encodeURIComponent("other@example.com")}/${item.id}/${file}`);
    expect(other.statusCode).toBe(403);
  });

  test("update with version check (no lost updates)", async () => {
    const { item, version } = await c.create({ name: "Original" });
    const v2 = await c.api<VersionedItem>("PUT", `items/${item.id}`, { item: { ...item, name: "Edit 1" }, baseVersion: version });
    expect(v2.item.name).toBe("Edit 1");
    // A second editor still based on the old version must not overwrite "Edit 1"
    const conflict = await c.api<{ error: string; current: VersionedItem }>("PUT", `items/${item.id}`, { item: { ...item, name: "Edit 2" }, baseVersion: version }, 409);
    expect(conflict.error).toBe("conflict");
    expect(conflict.current.item.name).toBe("Edit 1");
    expect((await c.get(item.id)).item.name).toBe("Edit 1");
    // Explicit overwrite
    const v3 = await c.api<VersionedItem>("PUT", `items/${item.id}`, { item: { ...item, name: "Edit 2" }, baseVersion: null });
    expect(v3.item.name).toBe("Edit 2");
  });

  test("concurrent saves based on the same version: exactly one wins", async () => {
    const { item, version } = await c.create({ name: "Race" });
    const results = await Promise.all([1, 2, 3, 4, 5].map(n =>
      c.request("PUT", `/api/items/${item.id}`, { item: { ...item, name: `Race ${n}` }, baseVersion: version }, { "csrf-token": c.csrf })));
    const ok = results.filter(r => r.statusCode === 200);
    expect(ok.length).toBe(1);
    expect(results.filter(r => r.statusCode === 409).length).toBe(4);
    expect((await c.get(item.id)).item.name).toBe(ok[0].json().item.name);
  });

  test("external modification of the file is detected", async () => {
    const { item, version } = await c.create({ name: "External" });
    const path = join(c.userDir(), "items", `${item.id}.yaml`);
    const text = await readFile(path, "utf-8");
    await writeFile(path, text.replace("name: External", "name: Changed on disk"));
    expect((await c.get(item.id)).item.name).toBe("Changed on disk");
    expect((await c.search("Changed")).results.map(r => r.item.id)).toContain(item.id);
    await c.api("PUT", `items/${item.id}`, { item: { ...item, name: "Stale" }, baseVersion: version }, 409);
  });

  test("updating a deleted item is a conflict", async () => {
    const { item, version } = await c.create({ name: "Gone" });
    await rm(join(c.userDir(), "items", `${item.id}.yaml`));
    const r = await c.api<{ error: string }>("PUT", `items/${item.id}`, { item, baseVersion: version }, 409);
    expect(r.error).toBe("deleted");
  });

  test("validation", async () => {
    await c.api("POST", "items", { item: { name: "  " } }, 400);
    await c.api("POST", "items", { item: { name: "a", codes: ["nocolon"] } }, 400);
    await c.api("POST", "items", { item: { name: "a", photos: ["localstuff:5/x.jpg"] } }, 400);
    await c.api("POST", "items", { item: { name: "a", location: "999" } }, 400);
    // Control characters are removed
    const { item } = await c.create({ name: "a\u0001b" });
    expect(item.name).toBe("ab");
  });

  test("locations: set, clear, cycles", async () => {
    const box = (await c.create({ name: "Box" })).item;
    const thing = (await c.create({ name: "Thing", location: box.id })).item;
    expect(thing.location).toBe(box.id);
    const inner = (await c.create({ name: "Inner", location: thing.id })).item;
    // Cycle: box into inner (box > thing > inner)
    await c.api("POST", `items/${box.id}/location`, { location: inner.id }, 400);
    await c.api("POST", `items/${box.id}/location`, { location: box.id }, 400);
    const got = await c.get(inner.id);
    expect(got.path.map(p => p.name)).toEqual(["Thing", "Box"]);
    expect((await c.get(box.id)).contentsCount).toBe(1);
    const moved = await c.api<VersionedItem>("POST", `items/${thing.id}/location`, { location: null });
    expect(moved.item.location).toBeUndefined();
    expect(moved.item.previousLocation).toBe(box.id);
  });

  test("broken files are reported and do not break everything", async () => {
    const good = (await c.create({ name: "Survivor" })).item;
    await writeFile(join(c.userDir(), "items", "77.yaml"), "id: 77\nname: [broken\n");
    const status = await c.api<StatusResponse>("GET", "status");
    expect(status.brokenFiles.map(b => b.file)).toContain("items/77.yaml");
    expect((await c.search("Survivor")).results.map(r => r.item.id)).toContain(good.id);
    await c.api("GET", "items/77", undefined, 500);
    await c.api("POST", "items/77/location", { location: null }, 500);
    await rm(join(c.userDir(), "items", "77.yaml"));
  });
});

describe("trash", () => {
  const c = new Client("trash@example.com");
  beforeAll(() => c.login());

  test("delete, restore, empty", async () => {
    const shelf = (await c.create({ name: "Shelf" })).item;
    const box = (await c.create({ name: "Trashbox", location: shelf.id, photos: [PNG] })).item;
    const inside = (await c.create({ name: "Insidebox", location: box.id })).item;
    const trashed = await c.api<VersionedItem>("POST", `items/${box.id}/trash`);
    expect(trashed.item.location).toBe("1");
    expect(trashed.item.previousLocation).toBe(shelf.id);
    expect((await c.get("1")).item.name).toBe("Trash");
    // Hidden from normal search (also the contents of trashed items)
    const ids = (await c.search("")).results.map(r => r.item.id);
    expect(ids).not.toContain(box.id);
    expect(ids).not.toContain(inside.id);
    expect((await c.search("location:1")).results.map(r => r.item.id)).toEqual([box.id]);
    expect((await c.get(inside.id)).inTrash).toBe(true);
    // Restore puts it back
    const restored = await c.api<VersionedItem>("POST", `items/${box.id}/restore`);
    expect(restored.item.location).toBe(shelf.id);
    // Delete again and empty the trash: item, its contents and its files are gone
    await c.api("POST", `items/${box.id}/trash`);
    await c.api("POST", `items/1/trash`, undefined, 400);
    const r = await c.api<{ deleted: number }>("POST", "trash/empty");
    expect(r.deleted).toBe(2);
    expect(existsSync(join(c.userDir(), "items", `${box.id}.yaml`))).toBe(false);
    expect(existsSync(join(c.userDir(), "items", `${inside.id}.yaml`))).toBe(false);
    expect(existsSync(join(c.userDir(), "files", box.id))).toBe(false);
    expect(existsSync(join(c.userDir(), "items", `${shelf.id}.yaml`))).toBe(true);
    expect(existsSync(join(c.userDir(), "items", "1.yaml"))).toBe(true);
  });

  test("permanent deletion only from trash", async () => {
    const a = (await c.create({ name: "Keep me" })).item;
    await c.api("POST", `items/${a.id}/delete-permanently`, undefined, 400);
    await c.api("POST", `items/${a.id}/trash`);
    expect((await c.api<{ deleted: number }>("POST", `items/${a.id}/delete-permanently`)).deleted).toBe(1);
    await c.api("GET", `items/${a.id}`, undefined, 404);
  });
});

describe("search", () => {
  const c = new Client("search@example.com");
  beforeAll(async () => {
    await c.login();
  });

  test("words, prefixes, codes, locations, order", async () => {
    const a = (await c.create({ name: "Rubber duck", description: "<p>Yellow &amp; squeaky</p>", codes: ["EAN_13:4029811454938"] })).item;
    const b = (await c.create({ name: "Größe Kiste", location: a.id })).item;
    const ids = async (q: string) => (await c.search(q)).results.map(r => r.item.id);
    expect(await ids("rub")).toEqual([a.id]);
    expect(await ids("rub ")).toEqual([]);
    expect(await ids("ubber")).toEqual([]);
    expect(await ids("squeaky")).toEqual([a.id]);
    expect(await ids("p")).toEqual([]); // HTML tags are not searched
    expect(await ids("größe")).toEqual([b.id]);
    expect(await ids("kiste größe")).toEqual([b.id]);
    expect(await ids(`code:${encodeURIComponent("EAN_13:4029811454938")} `)).toEqual([a.id]);
    expect(await ids(`code:${encodeURIComponent("UNKNOWN:4029811454938")}`)).toEqual([a.id]);
    expect(await ids(`code:${encodeURIComponent("QR_CODE:4029811454938")}`)).toEqual([]);
    expect(await ids("4029811")).toEqual([a.id]);
    expect(await ids(`location:${a.id}`)).toEqual([b.id]);
    // showFirst wins (ordering by lastModified has a resolution of seconds, so a and b may be tied)
    expect((await ids("")).sort()).toEqual([a.id, b.id].sort());
    expect((await c.search("", `&showFirst=${a.id}`)).results[0].item.id).toBe(a.id);
    expect((await c.search("", `&showFirst=${b.id}`)).results[0].item.id).toBe(b.id);
    const res = await c.search("kiste");
    expect(res.results[0].path).toEqual([{ id: a.id, name: "Rubber duck" }]);
  });
});

describe("compatibility with existing DBs", () => {
  test("example DB written by the old app", async () => {
    const c = new Client("example@example.com");
    await mkdir(c.userDir(), { recursive: true });
    await cp(join(import.meta.dirname, "../example"), c.userDir(), { recursive: true });
    await c.login(false);
    const res = await c.search("");
    expect(res.results.map(r => r.item.name).sort()).toEqual(["Roller skates", "Rubber duck (rainbow)"]);
    const duck = await c.get("5678");
    expect(duck.path).toEqual([{ id: "1234", name: "Roller skates", photo: "localstuff:1234/test.jpg" }]);
    // Saving an unchanged old item keeps everything except lastmodified
    const before = await readFile(join(c.userDir(), "items/1234.yaml"), "utf-8");
    const skates = await c.get("1234");
    const saved = await c.api<VersionedItem>("PUT", "items/1234", { item: skates.item, baseVersion: skates.version });
    expect({ ...saved.item, lastModified: 0 }).toEqual({ ...parseItem(before), lastModified: 0 });
    const files = await readdir(join(c.userDir(), "files/1234"));
    expect(files).toEqual(["test.jpg"]);
  });

  test("backup zip", async () => {
    const c = new Client("example@example.com");
    await c.login(false);
    const res = await c.request("GET", "/api/backup.zip");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("application/zip");
    expect(res.rawPayload.subarray(0, 2).toString()).toBe("PK");
    expect(res.rawPayload.includes(Buffer.from("stuff-backup/items/1234.yaml"))).toBe(true);
  });
});

describe("review fixes", () => {
  const c = new Client("review@example.com");
  beforeAll(() => c.login());

  test("corrupt photo data is rejected instead of stored", async () => {
    await c.api("POST", "items", { item: { name: "a", photos: ["data:image/png;base64,%%%notbase64"] } }, 400);
    await c.api("POST", "items", { item: { name: "a", photos: ["data:image/png;base64,"] } }, 400);
  });

  test("restore does not move an item into a trashed location", async () => {
    const shelf = (await c.create({ name: "Shelf R" })).item;
    const x = (await c.create({ name: "X", location: shelf.id })).item;
    await c.api("POST", `items/${x.id}/trash`);
    await c.api("POST", `items/${shelf.id}/trash`);
    const restored = await c.api<VersionedItem>("POST", `items/${x.id}/restore`);
    expect(restored.item.location).toBeUndefined();
  });
});

describe("attachments", () => {
  const c = new Client("attach@example.com");
  beforeAll(() => c.login());
  const PDF = `data:application/pdf;name=${encodeURIComponent("Bedienungsanleitung Bohrer (2019).pdf")};base64,${Buffer.from("%PDF-1.4 test").toString("base64")}`;

  test("upload, original name kept (sanitized), stored in files:, served for viewing", async () => {
    const { item } = await c.create({ name: "Drill", files: [PDF] });
    expect(item.files).toEqual([`localstuff:${item.id}/Bedienungsanleitung_Bohrer_2019_.pdf`]);
    const yaml = await readFile(join(c.userDir(), "items", `${item.id}.yaml`), "utf-8");
    expect(yaml).toMatch(/\nfiles:\n- localstuff:\d+\/Bedienungsanleitung_Bohrer_2019_\.pdf\n$/);
    expect(parseItem(yaml)).toEqual(item);
    const bytes = await readFile(join(c.userDir(), "files", item.id, "Bedienungsanleitung_Bohrer_2019_.pdf"), "utf-8");
    expect(bytes).toBe("%PDF-1.4 test");
    const res = await c.request("GET", `/files/${encodeURIComponent(c.user)}/${item.id}/Bedienungsanleitung_Bohrer_2019_.pdf`);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["content-disposition"]).toMatch(/^inline/);
  });

  test("same name twice gets a suffix; existing attachments are kept on update", async () => {
    const { item, version } = await c.create({ name: "Drill 2", files: [PDF] });
    const updated = await c.api<VersionedItem>("PUT", `items/${item.id}`, { item: { ...item, files: [...item.files, PDF] }, baseVersion: version });
    expect(updated.item.files).toEqual([
      `localstuff:${item.id}/Bedienungsanleitung_Bohrer_2019_.pdf`,
      `localstuff:${item.id}/Bedienungsanleitung_Bohrer_2019_-2.pdf`,
    ]);
  });

  test("scriptable files are only offered for download; foreign/missing files rejected", async () => {
    const svg = `data:image/svg+xml;name=evil.svg;base64,${Buffer.from("<svg onload='alert(1)'/>").toString("base64")}`;
    const { item } = await c.create({ name: "Svg", files: [svg] });
    const res = await c.request("GET", `/files/${encodeURIComponent(c.user)}/${item.id}/evil.svg`);
    expect(res.headers["content-disposition"]).toMatch(/^attachment/);
    await c.api("POST", "items", { item: { name: "x", files: ["https://example.com/a.pdf"] } }, 400);
    const other = (await c.create({ name: "Other" })).item;
    await c.api("PUT", `items/${other.id}`, { item: { ...other, files: [item.files[0]] }, baseVersion: null }, 400);
    await c.api("PUT", `items/${other.id}`, { item: { ...other, files: [`localstuff:${other.id}/nothere.pdf`] }, baseVersion: null }, 400);
  });

  test("names without usable characters get a generated name", async () => {
    const odd = `data:application/pdf;name=${encodeURIComponent("日本.pdf")};base64,${Buffer.from("x").toString("base64")}`;
    const { item } = await c.create({ name: "Odd", files: [odd] });
    expect(item.files[0]).toMatch(new RegExp(`^localstuff:${item.id}/_\\.pdf$|^localstuff:${item.id}/file-\\d{8}_\\d{6}\\.pdf$`));
  });
});
