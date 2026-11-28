/**
 * Access to one user's DB directory (format: `doc/db_format.md`).
 *
 * Design principles (data safety first):
 *  - The files on disk are the only source of truth. There is no long-lived in-memory copy of
 *    the DB that could get out of sync. Single-item reads always go to disk; listings use a
 *    cache that is validated against file metadata (mtime/size/inode) and refreshed at least
 *    every couple of seconds. External modifications (e.g., `git checkout` in the DB) are
 *    therefore picked up.
 *  - All modifications of a user's DB are serialized by a mutex.
 *  - Updates carry the version (content hash) of the file they are based on. If the file changed
 *    in the meantime, the update is rejected (HTTP 409) instead of silently overwriting changes.
 *  - Writes are atomic (temp file + rename) and durable (fsync), photos are written before the
 *    item file that references them, and the written file is read back and compared before
 *    success is reported to the client.
 */
import { readFile, readdir, stat, unlink, rm } from "node:fs/promises";
import { createHash, randomInt } from "node:crypto";
import { join } from "node:path";
import { type Item, type ItemId, TRASH_ID, isValidId, itemsEqual, withLocation } from "../../../shared/item.ts";
import { isValidCodeString } from "../../../shared/codes.ts";
import { parseExtendedUrl, localFileUrl } from "../../../shared/extendedUrl.ts";
import type { PathEntry, SearchResponse, SearchResult, VersionedItem, ItemResponse } from "../../../shared/api.ts";
import { parseItem, serializeItem, sanitizeString } from "../yaml/itemYaml.ts";
import { UserPaths } from "../paths.ts";
import { writeFileDurable, mkdirDurable, exists, fsyncDir, cleanupTempFiles, Mutex } from "./fsutil.ts";
import { parseDataUrl, extensionForMediaType, sanitizeFileName } from "./dataUrl.ts";
import { parseQuery, matches, htmlToText } from "../search.ts";

export class HttpError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.status = status;
    this.body = body ?? { error: message };
  }
}

interface CachedEntry {
  mtimeMs: number;
  size: number;
  ino: number;
  value: { ok: VersionedItem; descriptionText: string } | { error: string };
}

interface SnapshotItem extends VersionedItem {
  descriptionText: string;
}

interface Snapshot {
  items: Map<ItemId, SnapshotItem>;
  broken: { file: string; error: string }[];
}

export function versionOf(text: string): string {
  return createHash("sha256").update(text, "utf-8").digest("base64url").slice(0, 22);
}

/** Seconds since epoch */
function now(): number {
  return Math.floor(Date.now() / 1000);
}

const SNAPSHOT_MAX_AGE_MS = 2000;
const MAX_PATH_DEPTH = 100;

function formatTimestamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}_${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

export class UserDb {
  readonly user: string;
  readonly paths: UserPaths;
  private readonly mutex = new Mutex();
  private readonly cache = new Map<string, CachedEntry>();
  private snapshot: Snapshot | null = null;
  private snapshotTime = 0;
  /** Incremented on every write (see `invalidate`) */
  private generation = 0;
  /** Non-persistent "last used" times (affects search order only), like the old app's touchLastModified */
  private readonly touched = new Map<ItemId, number>();
  private photoCounter = 0;
  private tempFilesCleaned = false;

  constructor(dbRoot: string, user: string) {
    this.user = user;
    this.paths = new UserPaths(dbRoot, user);
  }

  async exists(): Promise<boolean> {
    return (await exists(this.paths.items)) && (await exists(this.paths.files));
  }

  /** Creates the user's DB directory (registration). */
  async create(): Promise<void> {
    await mkdirDurable(this.paths.items);
    await mkdirDurable(this.paths.files);
  }

  // ------------------------------------------------------------------ reading

  private async getSnapshot(maxAgeMs = SNAPSHOT_MAX_AGE_MS): Promise<Snapshot> {
    if (this.snapshot && maxAgeMs > 0 && Date.now() - this.snapshotTime <= maxAgeMs) return this.snapshot;
    const start = Date.now();
    const generation = this.generation;
    const snapshot = await this.buildSnapshot();
    // Only cache it if no write happened while building (it might reflect the state before that write)
    if (generation === this.generation) {
      this.snapshot = snapshot;
      this.snapshotTime = start;
    }
    return snapshot;
  }

  /** Must be called after every modification of the DB. */
  private invalidate() {
    this.generation++;
    this.snapshot = null;
  }

  private async buildSnapshot(): Promise<Snapshot> {
    if (!this.tempFilesCleaned) {
      this.tempFilesCleaned = true;
      await cleanupTempFiles(this.paths.items);
    }
    const names = await readdir(this.paths.items);
    const items = new Map<ItemId, SnapshotItem>();
    const broken: Snapshot["broken"] = [];
    const seen = new Set<string>();
    await Promise.all(names.map(async name => {
      if (name.startsWith(".") || name.endsWith("~")) return;
      if (!name.endsWith(".yaml")) {
        broken.push({ file: `items/${name}`, error: "Not an item file (ignored)" });
        return;
      }
      seen.add(name);
      const path = join(this.paths.items, name);
      let entry: CachedEntry | undefined;
      try {
        const s = await stat(path);
        entry = this.cache.get(name);
        if (!entry || entry.mtimeMs !== s.mtimeMs || entry.size !== s.size || entry.ino !== s.ino) {
          const text = await readFile(path, "utf-8");
          entry = { mtimeMs: s.mtimeMs, size: s.size, ino: s.ino, value: this.parseFile(name, text) };
          this.cache.set(name, entry);
        }
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return; // deleted concurrently
        entry = { mtimeMs: -1, size: -1, ino: -1, value: { error: String(e) } };
      }
      if ("ok" in entry.value) {
        items.set(entry.value.ok.item.id, { ...entry.value.ok, descriptionText: entry.value.descriptionText });
      } else {
        broken.push({ file: `items/${name}`, error: entry.value.error });
      }
    }));
    for (const name of this.cache.keys()) if (!seen.has(name)) this.cache.delete(name);
    broken.sort((a, b) => a.file.localeCompare(b.file));
    return { items, broken };
  }

  private parseFile(name: string, text: string): CachedEntry["value"] {
    try {
      const item = parseItem(text);
      if (`${item.id}.yaml` !== name) throw new Error(`File name does not match id ${item.id}`);
      return { ok: { item, version: versionOf(text) }, descriptionText: htmlToText(item.description) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Reads an item directly from disk. Returns `null` if it does not exist. */
  private async readFromDisk(id: ItemId): Promise<VersionedItem | null> {
    if (!isValidId(id)) throw new HttpError(400, `Invalid id ${id}`);
    let text: string;
    try {
      text = await readFile(this.paths.item(id), "utf-8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
    const parsed = this.parseFile(`${id}.yaml`, text);
    if ("error" in parsed) {
      throw new HttpError(500, `The file items/${id}.yaml could not be read: ${parsed.error}. Please fix it on the server.`);
    }
    return parsed.ok;
  }

  private async mustRead(id: ItemId): Promise<VersionedItem> {
    const v = await this.readFromDisk(id);
    if (!v) throw new HttpError(404, `Item ${id} does not exist (maybe it was deleted)`);
    return v;
  }

  private pathOf(items: Map<ItemId, SnapshotItem>, item: Item): { path: PathEntry[]; inTrash: boolean } {
    const path: PathEntry[] = [];
    const seen = new Set<ItemId>([item.id]);
    let inTrash = false;
    let current = item.location;
    while (current !== undefined && path.length < MAX_PATH_DEPTH && !seen.has(current)) {
      seen.add(current);
      if (current === TRASH_ID) inTrash = true;
      const loc = items.get(current);
      path.push(!loc ? { id: current, name: "", missing: true }
        : loc.item.photos.length > 0 ? { id: current, name: loc.item.name, photo: loc.item.photos[0] }
        : { id: current, name: loc.item.name });
      current = loc?.item.location;
    }
    return { path, inTrash };
  }

  async getItem(id: ItemId): Promise<ItemResponse> {
    const versioned = await this.mustRead(id);
    const snapshot = await this.getSnapshot();
    let contentsCount = 0;
    for (const i of snapshot.items.values()) if (i.item.location === id) contentsCount++;
    return { ...versioned, ...this.pathOf(snapshot.items, versioned.item), contentsCount };
  }

  async search(query: string, limit: number, showFirst: ItemId | undefined): Promise<SearchResponse> {
    const snapshot = await this.getSnapshot();
    const parsed = parseQuery(query);
    // The Trash itself is only listed when searched for by name (it has its own button)
    const showTrash = parsed.terms.some(t => t.kind === "word");
    const results: SearchResult[] = [];
    for (const entry of snapshot.items.values()) {
      if (entry.item.id === TRASH_ID && !showTrash) continue;
      if (!matches(entry.item, parsed, entry.descriptionText)) continue;
      const { path, inTrash } = this.pathOf(snapshot.items, entry.item);
      if (inTrash && !parsed.explicitLocation) continue;
      results.push({ item: entry.item, version: entry.version, path, inTrash });
    }
    const key = (r: SearchResult) => Math.max(r.item.lastModified, this.touched.get(r.item.id) ?? 0);
    results.sort((a, b) => {
      if (showFirst !== undefined && (a.item.id === showFirst) !== (b.item.id === showFirst)) {
        return a.item.id === showFirst ? -1 : 1;
      }
      return key(b) - key(a) || a.item.id.localeCompare(b.item.id);
    });
    return { results: results.slice(0, limit), total: results.length };
  }

  async brokenFiles(): Promise<Snapshot["broken"]> {
    return (await this.getSnapshot(0)).broken;
  }

  /** Marks an item as recently used (affects search order only, not persistent). */
  touch(id: ItemId): void {
    if (id !== TRASH_ID) this.touched.set(id, now());
  }

  // ------------------------------------------------------------------ writing

  /**
   * Writes an item file and verifies the result. Must be called with the mutex held.
   * @param exclusive fail if the file already exists
   */
  private async writeItem(item: Item, exclusive: boolean): Promise<VersionedItem> {
    const text = serializeItem(item);
    // Paranoia: make sure what we write is read back as exactly the intended item.
    const reparsed = parseItem(text);
    if (!itemsEqual(reparsed, item)) {
      throw new HttpError(500, "Internal error: item could not be encoded faithfully. Nothing was saved.");
    }
    const path = this.paths.item(item.id);
    await writeFileDurable(path, text, exclusive);
    this.invalidate();
    const back = await readFile(path, "utf-8");
    if (back !== text) {
      throw new HttpError(500, "Internal error: file content differs after writing. Please check the item.");
    }
    return { item, version: versionOf(text) };
  }

  /** Validates and normalizes an item received from the client. Does not touch the disk. */
  private normalizeIncoming(input: unknown, id: ItemId): Item {
    if (typeof input !== "object" || input === null) throw new HttpError(400, "Invalid item");
    const i = input as Record<string, unknown>;
    const str = (v: unknown, field: string): string => {
      if (typeof v !== "string") throw new HttpError(400, `Invalid item: ${field} must be a string`);
      return sanitizeString(v).replace(/\u0085/g, "\n");
    };
    const list = (v: unknown, field: string): string[] => {
      if (!Array.isArray(v)) throw new HttpError(400, `Invalid item: ${field} must be a list`);
      return v.map((x, n) => str(x, `${field}[${n}]`));
    };
    const optId = (v: unknown, field: string): ItemId | undefined => {
      if (v === undefined || v === null) return undefined;
      if (!isValidId(v)) throw new HttpError(400, `Invalid item: ${field} must be an id`);
      return v;
    };
    const item: Item = {
      id,
      name: str(i.name, "name"),
      description: str(i.description ?? "", "description"),
      photos: list(i.photos ?? [], "photos"),
      codes: list(i.codes ?? [], "codes"),
      files: list(i.files ?? [], "files"),
      lastModified: now(),
    };
    const location = optId(i.location, "location");
    const previousLocation = optId(i.previousLocation, "previousLocation");
    if (location !== undefined) item.location = location;
    if (previousLocation !== undefined) item.previousLocation = previousLocation;
    if (item.name.trim() === "") throw new HttpError(400, "Please enter a name for the item");
    for (const code of item.codes) {
      if (!isValidCodeString(code)) throw new HttpError(400, `Invalid code ${JSON.stringify(code)}`);
    }
    if (new Set(item.codes).size !== item.codes.length) item.codes = [...new Set(item.codes)];
    for (const photo of item.photos) {
      if (photo.startsWith("data:")) continue;
      const parsed = parseExtendedUrl(photo);
      if (parsed.kind === "item") throw new HttpError(400, `Invalid photo URL ${photo}`);
      if (parsed.kind === "file" && parsed.id !== id) {
        throw new HttpError(400, "Photos of other items cannot be referenced");
      }
      if (parsed.kind === "external" && (/\s/.test(photo) || !URL.canParse(photo))) {
        throw new HttpError(400, `Invalid photo URL ${photo}`);
      }
    }
    for (const file of item.files) {
      if (file.startsWith("data:")) continue;
      const parsed = parseExtendedUrl(file);
      // The format only allows local files of the item itself as attachments
      if (parsed.kind !== "file" || parsed.id !== id) throw new HttpError(400, `Invalid attachment ${file}`);
    }
    if (new Set(item.files).size !== item.files.length) item.files = [...new Set(item.files)];
    return item;
  }

  /** Checks that `location` is a valid location for item `id`. Must be called with the mutex held. */
  private async checkLocation(id: ItemId, location: ItemId | undefined): Promise<void> {
    if (location === undefined) return;
    if (id === TRASH_ID) throw new HttpError(400, "The Trash cannot be put anywhere");
    if (location === id) throw new HttpError(400, "An item cannot be put into itself");
    if (location === TRASH_ID) {
      await this.ensureTrash();
      return;
    }
    if (!(await exists(this.paths.item(location)))) {
      throw new HttpError(400, `The location (item ${location}) does not exist`);
    }
    const snapshot = await this.getSnapshot(0);
    const seen = new Set<ItemId>();
    let current: ItemId | undefined = location;
    while (current !== undefined && !seen.has(current)) {
      if (current === id) throw new HttpError(400, "An item cannot be put into something that is inside of it");
      seen.add(current);
      current = snapshot.items.get(current)?.item.location;
    }
  }

  /** Writes uploaded data under a new, unused file name in `files/<id>/`. Returns the local URL. */
  private async storeUpload(id: ItemId, data: Buffer, makeName: (attempt: number) => string): Promise<string> {
    await mkdirDurable(this.paths.filesDir(id));
    for (let attempt = 0; ; attempt++) {
      const filename = makeName(attempt);
      try {
        await writeFileDurable(this.paths.file(id, filename), data, true);
        return localFileUrl(id, filename);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST" || attempt > 1000) throw e;
      }
    }
  }

  /**
   * Stores `data:` URL photos and attachments as files (photos get generated names, attachments keep
   * their sanitized original names). Must be called with the mutex held, after validation.
   */
  private async storeUploads(item: Item): Promise<Item> {
    const decode = (url: string, what: string) => {
      try {
        return parseDataUrl(url);
      } catch {
        throw new HttpError(400, `Invalid ${what} data`);
      }
    };
    const photos: string[] = [];
    for (const photo of item.photos) {
      if (!photo.startsWith("data:")) {
        photos.push(photo);
        continue;
      }
      const data = decode(photo, "photo");
      const ext = extensionForMediaType(data.mediaType);
      photos.push(await this.storeUpload(item.id, data.data,
        () => `photo-${formatTimestamp(new Date())}_${++this.photoCounter}${ext}`));
    }
    const files: string[] = [];
    for (const file of item.files) {
      if (!file.startsWith("data:")) {
        files.push(file);
        continue;
      }
      const data = decode(file, "file");
      let name = data.name !== undefined ? sanitizeFileName(data.name) : undefined;
      if (name !== undefined && !name.includes(".")) name += extensionForMediaType(data.mediaType);
      const fallback = `file-${formatTimestamp(new Date())}${extensionForMediaType(data.mediaType)}`;
      const base = name ?? fallback;
      const dot = base.lastIndexOf(".");
      const [stem, ext] = dot > 0 ? [base.slice(0, dot), base.slice(dot)] : [base, ""];
      files.push(await this.storeUpload(item.id, data.data, attempt => attempt === 0 ? base : `${stem}-${attempt + 1}${ext}`));
    }
    const result = { ...item, photos, files };
    await this.checkLocalFilesExist(result);
    return result;
  }

  private async checkLocalFilesExist(item: Item): Promise<void> {
    for (const url of [...item.photos, ...item.files]) {
      const parsed = parseExtendedUrl(url);
      if (parsed.kind === "file" && !(await exists(this.paths.file(parsed.id, parsed.file)))) {
        throw new HttpError(400, `File ${parsed.file} does not exist (remove it from the item to save)`);
      }
    }
  }

  /** Creates the Trash item if it does not exist. Must be called with the mutex held. */
  private async ensureTrash(): Promise<void> {
    if (await exists(this.paths.item(TRASH_ID))) return;
    try {
      await this.writeItem({
        id: TRASH_ID,
        name: "Trash",
        description: "Deleted items are moved here. They can be restored until the trash is emptied.",
        photos: [],
        codes: [],
        files: [],
        lastModified: now(),
      }, true);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }

  async createItem(input: unknown): Promise<VersionedItem> {
    return this.mutex.run(async () => {
      let id: ItemId;
      do {
        // Same id range as the old server (Random.nextInt(Int.MaxValue)), but never 0 or the Trash id
        id = String(randomInt(2, 2 ** 31 - 1));
      } while (await exists(this.paths.item(id)));
      let item = this.normalizeIncoming(input, id);
      if ([...item.photos, ...item.files].some(p => parseExtendedUrl(p).kind === "file")) {
        throw new HttpError(400, "A new item cannot reference existing files");
      }
      await this.checkLocation(id, item.location);
      item = await this.storeUploads(item);
      const result = await this.writeItem(item, true);
      if (item.location !== undefined) this.touch(item.location);
      return result;
    });
  }

  async updateItem(id: ItemId, input: unknown, baseVersion: string | null): Promise<VersionedItem> {
    return this.mutex.run(async () => {
      const current = await this.readFromDisk(id);
      if (!current) {
        throw new HttpError(409, "This item was deleted on the server in the meantime.", { error: "deleted", current: null });
      }
      if (baseVersion !== null && current.version !== baseVersion) {
        throw new HttpError(409, "This item was changed elsewhere in the meantime.", { error: "conflict", current });
      }
      let item = this.normalizeIncoming(input, id);
      if (id === TRASH_ID && item.location !== undefined) throw new HttpError(400, "The Trash cannot be put anywhere");
      if (item.location !== current.item.location) await this.checkLocation(id, item.location);
      item = await this.storeUploads(item);
      const result = await this.writeItem(item, false);
      if (item.location !== undefined && item.location !== current.item.location) this.touch(item.location);
      return result;
    });
  }

  /** Sets (or clears, if `location` is undefined) the location of an item, based on its current state on disk. */
  async setLocation(id: ItemId, location: ItemId | undefined): Promise<VersionedItem> {
    return this.mutex.run(() => this.setLocationLocked(id, location));
  }

  /** Must be called with the mutex held. */
  private async setLocationLocked(id: ItemId, location: ItemId | undefined): Promise<VersionedItem> {
    const current = await this.mustRead(id);
    if (current.item.location === location) return current;
    await this.checkLocation(id, location);
    const item = { ...withLocation(current.item, location), lastModified: now() };
    const result = await this.writeItem(item, false);
    if (location !== undefined) this.touch(location);
    return result;
  }

  async moveToTrash(id: ItemId): Promise<VersionedItem> {
    if (id === TRASH_ID) throw new HttpError(400, "The Trash cannot be deleted");
    return this.setLocation(id, TRASH_ID);
  }

  /** Moves an item out of the Trash, back to where it was before (if that still exists and is not in the Trash). */
  async restore(id: ItemId): Promise<VersionedItem> {
    return this.mutex.run(async () => {
      const current = await this.mustRead(id);
      if (current.item.location !== TRASH_ID) throw new HttpError(400, "This item is not in the Trash");
      let target = current.item.previousLocation;
      if (target !== undefined) {
        const snapshot = await this.getSnapshot(0);
        const loc = snapshot.items.get(target);
        if (!loc || target === id || this.pathOf(snapshot.items, loc.item).inTrash || target === TRASH_ID) target = undefined;
      }
      return this.setLocationLocked(id, target);
    });
  }

  /** Permanently deletes items in the trash (all of them if `onlyId` is undefined, otherwise just that item),
   * including everything inside them, and their files. */
  async deletePermanently(onlyId?: ItemId): Promise<number> {
    return this.mutex.run(async () => {
      const snapshot = await this.getSnapshot(0);
      const toDelete: ItemId[] = [];
      for (const entry of snapshot.items.values()) {
        const { path, inTrash } = this.pathOf(snapshot.items, entry.item);
        if (!inTrash) continue;
        if (onlyId === undefined || entry.item.id === onlyId || path.some(p => p.id === onlyId)) toDelete.push(entry.item.id);
      }
      if (onlyId !== undefined && !toDelete.includes(onlyId)) {
        throw new HttpError(400, "Only items in the Trash can be deleted permanently");
      }
      for (const id of toDelete) {
        await unlink(this.paths.item(id)).catch(e => {
          if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        });
      }
      await fsyncDir(this.paths.items);
      this.invalidate();
      for (const id of toDelete) {
        await rm(this.paths.filesDir(id), { recursive: true, force: true });
        this.touched.delete(id);
      }
      if (toDelete.length > 0) await fsyncDir(this.paths.files);
      return toDelete.length;
    });
  }

  /** Lists all files for a backup: [path relative to the user dir, absolute path]. */
  async backupFiles(): Promise<[string, string][]> {
    const result: [string, string][] = [];
    const walk = async (rel: string) => {
      const abs = join(this.paths.root, rel);
      for (const entry of await readdir(abs, { withFileTypes: true })) {
        if (entry.name.startsWith(".")) continue;
        const relChild = `${rel}/${entry.name}`;
        if (entry.isDirectory()) await walk(relChild);
        else if (entry.isFile()) result.push([relChild, join(abs, entry.name)]);
      }
    };
    await walk("items");
    await walk("files");
    return result.sort((a, b) => a[0].localeCompare(b[0]));
  }
}

/** One `UserDb` per user (they hold the per-user mutex). */
export class UserDbRegistry {
  private readonly dbRoot: string;
  private readonly dbs = new Map<string, UserDb>();
  constructor(dbRoot: string) {
    this.dbRoot = dbRoot;
  }
  get(user: string): UserDb {
    let db = this.dbs.get(user);
    if (!db) this.dbs.set(user, db = new UserDb(this.dbRoot, user));
    return db;
  }
}
