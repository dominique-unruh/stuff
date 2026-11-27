/**
 * Extended URLs (see `doc/db_format.md`): normal URLs, or local URLs
 * `localstuff:<id>/<file>` (a file of item <id>) and `localstuff:<id>` (an item).
 */

export const FILE_NAME_REGEX = /^[A-Za-z0-9_@,][A-Za-z0-9_@,.-]*$/;
const LOCAL_FILE_REGEX = /^localstuff:([1-9][0-9]*)\/([A-Za-z0-9_@,][A-Za-z0-9_@,.-]*)$/;
const LOCAL_ITEM_REGEX = /^localstuff:([1-9][0-9]*)$/;

export type ParsedExtendedUrl =
  | { kind: "file"; id: string; file: string }
  | { kind: "item"; id: string }
  | { kind: "external"; url: string };

export function parseExtendedUrl(url: string): ParsedExtendedUrl {
  let m = LOCAL_FILE_REGEX.exec(url);
  if (m) return { kind: "file", id: m[1], file: m[2] };
  m = LOCAL_ITEM_REGEX.exec(url);
  if (m) return { kind: "item", id: m[1] };
  return { kind: "external", url };
}

export function localFileUrl(id: string, file: string): string {
  if (!FILE_NAME_REGEX.test(file)) throw new Error(`Invalid file name ${file}`);
  return `localstuff:${id}/${file}`;
}

/** Display name of an attachment/photo URL: the file name (local or `data:` URL with a `name` parameter). */
export function fileDisplayName(url: string): string {
  const parsed = parseExtendedUrl(url);
  if (parsed.kind === "file") return parsed.file;
  const m = /^data:[^,]*;name=([^;,]*)[;,]/.exec(url);
  if (m) {
    try {
      return decodeURIComponent(m[1]);
    } catch {
      return m[1];
    }
  }
  if (url.startsWith("data:")) return "(new file)";
  return url.slice(url.lastIndexOf("/") + 1) || url;
}

export function localItemUrl(id: string): string {
  return `localstuff:${id}`;
}
