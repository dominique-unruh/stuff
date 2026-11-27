/** Durable, atomic file system operations. */
import { open, rename, link, unlink, mkdir, readdir, stat } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { basename, dirname, join } from "node:path";

/** Name pattern of temporary files. They start with "." so that DB loaders ignore them. */
export const TEMP_FILE_REGEX = /^\..*\.tmp-[0-9a-f]{16}$/;

export async function fsyncDir(dir: string): Promise<void> {
  const fh = await open(dir, "r");
  try {
    await fh.sync();
  } finally {
    await fh.close();
  }
}

/**
 * Writes `data` to `path` such that after this function returns, the data is on disk
 * (fsync of file and directory), and at no time a partially written file is visible under `path`
 * (write to temp file + rename).
 *
 * @param exclusive if true, fails with EEXIST if `path` already exists (never overwrites).
 */
export async function writeFileDurable(path: string, data: string | Uint8Array, exclusive: boolean): Promise<void> {
  const dir = dirname(path);
  const tmp = join(dir, `.${basename(path)}.tmp-${randomBytes(8).toString("hex")}`);
  const fh = await open(tmp, "wx");
  try {
    try {
      await fh.writeFile(data);
      await fh.sync();
    } finally {
      await fh.close();
    }
    if (exclusive) {
      try {
        // link() fails if the target exists, so this is an atomic "create if not exists"
        await link(tmp, path);
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code !== "EPERM" && code !== "ENOTSUP" && code !== "EOPNOTSUPP" && code !== "ENOSYS") throw e;
        // File system without hard links. We are holding the per-user lock, so check + rename is safe enough.
        if (await exists(path)) {
          const err = new Error(`File exists: ${path}`) as NodeJS.ErrnoException;
          err.code = "EEXIST";
          throw err;
        }
        await rename(tmp, path);
      }
    } else {
      await rename(tmp, path);
    }
  } finally {
    await unlink(tmp).catch(() => {});
  }
  await fsyncDir(dir);
}

/** `mkdir -p` that also fsyncs the parent directories of newly created directories. */
export async function mkdirDurable(dir: string): Promise<void> {
  if (await exists(dir)) {
    // It may have been created by an earlier call that crashed before syncing the parent
    await fsyncDir(dirname(dir));
    return;
  }
  await mkdirDurable(dirname(dir));
  try {
    await mkdir(dir);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  await fsyncDir(dirname(dir));
}

export async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw e;
  }
}

/** Removes leftover temporary files (e.g., after a crash) older than an hour. */
export async function cleanupTempFiles(dir: string): Promise<void> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (!TEMP_FILE_REGEX.test(name)) continue;
    try {
      const s = await stat(join(dir, name));
      if (Date.now() - s.mtimeMs > 3600_000) await unlink(join(dir, name));
    } catch {
      // ignore
    }
  }
}

/** A simple async mutex. */
export class Mutex {
  private last: Promise<void> = Promise.resolve();
  run<T>(f: () => Promise<T>): Promise<T> {
    const result = this.last.then(f);
    this.last = result.then(() => {}, () => {});
    return result;
  }
}
