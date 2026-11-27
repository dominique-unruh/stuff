/** Path construction for the per-user DB directories (see `doc/db_format.md`). */
import { join, normalize, dirname } from "node:path";
import { FILE_NAME_REGEX } from "../../shared/extendedUrl.ts";
import { ID_REGEX } from "../../shared/item.ts";

/**
 * Turns a user name (email address) into a directory name.
 * Must stay identical to the old server's `Utils.escapeFilename`, otherwise existing users
 * would not find their DB.
 */
export function escapeFilename(filename: string): string {
  const bytes = new TextEncoder().encode(filename);
  let sanitized = "";
  for (const b of bytes) {
    const c = String.fromCharCode(b);
    if (b <= 127 && (/[A-Za-z0-9]/.test(c) || c === " " || c === "." || c === "_" || c === "@" || c === "-")) {
      sanitized += c;
    } else {
      sanitized += "%" + b.toString(16).padStart(2, "0");
    }
  }
  if (sanitized.startsWith(".")) return "%2e" + sanitized.slice(1);
  if (sanitized === "") return "%__";
  return sanitized;
}

export class UserPaths {
  readonly root: string;
  constructor(dbRoot: string, user: string) {
    this.root = join(normalize(dbRoot), escapeFilename(user));
  }
  get items(): string {
    return join(this.root, "items");
  }
  get files(): string {
    return join(this.root, "files");
  }
  item(id: string): string {
    if (!ID_REGEX.test(id)) throw new Error(`Invalid id ${id}`);
    return join(this.items, `${id}.yaml`);
  }
  filesDir(id: string): string {
    if (!ID_REGEX.test(id)) throw new Error(`Invalid id ${id}`);
    return join(this.files, id);
  }
  file(id: string, filename: string): string {
    if (!FILE_NAME_REGEX.test(filename)) throw new Error(`Invalid file name ${filename}`);
    const dir = this.filesDir(id);
    const path = normalize(join(dir, filename));
    if (dirname(path) !== dir) throw new Error(`Invalid file name ${filename}`);
    return path;
  }
}
