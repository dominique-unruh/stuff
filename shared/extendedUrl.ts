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

export function localItemUrl(id: string): string {
  return `localstuff:${id}`;
}
